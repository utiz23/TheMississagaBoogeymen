import { sql, type SQL } from 'drizzle-orm'
import { db } from '../client.js'
import { MEMBER_CONDITION } from './club-members.js'
import { DISCORD_USER_ID_RE } from './discord-ids.js'

/**
 * Reads for the "who's ready to play tonight?" ping (task whos-ready-ping). Read-only: the ping's
 * own state lives in the front office audit lines (`news_press_box_audit`, kinds `fo_ready_*`),
 * written through `auditFo`.
 */

/** A team member who played at least one game in the title. Never an AI goalie, never a guest. */
export interface ReadyPingMember {
  playerId: number
  gamertag: string
  /** The site display name (profile name, else gamertag). */
  name: string
  /** The Discord user ID (sign-in first, then the manual one); null when none is stored. */
  discordUserId: string | null
  games: number
}

/**
 * The SQL behind `listReadyPingMembers`, split out so a test can read it without a database.
 * Member = has a player page (`MEMBER_CONDITION`, the PlayerLink rule), minus the AI goalies, with
 * at least one `player_match_stats` row in a game of the title.
 */
export function readyPingMembersQuery(gameTitleId: number): SQL {
  return sql`select p.id, p.gamertag,
      coalesce(nullif(btrim(pp.player_name), ''), p.gamertag) as name,
      coalesce(
        (select a.account_id from user_player_claims c
          join accounts a on a.user_id = c.user_id and a.provider_id = 'discord'
          where c.player_id = p.id limit 1),
        p.discord_user_id
      ) as discord_user_id,
      (select count(*)::int from player_match_stats s
        join matches m on m.id = s.match_id
        where s.player_id = p.id and m.game_title_id = ${gameTitleId}) as games
    from players p
    left join player_profiles pp on pp.player_id = p.id
    where p.ai_goalie_side is null
      and ${MEMBER_CONDITION}
      and exists (select 1 from player_match_stats s2
        join matches m2 on m2.id = s2.match_id
        where s2.player_id = p.id and m2.game_title_id = ${gameTitleId})
    order by games desc, p.id`
}

export async function listReadyPingMembers(gameTitleId: number): Promise<ReadyPingMember[]> {
  const rows = await db.execute<{
    id: number | string
    gamertag: string
    name: string
    discord_user_id: string | null
    games: number | string
  }>(readyPingMembersQuery(gameTitleId))
  return rows.map((r) => ({
    playerId: Number(r.id),
    gamertag: r.gamertag,
    name: r.name,
    discordUserId:
      r.discord_user_id !== null && DISCORD_USER_ID_RE.test(r.discord_user_id)
        ? r.discord_user_id
        : null,
    games: Number(r.games),
  }))
}

/** The id of the active game title (newest slug when more than one is active), or null. */
export async function getActiveGameTitleId(): Promise<number | null> {
  const rows = await db.execute<{ id: number | string }>(
    sql`select id from game_titles where is_active order by slug desc limit 1`,
  )
  const row = rows[0]
  return row === undefined ? null : Number(row.id)
}

/**
 * The win streak from a title's results, newest first: the consecutive WINs at the top, DNF games
 * skipped (a DNF does not break a streak; a LOSS or OTL does). Pure, so a test needs no database.
 */
export function winStreakFromResults(resultsNewestFirst: readonly string[]): number {
  let streak = 0
  for (const r of resultsNewestFirst) {
    if (r === 'DNF') continue
    if (r !== 'WIN') break
    streak += 1
  }
  return streak
}

/** The SQL behind `getWinStreak`: a title's results, newest first (all match types). */
export function winStreakResultsQuery(gameTitleId: number): SQL {
  return sql`select result from matches
    where game_title_id = ${gameTitleId}
    order by played_at desc, id desc
    limit 500`
}

/** The current win streak of the club in a title (DNF games skipped). Read-only. */
export async function getWinStreak(gameTitleId: number): Promise<number> {
  const rows = await db.execute<{ result: string }>(winStreakResultsQuery(gameTitleId))
  return winStreakFromResults(rows.map((r) => r.result))
}

/** The newest Club Finals attempt of a title when it is still open (status `active`), else null. */
export interface OpenClubFinalsAttempt {
  attempt: number
  roundReached: number
  wins: number
  losses: number
  /** The time of the attempt's last game (`ended_at`). */
  lastGameAt: Date
}

export async function getOpenClubFinalsAttempt(
  gameTitleId: number,
): Promise<OpenClubFinalsAttempt | null> {
  const rows = await db.execute<{
    attempt: number | string
    round_reached: number | string
    wins: number | string
    losses: number | string
    ended_at: Date | string
    status: string
  }>(sql`select attempt, round_reached, wins, losses, ended_at, status
    from club_finals_attempts
    where game_title_id = ${gameTitleId}
    order by attempt desc limit 1`)
  const r = rows[0]
  if (r === undefined || r.status !== 'active') return null
  return {
    attempt: Number(r.attempt),
    roundReached: Number(r.round_reached),
    wins: Number(r.wins),
    losses: Number(r.losses),
    lastGameAt: new Date(r.ended_at),
  }
}

/** One front office audit line of the ready ping (kind `fo_ready_*`). */
export interface ReadyAuditRow {
  at: Date
  kind: string
  target: string
  summary: string
}

/** The ready ping's audit lines since `since`, oldest first. */
export async function listReadyAudit(since: Date): Promise<ReadyAuditRow[]> {
  const rows = await db.execute<{
    at: Date | string
    kind: string
    target: string
    summary: string
  }>(sql`select at, kind, target, summary from news_press_box_audit
    where kind like 'fo\\_ready\\_%' and at >= ${since.toISOString()}::timestamptz
    order by id`)
  return rows.map((r) => ({
    at: new Date(r.at),
    kind: r.kind,
    target: r.target,
    summary: r.summary,
  }))
}
