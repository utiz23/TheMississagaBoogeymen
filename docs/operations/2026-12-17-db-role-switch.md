# Runbook: services stop using the database superuser, and Postgres 16.16 (S6 + S7)

Status: **RUN on live 2026-12-17 07:05–07:08 CST** (record in the task file).
Task: `docs/tasks/2026-12-17-sec-db-roles-pg-update.md`. Plan: `docs/planning/2026-12-17-security-review.md` (S6, S7).
Branch: `work/sec-db-roles`. Risk: high (every service changes its database login; the database restarts).

## What changes, in plain words

- Today the six services (web, worker, discord, news, press, frontoffice) log in to Postgres as `eanhl`.
  `eanhl` is a SUPERUSER. One leaked service password gives full control of the database.
- After: they log in as `eanhl_app`. That role can read and write rows in `public`. It cannot change tables,
  make roles, read server files or run programs.
- `eanhl` stays. It owns the tables. Hand-applied migrations and the nightly `pg_dump` still use it.
  **The backup job still logs in as `eanhl` (superuser).** A read-only backup role is a later task.
- `db` and `backup` move from `postgres:16-alpine` (16.15) to `postgres:16.16-alpine`. The backup image gets
  the 16.16 `pg_dump` and `pg_restore` from its base image.
- One new password: `APP_DB_PASSWORD` in the HE `.env`. 48 characters, letters and digits only.

## What the test showed (throwaway Postgres 16.16 on Hotel-Echo, 2026-12-17)

The test used the dump `eanhl-pre-fo-deploy-2026-12-03.dump` plus migration 0093 (the table list then matched the
live table list: 110 tables). The newest `daily/` dump is root-owned, so the agent could not read it.
Container `eanhl-roletest-1`: no ports, no mounts, removed by name after the test.

- `eanhl_app` is not superuser, cannot create databases or roles, cannot replicate, cannot bypass row security.
- Migration 0094 applies twice without error (idempotent).
- 110 of 110 tables and 70 of 70 sequences: SELECT, INSERT, UPDATE, DELETE, nextval pass. 0 permission denials.
- Verifier re-run on `daily/eanhl-2026-12-17.dump` (same counts as live): 110/110 tables and 74/74 sequences
  pass, a full DML pass and `nextval` on every sequence with 0 errors; idempotent; default privileges work.
- Per-service statements pass: worker (`ingestion_log`, `information_schema`), web (`users`, `sessions`,
  `live_events`), discord (`discord_posts`), news and press (`news_jobs`), frontoffice (`pg_advisory_xact_lock`,
  `front_office_spend`, `front_office_settings`).
- Login over TCP with the password works; a wrong password fails.
- These all fail with "permission denied" (SQLSTATE 42501): `COPY ... TO PROGRAM`, `COPY ... TO` a file,
  `CREATE TABLE`, `DROP TABLE`, `ALTER TABLE`, `TRUNCATE`, `CREATE ROLE`, `pg_read_file`, `CREATE EXTENSION`,
  `SET ROLE eanhl`, `pg_reload_conf()`, `CREATE FUNCTION`, `CREATE DATABASE`, `ALTER SYSTEM`.
- A table made later by `eanhl` gives `eanhl_app` the same rights (default privileges). TRUNCATE stays denied.
- `pg_dump` and `pg_restore` in the 16.16 image are 16.16; a dump of the test database lists 1176 items.

Runtime DDL check: a search of `apps/` and `packages/` found no CREATE, ALTER, DROP, TRUNCATE, COPY or `pg_*` admin
call in running code. The only special statements are `pg_advisory_xact_lock` (no grant needed) and two
`information_schema` reads in the worker (no grant needed). Migrations are hand-applied as `eanhl`, not by a
service. So the role needs no extra grant. TRUNCATE is not granted.

## Before you start (operator)

1. Pick a quiet time. The worker polls EA every 5 minutes and EA keeps only about 5 recent matches. The
   restart takes about 1 to 2 minutes. Do not start it in the middle of a game night.
