import assert from 'node:assert/strict'
import { test } from 'node:test'
import { positionSplitOf, type CountedGame } from '@eanhl/db/front-office'
import type { ModelCall } from '../../news/writer.ts'
import { failWords, sullyJob } from '../card-turn.ts'
import { attributesToPlayer, creditedGoalSetters, lineProblems } from '../checks.ts'
import { fxInput } from '../line-fixtures.ts'
import { FO_LINES, briefContext, makeBrief } from '../prompts.ts'
import { templateVariants } from '../templates.ts'
import { buildDossier, dossierGoalSetters, type DossierBundle } from './dossier.ts'
import { TRIAL_SAMPLE } from './dossier-sample.ts'
import { fixGrammar, rayTurn, sideLine } from './ray-turn.ts'
import { replyProblems, type ReplyContext } from './reply-check.ts'
import { RAY_RULES, SIDE_RULES } from './system.ts'
import { talkLimits } from './limits.ts'

/**
 * Front office live fixes, round 1 (task 2026-12-06, from the first live talks of 12-05):
 * 1. a number the player wrote may be said back as HIS claim (and an invented number still fails);
 * 2. Sully backs his client's own reason; his fixed fallback does not ask for "something he can check";
 * 3. the fixed line after a failed AI turn is neutral;
 * 4. the dossier says who set each goal, and a reply that names another setter fails;
 * 5. a club norm is "the rest of the club's"; the forward games are split by forward position.
 */

// The messages of talk 7 (12-05).
const STREAK =
  'I am currently on a 23 game point streak, does the team not see any potential in me. I personally believe i am at least worth $5 mil for 2 years'
const WING = 'as a right wing I average 1.9 pts per game'

/** The dossier holds 1.7 at right wing over 10 games, 1.35 this season, 1.8 for his career. */
const CTX: ReplyContext = {
  speaker: 'ray',
  allowedNumbers: [10, 1.7, 1.35, 1.8, 20, 1_600_000, 2],
  allowedNames: ['Player A'],
  rosterNames: ['Player A', 'Player B'],
  pressLevel: 'full',
}
const codes = (text: string, ctx: Partial<ReplyContext> = {}): string[] =>
  replyProblems(text, { ...CTX, ...ctx }).map((p) => p.code)

// ── 1. a number from the player's own message ───────────────────────────────

void test('Ray may say a number of the player back as his claim; the dossier number goes beside it', () => {
  const wing = { playerText: WING }
  assert.deepEqual(
    codes(
      'You say 1.9 points a game at right wing, Player A. I have you at 1.7 points a game in your 10 games there.',
      wing,
    ),
    [],
  )
  for (const ok of [
    'You tell me you average 1.9 points a game at right wing.',
    'You said 1.9 at right wing, and I heard it.',
    "You're telling me 1.9 points a game at right wing.",
    'The 1.9 points a game you mention at right wing is close to what I see.',
    'By your count that is 1.9 points a game at right wing.',
    'If that is right, 1.9 points a game at right wing is good work.',
    'Your message says 1.9 points a game at right wing.',
  ])
    assert.deepEqual(codes(ok, wing), [], ok)
})

void test('the number stays his claim: stated as a fact it fails, and only its own sentence counts', () => {
  const wing = { playerText: WING }
  assert.deepEqual(codes('Your 1.9 points a game at right wing is the best on this club.', wing), [
    'claim_as_fact',
  ])
  assert.deepEqual(codes('At right wing you are at 1.9 points a game.', wing), ['claim_as_fact'])
  // "You say" in one sentence does not cover a number in the next one.
  assert.deepEqual(codes('You say you play right wing. That is 1.9 points a game.', wing), [
    'claim_as_fact',
  ])
  // Ray's own "I say" gives the number to nobody.
  assert.deepEqual(codes('I say 1.9 points a game at right wing is strong.', wing), [
    'claim_as_fact',
  ])
})

