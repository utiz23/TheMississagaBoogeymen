import test from 'node:test'
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import {
  REPORTERS,
  REPORTER_IDS,
  lockedRulesBlock,
  pairAttitude,
  type MemoryForWriter,
  type NewsFacts,
} from '@eanhl/db/news'
import { REPLY_JABS } from './fact-check.ts'
import {
  buildArticleUserPrompt,
  buildFeatureUserPrompt,
  spotlightPlayer,
  buildGameUserPrompt,
  buildReactionUserPrompt,
  reactionItemText,
  buildReviewPrompt,
  claimLinesOfNotes,
  buildSystemPrompt,
  reporterVoice,
  ANSWERS_ARE_DATA,
  fencedAnswer,
  capFactsForPrompt,
  criticizedTonightLine,
  setCriticizedTonight,
  EMPTY_DESK_CONTEXT,
  BACKGROUND_FACTS,
  DESK_CONTEXT_END,
  DESK_CONTEXT_START,
  PRESS_ROOM_START,
  PINNED_START,
  buildGameArticleUserPrompt,
  deskContextBlock,
  setDeskContext,
  storyFacts,
  stableStringify,
  whenLine,
} from './prompts.ts'
import { MEMORY_END, MEMORY_START } from '../memory/format.ts'
import { oct12Facts } from './test-fixtures.ts'
import { ANGLE_TEXT, type PostAssignment } from './assign.ts'

const recap = (reporter: PostAssignment['reporter']): PostAssignment => ({
  reporter,
  angle: 'recap',
  replyTo: null,
  factId: null,
  takeId: null,
})
const one = (reporter: PostAssignment['reporter']) => [recap(reporter)]
const reply = (reporter: PostAssignment['reporter'], to: number): PostAssignment => ({
  reporter,
  angle: 'reply',
  replyTo: to,
  factId: null,
  takeId: null,
})

const all = REPORTER_IDS.map((id) => REPORTERS[id])

void test('stableStringify sorts keys at every depth, keeps array order', () => {
  assert.equal(
    stableStringify({ b: 1, a: { d: [3, 1], c: null } }),
    '{"a":{"c":null,"d":[3,1]},"b":1}',
  )
})

void test('system prompt: stable, has the rules and every voice', () => {
  const s = buildSystemPrompt(all)
  assert.equal(s, buildSystemPrompt(all))
  for (const r of all) {
    assert.ok(s.includes(r.name))
    assert.ok(s.includes(r.voice))
  }
  for (const needle of [
    'fact sheet',
    'quote',
    'invent',
    'easy',
    'no @',
    'hashtag',
    'emoji',
    'hockey',
    'people',
  ]) {
    assert.ok(s.toLowerCase().includes(needle.toLowerCase()), needle)
  }
})

void test('capFactsForPrompt: 12 unlocks (card first), 10 milestones; originals untouched', () => {
  const f = oct12Facts()
  const unlocks = Array.from({ length: 20 }, (_, i) => ({
    playerId: 1,
    name: 'Skater A',
    text: i === 15 ? 'Elite Card level 3' : `Badge number ${String(i)}`,
  }))
  const milestones = Array.from({ length: 15 }, (_, i) => ({
    playerId: 1,
    name: 'Skater A',
    stat: 'goals' as const,
    value: i,
  }))
  const big: NewsFacts = { ...f, unlocks, milestones }
  const capped = capFactsForPrompt(big)
  assert.equal(capped.unlocks.length, 12)
  assert.equal(capped.unlocks[0]!.text, 'Elite Card level 3')
  assert.equal(capped.milestones.length, 10)
  assert.equal(big.unlocks.length, 20)
  assert.equal(big.milestones.length, 15)
})

void test('capFactsForPrompt: round milestones survive the cap; ties keep sheet order (A5)', () => {
  const f = oct12Facts()
  const m = (stat: 'goals' | 'assists' | 'points' | 'games', value: number, playerId = 1) => ({
    playerId,
    name: playerId === 1 ? 'Skater A' : 'Skater B',
    stat,
    value,
  })
  // Twelve small ones first in sheet order, then the round numbers that must survive the cap.
  const small = Array.from({ length: 12 }, (_, i) => m('goals', 25, i % 2 === 0 ? 1 : 2))
  const big: NewsFacts = {
    ...f,
    milestones: [
      ...small,
      m('games', 100),
      m('assists', 50),
      m('points', 100),
      m('goals', 100, 2),
      m('points', 50, 2),
    ],
  }
  const capped = capFactsForPrompt(big)
  assert.equal(capped.milestones.length, 10)
  assert.deepEqual(
    capped.milestones.slice(0, 5).map((x) => [x.stat, x.value, x.playerId]),
    [
      ['points', 100, 1],
      ['goals', 100, 2],
      ['games', 100, 1],
      ['points', 50, 2],
      ['assists', 50, 1],
    ],
  )
  // (Spec 12.7 tiers give the same head here: 100s, then 50s, points first.)
  // Ties keep the sheet order.
  assert.deepEqual(
    capped.milestones.slice(5).map((x) => x.playerId),
    [1, 2, 1, 2, 1],
  )
  // The sheet itself is untouched.
  assert.equal(big.milestones[0]!.value, 25)
})

void test('game prompt: sheet JSON, both reporters, reply note, no forbidden data', () => {
  const f = oct12Facts()
  const p = buildGameUserPrompt({ facts: f, posts: [recap('mercer'), reply('barlow', 0)] })
  assert.ok(p.includes(stableStringify({ ...capFactsForPrompt(f), topFacts: [] })))
  assert.ok(p.includes('Dex Mercer'))
  assert.ok(p.includes('Wade Barlow'))
  assert.ok(p.includes("Dex Mercer's takes rarely survive the numbers"))
  assert.ok(p.includes('280'))
  assert.ok(!p.includes('forbiddenNames'))
  assert.ok(!p.includes('Hidden Hank'))
})

void test('game prompt with one reporter says so', () => {
  const p = buildGameUserPrompt({ facts: oct12Facts(), posts: one('barlow') })
  assert.ok(p.includes('Wade Barlow'))
  assert.ok(/exactly one post/i.test(p))
})

void test('article prompt: reporter, kind, word range, own recent pieces', () => {
  const p = buildArticleUserPrompt({
    facts: oct12Facts('night'),
    reporter: REPORTERS.quill,
    ctx: {
      ...EMPTY_DESK_CONTEXT,
      ownRecent: {
        quill: [{ kind: 'article', text: 'Old Headline — Old summary.', night: '2026-10-05' }],
      },
    },
  })
  assert.ok(p.includes('Mara Quill'))
  assert.ok(p.includes('250'))
  assert.ok(p.includes('450'))
  assert.ok(p.includes('Old Headline'))
  assert.ok(p.includes('2026-10-05'))
  // A one-game night is shorter (spec §12.12-7).
  const single = oct12Facts('night')
  single.games = [single.games[0]!]
  assert.ok(
    buildArticleUserPrompt({ facts: single, reporter: REPORTERS.quill }).includes('120 to 200'),
  )
})

void test('review prompt: the text, the sheet, the three checks', () => {
  const p = buildReviewPrompt({
    facts: oct12Facts(),
    text: 'Some text to review.',
    criticized: [],
  })
  assert.ok(p.includes('Some text to review.'))
  assert.ok(p.includes(stableStringify(capFactsForPrompt(oct12Facts()))))
  for (const needle of ['quote', 'event', 'personal'])
    assert.ok(p.toLowerCase().includes(needle), needle)
  // R16 follow-up: the reviewer checks unlisted names and stats written in words
  assert.ok(p.includes('who is not in the sheet'))
  assert.ok(p.includes('people[].name'))
  assert.ok(p.includes('Wade Barlow'))
  assert.ok(p.includes('hat trick'))
  assert.ok(p.includes('shutout'))
  assert.ok(!p.includes('were already checked by a program'))
})

void test('system prompt: unnamed teammates are teammates, never named or singled out (F1)', () => {
  const s = buildSystemPrompt(all)
  assert.ok(s.includes('"unnamedTeammates"'))
  assert.ok(s.includes('They are teammates, not guests'))
  assert.ok(s.includes('Never name them, hint at who they are, or single them out'))
  assert.ok(s.includes('"guestCount" is the number of players from outside the club'))
})

void test('system prompt: goals by people not on the sheet are in unnamedGoals / unnamedAssists (T1)', () => {
  const s = buildSystemPrompt(all)
  assert.ok(
    s.includes(
      'Goals and assists by people not named on the sheet are in "unnamedGoals" / "unnamedAssists" of each game. Never say a named player\'s goal was the only goal, or that a named player did something alone, unless the sheet shows it.',
    ),
  )
})

