import { computeSeasonAvgs, type SeasonPlayerMatchRow } from '../match-recap.ts'
import type { ContractRole, ProposalInput } from './proposal.ts'

/** What the db query returns for the proposal rule (`getContractStatInputs`), structurally. */
export interface ContractStatsSource {
  totalGames: ReadonlyMap<number, number>
  titleRows: readonly (SeasonPlayerMatchRow & { playerId: number | null })[]
}

/**
 * The rule's input for each member: club games in all titles, club games and average game score in
 * the current title (the same score the game page shows, via `computeSeasonAvgs`), and the role
 * (goalie when more of the title's games were in goal than on the skater side).
 */
export function buildProposalInputs(
  playerIds: readonly number[],
  stats: ContractStatsSource,
): ProposalInput[] {
  const avgs = computeSeasonAvgs([...stats.titleRows])
  const goalieGames = new Map<number, number>()
  for (const row of stats.titleRows) {
    if (row.playerId !== null && row.isGoalie) {
      goalieGames.set(row.playerId, (goalieGames.get(row.playerId) ?? 0) + 1)
    }
  }
  return playerIds.map((playerId) => {
    const avg = avgs.get(playerId)
    const titleGames = avg?.gp ?? 0
    const role: ContractRole =
      titleGames > 0 && (goalieGames.get(playerId) ?? 0) * 2 > titleGames ? 'goalie' : 'skater'
    return {
      playerId,
      totalGames: stats.totalGames.get(playerId) ?? 0,
      titleGames,
      avgScore: avg !== undefined && avg.gp > 0 ? avg.avgScore : null,
      role,
    }
  })
}
