/**
 * Where a deal stands (contracts v2): the number of club seasons left decides it. The count itself
 * is in `seasons.ts` (`seasonsLeft`). Nothing is stored.
 *
 *   3 seasons from Season 3, NHL 26: Season 3 -> 3 left, Season 4 -> 2 left, Season 5 -> 1 left
 *   (contract year), the next season -> free agent.
 */

export type ContractState = 'active' | 'contract-year' | 'free-agent'

export function contractState(left: number): ContractState {
  if (left <= 0) return 'free-agent'
  return left === 1 ? 'contract-year' : 'active'
}
