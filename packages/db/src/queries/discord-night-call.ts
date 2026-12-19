import { sql, type SQL } from 'drizzle-orm'
import { db } from '../client.js'
import type { DiscordNightCallState } from '../schema/discord-night-call.js'
import { DISCORD_USER_ID_RE } from './discord-ids.js'
import { nightKeySql } from './news.js'

/**
 * The call check (migration 0096, task night-call-check). The table holds one row: the latest game, the
 * state, since when, and when it was last refreshed. No name, no Discord id, no channel id, no count.
 * Every table is aliased, so no column is unqualified.
 *
 * Nothing in this file runs unless NIGHT_CALL_CHECK is `log` or `on`: with the switch off no service
 * calls it, so the code can run before the migration exists.
 */

export interface NightCallRow {
  matchId: number
  state: DiscordNightCallState
  since: Date
  refreshedAt: Date
}

export function getNightCallRowSql(): SQL {
  return sql`
    select c.match_id, c.state, c.since, c.refreshed_at
    from discord_night_call c
    where c.id = 1`
}

export async function getNightCallRow(): Promise<NightCallRow | null> {
  const rows = await db.execute<{
    match_id: string | number
    state: DiscordNightCallState
    since: Date | string
    refreshed_at: Date | string
  }>(getNightCallRowSql())
  const r = rows[0]
  if (r === undefined) return null
  return {
    matchId: Number(r.match_id),
    state: r.state,
    since: new Date(r.since),
    refreshedAt: new Date(r.refreshed_at),
  }
}

/**
 * Write the state (insert the one row, or update it). `since` is kept when the game and the state are
 * the same as in the row (the state did not change); otherwise it is the given `since`. `left` always
 * takes the given `since`: the players can come back and leave again between two writes, and the
 * 10 minutes must count from the last time they left. `refreshed_at` is always `at`.
 */
export function upsertNightCallSql(args: {
  matchId: number
  state: DiscordNightCallState
  since: Date
  at: Date
}): SQL {
  return sql`
    insert into discord_night_call as c (id, match_id, state, since, refreshed_at)
    values (1, ${args.matchId}, ${args.state}, ${args.since.toISOString()}::timestamptz,
      ${args.at.toISOString()}::timestamptz)
    on conflict (id) do update set
      since = case when c.match_id = excluded.match_id and c.state = excluded.state
          and c.state <> 'left' then c.since else excluded.since end,
      match_id = excluded.match_id,
      state = excluded.state,
      refreshed_at = excluded.refreshed_at
    returning c.match_id`
}

export async function upsertNightCall(args: {
  matchId: number
  state: DiscordNightCallState
  since: Date
  at: Date
}): Promise<void> {
  await db.execute(upsertNightCallSql(args))
}

export interface LatestGame {
  matchId: number
  /** The night key, YYYY-MM-DD (same rule as the night card and the news desk). */
  night: string
  /** The end of the game. */
  endedAt: Date
}

/**
 * The latest game of the active title, any result (a DNF too): the game that sets the clock of the
 * latest night. Same title filter and night key as the night card's candidates.
 */
export function latestGameSql(): SQL {
  return sql`
    select m.id, m.played_at, to_char(${nightKeySql('m')}, 'YYYY-MM-DD') as night
    from matches m
    join game_titles g on g.id = m.game_title_id and g.is_active
    order by m.played_at desc, m.id desc
    limit 1`
}

export async function getLatestGame(): Promise<LatestGame | null> {
  const rows = await db.execute<{ id: string | number; played_at: Date | string; night: string }>(
    latestGameSql(),
  )
  const r = rows[0]
  if (r === undefined) return null
  return { matchId: Number(r.id), night: String(r.night), endedAt: new Date(r.played_at) }
}

/**
 * The Discord user ids of a game's linked players: the human players (no AI goalie) that have an id,
 * by the rule of `queries/discord-ids.ts` (sign-in first, then the manual id). Read in memory by the
 * press service; never written anywhere.
 */
export function callGameUserIdsSql(matchId: number): SQL {
  return sql`
    select distinct coalesce(
      (select a.account_id from user_player_claims c
        join accounts a on a.user_id = c.user_id and a.provider_id = 'discord'
        where c.player_id = p.id limit 1),
      p.discord_user_id
    ) as discord_user_id
    from player_match_stats pms
    join players p on p.id = pms.player_id
    where pms.match_id = ${matchId} and p.ai_goalie_side is null`
}

export async function listCallGameUserIds(matchId: number): Promise<string[]> {
  const rows = await db.execute<{ discord_user_id: string | null }>(callGameUserIdsSql(matchId))
  const ids = new Set<string>()
  for (const r of rows) {
    const id = r.discord_user_id
    if (id !== null && DISCORD_USER_ID_RE.test(id)) ids.add(id)
  }
  return [...ids].sort()
}
