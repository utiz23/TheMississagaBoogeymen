import assert from 'node:assert/strict'
import test from 'node:test'
import {
  cardDecision,
  cardTimeReached,
  hhmm,
  localParts,
  scheduledNight,
  weekdayName,
} from './ready-time.ts'

const at = (iso: string) => new Date(iso)

// 2026-12-04 is a Friday, 2026-12-05 a Saturday (winter: Edmonton is UTC-7).
void test('local parts: Edmonton date, weekday and minute (winter, UTC-7)', () => {
  const p = localParts(at('2026-12-05T23:30:00Z'))
  assert.deepEqual(p, { ymd: '2026-12-05', weekday: 6, minutes: 16 * 60 + 30 })
  assert.equal(weekdayName(p.weekday), 'Saturday')
  assert.equal(hhmm(p.minutes), '1630')
})

void test('local date is not the UTC date late in the evening', () => {
  // 02:00 UTC on Sunday is still Saturday evening in Edmonton.
  const p = localParts(at('2026-12-06T02:00:00Z'))
  assert.equal(p.ymd, '2026-12-05')
  assert.equal(p.weekday, 6)
})

void test('probable night: Friday and Saturday only', () => {
  // 16:30 Edmonton on each day of the week 2026-12-06 (Sun) to 2026-12-12 (Sat): 23:30 UTC.
  const days = [
    ['2026-12-06', false], // Sunday
    ['2026-12-07', false], // Monday
    ['2026-12-08', false], // Tuesday
    ['2026-12-09', false], // Wednesday
    ['2026-12-10', false], // Thursday
    ['2026-12-11', true], // Friday
    ['2026-12-12', true], // Saturday
  ] as const
  for (const [ymd, due] of days) {
    const night = scheduledNight(at(`${ymd}T23:30:00Z`))
    assert.equal(night !== null, due, ymd)
    if (due) assert.equal(night?.ymd, ymd)
  }
})

void test('window: from 16:30 up to, not including, 17:00', () => {
  assert.equal(scheduledNight(at('2026-12-11T23:29:59Z')), null)
  assert.notEqual(scheduledNight(at('2026-12-11T23:30:00Z')), null)
  assert.notEqual(scheduledNight(at('2026-12-11T23:59:59Z')), null)
  assert.equal(scheduledNight(at('2026-12-12T00:00:00Z')), null) // 17:00 local: window closed
})

void test('daylight saving: 16:30 stays 16:30 local across the spring change (2027-03-14)', () => {
  // Fri 2027-03-12 and Sat 2027-03-13 are still MST (UTC-7): 16:30 = 23:30 UTC.
  assert.equal(scheduledNight(at('2027-03-12T23:30:00Z'))?.ymd, '2027-03-12')
  assert.equal(scheduledNight(at('2027-03-13T23:30:00Z'))?.ymd, '2027-03-13')
  // Fri 2027-03-19 and Sat 2027-03-20 are MDT (UTC-6): 16:30 = 22:30 UTC.
  assert.equal(scheduledNight(at('2027-03-19T22:30:00Z'))?.ymd, '2027-03-19')
  assert.equal(scheduledNight(at('2027-03-20T22:30:00Z'))?.ymd, '2027-03-20')
  // The old winter instant is now 17:30 local: closed. The summer instant in winter is 15:30.
  assert.equal(scheduledNight(at('2027-03-20T23:30:00Z')), null)
  assert.equal(scheduledNight(at('2027-03-13T22:30:00Z')), null)
})

void test('daylight saving: the autumn change (2027-11-07)', () => {
  // Sat 2027-11-06 is MDT (UTC-6): 16:30 = 22:30 UTC. Fri 2027-11-12 is MST: 23:30 UTC.
  assert.equal(scheduledNight(at('2027-11-06T22:30:00Z'))?.ymd, '2027-11-06')
  assert.equal(scheduledNight(at('2027-11-12T23:30:00Z'))?.ymd, '2027-11-12')
  assert.equal(scheduledNight(at('2027-11-12T22:30:00Z')), null)
})

void test('card time: the usual start of the posting day (Saturday 19:00, Friday 18:30)', () => {
  const satPost = at('2026-12-12T23:30:00Z') // Sat 16:30
  assert.equal(cardTimeReached(at('2026-12-13T01:59:00Z'), satPost), false) // 18:59
  assert.equal(cardTimeReached(at('2026-12-13T02:00:00Z'), satPost), true) // 19:00
  const friPost = at('2026-12-11T23:30:00Z') // Fri 16:30
  assert.equal(cardTimeReached(at('2026-12-12T01:29:00Z'), friPost), false) // 18:29
  assert.equal(cardTimeReached(at('2026-12-12T01:30:00Z'), friPost), true) // 18:30
})

void test('card time across the daylight saving change keeps the local start time', () => {
  const post = at('2027-03-13T23:30:00Z') // Sat 16:30 MST
  assert.equal(cardTimeReached(at('2027-03-14T01:59:00Z'), post), false)
  assert.equal(cardTimeReached(at('2027-03-14T02:00:00Z'), post), true) // 19:00 MST
  const summer = at('2027-03-20T22:30:00Z') // Sat 16:30 MDT
  assert.equal(cardTimeReached(at('2027-03-21T00:59:00Z'), summer), false)
  assert.equal(cardTimeReached(at('2027-03-21T01:00:00Z'), summer), true) // 19:00 MDT
})

void test('a ping posted late waits 30 minutes before the card decision', () => {
  const post = at('2026-12-12T03:30:00Z') // Fri 20:30 local: after the usual start
  assert.equal(cardTimeReached(at('2026-12-12T03:59:00Z'), post), false)
  assert.equal(cardTimeReached(at('2026-12-12T04:00:00Z'), post), true)
})

void test('card decision: 5 in at once; 4 only at the start time; fewer: nothing', () => {
  const post = at('2026-12-12T23:30:00Z')
  const early = at('2026-12-13T00:30:00Z') // 17:30 local
  const start = at('2026-12-13T02:00:00Z') // 19:00 local
  assert.equal(cardDecision(5, early, post), 'post')
  assert.equal(cardDecision(6, early, post), 'post')
  assert.equal(cardDecision(4, early, post), 'wait')
  assert.equal(cardDecision(3, early, post), 'wait')
  assert.equal(cardDecision(4, start, post), 'post')
  assert.equal(cardDecision(3, start, post), 'too_few')
  assert.equal(cardDecision(0, start, post), 'too_few')
})
