import { sql } from 'drizzle-orm'
import {
  bigint,
  bigserial,
  boolean,
  check,
  index,
  integer,
  jsonb,
  numeric,
  pgTable,
  serial,
  smallint,
  text,
  timestamp,
  uniqueIndex,
} from 'drizzle-orm/pg-core'
import { FO_STATES, type NegotiationState } from '../front-office/constants.js'
import {
  FO_ACCEPTED_BY,
  FO_GOAL_SETTERS,
  FO_GOAL_STATUSES,
  FO_INTENT_KINDS,
  FO_MODES,
  FO_ORIGINS,
  FO_STANCES,
  type AcceptedBy,
  type Decision,
  type GoalSetter,
  type GoalStatus,
  type IntentKind,
  type Mode,
  type Origin,
  type Sheet,
  type Snapshot,
  type SpendKind,
  type Stance,
} from '../front-office/types.js'
import { clubSeasons } from './club-seasons.js'
import { playerContracts } from './player-contracts.js'
import { players } from './players.js'

/**
 * Front office, step 1 (migration 0093, hand-applied). Talks with the front office, season goals,
 * model spend and the switches. Design: docs/superpowers/specs/2026-12-02-front-office-step1-design.md
 * (sections 9, 10 and 13).
 *
 * PRIVATE columns (design 11, R85): `front_office_negotiations.snapshot` and `override_note`. The
 * news and memory loaders never read these tables.
 *
 * Every CHECK list below is built from the FO_* constants in `../front-office/`, so SQL, schema and
 * code cannot drift (a test pins the SQL text against them).
 */

const sqlList = (values: readonly string[]): string => values.map((v) => `'${v}'`).join(', ')

/** The spend kinds (design 9). The compile-time check below makes the list equal `SpendKind`. */
export const FO_SPEND_KINDS = [
  'talk',
  'goal',
  'dot',
  'announce',
] as const satisfies readonly SpendKind[]
type SpendKindsComplete = SpendKind extends (typeof FO_SPEND_KINDS)[number] ? true : never
export const FO_SPEND_KINDS_COMPLETE: SpendKindsComplete = true

const STATE_LIST = sqlList(FO_STATES)
const ORIGIN_LIST = sqlList(FO_ORIGINS)
const MODE_LIST = sqlList(FO_MODES)
const ACCEPTED_BY_LIST = sqlList(FO_ACCEPTED_BY)
const INTENT_LIST = sqlList(FO_INTENT_KINDS)
const STANCE_LIST = sqlList(FO_STANCES)
const SETTER_LIST = sqlList(FO_GOAL_SETTERS)
const GOAL_STATUS_LIST = sqlList(FO_GOAL_STATUSES)
const SPEND_KIND_LIST = sqlList(FO_SPEND_KINDS)

/**
 * The switches and limits: one row (id = 1). All switches default OFF; a missing table, a missing
 * row or a failed read means OFF in the code.
 */
export const frontOfficeSettings = pgTable(
  'front_office_settings',
  {
    id: integer('id').primaryKey().default(1),
    talksOn: boolean('talks_on').notNull().default(false),
    goalsOn: boolean('goals_on').notNull().default(false),
    deadlineOn: boolean('deadline_on').notNull().default(false),
    /** Model spend per talk, USD (numeric comes back as a string). */
    talkCapUsd: numeric('talk_cap_usd', { precision: 6, scale: 2 }).notNull().default('1.25'),
    /** Model spend per month for the whole front office, USD. */
    monthCapUsd: numeric('month_cap_usd', { precision: 7, scale: 2 }).notNull().default('10'),
    roundCap: smallint('round_cap').notNull().default(8),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    check('front_office_settings_single_row_check', sql`${table.id} = 1`),
    check(
      'front_office_settings_limits_check',
      sql`${table.talkCapUsd} BETWEEN 0 AND 100 AND ${table.monthCapUsd} BETWEEN 0 AND 1000 AND ${table.roundCap} BETWEEN 1 AND 30`,
    ),
  ],
)
export type FrontOfficeSettingsRow = typeof frontOfficeSettings.$inferSelect

/**
 * One row per talk (`origin = 'talks'`) or deadline default (`origin = 'default'`). Unique partial
 * indexes: one live talk and one default per player per club season (a `cancelled` row frees the
 * slot), and one talk per executed deal.
 */
