import { and, asc, eq, sql } from 'drizzle-orm'
import { PgDialect } from 'drizzle-orm/pg-core'
import { db } from '../client.js'
import { clubSeasons, gameTitles, playerContracts } from '../schema/index.js'
import type { ContractAiSide, ContractType } from '../schema/index.js'

/**
 * Pretend contracts v2 (task contracts-v2, migration 0089): the club season calendar, the stat
 * history the size rule reads, and the backfill write. Read-only helpers come first; the writes
 * are the GM's actions and the Lead-approved backfill.
 */

// ─── Club seasons ───────────────────────────────────────────────────────────────────────────

/** One season of the calendar with its title. */
export interface ClubSeasonRow {
  id: number
  gameTitleId: number
  titleName: string
  /** `game_titles.release_order`. */
  titleOrder: number
  number: number
  startsAt: Date
  endsAt: Date | null
  estimated: boolean
}

/** Every season, oldest first (title order, then number). Titles with no release order are left out. */
export async function listClubSeasons(): Promise<ClubSeasonRow[]> {
  const rows = await db
    .select({
      id: clubSeasons.id,
      gameTitleId: clubSeasons.gameTitleId,
      titleName: gameTitles.name,
      titleOrder: gameTitles.releaseOrder,
      number: clubSeasons.number,
      startsAt: clubSeasons.startsAt,
      endsAt: clubSeasons.endsAt,
      estimated: clubSeasons.estimated,
    })
    .from(clubSeasons)
    .innerJoin(gameTitles, eq(gameTitles.id, clubSeasons.gameTitleId))
    .orderBy(asc(gameTitles.releaseOrder), asc(clubSeasons.number))
  return rows.flatMap((r) => (r.titleOrder === null ? [] : [{ ...r, titleOrder: r.titleOrder }]))
}

export type SeasonWriteResult =
  | { ok: true; id: number }
  | { ok: false; code: 'no_season' | 'bad_date' | 'bad_number' }

/** Set (or clear, with null) the end of a season. The end must be after its start. */
export async function setClubSeasonEnd(args: {
  seasonId: number
  endsAt: Date | null
}): Promise<SeasonWriteResult> {
  const [row] = await db
    .select({ startsAt: clubSeasons.startsAt })
    .from(clubSeasons)
    .where(eq(clubSeasons.id, args.seasonId))
  if (row === undefined) return { ok: false, code: 'no_season' }
  if (args.endsAt !== null && args.endsAt.getTime() <= row.startsAt.getTime()) {
    return { ok: false, code: 'bad_date' }
  }
  await db.update(clubSeasons).set({ endsAt: args.endsAt }).where(eq(clubSeasons.id, args.seasonId))
  return { ok: true, id: args.seasonId }
}

/**
 * Start the next season of a title: number = the title's highest number + 1 (at most 9), starting
 * at `startsAt`. The running season's end is set to `startsAt` when it has none or is later.
 */
export async function startNextClubSeason(args: {
  gameTitleId: number
  startsAt: Date
}): Promise<SeasonWriteResult> {
  return db.transaction(async (tx) => {
    const rows = await tx
      .select()
      .from(clubSeasons)
      .where(eq(clubSeasons.gameTitleId, args.gameTitleId))
      .orderBy(asc(clubSeasons.number))
    const last = rows[rows.length - 1]
    const number = last === undefined ? 1 : last.number + 1
    if (number > 9) return { ok: false, code: 'bad_number' } as const
    if (last !== undefined && args.startsAt.getTime() <= last.startsAt.getTime()) {
      return { ok: false, code: 'bad_date' } as const
    }
    if (last !== undefined && (last.endsAt === null || last.endsAt > args.startsAt)) {
      await tx.update(clubSeasons).set({ endsAt: args.startsAt }).where(eq(clubSeasons.id, last.id))
    }
    const [row] = await tx
      .insert(clubSeasons)
      .values({ gameTitleId: args.gameTitleId, number, startsAt: args.startsAt, estimated: false })
      .returning({ id: clubSeasons.id })
    if (row === undefined) throw new Error('club_seasons insert returned no row')
    return { ok: true, id: row.id } as const
  })
}

// ─── Stat history ───────────────────────────────────────────────────────────────────────────

