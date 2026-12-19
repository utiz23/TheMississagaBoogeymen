-- Migration: discord_night_posts (the night card: one image with the night's numbers, posted by Sped Bot)
-- Task: docs/tasks/2026-12-19-discord-night-card.md (decision 3)
--
-- What it adds (hand-written, idempotent; nothing existing is changed or deleted):
--   discord_night_posts: one row per night card.
--     kind   'auto'   = the card the discord service posts after a night. A night can get more than one:
--                       an early card when the night looks over, and a new one when more games follow
--                       (the older auto card is then deleted from Discord: deleted_at). At most one
--                       auto row per (night, covers_until).
--            'manual' = a card asked for with /recap (at most one in flight at a time; never deleted)
--     covers_until = the end of the last COUNTED game the card covers (null on a manual row that has not
--            been claimed yet). A card is old when the night has a newer counted game.
--     status 'requested' (a manual card waits for the discord service), 'pending' (claimed, in flight),
--            'posted', 'failed', 'skipped'. A pending row is never picked again (no double post).
--            A failed auto row is retried while attempts < 3 (same rule as discord_posts).
--   Two partial unique indexes carry the two limits:
--     discord_night_posts_auto_night_uniq   one 'auto' row per (night, covers_until)
--     discord_night_posts_manual_open_uniq  one 'manual' row in 'requested' or 'pending'
--   No history back-fill: the code only looks at nights that ended in the last 6 hours.
--   No GRANT needed: eanhl_app gets the table through the default privileges set by 0094.
--
-- HOW TO APPLY - HAND-APPLIED (journal frozen at 0045; same form as 0093):
--   docker exec -i -e PGOPTIONS="-c lock_timeout=5s -c statement_timeout=30s" \
--     eanhl-team-website-db-1 psql -U eanhl -d <database> -v ON_ERROR_STOP=1 -f - \
--     < packages/db/migrations/0095_discord_night_posts.sql
-- Safe to run twice. Take a fresh backup first. Do a BEGIN ... ROLLBACK parse run before the real apply
-- (rollout, operator's OK). DEPLOY ORDER: apply this migration, then deploy web, then discord and press
-- (old code ignores the new table). The switch DISCORD_NIGHT_CARD stays OFF until the operator turns it on.
--
-- ROLLBACK (run AFTER the code is rolled back; it removes only what 0095 added):
--   DROP TABLE IF EXISTS "discord_night_posts";

BEGIN;

SET LOCAL lock_timeout = '5s';

CREATE TABLE IF NOT EXISTS "discord_night_posts" (
  "id" bigserial PRIMARY KEY NOT NULL,
  "night" date NOT NULL,
  "kind" text NOT NULL,
  "status" text NOT NULL,
  "attempts" integer DEFAULT 0 NOT NULL,
  "last_error" text,
  "discord_message_id" text,
  "requested_by" text,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  "updated_at" timestamp with time zone DEFAULT now() NOT NULL,
  "posted_at" timestamp with time zone,
  "covers_until" timestamp with time zone,
  "deleted_at" timestamp with time zone,
  CONSTRAINT "discord_night_posts_kind_check"
    CHECK ("kind" IN ('auto', 'manual')),
  CONSTRAINT "discord_night_posts_status_check"
    CHECK ("status" IN ('requested', 'pending', 'posted', 'failed', 'skipped'))
);

CREATE UNIQUE INDEX IF NOT EXISTS "discord_night_posts_auto_night_uniq"
  ON "discord_night_posts" ("night", "covers_until")
  WHERE "kind" = 'auto';

-- Every row inside the predicate has kind = 'manual', so a unique index on "kind" allows one such row.
CREATE UNIQUE INDEX IF NOT EXISTS "discord_night_posts_manual_open_uniq"
  ON "discord_night_posts" ("kind")
  WHERE "kind" = 'manual' AND "status" IN ('requested', 'pending');

-- The pass looks up the newest posted cards (the 10-minute rule of /recap, the "manual card after the last game" rule).
CREATE INDEX IF NOT EXISTS "discord_night_posts_posted_idx"
  ON "discord_night_posts" ("posted_at")
  WHERE "status" = 'posted';

COMMIT;

SELECT
  to_regclass('public.discord_night_posts') IS NOT NULL AS "table_exists",
  (SELECT count(*) FROM "discord_night_posts") AS "rows";
