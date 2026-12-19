import test from 'node:test'
import assert from 'node:assert/strict'
import {
  isNightOver,
  nightCallReading,
  nightOverAtMs,
  nightQuietMs,
  NIGHT_CALL_STALE_MS,
  NIGHT_QUIET_DAY_MS,
  NIGHT_QUIET_LATE_MS,
  type NightCallReading,
  type NightCallRowLike,
} from './night-end.js'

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

// ── The call check ────────────────────────────────────────────────────────────────────────────────

const at = (iso: string, plusMin = 0) => new Date(Date.parse(iso) + plusMin * MIN)
// 2026-12-19 20:00 MST = 03:00 UTC on the 20th: a game that ended from 19:00 (quiet time 60 min).
const LATE_END = new Date('2026-12-20T03:00:00Z')
// 18:59 MST = 01:59 UTC; 19:00 MST = 02:00 UTC (the edge).
const END_1859 = new Date('2026-12-20T01:59:00Z')
const END_1900 = new Date('2026-12-20T02:00:00Z')
const reading = (state: NightCallReading['state'], sinceMinAfterEnd = 0, end = LATE_END) => ({
  state,
  since: at(end.toISOString(), sinceMinAfterEnd),
})
const over = (end: Date, minAfter: number, call: NightCallReading | null) =>
  isNightOver(end, at(end.toISOString(), minAfter), call)

void test('no reading, or unknown: exactly the clock rule', () => {
  for (const end of [END_1859, END_1900, LATE_END, new Date('2026-12-18T19:00:00Z')]) {
    for (const call of [null, reading('unknown', 0, end)]) {
      assert.equal(nightOverAtMs(end, call), end.getTime() + nightQuietMs(end))
    }
  }
  assert.deepEqual([over(LATE_END, 59, null), over(LATE_END, 60, null)], [false, true])
  assert.deepEqual(
    [over(LATE_END, 59, reading('unknown')), over(LATE_END, 60, reading('unknown'))],
    [false, true],
  )
})

void test('18:59 / 19:00 edge: before 19:00 the call is ignored, from 19:00 it counts', () => {
  // 18:59: clock rule only (150 min), even for "left" for a long time and "in_call".
  const left = reading('left', 1, END_1859)
  assert.equal(over(END_1859, 40, left), false)
  assert.equal(over(END_1859, 149, left), false)
  assert.equal(over(END_1859, 150, left), true)
  assert.equal(over(END_1859, 149, reading('in_call', 0, END_1859)), false)
  // 19:00: left for 10 min and 30 min after the game = over.
  const left19 = reading('left', 1, END_1900)
  assert.equal(over(END_1900, 29, left19), false)
  assert.equal(over(END_1900, 30, left19), true)
})

void test('in_call: not over until 150 min after the last game', () => {
  const call = reading('in_call')
  assert.deepEqual(
    [over(LATE_END, 60, call), over(LATE_END, 100, call), over(LATE_END, 149, call)],
    [false, false, false],
  )
  assert.equal(over(LATE_END, 150, call), true)
})

void test('left: 10 min after leaving AND 30 min after the game; 9 vs 10 min', () => {
  // Left at +5 min: 10 min later is +15, but the game is not 30 min old until +30.
  const early = reading('left', 5)
  assert.deepEqual([over(LATE_END, 14, early), over(LATE_END, 29, early)], [false, false])
  assert.equal(over(LATE_END, 30, early), true)
  // Left at +40 min: 9 min after leaving (+49) is not over, 10 min (+50) is.
  const mid = reading('left', 40)
  assert.deepEqual([over(LATE_END, 49, mid), over(LATE_END, 50, mid)], [false, true])
  // Left at +55: still not over at +60 (clock rule would say over), over at +65.
  const late = reading('left', 55)
  assert.deepEqual(
    [over(LATE_END, 60, late), over(LATE_END, 64, late), over(LATE_END, 65, late)],
    [false, false, true],
  )
})

void test('149 vs 150 min: the 150-min limit always ends the night', () => {
  // Left just now at +149: the 10-min rule would wait to +159, the limit ends it at +150.
  const justLeft = reading('left', 149)
  assert.deepEqual([over(LATE_END, 149, justLeft), over(LATE_END, 150, justLeft)], [false, true])
  assert.equal(over(LATE_END, 150, reading('in_call')), true)
  assert.equal(over(LATE_END, 149, reading('in_call')), false)
})

void test('the over moment never moves past 150 min after the game', () => {
  for (const state of ['in_call', 'left', 'unknown'] as const) {
    for (const since of [0, 30, 100, 149, 400]) {
      assert.ok(nightOverAtMs(LATE_END, reading(state, since)) <= LATE_END.getTime() + 150 * MIN)
    }
  }
})

const row = (over: Partial<NightCallRowLike> = {}): NightCallRowLike => ({
  matchId: 7,
  state: 'left',
  since: at('2026-12-20T03:30:00Z'),
  refreshedAt: at('2026-12-20T03:40:00Z'),
  ...over,
})

void test('a reading: fresh row of the same game only; stale, another game and no row are unknown', () => {
  const now = at('2026-12-20T03:40:00Z')
  const game = { matchId: 7 }
  assert.deepEqual(nightCallReading(row(), game, now), {
    state: 'left',
    since: at('2026-12-20T03:30:00Z'),
  })
  // 5 minutes old is still fresh, older than 5 minutes is stale.
  assert.ok(nightCallReading(row(), game, at('2026-12-20T03:40:00Z', 5)) !== null)
  assert.equal(
    nightCallReading(row(), game, new Date(now.getTime() + NIGHT_CALL_STALE_MS + 1)),
    null,
  )
  assert.equal(nightCallReading(row(), { matchId: 8 }, now), null)
  assert.equal(nightCallReading(null, game, now), null)
  assert.equal(nightCallReading(row(), null, now), null)
})
