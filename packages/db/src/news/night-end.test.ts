import test from 'node:test'
import assert from 'node:assert/strict'
import { nightQuietMs, NIGHT_QUIET_DAY_MS, NIGHT_QUIET_LATE_MS } from './night-end.js'

const MIN = 60_000

void test('the two quiet times: 150 minutes before 19:00, 60 minutes from 19:00 to the 06:00 cut', () => {
  assert.equal(NIGHT_QUIET_DAY_MS, 150 * MIN)
  assert.equal(NIGHT_QUIET_LATE_MS, 60 * MIN)
})

void test('winter (MST, UTC-7): 18:59 is early, 19:00 is late', () => {
  // 2026-12-18 18:59 MST = 2026-12-19 01:59 UTC
  assert.equal(nightQuietMs(new Date('2026-12-19T01:59:00Z')), 150 * MIN)
  assert.equal(nightQuietMs(new Date('2026-12-19T02:00:00Z')), 60 * MIN)
})

void test('summer (MDT, UTC-6): 18:59 is early, 19:00 is late', () => {
  // 2026-07-15 18:59 MDT = 2026-07-16 00:59 UTC
  assert.equal(nightQuietMs(new Date('2026-07-16T00:59:00Z')), 150 * MIN)
  assert.equal(nightQuietMs(new Date('2026-07-16T01:00:00Z')), 60 * MIN)
})

void test('after midnight is still late, up to 05:59; 06:00 (the night cut) is early again', () => {
  // Winter: 00:30 MST = 07:30 UTC; 05:59 MST = 12:59 UTC; 06:00 MST = 13:00 UTC.
  assert.equal(nightQuietMs(new Date('2026-12-19T07:30:00Z')), 60 * MIN)
  assert.equal(nightQuietMs(new Date('2026-12-19T12:59:00Z')), 60 * MIN)
  assert.equal(nightQuietMs(new Date('2026-12-19T13:00:00Z')), 150 * MIN)
  // Summer: 00:30 MDT = 06:30 UTC; 05:59 MDT = 11:59 UTC; 06:00 MDT = 12:00 UTC.
  assert.equal(nightQuietMs(new Date('2026-07-16T06:30:00Z')), 60 * MIN)
  assert.equal(nightQuietMs(new Date('2026-07-16T11:59:00Z')), 60 * MIN)
  assert.equal(nightQuietMs(new Date('2026-07-16T12:00:00Z')), 150 * MIN)
})

void test('noon and midnight', () => {
  assert.equal(nightQuietMs(new Date('2026-12-18T19:00:00Z')), 150 * MIN) // 12:00 MST
  assert.equal(nightQuietMs(new Date('2026-12-19T07:00:00Z')), 60 * MIN) // 00:00 MST
})

void test('the clock change days: Edmonton wall time, not UTC', () => {
  // Spring forward 2026-03-08 (02:00 MST -> 03:00 MDT, at 09:00 UTC): 09:30 UTC is 03:30 MDT.
  assert.equal(nightQuietMs(new Date('2026-03-08T09:30:00Z')), 60 * MIN)
  // The evening of that day: 18:59 MDT = 00:59 UTC next day; 19:00 MDT = 01:00 UTC.
  assert.equal(nightQuietMs(new Date('2026-03-09T00:59:00Z')), 150 * MIN)
  assert.equal(nightQuietMs(new Date('2026-03-09T01:00:00Z')), 60 * MIN)
  // Fall back 2026-11-01 (02:00 MDT -> 01:00 MST, at 08:00 UTC): 18:59 MST = 01:59 UTC on 11-02.
  assert.equal(nightQuietMs(new Date('2026-11-02T01:59:00Z')), 150 * MIN)
  assert.equal(nightQuietMs(new Date('2026-11-02T02:00:00Z')), 60 * MIN)
})

void test('an invalid date is an error', () => {
  assert.throws(() => nightQuietMs(new Date('nope')), /invalid date/)
})