void test('an invented number still fails: not in the dossier and not in his message', () => {
  const wing = { playerText: WING }
  assert.deepEqual(codes('You say 2.4 points a game at right wing.', wing), [
    'number_not_allowed',
    'stat_number',
  ])
  assert.deepEqual(codes('You say 1.9, and I have you at 1.5 points a game there.', wing), [
    'number_not_allowed',
    'stat_number',
  ])
  // A number from an EARLIER message is no claim of this turn: only the latest message counts.
  assert.deepEqual(codes('You say 1.9 points a game at right wing.', { playerText: STREAK }), [
    'number_not_allowed',
    'stat_number',
  ])
  // With no message (the opening), nothing is a claim.
  assert.deepEqual(codes('You say 1.9 points a game at right wing.'), [
    'number_not_allowed',
    'stat_number',
  ])
})

void test('a number that is in the dossier anyway needs no "you say"', () => {
  assert.deepEqual(
    codes('At right wing you are at 1.7 points a game in 10 games.', {
      playerText: 'i have 1.7 points a game in 10 games at right wing',
    }),
    [],
  )
})

void test("Sully carries his client's number to Ray as the client's word, and still names no money", () => {
  const sully = { speaker: 'sully' as const, playerText: STREAK }
  assert.deepEqual(
    codes(
      'He tells me he is on a 23-game point streak, Ray. A man on a run like that has earned a real look.',
      sully,
    ),
    [],
  )
  assert.deepEqual(codes('My client says he has a point in 23 straight games, Ray.', sully), [])
  assert.deepEqual(codes('Player A says he is on a 23-game point streak, Ray.', sully), [])
  assert.deepEqual(codes('Ray, the man is on a 23-game point streak.', sully), ['claim_as_fact'])
  // His money and his term are in his message too: Sully still states neither.
  assert.deepEqual(codes('He tells me he is worth $5M, Ray.', sully), ['money_not_allowed'])
  assert.deepEqual(codes('He tells me he wants 2 years, Ray.', sully), ['money_not_allowed'])
  // Ray may say the player's own ask back to him.
  assert.deepEqual(
    codes('You say you are worth $5M a season, Player A. That is far from your record.', {
      playerText: STREAK,
    }),
    [],
  )
})

void test('attributesToPlayer: the forms that give a number to the player', () => {
  for (const yes of [
    'You say 1.9 at right wing.',
    'you just told me 1.9',
    'He tells me he is on a streak.',
    'My client says 23 games.',
    'the streak you are talking about',
    'According to you, 1.9.',
    'As you say, 1.9.',
    'By his own count, 23 games.',
  ])
    assert.equal(attributesToPlayer(yes), true, yes)
  for (const no of [
    'Your 1.9 at right wing is strong.',
    'You are on a 23-game point streak.',
    'I say 1.9 is strong.',
    'You average 1.9 at right wing.',
  ])
    assert.equal(attributesToPlayer(no), false, no)
})

void test('the checks of the older writer lines do not change: no message numbers there', () => {
  // `claimedNumbers` is set by the card reply check only; a v2 line with the player's number fails as before.
  assert.deepEqual(
    lineProblems('You say 1.9 points a game.', {
      allowedNumbers: [],
      allowedNames: [],
      dealSigned: false,
      playerText: WING,
    }).map((p) => p.code),
    ['number_not_allowed', 'stat_number'],
  )
})

void test('"per game" becomes "a game" before the checks, so the house wording costs no turn', () => {
  assert.equal(
    fixGrammar('You say 1.9 points per game at right wing.'),
    'You say 1.9 points a game at right wing.',
  )
  assert.equal(fixGrammar('1 points Per Game'), '1 point a game')
  assert.equal(fixGrammar('your per-game numbers'), 'your per-game numbers')
  assert.deepEqual(
    codes(fixGrammar('You say 1.9 points per game at right wing.'), { playerText: WING }),
    [],
  )
  // "per point" is pay-for-points talk and is not rewritten.
  assert.deepEqual(codes(fixGrammar('That is a lot of money per point.')), ['per_point'])
})

