import { eq, sql, type SQL } from 'drizzle-orm'
import { db } from '../client.js'
import { discordNightPosts } from '../schema/index.js'
import { DISCORD_MAX_ATTEMPTS } from './discord-posts.js'
import { nightKeySql } from './news.js'

const MAX = sql.raw(String(DISCORD_MAX_ATTEMPTS))

/**
 * Night card posts (migration 0095). Read the rules in `schema/discord-night-posts.ts`: a pending row
 * is never picked again (no double post); a failed AUTO row is retried while attempts < 3; a failed
 * MANUAL row is final (the person types /recap again).
 */

export interface NightCandidate {
  /** The night key, YYYY-MM-DD. */
  night: string
  /** The end of the night's last game (any result, a DNF too), as ISO text: the clock of the night. */
  lastGameEndedAt: string
  /** The end of the night's last COUNTED game, ISO: what a card for this night would cover. */
  coversUntil: string
  /** The status of the night's news job (kind 'night', not a test), or null when it has none yet. */
  newsStatus: 'pending' | 'done' | 'failed' | 'skipped' | null
  /** A posted manual card already covers the night's last counted game. */
  manualCoversLastGame: boolean
}

/**
 * Nights the automatic card may still post: active title, at least one counted game (WIN, LOSS, OTL),
 * the last game ended after `since`, and no 'auto' row yet for the night's last counted game
 * (`covers_until`) or a failed one under the cap. A pending, posted or skipped auto row of that game is
 * never returned. A night that got an early card and then more games comes back (the new last game has
 * no row). Every table is aliased, so no column is unqualified
 * (the correlated subqueries name their own aliases).
 */
export function discordNightCandidatesSql(args: { since: Date }): SQL {
  return sql`
    select to_char(n.night, 'YYYY-MM-DD') as night,
      n.last_end as last_game_ended_at,
      n.last_counted_end as covers_until,
      (select j.status from news_jobs j
        where j.kind = 'night' and j.job_key = to_char(n.night, 'YYYY-MM-DD') and not j.is_test
        limit 1) as news_status,
      exists (
        select 1 from discord_night_posts mp
        where mp.kind = 'manual' and mp.status = 'posted' and mp.night = n.night
          and mp.covers_until >= n.last_counted_end
      ) as manual_covers
    from (
      select ${nightKeySql('m')} as night, max(m.played_at) as last_end,
        max(m.played_at) filter (where m.result <> 'DNF') as last_counted_end
      from matches m
      join game_titles g on g.id = m.game_title_id and g.is_active
      group by 1
      having max(m.played_at) > ${args.since.toISOString()}::timestamptz
        and count(*) filter (where m.result <> 'DNF') > 0
    ) n
    left join discord_night_posts a
      on a.kind = 'auto' and a.night = n.night and a.covers_until = n.last_counted_end
    where a.id is null or (a.status = 'failed' and a.attempts < ${MAX})
    order by n.night`
}

export async function listNightCandidates(args: { since: Date }): Promise<NightCandidate[]> {
  const rows = await db.execute<{
    night: string
    last_game_ended_at: Date | string
    covers_until: Date | string
    news_status: NightCandidate['newsStatus']
    manual_covers: boolean
  }>(discordNightCandidatesSql(args))
  return rows.map((r) => ({
    night: String(r.night),
    lastGameEndedAt: new Date(r.last_game_ended_at).toISOString(),
    coversUntil: new Date(r.covers_until).toISOString(),
    newsStatus: r.news_status,
    manualCoversLastGame: r.manual_covers === true,
  }))
}

/**
 * Take an automatic card for the night up to `coversUntil` (the end of its last counted game): insert
 * a pending row, or flip a failed row under the cap back to pending. No row back (⇒ the id is null)
 * when that card is pending, posted, skipped or out of attempts. Raw SQL, so the existing-row columns
 * are explicitly qualified.
 */
export function claimNightAutoSql(night: string, coversUntil: string): SQL {
  return sql`
    insert into discord_night_posts (night, kind, status, attempts, covers_until)
    values (${night}::date, 'auto', 'pending', 1, ${coversUntil}::timestamptz)
    on conflict (night, covers_until) where kind = 'auto' do update
      set status = 'pending', attempts = discord_night_posts.attempts + 1, updated_at = now()
      where discord_night_posts.status = 'failed' and discord_night_posts.attempts < ${MAX}
    returning id`
}

