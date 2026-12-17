# Task: Services stop using the database superuser; Postgres 16.16 (S6 + S7)

- **State:** Ready
- **Lane:** DB + Ops (shared: `docker-compose.yml`)
- **Risk:** high (every service's database login changes; database restart)
- **Slug:** sec-db-roles (branch `work/sec-db-roles`, worktree `.claude/worktrees/sec-db-roles`)
- **Operator approval:** 2026-12-17 ("all of these are approved"; Codex review items 3 and 4; plan
  `docs/planning/2026-12-17-security-review.md` S6, S7)
- **Operator gate before merge:** yes (the Lead shows the operator the role plan and the maintenance steps)
- **Needs a deploy:** yes: live SQL (new role + grants), `.env` change, database container restart, all services
  recreated. Each step needs the operator's OK at the time. The agent does NONE of these.

## Goal and visible result

Today all 6 services and the backup job log in as `eanhl`, which is a Postgres SUPERUSER (bootstrap user). A
leaked password from any service = full control of the database and a path to run programs in the db container.
After: the services log in as a new role `eanhl_app` (LOGIN, NOSUPERUSER, NOCREATEDB, NOCREATEROLE) with
SELECT/INSERT/UPDATE/DELETE on all tables and USAGE/SELECT/UPDATE on all sequences in `public`, plus default
privileges so tables made later by `eanhl` get the same grants. `eanhl` stays for hand-applied migrations and
`pg_dump`. Password: new env var `APP_DB_PASSWORD` (32+ characters; the operator or Lead makes it, never printed).
Also pin `postgres:16.16-alpine` for `db`, and Postgres 16.16 client tools in the backup image (pg_dump/pg_restore).
Per-service roles are NOT in scope (later).

## Paths

- **May edit:** `docker-compose.yml` (DATABASE_URL lines and the db image tag only), `.env.example`,
  `ops/nightly-backup/Dockerfile` (base image/client version only), a new hand-written idempotent migration
  `packages/db/migrations/0NNN_app_role.sql` following the 0054 hand-write pattern (journal is FROZEN at 0045; do not
  run drizzle-kit), a runbook `docs/operations/2026-12-17-db-role-switch.md`, this task file.
- **Shared paths needed (Lead OK required):** any app code change.
- **Must not touch:** the live database, HE `.env`, running containers.

## Checks

- **First, find every runtime DDL or superuser-only use:** grep all apps and packages for CREATE/ALTER/DROP/TRUNCATE,
  `COPY ... TO/FROM` files, `pg_` admin functions, advisory locks are fine. TRUNCATE needs its own grant; list each.
- **Test on a throwaway Postgres on Hotel-Echo only:** `docker run --rm -d --name eanhl-roletest-<n>
postgres:16.16-alpine` with NO ports and NO volumes; restore the newest file from `~/eanhl-backups/daily` into it;
  apply the migration as `eanhl`; then as `eanhl_app` run the read and write paths each service uses (a short SQL
  script, inside a transaction that ROLLBACKs). Remove the container after (`docker rm -f` by its exact name). Never
  touch `eanhl-team-website-db-1`.
- typecheck is not affected; prettier on changed files.
- **Evidence:** the throwaway test output: role is not superuser; each service's statements pass; a superuser-only
  statement (`COPY ... TO PROGRAM`) fails as `eanhl_app`.

## Done when (written before the work starts)

- **Done when:** migration + compose + runbook ready; the throwaway test passes for every service; the runbook has
  the live order (backup → SQL → .env → restart db on 16.16 → recreate services → smoke test → rollback steps).
- **Not done if:** any service needs a permission the role lacks; the live database or HE `.env` was touched.

## Stop conditions

Stop and write "Blocked" in the Log when: a path outside "May edit" is needed; the "done when" rule
is unclear; an operator decision is needed; a live write, deploy or anything irreversible comes next.

## Log

## Report

## Verifier result