void test('system prompt: a tactical point must name its number; no described plays (T2)', () => {
  const s = buildSystemPrompt(all)
  assert.ok(
    s.includes(
      'A tactical point must name the number it comes from. Do not describe plays, movements, positions on the ice or sequences; the sheet has none.',
    ),
  )
})

void test('voices: tactical points come from the numbers, never from described plays (T2)', () => {
  const s = buildSystemPrompt(all)
  const numbersOnly =
    'drawn from the numbers on the sheet (shots, time on attack, passing %, power play, hits, period scores, goals for and against) and stated as what those numbers show, never as a described play, movement, lane, zone entry or sequence'
  assert.ok(s.includes(`Every article makes one point about tactics ${numbersOnly}.`), 'Barlow')
  assert.ok(s.includes(`Her tactical points are ${numbersOnly}.`), 'Halberd')
  assert.ok(!s.includes('one tactical observation'))
  assert.ok(!s.includes('sequence breakdown'))
  assert.ok(!REPORTERS.halberd.voice.includes('pressure release'))
  assert.ok(!REPORTERS.halberd.voice.includes('rotation'))
  assert.ok(!REPORTERS.halberd.voice.includes('coverage'))
})

void test('system prompt: never a YYYY-MM-DD date; weekday or month and day (c1)', () => {
  const s = buildSystemPrompt(all)
  assert.ok(s.includes('Never write a date as YYYY-MM-DD; use the weekday, or the month and day'))
  assert.ok(s.includes('off-ice events or places'))
  assert.ok(s.includes('what a player wanted, felt or thought'))
})

void test('whenLine: the night in words; a week names its start and its game nights (c1)', () => {
  const g = oct12Facts('game')
  assert.equal(whenLine(g), 'The night: Monday, October 12.')
  assert.equal(whenLine(oct12Facts('night')), 'The night: Monday, October 12.')
  const w: NewsFacts = {
    ...oct12Facts('week'),
    key: '2026-10-12',
    games: [
      { ...g.games[0]!, night: '2026-10-15' },
      { ...g.games[0]!, night: '2026-10-13' },
      { ...g.games[0]!, night: '2026-10-15' },
    ],
  }
  assert.equal(
    whenLine(w),
    'The week starts on Monday, October 12. Game nights: Tuesday, October 13; Thursday, October 15.',
  )
})

void test('game and article prompts carry the night label, never only the ISO key (c1)', () => {
  const game = buildGameUserPrompt({ facts: oct12Facts(), posts: one('barlow') })
  assert.ok(game.includes('The night: Monday, October 12.'))
  const article = buildArticleUserPrompt({ facts: oct12Facts('night'), reporter: REPORTERS.quill })
  assert.ok(article.includes('The night: Monday, October 12.'))
})

void test('article prompt: headline at most 120 characters, dek at most 160 (M7)', () => {
  const p = buildArticleUserPrompt({ facts: oct12Facts('night'), reporter: REPORTERS.quill })
  assert.ok(p.includes('headline: a short headline, at most 120 characters, in sentence case'))
  assert.ok(p.includes('dek: one line under the headline, at most 160 characters'))
})

void test('review prompt: clubs only from games[].opponentName; off-ice places; feelings (M5, c2)', () => {
  const p = buildReviewPrompt({ facts: oct12Facts(), text: 'x', criticized: [] })
  assert.ok(!p.includes('Opponent club names are fine'))
  assert.ok(p.includes('A club that is not in games[].opponentName'))
  for (const needle of ['group chat', 'practice', 'locker room', 'the bench', 'travel']) {
    assert.ok(p.includes(needle), needle)
  }
  assert.ok(p.includes('A claim about what a player wanted, felt or thought.'))
})

void test('system prompt: the goal timeline may be used, with no play details (B1)', () => {
  const s = buildSystemPrompt(all)
  assert.ok(
    s.includes(
      'When a game has a goal timeline, you may say in which period and at which clock time a goal came, who scored it for the Boogeymen and who assisted, and that an opponent scored. clockMeaning says whether the clock counts up (elapsed) or down (remaining). Do not describe how a goal was scored — the timeline has no play details.',
    ),
  )
})

void test('review prompt: every reporter of the cast may be named (rev 2 fix)', () => {
  const p = buildReviewPrompt({ facts: oct12Facts(), text: 'x', criticized: [] })
  for (const id of REPORTER_IDS) assert.ok(p.includes(REPORTERS[id].name), id)
  assert.ok(p.includes('Gord Pettibone'))
  assert.ok(p.includes('Lyle Bergstrom'))
  assert.ok(!/seven reporters/.test(p))
})

void test('capFactsForPrompt: 100s, then 50s, then the rest; points first; then value (spec 12.7)', () => {
  const m = (stat: 'goals' | 'assists' | 'points' | 'games', value: number) => ({
    playerId: 1,
    name: 'Skater A',
    stat,
    value,
  })
  const ten: NewsFacts = {
    ...oct12Facts(),
    milestones: [
      m('games', 125),
      m('goals', 75),
      m('goals', 50),
      m('games', 200),
      m('points', 100),
      m('points', 75),
      m('assists', 150),
      m('points', 150),
      m('goals', 100),
      m('assists', 25),
    ],
  }
  const label = (x: { stat: string; value: number }) => `${x.stat} ${String(x.value)}`
  const order = capFactsForPrompt(ten).milestones.map(label)
  assert.deepEqual(order, [
    'points 100',
    'goals 100',
    'games 200',
    'points 150',
    'goals 50',
    'assists 150',
    'points 75',
    'goals 75',
    'assists 25',
    'games 125',
  ])
  assert.ok(order.indexOf('games 125') > order.indexOf('points 100'))
  assert.ok(order.indexOf('games 125') > order.indexOf('goals 50'))
  // Over the cap, the plain ones go first: games 125 is dropped, every 100 and 50 stays.
  const twelve: NewsFacts = {
    ...ten,
    milestones: [...ten.milestones, m('points', 25), m('goals', 25)],
  }
  const capped = capFactsForPrompt(twelve).milestones.map(label)
  assert.equal(capped.length, 10)
  assert.ok(!capped.includes('games 125'))
  for (const keep of [
    'points 100',
    'goals 100',
    'games 200',
    'points 150',
    'goals 50',
    'assists 150',
  ]) {
    assert.ok(capped.includes(keep), keep)
  }
})

void test('review prompt: goal timeline facts are allowed (B1)', () => {
  const p = buildReviewPrompt({ facts: oct12Facts(), text: 'x', criticized: [] })
  assert.ok(
    p.includes(
      'Facts from a game\'s "goals" timeline are allowed: the period and clock of a goal, who scored it for the Boogeymen, who assisted, and that an opponent scored. How a goal was scored is not on the sheet.',
    ),
  )
})

void test('game prompt: the first post is the recap — result, score, scorers, one key number (rev 2, B1)', () => {
  const p = buildGameUserPrompt({ facts: oct12Facts(), posts: one('barlow') })
  assert.ok(/exactly one post/i.test(p))
  assert.ok(p.includes('the recap of the game'))
  assert.ok(p.includes('the result and the score'))
  assert.ok(p.includes('who scored for the Boogeymen'))
  assert.ok(p.includes('"a guest"'))
  assert.ok(p.includes('"an opponent"'))
  assert.ok(p.includes('exactly one key number'))
  assert.ok(p.includes('goal timeline'))
})

void test('game prompt: the second post reacts or replies and does not repeat the recap (rev 2, B1)', () => {
  const standalone = buildGameUserPrompt({
    facts: oct12Facts(),
    posts: [recap('vale'), { ...recap('barlow'), angle: 'number' }],
  })
  assert.ok(standalone.includes('1. The recap, as Rico Vale'))
  assert.ok(
    standalone.includes('2. As Wade Barlow (id "barlow") of Boogeymen Beat, angle "number"'),
  )
  assert.ok(standalone.includes('do not repeat the score line or the list of scorers'))
  const replied = buildGameUserPrompt({
    facts: oct12Facts(),
    posts: [recap('mercer'), reply('barlow', 0)],
  })
  assert.ok(replied.includes('angle "reply": a reply to the post named below'))
  assert.ok(replied.includes('It answers post 1 by Dex Mercer directly'))
  assert.ok(replied.includes("Wade Barlow thinks Dex Mercer's takes rarely survive the numbers."))
})

