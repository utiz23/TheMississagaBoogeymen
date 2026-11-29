-- Migration: Pretend contracts v2 (NHL cap, club seasons, AI deals)
-- Task: docs/tasks/2026-11-29-web-contracts-v2.md   (builds on 0088_player_contracts.sql)
--
-- What it adds (hand-written, idempotent; nothing is deleted, the 7 approved deals stay valid):
--   1. club_seasons: the club season calendar. One EASHL club season ends with Club Finals and
--      lasts about 70 days; a title holds about five. Seeded here: NHL 22 to NHL 26 as ESTIMATED
--      seasons (each title's year split into 5 equal parts in whole days; launch dates are the
--      public release dates, NHL 26 uses game_titles.launched_at 2025-10-01), NHL 27 from the
--      published dates (Season 1 2026-09-04 to 2026-11-19, Season 2 from 2026-11-19, end open).
--      Rows are matched to titles by game_titles.release_order. The GM sets a season's end and
--      starts the next season on /admin/contracts.
--   2. player_contracts, extended. A term now counts CLUB SEASONS (column length_years keeps its name;
--      its meaning moves from "titles" to "seasons"):
--        signed_season_id  the season the deal starts in. Backfilled for the existing rows to Season 1
--                          of their signing title, then NOT NULL.
--        batch             which backfill wrote the row (NULL for a deal made on the admin page).
--        is_ai             true for AI deals (AI skaters, AI goalies, Jimmy Cap).
--        ai_name, ai_jersey, ai_side, ai_position   an AI skater has no players row: player_id is NULL
--                          and ai_name is set. A check makes exactly one of the two true. Jersey, side
--                          and position are optional (position text such as LD, RD, W; from the GM).
--      Checks widened or added: cap_hit 850000 to 20800000 (NHL league minimum and the 20% maximum
--      for 2026-27; every existing row is 850000 or more), length_years 1 to 20 (the app allows
--      1 to 7, except one final-year entry-level deal), entry-level cap_hit at most 1000000,
--      the owner check above. Two partial unique indexes keep one approved deal and one open
--      proposal per AI name.
--   Nothing is deleted. The 7 approved deals stay approved until the GM's "Approve all" replaces
--   them with the generated deals (they become history).
--
-- HOW TO APPLY - HAND-APPLIED (journal frozen at 0045; same form as 0088):
--   docker exec -i -e PGOPTIONS="-c lock_timeout=5s -c statement_timeout=30s" \
--     eanhl-team-website-db-1 psql -U eanhl -d <database> -v ON_ERROR_STOP=1 -f - \
--     < packages/db/migrations/0089_contracts_v2.sql
-- Needs 0088, game_titles (with release_order 22 to 27 set), players.
-- DEPLOY ORDER: apply this migration, then deploy the web app. The old web reads still work on
--   the new schema (they select the old columns). The new web reads need this migration.
--
-- ROLLBACK (run AFTER the code is rolled back; it removes only what 0089 added):
--   BEGIN;
--   DELETE FROM "player_contracts" WHERE "player_id" IS NULL;      -- AI skater deals
--   DROP INDEX IF EXISTS "player_contracts_ai_one_approved";
--   DROP INDEX IF EXISTS "player_contracts_ai_one_proposed";
--   ALTER TABLE "player_contracts"
--     DROP CONSTRAINT IF EXISTS "player_contracts_owner_check",
--     DROP CONSTRAINT IF EXISTS "player_contracts_ai_side_check",
--     DROP CONSTRAINT IF EXISTS "player_contracts_elc_cap_check";
--   ALTER TABLE "player_contracts" ALTER COLUMN "player_id" SET NOT NULL;
--   ALTER TABLE "player_contracts" DROP COLUMN IF EXISTS "signed_season_id", DROP COLUMN IF EXISTS "batch",
--     DROP COLUMN IF EXISTS "is_ai", DROP COLUMN IF EXISTS "ai_name", DROP COLUMN IF EXISTS "ai_jersey",
--     DROP COLUMN IF EXISTS "ai_side", DROP COLUMN IF EXISTS "ai_position";
--   -- restore the 0088 checks (cap 100000-20000000, length 1-8) only if no deal breaks them:
--   DROP TABLE IF EXISTS "club_seasons";
--   COMMIT;

