import test from 'node:test'
import assert from 'node:assert/strict'
import type { ModelCall } from '../news/writer.ts'
import { MEDIA_LINE_SCHEMA } from './media-prompts.ts'
import type { MediaFacts, SceneRequest } from './media-scene.ts'
import { MEDIA_MAX_WRITES, writeScene, type WriteSceneArgs } from './media-writer.ts'
import type { FoCall } from './spend.ts'

type Req = Parameters<ModelCall>[0]
const USAGE = { input_tokens: 10, output_tokens: 5 }

const FACTS: MediaFacts = {
  player: {
    name: 'Joey Flopfish',
    pressLevel: 'full',
    titles: [
      { title: 'NHL 27', gamesPlayed: 60, clubGames: 118 },
      { title: 'NHL 26', gamesPlayed: 180, clubGames: 240 },
    ],
    daysSinceLastGame: 29,
    clubGamesSinceLastGame: 55,
    says: ['he has been on IR for a couple months'],
    deal: { typeText: 'One-way', capText: '$4.25M', termText: '3 seasons', seasons: 3 },
  },
  night: null,
  bigMoment: null,
  contractEvent: null,
}

const REQ: SceneRequest = {
  who: 'bunk',
  angle: 'availability',
  reporter: 'barlow',
  brief: 'Joey on LTIR since October. Return date? Prone to missing time, by games played?',
  facts: FACTS,
  seed: 3,
}

/** A model that answers each call from a queue of lines (by order); records every request. */
function scripted(lines: (string | 'error' | 'refuse' | null)[]): { call: ModelCall; reqs: Req[] } {
  const reqs: Req[] = []
  const call: ModelCall = (req) => {
    reqs.push(req)
    const next = lines.shift()
    if (next === 'error' || next === undefined) return Promise.reject(new Error('down'))
    return Promise.resolve({
      json: next === null ? null : next === 'refuse' ? null : { line: next },
      refused: next === 'refuse',
      model: 'test-model',
      usage: USAGE,
    })
  }
  return { call, reqs }
}

function args(
  call: ModelCall,
  over: Partial<WriteSceneArgs> = {},
): WriteSceneArgs & { calls: FoCall[] } {
  const calls: FoCall[] = []
  return {
    req: REQ,
    call,
    gate: () => Promise.resolve({ ok: true }),
    record: (c) => {
      calls.push(c)
      return Promise.resolve(0.01)
    },
    rosterNames: ['Joey Flopfish', 'silkyjoker85'],
    calls,
    ...over,
  }
}

const Q =
  'Bunk, Joey Flopfish has 60 games this title against 180 the title before. When is he back, and is he injury prone now?'
const A = "He's back when he's ready. Sixty games is not a body that breaks. Next question."
const F = 'Bunk, does the lineup look different without him?'
const A2 = 'Different, not worse. The guys in the lineup have a job to do.'

void test('a whole scene: question, answer, follow-up, answer; four writes, all recorded', async () => {
  const m = scripted([Q, A, F, A2])
  const a = args(m.call)
  const r = await writeScene(a)
  assert.ok(r.ok)
  assert.deepEqual(
    r.lines.map((l) => [l.step, l.bot, l.source]),
    [
      ['question', 'barlow', 'model'],
      ['answer', 'bunk', 'model'],
      ['followup', 'barlow', 'model'],
      ['answer2', 'bunk', 'model'],
    ],
  )
  assert.equal(r.title, 'Media: Wade Barlow and Bunk McAllister')
  assert.equal(m.reqs.length, 4)
  assert.ok(m.reqs.every((q) => q.schema === MEDIA_LINE_SCHEMA))
  assert.equal(a.calls.length, 4)
  assert.ok(a.calls.every((c) => c.kind === 'announce' && c.refId === null))
  assert.equal(r.usd, 0.04)
})

void test('the follow-up may be "": the scene ends after the first answer', async () => {
  const m = scripted([Q, A, ''])
  const r = await writeScene(args(m.call))
  assert.ok(r.ok)
  assert.deepEqual(
    r.lines.map((l) => l.step),
    ['question', 'answer'],
  )
})

void test('a line that fails a check is written once more; a second failure gives the fixed line', async () => {
  // Bunk says a cap hit: the check refuses it, the rewrite is told why (never the line itself).
  const m = scripted([Q, 'He earns $4.25M to be in the lineup.', 'Still $4.25M of reasons.'])
  const r = await writeScene(args(m.call))
  assert.ok(r.ok)
  assert.equal(r.lines[1]?.source, 'template')
  assert.equal(r.lines.length, 2, 'no follow-up after a fixed answer')
  assert.equal(m.reqs.length, 1 + MEDIA_MAX_WRITES)
  const rewrite = m.reqs[2]?.user ?? ''
  assert.match(rewrite, /The coach never talks money/)
  assert.ok(!rewrite.includes('He earns $4.25M'))
})

