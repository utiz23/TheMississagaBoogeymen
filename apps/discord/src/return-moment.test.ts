import test from 'node:test'
import assert from 'node:assert/strict'
import { planBuzz, type BuzzPlan, type MemberReturn } from '@eanhl/db/news'
import { applyFinalsFloor, type ClubFinalsFacts } from './club-finals.ts'
import {
  applyReturnFloor,
  isReturnBigMoment,
  returnBlock,
  returnFactLines,
  returnFloor,
  returnNumbers,
  returnPressNotes,
  returnTrusted,
  returnsOnSheet,
  RETURN_END,
  RETURN_START,
  type ReturnFacts,
} from './return-moment.ts'
import { oct12Facts } from './news/test-fixtures.ts'

/** The memory detector's return of live game 3447 (Z Wang, 2026-11-15): 36 nights, 48 club games. */
const found = (over: Partial<MemberReturn> = {}): MemberReturn => ({
  playerId: 1,
  name: 'Skater A',
  matchId: 3447,
  playedAt: new Date('2026-11-15T00:15:58Z'),
  previousMatchId: 3394,
  gapDays: 36,
  clubGamesMissed: 48,
  long: true,
  ...over,
})

const sheet = () => {
  const base = oct12Facts('game')
  return { ...base.games[0]!, matchId: 3447, overtime: false, scoreFor: 1, scoreAgainst: 2 }
}
const quiet = (): BuzzPlan => ({
  level: 'quiet',
  score: 1,
  reasons: ['x'],
  posts: 1,
  articles: [],
})

const back: ReturnFacts = { playerId: 1, name: 'Skater A', clubGamesMissed: 48, daysOut: 36 }

void test('returnsOnSheet: a long return of a player on the sheet carries the counted numbers and the sheet name', () => {
  assert.deepEqual(returnsOnSheet([found({ name: 'db spelling' })], sheet()), [back])
})

void test('returnsOnSheet: a short gap gives nothing (normal behaviour stays)', () => {
  assert.deepEqual(
    returnsOnSheet([found({ long: false, gapDays: 12, clubGamesMissed: 5 })], sheet()),
    [],
  )
})

void test('returnsOnSheet: a player who is not on the sheet (guest, AI goalie, "Leave me out") gives nothing', () => {
  assert.deepEqual(returnsOnSheet([found({ playerId: 999 })], sheet()), [])
  const aiOnly = { ...sheet(), players: [] }
  assert.deepEqual(returnsOnSheet([found()], aiOnly), [])
})

void test('the floor is big when somebody came back, none otherwise', () => {
  assert.equal(returnFloor([back]), 'big')
  assert.equal(returnFloor([]), null)
  assert.equal(isReturnBigMoment([back]), true)
  assert.equal(isReturnBigMoment([]), false)
})

void test('applyReturnFloor: a long return lifts a quiet game to big (3-5 posts, a game story, reason noted)', () => {
  const game = sheet()
  const big = applyReturnFloor(quiet(), game, [back])
  assert.equal(big.level, 'big')
  assert.deepEqual(big.articles, ['game'])
  assert.ok(big.posts >= 3 && big.posts <= 5)
  assert.ok(big.reasons.includes('Long-absence return big'))
  // Seeded: the same game always gives the same plan.
  assert.deepEqual(applyReturnFloor(quiet(), game, [back]), big)
})

void test('applyReturnFloor: a normal game with a short gap is untouched (same object)', () => {
  const plan = quiet()
  assert.equal(applyReturnFloor(plan, sheet(), []), plan)
  const normal: BuzzPlan = { ...plan, level: 'normal', posts: 2 }
  assert.equal(
    applyReturnFloor(normal, sheet(), returnsOnSheet([found({ long: false })], sheet())),
    normal,
  )
})

void test('applyReturnFloor: never lowers a level; a Club Finals huge stays huge', () => {
  const huge: BuzzPlan = {
    level: 'huge',
    score: 20,
    reasons: [],
    posts: 7,
    articles: ['game', 'column'],
  }
  assert.equal(applyReturnFloor(huge, sheet(), [back]), huge)
  const historic: BuzzPlan = { ...huge, level: 'historic' }
  assert.equal(applyReturnFloor(historic, sheet(), [back]), historic)
  const big: BuzzPlan = { ...huge, level: 'big', posts: 4, articles: ['game'] }
  assert.equal(applyReturnFloor(big, sheet(), [back]), big)
  // Both floors together, in the order the cycle applies them.
  const finalsHuge: ClubFinalsFacts = {
    attempt: 3,
    round: 4,
    gameInRound: 2,
    roundWinsAfter: 1,
    roundLossesAfter: 1,
    attemptWinsAfter: 8,
    attemptLossesAfter: 2,
    isFinal: true,
    roundWon: false,
    eliminated: false,
    finalWon: false,
  }
  const both = applyReturnFloor(applyFinalsFloor(quiet(), sheet(), finalsHuge), sheet(), [back])
  assert.equal(both.level, 'huge')
})

void test('applyReturnFloor: a game that ended early stays quiet', () => {
  const plan = quiet()
  assert.equal(applyReturnFloor(plan, { ...sheet(), endedEarly: true }, [back]), plan)
})

void test('applyReturnFloor: a real game plan (planBuzz) is only raised, never changed above big', () => {
  const base = oct12Facts('game')
  for (let id = 1; id <= 200; id++) {
    const game = { ...base.games[0]!, matchId: id }
    const plan = planBuzz(game, base)
    const out = applyReturnFloor(plan, game, [back])
    if (game.endedEarly) assert.equal(out, plan)
    else if (plan.level === 'quiet' || plan.level === 'normal') assert.equal(out.level, 'big')
    else assert.equal(out, plan)
  }
})

void test('fact line: names the player and states the games and days, nothing else with a digit', () => {
  const [line] = returnFactLines(back)
  assert.equal(
    line,
    'Skater A is back after a long absence. He missed 48 club games and had been out for 36 days.',
  )
  assert.deepEqual(line!.match(/\d+/g), ['48', '36'])
  assert.equal(
    returnFactLines({ ...back, clubGamesMissed: 1 }, 'WestKent')[0],
    'The game against WestKent: Skater A is back after a long absence. He missed 1 club game and had been out for 36 days.',
  )
})

void test('block, trusted notes, press notes and numbers carry the same facts', () => {
  const block = returnBlock([{ opponent: null, returns: [back] }])!
  assert.ok(block.startsWith(RETURN_START))
  assert.ok(block.endsWith(RETURN_END))
  assert.ok(block.includes('- Skater A is back after a long absence.'))
  assert.ok(block.includes('Never say why he was away'))
  assert.deepEqual(returnTrusted([{ opponent: null, returns: [back] }]), [
    'Club tracker: Skater A is back after a long absence. He missed 48 club games and had been out for 36 days.',
  ])
  assert.deepEqual(returnPressNotes([back]), [
    'Return: Skater A is back after a long absence. He missed 48 club games and had been out for 36 days.',
  ])
  assert.deepEqual(
    [...returnNumbers([back])].sort((a, b) => a - b),
    [36, 48],
  )
  assert.equal(returnBlock([]), null)
  assert.equal(returnBlock([{ opponent: 'X', returns: [] }]), null)
  assert.deepEqual(returnTrusted([]), [])
})
