import test from 'node:test'
import assert from 'node:assert/strict'
import type { NightCallReading } from '@eanhl/db/news'
import type { NightCandidate } from '@eanhl/db/queries'
import {
  ARTICLE_WAIT_MS,
  MANUAL_PENDING_STALE_MS,
  MANUAL_REQUEST_EXPIRES_MS,
  NIGHT_WINDOW_MS,
  RECAP_COOLDOWN_MS,
  RECAP_LATEST_WINDOW_MS,
  decideNightCard,
  decideRecap,
  isSoFar,
} from './night-rules.ts'

const MIN = 60_000
// 05:00 UTC = 22:00 Edmonton (winter): a late game, quiet time 60 min.
const END = new Date('2026-12-19T05:00:00Z')
// 23:00 UTC = 16:00 Edmonton: an early game, quiet time 150 min.
const EARLY_END = new Date('2026-12-18T23:00:00Z')
const at = (minutesAfterEnd: number, end: Date = END) =>
  new Date(end.getTime() + minutesAfterEnd * MIN)
const cand = (over: Partial<NightCandidate> = {}): NightCandidate => ({
  night: '2026-12-18',
  lastGameEndedAt: END.toISOString(),
  coversUntil: END.toISOString(),
  newsStatus: 'done',
  manualCoversLastGame: false,
  ...over,
})
const early = (over: Partial<NightCandidate> = {}) =>
  cand({ lastGameEndedAt: EARLY_END.toISOString(), coversUntil: EARLY_END.toISOString(), ...over })

void test('the numbers: window 6 h, wait for the article 45 min, /recap 24 h and 10 min', () => {
  assert.equal(NIGHT_WINDOW_MS, 6 * 60 * MIN)
  assert.equal(ARTICLE_WAIT_MS, 45 * MIN)
  assert.equal(RECAP_COOLDOWN_MS, 10 * MIN)
  assert.equal(RECAP_LATEST_WINDOW_MS, 24 * 60 * MIN)
})

void test('due when the quiet time of the clock has passed: 60 min after a late game', () => {
  assert.deepEqual(decideNightCard(cand(), at(0)), { action: 'wait', why: 'not due yet' })
  assert.deepEqual(decideNightCard(cand(), at(59)), { action: 'wait', why: 'not due yet' })
  assert.deepEqual(decideNightCard(cand(), at(60)), { action: 'post', withLink: true })
})

void test('due 150 min after a game that ended before 19:00 (more games are likely)', () => {
  const c = early()
  assert.deepEqual(decideNightCard(c, at(60, EARLY_END)), { action: 'wait', why: 'not due yet' })
  assert.deepEqual(decideNightCard(c, at(149, EARLY_END)), { action: 'wait', why: 'not due yet' })
  assert.deepEqual(decideNightCard(c, at(150, EARLY_END)), { action: 'post', withLink: true })
})

void test('18:59 Edmonton waits 150 min, 19:00 waits 60 min', () => {
  const e1859 = new Date('2026-12-19T01:59:00Z')
  const e1900 = new Date('2026-12-19T02:00:00Z')
  const a = cand({ lastGameEndedAt: e1859.toISOString(), coversUntil: e1859.toISOString() })
  const b = cand({ lastGameEndedAt: e1900.toISOString(), coversUntil: e1900.toISOString() })
  assert.equal(decideNightCard(a, at(100, e1859)).action, 'wait')
  assert.equal(decideNightCard(a, at(150, e1859)).action, 'post')
  assert.equal(decideNightCard(b, at(59, e1900)).action, 'wait')
  assert.equal(decideNightCard(b, at(60, e1900)).action, 'post')
})

void test('after 6 hours the night is too old', () => {
  assert.deepEqual(decideNightCard(cand(), at(360)), { action: 'post', withLink: true })
  assert.deepEqual(decideNightCard(cand(), at(361)), { action: 'expired' })
})

void test('waits for the night job to be done, failed or skipped, then posts', () => {
  for (const newsStatus of [null, 'pending'] as const) {
    assert.deepEqual(decideNightCard(cand({ newsStatus }), at(70)), {
      action: 'wait',
      why: 'waiting for the night article',
    })
  }
  assert.deepEqual(decideNightCard(cand({ newsStatus: 'done' }), at(70)), {
    action: 'post',
    withLink: true,
  })
  // A failed or skipped job has no article coming: post, no wait. The link is still looked up.
  for (const newsStatus of ['failed', 'skipped'] as const) {
    assert.deepEqual(decideNightCard(cand({ newsStatus }), at(61)), {
      action: 'post',
      withLink: true,
    })
  }
})

