import type { Snapshot } from '@eanhl/db/front-office'
import { mainPositionGroup } from '../contracts/history.ts'
import { proposeContract, knownGames, type ProposalInput } from '../contracts/proposal.ts'
import { valueOf } from '../contracts/size.ts'
import { isAuthorized, jsonNoStore, notFound, unavailable, type InternalAuth } from './http.ts'

/**
 * The frozen fair deal of one player (front office design 5.1, R73). Talks freeze it into the
 * negotiation row. PRIVATE to the service: the Discord side never puts it in a prompt or a post.
 *
 * The numbers come from the built contracts v2 code: `proposeContract` for the deal, `valueOf`
 * (the same value the proposal used) for the value. No second formula lives here.
 */

/**
 * The version of the size rule behind the numbers. Bump it when `size.ts` or `proposal.ts`
 * changes; `fair-deal.test.ts` pins a hash of both files and fails until you do.
 */
export const FAIR_DEAL_RULE_VERSION = 'contracts-v2.1'

/** What the rule read, as plain numbers (stored in the snapshot as `inputs`). No names, no text. */
export interface FairDealInputs {
  /** True when the player has no known games: the rule gave an entry-level deal. */
  noHistory: boolean
  /** Titles with a stat line. */
  titleLines: number
  role: 'skater' | 'goalie'
  group: 'F' | 'D'
  games: number
  weightedGames: number
  ppg: number | null
  savePct: number | null
  winRate: number | null
  quality: number
  sample: number
  capped: boolean
}

/** What the route reads about one player. */
export interface FairDealLoad {
  /** False when the player is not a member, is an AI player, or has no approved deal (404). */
  eligible: boolean
  input: ProposalInput
}

export function buildSnapshot(input: ProposalInput, now: Date): Snapshot {
  const proposal = proposeContract(input)
  const group = mainPositionGroup(input.lines, input.preferredPosition)
  const facts = valueOf(input.lines, group)
  const noHistory = knownGames(input.lines) === 0
  const inputs: FairDealInputs = {
    noHistory,
    titleLines: input.lines.length,
    role: facts.role,
    group: facts.group,
    games: facts.games,
    weightedGames: facts.weightedGames,
    ppg: facts.ppg,
    savePct: facts.savePct,
    winRate: facts.winRate,
    quality: facts.quality,
    sample: facts.sample,
    capped: facts.capped,
  }
  return {
    fair: {
      // An entry-level deal is always two-way (size.ts), so the talk's standard type is two-way.
      contractType: proposal.contractType === 'one-way' ? 'one-way' : 'two-way',
      capHit: proposal.capHit,
      seasons: proposal.lengthYears,
      value: facts.value,
    },
    ruleVersion: FAIR_DEAL_RULE_VERSION,
    inputs,
    at: now.toISOString(),
  }
}

/** A player id from the path: a positive whole number, nothing else. */
export function parsePlayerId(text: string): number | null {
  if (!/^[1-9]\d{0,9}$/.test(text)) return null
  return Number(text)
}

export interface FairDealDeps {
  load: (playerId: number) => Promise<FairDealLoad>
  now: () => Date
}

export async function handleFairDeal(
  auth: InternalAuth,
  playerIdText: string,
  deps: FairDealDeps,
): Promise<Response> {
  if (!isAuthorized(auth)) return notFound()
  const playerId = parsePlayerId(playerIdText)
  if (playerId === null) return notFound()
  let loaded: FairDealLoad
  try {
    loaded = await deps.load(playerId)
  } catch {
    return unavailable()
  }
  if (!loaded.eligible) return notFound()
  return jsonNoStore(buildSnapshot(loaded.input, deps.now()))
}
