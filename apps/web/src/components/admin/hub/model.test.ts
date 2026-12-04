import test from 'node:test'
import assert from 'node:assert/strict'
import type { AdminHubStatus } from '@eanhl/db/queries'
import {
  COULD_NOT_READ,
  NOT_SET_UP,
  agoText,
  buildDeadline,
  DEADLINE_LEAD_HOURS,
  buildLastGame,
  buildNeeds,
  buildSpend,
  buildSwitches,
  daysUntil,
  formatEdmontonTime,
} from './model.ts'

const NOW = new Date('2026-12-20T18:00:00Z')
const ok = <T>(value: T) => ({ state: 'ok', value }) as const

/** Everything read, everything quiet. */
function quiet(over: Partial<AdminHubStatus> = {}): AdminHubStatus {
  return {
    claimsWaiting: ok(0),
    contractsWaiting: ok(0),
    foTalks: ok({ frozen: 0, blocked: 0, parked: 0 }),
    foSwitches: ok({ talksOn: false, goalsOn: false, deadlineOn: false }),
    deadline: ok({ label: 'Season 2, NHL 27', endsAt: '2027-01-05T07:00:00.000Z' }),
    newsDesk: ok(false),
    memoryToWriters: ok(false),
    claimSwitches: ok({ extract: false, toWriters: false }),
    background: ok(false),
    aiSpendUsd: ok(0),
    lastGame: ok({ matchId: 5, playedAt: '2026-12-20T14:30:00.000Z' }),
    ...over,
  }
}

// ── times ────────────────────────────────────────────────────────────────────

void test('times are America/Edmonton, with the year only when it is not this year', () => {
  // 2026-12-20 14:30 UTC is 07:30 MST.
  assert.equal(formatEdmontonTime('2026-12-20T14:30:00Z', NOW), 'Dec 20, 7:30 AM')
  assert.equal(formatEdmontonTime('2027-01-05T07:00:00Z', NOW), 'Jan 5, 2027, 12:00 AM')
  assert.equal(formatEdmontonTime('nonsense', NOW), null)
})

void test('ago text counts hours and days', () => {
  assert.equal(agoText('2026-12-20T17:30:00Z', NOW), 'under an hour ago')
  assert.equal(agoText('2026-12-20T14:30:00Z', NOW), '3 h ago')
  assert.equal(agoText('2026-12-19T17:00:00Z', NOW), '1 day ago')
  assert.equal(agoText('2026-12-10T17:00:00Z', NOW), '10 days ago')
  assert.equal(agoText('x', NOW), null)
})

void test('days until rounds up and goes negative after', () => {
  assert.equal(daysUntil('2026-12-21T18:00:00Z', NOW), 1)
  assert.equal(daysUntil('2026-12-21T18:00:01Z', NOW), 2)
  assert.equal(daysUntil('2026-12-19T18:00:00Z', NOW), -1)
  assert.equal(daysUntil('x', NOW), null)
})

// ── Needs you ────────────────────────────────────────────────────────────────

void test('nothing waiting is all clear and has no items', () => {
  const n = buildNeeds(quiet(), NOW)
  assert.deepEqual(n.items, [])
  assert.equal(n.allClear, true)
})

void test('counts above zero become items that link to the page that handles them', () => {
  const n = buildNeeds(
    quiet({
      claimsWaiting: ok(3),
      contractsWaiting: ok(1),
      foTalks: ok({ frozen: 1, blocked: 2, parked: 1 }),
    }),
    NOW,
  )
  assert.deepEqual(
    n.items.map((i) => [i.key, i.href, i.title, i.tone]),
    [
      ['claims', '/admin/press-box/memory', '3 claims waiting for review', 'todo'],
      ['contracts', '/admin/contracts', '1 contract proposal waiting for approval', 'todo'],
      ['fo-stuck', '/admin/front-office', '3 front office talks frozen or blocked', 'todo'],
      ['fo-parked', '/admin/front-office', '1 front office talk parked', 'todo'],
    ],
  )
  assert.match(n.items[2]?.detail ?? '', /1 frozen, 2 blocked/)
  assert.equal(n.allClear, false)
})

void test('a count that could not be read is an unknown item, never a 0 and never all clear', () => {
  const n = buildNeeds(
    quiet({ claimsWaiting: { state: 'error' }, foTalks: { state: 'error' } }),
    NOW,
  )
  assert.deepEqual(
    n.items.map((i) => [i.key, i.tone, i.detail]),
    [
      ['claims', 'unknown', COULD_NOT_READ],
      ['fo-stuck', 'unknown', COULD_NOT_READ],
    ],
  )
  assert.equal(n.allClear, false)
  for (const i of n.items) assert.doesNotMatch(i.title, /^\d/)
})

void test('one failed panel does not hide the others', () => {
  const n = buildNeeds(quiet({ claimsWaiting: { state: 'error' }, contractsWaiting: ok(2) }), NOW)
  assert.deepEqual(
    n.items.map((i) => [i.key, i.tone]),
    [
      ['claims', 'unknown'],
      ['contracts', 'todo'],
    ],
  )
})

void test('a table not on the database yet cannot hold anything waiting', () => {
  const n = buildNeeds(
    quiet({ foTalks: { state: 'not_ready' }, claimsWaiting: { state: 'not_ready' } }),
    NOW,
  )
  assert.deepEqual(n.items, [])
})

