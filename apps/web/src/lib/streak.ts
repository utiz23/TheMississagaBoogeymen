import type { MatchResult } from '@eanhl/db'

/** The team's current run: wins, losses or overtime losses in a row. */
export interface TeamStreak {
  kind: 'W' | 'L' | 'OT'
  count: number
}

/** W / L / OT run key. A DNF counts as a loss, as in the W-L-OTL record. */
export function streakKind(result: MatchResult): TeamStreak['kind'] {
  if (result === 'WIN') return 'W'
  if (result === 'OTL') return 'OT'
  return 'L'
}

/**
 * The current streak from results, newest first. Pass EVERY result, not a "last 10" window: a
 * window caps the count (a 12-game win streak showed as 10 until 2026-12-18). Null: no games.
 */
export function currentStreak(resultsNewestFirst: readonly MatchResult[]): TeamStreak | null {
  const first = resultsNewestFirst[0]
  if (first === undefined) return null
  const kind = streakKind(first)
  const end = resultsNewestFirst.findIndex((r) => streakKind(r) !== kind)
  return { kind, count: end === -1 ? resultsNewestFirst.length : end }
}
