import { sql } from 'drizzle-orm'
import {
  bigint,
  bigserial,
  boolean,
  check,
  date,
  index,
  integer,
  jsonb,
  pgTable,
  smallint,
  text,
  timestamp,
  uniqueIndex,
} from 'drizzle-orm/pg-core'
import { gameTitles } from './game-titles.js'
import { matches } from './matches.js'
import type { NewsReporterId } from './news.js'
import { CLAIM_RUN_STATUSES, CLAIM_SOURCE_KINDS } from '../news/memory/claim-types.js'
import {
  MEMORY_EVENT_KINDS,
  MEMORY_SOURCES,
  MEMORY_TRUST,
  MEMORY_WRITERS,
  STORYLINE_KINDS,
  STORYLINE_STATUSES,
} from '../news/memory/types.js'

/**
 * Bot memory, rollout step 1 (migration 0091, hand-applied).
 *
 * `news_memory_events`: the journal. One row per thing worth remembering (an absence, a return, a
 * Club Finals round, a contract year, a feud, a GM note). `dedupe_key` makes every write
 * idempotent. `data` holds the numbers; text is rendered from it at read time, so "days away" is
 * always fresh. `trust` says how a writer may use it (only `fact` and `confirmed` as plain fact).
 *
 * `news_memory_storylines`: the arcs derived from events (absence, return, club finals, feud ...).
 * A GM-closed storyline is never reopened (`closed_by_gm`).
 *
 * `news_memory_storyline_offers`: which storyline was offered to which writer, so ranking can
 * apply a freshness penalty. `is_test` rows come from the dry run.
 *
 * `news_memory_settings`: one row, the master switch "memory to writers". OFF by default.
 *
 * Step 2 (migration 0092, hand-applied): two more switches on the settings row (`claims_extract`,
 * `claims_to_writers`, both OFF by default) and `news_memory_claim_runs`, one marker per mined
 * answer so an answer is mined once.
 *
 * Story editor (migration 0099, hand-applied): the kind, source and trust CHECKs of the events and
 * the kind CHECK of the storylines take the new values of `types.ts` (story_fact, chat_banter,
 * member_joined, fact_conflict; chel_chat; banter; lore, new_member, fact_conflict). The checks
 * below are built from those lists, so they keep the names of 0091 and equal the SQL of 0099.
 */

const REPORTER_LIST = `'barlow', 'voss', 'mercer', 'halberd', 'vale', 'quill', 'rink', 'pettibone', 'bergstrom'`
const sqlList = (values: readonly string[]): string => values.map((v) => `'${v}'`).join(', ')

const MEMORY_EVENT_KIND_LIST = sqlList(MEMORY_EVENT_KINDS)
const MEMORY_SOURCE_LIST = sqlList(MEMORY_SOURCES)
const MEMORY_TRUST_LIST = sqlList(MEMORY_TRUST)
const STORYLINE_KIND_LIST = sqlList(STORYLINE_KINDS)
const STORYLINE_STATUS_LIST = sqlList(STORYLINE_STATUSES)
const MEMORY_WRITER_LIST = sqlList(MEMORY_WRITERS)
const CLAIM_SOURCE_LIST = sqlList(CLAIM_SOURCE_KINDS)
const CLAIM_RUN_STATUS_LIST = sqlList(CLAIM_RUN_STATUSES)