export const frontOfficeNegotiations = pgTable(
  'front_office_negotiations',
  {
    id: bigserial('id', { mode: 'number' }).primaryKey(),
    playerId: integer('player_id')
      .notNull()
      .references(() => players.id),
    clubSeasonId: integer('club_season_id')
      .notNull()
      .references(() => clubSeasons.id),
    origin: text('origin').$type<Origin>().notNull(),
    state: text('state').$type<NegotiationState>().notNull().default('open'),
    mode: text('mode').$type<Mode>().notNull().default('self'),
    /** The approved deal when talks opened; execution refuses if it changed (design 8.3). */
    baseContractId: integer('base_contract_id').references(() => playerContracts.id),
    /** The frozen fair deal. PRIVATE. */
    snapshot: jsonb('snapshot').$type<Snapshot>().notNull(),
    patience: smallint('patience').notNull().default(3),
    roundsUsed: smallint('rounds_used').notNull().default(0),
    threadId: text('thread_id'),
    openedAt: timestamp('opened_at', { withTimezone: true }).notNull().defaultNow(),
    lastPlayerAt: timestamp('last_player_at', { withTimezone: true }),
    /** 0 = no sheet yet. A new version kills the old Accept button. */
    sheetVersion: integer('sheet_version').notNull().default(0),
    sheetJson: jsonb('sheet_json').$type<Sheet>(),
    sheetHash: text('sheet_hash'),
    acceptedAt: timestamp('accepted_at', { withTimezone: true }),
    acceptedBy: text('accepted_by').$type<AcceptedBy>(),
    executedContractId: integer('executed_contract_id').references(() => playerContracts.id),
    executedAt: timestamp('executed_at', { withTimezone: true }),
    /** The announcement job claims `executed` rows with this null (design 8.3). */
    announcedAt: timestamp('announced_at', { withTimezone: true }),
    /** The announcement job claims `reversed` rows with `announced_at` set and this null (Ray's undo line). */
    undoAnnouncedAt: timestamp('undo_announced_at', { withTimezone: true }),
    endedReason: text('ended_reason'),
    /** The operator's private reason for an override. PRIVATE (R85); only the admin side reads it. */
    overrideNote: text('override_note'),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex('front_office_negotiations_talk_uniq')
      .on(table.playerId, table.clubSeasonId)
      .where(sql`${table.origin} = 'talks' AND ${table.state} <> 'cancelled'`),
    uniqueIndex('front_office_negotiations_default_uniq')
      .on(table.playerId, table.clubSeasonId)
      .where(sql`${table.origin} = 'default' AND ${table.state} <> 'cancelled'`),
    uniqueIndex('front_office_negotiations_executed_contract_uniq')
      .on(table.executedContractId)
      .where(sql`${table.executedContractId} IS NOT NULL`),
    index('front_office_negotiations_unannounced_idx')
      .on(table.executedAt)
      .where(sql`${table.state} = 'executed' AND ${table.announcedAt} IS NULL`),
    index('front_office_negotiations_thread_idx')
      .on(table.threadId)
      .where(sql`${table.threadId} IS NOT NULL`),
    index('front_office_negotiations_state_idx').on(table.state, table.clubSeasonId),
    check('front_office_negotiations_origin_check', sql.raw(`"origin" IN (${ORIGIN_LIST})`)),
    check('front_office_negotiations_state_check', sql.raw(`"state" IN (${STATE_LIST})`)),
    check('front_office_negotiations_mode_check', sql.raw(`"mode" IN (${MODE_LIST})`)),
    check(
      'front_office_negotiations_accepted_by_check',
      sql.raw(`"accepted_by" IS NULL OR "accepted_by" IN (${ACCEPTED_BY_LIST})`),
    ),
    check(
      'front_office_negotiations_counts_check',
      sql`${table.roundsUsed} >= 0 AND ${table.sheetVersion} >= 0`,
    ),
    check(
      'front_office_negotiations_executed_check',
      sql`${table.state} <> 'executed' OR (${table.executedContractId} IS NOT NULL AND ${table.executedAt} IS NOT NULL)`,
    ),
    check(
      'front_office_negotiations_text_check',
      sql`(${table.endedReason} IS NULL OR char_length(${table.endedReason}) <= 300) AND (${table.overrideNote} IS NULL OR char_length(${table.overrideNote}) <= 2000)`,
    ),
  ],
)
export type FrontOfficeNegotiationRow = typeof frontOfficeNegotiations.$inferSelect
export type NewFrontOfficeNegotiationRow = typeof frontOfficeNegotiations.$inferInsert