export async function claimNightAuto(night: string, coversUntil: string): Promise<number | null> {
  const rows = await db.execute<{ id: string | number }>(claimNightAutoSql(night, coversUntil))
  return rows[0] === undefined ? null : Number(rows[0].id)
}

/**
 * Write a manual request. The partial unique index allows one manual row in 'requested' or 'pending':
 * a second request inserts nothing (⇒ null).
 */
export function requestManualNightSql(night: string, requestedBy: string): SQL {
  return sql`
    insert into discord_night_posts (night, kind, status, attempts, requested_by)
    values (${night}::date, 'manual', 'requested', 0, ${requestedBy})
    on conflict (kind) where kind = 'manual' and status in ('requested', 'pending') do nothing
    returning id`
}

export async function requestManualNight(
  night: string,
  requestedBy: string,
): Promise<number | null> {
  const rows = await db.execute<{ id: string | number }>(requestManualNightSql(night, requestedBy))
  return rows[0] === undefined ? null : Number(rows[0].id)
}

export interface RequestedNightPost {
  id: number
  night: string
  requestedBy: string | null
}

/** Manual cards that wait for the discord service, oldest first. */
export function listRequestedNightPostsSql(): SQL {
  return sql`
    select p.id, to_char(p.night, 'YYYY-MM-DD') as night, p.requested_by
    from discord_night_posts p
    where p.kind = 'manual' and p.status = 'requested'
    order by p.id`
}

export async function listRequestedNightPosts(): Promise<RequestedNightPost[]> {
  const rows = await db.execute<{
    id: string | number
    night: string
    requested_by: string | null
  }>(listRequestedNightPostsSql())
  return rows.map((r) => ({
    id: Number(r.id),
    night: String(r.night),
    requestedBy: r.requested_by,
  }))
}

/**
 * Take a manual card: only a 'requested' row flips to pending (a second claim gets nothing). The row
 * now records the end of the last counted game the card covers.
 */
export function claimManualNightSql(id: number, coversUntil: string): SQL {
  return sql`
    update discord_night_posts
      set status = 'pending', attempts = discord_night_posts.attempts + 1, updated_at = now(),
        covers_until = ${coversUntil}::timestamptz
      where discord_night_posts.id = ${id} and discord_night_posts.status = 'requested'
    returning id`
}

export async function claimManualNight(id: number, coversUntil: string): Promise<boolean> {
  const rows = await db.execute(claimManualNightSql(id, coversUntil))
  return rows.length > 0
}

export interface SupersededNightCard {
  id: number
  messageId: string
}

/**
 * The older AUTO cards of a night that a card covering up to `coversUntil` replaces: posted, with a
 * message id, covering an earlier game, not deleted yet. Manual cards are never listed: they are
 * never deleted.
 */
export function listSupersededAutoCardsSql(night: string, coversUntil: string): SQL {
  return sql`
    select p.id, p.discord_message_id
    from discord_night_posts p
    where p.kind = 'auto' and p.status = 'posted' and p.night = ${night}::date
      and p.covers_until < ${coversUntil}::timestamptz
      and p.deleted_at is null and p.discord_message_id is not null
    order by p.id`
}

export async function listSupersededAutoCards(
  night: string,
  coversUntil: string,
): Promise<SupersededNightCard[]> {
  const rows = await db.execute<{ id: string | number; discord_message_id: string }>(
    listSupersededAutoCardsSql(night, coversUntil),
  )
  return rows.map((r) => ({ id: Number(r.id), messageId: String(r.discord_message_id) }))
}

/** An auto card that was deleted from Discord (it is never listed as superseded again). */
export async function markNightPostDeleted(id: number): Promise<void> {
  await db
    .update(discordNightPosts)
    .set({ deletedAt: sql`now()`, updatedAt: sql`now()` })
    .where(eq(discordNightPosts.id, id))
}

export async function markNightPostPosted(id: number, messageId: string | null): Promise<void> {
  await db
    .update(discordNightPosts)
    .set({
      status: 'posted',
      discordMessageId: messageId,
      lastError: null,
      postedAt: sql`now()`,
      updatedAt: sql`now()`,
    })
    .where(eq(discordNightPosts.id, id))
}

