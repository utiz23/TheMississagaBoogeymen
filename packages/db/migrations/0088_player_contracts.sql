-- Migration: Pretend player contracts (part A), the deals the GM approves
-- Task: docs/tasks/2026-11-28-web-contracts-a.md
--
-- What it adds (hand-written, idempotent):
--   1. player_contracts: one row per deal. A deal is a player, a type (entry-level, two-way or
--      one-way), a cap hit in whole dollars, a length in years (1 to 8) and the game title it was
--      signed in (game_titles.release_order gives the order). Years left are NOT stored: the web app
--      computes them as "length minus the titles that passed since the signing title", so a new NHL
--      title runs every deal down one year with no yearly job. A deal with 0 years left is a free
--      agent.
--        status       'proposed' (the site's proposal, not shown anywhere public),
--                     'approved' (the GM said yes: the only status the public pages read),
--                     'replaced' (an older deal or proposal; kept as history)
--        proposed_by  'site' (the rule in apps/web/src/lib/contracts) or 'gm' (the GM typed the deal)
--        why          the rule's reason text for a site proposal (NULL on a GM deal)
--        gm_note      the GM's private note (admin page only)
--        approved_at  set when the status becomes 'approved'
--        replaced_at  set when the status becomes 'replaced'
--   2. Two partial unique indexes: at most one approved deal and at most one open proposal per
--      player.
--   Nothing is seeded. No deal shows on the site until the GM approves one on /admin/contracts.
--
-- HOW TO APPLY - HAND-APPLIED (journal frozen at 0045; same form as 0083 and 0087):
--   docker exec -i -e PGOPTIONS="-c lock_timeout=5s -c statement_timeout=30s" \
--     eanhl-team-website-db-1 psql -U eanhl -d <database> -v ON_ERROR_STOP=1 -f - \
--     < packages/db/migrations/0088_player_contracts.sql
-- Needs players and game_titles.
-- DEPLOY ORDER: apply this migration (an empty table), then deploy the web app. The public pages
-- read the table and show nothing while it is empty; a missing table fails soft there.
--
-- ROLLBACK (run AFTER the code is rolled back; it drops every deal and proposal):
--   BEGIN;
--   DROP TABLE IF EXISTS "player_contracts";
--   COMMIT;

BEGIN;

SET LOCAL lock_timeout = '5s';

-- 1. The deals.
CREATE TABLE IF NOT EXISTS "player_contracts" (
  "id" serial PRIMARY KEY NOT NULL,
  "player_id" integer NOT NULL REFERENCES "players"("id"),
  "contract_type" text NOT NULL,
  "cap_hit" integer NOT NULL,
  "length_years" smallint NOT NULL,
  "signed_title_id" integer NOT NULL REFERENCES "game_titles"("id"),
  "status" text NOT NULL,
  "proposed_by" text NOT NULL,
  "why" text,
  "gm_note" text,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  "approved_at" timestamp with time zone,
  "replaced_at" timestamp with time zone
);

DO $$ BEGIN
  ALTER TABLE "player_contracts" DROP CONSTRAINT IF EXISTS "player_contracts_type_check";
  ALTER TABLE "player_contracts" ADD CONSTRAINT "player_contracts_type_check"
    CHECK ("contract_type" IN ('entry-level', 'two-way', 'one-way'));
  ALTER TABLE "player_contracts" DROP CONSTRAINT IF EXISTS "player_contracts_cap_hit_check";
  ALTER TABLE "player_contracts" ADD CONSTRAINT "player_contracts_cap_hit_check"
    CHECK ("cap_hit" BETWEEN 100000 AND 20000000);
  ALTER TABLE "player_contracts" DROP CONSTRAINT IF EXISTS "player_contracts_length_check";
  ALTER TABLE "player_contracts" ADD CONSTRAINT "player_contracts_length_check"
    CHECK ("length_years" BETWEEN 1 AND 8);
  ALTER TABLE "player_contracts" DROP CONSTRAINT IF EXISTS "player_contracts_status_check";
  ALTER TABLE "player_contracts" ADD CONSTRAINT "player_contracts_status_check"
    CHECK ("status" IN ('proposed', 'approved', 'replaced'));
  ALTER TABLE "player_contracts" DROP CONSTRAINT IF EXISTS "player_contracts_proposed_by_check";
  ALTER TABLE "player_contracts" ADD CONSTRAINT "player_contracts_proposed_by_check"
    CHECK ("proposed_by" IN ('site', 'gm'));
  ALTER TABLE "player_contracts" DROP CONSTRAINT IF EXISTS "player_contracts_approved_at_check";
  ALTER TABLE "player_contracts" ADD CONSTRAINT "player_contracts_approved_at_check"
    CHECK ("status" <> 'approved' OR "approved_at" IS NOT NULL);
  ALTER TABLE "player_contracts" DROP CONSTRAINT IF EXISTS "player_contracts_text_check";
  ALTER TABLE "player_contracts" ADD CONSTRAINT "player_contracts_text_check"
    CHECK (("why" IS NULL OR char_length("why") <= 600) AND ("gm_note" IS NULL OR char_length("gm_note") <= 300));
END $$;

-- 2. At most one approved deal and one open proposal per player.
CREATE UNIQUE INDEX IF NOT EXISTS "player_contracts_one_approved"
  ON "player_contracts" ("player_id") WHERE "status" = 'approved';
CREATE UNIQUE INDEX IF NOT EXISTS "player_contracts_one_proposed"
  ON "player_contracts" ("player_id") WHERE "status" = 'proposed';
CREATE INDEX IF NOT EXISTS "player_contracts_player_idx"
  ON "player_contracts" ("player_id", "id" DESC);

COMMIT;