void test('waits 45 minutes at most from the moment the card is due, then posts without the link', () => {
  const c = cand({ newsStatus: 'pending' })
  assert.equal(decideNightCard(c, at(104)).action, 'wait')
  assert.deepEqual(decideNightCard(c, at(105)), { action: 'post', withLink: false })
  assert.deepEqual(decideNightCard(cand({ newsStatus: null }), at(200)), {
    action: 'post',
    withLink: false,
  })
  // An early game: due at 150, the article wait runs to 195.
  const e = early({ newsStatus: 'pending' })
  assert.equal(decideNightCard(e, at(194, EARLY_END)).action, 'wait')
  assert.deepEqual(decideNightCard(e, at(195, EARLY_END)), { action: 'post', withLink: false })
})

void test('a posted manual card that covers the last counted game skips the automatic one', () => {
  const c = cand({ manualCoversLastGame: true, newsStatus: 'pending' })
  assert.deepEqual(decideNightCard(c, at(70)), {
    action: 'skip',
    reason: 'a manual card already covers the last game',
  })
  // Still not due: wait first (the row is written only when the card is due).
  assert.equal(decideNightCard(c, at(30)).action, 'wait')
})

void test('the soFar rule: the night is not over yet by the same quiet-time function', () => {
  assert.equal(isSoFar(END.toISOString(), at(0)), true)
  assert.equal(isSoFar(END.toISOString(), at(59)), true)
  assert.equal(isSoFar(END.toISOString(), at(60)), false)
  assert.equal(isSoFar(END.toISOString(), at(300)), false)
  // An early game: still "so far" at 149 min.
  assert.equal(isSoFar(EARLY_END.toISOString(), at(149, EARLY_END)), true)
  assert.equal(isSoFar(EARLY_END.toISOString(), at(150, EARLY_END)), false)
})

const snap = (over: Partial<Parameters<typeof decideRecap>[0]> = {}) => ({
  night: '2026-12-18',
  lastGameEndedAt: END.toISOString(),
  manualOpen: false,
  lastPostedAt: null,
  ...over,
})

void test('/recap: a night with a game in the last 24 h, nothing waiting, no card in 10 min ⇒ request it', () => {
  assert.deepEqual(decideRecap(snap(), at(30)), { ok: true, night: '2026-12-18' })
  assert.deepEqual(decideRecap(snap(), at(23 * 60)), { ok: true, night: '2026-12-18' })
})

void test('/recap refuses: no game in the last 24 h', () => {
  const r = decideRecap(snap(), at(24 * 60 + 1))
  assert.equal(r.ok, false)
  assert.match(r.ok ? '' : r.text, /no game/i)
  assert.equal(decideRecap(snap({ night: null, lastGameEndedAt: null }), at(5)).ok, false)
})

void test('/recap refuses: a request already waits', () => {
  const r = decideRecap(snap({ manualOpen: true }), at(30))
  assert.equal(r.ok, false)
  assert.match(r.ok ? '' : r.text, /already/i)
})

void test('/recap refuses: a card was posted in the last 10 minutes', () => {
  const r = decideRecap(snap({ lastPostedAt: at(25).toISOString() }), at(30))
  assert.equal(r.ok, false)
  assert.match(r.ok ? '' : r.text, /minutes/i)
  assert.equal(decideRecap(snap({ lastPostedAt: at(19).toISOString() }), at(30)).ok, true)
  assert.equal(decideRecap(snap({ lastPostedAt: at(20).toISOString() }), at(30)).ok, false)
  assert.equal(decideRecap(snap({ lastPostedAt: at(20).toISOString() }), at(31)).ok, true)
})

void test('/recap: the order of the refusals is stable (no game, then waiting, then cooldown)', () => {
  const now = at(24 * 60 + 5)
  const both = decideRecap(snap({ manualOpen: true, lastPostedAt: at(24 * 60).toISOString() }), now)
  assert.equal(both.ok, false)
  assert.match(both.ok ? '' : both.text, /no game/i)
})

void test('stale manual rows: a request expires in 30 min, a pending row is stale after 10 min', () => {
  assert.equal(MANUAL_REQUEST_EXPIRES_MS, 30 * MIN)
  assert.equal(MANUAL_PENDING_STALE_MS, 10 * MIN)
})

// ── The call check (NIGHT_CALL_CHECK=on): decision 3, line by line ──────────────────────────────────

const reading = (
  state: NightCallReading['state'],
  sinceMin = 0,
  end: Date = END,
): NightCallReading => ({ state, since: at(sinceMin, end) })