export async function markNightPostFailed(id: number, error: string): Promise<void> {
  await db
    .update(discordNightPosts)
    .set({ status: 'failed', lastError: error.slice(0, 500), updatedAt: sql`now()` })
    .where(eq(discordNightPosts.id, id))
}

export async function markNightPostSkipped(id: number, reason: string): Promise<void> {
  await db
    .update(discordNightPosts)
    .set({ status: 'skipped', lastError: reason.slice(0, 500), updatedAt: sql`now()` })
    .where(eq(discordNightPosts.id, id))
}

/**
 * Frees /recap when a manual row is stuck: a 'requested' row older than `requestedBefore` (the service
 * never took it) and a 'pending' row older than `pendingBefore` (a crash mid-post) become 'skipped'.
 * A stuck pending row's outcome is unknown, so it is never retried. Returns the settled rows.
 */
export function settleStaleManualNightSql(args: {
  requestedBefore: Date
  pendingBefore: Date
}): SQL {
  return sql`
    update discord_night_posts
      set status = 'skipped', updated_at = now(),
        last_error = case discord_night_posts.status
          when 'requested' then 'request expired'
          else 'outcome unknown, not retried' end
      where discord_night_posts.kind = 'manual'
        and (
          (discord_night_posts.status = 'requested'
            and discord_night_posts.created_at < ${args.requestedBefore.toISOString()}::timestamptz)
          or (discord_night_posts.status = 'pending'
            and discord_night_posts.updated_at < ${args.pendingBefore.toISOString()}::timestamptz)
        )
    returning id, discord_night_posts.last_error as reason`
}

export async function settleStaleManualNightPosts(args: {
  requestedBefore: Date
  pendingBefore: Date
}): Promise<{ id: number; reason: string }[]> {
  const rows = await db.execute<{ id: string | number; reason: string }>(
    settleStaleManualNightSql(args),
  )
  return rows.map((r) => ({ id: Number(r.id), reason: String(r.reason) }))
}

/** Automatic rows left pending since before `olderThan`: a crash mid-post. Logged, never retried. */
export async function listStuckNightPosts(olderThan: Date): Promise<number[]> {
  const rows = await db.execute<{ id: string | number }>(sql`
    select p.id from discord_night_posts p
    where p.status = 'pending' and p.updated_at < ${olderThan.toISOString()}::timestamptz
    order by p.id`)
  return rows.map((r) => Number(r.id))
}

export interface RecapSnapshot {
  /** The night of the latest counted game of the active title; null when there is none. */
  night: string | null
  /** The end of that night's last game (any result), ISO. */
  lastGameEndedAt: string | null
  /** A manual card is waiting or in flight. */
  manualOpen: boolean
  /** When the newest card (any kind) was posted, ISO; null when none yet. */
  lastPostedAt: string | null
}

/** The latest night with a counted game and the end of its last game. */
export function latestCountedNightSql(): SQL {
  return sql`
    select to_char(x.night, 'YYYY-MM-DD') as night,
      (select max(m2.played_at)
        from matches m2
        join game_titles g2 on g2.id = m2.game_title_id and g2.is_active
        where ${nightKeySql('m2')} = x.night) as last_end
    from (
      select ${nightKeySql('m')} as night
      from matches m
      join game_titles g on g.id = m.game_title_id and g.is_active
      where m.result <> 'DNF'
      order by m.played_at desc, m.id desc
      limit 1
    ) x`
}

export async function getRecapSnapshot(): Promise<RecapSnapshot> {
  const [latest, open, posted] = await Promise.all([
    db.execute<{ night: string; last_end: Date | string | null }>(latestCountedNightSql()),
    db.execute<{ n: string | number }>(sql`
      select count(*) as n from discord_night_posts p
      where p.kind = 'manual' and p.status in ('requested', 'pending')`),
    db.execute<{ last_posted_at: Date | string | null }>(sql`
      select max(p.posted_at) as last_posted_at from discord_night_posts p where p.status = 'posted'`),
  ])
  const row = latest[0]
  const lastPosted = posted[0]?.last_posted_at ?? null
  return {
    night: row === undefined ? null : String(row.night),
    lastGameEndedAt:
      row === undefined || row.last_end === null ? null : new Date(row.last_end).toISOString(),
    manualOpen: Number(open[0]?.n ?? 0) > 0,
    lastPostedAt: lastPosted === null ? null : new Date(lastPosted).toISOString(),
  }
}

