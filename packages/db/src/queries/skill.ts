import { and, asc, desc, eq, isNotNull, isNull, lt, ne, sql, type SQL } from 'drizzle-orm'
import { alias, type PgDatabase, type PgQueryResultHKT } from 'drizzle-orm/pg-core'
import { db } from '../client.js'
import { gameTitles } from '../schema/game-titles.js'
import { matches } from '../schema/matches.js'
import { opponentPlayerMatchStats } from '../schema/opponent-player-match-stats.js'
import { playerMatchStats } from '../schema/player-match-stats.js'
import { players } from '../schema/players.js'
import {
  skillGameScores,
  skillOveralls,
  skillProfiles,
  skillVersions,
  type SkillScope,
  type SkillSide,
} from '../schema/skill.js'
import {
  findNonFinite,
  LEFT_OUT_OF_OVERALL,
  type CountedGame,
  type Ingredient,
  type PlayerProfile,
  type ProfileGame,
  type SkillProfileDetail,
  type PlayerOverall,
  type PositionGroup,
  type ReferenceGroup,
  type SkaterLine,
  type SkillRecipe,
} from '../skill/index.js'
import { MEMBER_CONDITION } from './club-members.js'

/**
 * Reads and writes of the three skill tables (migration 0097; task skill-store), and the reads of
 * the skater lines the rules need. Every function takes the connection as its last argument
 * (default: the app's `db`), so a test database (PGlite) can run them. They use the query builder,
 * not `db.execute`: postgres-js and PGlite return different shapes for `execute`.
 *
 * Drizzle trap: in a single-table select, a column inside a raw `sql` fragment is rendered
 * WITHOUT its table name, so a correlated subquery silently binds it to the inner table. Every
 * outer reference inside a subquery here uses `sql.identifier`, and `skill.test.ts` pins the SQL.
 */

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type SkillDb = PgDatabase<PgQueryResultHKT, any, any>

export interface SkillVersion {
  id: number
  gameTitleId: number
  recipe: SkillRecipe
  reference: ReferenceGroup
}

export interface MatchSkaters {
  gameTitleId: number
  playedAt: Date
  us: (SkaterLine & { playerId: number })[]
  opp: (SkaterLine & { eaPlayerId: string })[]
}

export interface TitleSkater {
  matchId: number
  playedAt: Date
  side: SkillSide
  playerId: number | null
  eaPlayerId: string | null
  countsInOverall: boolean
  line: SkaterLine
}

export interface NewSkillGameScore {
  side: SkillSide
  /** `us` rows only. */
  playerId: number | null
  /** `opp` rows only. */
  eaPlayerId: string | null
  positionGroup: PositionGroup
  offence: number
  defence: number
  possession: number
  ingredients: Record<string, number>
  gameScore: number
}

// ─── Rules shared by the reads ───────────────────────────────────────────────────

/** True for a line of ours that is inside a left-out range (a game played on a borrowed account). */
function leftOutSql(
  playerId: SQL | SQL.Aliased | object,
  matchId: SQL | SQL.Aliased | object,
): SQL {
  if (LEFT_OUT_OF_OVERALL.length === 0) return sql`false`
  return sql.join(
    LEFT_OUT_OF_OVERALL.map(
      (x) =>
        sql`(${playerId} = ${x.playerId} and ${matchId} between ${x.fromMatchId} and ${x.toMatchId})`,
    ),
    sql` or `,
  )
}

/**
 * "Counts in the Overall": a team member (`MEMBER_CONDITION`, which needs the alias `p` for
 * `players`), and not inside a left-out range. The no-DNF part is a plain `player_dnf = false`
 * next to it. One fragment, used by `listTitleSkaters` and `listSkillCountedGames`.
 */
function countsInOverallSql(
  playerId: SQL | SQL.Aliased | object,
  matchId: SQL | SQL.Aliased | object,
): SQL {
  return sql`(${MEMBER_CONDITION} and not (${leftOutSql(playerId, matchId)}))`
}

const num = (v: string | null): number | null => {
  if (v === null) return null
  const n = Number(v)
  return Number.isFinite(n) ? n : null
}

interface LineRow {
  goals: number
  assists: number
  plusMinus: number
  shots: number
  hits: number
  interceptions: number
  blockedShots: number
  takeaways: number
  giveaways: number
  faceoffWins: number
  faceoffLosses: number
  penaltiesDrawn: number
  pim: number
  position: string | null
  toiSeconds: number | null
  passAttempts: number
  passCompletions: number
  possession: number
  ratingOffense: string | null
  ratingDefense: string | null
}

