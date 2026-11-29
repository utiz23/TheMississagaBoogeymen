/**
 * The site's proposal for a new deal (the admin page's "Propose again", and a free agent's next
 * deal). It uses the same size rule as the backfill (`size.ts`): the whole known stat history over
 * all titles, signed in the current season. A player with no known games gets an entry-level deal.
 * The "why" is built from the numbers the rule used.
 */

import type { ChainDeal } from './chain.ts'
import { explainChainDeal } from './explain.ts'
import type { ContractTypeId } from './format.ts'
import { mainPositionGroup, totalGp, type PositionGroup, type TitleLine } from './history.ts'
import type { SeasonCalendar } from './seasons.ts'
import {
  ELC_SEASONS,
  NO_HISTORY,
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
  /** The player's name for the explanation. */
  name?: string
}

export interface Proposal {
  contractType: ContractTypeId
  capHit: number
  /** Length in club seasons. */
  lengthYears: number
  /** The reason, in words, from the numbers the rule used. */
  why: string
  /** The in-depth explanation (private). Empty when no season clock was given. */
  explanation: string
}

/** Where "now" is, so the explanation can name seasons. */
export interface ProposalClock {
  calendar: SeasonCalendar
  currentIndex: number
}

/** Games over every title with known stats (skater and goalie). */
export const knownGames = (lines: readonly TitleLine[]): number =>
  lines.reduce((s, l) => s + totalGp(l), 0)

function explain(
  input: ProposalInput,
  deal: ChainDeal,
  group: PositionGroup,
  name: string,
  clock: ProposalClock | undefined,
): string {
  if (clock === undefined) return ''
  return explainChainDeal([deal], 0, {
    name,
    kind: 'real',
    calendar: clock.calendar,
    currentIndex: clock.currentIndex,
    group,
    aiGoalie: false,
    lastIndex: null,
    elcThroughCurrent: false,
    rank: null,
    jersey: null,
    aiPosition: null,
    aiSide: null,
    proposal: true,
  })
}

export function proposeContract(input: ProposalInput, clock?: ProposalClock): Proposal {
  const name = input.name ?? 'The player'
  const current = clock?.currentIndex ?? 0
  const group = mainPositionGroup(input.lines, input.preferredPosition)
  if (knownGames(input.lines) === 0) {
    const capHit = entryCap(0)
    const deal: ChainDeal = {
      contractType: 'entry-level',
      capHit,
      seasons: ELC_SEASONS,
      signedIndex: current,
      why: whyEntry(0, capHit, ELC_SEASONS, 'no known games yet'),
      facts: NO_HISTORY,
      kind: 'entry',
      lines: [],
      wanted: ELC_SEASONS,
    }
    return {
      contractType: 'entry-level',
      capHit,
      lengthYears: ELC_SEASONS,
      why: deal.why,
      explanation: explain(input, deal, group, name, clock),
    }
  }
  const facts = valueOf(input.lines, group)
  const capHit = capForValue(facts.value, facts.role)
  const lengthYears = seasonsForValue(facts.value)
  const why = whyStandard(facts, capHit, lengthYears, 'Whole known history')
  const contractType = standardType(facts.value)
  const deal: ChainDeal = {
    contractType,
    capHit,
    seasons: lengthYears,
    signedIndex: current,
    why,
    facts,
    kind: 'last',
    lines: input.lines,
    wanted: lengthYears,
  }
  return {
    contractType,
    capHit,
    lengthYears,
    why,
    explanation: explain(input, deal, group, name, clock),
  }
}

/** Proposals for every player at once, keyed by player id. */
export function proposeAll(
  inputs: readonly ProposalInput[],
  clock?: ProposalClock,
): Map<number, Proposal> {
  return new Map(inputs.map((i) => [i.playerId, proposeContract(i, clock)] as const))
}