void test('the house rules tell Ray and Sully how to say a number of the player', () => {
  assert.match(RAY_RULES, /is his claim, not a record\. You may say it back, but only as his/)
  assert.match(SIDE_RULES, /is his claim, not a record\. You may carry it to Ray, but only as his/)
  assert.match(RAY_RULES, /The dossier says who set each season goal/)
  assert.match(SIDE_RULES, /The dossier says who set each season goal/)
  // No example number in the rules: a model copies an example into a talk it does not fit.
  assert.doesNotMatch(RAY_RULES, /1\.9|23-game/)
  assert.doesNotMatch(SIDE_RULES, /1\.9|23-game/)
})

// ── which check stopped an AI turn ──────────────────────────────────────────

const usage = { input_tokens: 100, output_tokens: 20 }
function scripted(answers: unknown[]): ModelCall {
  let i = 0
  return () =>
    Promise.resolve({
      json: answers[Math.min(i++, answers.length - 1)],
      refused: false,
      model: 'claude-sonnet-5-5',
      usage,
    })
}
const LIMITS = talkLimits({
  snap: {
    fair: { contractType: 'one-way', capHit: 1_750_000, seasons: 2, value: 0.4 },
    ruleVersion: 'contracts-v2.1',
    inputs: {},
    at: '2026-12-01T00:00:00.000Z',
  },
  goodwill: 0,
  coach: 0,
  offers: [{ contractType: 'one-way', capHit: 1_600_000, seasons: 2 }],
  shown: [],
  latestAsk: null,
})
const turnArgs = (call: ModelCall) => ({
  system: 'SYSTEM',
  user: 'USER',
  limits: LIMITS,
  call,
  record: () => Promise.resolve(0.01),
  gate: (): Promise<{ ok: true }> => Promise.resolve({ ok: true }),
  spend: { kind: 'talk' as const, refId: 7 },
  check: (reply: string) => replyProblems(reply, { ...CTX, playerText: WING }),
})
const answer = (reply: string): unknown => ({
  reply,
  offers: [],
  final: false,
  bringInHal: false,
  reason: '',
})

void test('the fault of 12-05: the 1.9 stated as a fact twice fails; the same turn passes when it is his claim', async () => {
  const fact = answer('At right wing you are at 1.9 points per game, Player A.')
  const failed = await rayTurn(turnArgs(scripted([fact, fact])))
  assert.equal(failed.ok, false)
  assert.deepEqual([failed.why, failed.calls, failed.codes], ['bad_answer', 2, ['claim_as_fact']])
  assert.equal(failWords(failed.why, failed.codes), 'bad_answer: claim_as_fact')
  assert.equal(failWords('model_error', []), 'model_error')

  const retry = await rayTurn(
    turnArgs(scripted([fact, answer('You say 1.9 points per game at right wing, Player A.')])),
  )
  assert.equal(retry.ok, true)
  assert.deepEqual(
    [retry.calls, retry.answer.reply],
    [2, 'You say 1.9 points a game at right wing, Player A.'],
  )
})

void test('a side line that fails says which check stopped it (codes only)', async () => {
  const seen: [string, string[]][] = []
  const line = await sideLine({
    system: 'S',
    user: 'U',
    call: scripted([{ reply: 'Ray, the man is on a 23-game point streak.' }]),
    record: () => Promise.resolve(0),
    gate: (): Promise<{ ok: true }> => Promise.resolve({ ok: true }),
    spend: { kind: 'talk', refId: 7 },
    check: (t) => replyProblems(t, { ...CTX, speaker: 'sully', playerText: STREAK }),
    onFail: (why, c) => seen.push([why, c]),
  })
  assert.equal(line, null)
  assert.deepEqual(seen, [['bad_answer', ['claim_as_fact']]])
})

// ── 2. Sully backs his client's reason ──────────────────────────────────────

