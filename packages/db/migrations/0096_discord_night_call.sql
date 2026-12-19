-- Migration: discord_night_call (is the team still in the Discord call? one row, no names)
-- Task: docs/tasks/2026-12-19-discord-night-call-check.md (decisions 2 and 4, details 10)
--
-- What it adds (hand-written, idempotent; nothing existing is changed or deleted):
--   discord_night_call: AT MOST ONE row (the primary key is pinned to 1 by a check).
--     match_id      the latest game of the active title (any result)
--     state         'in_call' | 'left' | 'unknown'
--     since         when the game last changed to this state
--     refreshed_at  when the press service last wrote the row (older than 5 minutes = stale = 'unknown')
--   PRIVACY: no name, no Discord user id, no channel id, no count and no history. The voice history
--   stays in the memory of the press service.
--   No FK to matches (a quarantined or deleted match must never be blocked by this row).
--   No GRANT needed: eanhl_app gets the table through the default privileges set by 0094.
--   Nothing reads or writes the table while NIGHT_CALL_CHECK is off (the default).
--
-- HOW TO APPLY - HAND-APPLIED (journal frozen at 0045; same form as 0095):
--   docker exec -i -e PGOPTIONS="-c lock_timeout=5s -c statement_timeout=30s" \
--     eanhl-team-website-db-1 psql -U eanhl -d <database> -v ON_ERROR_STOP=1 -f - \
--     < packages/db/migrations/0096_discord_night_call.sql
-- Safe to run twice. Take a fresh backup first. Do a BEGIN ... ROLLBACK parse run before the real apply
-- (rollout, operator's OK). DEPLOY ORDER: apply this migration, then deploy press, discord and news
-- (old code ignores the table). The switch NIGHT_CALL_CHECK stays OFF until the operator sets it.
--
-- ROLLBACK (run AFTER the code is rolled back; it removes only what 0096 added):
--   DROP TABLE IF EXISTS "discord_night_call";

BEGIN;

SET LOCAL lock_timeout = '5s';

CREATE TABLE IF NOT EXISTS "discord_night_call" (
  "id" smallint PRIMARY KEY DEFAULT 1 NOT NULL,
  "match_id" bigint NOT NULL,
  "state" text NOT NULL,
  "since" timestamp with time zone NOT NULL,
  "refreshed_at" timestamp with time zone DEFAULT now() NOT NULL,
  CONSTRAINT "discord_night_call_single_row"
    CHECK ("id" = 1),
  CONSTRAINT "discord_night_call_state_check"
    CHECK ("state" IN ('in_call', 'left', 'unknown'))
);

COMMIT;

SELECT
  to_regclass('public.discord_night_call') IS NOT NULL AS "table_exists",
  (SELECT count(*) FROM "discord_night_call") AS "rows";
