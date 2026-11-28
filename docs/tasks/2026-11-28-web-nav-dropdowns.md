# Task: Smoother top-menu dropdowns; the Roster menu lists every member

- **State:** Running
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
- Resume: write the open/close logic with tests, then the query, then the components.

## Report (task agent fills when state = Verify)

- **What changed (visible effect):**
- **How it was checked (commands, numbers):**
- **Tried, no gain:**
- **Not done:**
- **Git state:**

## Verifier result (Verifier fills)

- Not needed (no claimed number); the operator tries the menus.
