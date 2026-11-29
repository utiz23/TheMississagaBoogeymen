-- Migration: Bot memory, rollout step 2 (claims: two switches and the claim run markers)
-- Task: docs/tasks/2026-11-30-memory-step2.md (plan task C3), design docs/superpowers/specs/2026-11-29-bot-memory-design.md
--
-- What it adds (hand-written, idempotent; nothing is deleted or changed in an existing row):
--   1. news_memory_settings.claims_extract: kill switch for claim extraction (no model call, no spend
--      while OFF). Default OFF.
--   2. news_memory_settings.claims_to_writers: stored claim and contradicted lines reach writers.
--      Default OFF. The step-1 master switch "to_writers" still gates everything.
--   3. news_memory_claim_runs: one marker per mined answer, so an answer is mined once.
--      status done (also 0 claims) | skipped (permanent reason) | failed (retry up to 3 times, CLI only).
--      source scrum | interview | reply; answer_id is the id in that source's answer table
--      (no foreign key: the answer tables differ). UNIQUE (source, answer_id).
--   No new event kind, source or trust value is needed: the 0091 CHECKs already hold them.
--   The source and status lists in the CHECKs equal CLAIM_SOURCE_KINDS and CLAIM_RUN_STATUSES in
--   packages/db/src/news/memory/claim-types.ts (a test pins this). The four new audit kinds
--   (memory_claim_confirm, memory_claim_reject, memory_event_add, memory_claims_switch) need no SQL:
--   news_press_box_audit has no CHECK on kind.
--
-- HOW TO APPLY - HAND-APPLIED (journal frozen at 0045; same form as 0088 to 0091):
--   docker exec -i -e PGOPTIONS="-c lock_timeout=5s -c statement_timeout=30s" \
--     eanhl-team-website-db-1 psql -U eanhl -d <database> -v ON_ERROR_STOP=1 -f - \
--     < packages/db/migrations/0092_news_memory_claims.sql
-- Needs 0091 (news_memory_settings). Safe to run twice.
-- DEPLOY ORDER: apply this migration, then deploy web, then the news and press services (old code ignores the new objects).
--
-- ROLLBACK (run AFTER the code is rolled back; it removes only what 0092 added):
--   BEGIN;
--   DROP TABLE IF EXISTS "news_memory_claim_runs";
--   ALTER TABLE "news_memory_settings" DROP COLUMN IF EXISTS "claims_to_writers";
--   ALTER TABLE "news_memory_settings" DROP COLUMN IF EXISTS "claims_extract";
--   COMMIT;

BEGIN;

SET LOCAL lock_timeout = '5s';

-- 1 and 2. The two claim switches (default off). The existing row (id = 1) takes the default.
ALTER TABLE "news_memory_settings" ADD COLUMN IF NOT EXISTS "claims_extract" boolean DEFAULT false NOT NULL;
ALTER TABLE "news_memory_settings" ADD COLUMN IF NOT EXISTS "claims_to_writers" boolean DEFAULT false NOT NULL;

-- 3. The claim run markers.
CREATE TABLE IF NOT EXISTS "news_memory_claim_runs" (
  "id" bigserial PRIMARY KEY NOT NULL,
  "source" text NOT NULL,
  "answer_id" bigint NOT NULL,
  "status" text NOT NULL,
  "attempts" smallint DEFAULT 1 NOT NULL,
  "claims" smallint DEFAULT 0 NOT NULL,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  "updated_at" timestamp with time zone DEFAULT now() NOT NULL
);

CREATE UNIQUE INDEX IF NOT EXISTS "news_memory_claim_runs_source_answer_uniq"
  ON "news_memory_claim_runs" ("source", "answer_id");

DO $$ BEGIN
  ALTER TABLE "news_memory_claim_runs" DROP CONSTRAINT IF EXISTS "news_memory_claim_runs_source_check";
  ALTER TABLE "news_memory_claim_runs" ADD CONSTRAINT "news_memory_claim_runs_source_check"
    CHECK ("source" IN ('scrum', 'interview', 'reply'));
  ALTER TABLE "news_memory_claim_runs" DROP CONSTRAINT IF EXISTS "news_memory_claim_runs_status_check";
  ALTER TABLE "news_memory_claim_runs" ADD CONSTRAINT "news_memory_claim_runs_status_check"
    CHECK ("status" IN ('done', 'skipped', 'failed'));
END $$;

COMMIT;
