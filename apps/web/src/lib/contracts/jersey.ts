/**
 * Jersey numbers of AI players (operator rule, task contracts-v2): club members have priority. An
 * AI player never shows a number that a club member (a real player with a deal, running or
 * expired) uses. A clashing AI player gets the nearest free number: try +1, -1, +2, -2 and so on
 * within 0 to 98, skipping every member's number and every other AI player's number. The search
 * is deterministic (a fixed order), so the same input always gives the same numbers.
 */

export const MIN_JERSEY = 0
export const MAX_JERSEY = 98

export interface AiJerseyInput {
  key: string
  /** The number the AI player has in the game, or null when unknown. */
  preferred: number | null
}

export interface AiJerseyResult {
  key: string
  number: number | null
  /** Set when the preferred number clashed with a member and was moved. */
  movedFrom: number | null
}

export function assignAiJerseys(
  ai: readonly AiJerseyInput[],
  memberNumbers: ReadonlySet<number>,
): AiJerseyResult[] {
  // Numbers that stay: a preferred number no member uses (first AI player to ask keeps it).
  const taken = new Set<number>(memberNumbers)
  const keeps = new Set<string>()
  for (const a of ai) {
    if (a.preferred !== null && !taken.has(a.preferred)) {
      taken.add(a.preferred)
      keeps.add(a.key)
    }
  }
  return ai.map((a) => {
    if (a.preferred === null) return { key: a.key, number: null, movedFrom: null }
    if (keeps.has(a.key)) return { key: a.key, number: a.preferred, movedFrom: null }
    for (let step = 1; step <= MAX_JERSEY; step++) {
      for (const candidate of [a.preferred + step, a.preferred - step]) {
        if (candidate < MIN_JERSEY || candidate > MAX_JERSEY || taken.has(candidate)) continue
        taken.add(candidate)
        return { key: a.key, number: candidate, movedFrom: a.preferred }
      }
    }
    return { key: a.key, number: null, movedFrom: a.preferred }
  })
}
