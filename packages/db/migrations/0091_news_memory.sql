-- Migration: Bot memory, rollout step 1 (journal, storylines, offers, master switch)
-- Task: docs/tasks/2026-11-29-memory-step1.md (plan task 2), design docs/superpowers/specs/2026-11-29-bot-memory-design.md
--
-- What it adds (hand-written, idempotent; nothing is deleted or changed in an existing table):
--   1. news_memory_events: the journal. One row per thing worth remembering. dedupe_key is unique,
--      so every write is idempotent. data holds the numbers; text is rendered at read time.
--   2. news_memory_storylines: arcs derived from events. closed_by_gm = the GM closed it, never reopened.
--   3. news_memory_storyline_offers: which storyline was offered to which writer (freshness penalty).
--      is_test rows come from the dry run. Rows go with their storyline (ON DELETE CASCADE).
--   4. news_memory_settings: one row (id = 1), the master switch "memory to writers". Seeded OFF.
--      A missing table, a missing row or a failed read means OFF in the code.
--   The kind, source, trust, status and writer lists in the CHECKs equal the constants in
--   packages/db/src/news/memory/types.ts (a test pins this). Kinds for steps 2 and 3 are in the
--   lists now, so a later step needs no constraint change.
--
-- HOW TO APPLY - HAND-APPLIED (journal frozen at 0045; same form as 0088 to 0090):
--   docker exec -i -e PGOPTIONS="-c lock_timeout=5s -c statement_timeout=30s" \
--     eanhl-team-website-db-1 psql -U eanhl -d <database> -v ON_ERROR_STOP=1 -f - \
--     < packages/db/migrations/0091_news_memory.sql
-- Needs matches and game_titles. Safe to run twice.
-- DEPLOY ORDER: apply this migration, then deploy web, then the news service (old code ignores the tables).
--
-- ROLLBACK (run AFTER the code is rolled back; it removes only what 0091 added):
--   BEGIN;
--   DROP TABLE IF EXISTS "news_memory_settings";
--   DROP TABLE IF EXISTS "news_memory_storyline_offers";
--   DROP TABLE IF EXISTS "news_memory_storylines";
--   DROP TABLE IF EXISTS "news_memory_events";
--   COMMIT;

BEGIN;

SET LOCAL lock_timeout = '5s';

-- 1. The journal.
CREATE TABLE IF NOT EXISTS "news_memory_events" (
  "id" bigserial PRIMARY KEY NOT NULL,
  "dedupe_key" text NOT NULL,
  "kind" text NOT NULL,
  "source" text NOT NULL,
  "trust" text NOT NULL,
  "occurred_at" timestamp with time zone NOT NULL,
  "night" date,
  "match_id" bigint REFERENCES "matches"("id") ON DELETE SET NULL,
  "game_title_id" integer REFERENCES "game_titles"("id"),
  "subject_player_ids" integer[] DEFAULT '{}' NOT NULL,
  "subject_club" boolean DEFAULT false NOT NULL,
  "subject_reporter" text,
  "summary" text NOT NULL,
  "data" jsonb DEFAULT '{}'::jsonb NOT NULL,
  "importance" smallint NOT NULL,
  "expires_at" timestamp with time zone,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  "created_by" text DEFAULT 'detector' NOT NULL
);

CREATE UNIQUE INDEX IF NOT EXISTS "news_memory_events_dedupe_key_uniq" ON "news_memory_events" ("dedupe_key");
CREATE INDEX IF NOT EXISTS "news_memory_events_occurred_idx" ON "news_memory_events" ("occurred_at" DESC);
CREATE INDEX IF NOT EXISTS "news_memory_events_kind_occurred_idx" ON "news_memory_events" ("kind", "occurred_at" DESC);
CREATE INDEX IF NOT EXISTS "news_memory_events_subject_players_gin" ON "news_memory_events" USING gin ("subject_player_ids");