void test("Sully's job for a player's argument: back his reason, in an agent's words", () => {
  const job = sullyJob('case', 'Player A')
  assert.match(job, /Back HIS reason/)
  assert.match(job, /is his claim: say it only as his/)
  assert.doesNotMatch(job, /\bcheck/i)
})

void test("Sully's fixed fallbacks: he stands behind the argument; no rule-book word, no number", () => {
  const backup = makeBrief(fxInput('case_backup', 'sully'))
  assert.ok(backup !== null)
  const lines = templateVariants(backup)
  assert.equal(lines.length, 2)
  assert.equal(FO_LINES.case_backup.model, false)
  for (const t of lines) {
    assert.match(t, /I stand behind it|I am with him on it/)
    assert.doesNotMatch(t, /\bcheck|\d|Give Ray something/i, t)
    assert.deepEqual(lineProblems(t, briefContext(backup)), [], t)
  }
  const addressed = makeBrief(fxInput('addressed', 'sully'))
  assert.ok(addressed !== null)
  for (const t of templateVariants(addressed)) assert.doesNotMatch(t, /\bcheck/i, t)
})

// ── 3. the neutral fallback of a failed AI turn ─────────────────────────────

void test('the neutral hold: "Let me look at that", the offer, and no judgment of what he said', () => {
  const brief = makeBrief(fxInput('hold_neutral', 'ray'))
  assert.ok(brief !== null)
  assert.equal(FO_LINES.hold_neutral.model, false)
  assert.deepEqual(templateVariants(brief), [
    'Let me look at that, Player A. My offer stands at $4.25M a season for 3 seasons.',
    'I hear you, Player A, and I will look at it. The offer stays at $4.25M a season for 3 seasons.',
  ])
  for (const t of templateVariants(brief)) {
    assert.doesNotMatch(t, /not an argument|Walk me through|Give me a reason/i, t)
    assert.deepEqual(lineProblems(t, briefContext(brief)), [], t)
  }
  // The ladder's "why" (his numbers, a goal) is no part of the neutral line.
  const why = makeBrief(
    fxInput('hold_neutral', 'ray', 'full', {
      facts: { stats: { kind: 'ppg', now: 1.35, games: 20, usual: 1.8, direction: 'down' } },
    }),
  )
  assert.ok(why !== null)
  assert.deepEqual(templateVariants(why), templateVariants(brief))
})

void test('the neutral hold keeps the warning before Hal, in words about the number only', () => {
  const pushed = (level: 'warn' | 'last', reason: 'repeat' | 'wild'): readonly string[] => {
    const b = makeBrief(
      fxInput('hold_neutral', 'ray', 'full', { facts: { patience: { level, why: reason } } }),
    )
    assert.ok(b !== null)
    for (const t of templateVariants(b)) {
      assert.match(t, /^(Let me look at that|I hear you), Player A/)
      // It never says that he gave no reason: the fixed ladder cannot know that.
      assert.doesNotMatch(t, /no new reason|give me a (real )?reason|not an argument|told you why/i)
      assert.deepEqual(lineProblems(t, briefContext(b)), [], t)
    }
    return templateVariants(b)
  }
  assert.match(pushed('warn', 'repeat')[0] ?? '', /the same number again.*I bring in Hal\.$/)
  assert.match(pushed('warn', 'wild')[0] ?? '', /out of reach.*brings in Hal\.$/)
  assert.match(pushed('last', 'repeat')[0] ?? '', /my offer does not move for it\.$/)
  assert.match(pushed('last', 'wild')[0] ?? '', /not on the table.*does not move for it\.$/)
})

