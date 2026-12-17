# Task: Backup script keeps tokens off the command line; private files; .gitignore (S5)

- **State:** Ready
- **Lane:** Ops
- **Risk:** low-medium (nightly backup path)
- **Slug:** sec-backup-script (branch `work/sec-backup-script`, worktree `.claude/worktrees/sec-backup-script`)
- **Operator approval:** 2026-12-17 ("all of these are approved"; plan `docs/planning/2026-12-17-security-review.md` S5)
- **Operator gate before merge:** no
- **Needs a deploy:** yes: rebuild the `backup` image on HE (Lead, with OK)

## Goal and visible result

1. `ops/nightly-backup/backup.sh` passes B2 auth tokens with `-H` on the curl command line (lines ~185–192), and the
   Healthchecks ping URL as an argument (lines ~30–32). Anyone on the host can read process arguments. Give every
   secret to curl through a config on stdin (`curl -K -`), the way `b2_authorize_account` already does (line ~174).
2. New files the script writes are private: `umask 077` at the top (dumps 600, folders 700).
3. `.gitignore` adds `*.pem`, `*.key`, `.env.*` (keep `!.env.example`) if not there.
   The backup does the same work as before; only how it hands secrets to curl changes.

## Paths

- **May edit:** `ops/nightly-backup/backup.sh`, `ops/nightly-backup/test/*`, `ops/nightly-backup/README.md`,
  `.gitignore`, this task file.
- **Shared paths needed (Lead OK required):** none
- **Must not touch:** `ops/backup/` (the other producer), docker-compose.yml, HE.

## Checks

- **Checks:** `bash ops/nightly-backup/test/backup.test.sh` green; `shellcheck` on backup.sh if installed; the dry run
  mode the script has.
- **Evidence:** a test (fake curl that records its argv) proving no token, key or ping URL appears in any curl argv;
  a test that a written dump is mode 600.

## Done when (written before the work starts)

- **Done when:** no secret in any curl argv; new files 600; tests green.
- **Not done if:** upload, SHA-1 check, retry or the Healthchecks ping behave differently.

## Stop conditions

Stop and write "Blocked" in the Log when: a path outside "May edit" is needed; the "done when" rule
is unclear; an operator decision is needed; a live write, deploy or anything irreversible comes next.

## Log

## Report

## Verifier result