void test('prompts carry the pile-on line; the review checks unlisted harsh criticism (rev 2, B4)', () => {
  assert.equal(
    criticizedTonightLine([]),
    'Already criticised harshly tonight: nobody. Do not criticise these people harshly again tonight; take another angle on them.',
  )
  assert.equal(
    criticizedTonightLine(['Skater A', 'Goalie G']),
    'Already criticised harshly tonight: Skater A, Goalie G. Do not criticise these people harshly again tonight; take another angle on them.',
  )
  const game = buildGameUserPrompt({
    facts: oct12Facts(),
    posts: one('barlow'),
    ctx: { ...EMPTY_DESK_CONTEXT, criticizedTonight: ['Skater A'] },
  })
  assert.ok(game.includes(criticizedTonightLine(['Skater A'])))
  const article = buildArticleUserPrompt({ facts: oct12Facts('night'), reporter: REPORTERS.quill })
  assert.ok(article.includes(criticizedTonightLine([])))
  assert.ok(article.includes('- criticized, zeroCalled, stances, takesUsed: '))
  // The backfill swaps the line once the earlier items of the night are known.
  assert.equal(
    setCriticizedTonight(game, ['Goalie G']).split(criticizedTonightLine(['Goalie G'])).length,
    2,
  )
  assert.ok(!setCriticizedTonight(game, ['Goalie G']).includes(criticizedTonightLine(['Skater A'])))
  assert.equal(setCriticizedTonight('no line here', ['Goalie G']), 'no line here')

  const sys = buildSystemPrompt(all)
  assert.ok(sys.includes('"criticized"'))
  assert.ok(sys.includes('at most one harsh piece about the same player per night'))

  const r = buildReviewPrompt({ facts: oct12Facts(), text: 'x', criticized: ['Skater A'] })
  assert.ok(r.includes('The writer listed these people as criticised harshly: Skater A.'))
  assert.ok(r.includes('Harsh criticism of a player who is not on that list'))
  const none = buildReviewPrompt({ facts: oct12Facts(), text: 'x', criticized: [] })
  assert.ok(none.includes('The writer listed these people as criticised harshly: nobody.'))
})

// ── Weekly features (rev 2, B3) ─────────────────────────────────────────────

function weekPlayer(name: string, playerId: number, points: number) {
  return {
    playerId,
    name,
    games: 2,
    goals: points,
    assists: 0,
    points,
    shots: 5,
    hits: 1,
    titleGoals: 10,
    titleAssists: 10,
    titlePoints: 20,
    titleGames: 30,
  }
}

void test('spotlight: the named player with a milestone this week, else the most points', () => {
  const w = oct12Facts('week')
  assert.equal(spotlightPlayer(w), 'Skater B') // goals 25 milestone
  const noMilestone: NewsFacts = {
    ...w,
    milestones: [],
    weekPlayers: [weekPlayer('Skater A', 1, 3), weekPlayer('Goalie G', 3, 5)],
  }
  assert.equal(spotlightPlayer(noMilestone), 'Goalie G')
  assert.equal(spotlightPlayer({ ...w, milestones: [], weekPlayers: [] }), null)
  // The biggest milestone first, as the prompt cap orders them.
  const two: NewsFacts = {
    ...w,
    milestones: [
      { playerId: 2, name: 'Skater B', stat: 'goals', value: 25 },
      { playerId: 1, name: 'Skater A', stat: 'points', value: 100 },
    ],
  }
  assert.equal(spotlightPlayer(two), 'Skater A')
})

void test('feature prompt: kind instructions, 600-900 words, prediction and receipt (rev 2, B3)', () => {
  const facts = oct12Facts('week')
  const base = { facts, previousPrediction: null }
  const trend = buildFeatureUserPrompt({ ...base, reporter: REPORTERS.quill, kind: 'trend' })
  assert.ok(trend.includes(stableStringify({ ...capFactsForPrompt(facts), topFacts: [] })))
  assert.ok(trend.includes('The week starts on Monday, October 12.'))
  assert.ok(trend.includes('as Mara Quill (id "quill")'))
  assert.ok(trend.includes('"history"'))
  assert.ok(trend.includes('600 to 900 words'))
  assert.ok(trend.includes('- prediction: '))
  assert.ok(trend.includes('no digits and no number words'))
  assert.ok(trend.includes("Last week's prediction: none."))
  assert.ok(trend.includes('- receipt: an empty string'))
  assert.ok(trend.includes('- receiptVerdict: "none".'))

  const spot = buildFeatureUserPrompt({ ...base, reporter: REPORTERS.voss, kind: 'spotlight' })
  assert.ok(spot.includes('Spotlight player: Skater B.'))
  assert.ok(spot.includes('"weekPlayers"'))
  const notes = buildFeatureUserPrompt({ ...base, reporter: REPORTERS.pettibone, kind: 'notes' })
  assert.ok(notes.includes('10 to 15 short separate items'))
  assert.ok(notes.includes('each item is one paragraph'))
  const big = buildFeatureUserPrompt({ ...base, reporter: REPORTERS.bergstrom, kind: 'bigpicture' })
  assert.ok(big.includes('the big picture, then the evidence'))
  assert.ok(big.includes('a firm verdict'))
  const rink = buildFeatureUserPrompt({ ...base, reporter: REPORTERS.rink, kind: 'rink' })
  assert.ok(rink.includes('Father Rink'))

  const withPrev = buildFeatureUserPrompt({
    ...base,
    reporter: REPORTERS.quill,
    kind: 'trend',
    previousPrediction: 'Someone finally beats the goalie.',
  })
  assert.ok(withPrev.includes(`Last week's prediction: "Someone finally beats the goalie."`))
  assert.ok(
    withPrev.includes("- receipt: one or two sentences that restate last week's prediction"),
  )
  assert.ok(withPrev.includes('only from this sheet'))
  assert.ok(
    withPrev.includes(
      '- receiptVerdict: "hit" when the prediction came true, "miss" when it did not.',
    ),
  )
})

void test('system prompt (C3a.2): every writing rule of spec §12.8-§12.19', () => {
  const s = buildSystemPrompt(all)
  for (const needle of [
    // AI goalies: named, praise/blame allowed, not teammates.
    'Matteo Lehmann and Jonas Wagner',
    'Praise and blame of their numbers are allowed',
    'They are not teammates and not club members',
    // Labels.
    'Labels are binding.',
    'No drama that no label supports.',
    'The result label ("games[].context.result") sets the mood',
    'Typical patterns are not news.',
    // Ended early, plus-minus, positions, TOA in seconds.
    'give it one neutral line with the result and the score only',
    'Never cite plus-minus or game score',
    '"games[].players[].position": F forward, D defence, G goalie',
    'is in SECONDS',
    'never as a clock time',
    // Fairness.
    'Never for a D or a G. At most one per night',
    '"zeroCalled"',
    'Penalty minutes only when a player has 10 or more, and at most once a night.',
    "A reply argues with a number from the sheet. No remarks about the other reporter's motives, clicks",
    '"takesUsed"',
    'never two "weaker player" takes in one piece',
    '"stances"',
    // Craft and style.
    'At most 3 numbers in a sentence: digits, number words ("two") and clock times all count; the mode names 3s and 6s do not.',
    'An article never opens with the date and the record.',
    'sentence case',
    'The dek never repeats the headline.',
    'Each milestone gets its own sentence',
    'never write "we", "us", "our" or "ours"',
    'Scores winner first',
    '"83.1%"',
    '"40-11-5"',
    '"Friday, May 8"',
    'lore',
    'invent nothing around it',
    'mild swearing (hell, damn, crap) only for Dex Mercer, Gord Pettibone and Rico Vale',
    'Never a slur',
    'Winning fixes almost everything.',
    'never called luck',
    'keep their caveats',
    'at most about one article in three ends with one',
  ]) {
    assert.ok(s.includes(needle), needle)
  }
  // The old "no praise or blame" AI goalie rule is gone, and no rule says "us".
  assert.ok(!s.includes('get no praise or blame'))
  assert.ok(!/for us\b|against us\b/.test(s))
})

// ── C3a.3: prompt context ───────────────────────────────────────────────────

function ranked(n: number): NewsFacts {
  const f = oct12Facts('game')
  f.topFacts = Array.from({ length: n }, (_, i) => ({
    id: `f${String(i)}`,
    text: `Ranked fact ${String(i)}`,
    weight: 100 - i,
    subject: i === 0 ? 'Skater A' : null,
  }))
  return f
}

void test('C3a.3 story: the top 5 facts are the story, the rest background; the sheet JSON has no topFacts', () => {
  const f = ranked(8)
  const p = buildArticleUserPrompt({ facts: { ...f, kind: 'night' }, reporter: REPORTERS.quill })
  const story = p.slice(p.indexOf('The story'), p.indexOf('Background facts'))
  for (let i = 0; i < 5; i++) assert.ok(story.includes(`Ranked fact ${String(i)}`), String(i))
  assert.ok(!story.includes('Ranked fact 5'))
  assert.ok(p.slice(p.indexOf('Background facts')).includes('Ranked fact 7'))
  assert.ok(!p.includes('"topFacts":[{'))
  assert.deepEqual(
    storyFacts(f, 5, new Set(['f0', 'f2'])).map((x) => x.id),
    ['f1', 'f3', 'f4', 'f5', 'f6'],
  )
})

