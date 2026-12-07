import assert from 'node:assert/strict'
import test from 'node:test'
import { MAX_PREGAME_PLAYERS, parsePregameQuery, pregameColumns } from './pregame.ts'

void test('a valid query keeps the order of the players', () => {
  assert.deepEqual(parsePregameQuery('7', '3,2,1,8,6'), { titleId: 7, playerIds: [3, 2, 1, 8, 6] })
})

void test('bad queries are null', () => {
  assert.equal(parsePregameQuery(undefined, '1'), null)
  assert.equal(parsePregameQuery('7', undefined), null)
  assert.equal(parsePregameQuery('7', ''), null)
  assert.equal(parsePregameQuery('7', '1,,2'), null)
  assert.equal(parsePregameQuery('7', '1,1'), null)
  assert.equal(parsePregameQuery('7', '0,1'), null)
  assert.equal(parsePregameQuery('7', '1,x'), null)
  assert.equal(parsePregameQuery('x', '1'), null)
  assert.equal(parsePregameQuery(['7'], '1'), null)
  const many = Array.from({ length: MAX_PREGAME_PLAYERS + 1 }, (_, i) => i + 1).join(',')
  assert.equal(parsePregameQuery('7', many), null)
})

void test('grid columns', () => {
  assert.deepEqual([1, 2, 3, 4, 5, 6, 7, 8].map(pregameColumns), [1, 2, 3, 2, 3, 3, 4, 4])
})
