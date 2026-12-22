import { sql } from 'drizzle-orm'
import {
  bigint,
  bigserial,
  boolean,
  check,
  doublePrecision,
  index,
  integer,
  jsonb,
  numeric,
  pgTable,
  primaryKey,
  serial,
  smallint,
  text,
  timestamp,
  uniqueIndex,
} from 'drizzle-orm/pg-core'
import type {
  PositionGroup,
  ReferenceGroup,
  SkillProfileDetail,
  SkillRecipe,
} from '../skill/index.js'
import { gameTitles } from './game-titles.js'
import { matches } from './matches.js'
import { players } from './players.js'

export const SKILL_SIDES = ['us', 'opp'] as const
export type SkillSide = (typeof SKILL_SIDES)[number]
export const SKILL_SCOPES = ['main', 'C', 'W', 'D'] as const
export type SkillScope = (typeof SKILL_SCOPES)[number]

/**
 * A recipe plus its comparison group, per title (migration 0097, hand-applied; task skill-store).
 * A row is never edited, only made active or not. At most one active version per title.
 */
export const skillVersions = pgTable(
  'skill_versions',
  {
    id: serial('id').primaryKey(),
    gameTitleId: integer('game_title_id')
      .notNull()
      .references(() => gameTitles.id),
    recipeKey: text('recipe_key').notNull(),
    recipe: jsonb('recipe').$type<SkillRecipe>().notNull(),
    reference: jsonb('reference').$type<ReferenceGroup>().notNull(),
    isActive: boolean('is_active').notNull().default(false),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex('skill_versions_one_active_per_title')
      .on(table.gameTitleId)
      .where(sql`${table.isActive}`),
  ],
)

/**
 * The three part scores and the new game score of one skater line (ours or an opponent's).
 * `us` rows carry only `player_id`, `opp` rows only `ea_player_id`. The foreign keys cascade, so a
 * quarantined game (or a deleted player or version) takes its rows away and never blocks the delete.
 */
export const skillGameScores = pgTable(
  'skill_game_scores',
  {
    id: bigserial('id', { mode: 'number' }).primaryKey(),
    versionId: integer('version_id')
      .notNull()
      .references(() => skillVersions.id, { onDelete: 'cascade' }),
    matchId: bigint('match_id', { mode: 'number' })
      .notNull()
      .references(() => matches.id, { onDelete: 'cascade' }),
    side: text('side').$type<SkillSide>().notNull(),
    playerId: integer('player_id').references(() => players.id, { onDelete: 'cascade' }),
    eaPlayerId: text('ea_player_id'),
    positionGroup: text('position_group').$type<PositionGroup>().notNull(),
    offence: doublePrecision('offence').notNull(),
    defence: doublePrecision('defence').notNull(),
    possession: doublePrecision('possession').notNull(),
    /** The capped steps from the average opponent, per ingredient (says why a part is high or low). */
    ingredients: jsonb('ingredients').$type<Record<string, number>>().notNull(),
    gameScore: doublePrecision('game_score').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    check('skill_game_scores_side_check', sql`${table.side} IN ('us', 'opp')`),
    check('skill_game_scores_position_check', sql`${table.positionGroup} IN ('C', 'W', 'D')`),
    check(
      'skill_game_scores_identity_check',
      sql`(${table.side} = 'us' AND ${table.playerId} IS NOT NULL AND ${table.eaPlayerId} IS NULL)
        OR (${table.side} = 'opp' AND ${table.eaPlayerId} IS NOT NULL AND ${table.playerId} IS NULL)`,
    ),
    uniqueIndex('skill_game_scores_us_uniq')
      .on(table.versionId, table.matchId, table.playerId)
      .where(sql`${table.side} = 'us'`),
    uniqueIndex('skill_game_scores_opp_uniq')
      .on(table.versionId, table.matchId, table.eaPlayerId)
      .where(sql`${table.side} = 'opp'`),
    index('skill_game_scores_match_idx').on(table.matchId),
  ],
)