void test('call rule: no reading or unknown = the clock rule, to the minute', () => {
  for (const call of [null, reading('unknown')]) {
    assert.equal(decideNightCard(cand(), at(59), call).action, 'wait')
    assert.equal(decideNightCard(cand(), at(60), call).action, 'post')
    assert.equal(decideNightCard(early(), at(149, EARLY_END), call).action, 'wait')
    assert.equal(decideNightCard(early(), at(150, EARLY_END), call).action, 'post')
  }
  assert.equal(isSoFar(END.toISOString(), at(59), reading('unknown')), true)
  assert.equal(isSoFar(END.toISOString(), at(60), reading('unknown')), false)
})

void test('call rule, 18:59 / 19:00: before 19:00 the call is ignored', () => {
  const e1859 = new Date('2026-12-19T01:59:00Z')
  const e1900 = new Date('2026-12-19T02:00:00Z')
  const a = cand({ lastGameEndedAt: e1859.toISOString(), coversUntil: e1859.toISOString() })
  const b = cand({ lastGameEndedAt: e1900.toISOString(), coversUntil: e1900.toISOString() })
  const leftA = reading('left', 0, e1859)
  const leftB = reading('left', 0, e1900)
  assert.equal(decideNightCard(a, at(40, e1859), leftA).action, 'wait', 'left, but 18:59: 150 min')
  assert.equal(decideNightCard(a, at(150, e1859), leftA).action, 'post')
  assert.equal(decideNightCard(b, at(29, e1900), leftB).action, 'wait')
  assert.equal(decideNightCard(b, at(30, e1900), leftB).action, 'post', 'left, 19:00: 30 min')
})

void test('call rule: in_call waits for 150 min after the game; 149 vs 150', () => {
  const call = reading('in_call')
  assert.equal(decideNightCard(cand(), at(60), call).action, 'wait')
  assert.equal(decideNightCard(cand(), at(149), call).action, 'wait')
  assert.deepEqual(decideNightCard(cand(), at(150), call), { action: 'post', withLink: true })
  assert.equal(isSoFar(END.toISOString(), at(149), call), true)
  assert.equal(isSoFar(END.toISOString(), at(150), call), false)
})

void test('call rule: left needs 10 min away AND 30 min after the game (9 vs 10, 29 vs 30)', () => {
  const early5 = reading('left', 5)
  assert.equal(decideNightCard(cand(), at(29), early5).action, 'wait')
  assert.equal(decideNightCard(cand(), at(30), early5).action, 'post')
  const mid = reading('left', 40)
  assert.equal(decideNightCard(cand(), at(49), mid).action, 'wait', '9 min after leaving')
  assert.equal(decideNightCard(cand(), at(50), mid).action, 'post', '10 min after leaving')
  // Left for less than 10 min: still not over, even when 60 min have passed; 150 min ends it anyway.
  const recent = reading('left', 58)
  assert.equal(decideNightCard(cand(), at(60), recent).action, 'wait')
  assert.equal(decideNightCard(cand(), at(67), recent).action, 'wait')
  assert.equal(decideNightCard(cand(), at(68), recent).action, 'post')
  assert.equal(decideNightCard(cand(), at(149), reading('left', 145)).action, 'wait')
  assert.equal(decideNightCard(cand(), at(150), reading('left', 149)).action, 'post')
})

void test('call rule: the article wait counts from the moment the night is over (45 min)', () => {
  const pending = cand({ newsStatus: 'pending' })
  const call = reading('left', 5) // over at 30
  assert.equal(decideNightCard(pending, at(74), call).action, 'wait')
  assert.deepEqual(decideNightCard(pending, at(75), call), { action: 'post', withLink: false })
  // in_call: over at 150, so the wait runs to 195.
  assert.equal(decideNightCard(pending, at(194), reading('in_call')).action, 'wait')
  assert.deepEqual(decideNightCard(pending, at(195), reading('in_call')), {
    action: 'post',
    withLink: false,
  })
  // No reading: exactly the old rule (due at 60, posts without the link at 105).
  assert.equal(decideNightCard(pending, at(104)).action, 'wait')
  assert.equal(decideNightCard(pending, at(105)).action, 'post')
})

void test('call rule: the 6 hour window and a manual card still come first', () => {
  assert.deepEqual(decideNightCard(cand(), at(361), reading('in_call')), { action: 'expired' })
  assert.equal(
    decideNightCard(cand({ manualCoversLastGame: true }), at(30), reading('left', 5)).action,
    'skip',
  )
})