function lineColumns(t: typeof playerMatchStats | typeof opponentPlayerMatchStats) {
  return {
    goals: t.goals,
    assists: t.assists,
    plusMinus: t.plusMinus,
    shots: t.shots,
    hits: t.hits,
    interceptions: t.interceptions,
    blockedShots: t.blockedShots,
    takeaways: t.takeaways,
    giveaways: t.giveaways,
    faceoffWins: t.faceoffWins,
    faceoffLosses: t.faceoffLosses,
    penaltiesDrawn: t.penaltiesDrawn,
    pim: t.pim,
    position: t.position,
    toiSeconds: t.toiSeconds,
    passAttempts: t.passAttempts,
    passCompletions: t.passCompletions,
    possession: t.possession,
    ratingOffense: t.ratingOffense,
    ratingDefense: t.ratingDefense,
  }
}

/** A stored line as the rules' input. The ratings are `numeric` (text from the driver): numbers here, null stays null. */
function toLine(r: LineRow, won: boolean): SkaterLine {
  return {
    goals: r.goals,
    assists: r.assists,
    plusMinus: r.plusMinus,
    shots: r.shots,
    hits: r.hits,
    interceptions: r.interceptions,
    blockedShots: r.blockedShots,
    takeaways: r.takeaways,
    giveaways: r.giveaways,
    faceoffWins: r.faceoffWins,
    faceoffLosses: r.faceoffLosses,
    penaltiesDrawn: r.penaltiesDrawn,
    pim: r.pim,
    position: r.position,
    toiSeconds: r.toiSeconds,
    passAttempts: r.passAttempts,
    passCompletions: r.passCompletions,
    possession: r.possession,
    ratingOffense: num(r.ratingOffense),
    ratingDefense: num(r.ratingDefense),
    won,
  }
}

// ─── Versions ────────────────────────────────────────────────────────────────────

function versionOf(r: {
  id: number
  gameTitleId: number
  recipe: SkillRecipe
  reference: ReferenceGroup
}): SkillVersion {
  return { id: r.id, gameTitleId: r.gameTitleId, recipe: r.recipe, reference: r.reference }
}

/**
 * The title's own active version, else the active one of the nearest EARLIER title by
 * `release_order`. A version that is not active is never returned. A title with no
 * `release_order` has no earlier title.
 */
export async function getSkillVersionFor(
  gameTitleId: number,
  conn: SkillDb = db,
): Promise<SkillVersion | null> {
  const columns = {
    id: skillVersions.id,
    gameTitleId: skillVersions.gameTitleId,
    recipe: skillVersions.recipe,
    reference: skillVersions.reference,
  }
  const [own] = await conn
    .select(columns)
    .from(skillVersions)
    .where(and(eq(skillVersions.gameTitleId, gameTitleId), eq(skillVersions.isActive, true)))
    .limit(1)
  if (own !== undefined) return versionOf(own)

  const [title] = await conn
    .select({ releaseOrder: gameTitles.releaseOrder })
    .from(gameTitles)
    .where(eq(gameTitles.id, gameTitleId))
  const order = title?.releaseOrder
  if (order === undefined || order === null) return null

  const [earlier] = await conn
    .select(columns)
    .from(skillVersions)
    .innerJoin(gameTitles, eq(gameTitles.id, skillVersions.gameTitleId))
    .where(and(eq(skillVersions.isActive, true), lt(gameTitles.releaseOrder, order)))
    .orderBy(desc(gameTitles.releaseOrder))
    .limit(1)
  return earlier === undefined ? null : versionOf(earlier)
}

/**
 * One version by id, active or not. The tool reads a new version back after it made it: jsonb does not
 * keep the order of the keys, and the order of the weights changes the last digit of a sum, so every
 * score must be computed from the stored copy.
 */
export async function getSkillVersionById(
  versionId: number,
  conn: SkillDb = db,
): Promise<SkillVersion | null> {
  const [row] = await conn
    .select({
      id: skillVersions.id,
      gameTitleId: skillVersions.gameTitleId,
      recipe: skillVersions.recipe,
      reference: skillVersions.reference,
    })
    .from(skillVersions)
    .where(eq(skillVersions.id, versionId))
  return row === undefined ? null : versionOf(row)
}