/** One row per decision, for audit and replay. The player's text is NOT stored (design 13). */
export const frontOfficeTurns = pgTable(
  'front_office_turns',
  {
    id: bigserial('id', { mode: 'number' }).primaryKey(),
    negotiationId: bigint('negotiation_id', { mode: 'number' })
      .notNull()
      .references(() => frontOfficeNegotiations.id, { onDelete: 'cascade' }),
    round: smallint('round').notNull(),
    intent: text('intent').$type<IntentKind>().notNull(),
    stance: text('stance').$type<Stance>().notNull(),
    /** The whole decision: offer, reason keys, patience change, allowed numbers. */
    decision: jsonb('decision').$type<Decision>().notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index('front_office_turns_negotiation_idx').on(table.negotiationId, table.id),
    check('front_office_turns_intent_check', sql.raw(`"intent" IN (${INTENT_LIST})`)),
    check('front_office_turns_stance_check', sql.raw(`"stance" IN (${STANCE_LIST})`)),
    check('front_office_turns_round_check', sql`${table.round} >= 0`),
  ],
)
export type FrontOfficeTurnRow = typeof frontOfficeTurns.$inferSelect

/**
 * Season goals (design 10.1). `kind` and `spec` are validated in code: the goal kinds live in
 * `front-office/goal-types.ts`, so there is no CHECK on `kind`.
 */
export const frontOfficeGoals = pgTable(
  'front_office_goals',
  {
    id: bigserial('id', { mode: 'number' }).primaryKey(),
    playerId: integer('player_id')
      .notNull()
      .references(() => players.id),
    clubSeasonId: integer('club_season_id')
      .notNull()
      .references(() => clubSeasons.id),
    setter: text('setter').$type<GoalSetter>().notNull(),
    kind: text('kind').notNull(),
    /** The target, the window and the numbers the target came from. */
    spec: jsonb('spec').notNull(),
    status: text('status').$type<GoalStatus>().notNull().default('proposed'),
    /** The window starts here: counted games from this time on. */
    fromAt: timestamp('from_at', { withTimezone: true }),
    /** The evidence the check used. */
    result: jsonb('result'),
    threadId: text('thread_id'),
    proposedAt: timestamp('proposed_at', { withTimezone: true }).notNull().defaultNow(),
    decidedAt: timestamp('decided_at', { withTimezone: true }),
    checkedAt: timestamp('checked_at', { withTimezone: true }),
  },
  (table) => [
    index('front_office_goals_player_season_idx').on(table.playerId, table.clubSeasonId),
    index('front_office_goals_open_idx')
      .on(table.status)
      .where(sql`${table.status} IN ('proposed', 'active')`),
    check('front_office_goals_setter_check', sql.raw(`"setter" IN (${SETTER_LIST})`)),
    check('front_office_goals_status_check', sql.raw(`"status" IN (${GOAL_STATUS_LIST})`)),
  ],
)
export type FrontOfficeGoalRow = typeof frontOfficeGoals.$inferSelect

/**
 * Model spend, append only (design 9). The same call also writes a `news_ai_usage` row. `refId` is
 * a talk id or a goal id; null for the monthly kinds (`dot`, `announce`).
 */
export const frontOfficeSpend = pgTable(
  'front_office_spend',
  {
    id: bigserial('id', { mode: 'number' }).primaryKey(),
    kind: text('kind').$type<SpendKind>().notNull(),
    refId: bigint('ref_id', { mode: 'number' }),
    /** USD (numeric comes back as a string). */
    usd: numeric('usd', { precision: 10, scale: 6 }).notNull(),
    at: timestamp('at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index('front_office_spend_kind_ref_idx').on(table.kind, table.refId),
    index('front_office_spend_at_idx').on(table.at),
    check('front_office_spend_kind_check', sql.raw(`"kind" IN (${SPEND_KIND_LIST})`)),
    check('front_office_spend_usd_check', sql`${table.usd} >= 0`),
    check(
      'front_office_spend_ref_check',
      sql`${table.kind} NOT IN ('talk', 'goal') OR ${table.refId} IS NOT NULL`,
    ),
  ],
)
export type FrontOfficeSpendRow = typeof frontOfficeSpend.$inferSelect

/**
 * "Do not sign at the deadline" (the operator's flag): a row skips that player in the deadline
 * default run for that club season. One row per player per club season; delete the row to undo.
 */
export const frontOfficeNoSign = pgTable(
  'front_office_no_sign',
  {
    id: serial('id').primaryKey(),
    playerId: integer('player_id')
      .notNull()
      .references(() => players.id),
    clubSeasonId: integer('club_season_id')
      .notNull()
      .references(() => clubSeasons.id),
    /** The operator's private note (admin page only). */
    note: text('note'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex('front_office_no_sign_player_season_uniq').on(table.playerId, table.clubSeasonId),
    check(
      'front_office_no_sign_note_check',
      sql`${table.note} IS NULL OR char_length(${table.note}) <= 500`,
    ),
  ],
)
export type FrontOfficeNoSignRow = typeof frontOfficeNoSign.$inferSelect
