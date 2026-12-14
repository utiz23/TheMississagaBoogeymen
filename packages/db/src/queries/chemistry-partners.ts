import { sql } from 'drizzle-orm'
import { db } from '../client.js'
import type { GameMode } from '../schema/index.js'
import { MEMBER_CONDITION } from './club-members.js'

/**
 * Partners block of the player page (`/roster/[id]`, rail code PRT): the top member teammates of
 * one skater by games together, with his points a game with and without each partner. Read only.
 * Spec: `docs/planning/2026-12-05-chemistry-brainstorm.md`, rows A4 and sections 1.4 and 4;
 * task `docs/tasks/2026-12-14-web-player-partners.md`.
 *
 * Rules (the same as the other chemistry queries, `chemistry.ts` and `chemistry-lines.ts`):
 *  - One title, and one mode when `gameMode` is set (null = every mode of the title, as the other
 *    chemistry queries read it).
 *  - The focal player counts only as a SKATER (`is_goalie = false`).
 *  - DNF games are not counted anywhere: not in the record, not in the games, not in the points.
 *  - A partner is a member (`MEMBER_CONDITION`, the same set that has a player page) and never an
 *    AI goalie. A guest is never a partner. The partner must have a SKATER row in the game.
 *  - "Without" = the focal player's counted games where the partner has no row at all. A game in
 *    which the partner played goal is in neither side: it is not "with" (he was not a skater
 *    partner) and not "without" (he was in the game).
 *  - A rate shows only with `PARTNERS_MIN_GAMES` counted games on its side. Under that it is null.
 *  - No score and no rank by a rate: the partners are the top by games together.
 */

/** Counted games a player needs for the block, a partner needs together, and a rate needs. */
export const PARTNERS_MIN_GAMES = 10
/** How many partners the block shows. */
export const PARTNERS_LIMIT = 3

export interface PlayerPartner {
  partnerId: number
  gamertag: string
  /** Counted games together (W + L + OTL; DNF is left out). */
  games: number
  wins: number
  losses: number
  otl: number
  /** The focal player's points (goals + assists) in those games. */
  pointsWith: number
  /** `pointsWith / games`. Always set: a partner has `PARTNERS_MIN_GAMES` or more games. */
  pointsPerGameWith: number
  /** Counted games of the focal player without this partner (see the rules above). */
  gamesWithout: number
  pointsWithout: number
  /** Null when `gamesWithout` is under `PARTNERS_MIN_GAMES`. */
  pointsPerGameWithout: number | null
}

export interface PlayerPartners {
  /** Counted skater games of the focal player in the title and mode. */
  games: number
  points: number
  /** `points / games`. Null with no games. */
  pointsPerGame: number | null
  /** Top partners, most games together first (then the lower player id). Maybe empty. */
  partners: PlayerPartner[]
}

/**
 * A raw row, as the database returns it: counts can arrive as numbers or strings.
 * A type alias, not an interface: `db.execute<T>` needs T to fit `Record<string, unknown>`.
 */
// eslint-disable-next-line @typescript-eslint/consistent-type-definitions
type RawPartnerRow = {
  partnerId: number | string
  gamertag: string
  games: number | string
  wins: number | string
  losses: number | string
  otl: number | string
  pointsWith: number | string
  gamesWithout: number | string | null
  pointsWithout: number | string | null
}

// eslint-disable-next-line @typescript-eslint/consistent-type-definitions
type RawBaselineRow = {
  games: number | string
  points: number | string | null
}

/** A rate only with enough games on its side; else null. */
export function partnerRate(points: number, games: number): number | null {
  return games >= PARTNERS_MIN_GAMES ? points / games : null
}

export function partnerFromRow(r: RawPartnerRow): PlayerPartner {
  const games = Number(r.games)
  const pointsWith = Number(r.pointsWith)
  const gamesWithout = Number(r.gamesWithout ?? 0)
  const pointsWithout = Number(r.pointsWithout ?? 0)
  return {
    partnerId: Number(r.partnerId),
    gamertag: r.gamertag,
    games,
    wins: Number(r.wins),
    losses: Number(r.losses),
    otl: Number(r.otl),
    pointsWith,
    pointsPerGameWith: pointsWith / games,
    gamesWithout,
    pointsWithout,
    pointsPerGameWithout: partnerRate(pointsWithout, gamesWithout),
  }
}

/**
 * Builds the block from the query rows. No SQL here. A player under `PARTNERS_MIN_GAMES` counted
 * games gets no partners, whatever the rows say.
 */
