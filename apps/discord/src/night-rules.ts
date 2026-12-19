import { isNightOver, nightOverAtMs, nightQuietMs, type NightCallReading } from '@eanhl/db/news'
import type { NightCandidate } from '@eanhl/db/queries'

/**
 * The automatic card is due when the night's last game ended `nightQuietMs(end)` ago (150 min for a
 * game that ended before 19:00 Edmonton, 60 min from 19:00 to the 06:00 cut; operator, 2026-12-19)...
 */
export { nightQuietMs }
/** ...and no longer than this ago (an older night is never posted by the automatic pass). */
export const NIGHT_WINDOW_MS = 6 * 60 * 60_000
/** From the moment it is due, wait this long at most for the night article before posting without the link. */
export const ARTICLE_WAIT_MS = 45 * 60_000

/** `/recap` is for a night with a game in the last 24 hours. */
export const RECAP_LATEST_WINDOW_MS = 24 * 60 * 60_000
/** `/recap` refuses when any card was posted this recently. */
export const RECAP_COOLDOWN_MS = 10 * 60_000
/** A manual request nobody took after this long is dropped (frees `/recap`). */
export const MANUAL_REQUEST_EXPIRES_MS = 30 * 60_000
/** A manual row pending this long is a crash mid-post: outcome unknown, never retried, frees `/recap`. */
export const MANUAL_PENDING_STALE_MS = 10 * 60_000

export type NightDecision =
  | { action: 'wait'; why: string }
  | { action: 'expired' }
  | { action: 'skip'; reason: string }
  /** `withLink`: look the night article up (it exists when its job is done). False after the wait. */
  | { action: 'post'; withLink: boolean }

/**
 * Pure: what the automatic pass does with one night. Order: too old, not due, skipped by a manual
 * card that covers the last counted game, then the article wait. The skip row is written only once the card is due.
 * `call` is the call reading of the night's last game (only while NIGHT_CALL_CHECK is `on`); without
 * it the clock rule decides, exactly as before. The article wait counts from the moment the night is
 * over (`nightOverAtMs`), which is the due time of the clock rule when there is no reading.
 */
export function decideNightCard(
  c: NightCandidate,
  now: Date,
  call: NightCallReading | null = null,
): NightDecision {
  const age = now.getTime() - Date.parse(c.lastGameEndedAt)
  const overAt = nightOverAtMs(new Date(c.lastGameEndedAt), call)
  if (age > NIGHT_WINDOW_MS) return { action: 'expired' }
  if (now.getTime() < overAt) return { action: 'wait', why: 'not due yet' }
  if (c.manualCoversLastGame) {
    return { action: 'skip', reason: 'a manual card already covers the last game' }
  }
  const settled = c.newsStatus === 'done' || c.newsStatus === 'failed' || c.newsStatus === 'skipped'
  if (settled) return { action: 'post', withLink: true }
  if (now.getTime() < overAt + ARTICLE_WAIT_MS) {
    return { action: 'wait', why: 'waiting for the night article' }
  }
  return { action: 'post', withLink: false }
}

/** The night is not over yet (same function as the due rule, with the call reading when there is one). */
export function isSoFar(
  lastGameEndedAt: string,
  now: Date,
  call: NightCallReading | null = null,
): boolean {
  return !isNightOver(new Date(lastGameEndedAt), now, call)
}

export interface RecapSnapshotInput {
  night: string | null
  lastGameEndedAt: string | null
  manualOpen: boolean
  lastPostedAt: string | null
}

export type RecapDecision = { ok: true; night: string } | { ok: false; text: string }

export const RECAP_TEXT = {
  noGame: 'No game in the last 24 hours.',
  waiting: 'A night card is already on its way.',
  cooldown: 'A night card was just posted. Try again in a few minutes.',
  ok: 'The night card posts in about a minute.',
} as const

/** Pure: the three refusals of `/recap`, in this order, or the night to post. */
export function decideRecap(s: RecapSnapshotInput, now: Date): RecapDecision {
  if (
    s.night === null ||
    s.lastGameEndedAt === null ||
    now.getTime() - Date.parse(s.lastGameEndedAt) > RECAP_LATEST_WINDOW_MS
  ) {
    return { ok: false, text: RECAP_TEXT.noGame }
  }
  if (s.manualOpen) return { ok: false, text: RECAP_TEXT.waiting }
  if (s.lastPostedAt !== null && now.getTime() - Date.parse(s.lastPostedAt) <= RECAP_COOLDOWN_MS) {
    return { ok: false, text: RECAP_TEXT.cooldown }
  }
  return { ok: true, night: s.night }
}
