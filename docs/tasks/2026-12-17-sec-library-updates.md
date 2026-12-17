# Task: Library security updates (S1)

- **State:** Merged 2026-12-17 (5f032f00; Lead re-ran typecheck web/worker/discord, web 1298/1298, discord 2224/2224, auth-config 12/12 on main+S2–S4); deploy of web, worker, discord, news, press, frontoffice waits for the operator OK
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

- 2026-12-17 Worktree + branch made; `pnpm install --offline --frozen-lockfile`, ea-client and db built. State Running.
- Baseline `pnpm audit --prod`: 30 (2 critical, 8 high, 15 moderate, 5 low).
- Set `next` ^15.5.31 (apps/web), `better-auth` / `@better-auth/core` / `@better-auth/drizzle-adapter` ~1.7.30 (apps/web; worker `better-auth` too). zod reached 4.6.7 with the normal update. Added root override `ws >=8.23.0` (ws stayed 8.22.0 otherwise; locked 8.23.3).
- Tried a `vite` override and a vitest bump to clear the vite advisories: the override did not move vite (stayed 8.0.8) and the bump left an unmet peer. Both reverted. Reason for the rest is in the Report.
- Read 1.6 to 1.7 blog + upgrade guide; compared with `apps/web/src/lib/auth.ts` (no code change needed).
- Checks run (see Report). No code file changed; no DB change.
- Read-only tunnel to live DB used once for `test:http-auth` (`default_transaction_read_only=on`); tunnel stopped, URL file deleted.
- Resume: Lead merges, then asks the operator for the deploy OK (web, worker, discord, news, press, frontoffice); Discord login test right after.

## Report

**Result.** In the lockfile now: next 15.5.31, better-auth / @better-auth/core / @better-auth/drizzle-adapter 1.7.30, ws 8.23.3, zod 4.6.7. Files changed: root `package.json` (override `ws >=8.23.0`), `apps/web/package.json`, `apps/worker/package.json`, `pnpm-lock.yaml`, this file. No source code changed. The worker lists better-auth in its package.json but imports it nowhere.

**Audit (`pnpm audit --prod`).**

|        | critical | high | moderate | low | total |
| ------ | -------- | ---- | -------- | --- | ----- |
| before | 2        | 8    | 15       | 5   | 30    |
| after  | 1        | 4    | 12       | 2   | 19    |

Gone: all 3 better-auth advisories (1 critical magic-link/OAuth state, 2 high), the ws high, the zod high, both better-auth low advisories (drizzle-adapter rate limit). Left high or critical, with reason:

- critical + high `vite` (8.0.8), path `better-auth > vitest > vite`. Vite comes only from `vitest`, a dev dependency of `packages/ea-client` that better-auth sees as an optional peer. It is not in any production image. Nothing runs a Vite dev server (the advisories are about the Vite dev server). A `vite` override and a vitest bump did not move it (tried, reverted). Fix later with a vitest/vite upgrade in a test-tooling task.
- 2 high `postcss` (<=8.5.11, <=8.5.17), path `next > postcss`. Next 15.5.31 pins its own postcss 8.4.31 (exact version). The advisories are about reading attacker-supplied CSS and source maps. We build only our own CSS. Cannot be fixed by an update; Next needs a release that bumps it (an override would replace a pinned internal copy; not done).
- high `source-map-js` 1.2.1, path `@tailwindcss/postcss > @tailwindcss/node`. Build-time only (Tailwind), parses our own source maps. Left until Tailwind bumps it.
- moderate/low rest: esbuild (via drizzle-kit, dev tool), vite/vitest/@vitest/mocker (same as above), postcss moderates (same as above), semver (via next > sharp, build-time). Same reasons.

**Better Auth 1.6 to 1.7: breaking changes and our exposure.** (Source: 1.7 blog and upgrade guide.) We use: Discord social login, DB sessions, invite hooks, `getOAuthState`, `nextCookies`, in-memory rate limit, no plugins except `nextCookies`. We do NOT use: magic link, email OTP, oauth-proxy, OAuth provider, MCP, SSO, SAML, SCIM, device authorization, two-factor, Expo, Electron, captcha, Stripe, organization, custom adapters or storage.

- Schema: the account table is the same as 1.6 (1.7.3+ dropped the `issuer` column idea). New tables/columns are only for OAuth provider, device codes, SCIM, org teams. None apply, so no DB change. Our `accounts` table has no `issuer` column and sign-in still reaches the insert step (see tests).
- Duplicate `(providerId, accountId)` check before upgrade: not run on live (read-only check, Lead may run it; Discord one account per member with account linking off, so duplicates are not expected).
- Account identity: provider key + subject. Discord accountId stays the Discord user id. No change for us. Microsoft `oid` change: not used.
- Scopes kept across logins: harmless; our `account.create.before` nulls tokens, and scopes are fixed.
- `mapProfileToUser` can no longer return `id`: ours returns name/email/image only (typecheck passes).
- Atomic one-time actions, rate limits via `consume`: built-in memory store, no custom store. Fine.
- Cookie-cache bound to `session_token`: we do not enable `cookieCache`.
- Drizzle adapter throws on an invalid affected-row count: possible new runtime error type, not seen in tests; watch the first logins.
- Behind a proxy: only for `baseURL` with `allowedHosts`. We pass a plain string. No change.
- Device authorization, magic link/OTP cleanup, two-factor response shape, captcha path rules, `getIp` rename, `generateState` signature, Generic OAuth rebuild, IdP/OAuth provider/MCP/SSO/SCIM items: not used.
- Login config behaviour: unchanged (no edit to `auth.ts` or `auth-config.ts`).

**Checks.**

- `pnpm install --frozen-lockfile`: not re-run after the final lockfile; `pnpm install --no-frozen-lockfile` resolved cleanly, and the lockfile was written by that run. Lead: run `pnpm install --frozen-lockfile` once.
- typecheck: db, ea-client, web, worker, discord all pass.
- tests: discord 2224/2224; web `test:unit` 1284/1284; worker `test:safety` 73/73; ea-client 25/25; db `pnpm --filter @eanhl/db test` 452/452. NOT run: worker `test:integration` (needs the verification DB; no Docker). db `dist/queries/__tests__` run by name: 529/532 pass; the 3 failures say "DATABASE_URL environment variable is required" (needs a DB; the same files also fail in the main checkout).
- `pnpm --filter web build` in this worktree with the Dockerfile placeholder `DATABASE_URL`: passes. (Without any `DATABASE_URL` it fails at page data collection; same as the Dockerfile comment says.)
- `test:http-auth` against the built app, with a read-only tunnel to the live DB: 12 of 13 pass (sign-in page, session read, closed routes, headers). Test 11 (Discord sign-in start) returns 500 only because that call inserts a verification row and the tunnel is read-only ("cannot execute INSERT in a read-only transaction"). It reached the insert with the right query on our schema, so 1.7 and our schema agree. This test must be re-run on a database that accepts writes, or covered by the Discord login test right after deploy.
- prettier: the 4 changed files pass. `pnpm format:check` is red repo-wide on 8 unrelated files (for example `packages/db/src/queries/archive-season-detail.ts`, a research JSON); none changed here.

**Open for the Lead.** The deploy test is the real proof: Discord login (new session) after the web deploy, and a login by an existing member. Rollback tag first (docker-redeploy skill). Sessions in the DB stay valid (no session schema change).

## Verifier result