DO $$ BEGIN
  ALTER TABLE "news_memory_events" DROP CONSTRAINT IF EXISTS "news_memory_events_kind_check";
  ALTER TABLE "news_memory_events" ADD CONSTRAINT "news_memory_events_kind_check"
    CHECK ("kind" IN ('absence_started', 'return_game', 'club_finals_run_started', 'club_finals_round_won', 'club_finals_eliminated', 'club_finals_won', 'contract_year', 'feud_started', 'feud_healed', 'gm_note', 'claim', 'claim_contradicted', 'position_played', 'streak_context', 'record_chase', 'slump', 'contract_signed', 'contract_expired', 'gm_admin_event'));
  ALTER TABLE "news_memory_events" DROP CONSTRAINT IF EXISTS "news_memory_events_source_check";
  ALTER TABLE "news_memory_events" ADD CONSTRAINT "news_memory_events_source_check"
    CHECK ("source" IN ('game_data', 'contract', 'relationship', 'club_finals', 'press_answer', 'gm_note', 'gm_admin', 'news_item'));
  ALTER TABLE "news_memory_events" DROP CONSTRAINT IF EXISTS "news_memory_events_trust_check";
  ALTER TABLE "news_memory_events" ADD CONSTRAINT "news_memory_events_trust_check"
    CHECK ("trust" IN ('fact', 'claim', 'contradicted', 'confirmed', 'rejected'));
  ALTER TABLE "news_memory_events" DROP CONSTRAINT IF EXISTS "news_memory_events_reporter_check";
  ALTER TABLE "news_memory_events" ADD CONSTRAINT "news_memory_events_reporter_check"
    CHECK ("subject_reporter" IS NULL OR "subject_reporter" IN ('barlow', 'voss', 'mercer', 'halberd', 'vale', 'quill', 'rink', 'pettibone', 'bergstrom'));
  ALTER TABLE "news_memory_events" DROP CONSTRAINT IF EXISTS "news_memory_events_summary_check";
  ALTER TABLE "news_memory_events" ADD CONSTRAINT "news_memory_events_summary_check"
    CHECK (char_length("summary") BETWEEN 1 AND 240);
  ALTER TABLE "news_memory_events" DROP CONSTRAINT IF EXISTS "news_memory_events_importance_check";
  ALTER TABLE "news_memory_events" ADD CONSTRAINT "news_memory_events_importance_check"
    CHECK ("importance" BETWEEN 1 AND 5);
  ALTER TABLE "news_memory_events" DROP CONSTRAINT IF EXISTS "news_memory_events_subject_check";
  ALTER TABLE "news_memory_events" ADD CONSTRAINT "news_memory_events_subject_check"
    CHECK (cardinality("subject_player_ids") > 0 OR "subject_club" OR "subject_reporter" IS NOT NULL);
END $$;

-- 2. The storylines.
CREATE TABLE IF NOT EXISTS "news_memory_storylines" (
  "id" bigserial PRIMARY KEY NOT NULL,
  "dedupe_key" text NOT NULL,
  "kind" text NOT NULL,
  "status" text NOT NULL,
  "title" text NOT NULL,
  "angle" text DEFAULT '' NOT NULL,
  "subject_player_ids" integer[] DEFAULT '{}' NOT NULL,
  "subject_club" boolean DEFAULT false NOT NULL,
  "subject_reporter" text,
  "opened_at" timestamp with time zone NOT NULL,
  "last_event_at" timestamp with time zone NOT NULL,
  "age_out_at" timestamp with time zone,
  "resolved_at" timestamp with time zone,
  "closed_by_gm" boolean DEFAULT false NOT NULL,
  "gm_priority" smallint DEFAULT 0 NOT NULL,
  "importance" smallint NOT NULL,
  "data" jsonb DEFAULT '{}'::jsonb NOT NULL,
  "event_ids" bigint[] DEFAULT '{}' NOT NULL,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  "updated_at" timestamp with time zone DEFAULT now() NOT NULL
);

CREATE UNIQUE INDEX IF NOT EXISTS "news_memory_storylines_dedupe_key_uniq" ON "news_memory_storylines" ("dedupe_key");
CREATE INDEX IF NOT EXISTS "news_memory_storylines_age_out_idx" ON "news_memory_storylines" ("age_out_at");
CREATE INDEX IF NOT EXISTS "news_memory_storylines_subject_players_gin" ON "news_memory_storylines" USING gin ("subject_player_ids");

