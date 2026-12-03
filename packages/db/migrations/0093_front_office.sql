-- Migration: Front office, step 1 (talks, season goals, spend, switches, the "office" proposer)
-- Task: docs/tasks/2026-12-03-front-office-step1-build.md (plan task F3), design docs/superpowers/specs/2026-12-02-front-office-step1-design.md (section 13)
--
-- What it adds (hand-written, idempotent; nothing is deleted or changed in an existing row):
--   1. front_office_settings: one row (id = 1). Switches talks_on, goals_on, deadline_on (all default OFF)
--      and the limits talk_cap_usd (1.25), month_cap_usd (10), round_cap (8). Seeded OFF. A missing
--      table, a missing row or a failed read means OFF in the code.
--   2. front_office_negotiations: one row per talk or deadline default. State, mode, the frozen fair-deal
--      snapshot (PRIVATE), patience, the current term sheet, accept, execute and announce stamps
--      (announced_at, undo_announced_at), override_note
--      (PRIVATE). Unique partial indexes: one live talk per player per club season (origin 'talks'),
--      one default per player per club season (origin 'default'), one talk per executed deal.
--   3. front_office_turns: one row per decision, for audit and replay. The player's text is NOT stored.
--   4. front_office_goals: season goals (design 10.1).
--   5. front_office_spend: append-only model spend (design 9). The same call also writes a news_ai_usage
--      row; news_ai_usage is NOT touched here (its purpose CHECK stays write/review).
--   6. front_office_no_sign: the operator's "do not sign at the deadline" flag. A row = that player is
--      skipped by the deadline default run for that club season. One row per player per club season.
--      The deadline run and the admin page read and write it; delete the row to undo.
--   7. player_contracts: the proposed_by CHECK also allows 'office' (the old values 'site' and 'gm' stay
--      allowed), and a unique partial index on batch for 'fo:%' rows (a second lock against a double
--      execution: one deal per talk).
--   The state, origin, mode, accepted_by, intent, stance, setter, goal status and spend kind lists in the
--   CHECKs equal the FO_* constants in packages/db/src/front-office/ and the spend list in
--   packages/db/src/schema/front-office.ts (a test pins this).
--
-- HOW TO APPLY - HAND-APPLIED (journal frozen at 0045; same form as 0088 to 0092):
--   docker exec -i -e PGOPTIONS="-c lock_timeout=5s -c statement_timeout=30s" \
--     eanhl-team-website-db-1 psql -U eanhl -d <database> -v ON_ERROR_STOP=1 -f - \
--     < packages/db/migrations/0093_front_office.sql
-- Needs players, club_seasons and player_contracts (0088 to 0090). Safe to run twice.
-- Take a fresh backup first. Do a BEGIN ... ROLLBACK parse run before the real apply (rollout, operator's OK).
-- DEPLOY ORDER: apply this migration, then deploy web, then the frontoffice service (old code ignores the new
-- objects). All switches stay OFF until the operator turns them on.
--
-- ROLLBACK (run AFTER the code is rolled back; it removes only what 0093 added):
--   Step 0 (office deals): the old CHECK cannot come back while a row holds 'office'.
--     Undo any live office deal on the admin page first (it restores the previous deal). Then check:
--       SELECT id, player_id, status, batch FROM player_contracts WHERE proposed_by = 'office';
--     If rows remain (history rows of undone or replaced deals), relabel them. This is the one data change,
--     and it only changes the proposer label of those history rows:
--       UPDATE player_contracts SET proposed_by = 'gm' WHERE proposed_by = 'office';
--   BEGIN;
--   DROP INDEX IF EXISTS "player_contracts_fo_batch_uniq";
--   ALTER TABLE "player_contracts" DROP CONSTRAINT IF EXISTS "player_contracts_proposed_by_check";
--   ALTER TABLE "player_contracts" ADD CONSTRAINT "player_contracts_proposed_by_check"
--     CHECK ("proposed_by" IN ('site', 'gm'));
--   DROP TABLE IF EXISTS "front_office_no_sign";
--   DROP TABLE IF EXISTS "front_office_spend";
--   DROP TABLE IF EXISTS "front_office_goals";
--   DROP TABLE IF EXISTS "front_office_turns";
--   DROP TABLE IF EXISTS "front_office_negotiations";
--   DROP TABLE IF EXISTS "front_office_settings";
--   COMMIT;

BEGIN;

SET LOCAL lock_timeout = '5s';

-- 1. The switches and limits (default off). One row; the row is created OFF here.
CREATE TABLE IF NOT EXISTS "front_office_settings" (
  "id" integer PRIMARY KEY DEFAULT 1 NOT NULL,
  "talks_on" boolean DEFAULT false NOT NULL,
  "goals_on" boolean DEFAULT false NOT NULL,
  "deadline_on" boolean DEFAULT false NOT NULL,
  "talk_cap_usd" numeric(6, 2) DEFAULT 1.25 NOT NULL,
  "month_cap_usd" numeric(7, 2) DEFAULT 10 NOT NULL,
  "round_cap" smallint DEFAULT 8 NOT NULL,
  "updated_at" timestamp with time zone DEFAULT now() NOT NULL
);

DO $$ BEGIN
  ALTER TABLE "front_office_settings" DROP CONSTRAINT IF EXISTS "front_office_settings_single_row_check";
  ALTER TABLE "front_office_settings" ADD CONSTRAINT "front_office_settings_single_row_check"
    CHECK ("id" = 1);
  ALTER TABLE "front_office_settings" DROP CONSTRAINT IF EXISTS "front_office_settings_limits_check";
  ALTER TABLE "front_office_settings" ADD CONSTRAINT "front_office_settings_limits_check"
    CHECK ("talk_cap_usd" BETWEEN 0 AND 100 AND "month_cap_usd" BETWEEN 0 AND 1000 AND "round_cap" BETWEEN 1 AND 30);
END $$;

INSERT INTO "front_office_settings" ("id", "talks_on", "goals_on", "deadline_on") VALUES (1, false, false, false)
  ON CONFLICT ("id") DO NOTHING;

-- 2. The talks (and the deadline default rows).
CREATE TABLE IF NOT EXISTS "front_office_negotiations" (
  "id" bigserial PRIMARY KEY NOT NULL,
  "player_id" integer NOT NULL REFERENCES "players"("id"),
  "club_season_id" integer NOT NULL REFERENCES "club_seasons"("id"),
  "origin" text NOT NULL,
  "state" text DEFAULT 'open' NOT NULL,
  "mode" text DEFAULT 'self' NOT NULL,
  "base_contract_id" integer REFERENCES "player_contracts"("id"),
  "snapshot" jsonb NOT NULL,
  "patience" smallint DEFAULT 3 NOT NULL,
  "rounds_used" smallint DEFAULT 0 NOT NULL,
  "thread_id" text,
  "opened_at" timestamp with time zone DEFAULT now() NOT NULL,
  "last_player_at" timestamp with time zone,
  "sheet_version" integer DEFAULT 0 NOT NULL,
  "sheet_json" jsonb,
  "sheet_hash" text,
  "accepted_at" timestamp with time zone,
  "accepted_by" text,
  "executed_contract_id" integer REFERENCES "player_contracts"("id"),
  "executed_at" timestamp with time zone,
  "announced_at" timestamp with time zone,
  "undo_announced_at" timestamp with time zone,
  "ended_reason" text,
  "override_note" text,
  "updated_at" timestamp with time zone DEFAULT now() NOT NULL
);

-- The Undo announcement claim (F12/F18): set when Ray's "undone" line is claimed for a reversed talk.
-- Also in the CREATE above; this line keeps a re-run, or a table made before the column existed, safe.
ALTER TABLE "front_office_negotiations" ADD COLUMN IF NOT EXISTS "undo_announced_at" timestamp with time zone;

-- One talk per player per club season (a cancelled one frees the slot). Same for the default run.
CREATE UNIQUE INDEX IF NOT EXISTS "front_office_negotiations_talk_uniq"
  ON "front_office_negotiations" ("player_id", "club_season_id")
  WHERE "origin" = 'talks' AND "state" <> 'cancelled';
CREATE UNIQUE INDEX IF NOT EXISTS "front_office_negotiations_default_uniq"
  ON "front_office_negotiations" ("player_id", "club_season_id")
  WHERE "origin" = 'default' AND "state" <> 'cancelled';
-- One talk per executed deal.
CREATE UNIQUE INDEX IF NOT EXISTS "front_office_negotiations_executed_contract_uniq"
  ON "front_office_negotiations" ("executed_contract_id")
  WHERE "executed_contract_id" IS NOT NULL;
-- The announcement poll: executed talks with no announced_at.
CREATE INDEX IF NOT EXISTS "front_office_negotiations_unannounced_idx"
  ON "front_office_negotiations" ("executed_at")
  WHERE "state" = 'executed' AND "announced_at" IS NULL;
CREATE INDEX IF NOT EXISTS "front_office_negotiations_thread_idx"
  ON "front_office_negotiations" ("thread_id")
  WHERE "thread_id" IS NOT NULL;
CREATE INDEX IF NOT EXISTS "front_office_negotiations_state_idx"
  ON "front_office_negotiations" ("state", "club_season_id");

DO $$ BEGIN
  ALTER TABLE "front_office_negotiations" DROP CONSTRAINT IF EXISTS "front_office_negotiations_origin_check";
  ALTER TABLE "front_office_negotiations" ADD CONSTRAINT "front_office_negotiations_origin_check"
    CHECK ("origin" IN ('talks', 'default'));
  ALTER TABLE "front_office_negotiations" DROP CONSTRAINT IF EXISTS "front_office_negotiations_state_check";
  ALTER TABLE "front_office_negotiations" ADD CONSTRAINT "front_office_negotiations_state_check"
    CHECK ("state" IN ('open', 'offered', 'accepted', 'executed', 'ended', 'parked', 'frozen', 'cancelled', 'blocked', 'blocked_stale', 'reversed', 'overridden', 'idle'));
  ALTER TABLE "front_office_negotiations" DROP CONSTRAINT IF EXISTS "front_office_negotiations_mode_check";
  ALTER TABLE "front_office_negotiations" ADD CONSTRAINT "front_office_negotiations_mode_check"
    CHECK ("mode" IN ('self', 'agent'));
  ALTER TABLE "front_office_negotiations" DROP CONSTRAINT IF EXISTS "front_office_negotiations_accepted_by_check";
  ALTER TABLE "front_office_negotiations" ADD CONSTRAINT "front_office_negotiations_accepted_by_check"
    CHECK ("accepted_by" IS NULL OR "accepted_by" IN ('player', 'sully_default'));
  ALTER TABLE "front_office_negotiations" DROP CONSTRAINT IF EXISTS "front_office_negotiations_counts_check";
  ALTER TABLE "front_office_negotiations" ADD CONSTRAINT "front_office_negotiations_counts_check"
    CHECK ("rounds_used" >= 0 AND "sheet_version" >= 0);
  ALTER TABLE "front_office_negotiations" DROP CONSTRAINT IF EXISTS "front_office_negotiations_executed_check";
  ALTER TABLE "front_office_negotiations" ADD CONSTRAINT "front_office_negotiations_executed_check"
    CHECK ("state" <> 'executed' OR ("executed_contract_id" IS NOT NULL AND "executed_at" IS NOT NULL));
  ALTER TABLE "front_office_negotiations" DROP CONSTRAINT IF EXISTS "front_office_negotiations_text_check";
  ALTER TABLE "front_office_negotiations" ADD CONSTRAINT "front_office_negotiations_text_check"
    CHECK (("ended_reason" IS NULL OR char_length("ended_reason") <= 300) AND ("override_note" IS NULL OR char_length("override_note") <= 2000));
END $$;

-- 3. One row per decision. The player's text is not stored.
CREATE TABLE IF NOT EXISTS "front_office_turns" (
  "id" bigserial PRIMARY KEY NOT NULL,
  "negotiation_id" bigint NOT NULL REFERENCES "front_office_negotiations"("id") ON DELETE CASCADE,
  "round" smallint NOT NULL,
  "intent" text NOT NULL,
  "stance" text NOT NULL,
  "decision" jsonb NOT NULL,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL
);

CREATE INDEX IF NOT EXISTS "front_office_turns_negotiation_idx"
  ON "front_office_turns" ("negotiation_id", "id");

DO $$ BEGIN
  ALTER TABLE "front_office_turns" DROP CONSTRAINT IF EXISTS "front_office_turns_intent_check";
  ALTER TABLE "front_office_turns" ADD CONSTRAINT "front_office_turns_intent_check"
    CHECK ("intent" IN ('ask', 'counter', 'question', 'accept_attempt', 'chat', 'walk', 'agent_on', 'agent_off', 'abuse'));
  ALTER TABLE "front_office_turns" DROP CONSTRAINT IF EXISTS "front_office_turns_stance_check";
  ALTER TABLE "front_office_turns" ADD CONSTRAINT "front_office_turns_stance_check"
    CHECK ("stance" IN ('hold', 'move', 'final', 'agree', 'close', 'reply_only'));
  ALTER TABLE "front_office_turns" DROP CONSTRAINT IF EXISTS "front_office_turns_round_check";
  ALTER TABLE "front_office_turns" ADD CONSTRAINT "front_office_turns_round_check"
    CHECK ("round" >= 0);
END $$;

-- 4. Season goals. kind and spec are validated in code (the goal kinds live in goal-types.ts).
CREATE TABLE IF NOT EXISTS "front_office_goals" (
  "id" bigserial PRIMARY KEY NOT NULL,
  "player_id" integer NOT NULL REFERENCES "players"("id"),
  "club_season_id" integer NOT NULL REFERENCES "club_seasons"("id"),
  "setter" text NOT NULL,
  "kind" text NOT NULL,
  "spec" jsonb NOT NULL,
  "status" text DEFAULT 'proposed' NOT NULL,
  "from_at" timestamp with time zone,
  "result" jsonb,
  "thread_id" text,
  "proposed_at" timestamp with time zone DEFAULT now() NOT NULL,
  "decided_at" timestamp with time zone,
  "checked_at" timestamp with time zone
);

CREATE INDEX IF NOT EXISTS "front_office_goals_player_season_idx"
  ON "front_office_goals" ("player_id", "club_season_id");
CREATE INDEX IF NOT EXISTS "front_office_goals_open_idx"
  ON "front_office_goals" ("status")
  WHERE "status" IN ('proposed', 'active');

DO $$ BEGIN
  ALTER TABLE "front_office_goals" DROP CONSTRAINT IF EXISTS "front_office_goals_setter_check";
  ALTER TABLE "front_office_goals" ADD CONSTRAINT "front_office_goals_setter_check"
    CHECK ("setter" IN ('ray', 'hal', 'bunk'));
  ALTER TABLE "front_office_goals" DROP CONSTRAINT IF EXISTS "front_office_goals_status_check";
  ALTER TABLE "front_office_goals" ADD CONSTRAINT "front_office_goals_status_check"
    CHECK ("status" IN ('proposed', 'active', 'met', 'partly', 'missed', 'void', 'declined', 'expired'));
END $$;

-- 5. Spend (append only). ref_id is a talk id or a goal id; null for the monthly kinds.
CREATE TABLE IF NOT EXISTS "front_office_spend" (
  "id" bigserial PRIMARY KEY NOT NULL,
  "kind" text NOT NULL,
  "ref_id" bigint,
  "usd" numeric(10, 6) NOT NULL,
  "at" timestamp with time zone DEFAULT now() NOT NULL
);

CREATE INDEX IF NOT EXISTS "front_office_spend_kind_ref_idx"
  ON "front_office_spend" ("kind", "ref_id");
CREATE INDEX IF NOT EXISTS "front_office_spend_at_idx"
  ON "front_office_spend" ("at");

DO $$ BEGIN
  ALTER TABLE "front_office_spend" DROP CONSTRAINT IF EXISTS "front_office_spend_kind_check";
  ALTER TABLE "front_office_spend" ADD CONSTRAINT "front_office_spend_kind_check"
    CHECK ("kind" IN ('talk', 'goal', 'dot', 'announce'));
  ALTER TABLE "front_office_spend" DROP CONSTRAINT IF EXISTS "front_office_spend_usd_check";
  ALTER TABLE "front_office_spend" ADD CONSTRAINT "front_office_spend_usd_check"
    CHECK ("usd" >= 0);
  ALTER TABLE "front_office_spend" DROP CONSTRAINT IF EXISTS "front_office_spend_ref_check";
  ALTER TABLE "front_office_spend" ADD CONSTRAINT "front_office_spend_ref_check"
    CHECK ("kind" NOT IN ('talk', 'goal') OR "ref_id" IS NOT NULL);
END $$;

-- 6. "Do not sign at the deadline": a row skips that player in the deadline default run for that club season.
CREATE TABLE IF NOT EXISTS "front_office_no_sign" (
  "id" serial PRIMARY KEY NOT NULL,
  "player_id" integer NOT NULL REFERENCES "players"("id"),
  "club_season_id" integer NOT NULL REFERENCES "club_seasons"("id"),
  "note" text,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL
);

CREATE UNIQUE INDEX IF NOT EXISTS "front_office_no_sign_player_season_uniq"
  ON "front_office_no_sign" ("player_id", "club_season_id");

DO $$ BEGIN
  ALTER TABLE "front_office_no_sign" DROP CONSTRAINT IF EXISTS "front_office_no_sign_note_check";
  ALTER TABLE "front_office_no_sign" ADD CONSTRAINT "front_office_no_sign_note_check"
    CHECK ("note" IS NULL OR char_length("note") <= 500);
END $$;

-- 7. player_contracts: allow the 'office' proposer and lock one deal per talk.
DO $$ BEGIN
  ALTER TABLE "player_contracts" DROP CONSTRAINT IF EXISTS "player_contracts_proposed_by_check";
  ALTER TABLE "player_contracts" ADD CONSTRAINT "player_contracts_proposed_by_check"
    CHECK ("proposed_by" IN ('site', 'gm', 'office'));
END $$;

CREATE UNIQUE INDEX IF NOT EXISTS "player_contracts_fo_batch_uniq"
  ON "player_contracts" ("batch")
  WHERE "batch" LIKE 'fo:%';

COMMIT;
