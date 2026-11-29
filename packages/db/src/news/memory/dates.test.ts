import test from 'node:test'
import assert from 'node:assert/strict'
import { nightDaysBetween } from './dates.js'

void test('counts whole Edmonton nights', () => {
  const game = new Date('2026-11-08T23:00:00-07:00')
  const now = new Date('2026-11-29T09:00:00-07:00')
  assert.equal(nightDaysBetween(game, now), 21)
})

void test('a game before 06:00 belongs to the previous night', () => {
  assert.equal(
    nightDaysBetween(new Date('2026-11-09T05:59:00-07:00'), new Date('2026-11-09T06:01:00-07:00')),
    1,
  )
})

void test('same night is 0', () => {
  assert.equal(
    nightDaysBetween(new Date('2026-11-09T19:00:00-07:00'), new Date('2026-11-10T02:00:00-07:00')),
    0,
  )
})

void test('a daylight-saving change does not shift the count', () => {
  // Clocks go back on 2026-11-01 in Edmonton.
  assert.equal(
    nightDaysBetween(new Date('2026-10-30T20:00:00-06:00'), new Date('2026-11-02T20:00:00-07:00')),
    3,
  )
})
