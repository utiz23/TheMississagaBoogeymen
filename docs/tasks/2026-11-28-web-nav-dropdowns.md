# Task: Smoother top-menu dropdowns; the Roster menu lists every member

- **State:** Deployed 2026-11-28 16:52 (`web` at `83e7bd46`; rollback `:rollback-he-2026-11-28-pre-nav`)
- **Lane:** Web (`apps/web/src/components/nav/`) + Queries (`club-members.ts`, one query)
- **Risk:** low (menu behaviour and one read query; no data change)
- **Slug:** nav-dropdowns (branch `work/nav-dropdowns`, worktree `.claude/worktrees/nav-dropdowns`)
- **Operator approval:** 2026-11-28 ("navbar dropdowns are clunky ... fix them when possible"; "we need to add all
  player pages, even players who havent played this year like benson and joeseph"; "launch agents")
- **Helper model:** Sonnet
- **Operator gate before merge:** yes (the operator tries the menus on the preview)
- **Needs a deploy:** `web` (the operator's OK)

## Goal and visible result

1. The Stats and Roster dropdowns in the top menu feel good: they open and close without flicker or a lost
   hover, they are easy to hit, and they work with the keyboard and on touch.
2. The Roster dropdown lists **every team member who has a player page**, not only this title's. Today
   `listRosterMenuMembers` takes only NHL 27 EA members and pinned players, so Benson (Pratt2016, player 12) and
   Joseph (joseph4577 "DaQuarius McBum", player 13) are missing; their pages exist (`/roster/pratt2016`,
   `/roster/joseph4577`) and `/roster` links to them.

## Lead's defaults (the operator may change them)

- **Menu groups:** "This season" (current title members, as today) first, then "Past members" (every other member
  by `MEMBER_CONDITION`, AI goalies out, as today). Same order inside a group (gamertag A–Z), jersey number shown as
  today. If the list is long, the menu scrolls inside itself (max height about 70% of the window).
- **Feel:** first find what is clunky (open the live site and the code; write the causes in the Log before changing
  anything). Expected fixes: a short open delay on hover (about 100 ms) and a close grace delay (about 250 ms) so
  moving from the pill to the menu never closes it; no gap the pointer can fall into; a short fade/slide (about
  120 ms, none with `prefers-reduced-motion`); items at least 44 px tall; Escape closes and returns focus; arrow keys
  move through the items; tap opens on touch screens with no hover. The mobile drawer (`nav-drawer.tsx`) gets the
  same member list.
- Keep `prefetch` on every `Link` (repo rule: no route `loading.tsx`).

## Paths

- **May edit:** `apps/web/src/components/nav/` (+ tests), `packages/db/src/queries/club-members.ts`
  (`listRosterMenuMembers` and its type only, + test in `packages/db/src/queries/__tests__/`), this task file.
- **Must not touch:** player pages, `/roster` page, everything else.

## Checks

- **Checks (guide section 6):** db build; typecheck db, web; web `test:unit`; db test file by name (dist); prettier
  on changed files; eslint on changed files against `main`. Do NOT run `pnpm --filter web build` (it can break a live
  dev server).
- **Evidence:** `next dev` from the worktree on the live database through the read-only tunnel (the Lead's recipe in
  `docs/operations/workflow-v2.md`; ask the Lead for the URL file if needed). Screenshots of both menus open (desktop
  and phone drawer); the Roster menu shows Benson and DaQuarius McBum under "Past members".

## Done when (written before the work starts)

- **Done when:** the Roster menu lists every member with a page (count equals the members query; Benson and Joseph
  in it); hover, click, touch and keyboard each open and close both menus without flicker (tests on the open/close
  logic where it is testable); checks pass.
- **Not done if:** a guest or an AI goalie shows in the menu; a menu link loses `prefetch`.

## Stop conditions

Stop and write "Blocked" in the Log when: a path outside "May edit" is needed; the "done when" rule is unclear; an
operator decision is needed; a live write, deploy or anything irreversible comes next.

## Log

- 2026-11-28 Lead3: written. Read only: members 12 (Benson) and 13 (Joseph) are EA members of earlier titles, not
  NHL 27; `listRosterMenuMembers` filters on `e.game_title_id = <current>`.
- 2026-11-28 task agent: causes of "clunky" found (read `nav-menu.tsx`, `nav-links.tsx`, `nav-drawer.tsx`,
  `top-nav.tsx`; probed https://boogeymen.app at 1280x800 with Playwright, read only):
  1. Opens at once on hover, no open delay. Sweeping the mouse across the bar opens the Stats menu (probe: Stats
     `aria-expanded=true` after a plain sweep to the right). Menus flash open and shut.
  2. Close grace is 180 ms. A short pause or a diagonal move to the panel can close it.
  3. A click on the ▾ while the menu is open from hover only "pins" it: nothing changes on screen, so the click
     looks dead (probe: still `true` after the click). A pinned menu never closes when the mouse goes to the other
     pill: both menus were open at once (probe: Stats and Roster `true`).
  4. Hit targets are small. The ▾ button is 26 x 35.5 px; menu rows are 39.5 px tall (target 44).
  5. No motion at all: the panel uses the `hidden` attribute, so it pops in and out.
  6. No height limit. The panel is 383 px with 7 members; with every member (about 12 or more) it can leave
     the window, and it has no scroll.
  7. No arrow keys. Only Tab moves through the rows; ArrowDown on the ▾ does nothing.
  8. The ▾ does not turn when open, so open or closed is hard to see.
  9. The Roster list comes from `listRosterMenuMembers(defaultTitleId)`: only EA members of NHL 27 and pinned
     players. Benson (12) and Joseph (13) are not in it. The mobile drawer has no member list at all.
     Not a cause: there is no gap under the pill (panel top equals pill bottom, the 10 px `pt-2.5` is inside the
     hover box).
- 2026-11-28 task agent: done. Commits f620700e (causes), 9fb2a8e1 (query), 5f878ea2 (menus). Rebased on `main`.
- 2026-11-28 task agent: operator follow-up "team listed in numerical order": members inside each group now sort by
  jersey number, lowest first; no number last, A-Z by gamertag (`compareRosterMenuMembers` in
  `roster-menu-groups.ts`, used by the Roster menu and the phone drawer). Query unchanged.
- 2026-11-28 16:52 Lead3: preview on live data (read-only tunnel): Roster menu 7 this season + 8 past = 15 = members query;
  Benson #32 and Joseph #44 under Past members; jersey order. Operator "merge and deploy nav". Rebased on `main`; checks
  pass (web 790/790). Merged ff `83e7bd46`; rollback tag, build, `up -d --no-deps web`; pages 200 on HE and public.

## Report (task agent fills when state = Verify)

- **What changed (visible effect):**
  - Roster menu now lists every member with a page: "This season" (current title members and pinned players), then
    "Past members" (everyone else by `MEMBER_CONDITION`, AI goalies out). A-Z inside each group, jersey numbers as
    before. Benson (12) and Joseph (13) land under "Past members" by the SQL (not seen on live data, see below).
  - Dropdowns: open after a 100 ms rest (a mouse that only crosses the bar opens nothing); close after 250 ms
    grace, and coming back in time cancels the close; only one menu open at a time; a click on the arrow pins the
    menu, a second click closes it; the arrow turns over while open; 120 ms fade and slide on open (none with
    `prefers-reduced-motion`); rows 44 px tall; arrow hit area about 47 x 34 px (was 26 x 35.5); panel scrolls
    inside itself at 70% of the window height; ArrowDown/ArrowUp open and move, Home/End jump, Escape closes and
    returns focus; tap opens and closes on touch.
  - Phone drawer: Roster row has a fold-out arrow with the same two groups. The drawer link list scrolls
    inside itself and the footer (Log in, title switcher) stays in view.
  - Order inside each group (operator follow-up): jersey number, lowest first; players without a number last,
    A-Z by gamertag. Tests: `roster-menu-groups.test.ts` (3 tests); web `test:unit` 790 pass.
  - `navMenuItemClass` (shared by the account menu) now gives rows `min-h-11` too.
  - Files: `nav-menu.tsx`, `nav-menu-logic.ts` (+ test), `nav-links.tsx`, `nav-drawer.tsx`, `top-nav.tsx`,
    `roster-menu-groups.ts` (+ test), `club-members.ts` (+ db test `roster-menu-members.test.ts`).
- **How it was checked (commands, numbers):**
  - `pnpm --filter @eanhl/db build`, `pnpm --filter @eanhl/db typecheck`, `pnpm --filter web typecheck`: clean.
  - `cd apps/web && node --test "src/**/*.test.ts"`: 789 pass, 0 fail (12 new: `nav-menu-logic.test.ts` 10,
    `roster-menu-groups.test.ts` 2).
  - `node --test packages/db/dist/queries/__tests__/roster-menu-members.test.js`: 3 pass (SQL text: WHERE is the
    shared member rule, no title filter in WHERE, current first then A-Z, AI goalies out). It reads SQL text; it
    does not run the query.
  - prettier on all changed files: clean. eslint on changed files: only errors that `main` has too (drawer line
    "void expression" in `NavAccount onNavigate`, `@next/next/no-img-element` rule missing, `Number()` calls in
    `club-members.ts`); none new.
  - Behaviour probe with Playwright against a local `next dev` with a dummy closed-port `DATABASE_URL` (no DB, no
    `.env`, port 3107, stopped after): sweep across bar opens nothing; hover opens at about 100 to 200 ms, not at
    60 ms; leave and return within 150 ms keeps it open; click pins and survives mouse leave; hovering Roster closes
    pinned Stats; ArrowDown opens and focuses the first row, wraps both ways, End works; Escape closes and focus is
    on the arrow; touch tap (also on the extended hit area above the pill) opens, tap again closes, tap outside
    closes; `animate()` called once normally, 0 times with reduced motion; row height 44 px. With 14 fake members
    (temporary local edit, reverted, not committed) the panel is 420 px at a 600 px window, headings "This season" and
    "Past members" show, and the drawer list scrolls with the footer visible.
  - Not run: `pnpm --filter web build` (forbidden), db tests that need Docker, the live-database preview.
- **Tried, no gain:** nothing dropped. Kept the panel `hidden` when closed (not `visibility`), because a hidden
  panel's links are not prefetched until it first opens; a visible-but-transparent panel would prefetch every
  member page on every page load. Cost: the first open triggers up to 15 prefetch requests, once per 5 minutes.
- **Not done:**
  - Screenshots on the live database wait for the Lead (needs the read-only DB URL). Lead recipe, from the worktree
    `/home/michal/projects/eanhl-team-website/.claude/worktrees/nav-dropdowns`: set `DATABASE_URL` to the
    read-only tunnel URL (`...?default_transaction_read_only=on`, per `docs/operations/workflow-v2.md`), then
    `cd apps/web && DATABASE_URL="$RO_URL" npx next dev -p 3107`, open `http://localhost:3107/`, hover Roster
    (desktop, 1280 px wide) and check Benson and DaQuarius McBum under "Past members"; at 390 px wide open the
    burger and the Roster arrow. Count check: rows in the menu (minus "Full roster") should equal
    `select count(*) from players p where p.ai_goalie_side is null and <MEMBER_CONDITION>` on the live DB.
    Do not run `pnpm --filter web build` in that checkout while it is up.
  - Jersey numbers for past members show only if they have a profile row (same as before).
- **Git state:** branch `work/nav-dropdowns`, worktree `.claude/worktrees/nav-dropdowns`, rebased on `main`
  (339b03b5), nothing pushed. Needs a `web` deploy after merge (the operator's OK).

## Verifier result (Verifier fills)

- Not needed (no claimed number); the operator tries the menus.