/** A new version, not active yet. Returns its id. */
export async function createSkillVersion(
  gameTitleId: number,
  recipe: SkillRecipe,
  reference: ReferenceGroup,
  conn: SkillDb = db,
): Promise<number> {
  const [row] = await conn
    .insert(skillVersions)
    .values({ gameTitleId, recipeKey: recipe.key, recipe, reference, isActive: false })
    .returning({ id: skillVersions.id })
  if (row === undefined) throw new Error('skill: could not create the version')
  return row.id
}

/** Makes the version the title's active one; the title's old one becomes inactive. One transaction. */
export async function activateSkillVersion(versionId: number, conn: SkillDb = db): Promise<void> {
  await conn.transaction(async (tx) => {
    const [v] = await tx
      .select({ gameTitleId: skillVersions.gameTitleId })
      .from(skillVersions)
      .where(eq(skillVersions.id, versionId))
    if (v === undefined) throw new Error(`skill: version ${String(versionId)} does not exist`)
    await tx
      .update(skillVersions)
      .set({ isActive: false })
      .where(
        and(
          eq(skillVersions.gameTitleId, v.gameTitleId),
          eq(skillVersions.isActive, true),
          ne(skillVersions.id, versionId),
        ),
      )
    await tx.update(skillVersions).set({ isActive: true }).where(eq(skillVersions.id, versionId))
  })
}

// ─── Skater lines ────────────────────────────────────────────────────────────────

/** The game: only a finished 6s game (not a 3s game, not a DNF) gives a row. */
export function matchHeaderQuery(conn: SkillDb, matchId: number) {
  return conn
    .select({
      gameTitleId: matches.gameTitleId,
      playedAt: matches.playedAt,
      scoreFor: matches.scoreFor,
      scoreAgainst: matches.scoreAgainst,
    })
    .from(matches)
    .where(and(eq(matches.id, matchId), eq(matches.gameMode, '6s'), ne(matches.result, 'DNF')))
}

/** Our skater lines of one game: no goalie, no AI goalie, no DNF line of ours. */
export function ourLinesQuery(conn: SkillDb, matchId: number) {
  const p = alias(players, 'p')
  return conn
    .select({ playerId: playerMatchStats.playerId, ...lineColumns(playerMatchStats) })
    .from(playerMatchStats)
    .innerJoin(p, eq(p.id, playerMatchStats.playerId))
    .where(
      and(
        eq(playerMatchStats.matchId, matchId),
        eq(playerMatchStats.isGoalie, false),
        isNull(p.aiGoalieSide),
        eq(playerMatchStats.playerDnf, false),
      ),
    )
    .orderBy(asc(playerMatchStats.id))
}

/** The other team's skater lines of one game (drop-ins too; an opponent's DNF line stays, as in the lab). */
export function opponentLinesQuery(conn: SkillDb, matchId: number) {
  return conn
    .select({
      eaPlayerId: opponentPlayerMatchStats.eaPlayerId,
      ...lineColumns(opponentPlayerMatchStats),
    })
    .from(opponentPlayerMatchStats)
    .where(
      and(
        eq(opponentPlayerMatchStats.matchId, matchId),
        eq(opponentPlayerMatchStats.isGoalie, false),
      ),
    )
    .orderBy(asc(opponentPlayerMatchStats.id))
}

/** Both teams' skater lines of one finished 6s game. null for a 3s game, a DNF or an unknown game. */
export async function getMatchSkaters(
  matchId: number,
  conn: SkillDb = db,
): Promise<MatchSkaters | null> {
  const [m] = await matchHeaderQuery(conn, matchId)
  if (m === undefined) return null
  const ours = await ourLinesQuery(conn, matchId)
  const theirs = await opponentLinesQuery(conn, matchId)
  const weWon = m.scoreFor > m.scoreAgainst
  const theyWon = m.scoreAgainst > m.scoreFor
  return {
    gameTitleId: m.gameTitleId,
    playedAt: m.playedAt,
    us: ours.map((r) => ({ playerId: r.playerId, ...toLine(r, weWon) })),
    opp: theirs.map((r) => ({ eaPlayerId: r.eaPlayerId, ...toLine(r, theyWon) })),
  }
}