export function buildPlayerPartners(
  baseline: RawBaselineRow | undefined,
  rows: readonly RawPartnerRow[],
): PlayerPartners {
  const games = baseline === undefined ? 0 : Number(baseline.games)
  const points = baseline === undefined ? 0 : Number(baseline.points ?? 0)
  const partners =
    games < PARTNERS_MIN_GAMES
      ? []
      : rows
          .map(partnerFromRow)
          .filter((p) => p.games >= PARTNERS_MIN_GAMES)
          .sort((a, b) => b.games - a.games || a.partnerId - b.partnerId)
          .slice(0, PARTNERS_LIMIT)
  return { games, points, pointsPerGame: games > 0 ? points / games : null, partners }
}

/**
 * The focal player's counted skater games: one row per game with its result and his points.
 * Every column has its table alias: nothing is interpolated as a bare column, so nothing can
 * bind to the wrong table inside the correlated subqueries below.
 */
function focalGamesCte(playerId: number, gameTitleId: number, gameMode: GameMode | null) {
  const modeClause = gameMode === null ? sql`` : sql`and fm.game_mode = ${gameMode}`
  return sql`focal as (
      select fs.match_id as game_key,
        fm.result as outcome,
        (fs.goals + fs.assists) as points
      from player_match_stats fs
      join matches fm on fm.id = fs.match_id
      where fs.player_id = ${playerId}
        and fs.is_goalie = false
        and fm.game_title_id = ${gameTitleId} ${modeClause}
        and fm.result in ('WIN', 'LOSS', 'OTL')
    )`
}

/** The SQL behind the baseline (his games and points), split out so a test can read it. */
export function partnersBaselineQuery(
  playerId: number,
  gameTitleId: number,
  gameMode: GameMode | null,
) {
  return sql`with ${focalGamesCte(playerId, gameTitleId, gameMode)}
    select count(*) as "games", coalesce(sum(f.points), 0) as "points"
    from focal f`
}

/**
 * The SQL behind the partners, split out so a test can read it without a database.
 *
 * One row per partner with `minGames` or more counted games together, the top `limit` by games
 * together. The "without" side is joined for those partners only.
 */
export function partnersQuery(
  playerId: number,
  gameTitleId: number,
  gameMode: GameMode | null,
  minGames: number = PARTNERS_MIN_GAMES,
  limit: number = PARTNERS_LIMIT,
) {
  return sql`with ${focalGamesCte(playerId, gameTitleId, gameMode)},
    together as (
      select o.player_id as partner_id,
        count(*) as games,
        count(*) filter (where f.outcome = 'WIN') as wins,
        count(*) filter (where f.outcome = 'LOSS') as losses,
        count(*) filter (where f.outcome = 'OTL') as otl,
        sum(f.points) as points_with
      from focal f
      join player_match_stats o
        on o.match_id = f.game_key
        and o.player_id <> ${playerId}
        and o.is_goalie = false
      join players p on p.id = o.player_id
      where p.ai_goalie_side is null and ${MEMBER_CONDITION}
      group by o.player_id
      having count(*) >= ${minGames}
      order by count(*) desc, o.player_id
      limit ${limit}
    )
    select t.partner_id as "partnerId",
      tp.gamertag as "gamertag",
      t.games as "games",
      t.wins as "wins",
      t.losses as "losses",
      t.otl as "otl",
      t.points_with as "pointsWith",
      w.games as "gamesWithout",
      w.points as "pointsWithout"
    from together t
    join players tp on tp.id = t.partner_id
    left join lateral (
      select count(*) as games, coalesce(sum(f2.points), 0) as points
      from focal f2
      where not exists (
        select 1 from player_match_stats x
        where x.match_id = f2.game_key and x.player_id = t.partner_id
      )
    ) w on true
    order by t.games desc, t.partner_id`
}

/**
 * The Partners block of one skater: baseline points a game and the top partners.
 * Archive titles (NHL 22 to 25) have no match-level rows, so they return no games.
 */
export async function getPlayerPartners(
  playerId: number,
  gameTitleId: number,
  gameMode: GameMode | null,
): Promise<PlayerPartners> {
  const [baseline, partners] = await Promise.all([
    db.execute<RawBaselineRow>(partnersBaselineQuery(playerId, gameTitleId, gameMode)),
    db.execute<RawPartnerRow>(partnersQuery(playerId, gameTitleId, gameMode)),
  ])
  return buildPlayerPartners(baseline[0], partners)
}
