# Task: Cast v2 for the live press: new voices for 8 reporters, retire June Halberd

- **State:** Proposed
- **Lane:** Discord (`apps/discord/src/press/`, `apps/discord/src/news/`) + Database (`packages/db/src/news/`)
- **Risk:** medium (public bot text on every game night)
- **Slug:** press-cast-v2 (branch `work/press-cast-v2`, worktree `.claude/worktrees/press-cast-v2`)
- **Operator approval:** 2026-11-29 (cast decision: "lets axe halberd, and keep price"; character bible v2)
- **Helper model:** Sonnet
- **Operator gate before merge:** yes (dry-run samples, nothing posted)
- **Needs a deploy:** yes: `press` and `news` (and `web` if a page changes); raise `NEWS_RULES_VERSION` (the Lead, at merge). Always the operator's OK.

## Why

The reporters differ in tone, not in how they think: on 2026-11-28 four of them took the same numbers
to the same conclusion. Character bible v2 (`docs/specs/character-bible-v2.md`, read its header
first) gives each one a different lens. June Halberd is retired: without video she only duplicated
Mara Quill. Two live bios also claim data the bots do not have (Quill: "shot quality", "possession
value"; Halberd: "breakout lanes", "weak-side rotations", byline "Film Room").

## Goal and visible result

1. **New bios and voice briefs** for Pettibone, Mercer, Vale, Barlow, Quill, Bergstrom, Voss and
   Father Rink, taken from the "implementation-ready bio and voice brief" of each bible section.
   **Shorten** them to the current length (one or two paragraphs). The psychology and chemistry
   tables are not prompt text.
2. **What each one notices**, as one line per voice brief: Gord = reputation against production;
   Mercer = contradictions and claims; Vale = the most entertaining true detail; Barlow = the plain
   record and what is repeatable; Quill = the wrong comparison, sample size, positions and modes; Bergstrom
   = the long view and team contribution; Voss = careers, milestones and the overlooked player;
   Rink = big moments only. Also use the bible's table "Voice, vocabulary and conversational
   tendencies" (columns "Correction/challenge response" and "Hockey focus"). Ignore its rows for
   cut characters.
3. **Admitting mistakes:** each voice says how this character admits a wrong fact (always) and a missed
   prediction (always). How fast the character changes an opinion is in character.
4. **Quill's bio** no longer names data the bots lack.
5. **Halberd retired:** switched off (`news_reporter_switch`, the Press Box or `/admin/news` switch) and
   never picked for posts, articles, replies, scrums, panels, interviews, `/gm` asks or name-addressed
   messages. Her old posts and her reporter page stay as history. Lines of other reporters that name her
   (`RELATIONSHIPS`, for example Vale → Halberd) are removed or moved to another pair.
6. **Typical words:** keep the current lists, except Mercer may get the bible's proposed list if the
   signature-word check still passes. No other config numbers change (disposition, range, big night).

## Paths

- **May edit:** `packages/db/src/news/reporters.ts`, `apps/discord/src/news/assign.ts`,
  `apps/discord/src/press/relationships.ts`, `apps/discord/src/press/fallbacks.ts`, the press code
  that picks a reporter (panel, addressed messages, wire replies) where it ignores the switch, their
  tests, this task file.
- **Shared paths needed (Lead OK required):** schema files only if the switch cannot do the job
  (expected: not needed; the `reporter` checks may keep `'halberd'` for history).
- **Must not touch:** everything else. No new features from the bible (callbacks to older
  conversations, running jokes, multi-night campaigns, unprompted characters, broadcast pairs,
  front office, coaching changes).

## Checks

- **Checks:** `pnpm --filter @eanhl/db build`; db tests for `news/`; discord typecheck and tests
  (`apps/discord`); prettier on changed files.
- **Evidence:** dry-run output for 3 real recent game nights: posts and one scrum question per
  reporter, before and after, side by side. A dry-run name-addressed message to "June" gets no Halberd
  answer. If the dry-run can take a made-up sheet, also run the bible's 7-0 test night ("Testing and
  administration": A 4 G 1 A, B 4 A, C 12 hits, goalie 28 saves) and compare with the expected
  line for each reporter there.
- **If two reporters still make the same point** with the new voices: stop and report it. An angle
  rule in `apps/discord/src/news/prompts.ts` is a separate task.

## Done when (written before the work starts)

- **Done when:** on the dry-run nights, the 8 reporters reach visibly different points from the same
  game (no two posts about the same game make the same point), every fact is on the sheet, and no
  Halberd output appears anywhere.
- **Not done if:** any voice brief is more than about twice its current length; a post recites the box
  score; a bio or brief claims video, plays, shot quality or other data the bots lack; swearing goes
  beyond the current mild list and the current three reporters.

## Stop conditions

Stop and write "Blocked" in the Log when: a path outside "May edit" is needed; the "done when" rule
is unclear; an operator decision is needed; a live write, deploy or anything irreversible comes next.
Switching Halberd off on live is a live write: the operator does it (one click in the Press Box), or
says OK.

## Log

Newest last. One line each: date, what was done, result. End with `Resume: <the next step>` (keep
only the latest Resume line).

- 2026-11-29: task written from the cast decision (non-Lead chat). Not on the board yet.
- 2026-12-01: inputs from the ChatGPT handoff added (voice table, 7-0 test night). The bible body
  is now the newer handoff copy; its cast header still wins.
  Resume: the Lead puts it on the board and assigns a task agent.

## Report (task agent fills when state = Verify)

- **What changed (visible effect):**
- **How it was checked (commands, numbers):**
- **Tried, no gain:**
- **Not done:**
- **Git state:** branch, last commit, rebased on `main` at <hash>, checks pass/fail

## Verifier result (Verifier fills)

- **Ran:**
- **Got:**
- **Compared with claim:**
- **Verdict:**
- 2026-12-01 Lead3: note from a side chat: `loadPressDiscord` (`apps/discord/src/press/config.ts`) requires all 9 `PRESS_TOKEN_*` values, Halberd's too. Retiring her must keep her token in the env, or the code must stop requiring it. Decide in the build.