/**
 * One (player, title, source) line of a player's known stat history. Sources: `ea` (EA member
 * season totals, NHL 26 on), `archive` (the reviewed member archive, NHL 22 to 25), `games` (our
 * stored games). The web merges them: EA wins, then the archive, then stored games.
 */
export interface ContractHistoryRow {
  playerId: number
  /** `game_titles.release_order`. */
  titleOrder: number
  source: 'ea' | 'archive' | 'games'
  skaterGp: number
  points: number
  goalieGp: number
  goalieWins: number | null
  /** Save percentage on a 0 to 100 scale, or null. */
  savePct: number | null
  /** EA favorite position of the title (EA rows only); null for the archive and stored games. */
  position: string | null
}

// A type alias: `db.execute<T>` needs T to fit `Record<string, unknown>`.
// eslint-disable-next-line @typescript-eslint/consistent-type-definitions
type RawHistory = {
  player_id: number | string
  title_order: number | string
  source: 'ea' | 'archive' | 'games'
  sk_gp: number | string | null
  points: number | string | null
  gl_gp: number | string | null
  gl_wins: number | string | null
  sv_pct: number | string | null
  pos?: string | null
}

/**
 * The read-only SQL behind the history (no parameters, so it can also be run as plain text
 * through psql for evidence). One row per (player, title, source).
 */
export function contractHistoryQuery() {
  return sql`select t.player_id, t.title_order, t.source, t.sk_gp, t.points, t.gl_gp, t.gl_wins, t.sv_pct, t.pos
    from (
      select e.player_id, gt.release_order as title_order, 'ea' as source,
        e.skater_gp as sk_gp, e.points as points, e.goalie_gp as gl_gp,
        e.goalie_wins as gl_wins, e.goalie_save_pct as sv_pct,
        e.favorite_position as pos
      from ea_member_season_stats e
      join game_titles gt on gt.id = e.game_title_id
      union all
      select h.player_id, gt.release_order, 'archive',
        coalesce(sum(h.skater_gp) filter (where h.role_group = 'skater'), 0),
        coalesce(sum(h.points) filter (where h.role_group = 'skater'), 0),
        coalesce(sum(h.goalie_gp) filter (where h.role_group = 'skater'), 0),
        null,
        max(h.save_pct) filter (where h.role_group = 'goalie'),
        null
      from historical_club_member_season_stats h
      join game_titles gt on gt.id = h.game_title_id
      where h.player_id is not null and h.review_status <> 'rejected'
      group by h.player_id, gt.release_order
      union all
      select pms.player_id, gt.release_order, 'games',
        count(*) filter (where not pms.is_goalie),
        coalesce(sum(pms.goals + pms.assists) filter (where not pms.is_goalie), 0),
        count(*) filter (where pms.is_goalie),
        count(*) filter (where pms.is_goalie and m.result = 'WIN'),
        case when coalesce(sum(pms.shots_against) filter (where pms.is_goalie), 0) > 0
          then round(100.0 * sum(pms.saves) filter (where pms.is_goalie)
            / sum(pms.shots_against) filter (where pms.is_goalie), 2) end,
        null
      from player_match_stats pms
      join matches m on m.id = pms.match_id
      join game_titles gt on gt.id = m.game_title_id
      group by pms.player_id, gt.release_order
    ) t
    where t.title_order is not null
    order by t.player_id, t.title_order, t.source`
}

/** The history SQL as plain text (it has no parameters), for a read-only psql run. */
export function contractHistorySqlText(): string {
  return new PgDialect().sqlToQuery(contractHistoryQuery()).sql
}

const num = (v: number | string | null): number => (v === null ? 0 : Number(v))

export function contractHistoryFromRow(r: RawHistory): ContractHistoryRow {
  return {
    playerId: Number(r.player_id),
    titleOrder: Number(r.title_order),
    source: r.source,
    skaterGp: num(r.sk_gp),
    points: num(r.points),
    goalieGp: num(r.gl_gp),
    goalieWins: r.gl_wins === null ? null : Number(r.gl_wins),
    savePct: r.sv_pct === null ? null : Number(r.sv_pct),
    position: r.pos ?? null,
  }
}

/** The stat history lines of every player (the web filters to the players it needs). */
export async function listContractHistory(): Promise<ContractHistoryRow[]> {
  const rows = await db.execute<RawHistory>(contractHistoryQuery())
  return rows.map(contractHistoryFromRow)
}

