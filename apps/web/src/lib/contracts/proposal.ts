/**
 * The proposal rule for pretend contracts. Pure and fun, not exact: nobody checks the amounts.
 * The one hard rule: the "why" text is built from the very numbers the rule used, so it cannot
 * disagree with the proposal.
 *
 * Input per member: club games in all titles, club games and average game score in the current
 * title, skater or goalie.
 *
 *   Under 40 club games in all titles ("prospect"):
 *     under 15 games: entry-level, 2 years      15 to 39 games: two-way, 1 year
 *     cap hit: $775K, plus $25K for every 5 club games (so $775K to $950K)
 *   40 or more ("veteran"): one-way.
 *     cap hit: from the member's rank by average game score among the members who played in the
 *     current title: first = $10M, last = $1M, evenly between, in steps of $25K. A member with no
 *     game in the current title has no rank and gets $1M.
 *     years: 1, plus 1 for every further 40 club games (1 to 5): 40 to 79 = 1 year, 200 or more = 5.
 */

import { formatCapHit, termLong, typeLabel, type ContractTypeId } from './format.ts'

export const PROSPECT_GAMES = 40
export const ENTRY_LEVEL_GAMES = 15
export const PROSPECT_BASE_CAP = 775_000
export const PROSPECT_STEP_CAP = 25_000
export const PROSPECT_GAMES_PER_STEP = 5
export const VETERAN_MIN_CAP = 1_000_000
export const VETERAN_MAX_CAP = 10_000_000
export const CAP_STEP = 25_000
export const GAMES_PER_EXTRA_YEAR = 40
export const MAX_PROPOSED_YEARS = 5

export type ContractRole = 'skater' | 'goalie'

/** What the rule reads about one member. */
export interface ProposalInput {
  playerId: number
  /** Club games in all titles. */
  totalGames: number
  /** Club games in the current title. */
  titleGames: number
  /** Average game score per game in the current title; null with no game there. */
  avgScore: number | null
  role: ContractRole
}

export interface Proposal {
  contractType: ContractTypeId
  capHit: number
  lengthYears: number
  /** The reason, in words, from the numbers above. */
  why: string
  /** Rank among the ranked members (1 = best), or null for a prospect or a member with no title games. */
  rank: number | null
  ranked: number
}

const clamp = (n: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, n))

/** Rank key: best average first; the member with more title games, then the lower id, wins a tie. */
function byScore(a: ProposalInput, b: ProposalInput): number {
  const d = (b.avgScore ?? -Infinity) - (a.avgScore ?? -Infinity)
  if (d !== 0) return d
  if (b.titleGames !== a.titleGames) return b.titleGames - a.titleGames
  return a.playerId - b.playerId
}

/** Only members who played in the current title are ranked. */
function rankedMembers(members: readonly ProposalInput[]): ProposalInput[] {
  return members.filter((m) => m.titleGames > 0 && m.avgScore !== null).sort(byScore)
}

export function prospectCap(totalGames: number): number {
  return (
    PROSPECT_BASE_CAP +
    PROSPECT_STEP_CAP * Math.floor(Math.max(0, totalGames) / PROSPECT_GAMES_PER_STEP)
  )
}

export function veteranYears(totalGames: number): number {
  return clamp(
    1 + Math.floor((totalGames - PROSPECT_GAMES) / GAMES_PER_EXTRA_YEAR),
    1,
    MAX_PROPOSED_YEARS,
  )
}

/** Salary for a rank (1 = best of `ranked`), in $25K steps from $1M to $10M. */
export function salaryForRank(rank: number, ranked: number): number {
  const fraction = ranked <= 1 ? 0.5 : (ranked - rank) / (ranked - 1)
  const steps = Math.round((fraction * (VETERAN_MAX_CAP - VETERAN_MIN_CAP)) / CAP_STEP)
  return VETERAN_MIN_CAP + steps * CAP_STEP
}

function games(n: number): string {
  return `${String(n)} club ${n === 1 ? 'game' : 'games'}`
}

/** The proposal for one member, given every current member (the rank needs them all). */
export function proposeContract(
  member: ProposalInput,
  members: readonly ProposalInput[],
  titleName: string,
): Proposal {
  if (member.totalGames < PROSPECT_GAMES) {
    const entry = member.totalGames < ENTRY_LEVEL_GAMES
    const contractType: ContractTypeId = entry ? 'entry-level' : 'two-way'
    const lengthYears = entry ? 2 : 1
    const capHit = prospectCap(member.totalGames)
    const steps = Math.floor(member.totalGames / PROSPECT_GAMES_PER_STEP)
    return {
      contractType,
      capHit,
      lengthYears,
      rank: null,
      ranked: rankedMembers(members).length,
      why:
        `${games(member.totalGames)} in all titles, under ${String(PROSPECT_GAMES)}, so ` +
        `${typeLabel(contractType).toLowerCase()} for ${termLong(lengthYears)}; ` +
        `${formatCapHit(PROSPECT_BASE_CAP)} plus ${formatCapHit(PROSPECT_STEP_CAP)} ` +
        `for each 5 games (${String(steps)} ${steps === 1 ? 'step' : 'steps'}) = ${formatCapHit(capHit)}.`,
    }
  }

  const lengthYears = veteranYears(member.totalGames)
  const order = rankedMembers(members)
  const index = order.findIndex((m) => m.playerId === member.playerId)
  const yearsText =
    `${games(member.totalGames)} in all titles (${String(PROSPECT_GAMES)} or more, so one-way), ` +
    `so ${termLong(lengthYears)}`
  if (index < 0 || member.avgScore === null) {
    return {
      contractType: 'one-way',
      capHit: VETERAN_MIN_CAP,
      lengthYears,
      rank: null,
      ranked: order.length,
      why: `No games in ${titleName} yet, so no rank: the lowest band, ${formatCapHit(VETERAN_MIN_CAP)}; ${yearsText}.`,
    }
  }
  const rank = index + 1
  const capHit = salaryForRank(rank, order.length)
  return {
    contractType: 'one-way',
    capHit,
    lengthYears,
    rank,
    ranked: order.length,
    why:
      `Rank ${String(rank)} of ${String(order.length)} by average game score in ${titleName} ` +
      `(${member.role}, ${member.avgScore.toFixed(1)} per game over ${games(member.titleGames)}), ` +
      `so ${formatCapHit(capHit)}; ${yearsText}.`,
  }
}

/** Proposals for every member at once, keyed by player id. */
export function proposeAll(
  members: readonly ProposalInput[],
  titleName: string,
): Map<number, Proposal> {
  return new Map(members.map((m) => [m.playerId, proposeContract(m, members, titleName)] as const))
}
