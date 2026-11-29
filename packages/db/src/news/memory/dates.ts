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
