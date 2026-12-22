# Task: Wire replies call one game's numbers "tonight"

- **State:** Running
- **Lane:** Discord
- **Risk:** low
- **Slug:** wire-reply-scope (branch `work/wire-reply-scope`, worktree `.claude/worktrees/wire-reply-scope`)
- **Operator approval:** 2026-12-21 ("fix the mercer bug")
- **Operator gate before merge:** no
- **Needs a deploy:** yes: `discord` (the operator's OK)

## Goal and visible result

A reporter's automatic reply in #chel never presents one game's numbers as the whole night.
On 12-21 21:28 Mercer answered Erb's "yo chill dex" with "6 shots on net tonight and scored 0":
game 3550 only. Erb had 6 goals in 5 games that night.

## Root cause (Lead, 12-21)

- Erb's message was a plain "addressed" message (not a Discord Reply). `addressed.ts` takes the
  reporter's latest STORED post (news item 556, about game 3550, posted ~20:28). Hand-posted one-offs
  are not news items, so the latest stored post can be several games old.
- `handleWireReply` (`apps/discord/src/press/wire-replies.ts` ~line 497) then fetches the GAME sheet
  of that post (`fetchFacts('game', matchId)`), but `wireReplyPrompt` frames it with
  `whenLine(facts)` = "The night: Monday, December 21." The wire rules (`WIRE_REPLY_RULES`) have no
  rule like article rule 13 ("never call one game 'the night'"). The model wrote "tonight".
- The same path answered Silky correctly only because his record line was in that one game.

## Fix (decided by the Lead)

1. An `addressed` message (kind `addressed`) uses the NIGHT sheet (`fetchFacts('night', night)`):
   the member speaks now, about the night so far. A Discord Reply to a game post keeps the game sheet.
2. When the sheet is a game sheet, the prompt says so in words instead of "The night: …":
   one game, the opponent name from the sheet, the night it was played; "Other games may have been
   played that night. Never call these numbers 'tonight' or 'the night'; say 'that game' or
   'against <opponent>'." Every digit in that line must come from the sheet (the fact check).
3. Add a wire rule with the same meaning (next free number; keep the existing numbering of 1-13).

## Paths

- **May edit:** `apps/discord/src/press/wire-replies.ts`, its tests (`apps/discord/src/press/*wire-repl*.test.ts`, a new test file is fine), this task file
- **Shared paths needed (Lead OK required):** none
- **Must not touch:** everything else (not `addressed.ts`, not `news/prompts.ts`)

## Checks

- **Checks (guide section 6):** `pnpm --filter @eanhl/discord typecheck` and its tests (`pnpm --filter @eanhl/discord test`), prettier on changed files
- **Evidence:** test names and output; the new prompt text for a game sheet and for an addressed message

## Done when (written before the work starts)

- **Done when:** a test proves an addressed message asks for the night sheet; a test proves a Reply
  to a game post asks for the game sheet; a test proves a game-sheet prompt has the one-game line and
  no "The night:" line; the new rule is in `WIRE_REPLY_RULES`; all discord tests pass.
- **Not done if:** any existing test is changed to pass without a reason in the Log.

## Stop conditions

Stop and write "Blocked" in the Log when: a path outside "May edit" is needed; the "done when" rule
is unclear; an operator decision is needed; a live write, deploy or anything irreversible comes next.

## Log

- 2026-12-21 Lead: task written after the 12-21 #chel night; root cause traced in the live
  `news_wire_replies` rows 16 and 18. Resume: task agent builds the fix.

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
- **Verdict:** pass | fail | pass with notes
