import test from 'node:test'
import assert from 'node:assert/strict'
import type { ContractHistoryRow } from '@eanhl/db/queries'
import { mergeHistory, titleSpan } from './history.ts'

const row = (over: Partial<ContractHistoryRow>): ContractHistoryRow => ({
  playerId: 1,
  titleOrder: 26,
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