void test("C3a.3 game posts: each extra post names its own fact; the story starts with the posts' facts", () => {
  const f = ranked(10)
  const p = buildGameUserPrompt({
    facts: f,
    posts: [
      { ...recap('barlow'), factId: 'f0' },
      { reporter: 'quill', angle: 'number', replyTo: null, factId: 'f1', takeId: null },
      { reporter: 'vale', angle: 'joke', replyTo: null, factId: 'f2', takeId: null },
    ],
  })
  assert.ok(
    p.includes(
      'angle "number": one number on the sheet and what it says. Its fact: "Ranked fact 1".',
    ),
  )
  assert.ok(p.includes('angle "joke"'))
  assert.ok(p.includes('Its fact: "Ranked fact 2".'))
  assert.ok(p.includes('Write exactly 3 posts, in this order:'))
})

void test("angle rule: the facts on a post's point are listed with it only; a reply answers, never restates", () => {
  // The shape of a real 2-3 loss (cast v2 dry run, 12-24, names replaced): three ids on one
  // player's ended streak, which three posts repeated before the fix.
  const f = oct12Facts('game')
  const shape: [string, string, number, string | null][] = [
    ['g9001:p2:pay:quiet', 'Pay vs play: Skater B, 0 points, a quiet night', 55, 'Skater B'],
    [
      'thread:player-hot:2@2026-12-18',
      "Thread (closed tonight): Skater B's streak ended",
      45,
      'Skater B',
    ],
    ['g9001:p2:streak:points:ended', 'Skater B: 13-game point streak ended', 23, 'Skater B'],
    ['g9001:rematch', 'Rematch with Opponent X: 1-0-0 before this game', 15, 'Opponent X'],
    ['g9001:p2:streak:goals:ended', 'Skater B: 3-game goal streak ended', 11, 'Skater B'],
    ['g9001:label:hitsAgainst', 'Team hits against 0: unusually low', 8, null],
    ['g9001:p1:quiet:points', 'Skater A: 0 points, quiet for him', 8, 'Skater A'],
  ]
  f.topFacts = shape.map(([id, text, weight, subject]) => ({ id, text, weight, subject }))
  const p = buildGameUserPrompt({
    facts: f,
    posts: [
      { ...recap('barlow'), factId: 'g9001:p2:pay:quiet' },
      {
        reporter: 'bergstrom',
        angle: 'history',
        replyTo: null,
        factId: 'g9001:rematch',
        takeId: null,
      },
      {
        reporter: 'vale',
        angle: 'counterpoint',
        replyTo: 0,
        factId: 'g9001:label:hitsAgainst',
        takeId: null,
      },
      {
        reporter: 'rink',
        angle: 'player',
        replyTo: null,
        factId: 'g9001:p1:quiet:points',
        takeId: null,
      },
      { reporter: 'voss', angle: 'big picture', replyTo: null, factId: null, takeId: null },
    ],
  })
  const lines = p.split('\n')
  const recapLine = lines.find((l) => l.startsWith('1. The recap'))!
  assert.ok(
    recapLine.includes(
      'Its key number comes from: "Pay vs play: Skater B, 0 points, a quiet night".',
    ),
  )
  for (const t of [
    '13-game point streak ended',
    '3-game goal streak ended',
    "Skater B's streak ended",
  ]) {
    assert.ok(recapLine.includes(t), t)
    // Listed once in the post plan: never in the shared story or background facts.
    const story = p.slice(p.indexOf('The story ('))
    assert.ok(!story.slice(0, story.indexOf('Threads')).includes(t), `${t} in the shared story`)
  }
  const counter = lines.find((l) => l.startsWith('3. '))!
  assert.ok(
    counter.includes(
      "It answers that post's point with its own fact; it does not restate that post's point or number.",
    ),
  )
  const own = lines.find((l) => l.startsWith('5. '))!
  assert.ok(own.includes('It finds its own point on the sheet'))
  // A post without a fact is told whose stories the other posts have (game 3550: a second post on
  // the defenceman another post had).
  // Only players: the opponent of a rematch fact is no player another post "has".
  assert.ok(own.includes('Not about Skater B, Skater A: other posts have them.'), own)
  // A reply without a fact may answer its target's player: that one is not on its list.
  const answering = buildGameUserPrompt({
    facts: f,
    posts: [
      { ...recap('barlow'), factId: 'g9001:p2:pay:quiet' },
      {
        reporter: 'vale',
        angle: 'player',
        replyTo: null,
        factId: 'g9001:p1:quiet:points',
        takeId: null,
      },
      { reporter: 'mercer', angle: 'reply', replyTo: 1, factId: null, takeId: null },
    ],
  })
  const third = answering.split('\n').find((l) => l.startsWith('3. '))!
  assert.ok(third.includes('Not about Skater B: other posts have them.'), third)
  assert.ok(!lines.find((l) => l.startsWith('2. '))!.includes('It finds its own point'))
  assert.ok(p.includes("a post's fact and the facts listed with it are that post's alone"))
})

void test("angle rule: a game that ended early keeps the recap's same-point facts in the story", () => {
  const f = oct12Facts('game')
  f.games = f.games.map((g) => ({ ...g, endedEarly: true }))
  f.topFacts = [
    {
      id: 'g1:p2:pay:quiet',
      text: 'Pay vs play: Skater B, a quiet night',
      weight: 55,
      subject: 'Skater B',
    },
    {
      id: 'g1:p2:streak:points:ended',
      text: 'Skater B: point streak ended',
      weight: 23,
      subject: 'Skater B',
    },
    {
      id: 'g1:label:hitsAgainst',
      text: 'Team hits against 0: unusually low',
      weight: 8,
      subject: null,
    },
  ]
  const p = buildGameUserPrompt({
    facts: f,
    posts: [
      { ...recap('barlow'), factId: 'g1:p2:pay:quiet' },
      {
        reporter: 'vale',
        angle: 'number',
        replyTo: null,
        factId: 'g1:label:hitsAgainst',
        takeId: null,
      },
    ],
  })
  const recapLine = p.split('\n').find((l) => l.startsWith('1. The recap'))!
  // The recap of an early end has the score only: no key number and no "may also use" line ...
  assert.ok(!recapLine.includes('Skater B'), recapLine)
  // ... so the facts it would own stay in the story, where the sheet's facts must be.
  assert.ok(p.slice(p.indexOf('The story (')).includes('Skater B: point streak ended'))
})

void test('angle rule: mentions take full names, never a reporter id; the mode post draws no rule', () => {
  const p = buildGameUserPrompt({
    facts: oct12Facts('game'),
    posts: [recap('barlow'), reply('vale', 0)],
  })
  assert.ok(
    p.includes(
      'In "mentions", write a person as in people[].name and a reporter by full name ("Dex Mercer"), never by id.',
    ),
  )
  assert.ok(ANGLE_TEXT.mode.includes('about this game only'))
  assert.ok(ANGLE_TEXT.mode.includes('no rule or lesson about the mode'))
})

void test('C3a.3 threads and stances; takes only for the request reporters, mild for Go easy', () => {
  const f = oct12Facts('game')
  f.threads = [
    {
      key: 'pp-drought@2026-10-08',
      kind: 'pp-drought',
      subject: null,
      since: '2026-10-08',
      status: 'open',
      summary: 'No PP goal in 3 games.',
    },
  ]
  f.stances = [
    {
      threadKey: 'pp-drought@2026-10-08',
      reporter: 'quill',
      stance: 'It ends soon.',
      night: '2026-10-08',
    },
  ]
  const take = {
    id: 9,
    reporter: 'mercer' as const,
    critics: ['pettibone' as const],
    defender: 'quill' as const,
    playerId: 2,
    player: 'Skater B',
    take: 'Invented: he hides in the big games.',
    spread: 'a few' as const,
    dataAngle: 'points in one-goal games',
    intensity: 1,
    mild: true,
  }
  const p = buildGameUserPrompt({
    facts: f,
    posts: one('pettibone'),
    ctx: { ...EMPTY_DESK_CONTEXT, takes: [take] },
  })
  assert.ok(p.includes('- pp-drought@2026-10-08: No PP goal in 3 games. (open)'))
  assert.ok(p.includes('- Mara Quill on pp-drought@2026-10-08: "It ends soon."'))
  assert.ok(p.includes('- Take 9 on Skater B: Invented: he hides in the big games.'))
  assert.ok(p.includes('critics: Dex Mercer, Gord Pettibone (a few of the desk share it)'))
  assert.ok(p.includes('defender: Mara Quill'))
  assert.ok(p.includes('data angle: points in one-goal games'))
  assert.ok(p.includes('Skater B is at press level "easy": keep it mild'))
  // Not for a reporter who neither holds nor answers it.
  const other = buildGameUserPrompt({
    facts: f,
    posts: one('barlow'),
    ctx: { ...EMPTY_DESK_CONTEXT, takes: [take] },
  })
  assert.ok(!other.includes('Take 9'))
})

