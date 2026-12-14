# Task: Worker skips an opponent club whose clubs/info keeps failing (H1)

- **State:** Merged 2026-12-14; `worker` deploy (operator OK with the H fixes)
- **Lane:** Worker
- **Risk:** low (opponent names and logos only; match ingest untouched)
- **Slug:** opponent-info-backoff (branch `work/opponent-info-backoff`, worktree `.claude/worktrees/opponent-info-backoff`)
- **Operator approval:** 2026-12-14 ("next HE fixes approved"; plan `docs/planning/2026-12-14-hotel-echo-checkup.md` H1)
- **Operator gate before merge:** no
- **Needs a deploy:** yes: `worker` (operator OK given with the H fixes)

## Goal and visible result

EA answers 500 for `clubs/info` of opponent club 7641 every pass: 288 warning lines a day in the worker log, which hide
real errors. After 4 failed attempts for a club, the worker does not ask EA for that club again for 24 hours (in
memory; a restart may ask once more). It logs one line when it starts to skip a club, not one per pass. Clubs that
answer are unchanged. Match ingest, its retries and its timing do not change.

## Paths

- **May edit:** `apps/worker/src/ingest-opponents.ts`, a test next to it (new or existing), this task file.
- **Shared paths needed (Lead OK required):** none
- **Must not touch:** `packages/ea-client`, match ingest, everything else.

## Checks

- **Checks (guide section 6):** `pnpm --filter @eanhl/worker typecheck`, the worker tests, prettier on changed files.
- **Evidence:** a unit test: a club that fails is skipped for 24 h (fake clock), then asked again; a good club is
  asked every time; one "skipping" log line per club per skip window.

## Done when (written before the work starts)

- **Done when:** a failing club is asked at most once per 24 h after its failure; checks green.
- **Not done if:** match ingest changes; a good club is skipped.

## Stop conditions

Stop and write "Blocked" in the Log when: a path outside "May edit" is needed; the "done when" rule
is unclear; an operator decision is needed; a live write, deploy or anything irreversible comes next.

## Log

- 2026-12-14 Lead4: written.
- 2026-12-14 task agent: built `OpponentInfoBackoff` in `ingest-opponents.ts` + test; checks green; state Verify.
- 2026-12-14 Lead4: diff read, typecheck clean, 4/4 tests, merged ff.

## Report (task agent fills when state = Verify)

- **What changed (visible effect):** `fetchAndStoreOpponentClubs` skips a club for 24 h after its 4th failed clubs/info attempt (throw or empty answer), in memory, keyed by title slug + club id. One `skipping clubs/info ... for 24 h` warning when a skip window starts; none per pass. After 24 h one attempt is allowed; failure re-blocks for 24 h; success clears the club. Skipped clubs are filtered before `throttle()`/fetch. Match ingest untouched.
- **How it was checked (commands, numbers):** `pnpm --filter @eanhl/worker typecheck` clean; `pnpm --filter @eanhl/worker build` then `node --test dist/ingest-opponents.test.js`: 4/4 pass (fake clock: asked on passes 1-4, skipped on the next 280 passes, asked again at exactly 24 h, one skip-start signal per window, good club never skipped, success resets); prettier clean on both files.
- **Tried, no gain:** none.
- **Not done:** deploy (operator step). The test is not wired into `pnpm test` (that runs only the DB-backed suite); run it with `node --test dist/ingest-opponents.test.js` after build.
- **Git state:** branch, last commit, branch work/opponent-info-backoff, rebased on `main` at a77499b9, checks pass

## Verifier result (Verifier fills)

- **Ran:**
- **Got:**
- **Compared with claim:**
- **Verdict:** pass | fail | pass with notes
