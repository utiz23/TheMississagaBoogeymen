// The standing offer for the deadline default (design 7.4, decision FO1). Pure: no clock, no
// random, no database. Nothing here knows about Sully: he signs the deal this returns, he never
// changes it.
import { ceilingOf } from './range.js'
import { validateSheet } from './sheet.js'
import type { DealTerms, Snapshot } from './types.js'

/**
 * The deal a silent player signs at the deadline: the HIGHER of
 * (a) Ray's last offer on the table (cap hit; a tie goes to the deal the player was shown), and
 * (b) the standing deal = F with the good will and coach shift, fair term T, on the $25K step,
 *     inside the range (that is `ceilingOf` at the fair term).
 * So talking never leaves a player worse than staying silent. A table offer that the sheet
 * validator refuses (it cannot happen from `decide`) is ignored, so the result is always a legal
 * sheet. The result is a new object.
 */
export function standingOffer(
  snap: Snapshot,
  goodwill: number,
  coach: -1 | 0 | 1,
  tableOffer: DealTerms | null,
): DealTerms {
  const standing: DealTerms = {
    contractType: snap.fair.contractType,
    capHit: ceilingOf(snap, goodwill, coach, snap.fair.seasons),
    seasons: snap.fair.seasons,
  }
  if (
    tableOffer !== null &&
    validateSheet(tableOffer, snap).ok &&
    tableOffer.capHit >= standing.capHit
  )
    return {
      contractType: tableOffer.contractType,
      capHit: tableOffer.capHit,
      seasons: tableOffer.seasons,
    }
  return standing
}
