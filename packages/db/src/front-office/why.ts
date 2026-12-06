/* eslint-disable @typescript-eslint/dot-notation -- raw JSON record: tsc (noPropertyAccessFromIndexSignature) needs brackets */
// The player's own numbers for the "why" lines (talk v2). Pure: no clock, no random, no database.
//
// The frozen snapshot holds one line of his career (`Snapshot.inputs`: points a game, or the save
// percentage, weighted toward the newer titles). It does not hold this season. The caller passes
// the counted games of this club season (`listCountedGames`), and this function sets this season's
// number against the frozen career line. Both numbers are the player's OWN, so Ray, Sully and the
// writers may say them. "Last season" is not in the data: the comparison is always this season
// against his career line (the newer titles count more in it). Nothing here is private.

/** The fewest counted games this season for a line about this season (a small sample says nothing). */
export const STATS_MIN_GAMES = 8

/** A skater's points a game must be this far from his career line to be "up" or "down". */
export const PPG_LEVEL_BAND = 0.15
/** A goalie's save percentage (as a fraction) must be this far from his career line. */
export const SAVE_LEVEL_BAND = 0.01

/** The part of a counted game the numbers read. A `CountedGame` fits. */
export interface StatsGame {
  goals: number
  assists: number
  position: 'F' | 'D' | 'G'
  /**
   * A forward game only: the forward position he played (left wing, center, right wing). Absent
   * when the game is not a forward game, or when its position is not one of the three.
   */
  slot?: 'LW' | 'C' | 'RW'
  saves: number
  shotsAgainst: number
}

export interface OwnStats {
  kind: 'ppg' | 'savePct'
  /** This season: points a game (2 decimals), or the save percentage as a fraction (3 decimals). */
  now: number
  /** The counted games behind `now`. */
  games: number
  /** His career line from the snapshot, in the same unit and rounding. */
  usual: number
  direction: 'down' | 'up' | 'level'
}

const isRecord = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v)

const round = (x: number, places: number): number => {
  const f = 10 ** places
  return Math.round(x * f) / f
}

function direction(now: number, usual: number, band: number): OwnStats['direction'] {
  const d = now - usual
  // A tiny float step must not tip the band: compare in thousandths.
  if (Math.round(d * 1000) <= -Math.round(band * 1000)) return 'down'
  if (Math.round(d * 1000) >= Math.round(band * 1000)) return 'up'
  return 'level'
}

/**
 * This season against his career line, or null when there is nothing honest to say (unreadable
 * snapshot inputs, too few games, no career line for his role).
 */
export function ownStatsOf(inputs: unknown, seasonGames: readonly StatsGame[]): OwnStats | null {
  if (!isRecord(inputs)) return null
  if (inputs['role'] === 'skater') {
    const career = inputs['ppg']
    if (typeof career !== 'number' || !Number.isFinite(career) || career <= 0) return null
    const g = seasonGames.filter((x) => x.position !== 'G')
    if (g.length < STATS_MIN_GAMES) return null
    const now = round(g.reduce((s, x) => s + x.goals + x.assists, 0) / g.length, 2)
    const usual = round(career, 2)
    return {
      kind: 'ppg',
      now,
      games: g.length,
      usual,
      direction: direction(now, usual, PPG_LEVEL_BAND),
    }
  }
  if (inputs['role'] === 'goalie') {
    const career = inputs['savePct']
    if (typeof career !== 'number' || !Number.isFinite(career) || career <= 0) return null
    const g = seasonGames.filter((x) => x.position === 'G')
    const shots = g.reduce((s, x) => s + x.shotsAgainst, 0)
    if (g.length < STATS_MIN_GAMES || shots <= 0) return null
    const now = round(g.reduce((s, x) => s + x.saves, 0) / shots, 3)
    const usual = round(career / 100, 3)
    return {
      kind: 'savePct',
      now,
      games: g.length,
      usual,
      direction: direction(now, usual, SAVE_LEVEL_BAND),
    }
  }
  return null
}
