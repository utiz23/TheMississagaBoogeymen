import { sql } from 'drizzle-orm'
import {
  boolean,
  check,
  index,
  integer,
  pgTable,
  serial,
  smallint,
  text,
  timestamp,
  uniqueIndex,
} from 'drizzle-orm/pg-core'
import { clubSeasons } from './club-seasons.js'
import { gameTitles } from './game-titles.js'
import { players } from './players.js'

/**
 * Pretend player contracts (migration 0088, extended by 0089; hand-applied). One row per deal; the
 * GM approves what the site proposes. Only `approved` rows are public.
 *
 * Since 0089 a term counts CLUB SEASONS (`club_seasons`), not titles: `length_years` is the number
 * of seasons from `signed_season_id` on. Seasons left are computed in the web app, never stored.
 * A deal belongs to exactly one of: a `players` row (`player_id`), or an AI skater with no row
 * (`ai_name`, optional jersey and side). `is_ai` marks every AI deal, also those of AI goalies
 * and Jimmy Cap, who have a `players` row.
 */

export const CONTRACT_TYPES = ['entry-level', 'two-way', 'one-way'] as const
export type ContractType = (typeof CONTRACT_TYPES)[number]

export const CONTRACT_STATUSES = ['proposed', 'approved', 'replaced'] as const
export type ContractStatus = (typeof CONTRACT_STATUSES)[number]

/** 'office' = a deal the front office made (migration 0093; batch `fo:<talk id>`). */
export const CONTRACT_PROPOSERS = ['site', 'gm', 'office'] as const
export type ContractProposer = (typeof CONTRACT_PROPOSERS)[number]

export const CONTRACT_AI_SIDES = ['home', 'away'] as const
export type ContractAiSide = (typeof CONTRACT_AI_SIDES)[number]

export const playerContracts = pgTable(
  'player_contracts',
  {
    id: serial('id').primaryKey(),
    /** Null only for an AI skater (then `ai_name` is set). */
    playerId: integer('player_id').references(() => players.id),
    /** An AI skater's name (no `players` row). */
    aiName: text('ai_name'),
    aiJersey: smallint('ai_jersey'),
    aiSide: text('ai_side').$type<ContractAiSide>(),
    /** An AI skater's position from the GM (LD, RD, W, ...); null when unknown. */
    aiPosition: text('ai_position'),
    /** True for every AI deal (AI skaters, AI goalies, Jimmy Cap). */
    isAi: boolean('is_ai').notNull().default(false),
    contractType: text('contract_type').$type<ContractType>().notNull(),
    /** Whole dollars. */
    capHit: integer('cap_hit').notNull(),
    /** Club seasons (1 to 20; the app allows 1 to 7, except a final-year entry-level deal). */
    lengthYears: smallint('length_years').notNull(),
    /** The title the deal was signed in; `game_titles.release_order` gives the order. */
    signedTitleId: integer('signed_title_id')
      .notNull()
      .references(() => gameTitles.id),
    /** The club season the deal starts in (0089; the term counts from it). */
    signedSeasonId: integer('signed_season_id').references(() => clubSeasons.id),
    /** Which backfill wrote the row (null for a deal made on the admin page). */
    batch: text('batch'),
    status: text('status').$type<ContractStatus>().notNull(),
    proposedBy: text('proposed_by').$type<ContractProposer>().notNull(),
    /** The rule's reason for a site proposal; null on a GM deal. */
    why: text('why'),
    /** The long, plain-English reason for the deal (0090; admin page only, never public). */
    explanation: text('explanation'),
    /** The GM's private note (admin page only). */
    gmNote: text('gm_note'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    approvedAt: timestamp('approved_at', { withTimezone: true }),
    replacedAt: timestamp('replaced_at', { withTimezone: true }),
  },
  (table) => [
    uniqueIndex('player_contracts_one_approved')
      .on(table.playerId)
      .where(sql`${table.status} = 'approved'`),
    uniqueIndex('player_contracts_one_proposed')
      .on(table.playerId)
      .where(sql`${table.status} = 'proposed'`),
    uniqueIndex('player_contracts_ai_one_approved')
      .on(sql`lower(${table.aiName})`)
      .where(sql`${table.status} = 'approved' AND ${table.aiName} IS NOT NULL`),
    uniqueIndex('player_contracts_ai_one_proposed')
      .on(sql`lower(${table.aiName})`)
      .where(sql`${table.status} = 'proposed' AND ${table.aiName} IS NOT NULL`),
    index('player_contracts_player_idx').on(table.playerId, table.id.desc()),
    check(
      'player_contracts_type_check',
      sql`${table.contractType} IN ('entry-level', 'two-way', 'one-way')`,
    ),
    check('player_contracts_cap_hit_check', sql`${table.capHit} BETWEEN 850000 AND 20800000`),
    check('player_contracts_length_check', sql`${table.lengthYears} BETWEEN 1 AND 20`),
    check(
      'player_contracts_status_check',
      sql`${table.status} IN ('proposed', 'approved', 'replaced')`,
    ),
    check(
      'player_contracts_proposed_by_check',
      sql`${table.proposedBy} IN ('site', 'gm', 'office')`,
    ),
    uniqueIndex('player_contracts_fo_batch_uniq')
      .on(table.batch)
      .where(sql`${table.batch} LIKE 'fo:%'`),
    check(
      'player_contracts_explanation_check',
      sql`${table.explanation} IS NULL OR char_length(${table.explanation}) <= 4000`,
    ),
    check(
      'player_contracts_elc_cap_check',
      sql`${table.contractType} <> 'entry-level' OR ${table.capHit} <= 1000000`,
    ),
    check(
      'player_contracts_owner_check',
      sql`(${table.playerId} IS NOT NULL AND ${table.aiName} IS NULL) OR (${table.playerId} IS NULL AND ${table.aiName} IS NOT NULL AND ${table.isAi})`,
    ),
    check(
      'player_contracts_ai_position_check',
      sql`${table.aiPosition} IS NULL OR char_length(${table.aiPosition}) <= 8`,
    ),
    check(
      'player_contracts_ai_side_check',
      sql`${table.aiSide} IS NULL OR ${table.aiSide} IN ('home', 'away')`,
    ),
    check(
      'player_contracts_approved_at_check',
      sql`${table.status} <> 'approved' OR ${table.approvedAt} IS NOT NULL`,
    ),
  ],
)

export type PlayerContract = typeof playerContracts.$inferSelect
export type NewPlayerContract = typeof playerContracts.$inferInsert
