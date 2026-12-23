-- Migration: story_editor (the #chel story editor: new memory kinds, its state row and its drafts)
-- Task: docs/tasks/2026-12-23-discord-story-editor.md; plan Task 1 of
--   docs/superpowers/plans/2026-12-23-story-editor.md; design in
--   docs/superpowers/specs/2026-12-22-story-editor-design.md (section 5.3)
--
-- What it does (hand-written, idempotent; no row is changed or deleted):
--   1. Widens four CHECKs of 0091 (same names, old values kept, new values added at the end):
--        news_memory_events.kind      + story_fact, chat_banter, member_joined, fact_conflict
--        news_memory_events.source    + chel_chat
--        news_memory_events.trust     + banter
--        news_memory_storylines.kind  + lore, new_member, fact_conflict
--      Every existing row passes the wider lists. The lists equal MEMORY_EVENT_KINDS,
--      MEMORY_SOURCES, MEMORY_TRUST and STORYLINE_KINDS in packages/db/src/news/memory/types.ts
--      (news-story-editor.test.ts pins this).
--   2. news_story_editor_state: one row (id = 1): the #chel read cursor, the EA member ids seen
--      before, the night and its model spend, the proposed Discord links (jsonb list of
--      { playerId, discordUserId, discordName, at }). No seed row: the code reads "no row" as the
--      empty state and the first save inserts it.
--   3. news_story_drafts: every post the editor made or wants to make, and its post log.
--      origin auto | tap | cook; status queued | waiting | approved | posted | skipped | expired |
--      logged | failed (the lists equal DRAFT_ORIGINS and DRAFT_STATUSES); author a reporter or a
--      front-office character (ray, bunk, hal, dot, sully). Index on (status, night).
--   No GRANT needed: eanhl_app gets every table AND the sequence of each serial column through the
--   default privileges set by 0094. So apply this file as `eanhl`.
--   The Undo writes an audit line of kind memory_event_undo: news_press_box_audit has no CHECK on
--   kind, so no SQL is needed for it.
--
-- HOW TO APPLY - HAND-APPLIED (journal frozen at 0045; same form as 0097):
--   docker exec -i -e PGOPTIONS="-c lock_timeout=5s -c statement_timeout=30s" \
--     eanhl-team-website-db-1 psql -U eanhl -d <database> -v ON_ERROR_STOP=1 -f - \
--     < packages/db/migrations/0099_story_editor.sql
-- Needs 0091 and 0094. Safe to run twice. Take a fresh backup first. Do a BEGIN ... ROLLBACK parse
-- run before the real apply (rollout, operator's OK). DEPLOY ORDER: apply this migration, then
-- deploy web, then the news, press and frontoffice services (old code ignores the new objects and
-- never writes the new values). Do not apply it during a game night.
--
-- ROLLBACK (run AFTER the code is rolled back; it removes only what 0099 added). Narrowing the
-- CHECKs fails while rows with the new values exist: first expire or remove those rows by hand
-- (operator's call), then put back the 0091 lists:
--   BEGIN;
--   DROP TABLE IF EXISTS "news_story_drafts";
--   DROP TABLE IF EXISTS "news_story_editor_state";
--   -- then re-run the four DROP/ADD CONSTRAINT pairs below with the lists of 0091_news_memory.sql
--   COMMIT;

BEGIN;

SET LOCAL lock_timeout = '5s';

-- 1. The wider memory CHECKs (0091 names).
DO $$ BEGIN
  ALTER TABLE "news_memory_events" DROP CONSTRAINT IF EXISTS "news_memory_events_kind_check";
  ALTER TABLE "news_memory_events" ADD CONSTRAINT "news_memory_events_kind_check"
    CHECK ("kind" IN ('absence_started', 'return_game', 'club_finals_run_started', 'club_finals_round_won', 'club_finals_eliminated', 'club_finals_won', 'contract_year', 'feud_started', 'feud_healed', 'gm_note', 'claim', 'claim_contradicted', 'position_played', 'streak_context', 'record_chase', 'slump', 'contract_signed', 'contract_expired', 'gm_admin_event', 'story_fact', 'chat_banter', 'member_joined', 'fact_conflict'));
  ALTER TABLE "news_memory_events" DROP CONSTRAINT IF EXISTS "news_memory_events_source_check";
  ALTER TABLE "news_memory_events" ADD CONSTRAINT "news_memory_events_source_check"
    CHECK ("source" IN ('game_data', 'contract', 'relationship', 'club_finals', 'press_answer', 'gm_note', 'gm_admin', 'news_item', 'chel_chat'));
  ALTER TABLE "news_memory_events" DROP CONSTRAINT IF EXISTS "news_memory_events_trust_check";
  ALTER TABLE "news_memory_events" ADD CONSTRAINT "news_memory_events_trust_check"
    CHECK ("trust" IN ('fact', 'claim', 'contradicted', 'confirmed', 'rejected', 'banter'));
  ALTER TABLE "news_memory_storylines" DROP CONSTRAINT IF EXISTS "news_memory_storylines_kind_check";
  ALTER TABLE "news_memory_storylines" ADD CONSTRAINT "news_memory_storylines_kind_check"
    CHECK ("kind" IN ('absence', 'return', 'position_change', 'contract_year', 'club_finals', 'streak_context', 'feud', 'record_chase', 'slump', 'claim_contradicted', 'gm', 'lore', 'new_member', 'fact_conflict'));
END $$;

-- 2. The editor's state (one row).
CREATE TABLE IF NOT EXISTS "news_story_editor_state" (
  "id" integer PRIMARY KEY DEFAULT 1 NOT NULL,
  "cursor_message_id" text,
  "known_member_ids" integer[] DEFAULT '{}' NOT NULL,
  "night_key" text,
  "night_spend_usd" numeric(8, 4) DEFAULT '0' NOT NULL,
  "link_proposals" jsonb DEFAULT '[]'::jsonb NOT NULL,
  "updated_at" timestamp with time zone DEFAULT now() NOT NULL
);

DO $$ BEGIN
  ALTER TABLE "news_story_editor_state" DROP CONSTRAINT IF EXISTS "news_story_editor_state_single_row_check";
  ALTER TABLE "news_story_editor_state" ADD CONSTRAINT "news_story_editor_state_single_row_check"
    CHECK ("id" = 1);
END $$;

-- 3. The drafts and the post log.
CREATE TABLE IF NOT EXISTS "news_story_drafts" (
  "id" bigserial PRIMARY KEY NOT NULL,
  "night" text NOT NULL,
  "origin" text NOT NULL,
  "status" text NOT NULL,
  "author_kind" text NOT NULL,
  "author_id" text NOT NULL,
  "body" text NOT NULL,
  "reply_to_message_id" text,
  "group_key" text,
  "fact_to_save" jsonb,
  "why" text DEFAULT '' NOT NULL,
  "dm_message_id" text,
  "posted_message_id" text,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  "updated_at" timestamp with time zone DEFAULT now() NOT NULL
);

CREATE INDEX IF NOT EXISTS "news_story_drafts_status_night_idx"
  ON "news_story_drafts" ("status", "night");

DO $$ BEGIN
  ALTER TABLE "news_story_drafts" DROP CONSTRAINT IF EXISTS "news_story_drafts_night_check";
  ALTER TABLE "news_story_drafts" ADD CONSTRAINT "news_story_drafts_night_check"
    CHECK ("night" ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$');
  ALTER TABLE "news_story_drafts" DROP CONSTRAINT IF EXISTS "news_story_drafts_origin_check";
  ALTER TABLE "news_story_drafts" ADD CONSTRAINT "news_story_drafts_origin_check"
    CHECK ("origin" IN ('auto', 'tap', 'cook'));
  ALTER TABLE "news_story_drafts" DROP CONSTRAINT IF EXISTS "news_story_drafts_status_check";
  ALTER TABLE "news_story_drafts" ADD CONSTRAINT "news_story_drafts_status_check"
    CHECK ("status" IN ('queued', 'waiting', 'approved', 'posted', 'skipped', 'expired', 'logged', 'failed'));
  ALTER TABLE "news_story_drafts" DROP CONSTRAINT IF EXISTS "news_story_drafts_author_check";
  ALTER TABLE "news_story_drafts" ADD CONSTRAINT "news_story_drafts_author_check"
    CHECK (("author_kind" = 'reporter' AND "author_id" IN ('barlow', 'voss', 'mercer', 'halberd', 'vale', 'quill', 'rink', 'pettibone', 'bergstrom')) OR ("author_kind" = 'fo' AND "author_id" IN ('ray', 'bunk', 'hal', 'dot', 'sully')));
  ALTER TABLE "news_story_drafts" DROP CONSTRAINT IF EXISTS "news_story_drafts_body_check";
  ALTER TABLE "news_story_drafts" ADD CONSTRAINT "news_story_drafts_body_check"
    CHECK (char_length("body") BETWEEN 1 AND 2000);
  ALTER TABLE "news_story_drafts" DROP CONSTRAINT IF EXISTS "news_story_drafts_why_check";
  ALTER TABLE "news_story_drafts" ADD CONSTRAINT "news_story_drafts_why_check"
    CHECK (char_length("why") <= 300);
END $$;

COMMIT;
