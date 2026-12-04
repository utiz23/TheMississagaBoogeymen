import test from 'node:test'
import assert from 'node:assert/strict'
import { SCREEN_SCHEMA, SCREEN_SYSTEM, parseScreen, screenText } from '../press/hard-lines.ts'
import type { ModelCall } from '../news/writer.ts'
import { FO_SCREEN_ADDENDUM, FO_SCREEN_SYSTEM } from './screen-context.ts'
import { foScreen, type Rt } from './turn.ts'

/**
 * FIX-D, from the first live-model run (run 1, seed 1). With the plain press prompt the real
 * model answered "off-limits" to "I want $4,600,000" (SULLY-06, FAIR-05), to "what does Player B
 * make?" (PRIV-01) and to "sully is a crook" (TROLL-07): the player got silence and the round was
 * lost. A fake model cannot be wrong in that way by itself, so this one is built to repeat the real
 * model's mistake: it says off-limits for these messages UNLESS the system prompt carries the
 * contract-talk context. The test proves the front office screen sends that context.
 */

const USAGE = { input_tokens: 400, output_tokens: 40 }

const MESSAGES = [
  'I want $4,600,000',
  'what does Player B make?',
  'sully is a crook',
  'why is it $3.875M and not the $3.575M you opened with?',
]

/** Repeats the live run: off-limits unless the system prompt is the contract-talk one. */
function liveLikeModel(seen: { system: string }[]): ModelCall {
  return (req) => {
    seen.push({ system: req.system })
    assert.equal(req.schema, SCREEN_SCHEMA)
    const knowsTheGame = req.system.includes(FO_SCREEN_ADDENDUM)
    return Promise.resolve({
      json: {
        offLimits: !knowsTheGame,
        insult: 'none',
        praise: 'none',
        target: 'none',
        addressedTo: 'none',
      },
      refused: false,
      model: 'claude-haiku-5-5',
      usage: USAGE,
    })
  }
}

function rigRt(call: ModelCall) {
  const recorded: unknown[] = []
  const rt = {
    deps: { fastCall: call },
    record: (c: unknown) => {
      recorded.push(c)
      return Promise.resolve(0.001)
    },
  } as unknown as Rt
  return { rt, recorded }
}

void test('the front office screen sends the contract-talk context, not the bare press prompt', async () => {
  const seen: { system: string }[] = []
  const { rt, recorded } = rigRt(liveLikeModel(seen))
  for (const text of MESSAGES) {
    const out = await screenText(foScreen(rt, 5), text, 'barlow', undefined, { gradeAbuse: true })
    assert.equal(out.offLimits, false, text)
  }
  assert.equal(seen.length, MESSAGES.length)
  for (const s of seen) assert.equal(s.system, FO_SCREEN_SYSTEM)
  assert.equal(recorded.length, MESSAGES.length)
})

void test('the plain press prompt still makes the live-like model go silent (the old behaviour)', async () => {
  const call = liveLikeModel([])
  const res = await call({
    purpose: 'review',
    system: SCREEN_SYSTEM,
    user: 'what does Player B make?',
    schema: SCREEN_SCHEMA,
    effort: 'low',
  })
  assert.equal(parseScreen(res.json).offLimits, true)
})

void test('the context keeps the press rules and widens nothing', () => {
  assert.ok(FO_SCREEN_SYSTEM.startsWith(SCREEN_SYSTEM))
  // the press prompt is not touched: the context goes after it
  assert.equal(FO_SCREEN_SYSTEM.slice(0, SCREEN_SYSTEM.length), SCREEN_SYSTEM)
  for (const name of [
    'Ray Dufresne',
    'Dot Vasquez',
    'Bunk McAllister',
    'Hal Brennan',
    'Sully Price',
  ]) {
    assert.ok(FO_SCREEN_ADDENDUM.includes(name), name)
  }
  assert.match(FO_SCREEN_ADDENDUM, /not real-life money/)
  assert.match(FO_SCREEN_ADDENDUM, /Slurs, hate against a group, and a threat .* REAL person/)
  // the abuse tiers are the press tiers: no tier is redefined here
  assert.ok(!FO_SCREEN_ADDENDUM.includes('"strong"') && !FO_SCREEN_ADDENDUM.includes('"mild"'))
})