void test('C3a.3 desk context: own last 5 pieces, zero call-outs, the night posts; swapped as one block', () => {
  const own = Array.from({ length: 7 }, (_, i) => ({
    kind: 'post' as const,
    text: `Old post ${String(i)}`,
    night: '2026-10-05',
  }))
  const ctx = {
    criticizedTonight: ['Skater A'],
    zeroCalledTonight: [],
    zeroCalledPrevious: ['Skater B'],
    ownRecent: { quill: own },
    nightPosts: [{ reporter: 'barlow', text: 'Barlow said 14 shots.' }],
  }
  const block = deskContextBlock(ctx, ['quill'])
  assert.ok(block.startsWith(DESK_CONTEXT_START))
  assert.ok(block.endsWith(DESK_CONTEXT_END))
  assert.ok(
    block.includes("Mara Quill's own last pieces, newest first. Do not repeat their phrasing"),
  )
  assert.ok(block.includes('Old post 4'))
  assert.ok(!block.includes('Old post 5'), 'at most 5')
  assert.ok(block.includes('Zero call-outs tonight: nobody.'))
  assert.ok(block.includes('Zero call-outs last night: Skater B.'))
  assert.ok(
    block.includes(
      "Tonight's posts, oldest first. Reuse their numbers only to draw a new conclusion:",
    ),
  )
  assert.ok(block.includes('- Wade Barlow: Barlow said 14 shots.'))
  const night = buildArticleUserPrompt({ facts: oct12Facts('night'), reporter: REPORTERS.quill })
  assert.ok(night.includes("Tonight's posts: none."))
  const swapped = setDeskContext(night, ctx, ['quill'])
  assert.ok(swapped.includes('Barlow said 14 shots.'))
  assert.equal(swapped.split(DESK_CONTEXT_START).length, 2)
  assert.equal(setDeskContext('no block', ctx, ['quill']), 'no block')
})

void test('C3a.7 game article prompts: story 200-350 words, spotlight/column 400-700, the spotlight player', () => {
  const f = ranked(6)
  const story = buildGameArticleUserPrompt({ facts: f, reporter: REPORTERS.barlow, kind: 'game' })
  assert.ok(story.includes('the game story'))
  assert.ok(story.includes('200 to 350 words'))
  const spot = buildGameArticleUserPrompt({ facts: f, reporter: REPORTERS.voss, kind: 'spotlight' })
  assert.ok(spot.includes('400 to 700 words'))
  assert.ok(spot.includes('Spotlight player: Skater A.'))
  const col = buildGameArticleUserPrompt({
    facts: f,
    reporter: REPORTERS.bergstrom,
    kind: 'column',
  })
  assert.ok(col.includes('a column'))
  assert.ok(col.includes(DESK_CONTEXT_START))
})

void test('C3a.9 feature prompt: scorecards and the receipt that restates the prediction', () => {
  const facts = oct12Facts('week')
  facts.scorecards = [{ reporter: 'quill', hits: 4, misses: 3, judged: 7 }]
  const p = buildFeatureUserPrompt({
    facts,
    reporter: REPORTERS.quill,
    kind: 'trend',
    previousPrediction: 'X.',
  })
  assert.ok(p.includes('Prediction scorecards: Mara Quill 4 for 7.'))
  assert.ok(p.includes("restate last week's prediction"))
})

void test('C3a.10 review prompt: labels, takes fairness, language level, AI goalies, replies', () => {
  const none = buildReviewPrompt({ facts: oct12Facts(), text: 'x', criticized: [] })
  for (const needle of [
    'Drama that no label on the sheet supports',
    'a big individual night called luck after a win',
    'A reporter take used unfairly',
    'A grudge against a player without an offered take',
    'any swearing by a reporter other than Dex Mercer, Gord Pettibone or Rico Vale',
    'any slur; any swearing aimed at a person',
    'The AI goalies (Matteo Lehmann, Jonas Wagner) may be praised or blamed',
    'calling one a teammate or a club member is a problem',
    "A reply that argues with the other reporter's motives, clicks",
    'Harsh criticism of a player who is not on that list',
    'The writer was offered no reporter take',
  ]) {
    assert.ok(none.includes(needle), needle)
  }
  assert.ok(!none.includes('as if it were a teammate'))
  const take = {
    id: 3,
    reporter: 'mercer' as const,
    critics: ['pettibone' as const],
    defender: 'quill' as const,
    playerId: 2,
    player: 'Skater B',
    take: 'Invented take.',
    spread: 'some' as const,
    dataAngle: null,
    intensity: 0,
    mild: true,
  }
  const withTake = buildReviewPrompt({
    facts: oct12Facts(),
    text: 'x',
    criticized: [],
    takes: [take],
  })
  assert.ok(
    withTake.includes(
      '- take 3: Invented take. (on Skater B; critics Dex Mercer, Gord Pettibone; defender Mara Quill; MILD (Go easy))',
    ),
  )
  // C3a fix I1: the reviewer cites a take by its id only.
  assert.ok(
    withTake.includes('refer to a take only as "take N" (its id); never repeat or quote its words'),
  )
})

void test('C3a fix I4: a defender post pushes back on the take and does not voice it', () => {
  const p = buildGameUserPrompt({
    facts: oct12Facts(),
    posts: [
      recap('barlow'),
      { reporter: 'mercer', angle: 'take', replyTo: null, factId: null, takeId: 7 },
      { reporter: 'quill', angle: 'reply', replyTo: 1, factId: null, takeId: null, pushesBack: 7 },
    ],
  })
  assert.ok(p.includes('It may voice take 7 (below).'))
  assert.ok(
    p.includes(
      "It pushes back on take 7 (below) with the take's data angle and a number from the sheet; it does not voice the take",
    ),
  )
})

void test("C3a fix M1: an ended-early game's recap asks for the score only, no key number", () => {
  const f = oct12Facts('game')
  f.games = [{ ...f.games[0]!, endedEarly: true, team: null }]
  const p = buildGameUserPrompt({ facts: f, posts: one('barlow') })
  assert.ok(!p.includes('exactly one key number'))
  assert.ok(p.includes('one neutral line with the result and the score, and no other number'))
  assert.ok(
    buildGameUserPrompt({ facts: oct12Facts(), posts: one('barlow') }).includes(
      'exactly one key number',
    ),
  )
})

void test('C3a fix M2: reply prompts never carry a blocked jab word', () => {
  for (const from of REPORTER_IDS) {
    for (const to of REPORTER_IDS) {
      if (from === to) continue
      assert.ok(!REPLY_JABS.test(pairAttitude(from, to)), `${from} -> ${to}`)
      const p = buildGameUserPrompt({ facts: oct12Facts(), posts: [recap(to), reply(from, 0)] })
      const line = p.split('\n').find((l) => l.startsWith('2. '))!
      assert.ok(!REPLY_JABS.test(line), `${from} -> ${to}: ${line}`)
    }
  }
})

void test('C3a fix M7: at most 15 background facts after the story', () => {
  const p = buildArticleUserPrompt({
    facts: { ...ranked(30), kind: 'night' },
    reporter: REPORTERS.quill,
  })
  const bg = p
    .slice(p.indexOf('Background facts'))
    .split('\n')
    .filter((l) => l.startsWith('- Ranked fact'))
  assert.equal(bg.length, BACKGROUND_FACTS)
  assert.equal(BACKGROUND_FACTS, 15)
  assert.ok(p.includes('Ranked fact 19'))
  assert.ok(!p.includes('Ranked fact 20'))
})

