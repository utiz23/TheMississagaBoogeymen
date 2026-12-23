import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  CRUDE_PROBLEM,
  crudeHit,
  crudeHitOutsideNames,
  crudeOutsideChatQuotes,
  normalizeForFilter,
  slurHit,
  usableChatQuotes,
} from './crude.ts'
import { CHAT_QUOTE_RULE, buildReviewPrompt } from './prompts.ts'
import { oct12Facts } from './test-fixtures.ts'
import { writeChecked, type ModelCall } from './writer.ts'

void test('slurs are hit, also with leet speak, stretched letters and spread-out letters', () => {
  assert.equal(slurHit('you are a nigger'), true)
  assert.equal(slurHit('n1gg3r'), true)
  assert.equal(slurHit('NIIIGGGER'), true)
  assert.equal(slurHit('n.i.g.g.e.r'), true)
  assert.equal(slurHit('what a faggot'), true)
  assert.equal(slurHit('so retarded'), true)
})

void test('clean hockey talk is not a slur or crude', () => {
  for (const t of [
    'We outshot them 31 to 18 and still lost.',
    'Great game, 455 shots on the season',
    'Dex Mercer is wrong, the power play was fine.',
    'That was a damn good pass',
    'what the hell was that line change',
    'Class act, assassin on the wing, Scunthorpe, Hancock, passage',
  ]) {
    assert.equal(slurHit(t), false, t)
    assert.equal(crudeHit(t), false, t)
  }
})

void test('crude words are hit: strong words, other crude words, and leet speak', () => {
  assert.equal(crudeHit('fuck u wade'), true)
  assert.equal(crudeHit('gord ur an asshole'), true)
  assert.equal(crudeHit('what a $h1t take'), true)
  assert.equal(crudeHit('kiss my ass'), true)
  assert.equal(crudeHit('shut up you dick'), true)
  assert.equal(crudeHit('#FuckMaraQuill'), true)
})

void test('a teammate whose name holds a crude word never counts', () => {
  const base = oct12Facts()
  const facts = { ...base, people: [{ ...base.people[0]!, name: 'Dick Hunter' }] }
  assert.equal(crudeHit('Dick Hunter scored twice'), true)
  assert.equal(crudeHitOutsideNames('Dick Hunter scored twice', facts), false)
  assert.equal(crudeHitOutsideNames('Dick Hunter is an asshole', facts), true)
})

void test('look-alikes map only inside a word with a letter', () => {
  assert.equal(normalizeForFilter('455 shots'), '455 shots')
  assert.equal(normalizeForFilter('4ss'), 'ass')
})

// ── Task 4 (story editor): crude quotes from #chel, Discord writers only ───────────────────────────

/** Two #chel chat lines a Discord writer got (`MemoryForWriter.chatQuotes`). */
const CHAT = ['Yo mommas seat is on my face', 'Skater A says this ref is a fucking joke']

void test('a quoted chat line may be crude', () => {
  assert.equal(
    crudeOutsideChatQuotes('Skater A put it best: "Yo mommas seat is on my face."', CHAT),
    false,
  )
  // curly quotes, other case, extra spaces; a part of a line is a quote of it too
  assert.equal(
    crudeOutsideChatQuotes('He called it “this   REF is a FUCKING joke” and moved on.', CHAT),
    false,
  )
  assert.equal(crudeOutsideChatQuotes('"is a fucking joke", Skater A says.', CHAT), false)
})

void test("the reporter's own crude words still fail", () => {
  // the reporter's own word, beside a quote that may be crude
  assert.equal(
    crudeOutsideChatQuotes('What a fucking night. "Yo mommas seat is on my face"', CHAT),
    true,
  )
  // a crude word in a quote of no stored line
  assert.equal(crudeOutsideChatQuotes('He said "this ref is a fucking clown"', CHAT), true)
  // a crude word with no quote marks, even when a stored line has it
  assert.equal(crudeOutsideChatQuotes('this ref is a fucking joke', CHAT), true)
  // a quote matches whole words only: "ass" is not a quote of "class"
  assert.equal(crudeOutsideChatQuotes('He said "ass"', ['Skater A has class']), true)
  // no stored line: the same as crudeHit
  assert.equal(crudeOutsideChatQuotes('"this ref is a fucking joke"', []), true)
  assert.equal(crudeOutsideChatQuotes('A clean line about "the power play"', []), false)
})

void test('a slur fails even inside a quote', () => {
  const lines = ['that ref is a faggot']
  assert.equal(crudeOutsideChatQuotes('He said "that ref is a faggot"', lines), true)
})

/** A fake model: writes `text` every time, and every review says ok. */
function writesAlways(text: string): { call: ModelCall; reqs: Parameters<ModelCall>[0][] } {
  const reqs: Parameters<ModelCall>[0][] = []
  const call: ModelCall = (req) => {
    reqs.push(req)
    return Promise.resolve({
      json: req.purpose === 'review' ? { ok: true, problems: [] } : { text },
      refused: false,
      model: 'claude-opus-5-5',
      usage: { input_tokens: 10, output_tokens: 5 },
    })
  }
  return { call, reqs }
}

