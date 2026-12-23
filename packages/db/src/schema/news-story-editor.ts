import { sql } from 'drizzle-orm'
import {
  bigserial,
  check,
  index,
  integer,
  jsonb,
  numeric,
  pgTable,
  text,
  timestamp,
} from 'drizzle-orm/pg-core'
import { REPORTER_IDS } from '../news/reporters.js'
import {
  DRAFT_ORIGINS,
  DRAFT_STATUSES,
  FO_AUTHOR_IDS,
  type DraftOrigin,
  type DraftStatus,
  type LinkProposal,
} from '../news/memory/types.js'

/**
 * Story editor (migration 0099, hand-applied). The editor reads the #chel channel and keeps the
 * news bots' story memory current; its items are rows of `news_memory_events`.
 *
 * `news_story_editor_state`: one row (id = 1). The read cursor (last #chel message id read), the
 * EA member ids it saw before (for `member_joined`), the night it spends on and that night's
 * model spend, and the proposed Discord links waiting for the GM's Confirm.
 *
 * `news_story_drafts`: every post the editor made or wants to make, and its post log. `origin`:
 * auto (posts by itself, counts toward the 3-a-night cap), tap (waits for Post in Ray's DM),
 * cook (`/gm cook`). A welcome (Ray's line + one reporter wire) shares one `group_key`, so it
 * counts as one post. `fact_to_save`: the story fact that posting the draft saves.
 */

const sqlList = (values: readonly string[]): string => values.map((v) => `'${v}'`).join(', ')

export const newsStoryEditorState = pgTable(
  'news_story_editor_state',
  {
    id: integer('id').primaryKey().default(1),
    cursorMessageId: text('cursor_message_id'),
    knownMemberIds: integer('known_member_ids')
      .array()
      .notNull()
      .default(sql`'{}'`),
    nightKey: text('night_key'),
    nightSpendUsd: numeric('night_spend_usd', { precision: 8, scale: 4 }).notNull().default('0'),
    linkProposals: jsonb('link_proposals')
      .$type<LinkProposal[]>()
      .notNull()
      .default(sql`'[]'::jsonb`),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [check('news_story_editor_state_single_row_check', sql`${table.id} = 1`)],
)
export type NewsStoryEditorStateRow = typeof newsStoryEditorState.$inferSelect

export const newsStoryDrafts = pgTable(
  'news_story_drafts',
  {
    id: bigserial('id', { mode: 'number' }).primaryKey(),
    /** Night key (6 am to 6 am America/Edmonton), YYYY-MM-DD. */
    night: text('night').notNull(),
    origin: text('origin').$type<DraftOrigin>().notNull(),
    status: text('status').$type<DraftStatus>().notNull(),
    authorKind: text('author_kind').$type<'reporter' | 'fo'>().notNull(),
    authorId: text('author_id').notNull(),
    /** 1 to 2000 characters (one Discord message). */
    body: text('body').notNull(),
    replyToMessageId: text('reply_to_message_id'),
    groupKey: text('group_key'),
    /** A memory event draft with its two dates as ISO text (see the queries). */
    factToSave: jsonb('fact_to_save').$type<Record<string, unknown>>(),
    /** At most 300 characters; may be empty. */
    why: text('why').notNull().default(''),
    dmMessageId: text('dm_message_id'),
    postedMessageId: text('posted_message_id'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index('news_story_drafts_status_night_idx').on(table.status, table.night),
    check('news_story_drafts_night_check', sql.raw(`"night" ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$'`)),
    check('news_story_drafts_origin_check', sql.raw(`"origin" IN (${sqlList(DRAFT_ORIGINS)})`)),
    check('news_story_drafts_status_check', sql.raw(`"status" IN (${sqlList(DRAFT_STATUSES)})`)),
    check(
      'news_story_drafts_author_check',
      sql.raw(
        `("author_kind" = 'reporter' AND "author_id" IN (${sqlList(REPORTER_IDS)})) OR ("author_kind" = 'fo' AND "author_id" IN (${sqlList(FO_AUTHOR_IDS)}))`,
      ),
    ),
    check('news_story_drafts_body_check', sql`char_length(${table.body}) BETWEEN 1 AND 2000`),
    check('news_story_drafts_why_check', sql`char_length(${table.why}) <= 300`),
  ],
)
export type NewsStoryDraftRow = typeof newsStoryDrafts.$inferSelect
