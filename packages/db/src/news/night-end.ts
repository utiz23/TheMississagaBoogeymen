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
