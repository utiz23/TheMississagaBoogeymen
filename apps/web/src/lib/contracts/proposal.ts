/**
 * The site's proposal for a new deal (the admin page's "Propose again", and a free agent's next
 * deal). It uses the same size rule as the backfill (`size.ts`): the whole known stat history over
 * all titles, signed in the current season. A player with no known games gets an entry-level deal.
 * The "why" is built from the numbers the rule used.
 */

import type { ContractTypeId } from './format.ts'
import { mainPositionGroup, totalGp, type TitleLine } from './history.ts'
import {
  ELC_SEASONS,
  capForValue,
  entryCap,
  seasonsForValue,
  standardType,
  valueOf,
  whyEntry,
  whyStandard,
} from './size.ts'

/** What the rule reads about one player. */
export interface ProposalInput {
  playerId: number
  /** One line per title, oldest first (`mergeHistory`). */
  lines: readonly TitleLine[]
  /** `player_profiles.preferred_position`: the fallback when no title says a position. */
  preferredPosition?: string | null
}

export interface Proposal {
  contractType: ContractTypeId
  capHit: number
  /** Length in club seasons. */
  lengthYears: number
  /** The reason, in words, from the numbers the rule used. */
  why: string
}

/** Games over every title with known stats (skater and goalie). */
export const knownGames = (lines: readonly TitleLine[]): number =>
  lines.reduce((s, l) => s + totalGp(l), 0)

export function proposeContract(input: ProposalInput): Proposal {
  if (knownGames(input.lines) === 0) {
    const capHit = entryCap(0)
    return {
      contractType: 'entry-level',
      capHit,
      lengthYears: ELC_SEASONS,
      why: whyEntry(0, capHit, ELC_SEASONS, 'no known games yet'),
    }
  }
  const facts = valueOf(input.lines, mainPositionGroup(input.lines, input.preferredPosition))
  const capHit = capForValue(facts.value, facts.role)
  const lengthYears = seasonsForValue(facts.value)
  return {
    contractType: standardType(facts.value),
    capHit,
    lengthYears,
    why: whyStandard(facts, capHit, lengthYears, 'Whole known history'),
  }
}

/** Proposals for every player at once, keyed by player id. */
export function proposeAll(inputs: readonly ProposalInput[]): Map<number, Proposal> {
  return new Map(inputs.map((i) => [i.playerId, proposeContract(i)] as const))
}