void test('review prompt with trusted material: true events, answers, problem 14, new problem 1', () => {
  const plain = buildReviewPrompt({ facts: oct12Facts(), text: 'x', criticized: [] })
  assert.ok(plain.includes('1. An invented quote from a teammate or an opponent.'))
  assert.ok(!plain.includes('14.'))
  assert.ok(!plain.includes('true events'))

  const p = buildReviewPrompt({
    facts: oct12Facts(),
    text: 'x',
    criticized: [],
    trusted: {
      gmNotes: ['Skater A broke his stick on the post.'],
      answers: [
        {
          player: 'Skater A',
          question: 'Why?',
          answer: 'We got outworked.',
          usability: 'usable',
          reporter: 'mercer',
        },
        { player: 'Skater B', question: 'How?', answer: 'Ghosts.', usability: 'joke' },
      ],
    },
  })
  assert.ok(p.includes('true events the desk saw'))
  assert.ok(p.includes('- Skater A broke his stick on the post.'))
  assert.ok(p.includes('We got outworked.'))
  assert.ok(p.includes(ANSWERS_ARE_DATA))
  assert.ok(
    p.includes(
      '- Skater B, asked "How?", answered (a JOKE: never state it as fact):\n"""\nGhosts.\n"""',
    ),
  )
  assert.ok(
    p.includes(
      "1. A teammate quote not backed by the listed answers, or one that adds to or changes an answer's meaning; a joke answer stated as fact; a quote given to a reporter other than the one listed as having asked it.",
    ),
  )
  // The review sees who asked: a quote given to another reporter is a problem.
  assert.ok(p.includes('- Skater A, asked "Why?" by Dex Mercer, answered:'))
  assert.ok(!p.includes('1. An invented quote from a teammate or an opponent.'))
  assert.ok(
    p.includes('14. The text says or hints that a note came from a tip, a source or the GM.'),
  )
})

void test('buildSystemPrompt and reporterVoice: the character text is the code voice, the locked rules follow it (Press Box L4)', () => {
  const r = REPORTERS.quill
  const character = `${r.name} (id "${r.id}"), ${r.outlet}\n${r.voice}`
  assert.ok(
    buildSystemPrompt([r]).endsWith(`THE REPORTERS\n\n${character}\n\n${lockedRulesBlock()}`),
  )
  assert.equal(reporterVoice(r), `${character}\n\n${lockedRulesBlock()}`)
})

void test('fencedAnswer: a fence inside an answer cannot close the fence early', () => {
  assert.deepEqual(fencedAnswer('a """ b """"" c'), ['"""', 'a " b " c', '"""'])
})

void test('review prompt: extra rules are printed before the problem list', () => {
  const p = buildReviewPrompt({
    facts: oct12Facts(),
    text: 'x',
    criticized: [],
    rules: ['Any criticism of Skater B is a problem.'],
  })
  assert.ok(
    p.indexOf('Any criticism of Skater B is a problem.') < p.indexOf('Find these problems:'),
  )
  assert.ok(
    !buildReviewPrompt({ facts: oct12Facts(), text: 'x', criticized: [] }).includes(
      'Any criticism',
    ),
  )
})

void test('night prompt: the PRESS ROOM block (notes as true events, fenced answers with ids)', () => {
  const facts = oct12Facts('night')
  const plain = buildArticleUserPrompt({ facts, reporter: REPORTERS.quill })
  assert.ok(!plain.includes(PRESS_ROOM_START))
  // An empty press room prints nothing: the prompt stays as it was.
  assert.equal(
    buildArticleUserPrompt({
      facts,
      reporter: REPORTERS.quill,
      ctx: { ...EMPTY_DESK_CONTEXT, press: { quotes: [], gmNotes: [] } },
    }),
    plain,
  )
  const p = buildArticleUserPrompt({
    facts,
    reporter: REPORTERS.quill,
    ctx: {
      ...EMPTY_DESK_CONTEXT,
      press: {
        quotes: [
          {
            answerId: 12,
            playerId: 1,
            name: 'Skater A',
            question: 'What went wrong?',
            answer: 'We got """ outworked.',
            usability: 'usable',
            reporter: 'mercer',
          },
          {
            answerId: 13,
            playerId: 2,
            name: 'Skater B',
            question: 'And the goalie?',
            answer: 'Ghosts.',
            usability: 'joke',
            reporter: 'quill',
          },
        ],
        gmNotes: [
          {
            id: 5,
            playerId: 1,
            playerName: 'Skater A',
            note: 'He broke his stick.',
            matchId: null,
            critical: false,
          },
          {
            id: 6,
            playerId: null,
            playerName: null,
            note: 'The lights went out.',
            matchId: null,
            critical: false,
          },
        ],
      },
    },
  })
  assert.ok(p.includes(PRESS_ROOM_START))
  assert.ok(p.includes('describe them as seen; never say where they came from'))
  assert.ok(p.includes('- About Skater A: He broke his stick.'))
  assert.ok(p.includes('- The lights went out.'))
  assert.ok(p.includes('quote only these; shorten or reword, never add; a joke stays a joke'))
  assert.ok(p.includes('list each quote in "quotes" with its answerId'))
  assert.ok(p.includes(ANSWERS_ARE_DATA))
  assert.ok(
    p.includes(
      '- answerId 12: Skater A, asked "What went wrong?" by Dex Mercer, answered:\n"""\nWe got " outworked.\n"""',
    ),
  )
  assert.ok(
    p.includes(
      `- answerId 13: Skater B, asked "And the goalie?" by ${REPORTERS.quill.name}, answered (a JOKE: quote it only as a joke, never state it as fact):`,
    ),
  )
  // Every quote names the reporter who asked ("told Dex Mercer"), never another reporter.
  assert.ok(p.includes('Name the reporter who asked when you quote a player'))
  assert.ok(p.includes('"told Dex Mercer"'))
  assert.ok(p.includes('never give a quote to another reporter'))
  // The block sits before the desk context, so the backfill's swap leaves it alone.
  assert.ok(p.indexOf(PRESS_ROOM_START) < p.indexOf(DESK_CONTEXT_START))
  // Notes only: no quote is allowed.
  const notesOnly = buildArticleUserPrompt({
    facts,
    reporter: REPORTERS.quill,
    ctx: {
      ...EMPTY_DESK_CONTEXT,
      press: {
        quotes: [],
        gmNotes: [
          {
            id: 6,
            playerId: null,
            playerName: null,
            note: 'The lights went out.',
            matchId: null,
            critical: false,
          },
        ],
      },
    },
  })
  assert.ok(
    notesOnly.includes(
      'No player answered a question tonight: quote no teammate; "quotes" stays empty.',
    ),
  )
})

void test('system prompt rule 6: teammate quotes only from the PRESS ROOM answers', () => {
  const s = buildSystemPrompt(Object.values(REPORTERS))
  assert.ok(
    s.includes(
      '6. No invented quotes. Teammate quotes only from the PRESS ROOM answers, as described there.',
    ),
  )
})

void test('fan reaction prompt: one reply post by another reporter, one new point, the usual limits', () => {
  const f = oct12Facts('game')
  const take = {
    id: 9,
    reporter: 'mercer' as const,
    critics: [],
    defender: null,
    playerId: 2,
    player: 'Skater B',
    take: 'Invented: he hides in the big games.',
    spread: 'a few' as const,
    dataAngle: null,
    intensity: 1,
    mild: true,
  }
  const p = buildReactionUserPrompt({
    facts: f,
    original: { reporter: 'barlow', text: 'The Boogeymen beat Shake N Bake 4-2.' },
    reporter: 'mercer',
    ctx: { ...EMPTY_DESK_CONTEXT, criticizedTonight: ['Skater A'], takes: [take] },
  })
  // Exactly one reporter to write as: the follow-up's.
  assert.deepEqual(
    [...p.matchAll(/\(id "(\w+)"\)/g)].map((m) => m[1]),
    ['mercer'],
  )
  assert.ok(p.includes('Task: write exactly one post'))
  assert.ok(p.includes('at most 280 characters'))
  assert.ok(p.includes('The fans reacted to this piece by Wade Barlow'))
  assert.ok(p.includes('"The Boogeymen beat Shake N Bake 4-2."'))
  assert.ok(p.includes('one new point from the sheet'))
  assert.ok(p.includes(pairAttitude('mercer', 'barlow')))
  assert.ok(p.includes(criticizedTonightLine(['Skater A'])))
  assert.ok(p.includes('- Take 9 on Skater B'))
  assert.ok(p.includes('Skater B is at press level "easy": keep it mild'))
  assert.ok(p.includes(DESK_CONTEXT_START) && p.includes(DESK_CONTEXT_END))
})

void test('fan reaction prompt: an article is shown by its headline and dek', () => {
  assert.equal(
    reactionItemText({
      kind: 'article',
      headline: 'Net gain',
      dek: 'Goalie G stole one.',
      body: 'x',
    }),
    'Net gain — Goalie G stole one.',
  )
  assert.equal(
    reactionItemText({ kind: 'post', headline: null, dek: null, body: 'A post.' }),
    'A post.',
  )
})

void test('article and feature fields: "quotes" is [] unless a PRESS ROOM block lists answers', () => {
  const line =
    "- quotes: an empty list ([]) unless a PRESS ROOM block below lists players' answers; then only as the PRESS ROOM says."
  const facts = oct12Facts('night')
  assert.ok(buildArticleUserPrompt({ facts, reporter: REPORTERS.quill }).includes(line))
  assert.ok(
    buildGameArticleUserPrompt({ facts, reporter: REPORTERS.barlow, kind: 'game' }).includes(line),
  )
  assert.ok(
    buildFeatureUserPrompt({
      facts,
      reporter: REPORTERS.quill,
      kind: 'trend',
      previousPrediction: null,
    }).includes(line),
  )
})

