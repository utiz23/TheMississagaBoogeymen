# Task: Admin hub revamp: "what needs you" dashboard and grouped tools

- **State:** Merged 2026-12-03 (not deployed; ships with the front office deploy)
- **Lane:** Web (+ Queries for read-only status reads)
- **Risk:** low (admin-only page; read-only queries)
- **Slug:** admin-hub (branch `work/admin-hub`, worktree `.claude/worktrees/admin-hub`)
- **Operator approval:** 2026-12-03 ("Dashboard + groups")
- **Operator gate before merge:** yes (desktop and phone screenshots)
- **Needs a deploy:** yes: `web` (always the operator's OK)

## Goal and visible result

`/admin` opens with a short **"Needs you"** dashboard, then the tools in **groups**. The operator sees at a
glance what is waiting and what is switched on, and reaches every tool in one click.

1. **Needs you** (top; only items with something to do, each a link to the page that handles it):
   - claims waiting for review (memory claims not yet confirmed or rejected) → `/admin/press-box/memory`;
   - contract proposals waiting for approval → `/admin/contracts`;
   - front office talks frozen or blocked, and the deadline countdown (from 2027-01-05: "read the preview") →
     `/admin/front-office`;
   - anything parked (front office announcements parked, news items stuck) if a cheap read exists.
2. **Status strip** (always shown): the switches and their state (memory to writers, claims extract, claims to
   writers, front office talks / goals / deadline, player background B2), this month's AI spend against the 00
   limit (news + press + front office), the last game ingested (time, in America/Edmonton).
3. **Tools in groups**, each link with a one-line description:
   - Bots and news: News desk, Press Box, Memory;
   - Contracts and front office: Contracts, Front office;
   - Players and cards: Member accounts, Mythic cards, Trophy case;
   - Site: Game titles, Roster pins and Discord pings.
4. **Roster pins and Discord pings** move from the hub to their own page `/admin/players` (same forms, same
   actions, no change in behaviour).

## Paths

- **May edit:** `apps/web/src/app/admin/page.tsx`, new `apps/web/src/app/admin/players/` (moved pins and
  pings), new `apps/web/src/components/admin/hub/` (+ tests), new read-only query file
  `packages/db/src/queries/admin-hub.ts` (+ test, export line in `queries/index.ts`), this task file.
- **Shared paths needed (Lead OK required):** none expected.
- **Must not touch:** the tool pages themselves, every write action, the nav (separate task
  `2026-12-03-web-nav-admin-menu.md`), everything else.

## Checks

- **Checks (guide section 6):** db build + typecheck + the new query test by dist name; web typecheck +
  `test:unit`; prettier and eslint on changed files; `git diff --check`.
- **Evidence:** screenshots of `/admin` and `/admin/players` at 1280 and 390 wide, against live data read
  only (preview page, never committed); every count on the dashboard checked once by a read-only SQL query.

## Done when (written before the work starts)

- **Done when:** every "Needs you" count equals its SQL check on live (read only); every switch shown equals
  its stored value; a failed read shows "could not be read" for that panel only (never a 0, never ON); pins and
  pings work unchanged on `/admin/players`; every admin page is one click from `/admin`; no horizontal scroll at
  390 px; every `Link` to a data page has `prefetch` (house rule).
- **Not done if:** any dashboard read writes; a panel failure breaks the whole page; a switch can be flipped from
  the hub (the hub only links; switches stay on their own pages).

## Stop conditions

Stop and write "Blocked" in the Log when: a path outside "May edit" is needed; the "done when" rule
is unclear; an operator decision is needed; a live write, deploy or anything irreversible comes next.

## Log

- 2026-12-03 20:20 Lead3: written from the operator's choice "Dashboard + groups". Queued after the front office deploy.
- 2026-12-03 Lead3: operator "approved" → started now (not after the deploy); merge waits for the screenshot gate.
- Resume: task agent works on the branch.

## Report

- Built on `work/admin-hub`. Queries: `packages/db/src/queries/admin-hub.ts` (read only; each panel answers ok, not_ready or error on its own). Web: `components/admin/hub/` (pure `model.ts` + tests, `load.ts`, `hub-sections.tsx`), `lib/admin-links.ts` (grouped link list, reusable by the nav), `/admin` rebuilt, pins and pings on `/admin/players`.
- Not built: "news items stuck" and "front office announcements parked" (no cheap read). "Sign everyone out" stays on the hub.
- Tests: db `admin-hub.test.js` 11 pass; web `test:unit` 1082 pass.
- Choices to confirm: claims count = trust `claim` or `contradicted`, not expired, with a subject, not on "Leave me out". Deadline = end of the running club season; "read the preview" shows from 7 days before. AI spend = `news_ai_usage` UTC month (it already holds press and front office rows). Pin and ping actions kept in `app/admin/actions.ts` with redirects changed to `/admin/players`; boundary test allowlist extended for the hub files.
- 2026-12-03 Lead3: operator "approve the admin pages" after the live preview (hub at 1280 and 390 px; Lead fix: deadline = season end minus 24 h, Jan 12 5:00 PM; the menu reads the hub's one shared link list). Merged; web 1087 pass.
