/**
 * The chain of deals for one player (task contracts-v2). From his first season with the club:
 * an entry-level deal (3 seasons, two-way, $850K to $1M), then deals of 1 to 7 seasons sized by
 * the rule, until one covers the current season (a running player) or ends with the season of his
 * last known game (an expired player). Earlier deals are sized on the history before their
 * signing title; the last deal uses the whole known history.
 *
 * The one allowed exception to 1 to 7: a final-year entry-level deal (`elcThroughCurrent`) runs
 * from his first season to the end of the current one, whatever length that takes.
 */

import type { PositionGroup, TitleLine } from './history.ts'
import { titleOrderAt, seasonAt, type SeasonCalendar } from './seasons.ts'
import {
  ELC_SEASONS,
  MAX_SEASONS,
  capForValue,
  entryCap,
  seasonsForValue,
  standardType,
  valueOf,
  whyEntry,
  whyStandard,
  type ValueFacts,
} from './size.ts'
import type { ContractTypeId } from './format.ts'

export interface ChainInput {
  /** The whole known history, oldest title first. */
  lines: readonly TitleLine[]
  calendar: SeasonCalendar
  /** Season index of his first season with the club. */
  startIndex: number
  currentIndex: number
  /** Expired player: season index of his last known season. Null for a running player. */
  lastIndex: number | null
  /** Beev's rule: the entry-level deal runs to the end of the current season. */
  elcThroughCurrent?: boolean
  /** The position group a skater is judged against (default forwards). */
  group?: PositionGroup
  /** An AI goalie: every standard deal stays in the $2M-$3M band. */
  aiGoalie?: boolean
}

export interface ChainDeal {
  contractType: ContractTypeId
  capHit: number
  /** Length in club seasons. */
  seasons: number
  /** Season index where the deal starts. */
  signedIndex: number
  why: string
  facts: ValueFacts
  /** What the deal is, for the explanation: entry-level, standard, last (covers the target) or call-up. */
  kind: 'entry' | 'standard' | 'last' | 'call-up'
  /** The history lines the value was made from. */
  lines: readonly TitleLine[]
  /** The length the value asked for (1 + 6 x value, rounded); the real length may differ for the last deal. */
  wanted: number
}

/** Index of the last season a deal covers. */
export const dealEnd = (d: Pick<ChainDeal, 'signedIndex' | 'seasons'>): number =>
  d.signedIndex + d.seasons - 1

const firstTitleLines = (lines: readonly TitleLine[]): TitleLine[] => {
  const first = lines[0]
  return first === undefined ? [] : lines.filter((l) => l.titleOrder === first.titleOrder)
}

export function buildChain(input: ChainInput): ChainDeal[] {
  const { calendar, startIndex, currentIndex, lastIndex, lines } = input
  const target = lastIndex ?? currentIndex
  const deals: ChainDeal[] = []

  // 1. Entry-level deal.
  const group = input.group ?? 'F'
  const aiGoalie = input.aiGoalie === true
  const firstValue = valueOf(firstTitleLines(lines), group)
  const elcCap = entryCap(firstValue.value)
  // A running player's entry-level deal is the full 3 seasons (it may run past the current one);
  // an expired player's ends with his last known season.
  let elcLength =
    lastIndex === null
      ? ELC_SEASONS
      : Math.min(ELC_SEASONS, Math.max(1, lastIndex - startIndex + 1))
  let extra = ''
  if (input.elcThroughCurrent === true) {
    elcLength = Math.max(1, currentIndex - startIndex + 1)
    const end = seasonAt(calendar, startIndex + elcLength - 1)
    extra = `a final-year deal that runs to the end of ${end?.label ?? 'the current season'}`
  }
  deals.push({
    contractType: 'entry-level',
    capHit: elcCap,
    seasons: elcLength,
    signedIndex: startIndex,
    why: whyEntry(firstValue.value, elcCap, elcLength, extra),
    facts: firstValue,
    kind: 'entry',
    lines: firstTitleLines(lines),
    wanted: elcLength,
  })

  // 2. Standard deals until one covers the target season.
  let next = startIndex + elcLength
  while (next <= target) {
    const titleOrder = titleOrderAt(calendar, next)
    const before = lines.filter((l) => titleOrder !== null && l.titleOrder < titleOrder)
    const known =
      before.length > 0 ? before : lines.filter((l) => l.titleOrder <= (titleOrder ?? 0))
    const facts = valueOf(known, group)
    const wanted = seasonsForValue(facts.value)
    const needed = target - next + 1
    if (wanted >= needed) {
      // This deal covers the target: it is the last one and uses the whole known history.
      deals.push(lastDeal(input, next, valueOf(lines, group), needed))
      return deals
    }
    const capHit = capForValue(facts.value, facts.role, aiGoalie)
    deals.push({
      contractType: standardType(facts.value),
      capHit,
      seasons: wanted,
      signedIndex: next,
      why: whyStandard(facts, capHit, wanted, 'Signed on the history before his signing title'),
      facts,
      kind: 'standard',
      lines: known,
      wanted,
    })
    next += wanted
  }
  return deals
}

/**
 * The deal that covers the target season. A running player's deal is as long as the whole-history
 * value says, but at least until the current season (so it covers it). An expired player's deal
 * ends exactly with the season of his last known game.
 */
function lastDeal(
  input: ChainInput,
  signedIndex: number,
  facts: ValueFacts,
  needed: number,
): ChainDeal {
  const wanted = seasonsForValue(facts.value)
  const seasons = Math.min(
    MAX_SEASONS,
    input.lastIndex === null ? Math.max(wanted, needed) : needed,
  )
  const capHit = capForValue(facts.value, facts.role, input.aiGoalie === true)
  let why = whyStandard(facts, capHit, seasons, 'Whole known history')
  if (input.lastIndex !== null) {
    why += ` The deal ends with his last known season, ${seasonAt(input.calendar, input.lastIndex)?.label ?? ''}.`
  }
  return {
    contractType: standardType(facts.value),
    capHit,
    seasons,
    signedIndex,
    why,
    facts,
    kind: 'last',
    lines: input.lines,
    wanted,
  }
}

/** The deal that covers the current season, or the last one of an expired player. */
export function finalDeal(chain: readonly ChainDeal[]): ChainDeal | null {
  return chain[chain.length - 1] ?? null
}
