import { sql } from 'drizzle-orm'
import {
  bigserial,
  check,
  date,
  index,
  integer,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
} from 'drizzle-orm/pg-core'

export const DISCORD_NIGHT_KINDS = ['auto', 'manual'] as const
export type DiscordNightKind = (typeof DISCORD_NIGHT_KINDS)[number]

export const DISCORD_NIGHT_STATUSES = [
  'requested',
  'pending',
  'posted',
  'failed',
  'skipped',
] as const
export type DiscordNightStatus = (typeof DISCORD_NIGHT_STATUSES)[number]

/**
 * One row per night card (migration 0095, hand-applied). `auto` = the card the discord service posts
 * after a night (one per night and `covers_until`: an early card is replaced by a new one when more
 * games follow, and the older auto card is deleted); `manual` = a card asked for with /recap (one in flight at a time).
 * `requested` = a manual card waits for the discord service; `pending` = claimed and in flight and
 * never re-picked, so a crash mid-post can never produce a second post. A failed auto row is retried
 * while attempts < DISCORD_MAX_ATTEMPTS.
 */
export const discordNightPosts = pgTable(
  'discord_night_posts',
  {
    id: bigserial('id', { mode: 'number' }).primaryKey(),
    night: date('night', { mode: 'string' }).notNull(),
    kind: text('kind').$type<DiscordNightKind>().notNull(),
    status: text('status').$type<DiscordNightStatus>().notNull(),
    attempts: integer('attempts').notNull().default(0),
    lastError: text('last_error'),
    discordMessageId: text('discord_message_id'),
    /** The Discord user id who typed /recap; null on an auto row. */
    requestedBy: text('requested_by'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
    postedAt: timestamp('posted_at', { withTimezone: true }),
    /** The end of the last counted game the card covers; null on a manual row not claimed yet. */
    coversUntil: timestamp('covers_until', { withTimezone: true }),
    /** An auto card that a newer auto card replaced was deleted from Discord at this time. */
    deletedAt: timestamp('deleted_at', { withTimezone: true }),
  },
  (table) => [
    uniqueIndex('discord_night_posts_auto_night_uniq')
      .on(table.night, table.coversUntil)
      .where(sql`${table.kind} = 'auto'`),
    // Every row inside the predicate has kind = 'manual': unique on kind = one such row.
    uniqueIndex('discord_night_posts_manual_open_uniq')
      .on(table.kind)
      .where(sql`${table.kind} = 'manual' AND ${table.status} IN ('requested', 'pending')`),
    index('discord_night_posts_posted_idx')
      .on(table.postedAt)
      .where(sql`${table.status} = 'posted'`),
    check('discord_night_posts_kind_check', sql`${table.kind} IN ('auto', 'manual')`),
    check(
      'discord_night_posts_status_check',
      sql`${table.status} IN ('requested', 'pending', 'posted', 'failed', 'skipped')`,
    ),
  ],
)
