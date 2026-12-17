# Task: Web hardening: internal routes, unused login paths, admin-page test, live-events limit (S2–S4)

- **State:** Merged 2026-12-17 (afe027bb; Lead re-ran typecheck + 1298/1298 unit tests; all /internal callers use WEB_INTERNAL_URL); web deploy waits for the operator OK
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
- **Shared paths needed (Lead OK required):** none. Widened, Lead OK 2026-12-17: `apps/web/src/app/api/auth/[...all]/route.ts` (404 on the `/api/auth/reset-password/` prefix) and `apps/web/src/lib/discord/internal-token.ts` (minimum 32).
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

- 2026-12-17: worktree `.claude/worktrees/sec-web-hardening` made from main 79b6d33d; install + ea-client/db build done.
- S2: new `apps/web/src/lib/internal-access.ts` (gate = `cameThroughPublicTunnel` + token length >= 32); called first in all 11 `/internal/*` route and page files.
- S3: `/update-session` and `/delete-user/callback` added to `DISABLED_AUTH_PATHS`; real Better Auth handler test shows 404. `/reset-password/:token` NOT added (exact-match list, a literal `:token` closes nothing; see Report).
- S3: `admin-pages-guard.test.ts` added (all 19 admin pages pass; a temporary fixture page without `requireAdmin` made it fail).
- S4: handler order changed: bearer check first, then the rate limit; 2 new tests, 1 old assertion updated.
- Checks: web typecheck green; web test:unit 1296 pass / 0 fail; prettier green on changed files. `test:http-*` not run (need a running server).
- Lead OK 2026-12-17: paths widened. `internal-token.ts` minimum is now 32 (`MIN_TOKEN_LENGTH` exported; the gate in `internal-access.ts` uses it: one source).
- Reset callback: `isClosedAuthPrefix` in `auth-config.ts`; `app/api/auth/[...all]/route.ts` answers 404 for `/api/auth/reset-password/*` on every method before Better Auth. Tests added. Typecheck green; unit 1298 pass / 0 fail; prettier green.
- Resume: none. Task agent finished; the Lead verifies and merges.

## Report

**Done (branch `work/sec-web-hardening`):**

- **S2.** `apps/web/src/lib/internal-access.ts` is the first gate of all 11 files under `app/internal/**` (8 routes and 3 pages). It answers 404 when the request came through the public tunnel (Cloudflare headers, or the public host in Host / X-Forwarded-Host / URL; the same `cameThroughPublicTunnel` as live events, plus `LIVE_EVENTS_PUBLIC_HOSTS`). Bots call `http://web:3000` (all `WEB_INTERNAL_URL` in `docker-compose.yml`; the screenshot service uses the same base), so they carry no Cloudflare header and are not refused. A source-scan test fails when a new route or page under `app/internal` lacks the gate.
- **Token length 32.** (Lead OK 2026-12-17.) `MIN_TOKEN_LENGTH` in `lib/discord/internal-token.ts` is now 32 and exported; the gate in `internal-access.ts` uses that one constant. Live token is 64.
- **S3.** `/update-session` and `/delete-user/callback` are in `DISABLED_AUTH_PATHS`. A test runs the real Better Auth handler (memory adapter, this list as `disabledPaths`): both answer 404, `/get-session` does not. **Finding:** Better Auth checks `disabledPaths.includes(path)` (exact string). `/reset-password/:token` is a route pattern, so listing it closes only the literal URL; `/reset-password/<token>` still answered 302 (tested by hand). Fixed with Lead OK: `isClosedAuthPrefix` (in `auth-config.ts`) and `app/api/auth/[...all]/route.ts` answer 404 for `/api/auth/reset-password/*` on every method, before the Better Auth handler. Tests: the helper (`/reset-password/abc123` closed; `/callback/discord`, `/sign-in/social`, `/get-session` not) and a source scan that the gate comes before the handler on all 5 methods. Not run against a live server.
- **Path strings vs versions.** All three strings are real endpoint paths in 1.6.33 (`update-session.mjs`, `update-user.mjs`, `password.mjs`) and in 1.7.30 (read from the installed copy in `work/sec-library-updates`). The `disabledPaths.includes(normalizedPath)` check is identical in 1.7.30 (`dist/api/index.mjs:171`). Core endpoint set is the same between the two; only plugin endpoints (oauth2, mcp, well-known) moved out. After both branches merge, re-run `node --test apps/web/src/lib/auth-config.test.ts`: its real-handler test fails if 1.7 renames a path.
- **Admin test.** `apps/web/src/lib/admin-pages-guard.test.ts`: every `app/admin/**/page.tsx` (19 now) must `await requireAdmin()` (comments do not count). With a temporary fixture page without it, the test failed and named the file; fixture removed.
- **S4.** `handler.ts` order is now: tunnel, secrets, content-type/declared size, bearer token, rate limit, timestamp, body, HMAC. A wrong or missing token gets 401 and takes no slot (test: 200 bad requests, then the real sender still gets all 60). A good token with a bad signature is counted (test). The old assertion "unauthenticated requests are limited too" now expects 401.

**Checks run:** `pnpm --filter web typecheck` green; `pnpm --filter web test:unit` 1298 pass, 0 fail; prettier check green on all changed files. `test:http-*` not run (they need a running server). No `next build` run.

**Needs a deploy:** web (Lead, with OK). Before deploying, confirm live `DISCORD_INTERNAL_TOKEN` is >= 32 characters (the task says 64) and that bots still reach `http://web:3000/internal/...` (one dry run of a poster).

**Extra paths touched:** two new tests in `apps/web/src/lib/` (`internal-access.test.ts`, `admin-pages-guard.test.ts`), next to the helper; the two Lead-approved files above; nothing else outside `apps/web/src/lib/`, `apps/web/src/app/internal/` and this file.

## Verifier result