void test('the neutral hold with a changed term, and with the deals still above', () => {
  const offer = { contractType: 'one-way' as const, capHit: 4_250_000, seasons: 3 }
  const other = { contractType: 'one-way' as const, capHit: 4_500_000, seasons: 2 }
  const decision = {
    stance: 'hold' as const,
    offer,
    reasonKeys: [],
    allowedNumbers: [offer.capHit, offer.seasons],
    options: [offer, other],
  }
  const above = makeBrief(fxInput('hold_neutral', 'ray', 'full', { decision, dealsAbove: true }))
  assert.ok(above !== null)
  assert.deepEqual(templateVariants(above), [
    'Let me look at that, Player A. My offer stands at $4.25M a season for 3 seasons. Both deals are still above.',
    'I hear you, Player A, and I will look at it. The offer stays at $4.25M a season for 3 seasons. Both deals are still above.',
  ])
  const moved = makeBrief(
    fxInput('hold_neutral', 'ray', 'full', { decision: { ...decision, termChanged: true } }),
  )
  assert.ok(moved !== null)
  for (const t of templateVariants(moved)) {
    assert.match(t, /^(Let me look at that|I hear you), Player A/)
    assert.match(t, /3 seasons.*\$4\.25M a season/)
    assert.doesNotMatch(t, /stands|stays/)
    assert.deepEqual(lineProblems(t, briefContext(moved)), [], t)
  }
})

void test('the old hold line of the fixed ladder is still there for talk v2', () => {
  const brief = makeBrief(fxInput('hold', 'ray'))
  assert.ok(brief !== null)
  assert.ok(templateVariants(brief).some((t) => t.startsWith("That's a number, not an argument.")))
})

// ── 4. who set a goal ───────────────────────────────────────────────────────

const withGoals = (goals: DossierBundle['goals']): DossierBundle => ({ ...TRIAL_SAMPLE, goals })

void test('the dossier says who set each goal, with his job, and that nobody else did', () => {
  const b = withGoals([
    { text: '1.41 points a game over the next 8 games', status: 'active', setter: 'ray' },
    { text: '12 points over the next 8 games', status: 'met', setter: 'hal' },
    { text: '2 hits a game over the next 8 games', status: 'missed', setter: 'bunk' },
    { text: 'an old one', status: 'void', setter: 'hal' },
  ])
  const d = buildDossier(b)
  assert.match(
    d,
    /- OPEN \(running\): 1\.41 points a game over the next 8 games\. Set by Ray, the general manager\./,
  )
  assert.match(d, /- MET: 12 points over the next 8 games\. Set by Hal, the owner\./)
  assert.match(d, /- missed: 2 hits a game over the next 8 games\. Set by Bunk, the head coach\./)
  assert.match(d, /- Each goal names who set it\..*nobody else did\./)
  assert.doesNotMatch(d, /an old one/)
  assert.deepEqual(dossierGoalSetters(b), ['ray', 'hal', 'bunk'])
  // A goal that is not shown (void) gives no setter.
  assert.deepEqual(
    dossierGoalSetters(withGoals([{ text: 'x', status: 'void', setter: 'hal' }])),
    [],
  )
  assert.doesNotMatch(buildDossier(withGoals([])), /Each goal names who set it/)
})

void test('talk 10 of 12-05: "the goal Hal set" about a goal that Ray set fails; the right setter passes', () => {
  const ray = { speaker: 'sully' as const, goalSetters: ['ray'], allowedNumbers: [1.41] }
  assert.deepEqual(codes('Ray, he is chasing the goal Hal set at 1.41 points a game.', ray), [
    'goal_setter',
  ])
  assert.deepEqual(
    codes('Ray, my client is chasing the goal Hal set for him, and he is on his way.', ray),
    ['goal_setter'],
  )
  assert.deepEqual(codes('Hal set him a target, and he is on pace.', ray), ['goal_setter'])
  assert.deepEqual(codes('That target was set by Bunk.', ray), ['goal_setter'])
  assert.deepEqual(codes("He is close to Hal's target, Ray.", ray), ['goal_setter'])
  assert.deepEqual(codes('Ray, he is chasing the goal you set at 1.41 points a game.', ray), [])
  assert.deepEqual(codes('He is chasing the goal Ray set at 1.41 points a game.', ray), [])
  // A request is no credit, and Hal may be named for other things.
  assert.deepEqual(codes('Ray, set him a new goal and he will chase it.', ray), [])
  assert.deepEqual(codes('Hal owns the club, Ray, and he wants winners.', ray), [])
  // Two setters in the dossier: both may be named.
  assert.deepEqual(codes('He met the goal Hal set.', { ...ray, goalSetters: ['ray', 'hal'] }), [])
  // No goal in the dossier, or no list: not checked here.
  assert.deepEqual(codes('He met the goal Hal set.', { ...ray, goalSetters: [] }), [])
  assert.deepEqual(codes('He met the goal Hal set.', { speaker: 'sully' }), [])
  assert.deepEqual(creditedGoalSetters('the goal Hal Brennan set, and the bar Bunk set'), [
    'hal',
    'bunk',
  ])
})