void test('the deadline (season end minus 24 h) shows on Needs you from 7 days before to a day after', () => {
  const at = (iso: string) => ok({ label: 'Season 2, NHL 27', endsAt: iso })
  const far = buildNeeds(quiet({ deadline: at('2027-01-05T07:00:00Z') }), NOW)
  assert.deepEqual(far.items, [])
  const near = buildNeeds(quiet({ deadline: at('2026-12-27T18:00:00Z') }), NOW)
  assert.equal(near.items[0]?.title, 'The front office deadline is in 6 days')
  assert.equal(near.items[0].href, '/admin/front-office')
  assert.match(near.items[0].detail ?? '', /Read the deadline preview/)
  const day = buildNeeds(quiet({ deadline: at('2026-12-22T10:00:00Z') }), NOW)
  assert.equal(day.items[0]?.title, 'The front office deadline is less than a day away')
  const gone = buildNeeds(quiet({ deadline: at('2026-12-21T10:00:00Z') }), NOW)
  assert.equal(gone.items[0]?.title, 'The front office deadline run has started')
  const old = buildNeeds(quiet({ deadline: at('2026-12-19T18:00:00Z') }), NOW)
  assert.deepEqual(old.items, [])
  const none = buildNeeds(quiet({ deadline: ok(null) }), NOW)
  assert.deepEqual(none.items, [])
  const noEnd = buildNeeds(quiet({ deadline: ok({ label: 'S', endsAt: null }) }), NOW)
  assert.deepEqual(noEnd.items, [])
})

void test('the real season 2: deadline Jan 12, 5:00 PM Edmonton; the reminder starts Jan 5, 5:00 PM', () => {
  assert.equal(DEADLINE_LEAD_HOURS, 24)
  const season = ok({ label: 'Season 2, NHL 27', endsAt: '2027-01-14T00:00:00.000Z' })
  assert.match(buildDeadline(season, NOW).text, /^Jan 12, 2027, 5:00 PM/)
  assert.deepEqual(
    buildNeeds(quiet({ deadline: season }), new Date('2027-01-05T23:59:00Z')).items,
    [],
  )
  assert.equal(
    buildNeeds(quiet({ deadline: season }), new Date('2027-01-06T00:01:00Z')).items[0]?.title,
    'The front office deadline is in 7 days',
  )
})

// ── Status strip ─────────────────────────────────────────────────────────────

void test('switches show their stored value, ON only for a clear true', () => {
  const sw = buildSwitches(
    quiet({
      newsDesk: ok(true),
      claimSwitches: ok({ extract: true, toWriters: false }),
      foSwitches: ok({ talksOn: true, goalsOn: false, deadlineOn: true }),
    }),
  )
  assert.deepEqual(
    sw.map((s) => [s.key, s.text]),
    [
      ['news', 'ON'],
      ['memory', 'OFF'],
      ['claims-extract', 'ON'],
      ['claims-writers', 'OFF'],
      ['fo-talks', 'ON'],
      ['fo-goals', 'OFF'],
      ['fo-deadline', 'ON'],
      ['background', 'OFF'],
    ],
  )
})

void test('a switch that could not be read is never ON or OFF, and says why', () => {
  const sw = buildSwitches(
    quiet({
      foSwitches: { state: 'error' },
      claimSwitches: { state: 'not_ready' },
      background: { state: 'error' },
    }),
  )
  const by = new Map(sw.map((s) => [s.key, s]))
  for (const k of ['fo-talks', 'fo-goals', 'fo-deadline', 'background']) {
    assert.equal(by.get(k)?.text, COULD_NOT_READ, k)
    assert.equal(by.get(k)?.tone, 'unknown', k)
  }
  for (const k of ['claims-extract', 'claims-writers']) {
    assert.equal(by.get(k)?.text, NOT_SET_UP, k)
    assert.equal(by.get(k)?.tone, 'unknown', k)
  }
  assert.equal(by.get('news')?.text, 'OFF')
})

void test('every switch links to the page where it is changed', () => {
  for (const s of buildSwitches(quiet())) assert.match(s.href, /^\/admin\//)
})

void test('spend shows dollars against the limit, with warn at 80% and stop at 95%', () => {
  assert.deepEqual(buildSpend(ok(4.25), 20), {
    text: '$4.25 of $20.00 (21%)',
    level: 'ok',
    pct: 21,
  })
  assert.equal(buildSpend(ok(16), 20).level, 'warn')
  assert.equal(buildSpend(ok(19), 20).level, 'stop')
  assert.equal(buildSpend(ok(25), 20).pct, 100)
  assert.deepEqual(buildSpend({ state: 'error' }, 20), {
    text: COULD_NOT_READ,
    level: 'unknown',
    pct: null,
  })
  assert.equal(buildSpend({ state: 'not_ready' }, 20).text, NOT_SET_UP)
})

void test('the last game shows its end time in Edmonton and how long ago', () => {
  assert.deepEqual(buildLastGame(ok({ matchId: 5, playedAt: '2026-12-20T14:30:00.000Z' }), NOW), {
    text: 'Dec 20, 7:30 AM',
    ago: '3 h ago',
    known: true,
  })
  assert.deepEqual(buildLastGame(ok(null), NOW), { text: 'No games yet', ago: null, known: true })
  assert.deepEqual(buildLastGame({ state: 'error' }, NOW), {
    text: COULD_NOT_READ,
    ago: null,
    known: false,
  })
})

void test('the deadline line counts days, and says so when it cannot be read', () => {
  assert.deepEqual(buildDeadline(ok({ label: 'S', endsAt: '2027-01-05T07:00:00.000Z' }), NOW), {
    text: 'Jan 4, 2027, 12:00 AM (in 15 days)',
    known: true,
  })
  assert.equal(buildDeadline(ok(null), NOW).text, 'No season is running')
  assert.equal(buildDeadline(ok({ label: 'S', endsAt: null }), NOW).text, 'S: no end date')
  assert.equal(buildDeadline({ state: 'error' }, NOW).known, false)
  assert.equal(buildDeadline({ state: 'not_ready' }, NOW).text, NOT_SET_UP)
})