/** `player_profiles.preferred_position` of players (the fallback when no title says a position). */
export async function listPlayerPreferredPositions(): Promise<Map<number, string>> {
  const rows = await db.execute<{ player_id: number | string; preferred_position: string }>(
    sql`select pp.player_id, pp.preferred_position from player_profiles pp
      where pp.preferred_position is not null`,
  )
  return new Map(rows.map((r) => [Number(r.player_id), r.preferred_position]))
}

/** Jersey numbers of players (`player_profiles.jersey_number`), for the AI jersey rule. */
export async function listPlayerJerseys(
  playerIds: readonly number[],
): Promise<Map<number, number | null>> {
  if (playerIds.length === 0) return new Map()
  const rows = await db.execute<{
    player_id: number | string
    jersey_number: number | string | null
  }>(
    sql`select pp.player_id, pp.jersey_number from player_profiles pp
      where pp.player_id in (${sql.join(
        playerIds.map((id) => sql`${id}`),
        sql`, `,
      )})`,
  )
  return new Map(
    rows.map((r) => [
      Number(r.player_id),
      r.jersey_number === null ? null : Number(r.jersey_number),
    ]),
  )
}

// ─── Backfill write ─────────────────────────────────────────────────────────────────────────

/** One deal of the generated chain. The last deal of a player is `proposed`, the earlier ones `replaced`. */
export interface BackfillDeal {
  playerId: number | null
  aiName: string | null
  aiJersey: number | null
  aiSide: ContractAiSide | null
  aiPosition: string | null
  isAi: boolean
  contractType: ContractType
  capHit: number
  lengthYears: number
  signedTitleId: number
  signedSeasonId: number
  status: 'replaced' | 'proposed'
  why: string | null
  /** The in-depth explanation (0090), at most 4000 characters. */
  explanation: string | null
  /** History rows: when the deal was signed (its season's start) and when the next deal began. */
  approvedAt: Date | null
  replacedAt: Date | null
}

/**
 * Write the generated deals in ONE transaction, oldest deal of each owner first. Any open
 * proposal of the same owner becomes `replaced` first. Refuses (throws) when a row of this `batch`
 * exists already, so a second run changes nothing. Nothing becomes public: history rows are
 * `replaced`, the rest are `proposed`; the GM approves them on /admin/contracts.
 */
export async function writeContractBackfill(args: {
  batch: string
  deals: readonly BackfillDeal[]
  now: Date
}): Promise<{ written: number }> {
  return db.transaction(async (tx) => {
    const existing = await tx
      .select({ id: playerContracts.id })
      .from(playerContracts)
      .where(eq(playerContracts.batch, args.batch))
      .limit(1)
    if (existing.length > 0) throw new Error(`backfill batch "${args.batch}" was written already`)
    const owners = new Set<string>()
    for (const d of args.deals) {
      const key =
        d.playerId !== null ? `p${String(d.playerId)}` : `a${(d.aiName ?? '').toLowerCase()}`
      if (!owners.has(key)) {
        owners.add(key)
        const owner =
          d.playerId !== null
            ? eq(playerContracts.playerId, d.playerId)
            : sql`lower(${playerContracts.aiName}) = lower(${d.aiName})`
        await tx
          .update(playerContracts)
          .set({ status: 'replaced', replacedAt: args.now })
          .where(and(owner, eq(playerContracts.status, 'proposed')))
      }
      await tx.insert(playerContracts).values({
        playerId: d.playerId,
        aiName: d.aiName,
        aiJersey: d.aiJersey,
        aiSide: d.aiSide,
        aiPosition: d.aiPosition,
        isAi: d.isAi,
        contractType: d.contractType,
        capHit: d.capHit,
        lengthYears: d.lengthYears,
        signedTitleId: d.signedTitleId,
        signedSeasonId: d.signedSeasonId,
        status: d.status,
        proposedBy: 'site',
        why: d.why,
        explanation: d.explanation,
        batch: args.batch,
        createdAt: d.approvedAt ?? args.now,
        approvedAt: d.approvedAt,
        replacedAt: d.replacedAt,
      })
    }
    return { written: args.deals.length }
  })
}