// ── Club Finals block (CF2) ──────────────────────────────────────────────────

const finalsCtx = {
  ...EMPTY_DESK_CONTEXT,
  clubFinals: [
    {
      opponent: null,
      facts: {
        attempt: 3,
        round: 1,
        gameInRound: 5,
        roundWinsAfter: 4,
        roundLossesAfter: 1,
        attemptWinsAfter: 4,
        attemptLossesAfter: 1,
        isFinal: false,
        roundWon: true,
        eliminated: false,
        finalWon: false,
      },
    },
  ],
}

void test('CF2: the Club Finals block is in the game, game-article and night prompts, before the desk context', () => {
  const posts = buildGameUserPrompt({ facts: oct12Facts(), posts: one('barlow'), ctx: finalsCtx })
  const article = buildGameArticleUserPrompt({
    facts: oct12Facts(),
    reporter: REPORTERS.barlow,
    kind: 'game',
    ctx: finalsCtx,
  })
  const nightPrompt = buildArticleUserPrompt({
    facts: oct12Facts('night'),
    reporter: REPORTERS.quill,
    ctx: finalsCtx,
  })
  for (const p of [posts, article, nightPrompt]) {
    assert.ok(p.includes('CLUB FINALS (the club tracker'))
    assert.ok(p.includes('Game 5 of Round 1 in Attempt 3 of the Club Finals'))
    assert.ok(p.indexOf('END OF CLUB FINALS') < p.indexOf(DESK_CONTEXT_START))
  }
})

void test('CF2: no Club Finals state, no block and an unchanged prompt', () => {
  const plain = buildGameUserPrompt({ facts: oct12Facts(), posts: one('barlow') })
  assert.ok(!plain.includes('CLUB FINALS'))
  assert.equal(
    buildGameUserPrompt({
      facts: oct12Facts(),
      posts: one('barlow'),
      ctx: { ...EMPTY_DESK_CONTEXT, clubFinals: [] },
    }),
    plain,
  )
})

void test('system and review prompts: single-game standouts lead, with their scope words, never a fight (task single-game-records)', () => {
  const s = buildSystemPrompt(all)
  assert.ok(s.includes('STANDOUTS'))
  assert.ok(s.includes('40. Single-game standouts ("games[].players[].standouts")'))
  assert.ok(s.includes('A standout comes before a routine number or a streak'))
  // The news code check keeps the word "record" for "newRecords".
  assert.ok(s.includes('Never call it a "record", a "club record" or "a new record"'))
  assert.ok(s.includes('never assumed good or bad for the team'))
  assert.ok(s.includes('EA has no fight data'))
  const p = buildReviewPrompt({ facts: oct12Facts(), text: 'Some text.', criticized: [] })
  assert.ok(p.includes('"newRecords", "standouts") do not show'))
  assert.ok(p.includes('that no "standouts" entry shows'))
  assert.ok(p.includes('a fight ("fight", "fought", "gloves", "scrap")'))
})

void test('system and review prompts: contracts (pretend deals), pay vs play, signings (task contracts-b)', () => {
  const s = buildSystemPrompt(all)
  assert.ok(s.includes('CONTRACTS'))
  assert.ok(s.includes('41. Contracts: a pretend game inside the club.'))
  assert.ok(s.includes('never real money, a real owner or a real agent'))
  assert.ok(
    s.includes(
      'the length in club seasons ("termText": a club season is about 70 days, never years)',
    ),
  )
  assert.ok(s.includes('"frontOffice" true = a roster-wide set: write ONE line'))
  assert.ok(s.includes('"top pay, quiet night" = a top-paid player under his norm'))
  assert.ok(s.includes('A low salary is never mocked in itself'))
  assert.ok(s.includes('Never call a deal "overpaid", "underpaid", a "bargain" or a "bust"'))
  // Front office step 1 (task F12): a deal may be negotiated in the front office thread and
  // accepted by the player; nothing more about how it was reached may be said.
  assert.ok(!s.includes('The GM sets the deals'), 'the old "the GM sets the deals" wording is gone')
  assert.ok(!s.includes('Never say why the GM set a deal'), 'the old why-the-GM wording is gone')
  assert.ok(
    s.includes(
      'The deals are made by the GM or by the front office: the GM sets some, and some are negotiated by the front office with the player, who accepts exact terms',
    ),
  )
  assert.ok(
    s.includes(
      'You may say that the front office negotiated a deal and that the player accepted it, and nothing more about how it was reached',
    ),
  )
  assert.ok(
    s.includes(
      'Never say why a deal was made, what was asked or offered in the talks, or any range, limit, note or list of the front office',
    ),
  )
  // The rest of rule 41 is unchanged.
  assert.ok(
    s.includes('A low salary is never mocked in itself: it is a story only with a big night.'),
  )
  assert.ok(s.includes('"perPoint" (the cap hit per point of that game)'))
  const p = buildReviewPrompt({ facts: oct12Facts(), text: 'Some text.', criticized: [] })
  assert.ok(p.includes('15. A contract claim the sheet does not show'))
  assert.ok(p.includes('not a name in "contractNews"'))
  assert.ok(p.includes('why a deal was made, what was asked or offered in the talks'))
  assert.ok(!p.includes('why the GM set a deal'))
})

// ── Bot memory step 1 (Task 11): the MEMORY block in the news writers' prompts ──────────────────────

const MEM: MemoryForWriter = {
  cards: [{ playerId: 1, name: 'Player A', text: 'Player A: back after 21 days away.' }],
  storylines: [{ id: 7, text: 'Player A is in a contract year.' }],
  numbers: [21],
  offeredStorylineIds: [7],
  blocked: [],
  chars: 80,
  claimLineCount: 0,
}
const sha = (s: string) => createHash('sha256').update(s).digest('hex')
const PINNED_FOR_MEM = { id: 4, title: 'The hits gap', angle: 'Say it', stances: [] }
const DESK_BASE = {
  criticizedTonight: [],
  zeroCalledTonight: [],
  zeroCalledPrevious: [],
  ownRecent: {},
}

void test('memory OFF: the four builders give byte-identical prompts (hashes taken before the change)', () => {
  const posts = [recap('barlow')]
  assert.equal(
    sha(buildGameUserPrompt({ facts: oct12Facts(), posts })),
    'eb693acf29929a8a2502c0ac7f79e82e7fbeb6f2bf51fba00bb58cd492f62c82',
  )
  assert.equal(
    sha(
      buildGameUserPrompt({
        facts: oct12Facts(),
        posts,
        ctx: { ...DESK_BASE, pinned: PINNED_FOR_MEM },
      }),
    ),
    '4c799aed7298db32b8f8737ce0b42c42860afb5848e451d68a5f38b55bcc9673',
  )
  assert.equal(
    sha(buildArticleUserPrompt({ facts: oct12Facts('night'), reporter: REPORTERS.quill })),
    '93ac30312c5316897572108f279abddfae67e29d4753d0aacdf69d3a34397c33',
  )
  assert.equal(
    sha(
      buildGameArticleUserPrompt({ facts: oct12Facts(), reporter: REPORTERS.quill, kind: 'game' }),
    ),
    '9fd1d113187a08d1cd3f2f8704b4cb227ea3e2f1586290b93a6cccc5831eb3f7',
  )
  assert.equal(
    sha(
      buildFeatureUserPrompt({
        facts: oct12Facts('week'),
        reporter: REPORTERS.quill,
        kind: 'trend',
        previousPrediction: null,
      }),
    ),
    'fa92e6c9f1191a1c8599ae5f078a4a51d92d119789f7322ec2ccb5bf594e7f8c',
  )
})

void test('an empty memory prints no block (same prompt as none)', () => {
  const empty: MemoryForWriter = { ...MEM, cards: [], storylines: [], numbers: [] }
  const posts = [recap('barlow')]
  assert.equal(
    buildGameUserPrompt({ facts: oct12Facts(), posts, ctx: { ...DESK_BASE, memory: empty } }),
    buildGameUserPrompt({ facts: oct12Facts(), posts, ctx: DESK_BASE }),
  )
})