/**
 * One saved copy of every player's Overall after each game (`after_match_id`), so a chart or an
 * arrow ("10 counted games ago") can be read later. Under the minimum number of games the row keeps
 * `games` and the four numbers are all NULL: no page can show a number by mistake.
 */
export const skillOveralls = pgTable(
  'skill_overalls',
  {
    versionId: integer('version_id')
      .notNull()
      .references(() => skillVersions.id, { onDelete: 'cascade' }),
    gameTitleId: integer('game_title_id')
      .notNull()
      .references(() => gameTitles.id),
    afterMatchId: bigint('after_match_id', { mode: 'number' })
      .notNull()
      .references(() => matches.id, { onDelete: 'cascade' }),
    playerId: integer('player_id')
      .notNull()
      .references(() => players.id, { onDelete: 'cascade' }),
    scope: text('scope').$type<SkillScope>().notNull(),
    games: integer('games').notNull(),
    overall: numeric('overall', { precision: 5, scale: 2, mode: 'number' }),
    offence: numeric('offence', { precision: 5, scale: 2, mode: 'number' }),
    defence: numeric('defence', { precision: 5, scale: 2, mode: 'number' }),
    possession: numeric('possession', { precision: 5, scale: 2, mode: 'number' }),
    /** Shared ranks (1, 1, 3). Only for `main`, and only when there is a number. */
    rank: smallint('rank'),
  },
  (table) => [
    primaryKey({
      name: 'skill_overalls_pk',
      columns: [
        table.versionId,
        table.gameTitleId,
        table.afterMatchId,
        table.playerId,
        table.scope,
      ],
    }),
    check('skill_overalls_scope_check', sql`${table.scope} IN ('main', 'C', 'W', 'D')`),
    check(
      'skill_overalls_numbers_check',
      sql`(${table.overall} IS NULL) = (${table.offence} IS NULL)
        AND (${table.overall} IS NULL) = (${table.defence} IS NULL)
        AND (${table.overall} IS NULL) = (${table.possession} IS NULL)`,
    ),
    check(
      'skill_overalls_rank_check',
      sql`${table.rank} IS NULL OR (${table.scope} = 'main' AND ${table.overall} IS NOT NULL)`,
    ),
    index('skill_overalls_after_match_idx').on(table.afterMatchId),
  ],
)

/**
 * The profile behind the Overall section of the player page (migration 0098; task skill-profiles):
 * one row per version, title and player, the latest only. The worker replaces all rows of a version
 * and title after it saves the Overalls (`after_match_id` = the last counted game). The page only
 * reads them. `detail` is a `SkillProfileDetail`; no number in it is NaN or infinite.
 */
export const skillProfiles = pgTable(
  'skill_profiles',
  {
    versionId: integer('version_id')
      .notNull()
      .references(() => skillVersions.id, { onDelete: 'cascade' }),
    gameTitleId: integer('game_title_id')
      .notNull()
      .references(() => gameTitles.id),
    playerId: integer('player_id')
      .notNull()
      .references(() => players.id, { onDelete: 'cascade' }),
    afterMatchId: bigint('after_match_id', { mode: 'number' })
      .notNull()
      .references(() => matches.id, { onDelete: 'cascade' }),
    games: integer('games').notNull(),
    detail: jsonb('detail').$type<SkillProfileDetail>().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    primaryKey({
      name: 'skill_profiles_pk',
      columns: [table.versionId, table.gameTitleId, table.playerId],
    }),
    index('skill_profiles_after_match_idx').on(table.afterMatchId),
  ],
)

export type SkillVersionRow = typeof skillVersions.$inferSelect
export type SkillGameScoreRow = typeof skillGameScores.$inferSelect
export type SkillOverallRow = typeof skillOveralls.$inferSelect
export type SkillProfileRow = typeof skillProfiles.$inferSelect
