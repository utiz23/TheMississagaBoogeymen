import { sql } from 'drizzle-orm'
import { db } from '../client.js'
import { MEMBER_CONDITION } from './club-members.js'

/**
 * Club insights on `/games` (grouped Hot / Cold / Club list). Read only. Two plain reads of the
 * per-game rows of one title and mode; the rules that turn them into lines live in
 * `apps/web/src/lib/games/insights.ts`. Spec: `docs/superpowers/specs/2026-12-13-games-club-insights-design.md`.
 *
 * Raw `sql` with the aliases m (matches), s (player_match_stats) and p (players): a Drizzle
 * single-table select renders its columns unqualified and binds to the wrong table inside a
 * correlated subquery. DNF games and goalie rows are left out. Both lists are oldest first.
 */

export type InsightMode = '6s' | '3s'

/** One member skater in one game. `takeawaysInt` = takeaways + interceptions. */
export interface InsightPlayerGame {
  playerId: number
  name: string
  matchId: number
  playedAt: string
  opponentName: string
  goals: number
  assists: number
  shots: number
  hits: number
  takeawaysInt: number
  giveaways: number
  plusMinus: number
}

/** One club game (DNF excluded). */
export interface InsightClubGame {
  matchId: number
  playedAt: string
  opponentName: string
  result: 'WIN' | 'LOSS' | 'OTL'
  scoreFor: number
  scoreAgainst: number
  shotsFor: number
  shotsAgainst: number
  hitsFor: number
  ppGoals: number
  ppOpportunities: number
}

interface InsightArgs {
  gameTitleId: number
  gameMode: InsightMode
}

/**
 * Member skater games: club members (`MEMBER_CONDITION`) that are not the worker's AI goalies.
 * Guests are left out. The 10-game minimum is a rule of the web module, not of this read.
 */
export function insightPlayerGamesQuery({ gameTitleId, gameMode }: InsightArgs) {
  return sql`select p.id as "playerId",
      p.gamertag as "name",
      m.id as "matchId",
      m.played_at as "playedAt",
      m.opponent_name as "opponentName",
      s.goals as "goals",
      s.assists as "assists",
      s.shots as "shots",
      s.hits as "hits",
      (s.takeaways + s.interceptions) as "takeawaysInt",
      s.giveaways as "giveaways",
      s.plus_minus as "plusMinus"
    from matches m
    join player_match_stats s on s.match_id = m.id
    join players p on p.id = s.player_id
    where m.game_title_id = ${gameTitleId}
      and m.game_mode = ${gameMode}
      and m.result <> 'DNF'
      and not s.is_goalie
      and p.ai_goalie_side is null
      and ${MEMBER_CONDITION}
    order by m.played_at, m.id, p.id`
}

export function insightClubGamesQuery({ gameTitleId, gameMode }: InsightArgs) {
  return sql`select m.id as "matchId",
      m.played_at as "playedAt",
      m.opponent_name as "opponentName",
      m.result as "result",
      m.score_for as "scoreFor",
      m.score_against as "scoreAgainst",
      m.shots_for as "shotsFor",
      m.shots_against as "shotsAgainst",
      m.hits_for as "hitsFor",
      coalesce(m.pp_goals, 0) as "ppGoals",
      coalesce(m.pp_opportunities, 0) as "ppOpportunities"
    from matches m
    where m.game_title_id = ${gameTitleId}
      and m.game_mode = ${gameMode}
      and m.result <> 'DNF'
    order by m.played_at, m.id`
}

// Type aliases, not interfaces: `db.execute<T>` needs T to fit `Record<string, unknown>`.
// eslint-disable-next-line @typescript-eslint/consistent-type-definitions
type RawInsightPlayerGame = {
  playerId: number | string
  name: string
  matchId: number | string
  playedAt: Date | string
  opponentName: string
  goals: number | string
  assists: number | string
  shots: number | string
  hits: number | string
  takeawaysInt: number | string
  giveaways: number | string
  plusMinus: number | string
}

// eslint-disable-next-line @typescript-eslint/consistent-type-definitions
type RawInsightClubGame = {
  matchId: number | string
  playedAt: Date | string
  opponentName: string
  result: string
  scoreFor: number | string
  scoreAgainst: number | string
  shotsFor: number | string
  shotsAgainst: number | string
  hitsFor: number | string
  ppGoals: number | string
  ppOpportunities: number | string
}

const iso = (v: Date | string): string => (v instanceof Date ? v.toISOString() : String(v))

export function insightPlayerGameFromRow(r: RawInsightPlayerGame): InsightPlayerGame {
  return {
    playerId: Number(r.playerId),
    name: r.name,
    matchId: Number(r.matchId),
    playedAt: iso(r.playedAt),
    opponentName: r.opponentName,
    goals: Number(r.goals),
    assists: Number(r.assists),
    shots: Number(r.shots),
    hits: Number(r.hits),
    takeawaysInt: Number(r.takeawaysInt),
    giveaways: Number(r.giveaways),
    plusMinus: Number(r.plusMinus),
  }
}

export function insightClubGameFromRow(r: RawInsightClubGame): InsightClubGame {
  return {
    matchId: Number(r.matchId),
    playedAt: iso(r.playedAt),
    opponentName: r.opponentName,
    result: r.result as InsightClubGame['result'],
    scoreFor: Number(r.scoreFor),
    scoreAgainst: Number(r.scoreAgainst),
    shotsFor: Number(r.shotsFor),
    shotsAgainst: Number(r.shotsAgainst),
    hitsFor: Number(r.hitsFor),
    ppGoals: Number(r.ppGoals),
    ppOpportunities: Number(r.ppOpportunities),
  }
}

export async function listInsightPlayerGames(args: InsightArgs): Promise<InsightPlayerGame[]> {
  const rows = await db.execute<RawInsightPlayerGame>(insightPlayerGamesQuery(args))
  return rows.map(insightPlayerGameFromRow)
}

export async function listInsightClubGames(args: InsightArgs): Promise<InsightClubGame[]> {
  const rows = await db.execute<RawInsightClubGame>(insightClubGamesQuery(args))
  return rows.map(insightClubGameFromRow)
}
