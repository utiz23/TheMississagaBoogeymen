// Ray's two deal options (talk v2). Pure: no clock, no random, no database.
//
// Every offer post (the opening, a move, the final offer) shows the same offer at two terms. The
// first option is the offer itself. The second is the same offer at a second term, priced by the
// term rule (`offerFloorAt`: along Ray's own line, rounded down), never lower than any offer Ray
// already made for that term (his earlier offers converted to the term, and a second option he
// already showed for that very term), never above the top of the range, on the $25K step. It is never above
// C of its own term, except where Ray's own earlier offer for it was already higher (Ray never
// lowers an offer). Because the line is straight, an offer at or below C for one term converts to
// at or below C for the other, so the pair never offers more than Ray's ceiling at either term.
import { FO_LIMITS } from './constants.js'
import { offerFloorAt, rangeOf } from './range.js'
import type { DealTerms, Snapshot } from './types.js'

/** The short option: 2 seasons. */
export const SHORT_OPTION_SEASONS = 2
/** The long option for an offer of 1 or 2 seasons: this many seasons, or the fair term when longer. */
export const LONG_OPTION_SEASONS = 4

export interface OptionsInput {
  snap: Snapshot
  /** Good will points (-3..+3). PRIVATE. */
  goodwill: number
  /** The coach's word (-1, 0, +1). PRIVATE. */
  coach: -1 | 0 | 1
  /** The offer Ray makes now: the first option. */
  offer: DealTerms
  /** Ray's earlier offers in the talk, oldest first (this offer is not in the list). */
  offers: readonly DealTerms[]
  /** The second options Ray already showed, oldest first. */
  shown?: readonly DealTerms[]
}

/**
 * The term of the second option. The rule, in one line: an offer longer than 2 seasons is paired
 * with 2 seasons (the short deal pays more a season); an offer of 1 or 2 seasons is paired with the
 * fair term when that is 4 seasons or more, else with 4 seasons (the long deal pays less a season).
 */
export function secondTerm(offerSeasons: number, fairSeasons: number): number {
  if (offerSeasons > SHORT_OPTION_SEASONS) return SHORT_OPTION_SEASONS
  return Math.min(FO_LIMITS.maxSeasons, Math.max(LONG_OPTION_SEASONS, fairSeasons))
}

/**
 * The options of one offer post: `[offer]` and, next, the same offer at the second term. The first
 * entry is the offer as given. The second is left out only when its term is not a legal term
 * (never in practice: the term is always 2 to 7 seasons).
 */
export function dealOptions(a: OptionsInput): DealTerms[] {
  const { snap } = a
  const { lo, hi } = rangeOf(snap.fair)
  const term = secondTerm(a.offer.seasons, snap.fair.seasons)
  const first: DealTerms = {
    contractType: a.offer.contractType,
    capHit: a.offer.capHit,
    seasons: a.offer.seasons,
  }
  if (
    term === a.offer.seasons ||
    !Number.isInteger(term) ||
    term < FO_LIMITS.minSeasons ||
    term > FO_LIMITS.maxSeasons
  )
    return [first]
  let floor = lo
  for (const p of [...a.offers, a.offer])
    floor = Math.max(floor, offerFloorAt(p, term, snap, a.goodwill, a.coach))
  // A second option shown before is a floor at its own term only (see `decide`).
  for (const p of a.shown ?? []) if (p.seasons === term) floor = Math.max(floor, p.capHit)
  const second: DealTerms = {
    contractType: snap.fair.contractType,
    capHit: Math.min(hi, floor),
    seasons: term,
  }
  return [first, second]
}