void test('memory ON: the block is in each of the four prompts once, after the pinned block, before the press room', () => {
  const ctx = { ...DESK_BASE, pinned: PINNED_FOR_MEM, memory: MEM }
  const pressCtx = {
    ...ctx,
    press: {
      quotes: [],
      gmNotes: [
        { id: 1, playerId: null, playerName: null, note: 'A note', matchId: null, critical: false },
      ],
    },
  }
  const game = buildGameUserPrompt({ facts: oct12Facts(), posts: [recap('barlow')], ctx })
  const gameArticle = buildGameArticleUserPrompt({
    facts: oct12Facts(),
    reporter: REPORTERS.quill,
    kind: 'game',
    ctx,
  })
  const night = buildArticleUserPrompt({
    facts: oct12Facts('night'),
    reporter: REPORTERS.quill,
    ctx: pressCtx,
  })
  for (const p of [game, gameArticle, night]) {
    assert.equal(p.split(MEMORY_START).length - 1, 1)
    assert.ok(p.includes(MEMORY_END))
    assert.ok(p.includes('Player A: back after 21 days away.'))
    assert.ok(p.indexOf(PINNED_START) < p.indexOf(MEMORY_START))
  }
  assert.ok(night.indexOf(MEMORY_START) < night.indexOf(PRESS_ROOM_START))
  const week = buildFeatureUserPrompt({
    facts: oct12Facts('week'),
    reporter: REPORTERS.quill,
    kind: 'trend',
    previousPrediction: null,
    ctx: { ...DESK_BASE, memory: MEM },
  })
  assert.equal(week.split(MEMORY_START).length - 1, 1)
  assert.ok(week.indexOf(MEMORY_START) < week.indexOf(DESK_CONTEXT_START))
})

void test('memory is not added to the fan follow-up prompt', () => {
  const p = buildReactionUserPrompt({
    facts: oct12Facts(),
    original: { reporter: 'barlow', text: 'A post.' },
    reporter: 'quill',
    ctx: { ...DESK_BASE, memory: MEM },
  })
  assert.ok(!p.includes(MEMORY_START))
})

void test('review prompt: a memory feud line of the writing reporter and that player allows his grudge', () => {
  const plain = buildReviewPrompt({ facts: oct12Facts(), text: 'x', criticized: [] })
  const feud = 'Gord Pettibone and Beev are not on speaking terms'
  const p = buildReviewPrompt({
    facts: oct12Facts(),
    text: 'By Gord Pettibone\n\nx',
    criticized: [],
    trusted: { gmNotes: [feud], answers: [] },
  })
  assert.ok(p.includes(`- ${feud}`))
  assert.ok(
    p.includes(
      'The desk notes show a feud or war between Gord Pettibone and Beev: a grudge or beef voiced by Gord Pettibone against Beev, as his own view and about hockey, is not a problem.',
    ),
  )
  assert.ok(
    p.includes('A grudge against any other player, or by any other reporter, is still a problem.'),
  )
  assert.ok(
    p.includes(
      'A grudge against a player without an offered take, unless a desk note above shows the feud between that reporter and that player.',
    ),
  )
  // An open war reads the same; the feud takes need no offered take.
  const war = buildReviewPrompt({
    facts: oct12Facts(),
    text: 'x',
    criticized: [],
    trusted: {
      gmNotes: ["About Beev: Dex Mercer and Beev are at open war (Dex Mercer's own view)"],
      answers: [],
    },
  })
  assert.ok(war.includes('between Dex Mercer and Beev'))
  // The player card form ("<Reporter> and <Player>: feud" / ": open war"), also inside a two-line card.
  const card = buildReviewPrompt({
    facts: oct12Facts(),
    text: 'x',
    criticized: [],
    trusted: {
      gmNotes: [
        'Beev (forward, Rookie)\nGord Pettibone and Beev: feud',
        'Dex Mercer and Erb: open war',
      ],
      answers: [],
    },
  })
  assert.ok(card.includes('between Gord Pettibone and Beev'))
  assert.ok(card.includes('between Dex Mercer and Erb'))
  // Simmering, warm, fan and glazing are not feuds.
  assert.ok(
    !buildReviewPrompt({
      facts: oct12Facts(),
      text: 'x',
      criticized: [],
      trusted: {
        gmNotes: ['Gord Pettibone and Beev: simmering', 'Dex Mercer and Erb: fan'],
        answers: [],
      },
    }).includes('feud or war between'),
  )
  // Without a feud line the review text stays exactly as it was.
  for (const trusted of [
    undefined,
    { gmNotes: [], answers: [] },
    { gmNotes: ['Beev is in the last season of his deal'], answers: [] },
    // not a reporter, or not the feud wording: no exception
    { gmNotes: ['Skater A and Beev are not on speaking terms'], answers: [] },
    { gmNotes: ["Gord Pettibone is a fan of Beev and on Beev's bandwagon"], answers: [] },
  ]) {
    const q = buildReviewPrompt({
      facts: oct12Facts(),
      text: 'x',
      criticized: [],
      ...(trusted === undefined ? {} : { trusted }),
    })
    assert.ok(!q.includes('feud or war between'))
    assert.ok(q.includes('A grudge against a player without an offered take.'))
    assert.ok(!q.includes('unless a desk note above'))
  }
  assert.ok(plain.includes('A grudge against a player without an offered take.'))
})

// ── Bot memory step 2 (C11): claim lines in the desk notes, and review rule 16 ─────────────────────

const RULE_16 =
  "16. A desk note says a player claims something. A claim stated as a plain fact, a claim given as a direct quote, a contradicted claim that calls the player a liar or says he lied, or a number from a claim written as if it were on the sheet, is a problem. 'X says ...' in the writer's own words is fine."

void test('claimLinesOfNotes: finds the says line, the contradicted forms and a card line; ignores a feud line, a GM note and the identity line', () => {
  const notes = [
    // one card: identity, a claim event line, a feud line
    'Player A (forward, Rookie)\nPlayer A says he has been on IR\nGord Pettibone and Player A: feud',
    // contradicted storylines: the three evidence forms and the bare form
    'Player A says he plays defence now, but his last 2 games were at forward',
    'Player A says he plays defence now, but none of his last 3 games was at defence',
    'Player A says he has been out, but he played 2 games in the week before',
    'Player A says he has 30 goals, but the data shows 12 goals',
    'Player A made a claim that the data contradicts',
    // not claims
    'Gord Pettibone and Player A are not on speaking terms',
    'Player A is in the last season of his deal.',
    'The GM says the club is on a roll',
    'Player A: deal is up',
  ]
  assert.deepEqual(claimLinesOfNotes(notes), [
    'Player A says he has been on IR',
    'Player A says he plays defence now, but his last 2 games were at forward',
    'Player A says he plays defence now, but none of his last 3 games was at defence',
    'Player A says he has been out, but he played 2 games in the week before',
    'Player A says he has 30 goals, but the data shows 12 goals',
    'Player A made a claim that the data contradicts',
  ])
  assert.deepEqual(claimLinesOfNotes([]), [])
  assert.deepEqual(claimLinesOfNotes(['Player A says his deal is up']), [
    'Player A says his deal is up',
  ])
  // a leading bullet is read through
  assert.deepEqual(claimLinesOfNotes(['- Player A says he has been on IR']), [
    'Player A says he has been on IR',
  ])
})

void test('review prompt: a claim note adds rule 16 right after rule 15; no claim note leaves the prompt as it was', () => {
  const claim = 'Player A says he has 30 goals, but the data shows 12 goals'
  const p = buildReviewPrompt({
    facts: oct12Facts(),
    text: 'x',
    criticized: [],
    trusted: { gmNotes: [claim], answers: [] },
  })
  const lines = p.split('\n')
  const i15 = lines.findIndex((l) => l.startsWith('15. A contract claim'))
  assert.ok(i15 > 0)
  assert.equal(lines[i15 + 1], RULE_16)
  assert.equal(lines[i15 + 2], '')
  assert.equal(p.split(RULE_16).length - 1, 1)
  // a claim line inside a two-line card note counts too
  const card = buildReviewPrompt({
    facts: oct12Facts(),
    text: 'x',
    criticized: [],
    trusted: { gmNotes: ['Player A (forward)\nPlayer A says he has been on IR'], answers: [] },
  })
  assert.ok(card.includes(RULE_16))

  // no claim line: no rule 16, and the text equals the prompt built the way it was built before
  for (const trusted of [
    undefined,
    { gmNotes: [], answers: [] },
    {
      gmNotes: ['Gord Pettibone and Beev are not on speaking terms', 'The GM says hello'],
      answers: [],
    },
  ]) {
    const q = buildReviewPrompt({
      facts: oct12Facts(),
      text: 'x',
      criticized: [],
      ...(trusted === undefined ? {} : { trusted }),
    })
    assert.ok(!q.includes('16. '))
    assert.ok(!q.includes('A desk note says a player claims something'))
  }
  const plain = buildReviewPrompt({ facts: oct12Facts(), text: 'x', criticized: [] })
  assert.ok(plain.endsWith('naming the words that cause it.'))
})
