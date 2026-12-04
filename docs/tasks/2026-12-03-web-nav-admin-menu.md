# Task: Account menu lists every admin tool (nav dropdown update)

- **State:** Merged 2026-12-03 (not deployed; ships with the front office deploy)
- **Lane:** Web
- **Risk:** low (admin-only links; no data change)
- **Slug:** nav-admin-menu (branch `work/nav-admin-menu`, worktree `.claude/worktrees/nav-admin-menu`)
- **Operator approval:** 2026-12-03 ("Account menu: all admin tools")
- **Operator gate before merge:** yes (desktop and phone screenshots of the open menu)
- **Needs a deploy:** yes: `web` (always the operator's OK)

## Goal and visible result

For an admin, the account dropdown in the nav bar lists **every admin page**, in the same groups as the new
admin hub, not only "Admin tools" and "Press Box". Members who are not admins see no change.

Order (under "Your account" and "Your player card", then a divider and a small "Admin" label):
Admin tools (the hub) · Front office · Contracts · Press Box · Memory · News desk · Member accounts · Mythic
cards · Trophy case · Game titles · Players (pins and pings, once the hub task adds it; until then omit it).

## Paths

- **May edit:** `apps/web/src/components/nav/nav-account.tsx` (+ its test, or a new small
  `nav/admin-links.ts` list shared with the hub task if that one is merged first), this task file.
- **Shared paths needed (Lead OK required):** none.
- **Must not touch:** the public nav links, the Stats and Roster dropdowns, the admin pages, everything else.

## Checks

- **Checks (guide section 6):** web typecheck + `test:unit`; prettier and eslint on changed files; `git diff
--check`.
- **Evidence:** screenshots of the open account menu (admin) at 1280 and 390 wide, plus one as a non-admin
  (no admin links). Test: the link list for a non-admin session has no `/admin` href.

## Done when (written before the work starts)

- **Done when:** an admin sees every admin page in the menu, one click each; only the current page lights up
  (e.g. under `/admin/press-box/memory` only Memory, not Press Box or Admin tools); every link has `prefetch`
  (house rule); the menu fits a 390 px screen (scrolls inside itself if taller than the screen); a non-admin sees
  exactly what they see today.
- **Not done if:** a non-admin sees any admin link; the menu breaks keyboard use or closing on tap outside.

## Stop conditions

Stop and write "Blocked" in the Log when: a path outside "May edit" is needed; the "done when" rule
is unclear; an operator decision is needed; a live write, deploy or anything irreversible comes next.

## Log

- 2026-12-03 20:20 Lead3: written from the operator's choice "Account menu: all admin tools". Queued after the front
  office deploy; shares the link list with the admin hub task.
- 2026-12-03 Lead3: operator "approved" → started now (not after the deploy); merge waits for the screenshot gate.
- Resume: task agent works on the branch.

## Report

- 2026-12-03 task agent: built on `work/nav-admin-menu`. New `apps/web/src/components/nav/admin-links.ts`
  (+ `admin-links.test.ts`, 4 tests); `nav-account.tsx` now renders from it. Flat admin list under a divider and
  a small "Admin" label, in the task's order (Players omitted until the hub task adds `/admin/players`). Active
  rule: longest matching href wins. Non-admin test: no `/admin` href.
- Checks: typecheck, prettier, `git diff --check` green. `test:unit` 1067/1068: the one failure is the guard
  test in `src/lib/front-office/boundary.test.ts` ("no page, component or route links to ... front office"),
  which only allows the literal `/admin/front-office` under `app/admin/` and `components/front-office/`. Fixing
  it needs a path outside "May edit": allow `components/nav/admin-links.ts` (or `components/nav/`) in its
  `admins` filter. Left for the Lead. eslint on `nav-account.tsx` shows only the repo-wide
  `@next/next/no-img-element` rule-not-found error that exists on main too.
- The account menu is desktop only (`nav:` breakpoint, 960 px); at 390 px the drawer shows one YOUR ACCOUNT
  button, so there is no open menu at phone width. `NavMenu` already caps the panel at 70dvh and scrolls inside.
- 2026-12-03 Lead3: operator "approve the admin pages" after the live preview (hub at 1280 and 390 px; Lead fix: deadline = season end minus 24 h, Jan 12 5:00 PM; the menu reads the hub's one shared link list). Merged; web 1087 pass.
