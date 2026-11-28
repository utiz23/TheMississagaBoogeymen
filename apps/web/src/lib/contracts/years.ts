/**
 * Years left on a deal, by title order (decision D8 b): each new NHL title is a new season, so a
 * deal runs down one year per title released since it was signed. Nothing is stored; the number
 * is computed from the signing title and the current title.
 *
 *   signed in NHL 27 for 2 years: NHL 27 -> 2 left, NHL 28 -> 1 left, NHL 29 -> free agent.
 */

export type ContractState = 'active' | 'contract-year' | 'free-agent'

/** The facts the count reads. */
export interface DealTerm {
  lengthYears: number
  /** `game_titles.release_order` of the signing title; null when unknown (counts no title passed). */
  signedTitleOrder: number | null
}

/**
 * Titles that passed since signing: those released after the signing title, up to and including the
 * current one. `titleOrders` is every title's release order.
 */
export function titlesPassed(
  signedTitleOrder: number | null,
  titleOrders: readonly number[],
  currentOrder: number,
): number {
  if (signedTitleOrder === null) return 0
  return titleOrders.filter((o) => o > signedTitleOrder && o <= currentOrder).length
}

export function yearsLeft(
  deal: DealTerm,
  titleOrders: readonly number[],
  currentOrder: number,
): number {
  const passed = titlesPassed(deal.signedTitleOrder, titleOrders, currentOrder)
  return Math.max(0, deal.lengthYears - passed)
}

export function contractState(left: number): ContractState {
  if (left <= 0) return 'free-agent'
  return left === 1 ? 'contract-year' : 'active'
}