void test('a "play-along" line is rewritten once; the rewrite is told why (never the line itself)', async () => {
  const m = scripted([
    Q,
    'IR is a play-along word, so in hockey terms he has been away from games.',
    A,
  ])
  const r = await writeScene(args(m.call))
  assert.ok(r.ok)
  assert.equal(r.lines[1]?.source, 'model')
  assert.equal(r.lines[1]?.text, A)
  const rewrite = m.reqs[2]?.user ?? ''
  assert.match(rewrite, /play-along/)
  assert.ok(!rewrite.includes('in hockey terms he has been away'))
  // Twice: the fixed line.
  const m2 = scripted([Q, 'A play-along word.', 'Still play along.'])
  const r2 = await writeScene(args(m2.call))
  assert.ok(r2.ok)
  assert.equal(r2.lines[1]?.source, 'template')
})

void test('the model down or the spend stopped at the first call: no scene at all (nothing to post)', async () => {
  const down = await writeScene(args(scripted(['error']).call))
  assert.deepEqual(down, { ok: false, why: 'model_error', usd: 0 })
  const stopped = await writeScene(
    args(scripted([Q]).call, { gate: () => Promise.resolve({ ok: false, reason: 'month_cap' }) }),
  )
  assert.deepEqual(stopped, { ok: false, why: 'spend_stop', usd: 0 })
})

void test('the spend stops after the question: the answer is the fixed line and no follow-up', async () => {
  let n = 0
  const m = scripted([Q, A])
  const r = await writeScene(
    args(m.call, {
      gate: () => Promise.resolve(n++ === 0 ? { ok: true } : { ok: false, reason: 'news_limit' }),
    }),
  )
  assert.ok(r.ok)
  assert.deepEqual(
    r.lines.map((l) => [l.step, l.source]),
    [
      ['question', 'model'],
      ['answer', 'template'],
    ],
  )
  assert.equal(m.reqs.length, 1)
})

void test('a refused plan (a "Leave me out" player, Dot, Hal off a big moment) makes no model call', async () => {
  const m = scripted([Q])
  const out = { ...FACTS, player: { ...FACTS.player!, pressLevel: 'out' as const } }
  assert.deepEqual(await writeScene(args(m.call, { req: { ...REQ, facts: out } })), {
    ok: false,
    why: 'press_out',
    usd: 0,
  })
  assert.deepEqual(await writeScene(args(m.call, { req: { ...REQ, who: 'hal' } })), {
    ok: false,
    why: 'hal_big_moments_only',
    usd: 0,
  })
  assert.equal(m.reqs.length, 0)
})

void test("the prompts: the reporter's has his voice and the locked rules; Bunk's has no money; the brief is fenced and never posted", async () => {
  const m = scripted([Q, A, F, A2])
  const r = await writeScene(args(m.call))
  assert.ok(r.ok)
  const [q, a] = m.reqs
  assert.match(q?.system ?? '', /Wade Barlow/)
  assert.match(q?.system ?? '', /LOCKED RULES/)
  assert.match(q?.user ?? '', /"""\nJoey on LTIR since October/)
  assert.match(a?.system ?? '', /You are Bunk McAllister/)
  assert.ok(!(a?.user ?? '').includes('4.25'), 'Bunk sees no money')
  assert.ok(!(a?.user ?? '').includes('LTIR since October'), 'the brief is for the reporter only')
  for (const l of r.lines) assert.ok(!l.text.includes('LTIR since October'))
})

void test('a rumour the answer confirms is rewritten; a rumour is never posted unlabelled', async () => {
  const rumour: SceneRequest = { ...REQ, who: 'ray', angle: 'rumour' }
  const m = scripted([
    'Ray, Joey Flopfish wants a trade. Why?',
    'Ray, word is Joey Flopfish wants more ice time. Anything to it?',
    "Yes, that's true.",
    "I don't comment on rumours. He knows where he stands.",
    '',
  ])
  const r = await writeScene(args(m.call, { req: rumour }))
  assert.ok(r.ok)
  assert.match(r.lines[0]?.text ?? '', /^Ray, word is/)
  assert.match(r.lines[1]?.text ?? '', /^I don't comment/)
})
