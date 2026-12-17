-- Migration: least-privilege application role `eanhl_app` (security review 12-17, items S6/S7)
-- Task: docs/tasks/2026-12-17-sec-db-roles-pg-update.md; runbook docs/operations/2026-12-17-db-role-switch.md
--
-- Why: all six services and the backup job log in as `eanhl`, the bootstrap SUPERUSER of the Postgres
-- image. A leaked password from any service would give full control of the database (and, through
-- COPY ... PROGRAM, a way to run programs inside the db container). The services now log in as
-- `eanhl_app`: LOGIN, NOSUPERUSER, NOCREATEDB, NOCREATEROLE, NOREPLICATION, NOBYPASSRLS.
--
-- What it does (hand-written, idempotent, one transaction; nothing existing is changed or deleted):
--   1. Creates the role `eanhl_app` if it does not exist. NO password is set here (a password must
--      never be in the repo). The runbook sets it in a separate step, from stdin.
--   2. CONNECT on the current database; USAGE on schema public.
--   3. SELECT, INSERT, UPDATE, DELETE on all tables in public; USAGE, SELECT, UPDATE on all sequences.
--      (No TRUNCATE, no REFERENCES, no TRIGGER, no CREATE: the code base uses none of them at runtime.)
--   4. Default privileges for objects that the applying role (`eanhl`) creates later in public, so a
--      future hand-applied migration needs no extra GRANT step.
--
-- The role does NOT get: CREATE on public, ownership of any object, any pg_* admin role
-- (pg_execute_server_program, pg_read_server_files, ...). `eanhl` stays the owner and the login for
-- hand-applied migrations and pg_dump.
--
-- HOW TO APPLY - HAND-APPLIED as `eanhl` (journal frozen at 0045; same form as 0093):
--   docker exec -i -e PGOPTIONS="-c lock_timeout=5s -c statement_timeout=30s" \
--     eanhl-team-website-db-1 psql -U eanhl -d eanhl -v ON_ERROR_STOP=1 -f - \
--     < packages/db/migrations/0094_app_role.sql
-- Then set the password (see the runbook; never put it in this file or in a command line).
--
-- ROLLBACK: point the services back at `eanhl` in .env/compose; then, when no session uses the role:
--   REASSIGN OWNED BY eanhl_app TO eanhl;  DROP OWNED BY eanhl_app;  DROP ROLE eanhl_app;

BEGIN;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'eanhl_app') THEN
    CREATE ROLE eanhl_app LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS;
  END IF;
END $$;
--> statement-breakpoint

-- Re-assert the safe attributes on a re-run, in case the role existed with other settings.
ALTER ROLE eanhl_app NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS;
--> statement-breakpoint

DO $$
BEGIN
  EXECUTE format('GRANT CONNECT ON DATABASE %I TO eanhl_app', current_database());
END $$;
--> statement-breakpoint

GRANT USAGE ON SCHEMA public TO eanhl_app;
--> statement-breakpoint

GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO eanhl_app;
--> statement-breakpoint

GRANT USAGE, SELECT, UPDATE ON ALL SEQUENCES IN SCHEMA public TO eanhl_app;
--> statement-breakpoint

-- Applies to objects that the CURRENT role (the one applying this file: `eanhl`) creates from now on.
ALTER DEFAULT PRIVILEGES IN SCHEMA public
  GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO eanhl_app;
--> statement-breakpoint

ALTER DEFAULT PRIVILEGES IN SCHEMA public
  GRANT USAGE, SELECT, UPDATE ON SEQUENCES TO eanhl_app;

COMMIT;
