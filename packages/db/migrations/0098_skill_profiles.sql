-- Migration: skill_profiles (the numbers behind the Overall section of the player page; nothing visible yet)
-- Task: docs/tasks/2026-12-22-worker-skill-profiles.md; plan Task 2 of
--   docs/superpowers/plans/2026-12-21-overall-player-section.md; design in
--   docs/superpowers/specs/2026-12-21-overall-player-section-design.md
--
-- What it adds (hand-written, idempotent; nothing existing is changed or deleted):
--   skill_profiles  one row per version, title and player: the latest profile only (the Overall, its
--                   rank, the plain stats against the average opponent, the points behind each score,
--                   recent form and the arrow) as one jsonb `detail`. The worker replaces all rows of
--                   a version and title after it saves the Overalls; `after_match_id` is the last
--                   counted game the profile includes. The page (Part 2) only reads it.
--   The foreign keys to skill_versions, players and matches CASCADE: a quarantined game (or a deleted
--   player or version) takes the rows away and never blocks the delete; the next worker pass writes
--   them again (it writes when the title has no profile rows).
--   No GRANT needed: eanhl_app gets every table that `eanhl` creates in public through the default
--   privileges set by 0094 (SELECT, INSERT, UPDATE, DELETE). No sequence. So apply this file as `eanhl`.
--   Needs 0097 (skill_versions).
--
-- HOW TO APPLY - HAND-APPLIED (journal frozen at 0045; same form as 0097):
--   docker exec -i -e PGOPTIONS="-c lock_timeout=5s -c statement_timeout=30s" \
--     eanhl-team-website-db-1 psql -U eanhl -d <database> -v ON_ERROR_STOP=1 -f - \
--     < packages/db/migrations/0098_skill_profiles.sql
-- Safe to run twice. Take a fresh backup first. Do a BEGIN ... ROLLBACK parse run before the real apply
-- (rollout, operator's OK). DEPLOY ORDER: apply this migration, then deploy `worker` (old code ignores
-- the table), then run `skill-recompute --title <slug>` for each title with a version (it writes the
-- profiles). Do not apply it during a game night.
--
-- ROLLBACK (run AFTER the code is rolled back; it removes only what 0098 added):
--   DROP TABLE IF EXISTS "skill_profiles";

BEGIN;

SET LOCAL lock_timeout = '5s';

CREATE TABLE IF NOT EXISTS "skill_profiles" (
  "version_id" integer NOT NULL REFERENCES "skill_versions" ("id") ON DELETE CASCADE,
  "game_title_id" integer NOT NULL REFERENCES "game_titles" ("id"),
  "player_id" integer NOT NULL REFERENCES "players" ("id") ON DELETE CASCADE,
  "after_match_id" bigint NOT NULL REFERENCES "matches" ("id") ON DELETE CASCADE,
  "games" integer NOT NULL,
  "detail" jsonb NOT NULL,
  "updated_at" timestamp with time zone DEFAULT now() NOT NULL,
  CONSTRAINT "skill_profiles_pk"
    PRIMARY KEY ("version_id", "game_title_id", "player_id")
);

-- The cascade from matches (the primary key starts with version_id).
CREATE INDEX IF NOT EXISTS "skill_profiles_after_match_idx"
  ON "skill_profiles" ("after_match_id");

COMMIT;

SELECT
  to_regclass('public.skill_profiles') IS NOT NULL AS "profiles_table",
  (SELECT count(*) FROM "skill_profiles") AS "profile_rows";
