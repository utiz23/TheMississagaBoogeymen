import { sql } from 'drizzle-orm'
import {
  boolean,
  check,
  index,
  integer,
  pgTable,
  serial,
  smallint,
  timestamp,
  uniqueIndex,
} from 'drizzle-orm/pg-core'
import { gameTitles } from './game-titles.js'

/**
 * The club season calendar (migration 0089, hand-applied). One EASHL club season ends with Club
 * Finals and lasts about 70 days; a title holds about five. Pretend-contract terms count these
 * seasons (task contracts-v2). `ends_at` is null while a season runs or its end is not set;
 * `estimated` marks seasons of older titles whose dates were split from the title's year, not
 * published. The order of seasons is (title `release_order`, `number`).
 */
export const clubSeasons = pgTable(
  'club_seasons',
  {
    id: serial('id').primaryKey(),
    gameTitleId: integer('game_title_id')
      .notNull()
      .references(() => gameTitles.id),
    /** 1 to 9 within the title. */
    number: smallint('number').notNull(),
    startsAt: timestamp('starts_at', { withTimezone: true }).notNull(),
    endsAt: timestamp('ends_at', { withTimezone: true }),
    estimated: boolean('estimated').notNull().default(false),
  },
  (table) => [
    uniqueIndex('club_seasons_title_number_uniq').on(table.gameTitleId, table.number),
    index('club_seasons_starts_idx').on(table.startsAt),
    check('club_seasons_number_check', sql`${table.number} BETWEEN 1 AND 9`),
    check(
      'club_seasons_dates_check',
      sql`${table.endsAt} IS NULL OR ${table.endsAt} > ${table.startsAt}`,
    ),
  ],
)

export type ClubSeason = typeof clubSeasons.$inferSelect
export type NewClubSeason = typeof clubSeasons.$inferInsert
