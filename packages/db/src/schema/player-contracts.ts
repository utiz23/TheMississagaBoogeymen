import { sql } from 'drizzle-orm'
import {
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
import { gameTitles } from './game-titles.js'
import { players } from './players.js'

/**
 * Pretend player contracts (migration 0088, hand-applied). One row per deal; the GM approves
 * what the site proposes. Only `approved` rows are public. Years left are computed in the web
 * app from the title order (length minus the titles passed since the signing title), never stored.
 */

export const CONTRACT_TYPES = ['entry-level', 'two-way', 'one-way'] as const
export type ContractType = (typeof CONTRACT_TYPES)[number]

export const CONTRACT_STATUSES = ['proposed', 'approved', 'replaced'] as const
export type ContractStatus = (typeof CONTRACT_STATUSES)[number]

export const CONTRACT_PROPOSERS = ['site', 'gm'] as const
export type ContractProposer = (typeof CONTRACT_PROPOSERS)[number]

export const playerContracts = pgTable(
  'player_contracts',
  {
    id: serial('id').primaryKey(),
    playerId: integer('player_id')
      .notNull()
      .references(() => players.id),
    contractType: text('contract_type').$type<ContractType>().notNull(),
    /** Whole dollars. */
    capHit: integer('cap_hit').notNull(),
    /** 1 to 8. */
    lengthYears: smallint('length_years').notNull(),
    /** The title the deal was signed in; `game_titles.release_order` gives the order. */
    signedTitleId: integer('signed_title_id')
      .notNull()
      .references(() => gameTitles.id),
    status: text('status').$type<ContractStatus>().notNull(),
    proposedBy: text('proposed_by').$type<ContractProposer>().notNull(),
    /** The rule's reason for a site proposal; null on a GM deal. */
    why: text('why'),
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
    index('player_contracts_player_idx').on(table.playerId, table.id.desc()),
    check(
      'player_contracts_type_check',
      sql`${table.contractType} IN ('entry-level', 'two-way', 'one-way')`,
    ),
    check('player_contracts_cap_hit_check', sql`${table.capHit} BETWEEN 100000 AND 20000000`),
    check('player_contracts_length_check', sql`${table.lengthYears} BETWEEN 1 AND 8`),
    check(
      'player_contracts_status_check',
      sql`${table.status} IN ('proposed', 'approved', 'replaced')`,
    ),
    check('player_contracts_proposed_by_check', sql`${table.proposedBy} IN ('site', 'gm')`),
    check(
      'player_contracts_approved_at_check',
      sql`${table.status} <> 'approved' OR ${table.approvedAt} IS NOT NULL`,
    ),
  ],
)

export type PlayerContract = typeof playerContracts.$inferSelect
export type NewPlayerContract = typeof playerContracts.$inferInsert
