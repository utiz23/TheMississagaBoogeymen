-- Migration: skill_scores (part scores, the new game score and the Overall; nothing visible yet)
-- Task: docs/tasks/2026-12-19-worker-skill-store.md; plan Task 4 of
--   docs/superpowers/plans/2026-12-19-overall-and-game-score.md; design in
--   docs/superpowers/specs/2026-12-19-overall-and-game-score-design.md
--
-- What it adds (hand-written, idempotent; nothing existing is changed or deleted):
--   skill_versions     one recipe plus its comparison group per title; a row is never edited, only made
--                      active or not. At most one ACTIVE version per title (partial unique index).
--   skill_game_scores  the three part scores and the new game score of one skater line of one game under
--                      one version. side 'us' has only player_id, side 'opp' has only ea_player_id.
--   skill_overalls     one saved copy of every player's Overall after each game (after_match_id), per
--                      scope (main, C, W, D). Under the minimum games the row keeps `games` and the four
--                      numbers are all NULL. `rank` only on 'main', shared ranks (1, 1, 3).
--   The foreign keys to matches, players and skill_versions CASCADE: a quarantined game (or a deleted
--   player or version) takes its rows away and never blocks the delete.
--   No GRANT needed: eanhl_app gets every table AND the sequence of each serial column through the
--   default privileges set by 0094 (SELECT, INSERT, UPDATE, DELETE on tables; USAGE, SELECT, UPDATE on
--   sequences, for objects that `eanhl` creates in public). So apply this file as `eanhl`.
--   Nothing reads these tables yet. The worker writes them after each 6s game once a version exists
--   and is active (`skill-recompute --title <slug> --new-version`); with no version it does nothing.
--
-- HOW TO APPLY - HAND-APPLIED (journal frozen at 0045; same form as 0096):
--   docker exec -i -e PGOPTIONS="-c lock_timeout=5s -c statement_timeout=30s" \
--     eanhl-team-website-db-1 psql -U eanhl -d <database> -v ON_ERROR_STOP=1 -f - \
--     < packages/db/migrations/0097_skill_scores.sql
-- Safe to run twice. Take a fresh backup first. Do a BEGIN ... ROLLBACK parse run before the real apply
-- (rollout, operator's OK). DEPLOY ORDER: apply this migration, then deploy `worker` (old code ignores
-- the tables), then run the back-fill tool. Do not apply it during a game night.
--
-- ROLLBACK (run AFTER the code is rolled back; it removes only what 0097 added):
--   DROP TABLE IF EXISTS "skill_overalls";
--   DROP TABLE IF EXISTS "skill_game_scores";
--   DROP TABLE IF EXISTS "skill_versions";

BEGIN;

SET LOCAL lock_timeout = '5s';

CREATE TABLE IF NOT EXISTS "skill_versions" (
  "id" serial PRIMARY KEY NOT NULL,
  "game_title_id" integer NOT NULL REFERENCES "game_titles" ("id"),
  "recipe_key" text NOT NULL,
  "recipe" jsonb NOT NULL,
  "reference" jsonb NOT NULL,
  "is_active" boolean DEFAULT false NOT NULL,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL
);

CREATE UNIQUE INDEX IF NOT EXISTS "skill_versions_one_active_per_title"
  ON "skill_versions" ("game_title_id")
  WHERE "is_active";

CREATE TABLE IF NOT EXISTS "skill_game_scores" (
  "id" bigserial PRIMARY KEY NOT NULL,
  "version_id" integer NOT NULL REFERENCES "skill_versions" ("id") ON DELETE CASCADE,
  "match_id" bigint NOT NULL REFERENCES "matches" ("id") ON DELETE CASCADE,
  "side" text NOT NULL,
  "player_id" integer REFERENCES "players" ("id") ON DELETE CASCADE,
  "ea_player_id" text,
  "position_group" text NOT NULL,
  "offence" double precision NOT NULL,
  "defence" double precision NOT NULL,
  "possession" double precision NOT NULL,
  "ingredients" jsonb NOT NULL,
  "game_score" double precision NOT NULL,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  CONSTRAINT "skill_game_scores_side_check"
    CHECK ("side" IN ('us', 'opp')),
  CONSTRAINT "skill_game_scores_position_check"
    CHECK ("position_group" IN ('C', 'W', 'D')),
  CONSTRAINT "skill_game_scores_identity_check"
    CHECK (
      ("side" = 'us' AND "player_id" IS NOT NULL AND "ea_player_id" IS NULL)
      OR ("side" = 'opp' AND "ea_player_id" IS NOT NULL AND "player_id" IS NULL)
    )
);

CREATE UNIQUE INDEX IF NOT EXISTS "skill_game_scores_us_uniq"
  ON "skill_game_scores" ("version_id", "match_id", "player_id")
  WHERE "side" = 'us';

CREATE UNIQUE INDEX IF NOT EXISTS "skill_game_scores_opp_uniq"
  ON "skill_game_scores" ("version_id", "match_id", "ea_player_id")
  WHERE "side" = 'opp';

-- The cascade from matches needs an index on match_id that does not start with version_id.
CREATE INDEX IF NOT EXISTS "skill_game_scores_match_idx"
  ON "skill_game_scores" ("match_id");

CREATE TABLE IF NOT EXISTS "skill_overalls" (
  "version_id" integer NOT NULL REFERENCES "skill_versions" ("id") ON DELETE CASCADE,
  "game_title_id" integer NOT NULL REFERENCES "game_titles" ("id"),
  "after_match_id" bigint NOT NULL REFERENCES "matches" ("id") ON DELETE CASCADE,
  "player_id" integer NOT NULL REFERENCES "players" ("id") ON DELETE CASCADE,
  "scope" text NOT NULL,
  "games" integer NOT NULL,
  "overall" numeric(5, 2),
  "offence" numeric(5, 2),
  "defence" numeric(5, 2),
  "possession" numeric(5, 2),
  "rank" smallint,
  CONSTRAINT "skill_overalls_pk"
    PRIMARY KEY ("version_id", "game_title_id", "after_match_id", "player_id", "scope"),
  CONSTRAINT "skill_overalls_scope_check"
    CHECK ("scope" IN ('main', 'C', 'W', 'D')),
  -- the four numbers are all NULL or all filled
  CONSTRAINT "skill_overalls_numbers_check"
    CHECK (
      ("overall" IS NULL) = ("offence" IS NULL)
      AND ("overall" IS NULL) = ("defence" IS NULL)
      AND ("overall" IS NULL) = ("possession" IS NULL)
    ),
  -- a rank only on 'main', and only with a number
  CONSTRAINT "skill_overalls_rank_check"
    CHECK ("rank" IS NULL OR ("scope" = 'main' AND "overall" IS NOT NULL))
);

-- The cascade from matches (the primary key starts with version_id).
CREATE INDEX IF NOT EXISTS "skill_overalls_after_match_idx"
  ON "skill_overalls" ("after_match_id");

COMMIT;

SELECT
  to_regclass('public.skill_versions') IS NOT NULL AS "versions_table",
  to_regclass('public.skill_game_scores') IS NOT NULL AS "scores_table",
  to_regclass('public.skill_overalls') IS NOT NULL AS "overalls_table",
  (SELECT count(*) FROM "skill_versions") AS "versions",
  (SELECT count(*) FROM "skill_game_scores") AS "score_rows",
  (SELECT count(*) FROM "skill_overalls") AS "overall_rows";
