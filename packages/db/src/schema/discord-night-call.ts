import { sql } from 'drizzle-orm'
import { bigint, check, pgTable, smallint, text, timestamp } from 'drizzle-orm/pg-core'

export const DISCORD_NIGHT_CALL_STATES = ['in_call', 'left', 'unknown'] as const
export type DiscordNightCallState = (typeof DISCORD_NIGHT_CALL_STATES)[number]

/**
 * The call state of the latest game (migration 0096, hand-applied; task night-call-check). At most
 * ONE row (the primary key is pinned to 1 by a check). The `press` service writes it about once a
 * minute while a night may still end; `discord` and `news` read it. It holds no name, no Discord id,
 * no channel id, no head count and no history: only the game, the state, since when, and when it was
 * last refreshed. A row older than 5 minutes, or for another game, counts as `unknown`.
 */
export const discordNightCall = pgTable(
  'discord_night_call',
  {
    id: smallint('id').primaryKey().default(1),
    /** The latest game of the active title (any result). */
    matchId: bigint('match_id', { mode: 'number' }).notNull(),
    state: text('state').$type<DiscordNightCallState>().notNull(),
    /** When the game was last in this state (the state changed at this time). */
    since: timestamp('since', { withTimezone: true }).notNull(),
    refreshedAt: timestamp('refreshed_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    check('discord_night_call_single_row', sql`${table.id} = 1`),
    check('discord_night_call_state_check', sql`${table.state} IN ('in_call', 'left', 'unknown')`),
  ],
)