DO $$ BEGIN
  ALTER TABLE "news_memory_storylines" DROP CONSTRAINT IF EXISTS "news_memory_storylines_kind_check";
  ALTER TABLE "news_memory_storylines" ADD CONSTRAINT "news_memory_storylines_kind_check"
    CHECK ("kind" IN ('absence', 'return', 'position_change', 'contract_year', 'club_finals', 'streak_context', 'feud', 'record_chase', 'slump', 'claim_contradicted', 'gm'));
  ALTER TABLE "news_memory_storylines" DROP CONSTRAINT IF EXISTS "news_memory_storylines_status_check";
  ALTER TABLE "news_memory_storylines" ADD CONSTRAINT "news_memory_storylines_status_check"
    CHECK ("status" IN ('building', 'peaking', 'resolved'));
  ALTER TABLE "news_memory_storylines" DROP CONSTRAINT IF EXISTS "news_memory_storylines_reporter_check";
  ALTER TABLE "news_memory_storylines" ADD CONSTRAINT "news_memory_storylines_reporter_check"
    CHECK ("subject_reporter" IS NULL OR "subject_reporter" IN ('barlow', 'voss', 'mercer', 'halberd', 'vale', 'quill', 'rink', 'pettibone', 'bergstrom'));
  ALTER TABLE "news_memory_storylines" DROP CONSTRAINT IF EXISTS "news_memory_storylines_title_check";
  ALTER TABLE "news_memory_storylines" ADD CONSTRAINT "news_memory_storylines_title_check"
    CHECK (char_length("title") BETWEEN 1 AND 80);
  ALTER TABLE "news_memory_storylines" DROP CONSTRAINT IF EXISTS "news_memory_storylines_angle_check";
  ALTER TABLE "news_memory_storylines" ADD CONSTRAINT "news_memory_storylines_angle_check"
    CHECK (char_length("angle") <= 300);
  ALTER TABLE "news_memory_storylines" DROP CONSTRAINT IF EXISTS "news_memory_storylines_gm_priority_check";
  ALTER TABLE "news_memory_storylines" ADD CONSTRAINT "news_memory_storylines_gm_priority_check"
    CHECK ("gm_priority" BETWEEN 0 AND 3);
  ALTER TABLE "news_memory_storylines" DROP CONSTRAINT IF EXISTS "news_memory_storylines_importance_check";
  ALTER TABLE "news_memory_storylines" ADD CONSTRAINT "news_memory_storylines_importance_check"
    CHECK ("importance" BETWEEN 1 AND 5);
END $$;

-- 3. The offer log.
CREATE TABLE IF NOT EXISTS "news_memory_storyline_offers" (
  "id" bigserial PRIMARY KEY NOT NULL,
  "storyline_id" bigint NOT NULL REFERENCES "news_memory_storylines"("id") ON DELETE CASCADE,
  "writer" text NOT NULL,
  "offered_at" timestamp with time zone DEFAULT now() NOT NULL,
  "is_test" boolean DEFAULT false NOT NULL
);

CREATE INDEX IF NOT EXISTS "news_memory_storyline_offers_storyline_idx"
  ON "news_memory_storyline_offers" ("storyline_id", "offered_at" DESC);

DO $$ BEGIN
  ALTER TABLE "news_memory_storyline_offers" DROP CONSTRAINT IF EXISTS "news_memory_storyline_offers_writer_check";
  ALTER TABLE "news_memory_storyline_offers" ADD CONSTRAINT "news_memory_storyline_offers_writer_check"
    CHECK ("writer" IN ('game_post', 'game_article', 'night', 'week', 'scrum', 'interview', 'reply'));
END $$;

-- 4. The switch (default off). One row; the row is created OFF here.
CREATE TABLE IF NOT EXISTS "news_memory_settings" (
  "id" integer PRIMARY KEY DEFAULT 1 NOT NULL,
  "to_writers" boolean DEFAULT false NOT NULL,
  "updated_at" timestamp with time zone DEFAULT now() NOT NULL
);

DO $$ BEGIN
  ALTER TABLE "news_memory_settings" DROP CONSTRAINT IF EXISTS "news_memory_settings_single_row_check";
  ALTER TABLE "news_memory_settings" ADD CONSTRAINT "news_memory_settings_single_row_check"
    CHECK ("id" = 1);
END $$;

INSERT INTO "news_memory_settings" ("id", "to_writers") VALUES (1, false)
  ON CONFLICT ("id") DO NOTHING;

COMMIT;
