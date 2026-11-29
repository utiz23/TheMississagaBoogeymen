# Task: Bots use a fitting memory item (prompt nudge), before the memory switch goes on

- **State:** Deployed 2026-11-29 (`web`, `press`, `news` at `baf9bcf2`; rules 2026-11-29.3; rollback `:rollback-he-2026-11-29-pre-memory-nudge`); switch still OFF
- **Lane:** Discord (`apps/discord/src/news/prompts.ts`, `apps/discord/src/press/` prompt rules, `apps/discord/src/memory/`)
- **Risk:** medium (public bot text)
- **Slug:** memory-nudge (branch `work/memory-nudge`, worktree `.claude/worktrees/memory-nudge`)
- **Operator approval:** 2026-11-29 ("do both")
- **Operator gate before merge:** yes (dry-run samples with memory ON, nothing posted)
- **Needs a deploy:** `press`, `news` (operator's OK); raise `NEWS_RULES_VERSION` (the Lead)

## Why

Memory step 1 is live with the switch OFF (`docs/tasks/2026-11-29-memory-step1.md`). In the acceptance dry runs the
writers received correct memory but rarely used it: game posts and articles kept to the night's sheet. The block's
rules (`MEMORY_RULES` in `apps/discord/src/memory/format.ts`) say what memory is, not when to use it.

## Goal and visible result

With memory ON, writers bring in one fitting memory item when it relates to the piece, without forcing it:

- game post: at most one memory item, only when it involves a player in that post or the club's situation (e.g. a
  returning player, a contract-year player's night, a feud with the writing reporter);
- game article, night recap: one or two, woven in as context;
- week feature: up to three, as storylines of the week;
- scrum / interview: the question may draw on the player's memory (absence, contract year, a claim he made) when it
  fits the asked player; never two memory angles in one question;
- replies: only the speaker's own memory, and only if it fits.

Never: repeat the same memory item across all posts of one night (the freshness penalty already lowers it; the rule
says "vary"), state a "he says" claim as fact, or let memory crowd out the night's main story.

## Paths

- **May edit:** `apps/discord/src/memory/format.ts` (+ test), `apps/discord/src/news/prompts.ts` (+ test, the memory
  rule lines only), the press prompt rule text in `apps/discord/src/press/` (+ tests), the dry-run harness
  `apps/discord/src/memory/dryrun*.ts` (an option to force memory ON for a dry run without writing to the switch),
  this task file.
- **Must not touch:** the memory data code, the switch, schema, everything else.

## Checks

- discord typecheck; discord tests (the switch-OFF prompt hashes must still match); prettier; eslint on changed files.
- **Evidence:** the dry-run harness against live data, read only, with memory forced ON in the harness only (never the
  live switch): real model calls (key from `~/.config/eanhl/anthropic-news.key` into the process only), nothing posted
  or stored; samples: 3 game posts and 1 game article for a recent game, the latest night recap, a scrum question to a
  contract-year player, an interview question to Joey Flopfish. Count how many pieces use a memory item and check no
  invented facts. Spend under about $1.50.

## Done when

- Most samples where a memory item fits use one; no sample uses more than its limit; switch-OFF hashes unchanged;
  no invented facts; checks pass.

## Log

- 2026-11-29 Lead3: written. Live: 0091 applied, backfill 25 events / 9 storylines, NEWS_MEMORY_PASS=1 (news log
  "memory pass: on"), switch OFF.
- Resume: task agent starts.
- 2026-11-29 task agent: done on `work/memory-nudge` (2 commits, see Report). Resume: Lead repeats the checks, reads the
  samples, raises `NEWS_RULES_VERSION`, and the operator decides on the switch.

- 2026-11-29 task agent: operator chose "a": round 2 done (see Round 2 in the Report).
- 2026-11-29 Lead3: operator "deploy". Rebased; rules 2026-11-29.3; discord 1160, web 961, memory 166 pass. Merged ff `baf9bcf2`;
  web, press, news rebuilt; Barlow 11 of 11; news "memory pass: on"; switch OFF. Follow-up: the review rule "running grudge
  with no offered take" rejects memory feud lines in articles (small fix to write).
- Resume: operator turns the switch ON at /admin/press-box/memory; the Lead watches the next game night.

## Report (task agent, 2026-11-29)

- **What changed (visible effect):** `memoryBlock(mem, writer)` now prints a per-writer "How to use them" line after the shared
  rules (`MEMORY_RULES` and `USE_BY_WRITER` in `apps/discord/src/memory/format.ts`). All eight prompt builders pass their writer
  (`prompts.ts` x4, `asker.ts`, `interview-asker.ts`, `wire-replies.ts`: one argument each). Limits: game post one line per post,
  one or two posts of the night carry a line, each line once; article and night one or two lines; week up to three; scrum and
  interview one memory angle, never two; reply a clause, only about the person answered. Every writer may use none when none fits.
  The shared rules now say the lines are true events the desk may state as fact in its own words (a "claims" line stays his claim).
  Memory OFF: no block, prompts unchanged (the pinned SHA-256 tests pass). Harness: `dryrun.ts` prints each writer's own block;
  new `dryrun-samples-cli.ts` (`node dist/memory/dryrun-samples-cli.js kind:facts.json[:reporter[:playerId]] ...`) writes real samples
  with the memory forced ON inside the process only (never `setMemoryToWriters`, offers never recorded, database read only, review
  call stubbed to save money; program checks still run).
- **How it was checked:** discord typecheck green; discord tests 1160 pass (3 new rule tests; the memory-wiring test now strips
  any block); prettier clean on the changed files; eslint on the new harness shows only the repo's old dot-notation style errors
  (the same as `dryrun-cli.ts`). Live data read only through an SSH tunnel and a 600-mode URL file (deleted, tunnel closed).
  Fact sheets for matches 3482, 3481, 3480 and night 2026-11-28 came from the live `news` container (GET only).
  Model: Sonnet 5.5, nothing posted or stored. Spend about $1.40 (five runs while tuning the wording; the key never printed).
  **Samples with the FINAL rule text** (run 4): game post 3482 USES memory (Voss: "He is in the last season of his deal, and this
  line carries real weight."), game post 3481 NOT accepted (halberd signature-word check; draft used none), game post 3480 none,
  game article 3482 (pettibone) NOT accepted (code checks: "we", 5 numbers; draft used none), scrum to Stick Menace none.
  Not re-run with the final text for lack of budget: night 2026-11-28 (the earlier-wording draft was not accepted by the "4
  numbers in a sentence" check, so no usable text) and the Joey interview. With the ONE-step-earlier wording (run 3): interview to
  Joey USED the absence ("Joey, 21 days since your last game on November 8 ... What do you want to show in your first game back"),
  the pettibone article used the feud ("Beev and I are not on speaking terms, but 6 points is 6 points."), scrum none, posts none.
  **Count:** final text 1 of 3 accepted-or-drafted game posts, 0 of 2 other pieces; best over the tuning runs: 3 of the 7 sampled pieces
  used a memory item once (a post, the article, the interview). Never more than the limit; the same line never repeated across posts.
  **Done-when is only partly met:** most fitting samples did NOT use a line. Scrum and article ignore a contract-year line.
- **Invented facts:** none from memory. Every number in the accepted texts is on the sheet or in a memory line (checked: 150 goals,
  record 91-52-6, 2 straight wins, Erb 22 straight on the sheet). One suspect in a NOT accepted draft (run 4 article: "hit 500 as a
  team", not found on the sheet; the code check did not stop it, the review was stubbed). The article's "Beev and I are not on
  speaking terms" is the memory feud line plus the reporter's own voice (rule 39 allows this wording).
- **Why the effect is small (for the Lead):** the memory the writers get is weak for posts: "Last game: ... 1 day ago" lines on every
  card plus two storylines. The numbered system rules say "facts from the sheet only" and the model keeps to them. A contract-year question
  also goes through `contractQuestionProblems` (needs a `contract` on the player's sheet line), which may block memory-led
  contract questions (outside my paths: `apps/discord/src/press/asker.ts`). Fix ideas: drop the "Last game" line, or give the
  "How to use them" line a minimum ("at least one") for night and article.
- **Git state:** branch `work/memory-nudge` from `main` `1ef18c5e`; commits `89bcde79` (rules and call sites) and `d3f0eaa1`
  (wording, harness), plus the report commit. Rebased on `main` (no change since). Not pushed. `NEWS_RULES_VERSION` not raised (Lead).

### Round 2 (operator "a": Lead widened the paths; Opus, review ON)

- **Changes:** (1) the "Last game: ... (N days ago)" card line is gone (`packages/db/src/news/memory/card.ts`, tests; `assemble.test.ts` fat
  notes grown 170 to 190 chars so the size-cap tests still bite). Absence and return storylines stay. (2) Game article, night, week:
  "use at least one line when any line is about a player or the club in the piece" (limits two, two, three); game post: at most one line,
  only when it fits, no line twice across the night; scrum and interview: one memory angle when one fits the asked player. (3) The memory
  rules now say the lines are an allowed exception to any "sheet only" rule: true events the desk may state in its own words, claims stay
  claims. Memory block only; switch-OFF hashes pass. (4) `contractQuestionProblems` accepts a contract-year line in the asked player's
  memory (`memoryHasContractYear`, name + "last season of his deal"); still one contract question per scrum; another player's line does
  not count; the scrum and interview rule says so. Tests: db memory 166 pass, discord 1160 pass, typecheck db/discord/web clean, prettier clean.
- **Samples (claude-opus-5-5, normal review ON, nothing posted or stored; harness `SAMPLE_REVIEW=1`):** spend $1.96 (cap $2.50).
  Memory used in 4 of 6 pieces, 2 of 4 accepted ones:
  game post 3482 NOT accepted (signature-word check) but the draft used it (Voss: "He did it on 14 shots, in the last season of his deal.");
  game post 3481 accepted, none; game article 3482 (pettibone) NOT accepted, draft used the feud and the contract year, and the review
  flagged the feud line as a "running grudge against a player with no offered take" (a memory feud line conflicts with that review rule: a
  finding for the Lead); night 2026-11-28 accepted, used the Stick contract year ("He is in the last season of his deal, a $12.85M
  One-way ..."); Joey interview (night 2026-11-08) accepted, used the absence ("Twenty-one days off the ice. Frankly, that is a long gap
  for a guy sitting on 89 points in 60 games this season."); scrum to Stick Menace accepted, none (the contract-year line was offered,
  Opus kept to the night's six goals).
- **Invented facts:** none from memory. Checked on the sheet: 300, 200 and 100 point milestones, 259-190 shots, $1.43M per point, 14 shots,
  record 91-52-6. One suspect, only in the NOT accepted article draft: "The club hit its 500th goal of the title" (no 500 on the sheet).
- **Cleanup:** tunnel closed, URL file deleted, key never printed, live database only read (read-only session).
- **Git state:** `work/memory-nudge`, commits `89bcde79`, `d3f0eaa1`, `95587b04`, the round 2 code commit and this report commit. Not pushed.
