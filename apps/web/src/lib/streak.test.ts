import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { MatchResult } from '@eanhl/db'
import { currentStreak } from './streak.ts'

const wins = (n: number): MatchResult[] => Array.from({ length: n }, () => 'WIN')

test('a streak longer than 10 is counted in full', () => {
  assert.deepEqual(currentStreak([...wins(12), 'OTL', 'LOSS', 'WIN']), { kind: 'W', count: 12 })
})

test('a streak that reaches the first game of the title counts every game', () => {
  assert.deepEqual(currentStreak(wins(37)), { kind: 'W', count: 37 })
})

test('a DNF counts as a loss: it extends a losing run and ends a winning one', () => {
  assert.deepEqual(currentStreak(['LOSS', 'DNF', 'LOSS', 'WIN']), { kind: 'L', count: 3 })
  assert.deepEqual(currentStreak(['WIN', 'DNF', 'WIN']), { kind: 'W', count: 1 })
})

test('overtime losses are their own run', () => {
  assert.deepEqual(currentStreak(['OTL', 'OTL', 'LOSS']), { kind: 'OT', count: 2 })
})

test('no games: no streak', () => {
  assert.equal(currentStreak([]), null)
})