/** Our lines of every finished 6s game of a title, with the "counts in the Overall" flag. */
export function titleOurLinesQuery(conn: SkillDb, gameTitleId: number) {
  const p = alias(players, 'p')
  return conn
    .select({
      matchId: matches.id,
      playedAt: matches.playedAt,
      scoreFor: matches.scoreFor,
      scoreAgainst: matches.scoreAgainst,
      playerId: playerMatchStats.playerId,
      counts: sql<boolean>`${countsInOverallSql(p.id, matches.id)}`,
      ...lineColumns(playerMatchStats),
    })
    .from(playerMatchStats)
    .innerJoin(matches, eq(matches.id, playerMatchStats.matchId))
    .innerJoin(p, eq(p.id, playerMatchStats.playerId))
    .where(
      and(
        eq(matches.gameTitleId, gameTitleId),
        eq(matches.gameMode, '6s'),
        ne(matches.result, 'DNF'),
        eq(playerMatchStats.isGoalie, false),
        isNull(p.aiGoalieSide),
        eq(playerMatchStats.playerDnf, false),
      ),
    )
    .orderBy(asc(matches.playedAt), asc(matches.id), asc(playerMatchStats.id))
}

export function titleOpponentLinesQuery(conn: SkillDb, gameTitleId: number) {
  return conn
    .select({
      matchId: matches.id,
      playedAt: matches.playedAt,
      scoreFor: matches.scoreFor,
      scoreAgainst: matches.scoreAgainst,
      eaPlayerId: opponentPlayerMatchStats.eaPlayerId,
      ...lineColumns(opponentPlayerMatchStats),
    })
    .from(opponentPlayerMatchStats)
    .innerJoin(matches, eq(matches.id, opponentPlayerMatchStats.matchId))
    .where(
      and(
        eq(matches.gameTitleId, gameTitleId),
        eq(matches.gameMode, '6s'),
        ne(matches.result, 'DNF'),
        eq(opponentPlayerMatchStats.isGoalie, false),
      ),
    )
    .orderBy(asc(matches.playedAt), asc(matches.id), asc(opponentPlayerMatchStats.id))
}

/**
 * Every skater line of the finished 6s games of a title, oldest game first (our lines, then the
 * opponents', of one game). Reads no skill table, so it also works before migration 0097.
 */
export async function listTitleSkaters(
  gameTitleId: number,
  conn: SkillDb = db,
): Promise<TitleSkater[]> {
  const ours = await titleOurLinesQuery(conn, gameTitleId)
  const theirs = await titleOpponentLinesQuery(conn, gameTitleId)
  const all: { at: number; skater: TitleSkater }[] = [
    ...ours.map((r) => ({
      at: r.playedAt.getTime(),
      skater: {
        matchId: r.matchId,
        playedAt: r.playedAt,
        side: 'us' as const,
        playerId: r.playerId,
        eaPlayerId: null,
        countsInOverall: r.counts,
        line: toLine(r, r.scoreFor > r.scoreAgainst),
      },
    })),
    ...theirs.map((r) => ({
      at: r.playedAt.getTime(),
      skater: {
        matchId: r.matchId,
        playedAt: r.playedAt,
        side: 'opp' as const,
        playerId: null,
        eaPlayerId: r.eaPlayerId,
        countsInOverall: false,
        line: toLine(r, r.scoreAgainst > r.scoreFor),
      },
    })),
  ]
  // Stable sort: the order inside one game (ours first) is kept.
  all.sort((a, b) => a.at - b.at || a.skater.matchId - b.skater.matchId)
  return all.map((x) => x.skater)
}

// ─── Game scores ─────────────────────────────────────────────────────────────────

/** Never write NaN or infinity: Postgres accepts both in `double precision`. */
function mustBeFinite(values: readonly number[], what: string): void {
  if (!values.every((v) => Number.isFinite(v))) {
    throw new Error(`skill: ${what} has a number that is not finite; nothing was written`)
  }
}

export function deleteGameScoresQuery(conn: SkillDb, versionId: number, matchId: number) {
  return conn
    .delete(skillGameScores)
    .where(and(eq(skillGameScores.versionId, versionId), eq(skillGameScores.matchId, matchId)))
}

/**
 * This version's saved Overalls of the title for this game and every LATER game ("later" means
 * `(played_at, id)` is greater or equal). The subquery names every outer column with its table.
 */