// ── 5. the norm words and the forward positions ─────────────────────────────

void test('a club norm is "the rest of the club\'s", and the dossier says why it differs by player', () => {
  const d = buildDossier(TRIAL_SAMPLE)
  assert.match(d, /the rest of the club's defence norm 0\.92 points a game/)
  assert.match(d, /the rest of the club's forward norm 1\.84 points a game/)
  assert.doesNotMatch(d, /; club (defence|forward|goalie) norm/)
  assert.match(d, /his own games are left out of it/)
  assert.match(d, /Say "the rest of the club", never "the club"/)
})

const game = (o: Partial<CountedGame>, day: number): CountedGame => ({
  playedAt: `2026-12-${String(day).padStart(2, '0')}T03:00:00.000Z`,
  goals: 0,
  assists: 0,
  pim: 0,
  position: 'F',
  saves: 0,
  shotsAgainst: 0,
  ...o,
})

void test('the forward games by forward position: games and points a game at each one he played', () => {
  const games: CountedGame[] = [
    ...Array.from({ length: 7 }, (_, i) => game({ slot: 'RW', goals: 1, assists: 1 }, i + 1)),
    ...Array.from({ length: 3 }, (_, i) => game({ slot: 'RW', goals: 1 }, i + 8)),
    ...Array.from({ length: 6 }, (_, i) => game({ slot: 'C', goals: 1 }, i + 11)),
    ...Array.from({ length: 4 }, (_, i) => game({ position: 'D', assists: 1 }, i + 17)),
  ]
  const split = positionSplitOf(games)
  const d = buildDossier({
    ...TRIAL_SAMPLE,
    split,
    lastGames: [...games].reverse().slice(0, 5),
  })
  assert.match(d, /- forward: 16 games, 1\.44 points a game; the rest of the club's forward norm/)
  assert.match(
    d,
    /- His forward games by position: centre 6 games, 1 point a game; right wing 10 games, 1\.7 points a game\. The forward norm is for all forward positions together\./,
  )
  // A position he did not play is not listed.
  assert.doesNotMatch(d, /left wing/)
  // The last games name the forward position when the game has one.
  assert.match(d, /- Dec 15, centre: 1 goal, 0 assists/)
  assert.match(d, /, defence: 0 goals, 1 assist/)
  // Ray may cite the right-wing line: its numbers are dossier numbers.
  assert.deepEqual(
    codes('At right wing I have you at 1.7 points a game in 10 games.', {
      allowedNumbers: [1.7, 10],
    }),
    [],
  )
})

void test('forward games with no forward position (old rows): the F line only, no position line', () => {
  const games = Array.from({ length: 6 }, (_, i) => game({ goals: 1 }, i + 1))
  const d = buildDossier({ ...TRIAL_SAMPLE, split: positionSplitOf(games), lastGames: games })
  assert.match(d, /- forward: 6 games, 1 point a game/)
  assert.doesNotMatch(d, /His forward games by position/)
  assert.match(d, /, forward: 1 goal, 0 assists/)
})
