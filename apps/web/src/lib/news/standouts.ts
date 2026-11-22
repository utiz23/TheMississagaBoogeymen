// Single-game standouts for the news desk fact sheets (task
// single-game-records): per game, per named player, a club single-game
// record (new or tied) and a personal single-game best. Pure; the loader
// passes `listNewsSingleGameRows` (every stored row of a club member in a
// counted match, oldest first, up to the sheet's last game).
//
// Rules (operator D1, D2 2026-11-22):
// - The club's history is club members only (the player pages' member rule);
//   AI goalies and drop-ins never hold or break a club record. The rows come
//   filtered.
// - A personal best only from the player's 3rd stored game in that role on,
//   and only for a value of 2 or more.
// - Skater stats compare skater rows; saves compare goalie rows. Every title
//   and every mode count; older titles have only season totals, so the scope
//   names the first stored game.
// - A game that ended early has only goals, assists and points (C2.10).
// - One standout per stat: a club record (new or tied) replaces the personal best.
import {
  ENDED_EARLY_STANDOUT_STATS,
  PERSONAL_BEST_MIN_EARLIER_GAMES,
  PERSONAL_BEST_MIN_VALUE,
  STANDOUT_STATS,
  type NewsGameFacts,
  type NewsStandout,
  type StandoutStat,
} from '@eanhl/db/news'
import type { NewsSingleGameRow } from '@eanhl/db/queries'

/** Readable stat names for the scope text. */
export const STANDOUT_STAT_WORDS: Record<StandoutStat, string> = {
  goals: 'goals',
  assists: 'assists',
  points: 'points',
  shots: 'shots',
  hits: 'hits',
  pim: 'penalty minutes',
  takeaways: 'takeaways',
  interceptions: 'interceptions',
  blockedShots: 'blocked shots',
  penaltiesDrawn: 'penalties drawn',
  saves: 'saves',
}

const SKATER_STATS = STANDOUT_STATS.filter((s) => s !== 'saves')
const MONTHS = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
]

function valueOf(row: NewsSingleGameRow, stat: StandoutStat): number | null {
  if (stat === 'points') return row.goals + row.assists
  return row[stat]
}

/**
 * Since when the site has game rows: "NHL 26, January 2026" (the first row's
 * title and the month of its night). Null without rows.
 */
export function trackingStart(rows: readonly NewsSingleGameRow[]): string | null {
  const first = rows[0]
  if (first === undefined) return null
  const [y, m] = first.night.split('-').map(Number)
  const month = MONTHS[(m ?? 1) - 1] ?? ''
  return `${first.gameTitleName}, ${month} ${String(y)}`
}

/** The best earlier value and the first row that reached it; null when no row has the stat. */
function bestOf(
  rows: readonly NewsSingleGameRow[],
  stat: StandoutStat,
): { value: number; row: NewsSingleGameRow } | null {
  let best: { value: number; row: NewsSingleGameRow } | null = null
  for (const r of rows) {
    const v = valueOf(r, stat)
    if (v === null) continue
    // Strictly more: a tie keeps the row that set the mark first.
    if (best === null || v > best.value) best = { value: v, row: r }
  }
  return best
}

/**
 * Each game's player lines with their `standouts`. `nameOf` gives the old
 * holder's sheet name (a member not at press level out), else null. Rows must
 * be oldest first (`listNewsSingleGameRows` order); a sheet game compares
 * with every row of an earlier match, also earlier games of the same sheet.
 */
export function applyStandouts(
  games: readonly NewsGameFacts[],
  rows: readonly NewsSingleGameRow[],
  nameOf: (playerId: number) => string | null,
): NewsGameFacts[] {
  const since = trackingStart(rows)
  // The position of each match in the history (its first row).
  const firstIndex = new Map<number, number>()
  rows.forEach((r, i) => {
    if (!firstIndex.has(r.matchId)) firstIndex.set(r.matchId, i)
  })
  return games.map((game) => {
    const at = firstIndex.get(game.matchId)
    if (at === undefined || since === null) {
      return { ...game, players: game.players.map((p) => ({ ...p, standouts: [] })) }
    }
    const earlier = rows.slice(0, at)
    const scope = `since the site began tracking games (${since})`
    return {
      ...game,
      players: game.players.map((line) => {
        const row = rows.find((r) => r.matchId === game.matchId && r.playerId === line.playerId)
        if (row === undefined) return { ...line, standouts: [] }
        const role = earlier.filter((r) => r.isGoalie === row.isGoalie)
        const own = role.filter((r) => r.playerId === row.playerId)
        const stats = (row.isGoalie ? (['saves'] as const) : SKATER_STATS).filter(
          (s) => !game.endedEarly || ENDED_EARLY_STANDOUT_STATS.includes(s),
        )
        const standouts: NewsStandout[] = []
        for (const stat of stats) {
          const value = valueOf(row, stat)
          if (value === null || value <= 0) continue
          const words = STANDOUT_STAT_WORDS[stat]
          const club = bestOf(role, stat)
          if (club !== null && value >= club.value) {
            standouts.push({
              kind: value > club.value ? 'club record' : 'club record tied',
              stat,
              value,
              old: club.value,
              oldHolder: nameOf(club.row.playerId),
              oldNight: club.row.night,
              scope: `most ${words} in one game by a club member ${scope}`,
            })
            continue
          }
          if (own.length < PERSONAL_BEST_MIN_EARLIER_GAMES || value < PERSONAL_BEST_MIN_VALUE) {
            continue
          }
          const mine = bestOf(own, stat)
          if (mine !== null && value > mine.value) {
            standouts.push({
              kind: 'personal best',
              stat,
              value,
              old: mine.value,
              oldHolder: null,
              oldNight: mine.row.night,
              scope: `the player's most ${words} in one game ${scope}`,
            })
          }
        }
        return { ...line, standouts }
      }),
    }
  })
}