BEGIN;

SET LOCAL lock_timeout = '5s';

-- 1. The season calendar.
CREATE TABLE IF NOT EXISTS "club_seasons" (
  "id" serial PRIMARY KEY NOT NULL,
  "game_title_id" integer NOT NULL REFERENCES "game_titles"("id"),
  "number" smallint NOT NULL,
  "starts_at" timestamp with time zone NOT NULL,
  "ends_at" timestamp with time zone,
  "estimated" boolean DEFAULT false NOT NULL
);

CREATE UNIQUE INDEX IF NOT EXISTS "club_seasons_title_number_uniq"
  ON "club_seasons" ("game_title_id", "number");
CREATE INDEX IF NOT EXISTS "club_seasons_starts_idx" ON "club_seasons" ("starts_at");

DO $$ BEGIN
  ALTER TABLE "club_seasons" DROP CONSTRAINT IF EXISTS "club_seasons_number_check";
  ALTER TABLE "club_seasons" ADD CONSTRAINT "club_seasons_number_check"
    CHECK ("number" BETWEEN 1 AND 9);
  ALTER TABLE "club_seasons" DROP CONSTRAINT IF EXISTS "club_seasons_dates_check";
  ALTER TABLE "club_seasons" ADD CONSTRAINT "club_seasons_dates_check"
    CHECK ("ends_at" IS NULL OR "ends_at" > "starts_at");
END $$;

-- Seed (title release order, season number, start, end, estimated). Existing rows are kept.
INSERT INTO "club_seasons" ("game_title_id", "number", "starts_at", "ends_at", "estimated")
SELECT gt."id", v.num, v.starts::timestamp AT TIME ZONE 'UTC', v.ends::timestamp AT TIME ZONE 'UTC', v.est
FROM (VALUES
  (22, 1, '2021-10-15', '2021-12-27', true),
  (22, 2, '2021-12-27', '2022-03-10', true),
  (22, 3, '2022-03-10', '2022-05-21', true),
  (22, 4, '2022-05-21', '2022-08-02', true),
  (22, 5, '2022-08-02', '2022-10-14', true),
  (23, 1, '2022-10-14', '2022-12-24', true),
  (23, 2, '2022-12-24', '2023-03-06', true),
  (23, 3, '2023-03-06', '2023-05-16', true),
  (23, 4, '2023-05-16', '2023-07-27', true),
  (23, 5, '2023-07-27', '2023-10-06', true),
  (24, 1, '2023-10-06', '2023-12-18', true),
  (24, 2, '2023-12-18', '2024-02-29', true),
  (24, 3, '2024-02-29', '2024-05-11', true),
  (24, 4, '2024-05-11', '2024-07-23', true),
  (24, 5, '2024-07-23', '2024-10-04', true),
  (25, 1, '2024-10-04', '2024-12-15', true),
  (25, 2, '2024-12-15', '2025-02-26', true),
  (25, 3, '2025-02-26', '2025-05-09', true),
  (25, 4, '2025-05-09', '2025-07-21', true),
  (25, 5, '2025-07-21', '2025-10-01', true),
  (26, 1, '2025-10-01', '2025-12-08', true),
  (26, 2, '2025-12-08', '2026-02-13', true),
  (26, 3, '2026-02-13', '2026-04-22', true),
  (26, 4, '2026-04-22', '2026-06-28', true),
  (26, 5, '2026-06-28', '2026-09-04', true),
  (27, 1, '2026-09-04', '2026-11-19', false),
  (27, 2, '2026-11-19', NULL, false)
) AS v(ord, num, starts, ends, est)
JOIN "game_titles" gt ON gt."release_order" = v.ord
ON CONFLICT ("game_title_id", "number") DO NOTHING;

