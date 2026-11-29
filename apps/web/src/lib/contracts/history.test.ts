import test from 'node:test'
import assert from 'node:assert/strict'
import type { ContractHistoryRow } from '@eanhl/db/queries'
import {
  mainPositionGroup,
  mergeHistory,
  positionGroupOf,
  titleSpan,
  type TitleLine,
} from './history.ts'

const row = (over: Partial<ContractHistoryRow>): ContractHistoryRow => ({
  playerId: 1,
  titleOrder: 26,
  position: null,
  source: 'ea',
  skaterGp: 0,
  points: 0,
  goalieGp: 0,
  goalieWins: null,
  savePct: null,
  ...over,
})

void test('the line with the most games wins for a (player, title): EA over stored games', () => {
  const m = mergeHistory([
    row({ source: 'games', skaterGp: 123, points: 300 }),
    row({ source: 'ea', skaterGp: 581, points: 881 }),
  ])
  assert.equal(m.get(1)?.length, 1)
  assert.equal(m.get(1)?.[0]?.source, 'ea')
  assert.equal(m.get(1)?.[0]?.skaterGp, 581)
})

void test('a zero EA row does not hide stored games, and a tie goes to EA, then the archive', () => {
  const zero = mergeHistory([
    row({ playerId: 28, source: 'ea' }),
    row({ playerId: 28, source: 'games', skaterGp: 4, points: 5 }),
  ])
  assert.equal(zero.get(28)?.[0]?.source, 'games')
  const tie = mergeHistory([
    row({ source: 'games', skaterGp: 10 }),
    row({ source: 'archive', skaterGp: 10 }),
    row({ source: 'ea', skaterGp: 10 }),
  ])
  assert.equal(tie.get(1)?.[0]?.source, 'ea')
})

void test('titles come oldest first; a player with no games has no history', () => {
  const m = mergeHistory([
    row({ titleOrder: 26, source: 'ea', skaterGp: 5 }),
    row({ titleOrder: 22, source: 'archive', skaterGp: 8 }),
    row({ playerId: 2, titleOrder: 26, source: 'ea' }),
  ])
  assert.deepEqual(
    m.get(1)?.map((l) => l.titleOrder),
    [22, 26],
  )
  assert.equal(m.has(2), false)
  assert.deepEqual(titleSpan(m.get(1) ?? []), { first: 22, last: 26 })
  assert.equal(titleSpan([]), null)
})

void test('goalie games count as games', () => {
  const m = mergeHistory([row({ goalieGp: 40, goalieWins: 20, savePct: 75 })])
  assert.equal(m.get(1)?.[0]?.goalieGp, 40)
})

const tl = (titleOrder: number, skaterGp: number, position: string | null): TitleLine => ({
  titleOrder,
  skaterGp,
  points: 0,
  goalieGp: 0,
  goalieWins: null,
  savePct: null,
  position,
  source: 'ea',
})

void test('position groups: any defence position is D, every other skater position is F', () => {
  for (const p of ['defenseMen', 'leftDefenseMen', 'rightDefenseMen']) {
    assert.equal(positionGroupOf(p), 'D')
  }
  for (const p of ['center', 'leftWing', 'rightWing', null, undefined]) {
    assert.equal(positionGroupOf(p), 'F')
  }
})

void test('the main position is the group with the most games; a role switch follows the games', () => {
  // Erb: defenceman in both EA titles.
  assert.equal(mainPositionGroup([tl(26, 581, 'defenseMen'), tl(27, 165, 'defenseMen')], null), 'D')
  // Z Wang switched: 165 games as a centre, then 44 on defence -> forward.
  assert.equal(mainPositionGroup([tl(26, 165, 'center'), tl(27, 44, 'defenseMen')], null), 'F')
  // A move that has more games than the first role wins.
  assert.equal(mainPositionGroup([tl(26, 40, 'center'), tl(27, 90, 'defenseMen')], null), 'D')
  // Wings and centres add up as forwards against one defence title.
  assert.equal(
    mainPositionGroup(
      [tl(25, 100, 'leftWing'), tl(26, 100, 'center'), tl(27, 150, 'defenseMen')],
      null,
    ),
    'F',
  )
})

void test('no title says a position: the profile preference decides, else forward', () => {
  assert.equal(mainPositionGroup([tl(22, 200, null)], 'leftDefenseMen'), 'D')
  assert.equal(mainPositionGroup([tl(22, 200, null)], 'center'), 'F')
  assert.equal(mainPositionGroup([tl(22, 200, null)], null), 'F')
  assert.equal(mainPositionGroup([], undefined), 'F')
  // A title position beats the preference.
  assert.equal(mainPositionGroup([tl(26, 100, 'center')], 'leftDefenseMen'), 'F')
})

void test('the position of a title line comes through the merge', () => {
  const m = mergeHistory([row({ source: 'ea', skaterGp: 50, position: 'defenseMen' })])
  assert.equal(m.get(1)?.[0]?.position, 'defenseMen')
})
