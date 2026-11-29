# Task: Bots use a fitting memory item (prompt nudge), before the memory switch goes on

- **State:** Running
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

## Report (task agent fills when state = Verify)

- **What changed (visible effect):**
- **How it was checked:**
- **Git state:**