export function deleteLaterOverallsQuery(conn: SkillDb, versionId: number, matchId: number) {
  const o = sql.identifier('skill_overalls')
  const col = (name: string) => sql`${o}.${sql.identifier(name)}`
  return conn.delete(skillOveralls).where(
    and(
      eq(skillOveralls.versionId, versionId),
      sql`${col('after_match_id')} in (
        select lm.id
        from matches lm, matches pivot
        where pivot.id = ${matchId}
          and lm.game_title_id = pivot.game_title_id
          and ${col('game_title_id')} = lm.game_title_id
          and (lm.played_at, lm.id) >= (pivot.played_at, pivot.id)
      )`,
    ),
  )
}

/**
 * Replaces the score rows of one game under one version, and deletes this version's saved
 * Overalls for this game and every later game of the title (they are rebuilt from the scores).
 * One transaction. Throws, and writes nothing, when a number is not finite.
 */
export async function replaceGameScores(
  versionId: number,
  matchId: number,
  rows: NewSkillGameScore[],
  conn: SkillDb = db,
): Promise<void> {
  for (const r of rows) {
    mustBeFinite(
      [r.offence, r.defence, r.possession, r.gameScore, ...Object.values(r.ingredients)],
      `a score row of match ${String(matchId)}`,
    )
  }
  await conn.transaction(async (tx) => {
    await deleteGameScoresQuery(tx, versionId, matchId)
    if (rows.length > 0) {
      await tx.insert(skillGameScores).values(
        rows.map((r) => ({
          versionId,
          matchId,
          side: r.side,
          playerId: r.side === 'us' ? r.playerId : null,
          eaPlayerId: r.side === 'opp' ? r.eaPlayerId : null,
          positionGroup: r.positionGroup,
          offence: r.offence,
          defence: r.defence,
          possession: r.possession,
          ingredients: r.ingredients,
          gameScore: r.gameScore,
        })),
      )
    }
    await deleteLaterOverallsQuery(tx, versionId, matchId)
  })
}

// ─── Overalls ────────────────────────────────────────────────────────────────────

/** Games of the title with score rows under this version but no saved Overall yet, oldest first. */
export function gamesWithoutOverallQuery(conn: SkillDb, versionId: number, gameTitleId: number) {
  const m = sql.identifier('matches')
  const mid = sql`${m}.${sql.identifier('id')}`
  return conn
    .select({ id: matches.id })
    .from(matches)
    .where(
      and(
        eq(matches.gameTitleId, gameTitleId),
        sql`exists (select 1 from skill_game_scores sg where sg.version_id = ${versionId} and sg.match_id = ${mid})`,
        sql`not exists (select 1 from skill_overalls so where so.version_id = ${versionId} and so.after_match_id = ${mid})`,
      ),
    )
    .orderBy(asc(matches.playedAt), asc(matches.id))
}

export async function listGamesWithoutOverall(
  versionId: number,
  gameTitleId: number,
  conn: SkillDb = db,
): Promise<number[]> {
  const rows = await gamesWithoutOverallQuery(conn, versionId, gameTitleId)
  return rows.map((r) => r.id)
}

/**
 * The rule of a counted game (a scored line of ours under this version, a member, a finished 6s game,
 * no DNF, not left out), for the alias `p` of `players`. `until` (a condition on the game) goes in
 * before the member rule, so the SQL of `countedGamesQuery` stays as it was.
 */
function countedWhere(
  p: ReturnType<typeof alias<typeof players, 'p'>>,
  versionId: number,
  gameTitleId: number,
  until: SQL | null,
): SQL | undefined {
  return and(
    eq(skillGameScores.versionId, versionId),
    eq(skillGameScores.side, 'us'),
    isNotNull(skillGameScores.playerId),
    eq(matches.gameTitleId, gameTitleId),
    eq(matches.gameMode, '6s'),
    ne(matches.result, 'DNF'),
    eq(playerMatchStats.playerDnf, false),
    ...(until === null ? [] : [until]),
    countsInOverallSql(p.id, matches.id),
  )
}

const countedColumns = {
  playerId: skillGameScores.playerId,
  matchId: skillGameScores.matchId,
  position: skillGameScores.positionGroup,
  offence: skillGameScores.offence,
  defence: skillGameScores.defence,
  possession: skillGameScores.possession,
}

/**
 * Our scored lines that count in the Overall, up to and including `untilMatchId`, oldest first
 * (`played_at`, then match id). The same rule as `listTitleSkaters`: a member, no DNF, not left out.
 */
