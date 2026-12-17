# Task: Backup script keeps tokens off the command line; private files; .gitignore (S5)

- **State:** Merged 2026-12-17 (e7af9b13; Lead re-ran tests 54/0); `backup` image rebuild on HE waits for the operator OK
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

- 2026-12-17 06:02 (Edmonton) State Running; branch `work/sec-backup-script` made from main.
- Read backup.sh and the test. Old tests read the ping URL from curl argv; they now read it from the stdin record.
- backup.sh: `umask 077`; new `cq` escape helper; `hc` takes the URL suffix and sends the URL with `curl -K -`; B2 upload-URL and upload calls send `Authorization` through `-K -`; the fail body goes through a temp file (stdin is used by the config).
- Tests: stub curl records argv and stdin config; stub jq when jq is missing. 54 pass; against the old script 15 fail.
- `.gitignore`: added `.env.*`, `!.env.example`, `*.pem`, `*.key`. No tracked file is hidden by them.
- README: short Security notes section.
- Rebased on main (no change), prettier ok on README and task. shellcheck is not installed: not run.
- Resume: Lead verifies and merges; then rebuild the `backup` image on HE (operator OK).

## Report

**Done.** No secret is on any curl command line in `backup.sh`.

- Healthchecks.io ping URL (start, success, fail): now `curl -K -` with `url = "..."` on stdin.
- B2 `Authorization` headers for `b2_get_upload_url` and the upload: now `curl -K -` on stdin. The account authorize call already did this; its value is now escaped by `cq`.
- Fail ping body: written to a temp file and sent with `--data-binary @file` (stdin is now used by the config). Same 20000-byte tail, same `/fail` URL.
- `umask 077` at the top: dumps and copies 600, new folders 700. Existing files and folders keep their old mode. The container runs as root, so a host user needs `sudo` to read new copies (noted in README).
- `.gitignore`: `.env.*`, `!.env.example`, `*.pem`, `*.key`.
- Unchanged: upload retry loop, SHA-1 header, file name and content type, Healthchecks.io start/success/fail flow, `--retry`, timeouts.

**Evidence:** `bash ops/nightly-backup/test/backup.test.sh` gives 54 passed, 0 failed. New tests: fake curl records argv and stdin; no key, token, `Authorization` or ping URL in any argv; all reached curl on stdin; upload still sends file name, type and SHA-1; local copies mode 600, folders 700; `umask` is 0077 after loading. Against the old script 15 tests fail.

**Not run:** shellcheck (not installed here); a real run against the live Backblaze or Healthchecks.io (needs the `backup` image rebuilt on HE; Lead, with the operator's OK). Real curl treating a stdin config with `--retry` and `-T` was not run here; the existing authorize call already relied on the same `-K -` pattern.

## Verifier result
