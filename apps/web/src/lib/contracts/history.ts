import type { ContractHistoryRow } from '@eanhl/db/queries'

/**
 * A player's known stat history, one line per title (task contracts-v2). The sources overlap:
 * EA member totals (NHL 26 on, they count drop-ins too), the reviewed member archive (NHL 22 to
 * 25) and our own stored games. For one (player, title) the line with the most games wins; on a
 * tie EA comes first, then the archive, then stored games. So a title is never counted twice.
 */

export interface TitleLine {
  /** `game_titles.release_order`. */
  titleOrder: number
  skaterGp: number
  points: number
  goalieGp: number
  goalieWins: number | null
  /** Save percentage, 0 to 100, or null when unknown. */
  savePct: number | null
  /** EA favorite position of the title ("defenseMen", "leftWing", ...), or null when unknown. */
  position: string | null
  source: ContractHistoryRow['source']
}

const SOURCE_RANK: Record<ContractHistoryRow['source'], number> = { ea: 0, archive: 1, games: 2 }

export const totalGp = (l: Pick<TitleLine, 'skaterGp' | 'goalieGp'>): number =>
  l.skaterGp + l.goalieGp

/** One line per title for each player, oldest title first. Titles with 0 games are dropped. */
export function mergeHistory(rows: readonly ContractHistoryRow[]): Map<number, TitleLine[]> {
  const best = new Map<string, TitleLine & { playerId: number }>()
  for (const r of rows) {
    const line = {
      playerId: r.playerId,
      titleOrder: r.titleOrder,
      skaterGp: r.skaterGp,
      points: r.points,
      goalieGp: r.goalieGp,
      goalieWins: r.goalieWins,
      savePct: r.savePct,
      position: r.position,
      source: r.source,
    }
    const key = `${String(r.playerId)}:${String(r.titleOrder)}`
    const old = best.get(key)
    if (
      old === undefined ||
      totalGp(line) > totalGp(old) ||
      (totalGp(line) === totalGp(old) && SOURCE_RANK[line.source] < SOURCE_RANK[old.source])
    ) {
      best.set(key, line)
    }
  }
  const out = new Map<number, TitleLine[]>()
  for (const { playerId, ...line } of best.values()) {
    if (totalGp(line) <= 0) continue
    const list = out.get(playerId) ?? []
    list.push(line)
    out.set(playerId, list)
  }
  for (const list of out.values()) list.sort((a, b) => a.titleOrder - b.titleOrder)
  return out
}

/** The first and last title order with games, or null when there is no history. */
export function titleSpan(lines: readonly TitleLine[]): { first: number; last: number } | null {
  const first = lines[0]
  const last = lines[lines.length - 1]
  return first === undefined || last === undefined
    ? null
    : { first: first.titleOrder, last: last.titleOrder }
}

/** Skaters are judged against their own group: forwards (F) or defencemen (D). */
export type PositionGroup = 'F' | 'D'

/** "defenseMen", "leftDefenseMen", "rightDefenseMen" -> D; any other skater position -> F. */
export function positionGroupOf(position: string | null | undefined): PositionGroup {
  return position !== null && position !== undefined && /defen[cs]e/i.test(position) ? 'D' : 'F'
}

/**
 * The group of the position a player played most. The games of every title with a known position
 * (EA favorite position) are summed per group; the group with the most games wins (a tie goes to
 * F). With no title position the profile's preferred position decides; with none, F.
 */
export function mainPositionGroup(
  lines: readonly TitleLine[],
  preferred: string | null | undefined,
): PositionGroup {
  let forwards = 0
  let defence = 0
  for (const l of lines) {
    if (l.position === null) continue
    if (positionGroupOf(l.position) === 'D') defence += l.skaterGp
    else forwards += l.skaterGp
  }
  if (forwards === 0 && defence === 0) return positionGroupOf(preferred)
  return defence > forwards ? 'D' : 'F'
}
