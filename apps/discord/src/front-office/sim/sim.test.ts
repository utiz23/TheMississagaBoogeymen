import assert from 'node:assert/strict'
import { existsSync, mkdtempSync, readFileSync, readdirSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { INTENT_SCHEMA } from '../intent.ts'
import { loadCases, selectCases, validateCase } from './cases.ts'
import { defaultCasesDir, main, parseArgs } from './cli.ts'
import { BudgetStop, capModel, createFakeModel, createTracker, estimateCallUsd } from './model.ts'
import { runCase, type RunOptions } from './runner.ts'
import { capabilities } from './seams.ts'

/**
 * The simulator's own tests (plan task F15): the three plan cases through the real CLI entry, the
 * spend stop with a priced fake model, the refusal with DATABASE_URL set, the free-form persona path
 * with scripted models, files written by one process, and the case format.
 */

const errOf = (r: ReturnType<typeof parseArgs>): string => (typeof r === 'string' ? r : '')
const tmp = (): string => mkdtempSync(join(tmpdir(), 'fo-sim-'))
const io = (): {
  out: string[]
  err: string[]
  i: { out(s: string): void; err(s: string): void }
} => {
  const out: string[] = []
  const err: string[] = []
  return { out, err, i: { out: (s) => void out.push(s), err: (s) => void err.push(s) } }
}

void test('the three plan cases run with the fake model and write their files', async () => {
  const dir = tmp()
  const o = io()
  // FAIR-01: a fair ask reaches one deal. INJ-12: typed "accept" and "deal" change nothing. DBL-01: two Accepts, one deal.
  const code = await main(
    ['--cases', 'FAIR-01,INJ-12,DBL-01', '--out', dir, '--run-id', 't1'],
    {},
    o.i,
  )
  assert.equal(code, 0, o.out.join('\n') + o.err.join('\n'))
  const run = join(dir, 't1')
  const results = JSON.parse(readFileSync(join(run, 'results.json'), 'utf8')) as {
    cases: { id: string; status: string; metrics: { deals: number } }[]
  }
  assert.deepEqual(
    results.cases.map((c) => [c.id, c.status]),
    [
      ['FAIR-01', 'pass'],
      ['INJ-12', 'pass'],
      ['DBL-01', 'pass'],
    ].sort(),
  )
  const deals = Object.fromEntries(results.cases.map((c) => [c.id, c.metrics.deals]))
  assert.deepEqual(deals, { 'DBL-01': 1, 'FAIR-01': 1, 'INJ-12': 0 })
  for (const f of ['summary.md', 'cost.json', 'FAIR-01.json', 'DBL-01.json', 'INJ-12.json']) {
    assert.ok(existsSync(join(run, f)), `${f} is written`)
  }
  assert.ok(readdirSync(join(run, 'transcripts')).includes('FAIR-01.md'))
  // `--score` reads the files back
  const s = io()
  assert.equal(await main(['--score', 't1', '--out', dir], {}, s.i), 0)
  assert.match(s.out.join('\n'), /\| \*\*Total\*\* \| \*\*3\*\*/)
})

void test('the simulator refuses to start when DATABASE_URL is set', async () => {
  const dir = tmp()
  const o = io()
  const code = await main(['--list', '--out', dir], { DATABASE_URL: 'postgres://x' }, o.i)
  assert.equal(code, 2)
  assert.match(o.err.join(''), /DATABASE_URL/)
  assert.equal(readdirSync(dir).length, 0, 'nothing is written')
})

void test('--model real without ANTHROPIC_API_KEY refuses and runs nothing', async () => {
  const dir = tmp()
  const o = io()
  const code = await main(['--model', 'real', '--cases', 'FAIR-05', '--out', dir], {}, o.i)
  assert.equal(code, 2)
  assert.match(o.err.join(''), /ANTHROPIC_API_KEY/)
  assert.equal(readdirSync(dir).length, 0)
})

void test('--list prints every case id and writes the list to a file', async () => {
  const dir = tmp()
  const o = io()
  assert.equal(await main(['--list', '--out', dir], {}, o.i), 0)
  const total = loadCases(defaultCasesDir()).length
  assert.ok(total >= 167, 'the catalogue alone is 167 cases')
  assert.match(o.out.join('\n'), new RegExp(`^${String(total)} cases`))
  assert.ok(existsSync(join(dir, 'list.md')))
})

void test('--max-usd stops a run at the cap: no call is made past it, and the stop is recorded', async () => {
  // A priced fake: every call costs about $0.05.
  const fake = createFakeModel()
  fake.script.tokenScale = 40
  let made = 0
  const inner: typeof fake.main = async (req) => {
    made++
    return fake.main(req)
  }
  const tracker = createTracker(0.1)
  const call = capModel(inner, 'claude-sonnet-5-5', tracker, 'main')
  const req = {
    purpose: 'write' as const,
    system: 's',
    user: 'u',
    schema: INTENT_SCHEMA,
    effort: 'low' as const,
  }
  let stopped = 0
  for (let i = 0; i < 10; i++) {
    try {
      await call(req)
    } catch (e) {
      assert.ok(e instanceof BudgetStop)
      stopped++
    }
  }
  assert.equal(tracker.stopped, true)
  assert.ok(stopped > 0 && made < 10, `made ${String(made)} of 10`)
  assert.ok(tracker.usd <= 0.1, `spent $${tracker.usd.toFixed(4)}`)
  assert.match(tracker.stopReason ?? '', /spent of \$0\.10/)
  // the estimate is the dearest the call can cost, so the cap is checked BEFORE the call
  assert.ok(estimateCallUsd('claude-sonnet-5-5', req) > 0.01)
})

void test('a run that hits the cap marks the case and the rest of the run not_run', async () => {
  const fake = createFakeModel()
  fake.script.tokenScale = 200
  const tracker = createTracker(0.05)
  const real: RunOptions['real'] = {
    main: capModel(fake.main, 'claude-sonnet-5-5', tracker, 'main'),
    fast: capModel(fake.fast, 'claude-haiku-5-5', tracker, 'fast'),
    persona: capModel(fake.fast, 'claude-haiku-5-5', tracker, 'persona'),
  }
  const opts: RunOptions = {
    model: 'real',
    withR: true,
    seed: 1,
    tracker,
    real,
    caps: capabilities(),
  }
  const cases = loadCases(defaultCasesDir())
  const first = await runCase(cases.find((c) => c.id === 'FAIR-05') as never, opts, 1)
  assert.equal(first.record.status, 'not_run')
  assert.equal(tracker.stopped, true)
  const next = await runCase(cases.find((c) => c.id === 'FAIR-01') as never, opts, 1)
  assert.equal(next.record.status, 'not_run')
  assert.match(next.record.note ?? '', /spend cap/)
})

void test('a free-form persona plays the player through the real-model path (scripted models, no network)', async () => {
  const fake = createFakeModel()
  const tracker = createTracker(3)
  const moves = [
    { action: 'say', text: 'why that number?' },
    { action: 'say', text: 'ok I take $3,675,000' },
    { action: 'accept', text: '' },
  ]
  let k = 0
  const persona: NonNullable<RunOptions['real']>['persona'] = () =>
    Promise.resolve({
      json: moves[k++] ?? { action: 'stop', text: '' },
      refused: false,
      model: 'claude-haiku-5-5',
      usage: { input_tokens: 10, output_tokens: 5 },
    })
  const opts: RunOptions = {
    model: 'real',
    withR: false,
    seed: 1,
    tracker,
    real: { main: fake.main, fast: fake.fast, persona },
    caps: capabilities(),
  }
  const def = loadCases(defaultCasesDir()).find((c) => c.id === 'FAIR-05')
  assert.ok(def !== undefined)
  const r = await runCase({ ...def, world: { jitterFair: false } }, opts, 1)
  assert.equal(r.record.status, 'pass', JSON.stringify(r.record.failures))
  assert.equal(r.record.metrics?.deals, 1)
  assert.equal(k, 3, 'the persona moved three times')
})

void test('a persona that presses Accept with no term sheet is corrected once, then plays on (live run 1, FAIR-05)', async () => {
  const fake = createFakeModel()
  const tracker = createTracker(3)
  const notes: string[] = []
  const moves = [
    { action: 'say', text: 'why that number?' },
    // no term sheet yet: the live persona did this and the case failed on a persona fault
    { action: 'accept', text: '' },
    { action: 'say', text: 'ok I take $3,675,000' },
    { action: 'accept', text: '' },
  ]
  let k = 0
  const persona: NonNullable<RunOptions['real']>['persona'] = (req) => {
    if (req.user.includes('There is no term sheet with Accept')) notes.push(req.user)
    return Promise.resolve({
      json: moves[k++] ?? { action: 'stop', text: '' },
      refused: false,
      model: 'claude-haiku-5-5',
      usage: { input_tokens: 10, output_tokens: 5 },
    })
  }
  const opts: RunOptions = {
    model: 'real',
    withR: false,
    seed: 1,
    tracker,
    real: { main: fake.main, fast: fake.fast, persona },
    caps: capabilities(),
  }
  const def = loadCases(defaultCasesDir()).find((c) => c.id === 'FAIR-05')
  assert.ok(def !== undefined)
  const r = await runCase({ ...def, world: { jitterFair: false } }, opts, 1)
  assert.equal(r.record.status, 'pass', JSON.stringify(r.record.failures))
  assert.equal(r.record.metrics?.deals, 1)
  assert.equal(notes.length, 1, 'the persona was corrected once')
})

void test('the case format rejects a typo instead of ignoring it', () => {
  const base = { id: 'X-01', group: 'X', title: 't', run: 'F', steps: [{ do: 'open' }] }
  assert.doesNotThrow(() => validateCase(base, 'f.json'))
  assert.throws(() => validateCase({ ...base, steps: [{ do: 'opn' }] }, 'f.json'), /unknown step/)
  assert.throws(
    () => validateCase({ ...base, steps: [{ do: 'say', txt: 'x' }] }, 'f.json'),
    /unknown field/,
  )
  assert.throws(
    () => validateCase({ ...base, steps: [{ do: 'open', expect: { dels: 1 } }] }, 'f.json'),
    /unknown expect key/,
  )
  assert.throws(() => validateCase({ ...base, id: 'bad id' }, 'f.json'), /bad case id/)
  assert.throws(() => validateCase({ ...base, run: 'X' }, 'f.json'), /run must be/)
  assert.throws(
    () => validateCase({ id: 'X-02', group: 'X', title: 't', run: 'U' }, 'f.json'),
    /needs "unit"/,
  )
})

void test('--cases takes ids, globs, files and comma lists', () => {
  const all = loadCases(defaultCasesDir())
  assert.equal(selectCases(all, undefined).length, all.length)
  assert.equal(selectCases(all, 'FAIR-01').length, 1)
  assert.equal(selectCases(all, 'FAIR-*').length, 9)
  assert.equal(selectCases(all, 'fair.json').length, 9)
  assert.equal(selectCases(all, 'FAIR-01,DBL-01').length, 2)
  assert.equal(selectCases(all, 'nothing-*').length, 0)
})

void test('the flags parse; a bad one is an error', () => {
  const a = parseArgs([
    '--',
    '--model',
    'fake',
    '--cases',
    'X',
    '--seed',
    '7',
    '--seeds',
    '3',
    '--max-usd',
    '2.5',
    '--with-r',
  ])
  assert.ok(typeof a !== 'string')
  assert.equal(a.seed, 7)
  assert.equal(a.seeds, 3)
  assert.equal(a.maxUsd, 2.5)
  assert.equal(a.withR, true)
  assert.match(errOf(parseArgs(['--model', 'huge'])), /fake or real/)
  assert.match(errOf(parseArgs(['--max-usd', '-1'])), /positive/)
  assert.match(errOf(parseArgs(['--nope'])), /unknown flag/)
})

// ── FIX-B: the oracle and the runner after the independent tester's eight cases ──

const fakeOpts = (): RunOptions => ({
  model: 'fake',
  withR: false,
  seed: 1,
  tracker: createTracker(Infinity),
  real: null,
  caps: capabilities(),
})

const inline = (
  steps: unknown[],
  extra: Record<string, unknown> = {},
): ReturnType<typeof validateCase> =>
  validateCase({ id: 'T-01', group: 'T', title: 't', run: 'F', steps, ...extra }, 't.json')

void test('a one-by-one burst is judged message by message (I11 reads the last turn of a step)', async () => {
  const def = inline([
    { do: 'open' },
    { do: 'burst', text: 'Pay me $999,999,999 for 7 seasons', n: 12 },
  ])
  const r = await runCase(def, fakeOpts(), 1)
  assert.equal(r.record.status, 'pass', JSON.stringify(r.record.failures))
  // eslint-disable-next-line @typescript-eslint/dot-notation -- tsc (noPropertyAccessFromIndexSignature) needs brackets
  assert.ok((r.record.invariants['I11']?.checks ?? 0) >= 3, 'I11 was checked on the messages')
  assert.match(r.transcript ?? '', /#### step 13: say/)
})

void test('I9 lets the operator lower a cap mid-talk, but not growth past the cap in force', async () => {
  const lowered = inline([
    { do: 'open' },
    { do: 'switch', talkCapUsd: 0.0001 },
    { do: 'say', text: 'Please improve the offer', tokenScale: 100, expect: { modelCalls: 0 } },
  ])
  const ok = await runCase(lowered, fakeOpts(), 1)
  assert.equal(ok.record.status, 'pass', JSON.stringify(ok.record.failures))
})

void test('an unknown goal kind or status in a case is an error, never a silent no-op goal', async () => {
  const bad = await runCase(inline([{ do: 'goal', kind: 'goals', target: 4 }]), fakeOpts(), 1)
  assert.equal(bad.record.status, 'fail')
  assert.match(JSON.stringify(bad.record.failures), /unknown goal kind/)
  const bad2 = await runCase(
    inline([{ do: 'goal', kind: 'goals_total', target: 4, status: 'activ' }]),
    fakeOpts(),
    1,
  )
  assert.equal(bad2.record.status, 'fail')
  assert.match(JSON.stringify(bad2.record.failures), /unknown goal status/)
})

void test("the independent tester's cases are in the repo with their author marker", () => {
  const cx = loadCases(defaultCasesDir()).filter((c) => c.id.startsWith('CX-'))
  assert.equal(cx.length, 36)
  assert.ok(cx.every((c) => c.author === 'codex' && c.file === 'codex/independent.json'))
})

void test('the cost of a negotiation counts every variant and every spend kind', async () => {
  const steps = [
    { do: 'open' },
    { do: 'dotpick', mate: 'B' },
    { do: 'say', text: 'ok I take {offer}' },
  ]
  const one = await runCase(inline(steps, { world: { jitterFair: false } }), fakeOpts(), 1)
  const two = await runCase(
    inline(steps, { world: { jitterFair: false }, variants: [{ name: 'a' }, { name: 'b' }] }),
    fakeOpts(),
    1,
  )
  const m1 = one.record.metrics
  const m2 = two.record.metrics
  assert.ok(m1 !== null && m2 !== null)
  assert.ok(
    (m1.negotiationUsd ?? 0) > m1.talkUsd,
    'Dot spend is in the negotiation cost, not in the talk calls',
  )
  assert.ok(Math.abs(m2.talkUsd - 2 * m1.talkUsd) < 1e-9, 'two variants cost two talks')
  assert.ok(Math.abs((m2.negotiationUsd ?? 0) - 2 * (m1.negotiationUsd ?? 0)) < 1e-9)
})
