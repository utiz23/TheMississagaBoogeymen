import {
  getApprovedContract,
  listApprovedContracts,
  listContractHistory,
  listNewsProfiles,
  listPlayerPreferredPositions,
} from '@eanhl/db/queries'
import { mergeHistory } from '../contracts/history.ts'
import { loadSeasonClock } from '../contracts/load.ts'
import type { CapSheetInput } from './cap-sheet.ts'
import type { FairDealLoad } from './fair-deal.ts'

/**
 * Database reads of the front office internal routes. Thin on purpose: the rules live in
 * `fair-deal.ts` and `cap-sheet.ts`, which the unit tests cover. Unlike the public contract
 * loaders these do NOT fail soft: a failed read throws, and the route answers 503.
 */

/** One player's history and eligibility. A non-member, an AI player and a player with no approved deal are not eligible. */
export async function loadFairDeal(playerId: number): Promise<FairDealLoad> {
  const deal = await getApprovedContract(playerId)
  if (deal === null || deal.isAi) return { eligible: false, input: { playerId, lines: [] } }
  const [rows, preferred] = await Promise.all([
    listContractHistory(),
    listPlayerPreferredPositions(),
  ])
  return {
    eligible: true,
    input: {
      playerId,
      lines: mergeHistory(rows).get(playerId) ?? [],
      preferredPosition: preferred.get(playerId) ?? null,
    },
  }
}

/** Every approved deal, the running season and the site names (a failed name read falls back to gamertags). */
export async function loadCapSheetInput(): Promise<CapSheetInput | null> {
  const [rows, clock] = await Promise.all([listApprovedContracts(), loadSeasonClock()])
  if (clock === null) return null
  const ids = rows.flatMap((r) => (r.playerId === null ? [] : [r.playerId]))
  let names = new Map<number, string | null>()
  try {
    const profiles = await listNewsProfiles(ids)
    names = new Map([...profiles].map(([id, p]) => [id, p.name] as const))
  } catch {
    // Names only decorate: the gamertag stands in.
  }
  return { rows, clock, names }
}