2. On Hotel-Echo: `cd ~/eanhl-team-website && git status -sb && git log -1 --oneline`. It must be on `main`
   (it was on 2026-12-17, at `7a024d7b`).
   2a. **Order matters (Verifier, 12-17).** As soon as HE has pulled a `main` that contains this branch, every
   `docker compose` command there fails until `APP_DB_PASSWORD` is in `.env`. So: do steps 1-3 FIRST, while HE
   still runs the old compose file. The Lead merges this branch to `main` only after step 3 passes. No other
   deploy pulls on HE in between.
3. No change to code in `apps/` is in this branch. The images need no rebuild, except `backup`.

## Live order

Each step needs the operator's OK when it is run.

### 1. Fresh backup (rollback point)

```bash
docker compose exec backup backup.sh
ls -l ~/eanhl-backups/daily | tail -2
```

Also make a manual dump named for this change (readable by the operator):

```bash
docker exec eanhl-team-website-db-1 pg_dump -U eanhl -Fc eanhl > ~/eanhl-backups/manual/eanhl-pre-db-roles-2026-12-17.dump
ls -l ~/eanhl-backups/manual/eanhl-pre-db-roles-2026-12-17.dump
```

Tag the running images for rollback (same form as earlier deploys):

```bash
for s in web worker discord news press frontoffice backup; do
  img=$(docker inspect eanhl-team-website-$s-1 --format '{{.Config.Image}}') && docker tag "$img" "$img:rollback-he-2026-12-17-pre-db-roles"
done
```

### 2. Make the role (live SQL, as `eanhl`; services keep running and keep using `eanhl`)

The HE checkout does not have the file yet (it comes with step 4). Run this from the main PC, in the
`work/sec-db-roles` worktree, so the file goes over SSH on stdin:

```bash
ssh hotel-echo 'docker exec -i -e PGOPTIONS="-c lock_timeout=5s -c statement_timeout=30s" \
  eanhl-team-website-db-1 psql -U eanhl -d eanhl -v ON_ERROR_STOP=1 -f -' \
  < packages/db/migrations/0094_app_role.sql
```

Expect: `BEGIN ... COMMIT`, no error. The role has no password yet, so it cannot log in.

### 3. Make the password and put it in `.env` (never print it)

```bash
cd ~/eanhl-team-website
cp .env .env.bak-pre-db-roles && chmod 600 .env.bak-pre-db-roles
printf 'APP_DB_PASSWORD=%s\n' "$(openssl rand -hex 24)" >> .env
( set -a; . ./.env; set +a
  echo "length: ${#APP_DB_PASSWORD}"                      # expect 48
  printf "ALTER ROLE eanhl_app WITH PASSWORD '%s';\n" "$APP_DB_PASSWORD" \
    | docker exec -i eanhl-team-website-db-1 psql -U eanhl -d eanhl -v ON_ERROR_STOP=1 )
```

`printf` is a shell builtin, so the password is not in any process argument list. Check the login before any
restart (the container IP forces password login; 127.0.0.1 inside the container is trusted):

```bash
( set -a; . ./.env; set +a
  docker exec -e PGPASSWORD eanhl-team-website-db-1 sh -c \
    'psql -h $(hostname -i) -U eanhl_app -d eanhl -Atc "select current_user, current_setting('"'"'is_superuser'"'"')"' )
```

Expect: `eanhl_app|off`. If not, stop here. Nothing has changed for the services yet.

### 4. Get the new compose file

```bash
git pull --ff-only          # or checkout the commit that holds this branch's merge
docker compose config -q && echo compose-ok      # fails if APP_DB_PASSWORD is missing
docker compose build backup                       # new base image postgres:16.16-alpine
```

### 5. Restart the database on 16.16

```bash
docker compose pull db
docker compose up -d --no-deps db
docker compose ps db            # wait for "healthy"
docker exec eanhl-team-website-db-1 psql -U eanhl -d eanhl -Atc "select version()"   # expect 16.16
```

The services lose their connection for a few seconds and reconnect or restart on their own.

### 6. Recreate the services with the new login

```bash
P='--profile backup --profile public --profile discord --profile news --profile press --profile frontoffice'
docker compose $P up -d --no-deps web worker discord news press frontoffice backup
docker compose $P ps
```

