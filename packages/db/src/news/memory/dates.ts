// Edmonton night-key day counts (nightDaysBetween).
import { nightKey } from '../keys.js'

const DAY_MS = 24 * 60 * 60 * 1000

function nightToUtcMs(night: string): number {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(night)
  if (!m) throw new Error(`memory dates: "${night}" is not a YYYY-MM-DD night`)
  return Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]))
}

/**
 * Whole Edmonton nights from `from` to `to` (negative when `to` is earlier). Both dates are
 * first mapped to their night key (06:00 to 06:00 America/Edmonton), so a game at 05:59 counts
 * for the night before. Same method as `daysSinceNight` in the discord app.
 */
export function nightDaysBetween(from: Date, to: Date): number {
  return Math.round((nightToUtcMs(nightKey(to)) - nightToUtcMs(nightKey(from))) / DAY_MS)
}

const WALL = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'America/Edmonton',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
  hourCycle: 'h23',
})

/** The Edmonton wall clock of `d`, read as if it were UTC (ms). */
function wallMs(d: Date): number {
  const p: Record<string, number> = {}
  for (const part of WALL.formatToParts(d)) {
    if (part.type !== 'literal') p[part.type] = Number(part.value)
  }
  return Date.UTC(p['year']!, p['month']! - 1, p['day']!, p['hour']!, p['minute']!, p['second']!)
}

/**
 * The moment the Edmonton wall clock shows `hour`:00 on `day` (YYYY-MM-DD). Safe across the
 * clock changes (the offset is read for that day). Example: ('2027-01-01', 0) = 07:00Z.
 */
export function edmontonWallToUtc(day: string, hour: number): Date {
  const guess = nightToUtcMs(day) + hour * 60 * 60 * 1000
  let at = guess - (wallMs(new Date(guess)) - guess)
  // second step: the offset at the guess and at the answer can differ near a clock change
  at = guess - (wallMs(new Date(at)) - at)
  return new Date(at)
}

/** `night` (YYYY-MM-DD) plus `days` whole days. */
export function addNightDays(night: string, days: number): string {
  return new Date(nightToUtcMs(night) + days * DAY_MS).toISOString().slice(0, 10)
}