export function countedGamesQuery(
  conn: SkillDb,
  versionId: number,
  gameTitleId: number,
  untilMatchId: number,
) {
  const p = alias(players, 'p')
  return conn
    .select(countedColumns)
    .from(skillGameScores)
    .innerJoin(matches, eq(matches.id, skillGameScores.matchId))
    .innerJoin(p, eq(p.id, skillGameScores.playerId))
    .innerJoin(
      playerMatchStats,
      and(
        eq(playerMatchStats.matchId, skillGameScores.matchId),
        eq(playerMatchStats.playerId, skillGameScores.playerId),
      ),
    )
    .where(
      countedWhere(
        p,
        versionId,
        gameTitleId,
        sql`(${matches.playedAt}, ${matches.id}) <= (select u.played_at, u.id from matches u where u.id = ${untilMatchId})`,
      ),
    )
    .orderBy(asc(matches.playedAt), asc(matches.id), asc(skillGameScores.playerId))
}

export async function listSkillCountedGames(
  versionId: number,
  gameTitleId: number,
  untilMatchId: number,
  conn: SkillDb = db,
): Promise<CountedGame[]> {
  const rows = await countedGamesQuery(conn, versionId, gameTitleId, untilMatchId)
  return rows.flatMap((r) =>
    r.playerId === null
      ? []
      : [
          {
            playerId: r.playerId,
            matchId: r.matchId,
            position: r.position,
            offence: r.offence,
            defence: r.defence,
            possession: r.possession,
          },
        ],
  )
}

/**
 * Saves every player's Overall after one game: one `main` row and one row per position the player
 * has played. Under the minimum number of games the row keeps `games` and has no numbers. Replaces
 * any rows already saved for this version and game, so a repeated run gives the same rows.
 * Throws, and writes nothing, when a number is not finite.
 */
export async function insertOveralls(
  versionId: number,
  gameTitleId: number,
  afterMatchId: number,
  overalls: PlayerOverall[],
  conn: SkillDb = db,
): Promise<void> {
  const rows: (typeof skillOveralls.$inferInsert)[] = []
  const push = (
    playerId: number,
    scope: SkillScope,
    games: number,
    n: { overall: number; offence: number; defence: number; possession: number } | null,
    rank: number | null,
  ) => {
    if (n !== null) {
      mustBeFinite(
        [n.overall, n.offence, n.defence, n.possession],
        `the Overall of player ${String(playerId)}`,
      )
    }
    rows.push({
      versionId,
      gameTitleId,
      afterMatchId,
      playerId,
      scope,
      games,
      overall: n?.overall ?? null,
      offence: n?.offence ?? null,
      defence: n?.defence ?? null,
      possession: n?.possession ?? null,
      rank: n === null ? null : rank,
    })
  }
  for (const o of overalls) {
    push(o.playerId, 'main', o.games, o.main, o.rank)
    for (const pos of o.positions) push(o.playerId, pos.position, pos.games, pos.numbers, null)
  }
  await conn.transaction(async (tx) => {
    await tx
      .delete(skillOveralls)
      .where(
        and(
          eq(skillOveralls.versionId, versionId),
          eq(skillOveralls.gameTitleId, gameTitleId),
          eq(skillOveralls.afterMatchId, afterMatchId),
        ),
      )
    for (let i = 0; i < rows.length; i += 500) {
      await tx.insert(skillOveralls).values(rows.slice(i, i + 500))
    }
  })
}

/** Gamertags by player id, for a printed ranking. */
export async function listPlayerGamertags(
  playerIds: readonly number[],
  conn: SkillDb = db,
): Promise<Map<number, string>> {
  if (playerIds.length === 0) return new Map()
  const rows = await conn
    .select({ id: players.id, gamertag: players.gamertag })
    .from(players)
    .where(
      sql`${players.id} in (${sql.join(
        playerIds.map((id) => sql`${id}`),
        sql`, `,
      )})`,
    )
  return new Map(rows.map((r) => [r.id, r.gamertag]))
}

// ─── Profiles (migration 0098; task skill-profiles) ──────────────────────────────

/**
 * Every counted game of the title under this version (the rule of `countedGamesQuery`, all games),
 * with its capped steps and its date, oldest first.
 */