`frontoffice` is not in `COMPOSE_PROFILES` on HE. **A `--profile` flag on the command line REPLACES
`COMPOSE_PROFILES`** (found live 2026-12-17): with only `--profile frontoffice`, discord, news and press drop out
and stay on `eanhl`. Name all six: `--profile backup --profile public --profile discord --profile news
--profile press --profile frontoffice`, and check each service's login user with
`docker compose <profiles> config --format json | jq` before the restart. `--no-deps` keeps `db` and `cloudflared` as they are.

### 7. Smoke test

```bash
# who is connected (expect eanhl_app for the six services; eanhl only for backup and this query)
docker exec eanhl-team-website-db-1 psql -U eanhl -d eanhl -Atc \
  "select usename, count(*) from pg_stat_activity where datname='eanhl' group by 1"
for s in web worker discord news press frontoffice backup; do echo "== $s"; docker logs eanhl-team-website-$s-1 --since 5m 2>&1 | grep -iE "password|authentication|permission denied|ECONNREFUSED|FATAL" | head -3; done
docker logs eanhl-team-website-worker-1 --since 6m | tail -5     # a normal poll cycle
curl -sI https://boogeymen.app | head -1                          # 200
curl -s -o /dev/null -w "%{http_code}\n" https://boogeymen.app/admin    # sign-in redirect, not 500
docker exec eanhl-team-website-backup-1 backup.sh                 # backup job still works on 16.16 (needs the OK; ~30 s)
```

Also in Discord: no error posts, and the next game still posts. The operator signs in once (member login uses
`users` and `sessions`).

Pass: `pg_stat_activity` shows `eanhl_app` sessions; no "permission denied" or authentication error in any log;
the worker finished a cycle; the site loads; the manual backup ends with a successful upload.

### 8. Clean up

Keep `.env.bak-pre-db-roles` until the next backup works, then delete it (it holds all old secrets).

## Rollback

Services only (login problem):

```bash
git checkout <the previous commit> -- docker-compose.yml
docker compose --profile backup --profile public --profile discord --profile news --profile press --profile frontoffice up -d --no-deps web worker discord news press frontoffice backup
```

This leaves `docker-compose.yml` modified in the HE checkout. Before the next `git pull --ff-only`, run
`git checkout HEAD -- docker-compose.yml` (after a revert commit is on `main`), or the pull stops.

The old compose file uses `eanhl` and `POSTGRES_PASSWORD`. Both are unchanged in `.env`, so `.env` needs no
change. The extra `APP_DB_PASSWORD` line is harmless. The role `eanhl_app` can stay.

Database image (if 16.16 fails to start): set `image: postgres:16-alpine` in `docker-compose.yml`, then
`docker compose up -d --no-deps db`. A minor version is binary compatible with the one before it. If the data
directory is damaged, restore `eanhl-pre-db-roles-2026-12-17.dump` into a fresh `db` volume.

Remove the role (only if wanted; no session may use it):

```sql
REASSIGN OWNED BY eanhl_app TO eanhl;  DROP OWNED BY eanhl_app;  DROP ROLE eanhl_app;
```

## Things to know

- **Hand-applied migrations must keep running as `eanhl`.** The default privileges belong to the role that
  creates the object. A table made by another role will not give `eanhl_app` any right.
- A new table needs no extra GRANT. A new schema, or a service that needs TRUNCATE or DDL, needs a new migration.
- The main PC's stopped fallback stack needs `APP_DB_PASSWORD` in its `.env` too. Compose refuses to start
  without it (on purpose: no silent login with an empty password).
- Dev server preview over an SSH tunnel can use `eanhl_app` with `?default_transaction_read_only=on`. It still
  uses `eanhl` today. Switching it is optional and later.
- `DEPLOY.md` and `.claude/skills/docker-redeploy/SKILL.md` still show `eanhl` in the host connection string.
  That is correct for operator tools (`eanhl` stays). Both files are outside this task's paths.
- Not done here (later): one role per service, a read-only backup role, a read-only `eanhl_app` for the
  web service, `TEMP` privilege revoke.