export const newsMemoryEvents = pgTable(
  'news_memory_events',
  {
    id: bigserial('id', { mode: 'number' }).primaryKey(),
    dedupeKey: text('dedupe_key').notNull(),
    kind: text('kind').$type<(typeof MEMORY_EVENT_KINDS)[number]>().notNull(),
    source: text('source').$type<(typeof MEMORY_SOURCES)[number]>().notNull(),
    trust: text('trust').$type<(typeof MEMORY_TRUST)[number]>().notNull(),
    occurredAt: timestamp('occurred_at', { withTimezone: true }).notNull(),
    /** Night key (6 am to 6 am America/Edmonton), YYYY-MM-DD. */
    night: date('night', { mode: 'string' }),
    matchId: bigint('match_id', { mode: 'number' }).references(() => matches.id, {
      onDelete: 'set null',
    }),
    gameTitleId: integer('game_title_id').references(() => gameTitles.id),
    subjectPlayerIds: integer('subject_player_ids')
      .array()
      .notNull()
      .default(sql`'{}'`),
    subjectClub: boolean('subject_club').notNull().default(false),
    subjectReporter: text('subject_reporter').$type<NewsReporterId>(),
    /** Admin-facing line, 1 to 240 characters. */
    summary: text('summary').notNull(),
    data: jsonb('data')
      .$type<Record<string, unknown>>()
      .notNull()
      .default(sql`'{}'::jsonb`),
    importance: smallint('importance').notNull(),
    expiresAt: timestamp('expires_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    createdBy: text('created_by').notNull().default('detector'),
  },
  (table) => [
    uniqueIndex('news_memory_events_dedupe_key_uniq').on(table.dedupeKey),
    index('news_memory_events_occurred_idx').on(table.occurredAt.desc()),
    index('news_memory_events_kind_occurred_idx').on(table.kind, table.occurredAt.desc()),
    index('news_memory_events_subject_players_gin').using('gin', table.subjectPlayerIds),
    check('news_memory_events_kind_check', sql.raw(`"kind" IN (${MEMORY_EVENT_KIND_LIST})`)),
    check('news_memory_events_source_check', sql.raw(`"source" IN (${MEMORY_SOURCE_LIST})`)),
    check('news_memory_events_trust_check', sql.raw(`"trust" IN (${MEMORY_TRUST_LIST})`)),
    check(
      'news_memory_events_reporter_check',
      sql.raw(`"subject_reporter" IS NULL OR "subject_reporter" IN (${REPORTER_LIST})`),
    ),
    check('news_memory_events_summary_check', sql`char_length(${table.summary}) BETWEEN 1 AND 240`),
    check('news_memory_events_importance_check', sql`${table.importance} BETWEEN 1 AND 5`),
    check(
      'news_memory_events_subject_check',
      sql`cardinality(${table.subjectPlayerIds}) > 0 OR ${table.subjectClub} OR ${table.subjectReporter} IS NOT NULL`,
    ),
  ],
)
export type NewsMemoryEventRow = typeof newsMemoryEvents.$inferSelect

export const newsMemoryStorylines = pgTable(
  'news_memory_storylines',
  {
    id: bigserial('id', { mode: 'number' }).primaryKey(),
    dedupeKey: text('dedupe_key').notNull(),
    kind: text('kind').$type<(typeof STORYLINE_KINDS)[number]>().notNull(),
    status: text('status').$type<(typeof STORYLINE_STATUSES)[number]>().notNull(),
    /** 1 to 80 characters. */
    title: text('title').notNull(),
    /** At most 300 characters; may be empty. */
    angle: text('angle').notNull().default(''),
    subjectPlayerIds: integer('subject_player_ids')
      .array()
      .notNull()
      .default(sql`'{}'`),
    subjectClub: boolean('subject_club').notNull().default(false),
    subjectReporter: text('subject_reporter').$type<NewsReporterId>(),
    openedAt: timestamp('opened_at', { withTimezone: true }).notNull(),
    lastEventAt: timestamp('last_event_at', { withTimezone: true }).notNull(),
    ageOutAt: timestamp('age_out_at', { withTimezone: true }),
    resolvedAt: timestamp('resolved_at', { withTimezone: true }),
    /** The GM closed it: the runner never reopens it. */
    closedByGm: boolean('closed_by_gm').notNull().default(false),
    gmPriority: smallint('gm_priority').notNull().default(0),
    importance: smallint('importance').notNull(),
    data: jsonb('data')
      .$type<Record<string, unknown>>()
      .notNull()
      .default(sql`'{}'::jsonb`),
    eventIds: bigint('event_ids', { mode: 'number' })
      .array()
      .notNull()
      .default(sql`'{}'`),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex('news_memory_storylines_dedupe_key_uniq').on(table.dedupeKey),
    index('news_memory_storylines_age_out_idx').on(table.ageOutAt),
    index('news_memory_storylines_subject_players_gin').using('gin', table.subjectPlayerIds),
    check('news_memory_storylines_kind_check', sql.raw(`"kind" IN (${STORYLINE_KIND_LIST})`)),
    check('news_memory_storylines_status_check', sql.raw(`"status" IN (${STORYLINE_STATUS_LIST})`)),
    check(
      'news_memory_storylines_reporter_check',
      sql.raw(`"subject_reporter" IS NULL OR "subject_reporter" IN (${REPORTER_LIST})`),
    ),
    check('news_memory_storylines_title_check', sql`char_length(${table.title}) BETWEEN 1 AND 80`),
    check('news_memory_storylines_angle_check', sql`char_length(${table.angle}) <= 300`),
    check('news_memory_storylines_gm_priority_check', sql`${table.gmPriority} BETWEEN 0 AND 3`),
    check('news_memory_storylines_importance_check', sql`${table.importance} BETWEEN 1 AND 5`),
  ],
)
export type NewsMemoryStorylineRow = typeof newsMemoryStorylines.$inferSelect

export const newsMemoryStorylineOffers = pgTable(
  'news_memory_storyline_offers',
  {
    id: bigserial('id', { mode: 'number' }).primaryKey(),
    storylineId: bigint('storyline_id', { mode: 'number' })
      .notNull()
      .references(() => newsMemoryStorylines.id, { onDelete: 'cascade' }),
    writer: text('writer').$type<(typeof MEMORY_WRITERS)[number]>().notNull(),
    offeredAt: timestamp('offered_at', { withTimezone: true }).notNull().defaultNow(),
    /** True for rows the dry run writes. */
    isTest: boolean('is_test').notNull().default(false),
  },
  (table) => [
    index('news_memory_storyline_offers_storyline_idx').on(
      table.storylineId,
      table.offeredAt.desc(),
    ),
    check(
      'news_memory_storyline_offers_writer_check',
      sql.raw(`"writer" IN (${MEMORY_WRITER_LIST})`),
    ),
  ],
)
export type NewsMemoryStorylineOfferRow = typeof newsMemoryStorylineOffers.$inferSelect

/** One row (id = 1): the master switch "memory to writers". OFF by default. */
export const newsMemorySettings = pgTable(
  'news_memory_settings',
  {
    id: integer('id').primaryKey().default(1),
    toWriters: boolean('to_writers').notNull().default(false),
    /** Kill switch for claim extraction (no model call while OFF). Migration 0092. */
    claimsExtract: boolean('claims_extract').notNull().default(false),
    /** Stored claim and contradicted lines reach writers. Migration 0092. */
    claimsToWriters: boolean('claims_to_writers').notNull().default(false),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [check('news_memory_settings_single_row_check', sql`${table.id} = 1`)],
)
export type NewsMemorySettingsRow = typeof newsMemorySettings.$inferSelect

/**
 * One marker per mined answer (migration 0092). `answerId` is the id in the source's answer table
 * (no foreign key: the tables differ). `done` includes 0 claims; `skipped` is a permanent reason;
 * `failed` is retried up to `claimRunMaxAttempts` times (CLI only).
 */
export const newsMemoryClaimRuns = pgTable(
  'news_memory_claim_runs',
  {
    id: bigserial('id', { mode: 'number' }).primaryKey(),
    source: text('source').$type<(typeof CLAIM_SOURCE_KINDS)[number]>().notNull(),
    answerId: bigint('answer_id', { mode: 'number' }).notNull(),
    status: text('status').$type<(typeof CLAIM_RUN_STATUSES)[number]>().notNull(),
    attempts: smallint('attempts').notNull().default(1),
    claims: smallint('claims').notNull().default(0),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex('news_memory_claim_runs_source_answer_uniq').on(table.source, table.answerId),
    check('news_memory_claim_runs_source_check', sql.raw(`"source" IN (${CLAIM_SOURCE_LIST})`)),
    check('news_memory_claim_runs_status_check', sql.raw(`"status" IN (${CLAIM_RUN_STATUS_LIST})`)),
  ],
)
export type NewsMemoryClaimRunRow = typeof newsMemoryClaimRuns.$inferSelect
