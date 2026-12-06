/**
 * What `/roster` shows about depth, from the data the page already loads:
 *
 *   - the depth chart (placement: lib/depth-chart-build.ts), and
 *   - the "Depth by position" tables under it: one table per position with
 *     every player who has games there. A player can be in several tables;
 *     the rows that have a card on the chart are marked.
 */

import {
  CHART_POSITIONS,
  localPositionCounts,
  placeMainThenFill,
  playerProfiles,
  type BuiltDepthChart,
  type ChartMember,
  type ChartPos,
  type ChartSlot,
  type PlayerProfile,
} from './depth-chart-build.ts'

export interface DepthTableRow<R> {
  player: R
  /** Games at this position. */
  games: number
  /** This player's part of all games the club has at this position, 0–100, whole number. */
  sharePct: number
  /** True when the player has a card at this position on the depth chart. */
  onChart: boolean
}

export interface DepthTableGroup<R> {
  pos: ChartPos
  /** Sum of the rows' games. */
  totalGames: number
  rows: DepthTableRow<R>[]
}

/** The chart's cards by position, top to bottom (open slots left out). */
function chartCards<R>(chart: BuiltDepthChart<R>): Record<ChartPos, ChartSlot<R>[]> {
  const cards = (slots: (ChartSlot<R> | null)[]) =>
    slots.filter((s): s is ChartSlot<R> => s !== null)
  return {
    LW: cards(chart.forwards.map((l) => l.lw)),
    C: cards(chart.forwards.map((l) => l.c)),
    RW: cards(chart.forwards.map((l) => l.rw)),
    D: cards(chart.defense.flatMap((p) => [p.ld, p.rd])),
    G: chart.goalies,
  }
}

/**
 * The depth tables: for each position, every player with games there (and
 * every player whose main position it is, so a player with no games still has
 * a row). Most games at the position first, then the player with more games
 * overall, then the lower id.
 */
export function buildPositionTable<R extends ChartMember>(
  profiles: readonly PlayerProfile<R>[],
  chart: BuiltDepthChart<R>,
): DepthTableGroup<R>[] {
  const cards = chartCards(chart)
  return CHART_POSITIONS.map((pos) => {
    const onChart = new Set(cards[pos].map((c) => c.player.playerId))
    const listed = profiles
      .filter((p) => p.counts[pos] > 0 || p.main === pos)
      .map((p) => ({ player: p.player, games: p.counts[pos] }))
      .sort(
        (a, b) =>
          b.games - a.games ||
          b.player.gamesPlayed - a.player.gamesPlayed ||
          a.player.playerId - b.player.playerId,
      )
    const totalGames = listed.reduce((sum, r) => sum + r.games, 0)
    return {
      pos,
      totalGames,
      rows: listed.map((r) => ({
        ...r,
        sharePct: totalGames > 0 ? Math.round((r.games / totalGames) * 100) : 0,
        onChart: onChart.has(r.player.playerId),
      })),
    }
  })
}

export interface RosterDepth<R> {
  chart: BuiltDepthChart<R>
  table: DepthTableGroup<R>[]
}

/**
 * The chart and the tables for the `/roster` page.
 *
 * @param rows this title's EA roster rows, then the carry-overs and pinned
 *   members (a repeated player counts once).
 * @param eligibility locally recorded positions (getPlayerPositionEligibility
 *   rows): used only for a player with games but no EA position split.
 */
export function buildRosterDepth<R extends ChartMember>(
  rows: readonly R[],
  eligibility: readonly { playerId: number; position: string | null; gameCount: number }[],
): RosterDepth<R> {
  const localCounts = localPositionCounts(eligibility)
  const chart = placeMainThenFill(rows, localCounts)
  return { chart, table: buildPositionTable(playerProfiles(rows, localCounts), chart) }
}
