-- Migration: Pretend contracts, in-depth explanation per deal
-- Task: docs/tasks/2026-11-29-web-contracts-v2.md ("why" section); builds on 0088 and 0089.
--
-- What it adds (hand-written, idempotent; nothing is deleted or changed):
--   player_contracts.explanation  text, nullable, at most 4000 characters. The long, plain-English
--   reason for a deal, built by the pure size rule when the deal is sized: the stat history used, the
--   position group and rank, the value and its band, why this cap hit and term, the chain of earlier
--   deals and the special rules that applied. PRIVATE, like gm_note and why: the admin page reads it,
--   no public read selects it. The short "why" (600 characters at most) stays as it is.
--   Existing rows keep NULL.
--
-- HOW TO APPLY - HAND-APPLIED (journal frozen at 0045; same form as 0088 and 0089):
--   docker exec -i -e PGOPTIONS="-c lock_timeout=5s -c statement_timeout=30s" \
--     eanhl-team-website-db-1 psql -U eanhl -d <database> -v ON_ERROR_STOP=1 -f - \
--     < packages/db/migrations/0090_contract_explanations.sql
-- Needs 0088. DEPLOY ORDER: apply this migration first, then deploy the web app (the new admin and
-- backfill code reads and writes the column; the old code ignores it).
--
-- ROLLBACK (run AFTER the code is rolled back; it drops every stored explanation):
--   BEGIN;
--   ALTER TABLE "player_contracts" DROP CONSTRAINT IF EXISTS "player_contracts_explanation_check";
--   ALTER TABLE "player_contracts" DROP COLUMN IF EXISTS "explanation";
--   COMMIT;

BEGIN;

SET LOCAL lock_timeout = '5s';

ALTER TABLE "player_contracts" ADD COLUMN IF NOT EXISTS "explanation" text;

DO $$ BEGIN
  ALTER TABLE "player_contracts" DROP CONSTRAINT IF EXISTS "player_contracts_explanation_check";
  ALTER TABLE "player_contracts" ADD CONSTRAINT "player_contracts_explanation_check"
    CHECK ("explanation" IS NULL OR char_length("explanation") <= 4000);
END $$;

COMMIT;