export function profileGamesQuery(conn: SkillDb, versionId: number, gameTitleId: number) {
  const p = alias(players, 'p')
  return conn
    .select({
      ...countedColumns,
      ingredients: skillGameScores.ingredients,
      playedAt: matches.playedAt,
    })
    .from(skillGameScores)
    .innerJoin(matches, eq(matches.id, skillGameScores.matchId))
    .innerJoin(p, eq(p.id, skillGameScores.playerId))
    .innerJoin(
      playerMatchStats,
      and(
        eq(playerMatchStats.matchId, skillGameScores.matchId),
        eq(playerMatchStats.playerId, skillGameScores.playerId),
      ),
    )
    .where(countedWhere(p, versionId, gameTitleId, null))
    .orderBy(asc(matches.playedAt), asc(matches.id), asc(skillGameScores.playerId))
}

export async function listProfileGames(
  versionId: number,
  gameTitleId: number,
  conn: SkillDb = db,
): Promise<ProfileGame[]> {
  const rows = await profileGamesQuery(conn, versionId, gameTitleId)
  return rows.flatMap((r) =>
    r.playerId === null
      ? []
      : [
          {
            playerId: r.playerId,
            matchId: r.matchId,
            position: r.position,
            offence: r.offence,
            defence: r.defence,
            possession: r.possession,
            playedAt: r.playedAt,
            // Written by gameParts with every ingredient; a missing one stays missing (NaN later, refused).
            ingredients: r.ingredients as Record<Ingredient, number>,
          },
        ],
  )
}

export function countProfilesQuery(conn: SkillDb, versionId: number, gameTitleId: number) {
  return conn
    .select({ n: sql<number>`count(*)::int` })
    .from(skillProfiles)
    .where(and(eq(skillProfiles.versionId, versionId), eq(skillProfiles.gameTitleId, gameTitleId)))
}

/** The number of profile rows of this version and title (0: none written yet). */
export async function countProfiles(
  versionId: number,
  gameTitleId: number,
  conn: SkillDb = db,
): Promise<number> {
  const [row] = await countProfilesQuery(conn, versionId, gameTitleId)
  return row?.n ?? 0
}

/**
 * Replaces every profile of this version and title with `profiles`, in one transaction (an empty
 * list leaves none). Throws, and writes nothing, when any number in a profile is NaN or infinite.
 */
export async function replaceProfiles(
  versionId: number,
  gameTitleId: number,
  afterMatchId: number,
  profiles: readonly PlayerProfile[],
  conn: SkillDb = db,
): Promise<void> {
  for (const p of profiles) {
    const bad = findNonFinite({ games: p.games, detail: p.detail })
    if (bad !== null) {
      throw new Error(
        `skill: the profile of player ${String(p.playerId)} has a number that is not finite (${bad}); nothing was written`,
      )
    }
  }
  await conn.transaction(async (tx) => {
    await tx
      .delete(skillProfiles)
      .where(
        and(eq(skillProfiles.versionId, versionId), eq(skillProfiles.gameTitleId, gameTitleId)),
      )
    const rows = profiles.map((p) => ({
      versionId,
      gameTitleId,
      playerId: p.playerId,
      afterMatchId,
      games: p.games,
      detail: p.detail,
    }))
    for (let i = 0; i < rows.length; i += 500) {
      await tx.insert(skillProfiles).values(rows.slice(i, i + 500))
    }
  })
}

export interface TitleProfile {
  playerId: number
  gamertag: string
  games: number
  detail: SkillProfileDetail
}

export function titleProfilesQuery(conn: SkillDb, versionId: number, gameTitleId: number) {
  return conn
    .select({
      playerId: skillProfiles.playerId,
      gamertag: players.gamertag,
      games: skillProfiles.games,
      detail: skillProfiles.detail,
    })
    .from(skillProfiles)
    .innerJoin(players, eq(players.id, skillProfiles.playerId))
    .where(and(eq(skillProfiles.versionId, versionId), eq(skillProfiles.gameTitleId, gameTitleId)))
    .orderBy(asc(skillProfiles.playerId))
}

/**
 * The stored profiles of one title, under the version the worker scores it with (`getSkillVersionFor`,
 * with its fall-back to the earlier title's version). No version: [].
 */
export async function getTitleProfiles(
  gameTitleId: number,
  conn: SkillDb = db,
): Promise<TitleProfile[]> {
  const version = await getSkillVersionFor(gameTitleId, conn)
  if (version === null) return []
  return titleProfilesQuery(conn, version.id, gameTitleId)
}
