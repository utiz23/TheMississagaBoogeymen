# Task: Web hardening: internal routes, unused login paths, admin-page test, live-events limit (S2–S4)

- **State:** Ready (starts when a task-agent slot is free)
- **Lane:** Web
- **Risk:** medium (auth paths; bots use the internal routes)
- **Slug:** sec-web-hardening (branch `work/sec-web-hardening`, worktree `.claude/worktrees/sec-web-hardening`)
- **Operator approval:** 2026-12-17 ("all of these are approved"; plan `docs/planning/2026-12-17-security-review.md` S2–S4)
- **Operator gate before merge:** no
- **Needs a deploy:** yes: web (Lead, with OK)

## Goal and visible result

- **S2:** every `/internal/*` route answers 404 when the request came through the public tunnel (reuse
  `cameThroughPublicTunnel` from `apps/web/src/lib/live-events/handler.ts`). Bots call `http://web:3000` inside
  Docker, so they still work. Raise the `DISCORD_INTERNAL_TOKEN` minimum length from 16 to 32 (live is 64).
- **S3:** add `/update-session`, `/delete-user/callback`, `/reset-password/:token` to `DISABLED_AUTH_PATHS`
  (`apps/web/src/lib/auth-config.ts`); confirm in the better-auth source of the installed version that these path
  strings match. Add a test that fails when any `apps/web/src/app/admin/**/page.tsx` does not call `requireAdmin`.
- **S4:** the live-events rate limiter counts only requests that passed the token check.
  Nothing a teammate sees changes.

## Paths

- **May edit:** `apps/web/src/app/internal/**`, `apps/web/src/lib/auth-config.ts`, `apps/web/src/lib/live-events/**`,
  a shared helper for the tunnel check under `apps/web/src/lib/`, tests next to these, this task file.
- **Shared paths needed (Lead OK required):** none
- **Must not touch:** bots, compose, the session/login flow itself.

## Checks

- **Checks:** web typecheck; web tests; prettier on changed files. No `next build` if a dev server runs.
- **Evidence:** unit tests: internal route with `cf-connecting-ip` header → 404 even with a good token; without the
  header and a good token → normal; disabled auth paths → 404; admin-page test fails on a page without
  `requireAdmin` (show it with a temporary fixture); limiter not charged by bad-token requests.

## Done when (written before the work starts)

- **Done when:** all evidence tests pass; checks green.
- **Not done if:** a bot's internal call from inside Docker would fail; Discord login paths change.

## Stop conditions

Stop and write "Blocked" in the Log when: a path outside "May edit" is needed; the "done when" rule
is unclear; an operator decision is needed; a live write, deploy or anything irreversible comes next.

## Log

## Report

## Verifier result
