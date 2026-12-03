// Good will points from goal results (design 5.6). Pure: no clock, no random, no database.
import { FO_LIMITS } from './constants.js'
import type { GoalStatus } from './types.js'

/**
 * Good will = the sum over the goals of the current club season (the caller filters), clamped
 * to -3..+3. met = +1, missed = -1; partly, void and every other status = 0. Derived from the
 * goal records; there is no second store. Private state: never in a prompt or a post.
 */
export function goodwillOf(goals: readonly { status: GoalStatus }[]): number {
  let sum = 0
  for (const g of goals) {
    if (g.status === 'met') sum += 1
    else if (g.status === 'missed') sum -= 1
  }
  return Math.max(FO_LIMITS.goodwillMin, Math.min(FO_LIMITS.goodwillMax, sum))
}
