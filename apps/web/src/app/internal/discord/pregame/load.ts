import {
  getCardProgressForPlayers,
  getEARoster,
  getPlayerPositionEligibility,
  getRosterCarryOvers,
} from '@eanhl/db/queries'
import { localPositionCounts } from '@/lib/depth-chart-build'
import { buildPregameLineup, type PregameLineup, type PregameQuery } from '@/lib/discord/pregame'

export type PregameRosterRow = Awaited<ReturnType<typeof getEARoster>>[number]

/** The name a card shows. */
export const pregameDisplayName = (row: PregameRosterRow): string => row.playerName ?? row.gamertag

/**
 * The lineup for a query: the players who are in, placed by `buildPregameLineup` (the one
 * placement, for the card and for the JSON route). Null when none of them has a roster row.
 * Read-only.
 */
export async function loadPregameLineup(query: PregameQuery): Promise<{
  lineup: PregameLineup<PregameRosterRow>
  summaries: Awaited<ReturnType<typeof getCardProgressForPlayers>>
} | null> {
  const [roster, carryOvers, summaries, eligibility] = await Promise.all([
    getEARoster(query.titleId),
    getRosterCarryOvers(query.titleId),
    getCardProgressForPlayers(query.playerIds, query.titleId),
    // Without the local position counts the placement falls back to the EA split only.
    getPlayerPositionEligibility(query.titleId).catch(() => []),
  ])
  const rosterById = new Map<number, PregameRosterRow>()
  for (const r of [...roster, ...carryOvers])
    if (!rosterById.has(r.playerId)) rosterById.set(r.playerId, r)
  const rows: PregameRosterRow[] = []
  const unknownIds: number[] = []
  for (const id of query.playerIds) {
    const row = rosterById.get(id)
    if (row) rows.push(row)
    else unknownIds.push(id)
  }
  if (rows.length === 0) return null
  return {
    lineup: buildPregameLineup(rows, unknownIds, localPositionCounts(eligibility)),
    summaries,
  }
}