-- 2. player_contracts: seasons, AI deals.
ALTER TABLE "player_contracts" ALTER COLUMN "player_id" DROP NOT NULL;
ALTER TABLE "player_contracts" ADD COLUMN IF NOT EXISTS "ai_name" text;
ALTER TABLE "player_contracts" ADD COLUMN IF NOT EXISTS "ai_jersey" smallint;
ALTER TABLE "player_contracts" ADD COLUMN IF NOT EXISTS "ai_side" text;
ALTER TABLE "player_contracts" ADD COLUMN IF NOT EXISTS "ai_position" text;
ALTER TABLE "player_contracts" ADD COLUMN IF NOT EXISTS "is_ai" boolean DEFAULT false NOT NULL;
ALTER TABLE "player_contracts" ADD COLUMN IF NOT EXISTS "batch" text;
ALTER TABLE "player_contracts" ADD COLUMN IF NOT EXISTS "signed_season_id" integer
  REFERENCES "club_seasons"("id");

-- The existing deals start in Season 1 of their signing title (their length now counts seasons).
UPDATE "player_contracts" c
SET "signed_season_id" = (
  SELECT cs."id" FROM "club_seasons" cs
  WHERE cs."game_title_id" = c."signed_title_id" ORDER BY cs."number" LIMIT 1
)
WHERE c."signed_season_id" IS NULL;

-- Fails (and rolls the whole migration back) if a deal was signed in a title with no season.
ALTER TABLE "player_contracts" ALTER COLUMN "signed_season_id" SET NOT NULL;

DO $$ BEGIN
  ALTER TABLE "player_contracts" DROP CONSTRAINT IF EXISTS "player_contracts_cap_hit_check";
  ALTER TABLE "player_contracts" ADD CONSTRAINT "player_contracts_cap_hit_check"
    CHECK ("cap_hit" BETWEEN 850000 AND 20800000);
  ALTER TABLE "player_contracts" DROP CONSTRAINT IF EXISTS "player_contracts_length_check";
  ALTER TABLE "player_contracts" ADD CONSTRAINT "player_contracts_length_check"
    CHECK ("length_years" BETWEEN 1 AND 20);
  ALTER TABLE "player_contracts" DROP CONSTRAINT IF EXISTS "player_contracts_elc_cap_check";
  ALTER TABLE "player_contracts" ADD CONSTRAINT "player_contracts_elc_cap_check"
    CHECK ("contract_type" <> 'entry-level' OR "cap_hit" <= 1000000);
  ALTER TABLE "player_contracts" DROP CONSTRAINT IF EXISTS "player_contracts_owner_check";
  ALTER TABLE "player_contracts" ADD CONSTRAINT "player_contracts_owner_check"
    CHECK (("player_id" IS NOT NULL AND "ai_name" IS NULL)
        OR ("player_id" IS NULL AND "ai_name" IS NOT NULL AND "is_ai"));
  ALTER TABLE "player_contracts" DROP CONSTRAINT IF EXISTS "player_contracts_ai_side_check";
  ALTER TABLE "player_contracts" ADD CONSTRAINT "player_contracts_ai_side_check"
    CHECK ("ai_side" IS NULL OR "ai_side" IN ('home', 'away'));
  ALTER TABLE "player_contracts" DROP CONSTRAINT IF EXISTS "player_contracts_ai_position_check";
  ALTER TABLE "player_contracts" ADD CONSTRAINT "player_contracts_ai_position_check"
    CHECK ("ai_position" IS NULL OR char_length("ai_position") <= 8);
END $$;

-- One approved deal and one open proposal per AI skater name (the player_id indexes ignore NULLs).
CREATE UNIQUE INDEX IF NOT EXISTS "player_contracts_ai_one_approved"
  ON "player_contracts" (lower("ai_name")) WHERE "status" = 'approved' AND "ai_name" IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS "player_contracts_ai_one_proposed"
  ON "player_contracts" (lower("ai_name")) WHERE "status" = 'proposed' AND "ai_name" IS NOT NULL;

COMMIT;
