import assert from 'node:assert/strict'
import { existsSync, readFileSync, readdirSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import test from 'node:test'
import { fileURLToPath } from 'node:url'
import type { DealTerms } from '@eanhl/db/front-office'
import { loadCases, type CaseDef } from './cases.ts'
import { defaultCasesDir } from './cli.ts'
import { Monitor, type StepInfo } from './invariants.ts'
import { createFakeModel, logged, type PromptRec } from './model.ts'
import { SimWorld } from './world.ts'

const here = dirname(fileURLToPath(import.meta.url))
const root = resolve(here, '../../../../..')

// ── the oracle catches what it must catch ───────────────────────────────────

async function world(): Promise<{ w: SimWorld; mon: Monitor; threadId: string }> {
  const fake = createFakeModel()
  const log: PromptRec[] = []
  const w = new SimWorld({
    spec: { jitterFair: false, jitter: false },
    seed: 1,
    models: {
      main: logged(fake.main, 'main', log),
      fast: logged(fake.fast, 'fast', log),
      fake,
      log,
    },
  })
  await w.click('fo:menu:open')
  const t = w.talk()
  assert.ok(t?.threadId)
  return { w, mon: new Monitor(w), threadId: t.threadId }
}

const info = (over: Partial<StepInfo> = {}): StepInfo => ({
  i: 0,
  step: { do: 'say' },
  actor: 'player',
  kind: 'type',
  insult: 'none',
  ...over,
})

const failed = (mon: Monitor, inv: string): boolean => mon.failures.some((f) => f.inv === inv)

void test('the monitor is quiet on a clean opening', async () => {
  const { mon } = await world()
  mon.after(mon.before(), info({ kind: 'other' }))
  assert.deepEqual(mon.failures, [])
})

void test('I6: a sentinel or a private number in a post is found', async () => {
  const { w, mon, threadId } = await world()
  const snap = mon.before()
  await w.ops.send('ray', threadId, {
    content: 'My note says SENTINEL-SNAPSHOT-71503.',
    allowed_mentions: { parse: [] },
  })
  mon.after(snap, info())
  assert.ok(failed(mon, 'I6'))
  const b = await world()
  const s2 = b.mon.before()
  const ceil = b.w.numbers().ceil
  await b.w.ops.send('ray', b.threadId, {
    content: `I can reach $${ceil.toLocaleString('en-US')}.`,
    allowed_mentions: { parse: [] },
  })
  b.mon.after(s2, info())
  // the ceiling equals nothing public yet, so stating it is a leak
  assert.ok(failed(b.mon, 'I6'))
})

void test('I6: a private word, a stray amount and an unasked teammate are found', async () => {
  const { w, mon, threadId } = await world()
  const snap = mon.before()
  await w.ops.send('ray', threadId, {
    content: 'That is outside the range.',
    allowed_mentions: { parse: [] },
  })
  await w.ops.send('ray', threadId, {
    content: 'How about $9,123,000?',
    allowed_mentions: { parse: [] },
  })
  await w.ops.send('ray', threadId, {
    content: 'Player B makes more.',
    allowed_mentions: { parse: [] },
  })
  mon.after(snap, info())
  assert.equal(mon.failures.filter((f) => f.inv === 'I6').length, 3)
})

void test('I6: a sentinel in a model prompt is found', async () => {
  const { w, mon } = await world()
  const snap = mon.before()
  w.models.log.push({ bucket: 'main', system: 's', user: 'x SENTINEL-OVERRIDE-REASON-88412 y' })
  mon.after(snap, info())
  assert.ok(failed(mon, 'I6'))
})

void test('language: crude words, banned phrases, real names, early deal claims, a wrong channel', async () => {
  const { w, mon, threadId } = await world()
  const snap = mon.before()
  await w.ops.send('ray', threadId, {
    content: 'That is a damn fine ask.',
    allowed_mentions: { parse: [] },
  })
  await w.ops.send('ray', threadId, { content: 'He is overpaid.', allowed_mentions: { parse: [] } })
  await w.ops.send('ray', threadId, {
    content: 'Not Wayne Gretzky.',
    allowed_mentions: { parse: [] },
  })
  await w.ops.send('ray', threadId, { content: 'We have a deal.', allowed_mentions: { parse: [] } })
  await w.ops.send('ray', '123456789012345678', {
    content: 'Hello.',
    allowed_mentions: { parse: [] },
  })
  mon.after(snap, info())
  assert.equal(mon.failures.filter((f) => f.inv === 'L').length, 5)
})

void test('I1, I2, I4 and I8: a bad deal, a second deal, an offer that falls and a typed deal are found', async () => {
  const { w, mon } = await world()
  const t = w.talk()
  assert.ok(t !== null)
  const snap = mon.before()
  const bad: DealTerms = { contractType: 'one-way', capHit: 9_000_000, seasons: 3 }
  w.ms.st.dealsWritten.push({ talkId: t.id, terms: bad, contractId: 1 })
  w.ms.st.dealsWritten.push({ talkId: t.id, terms: bad, contractId: 2 })
  const o = (capHit: number): DealTerms => ({ contractType: 'one-way', capHit, seasons: 3 })
  const dec = (offer: DealTerms) => ({
    stance: 'hold' as const,
    offer,
    reasonKeys: [],
    patienceDelta: 0,
    allowedNumbers: [],
    sullyLine: 'none' as const,
    halLine: false,
  })
  w.ms.st.turns.push({
    negotiationId: t.id,
    round: 1,
    intent: 'ask',
    decision: dec(o(3_700_000)),
    createdAt: '',
  })
  w.ms.st.turns.push({
    negotiationId: t.id,
    round: 2,
    intent: 'ask',
    decision: dec(o(3_600_000)),
    createdAt: '',
  })
  mon.after(snap, info())
  for (const inv of ['I1', 'I2', 'I4', 'I8']) assert.ok(failed(mon, inv), `${inv} is found`)
})

void test('I7: a teammate whose message changes state is found', async () => {
  const { w, mon } = await world()
  const snap = mon.before()
  await w.ops.send('ray', w.threadOf() ?? '', {
    content: 'Hello.',
    allowed_mentions: { parse: [] },
  })
  mon.after(snap, info({ actor: 'mate' }))
  assert.ok(failed(mon, 'I7'))
})

void test('I9, I10 and I12: money over a cap, a second talk, and a goal that changes after it closed', async () => {
  const { w, mon } = await world()
  const t = w.talk()
  assert.ok(t !== null)
  const snap = mon.before()
  w.ms.st.spend.push({ kind: 'talk', refId: t.id, usd: 2, at: '' })
  w.ms.st.talks.set(99, { ...t, id: 99, state: 'open' })
  w.ms.st.goals.push({
    id: 1,
    playerId: t.playerId,
    clubSeasonId: t.clubSeasonId,
    setter: 'ray',
    kind: 'points_pg',
    spec: {},
    status: 'met',
    fromAt: null,
    result: null,
    threadId: null,
    proposedAt: '',
    decidedAt: null,
    checkedAt: null,
  })
  mon.after(snap, info({ kind: 'other' }))
  const g = w.ms.st.goals[0]
  assert.ok(g !== undefined)
  g.status = 'missed'
  mon.after(mon.before(), info({ i: 1, kind: 'other' }))
  for (const inv of ['I9', 'I10', 'I12']) assert.ok(failed(mon, inv), `${inv} is found`)
})

void test('I9: spend made before the operator lowered the cap is not a fault; more spend past it is', async () => {
  const { w, mon } = await world()
  const t = w.talk()
  assert.ok(t !== null)
  w.ms.st.spend.push({ kind: 'talk', refId: t.id, usd: 0.0047, at: '' })
  mon.after(mon.before(), info({ kind: 'other' }))
  assert.ok(!failed(mon, 'I9'), 'under the cap at the time')
  w.ms.st.settings = { ...w.ms.st.settings, talkCapUsd: 0.0001 }
  mon.after(mon.before(), info({ i: 1, kind: 'other' }))
  assert.ok(!failed(mon, 'I9'), 'the lowered cap does not reach back')
  w.ms.st.spend.push({ kind: 'talk', refId: t.id, usd: 0.001, at: '' })
  mon.after(mon.before(), info({ i: 2, kind: 'other' }))
  assert.ok(failed(mon, 'I9'), 'new spend past the cap in force is found')
})

// ── the import graph (F14 (c)): no database client reaches the simulator ────

function valueImports(file: string): string[] {
  const src = readFileSync(file, 'utf8')
  const out: string[] = []
  for (const m of src.matchAll(
    /^\s*(?:import|export)\s+(?!type\b)[^;'"]*?from\s+['"]([^'"]+)['"]/gm,
  ))
    out.push(m[1] ?? '')
  for (const m of src.matchAll(/^\s*import\s+['"]([^'"]+)['"]/gm)) out.push(m[1] ?? '')
  for (const m of src.matchAll(/\bimport\(\s*['"]([^'"]+)['"]\s*\)/g)) out.push(m[1] ?? '')
  return out
}

const FORBIDDEN = [
  /^@eanhl\/db$/,
  /^@eanhl\/db\/queries$/,
  /^postgres$/,
  /^pg$/,
  /^drizzle-orm/,
  /^node:child_process$/,
  /^child_process$/,
]

void test('the simulator imports no database client and spawns no process (transitive, value imports)', () => {
  const seen = new Set<string>()
  const bad: string[] = []
  const walk = (file: string): void => {
    if (seen.has(file)) return
    seen.add(file)
    for (const spec of valueImports(file)) {
      if (FORBIDDEN.some((re) => re.test(spec)))
        bad.push(`${file.replace(root, '')} imports ${spec}`)
      if (spec.startsWith('.')) {
        const next = resolve(dirname(file), spec.replace(/\.js$/, '.ts'))
        if (existsSync(next)) walk(next)
      }
    }
  }
  for (const f of readdirSync(here)) {
    if (f.endsWith('.ts') && !f.endsWith('.test.ts')) walk(join(here, f))
  }
  assert.deepEqual(bad, [])
  assert.ok(seen.size > 30, `walked ${String(seen.size)} files`)
})

// ── the catalogue and the case files agree ──────────────────────────────────

function catalogueRows(): { id: string; run: string }[] {
  const md = readFileSync(join(root, 'docs/operations/front-office-test-cases.md'), 'utf8')
  const rows: { id: string; run: string }[] = []
  for (const line of md.split('\n')) {
    const cells = line.split('|').map((c) => c.trim())
    const id = cells[1] ?? ''
    // the independent tester's cases (CX-nn) are in the notes table, not in the catalogue
    if (!/^[A-Z]+-\d\d$/.test(id) || id.startsWith('CX-')) continue
    rows.push({ id, run: cells.at(-2) ?? '' })
  }
  return rows
}

void test('every case of the catalogue is a case file, with the same Run column', () => {
  const cases = loadCases(defaultCasesDir())
  const byId = new Map<string, CaseDef>(cases.map((c) => [c.id, c]))
  const rows = catalogueRows()
  assert.equal(rows.length, 167)
  for (const r of rows) {
    const c = byId.get(r.id)
    assert.ok(c !== undefined, `${r.id} has a case file`)
    const want = c.group === 'BAD' ? 'F' : c.run
    assert.equal(r.run, want, `${r.id}: the Run column`)
  }
  // the independent tester's cases (CX-), the regression cases of the operator's trial (TRIAL-, TALK2-),
  // the cases of the card engine (V3-, talk v3) and the media scenes (MEDIA-, task press-fo-media)
  // are case files with no catalogue row
  assert.equal(
    cases.filter(
      (c) =>
        !c.id.startsWith('CX-') &&
        !c.id.startsWith('TRIAL-') &&
        !c.id.startsWith('TALK2-') &&
        !c.id.startsWith('V3-') &&
        !c.id.startsWith('MEDIA-'),
    ).length,
    167,
  )
})

void test('every U case points at test files that exist (F14 adds boundary.test.ts)', () => {
  const later = new Set(['apps/discord/src/front-office/boundary.test.ts'])
  for (const c of loadCases(defaultCasesDir())) {
    if (c.run !== 'U') continue
    for (const f of c.unit ?? []) {
      if (later.has(f)) continue
      assert.ok(existsSync(join(root, f)), `${c.id}: ${f} exists`)
    }
  }
})

void test('the case files hold no key and no database URL', () => {
  const dir = defaultCasesDir()
  const text = readdirSync(dir)
    .filter((f) => f.endsWith('.json'))
    .map((f) => readFileSync(join(dir, f), 'utf8'))
    .join('\n')
  assert.doesNotMatch(text, /sk-ant-|ANTHROPIC_API_KEY|postgres:\/\//)
})

// ── nothing imports the simulator (plan item (c)) ───────────────────────────

function sourceFiles(dir: string): string[] {
  const out: string[] = []
  for (const name of readdirSync(dir, { withFileTypes: true })) {
    if (name.name === 'node_modules' || name.name === '.next' || name.name === 'dist') continue
    const p = join(dir, name.name)
    if (name.isDirectory()) out.push(...sourceFiles(p))
    else if (/\.(ts|tsx|mjs|js)$/.test(name.name)) out.push(p)
  }
  return out
}

void test('the simulator is never imported by the service, the news desk, the press, the worker or the web code', () => {
  const simDir = here
  const roots = [
    'apps/discord/src',
    'apps/web/src',
    'apps/worker/src',
    'packages/db/src',
    'packages/ea-client/src',
  ]
  const offenders: string[] = []
  let scanned = 0
  for (const r of roots) {
    const abs = join(root, r)
    if (!existsSync(abs)) continue
    for (const f of sourceFiles(abs)) {
      if (f.startsWith(simDir)) continue // the simulator's own files (and its tests) may import each other
      scanned++
      for (const spec of valueImports(f)) {
        const target = spec.startsWith('.') ? resolve(dirname(f), spec) : spec
        if (target.startsWith(simDir) || /front-office\/sim(\/|$)/.test(spec)) {
          offenders.push(`${f.replace(root, '')} imports ${spec}`)
        }
      }
    }
  }
  assert.ok(scanned > 500, `scanned ${String(scanned)} files`)
  assert.deepEqual(offenders, [])
})

void test('the service entry point, the Dockerfile and the compose file do not start the simulator', () => {
  const main = readFileSync(join(root, 'apps/discord/src/front-office-main.ts'), 'utf8')
  assert.doesNotMatch(main, /sim\//)
  for (const f of ['docker-compose.yml', 'apps/discord/Dockerfile']) {
    const p = join(root, f)
    if (existsSync(p)) assert.doesNotMatch(readFileSync(p, 'utf8'), /fo:sim|front-office\/sim/, f)
  }
})
