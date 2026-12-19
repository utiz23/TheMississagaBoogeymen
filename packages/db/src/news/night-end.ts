import type { DiscordNightCallState } from '../schema/discord-night-call.js'

/**
 * When is a night over? A night's last game is followed by a quiet time; once nobody has played for
 * that long, the night is over. The quiet time depends on the clock (operator, 2026-12-19, from 91
 * nights / 437 games): a game that ends before 19:00 is usually followed by another one later in the
 * evening, so the night needs a long quiet (150 min); a game that ends from 19:00 up to the 06:00
 * night cut is usually the last one (60 min). Same night cut as `nightKey` (06:00 America/Edmonton).
 * Edmonton wall time, so it is safe across the clock changes.
 */

/** Quiet time after a game that ended from 06:00 up to 19:00 (Edmonton). */
export const NIGHT_QUIET_DAY_MS = 150 * 60_000
/** Quiet time after a game that ended from 19:00 up to 06:00 (Edmonton). */
export const NIGHT_QUIET_LATE_MS = 60 * 60_000

const HOUR = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'America/Edmonton',
  hour: '2-digit',
  hourCycle: 'h23',
})

/** The quiet time after a night's last game that ended at `lastGameEndedAt`, in milliseconds. */
export function nightQuietMs(lastGameEndedAt: Date): number {
  if (Number.isNaN(lastGameEndedAt.getTime())) throw new Error('night end: invalid date')
  const hour = Number(HOUR.format(lastGameEndedAt))
  return hour >= 6 && hour < 19 ? NIGHT_QUIET_DAY_MS : NIGHT_QUIET_LATE_MS
}

// ── The call check (task night-call-check) ─────────────────────────────────────────────────────────
// On top of the clock rule: for a game that ended from 19:00 (quiet time 60 min) the Discord call
// can end the night sooner (the players left) or hold it longer (they are still talking). The press
// service works out one state for the latest game; this file only turns it into "is the night over".

/** A call state older than this (the press service is down) counts as unknown. */
export const NIGHT_CALL_STALE_MS = 5 * 60_000
/** `left` must hold this long before the night is over (the players may come back) ... */
export const NIGHT_CALL_LEFT_MS = 10 * 60_000
/** ... and the night is never over sooner than this after the last game. */
export const NIGHT_CALL_MIN_AFTER_GAME_MS = 30 * 60_000

export type { DiscordNightCallState as NightCallState }

/** What the call says about the night's last game (already checked: fresh, and for that game). */
export interface NightCallReading {
  state: DiscordNightCallState
  /** When the game changed to this state. */
  since: Date
}

/** The stored row, as the queries return it. */
export interface NightCallRowLike {
  matchId: number
  state: DiscordNightCallState
  since: Date
  refreshedAt: Date
}

/**
 * The reading to use for `game` (the night's last game) at `now`, or null: no row, a row for another
 * game, or a row older than 5 minutes all count as `unknown` (= the clock rule).
 */
export function nightCallReading(
  row: NightCallRowLike | null,
  game: { matchId: number } | null,
  now: Date,
): NightCallReading | null {
  if (row === null || game === null || row.matchId !== game.matchId) return null
  if (now.getTime() - row.refreshedAt.getTime() > NIGHT_CALL_STALE_MS) return null
  return { state: row.state, since: row.since }
}

/**
 * The first moment (ms since epoch) the night is over, given the end of its last game and the call
 * reading (null = none). Without a reading it is exactly the clock rule (`nightQuietMs`). A game that
 * ended before 19:00 (or from 06:00) uses the clock rule only (150 min). From 19:00:
 *   in_call  = 150 min after the game
 *   left     = 10 min after `since`, and not sooner than 30 min after the game (150 min at the latest)
 *   unknown  = the clock rule (60 min)
 * 150 min after the game always ends the night, whatever the state.
 */
export function nightOverAtMs(lastGameEndedAt: Date, call: NightCallReading | null): number {
  const end = lastGameEndedAt.getTime()
  const quiet = nightQuietMs(lastGameEndedAt)
  if (call === null || quiet !== NIGHT_QUIET_LATE_MS) return end + quiet
  const latest = end + NIGHT_QUIET_DAY_MS
  switch (call.state) {
    case 'in_call':
      return latest
    case 'left':
      return Math.min(
        latest,
        Math.max(call.since.getTime() + NIGHT_CALL_LEFT_MS, end + NIGHT_CALL_MIN_AFTER_GAME_MS),
      )
    case 'unknown':
      return end + quiet
  }
}

/** Is the night over at `now`? One answer for the card, its "so far" label and the recap article. */
export function isNightOver(
  lastGameEndedAt: Date,
  now: Date,
  call: NightCallReading | null = null,
): boolean {
  return now.getTime() >= nightOverAtMs(lastGameEndedAt, call)
}

/** The call inputs a service has loaded: the stored row and the latest game (either may be null). */
export interface NightCallInputs {
  row: NightCallRowLike | null
  latest: { matchId: number; night: string; endedAt: Date } | null
}

/**
 * The reading for the night `night` whose last game ended at `lastGameEndedAt`. The row speaks only for
 * the latest game of the latest night, so any other night (and a night whose last game is not that
 * game) has no reading. No inputs = the switch is off or the read failed = no reading.
 */
export function nightCallReadingFor(
  inputs: NightCallInputs | null | undefined,
  night: string,
  lastGameEndedAt: Date,
  now: Date,
): NightCallReading | null {
  if (inputs === null || inputs === undefined || inputs.latest === null) return null
  const { latest } = inputs
  if (latest.night !== night || latest.endedAt.getTime() !== lastGameEndedAt.getTime()) return null
  return nightCallReading(inputs.row, latest, now)
}
