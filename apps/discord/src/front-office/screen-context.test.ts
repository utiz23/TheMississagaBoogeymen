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

/**
 * FIX-G (operator trial): "thats less then what I make now" was read as real-life income, so Ray
 * said nothing. The live-like model repeats that: for these messages it says off-limits UNLESS the
 * system prompt tells it that the player's own pay and current deal are the in-game contract.
 */
const OWN_PAY_MESSAGES = [
  'thats less then what I make now',
  'that is below my current deal',
  "I'm paid more than that on my current contract",
  'my salary is 13.4M, you want me to take 12.3M?',
  'why would I sign for less than my pay now',
  'what I make now is 13.4M and you open at 12.3M',
]
const OWN_PAY_RULE = '"what I make"'

const MESSAGES = [
  ...OWN_PAY_MESSAGES,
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
    // the message text is inside the user prompt (fenced)
    const isOwnPay = OWN_PAY_MESSAGES.some((m) => req.user.includes(m))
    const ownPayKnown = !isOwnPay || req.system.includes(OWN_PAY_RULE)
    return Promise.resolve({
      json: {
        offLimits: !(knowsTheGame && ownPayKnown),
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
  for (const user of ['what does Player B make?', 'thats less then what I make now']) {
    const res = await call({
      purpose: 'review',
      system: SCREEN_SYSTEM,
      user,
      schema: SCREEN_SCHEMA,
      effort: 'low',
    })
    assert.equal(parseScreen(res.json).offLimits, true, user)
  }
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
  // FIX-G: the player's own pay is the in-game contract; real jobs and income stay off-limits
  assert.match(FO_SCREEN_ADDENDUM, /"what I make"/)
  assert.match(FO_SCREEN_ADDENDUM, /current deal/)
  assert.match(FO_SCREEN_ADDENDUM, /real job, real income outside the game/)
  assert.match(FO_SCREEN_ADDENDUM, /Slurs, hate against a group, and a threat .* REAL person/)
  // the abuse tiers are the press tiers: no tier is redefined here
  assert.ok(!FO_SCREEN_ADDENDUM.includes('"strong"') && !FO_SCREEN_ADDENDUM.includes('"mild"'))
})