/**
 * The path of the night's recap article (`news/<slug>`), or null when the night has none yet: the
 * article of the night's news job (kind 'night', not a test), not deleted.
 */
export function nightArticleSlugSql(night: string): SQL {
  return sql`
    select i.slug
    from news_items i
    join news_jobs j on j.id = i.job_id
    where j.kind = 'night' and j.job_key = ${night} and not j.is_test
      and i.kind = 'article' and not i.is_test and i.deleted_at is null and i.slug is not null
    order by i.id
    limit 1`
}

export async function getNightArticleSlug(night: string): Promise<string | null> {
  const rows = await db.execute<{ slug: string }>(nightArticleSlugSql(night))
  return rows[0]?.slug ?? null
}

// ── Reads for the card itself (web) ──────────────────────────────────────────

export interface NightCardGameRow {
  id: number
  gameTitleId: number
  result: 'WIN' | 'LOSS' | 'OTL' | 'DNF'
  scoreFor: number
  scoreAgainst: number
  shotsFor: number
  shotsAgainst: number
  opponentName: string
  gameMode: string | null
  playedAt: Date
}

/** Every game of the night (a DNF too) of the active title, in play order. */
export function listNightCardGamesSql(night: string): SQL {
  return sql`
    select m.id, m.game_title_id, m.result, m.score_for, m.score_against, m.shots_for, m.shots_against,
      m.opponent_name, m.game_mode, m.played_at
    from matches m
    join game_titles g on g.id = m.game_title_id and g.is_active
    where to_char(${nightKeySql('m')}, 'YYYY-MM-DD') = ${night}
    order by m.played_at, m.id`
}

export async function listNightCardGames(night: string): Promise<NightCardGameRow[]> {
  const rows = await db.execute<{
    id: string | number
    game_title_id: number
    result: NightCardGameRow['result']
    score_for: number
    score_against: number
    shots_for: number
    shots_against: number
    opponent_name: string
    game_mode: string | null
    played_at: Date | string
  }>(listNightCardGamesSql(night))
  return rows.map((r) => ({
    id: Number(r.id),
    gameTitleId: Number(r.game_title_id),
    result: r.result,
    scoreFor: Number(r.score_for),
    scoreAgainst: Number(r.score_against),
    shotsFor: Number(r.shots_for),
    shotsAgainst: Number(r.shots_against),
    opponentName: r.opponent_name,
    gameMode: r.game_mode,
    playedAt: new Date(r.played_at),
  }))
}

export interface NightCardPlayerRow {
  playerId: number
  gamertag: string
  /** The worker's synthetic goalie (never on the card). */
  aiGoalie: boolean
  gp: number
  goals: number
  assists: number
}

/**
 * One row per player over the given (counted) games: every position and both modes together. The
 * AI-goalie flag comes along, the card builder drops those rows. Joined and aliased, so no column
 * is unqualified.
 */
export function listNightCardPlayersSql(matchIds: readonly number[]): SQL {
  return sql`
    select pms.player_id, p.gamertag, (p.ai_goalie_side is not null) as ai_goalie, count(*) as gp,
      coalesce(sum(pms.goals), 0) as goals, coalesce(sum(pms.assists), 0) as assists
    from player_match_stats pms
    join players p on p.id = pms.player_id
    where pms.match_id in (${sql.join(
      matchIds.map((id) => sql`${id}`),
      sql`, `,
    )})
    group by pms.player_id, p.gamertag, p.ai_goalie_side
    order by pms.player_id`
}

export async function listNightCardPlayers(
  matchIds: readonly number[],
): Promise<NightCardPlayerRow[]> {
  if (matchIds.length === 0) return []
  const rows = await db.execute<{
    player_id: number
    gamertag: string
    ai_goalie: boolean
    gp: string | number
    goals: string | number
    assists: string | number
  }>(listNightCardPlayersSql(matchIds))
  return rows.map((r) => ({
    playerId: Number(r.player_id),
    gamertag: r.gamertag,
    aiGoalie: r.ai_goalie === true,
    gp: Number(r.gp),
    goals: Number(r.goals),
    assists: Number(r.assists),
  }))
}
