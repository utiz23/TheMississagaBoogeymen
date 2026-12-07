/**
 * The pregame lineup page's query: which players, in which game title. Pure, so it is tested.
 * `?title=7&players=3,2,1,8,6` (positive whole numbers, no repeats, at most MAX_PREGAME_PLAYERS).
 * Anything else is null (the page answers 404).
 */
export const MAX_PREGAME_PLAYERS = 10

export interface PregameQuery {
  titleId: number
  playerIds: number[]
}

const ID_RE = /^[1-9][0-9]{0,9}$/

export function parsePregameQuery(
  title: string | string[] | undefined,
  players: string | string[] | undefined,
): PregameQuery | null {
  if (typeof title !== 'string' || typeof players !== 'string') return null
  if (!ID_RE.test(title)) return null
  const parts = players.split(',')
  if (parts.length === 0 || parts.length > MAX_PREGAME_PLAYERS) return null
  if (!parts.every((p) => ID_RE.test(p))) return null
  const ids = parts.map(Number)
  if (new Set(ids).size !== ids.length) return null
  return { titleId: Number(title), playerIds: ids }
}

/** Columns of the card grid: up to 3 cards in one row, then two rows (4 in = 2x2, 5 or 6 = 3x2). */
export function pregameColumns(count: number): number {
  return count <= 3 ? Math.max(1, count) : Math.ceil(count / 2)
}
