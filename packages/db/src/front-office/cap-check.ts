// Dot's cap check by season (design 8.2, R77, R75). Pure: no database, no clock.
// Run when the term sheet is made and again inside the execution transaction.
import { seasonsLeftOf } from '../news/memory/detect-contract-year.js'
import type { DealTerms } from './types.js'

/** One approved deal, as the cap check needs it. `ownerKey` names whose deal it is. */
export interface CapDeal {
  ownerKey: string
  /** Whole dollars. */
  capHit: number
  lengthYears: number
  signedIndex: number
}

export interface CapCheckInput {
  deals: readonly CapDeal[]
  /** The owner whose old deal the new one replaces; his salary is freed in every season. */
  replaceOwner: string
  next: DealTerms
  /** The club season index now (`FoClubSeason.index`). */
  currentIndex: number
  /** The cap in whole dollars. */
  cap: number
}

export type CapCheckResult =
  | { ok: true; payrollBySeason: number[] }
  | {
      ok: false
      /** The first season (absolute season index, `currentIndex + k`) that is over the cap. */
      season: number
      payroll: number
      over: number
    }

/**
 * For each season from now to the last season of the new deal: the payroll of all deals alive in
 * that season, minus the replaced owner's deal, plus the new cap hit, must be at or below the cap.
 * Alive in season k (k = 0 is the current one) means `seasonsLeftOf(length, signed, current) > k`.
 * A free agent (an owner with no deal in `deals`) adds only the new cap hit.
 *
 * Bad input (a cap hit that is not a finite number of at least 0, a season count that is not a
 * whole number of at least 1, a cap that is not finite) throws a RangeError: the check never
 * passes what it cannot read.
 */
export function capCheck(a: CapCheckInput): CapCheckResult {
  const finite = (n: number) => Number.isFinite(n)
  if (!finite(a.cap)) throw new RangeError('capCheck: cap is not a finite number')
  if (!finite(a.currentIndex)) throw new RangeError('capCheck: currentIndex is not finite')
  if (!finite(a.next.capHit) || a.next.capHit < 0)
    throw new RangeError('capCheck: next.capHit is not a finite number of at least 0')
  if (!Number.isInteger(a.next.seasons) || a.next.seasons < 1)
    throw new RangeError('capCheck: next.seasons is not a whole number of at least 1')
  for (const d of a.deals) {
    if (!finite(d.capHit) || d.capHit < 0 || !finite(d.lengthYears) || !finite(d.signedIndex))
      throw new RangeError(`capCheck: deal of ${d.ownerKey} has a bad number`)
  }

  const others = a.deals
    .filter((d) => d.ownerKey !== a.replaceOwner)
    .map((d) => ({
      capHit: d.capHit,
      left: seasonsLeftOf(d.lengthYears, d.signedIndex, a.currentIndex),
    }))

  const payrollBySeason: number[] = []
  for (let k = 0; k < a.next.seasons; k++) {
    let payroll = a.next.capHit
    for (const d of others) if (d.left > k) payroll += d.capHit
    // `!(payroll <= cap)` so that nothing odd (a NaN) can slip through as a pass.
    if (!(payroll <= a.cap))
      return { ok: false, season: a.currentIndex + k, payroll, over: payroll - a.cap }
    payrollBySeason.push(payroll)
  }
  return { ok: true, payrollBySeason }
}
