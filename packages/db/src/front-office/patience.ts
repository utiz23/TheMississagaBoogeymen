// Patience rules (design 6.5, R76). Pure: no clock, no random, no database.
import { FO_LIMITS } from './constants.js'

/** The abuse grades of the press code (`press/abuse.ts`): none, mild, strong, severe. */
export type Abuse = 'none' | 'mild' | 'strong' | 'severe'

export interface PatienceEvent {
  /** The ask is outside the range (or not a legal deal at all). */
  wild: boolean
  /** How many wild asks the talk had BEFORE this one. The first wild ask is a free joke. */
  wildSoFar: number
  /** The same ask as the last turn, with no new checked reason. */
  repeatNoReason: boolean
  abuse: Abuse
}

/**
 * Patience after one player message (6.5). A fair ask costs 0. The first wild ask costs 0; a
 * later wild ask, or the same ask again with no new reason, costs `patienceAskCost` (once, not
 * twice). Abuse: mild `patienceMildAbuseCost`, strong `patienceStrongAbuseCost`, severe ends the talk (0). Patience
 * never rises and never goes below 0.
 */
export function patienceAfter(p: number, ev: PatienceEvent): number {
  const start = Math.max(0, p)
  if (ev.abuse === 'severe') return 0
  let cost = 0
  if ((ev.wild && ev.wildSoFar > 0) || ev.repeatNoReason) cost += FO_LIMITS.patienceAskCost
  if (ev.abuse === 'strong') cost += FO_LIMITS.patienceStrongAbuseCost
  if (ev.abuse === 'mild') cost += FO_LIMITS.patienceMildAbuseCost
  return Math.max(0, start - cost)
}
