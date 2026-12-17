# Task: Library security updates (S1)

- **State:** Ready
- **Lane:** Shared (package files + lockfile)
- **Risk:** medium (login library minor version jump; every Node service rebuilds)
- **Slug:** sec-library-updates (branch `work/sec-library-updates`, worktree `.claude/worktrees/sec-library-updates`)
- **Operator approval:** 2026-12-17 ("all of these are approved"; plan `docs/planning/2026-12-17-security-review.md` S1)
- **Operator gate before merge:** no
- **Needs a deploy:** yes: web, worker, discord, news, press, frontoffice (Lead asks the operator for the deploy OK; Discord login test right after)

## Goal and visible result

Close the known library advisories. `next` to 15.5.31 (December security release; NOT 15.5.29). `better-auth`
(+ `@better-auth/core`, `@better-auth/drizzle-adapter`) to the newest 1.7.x (≥ 1.7.7) in `apps/web` and
`apps/worker`. `ws` ≥ 8.23.0 and `zod` ≥ 4.6.6 through `pnpm.overrides` in the root `package.json` only if a normal
update does not reach them. Nothing the user sees changes.

## Paths

- **May edit:** root `package.json`, `pnpm-lock.yaml`, `apps/*/package.json`, `packages/*/package.json`, code that
  must change because of a library API change (list each file in the Log), this task file.
- **Shared paths needed (Lead OK required):** any DB schema change. If better-auth 1.7 needs new auth tables or
  columns: STOP, write "Blocked" with the exact SQL it wants.
- **Must not touch:** feature code that does not need to change, migrations.

## Checks

- **Checks (guide section 6):** `pnpm install --frozen-lockfile` works; typecheck for every package; worker tests;
  discord tests; db tests; `pnpm --filter web build` IN THIS WORKTREE (its own `.next`; no dev server is running);
  prettier on changed files.
- **Evidence:** `pnpm audit --prod` before and after (counts by level, and the advisories left with a reason
  each). Read the better-auth 1.6 → 1.7 changelog; write in the Report every breaking change and why it does or
  does not touch us (we use: Discord social login, sessions, admin role checks; NOT magic link, NOT oauth-proxy).

## Done when (written before the work starts)

- **Done when:** next 15.5.31, better-auth ≥ 1.7.7, ws ≥ 8.23.0, zod ≥ 4.6.6 in the lockfile; no high/critical
  advisory left in `pnpm audit --prod` without a written reason; all checks green.
- **Not done if:** a DB schema change is needed and not reported; the login config changes behaviour.

## Stop conditions

Stop and write "Blocked" in the Log when: a path outside "May edit" is needed; the "done when" rule
is unclear; an operator decision is needed; a live write, deploy or anything irreversible comes next.

## Log

## Report

## Verifier result