function writeArgs(call: ModelCall) {
  return {
    call,
    system: 'SYS',
    user: 'USER',
    schema: { type: 'object' },
    parse: (v: unknown) => v as { text: string },
    check: () => ({ ok: true as const }),
    textForReview: (o: { text: string }) => o.text,
    maxWrites: 2,
    facts: oct12Facts('game'),
    record: () => Promise.resolve(),
  }
}

const QUOTED =
  'Skater A summed up the night: "Yo mommas seat is on my face, this ref is a fucking joke"'

void test('site writers get no chatQuotes (a game article call passes none)', async () => {
  // A game article (site) call: no chatQuotes, so the old gate holds and the crude quote fails
  // before any review.
  const site = writesAlways('By Mara Quill. Skater A said "this ref is a fucking joke".')
  const r = await writeChecked(writeArgs(site.call))
  assert.equal(r.ok, false)
  assert.ok(site.reqs.every((q) => q.purpose === 'write'))
  assert.ok(!r.ok && r.reason.includes(CRUDE_PROBLEM))
  // An empty list is the same as none.
  const empty = writesAlways('By Mara Quill. Skater A said "this ref is a fucking joke".')
  assert.equal((await writeChecked({ ...writeArgs(empty.call), chatQuotes: [] })).ok, false)
  assert.ok(empty.reqs.every((q) => q.purpose === 'write'))
})

void test('a Discord writer with chatQuotes: the crude quote passes the gate, the review is told why', async () => {
  const lines = ['Yo mommas seat is on my face, this ref is a fucking joke']
  const m = writesAlways(QUOTED)
  const r = await writeChecked({ ...writeArgs(m.call), chatQuotes: lines })
  assert.equal(r.ok, true)
  const review = m.reqs.find((q) => q.purpose === 'review')!
  assert.ok(review.user.includes(CHAT_QUOTE_RULE))
  assert.ok(review.user.includes(lines[0]!))
  // the reporter's own crude word still fails, with chat lines or not
  const own = writesAlways(`${QUOTED}. Fucking right.`)
  const r2 = await writeChecked({ ...writeArgs(own.call), chatQuotes: lines })
  assert.equal(r2.ok, false)
  assert.ok(own.reqs.every((q) => q.purpose === 'write'))
  // a slur inside a quote of a stored line fails too
  const slur = writesAlways('He said "that ref is a faggot"')
  const r3 = await writeChecked({ ...writeArgs(slur.call), chatQuotes: ['that ref is a faggot'] })
  assert.equal(r3.ok, false)
  assert.ok(slur.reqs.every((q) => q.purpose === 'write'))
})

// ── Task 4 fix round 1: a chat quote is the whole line or at least 4 words of it ──────────────────

void test('a chat quote needs the whole stored line or at least 4 words of it', () => {
  const lines = ['Skater A says this ref is a fucking joke', 'fucking shitshow']
  // one word of a longer line: not a chat quote, so the crude word counts
  assert.equal(crudeOutsideChatQuotes('Skater B played "fucking" awful', lines), true)
  // 3 words of a longer line: not a chat quote
  assert.equal(crudeOutsideChatQuotes('He said "a fucking joke"', lines), true)
  // 4 words of a longer line: a chat quote
  assert.equal(crudeOutsideChatQuotes('He said "is a fucking joke"', lines), false)
  // a whole short line (2 words): a chat quote
  assert.equal(crudeOutsideChatQuotes('His verdict: "Fucking shitshow."', lines), false)
  // one word of the 2-word line is not the whole line
  assert.equal(crudeOutsideChatQuotes('His verdict: "shitshow"', lines), true)
})

void test('usableChatQuotes drops empty and punctuation-only lines', () => {
  assert.deepEqual(usableChatQuotes(['', '  ', '!!! ...', 'gg boys']), ['gg boys'])
  assert.deepEqual(usableChatQuotes([]), [])
})

void test('a writer with only empty chat lines keeps the old gate and the old review', async () => {
  const m = writesAlways('By Mara Quill. Skater A said "this ref is a fucking joke".')
  const r = await writeChecked({ ...writeArgs(m.call), chatQuotes: ['', ' ... '] })
  assert.equal(r.ok, false)
  assert.ok(!r.ok && r.reason.includes(CRUDE_PROBLEM))
  assert.ok(m.reqs.every((q) => q.purpose === 'write'))
})

void test('review rule 12 with chat lines keeps the ban on swearing aimed at a person', () => {
  const review = buildReviewPrompt({
    facts: oct12Facts('game'),
    text: 'Skater B played "fucking" awful',
    criticized: [],
    chatQuotes: ['Skater A says this ref is a fucking joke'],
  })
  const rule12 = review.split('\n').find((l) => l.startsWith('12. '))!
  assert.ok(rule12.includes(CHAT_QUOTE_RULE))
  assert.ok(rule12.includes('any swearing aimed at a person'))
  assert.ok(
    rule12.includes(
      'Swearing aimed at a person is still a problem, except as the member wrote it in the quoted line',
    ),
  )
  assert.ok(
    rule12.includes('a quote of fewer than 4 words that is not a whole line is not a chat quote'),
  )
})
