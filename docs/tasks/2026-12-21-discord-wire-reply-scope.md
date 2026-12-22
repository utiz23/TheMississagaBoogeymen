# Task: Wire replies call one game's numbers "tonight"

- **State:** Running (Blocked: see Log; Report is filled)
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
- **Shared paths needed (Lead OK required):** `apps/discord/src/press/addressed.ts` (call `replyFactsRequest('addressed', …)` for its sheet) and `apps/discord/src/press/memory-wiring.test.ts` (re-pin the two GOLDEN reply prompt hashes; the prompt changes on purpose). Lead OK 2026-12-21: my task text excluded `addressed.ts` by mistake; it is the path the 12-21 reply took.
- **Must not touch:** everything else (not `news/prompts.ts`)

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
- 2026-12-21 21:55 task agent: Blocked on 2 paths outside "May edit". Done in the allowed paths
  (wire-replies.ts + its test, commit below): `scopeLine` (one-game line, no "The night:" for a game
  sheet), rule 14, `replyFactsRequest` (reply keeps game sheet; addressed asks night sheet) used by
  `handleWireReply`. Needed from the Lead: (1) `apps/discord/src/press/addressed.ts` ~line 592-595
  builds its own sheet request (`item.matchId !== null ? fetchFacts('game', …) : fetchFacts('night', …)`):
  replace with `replyFactsRequest('addressed', item, night)` and pass its kind and key to
  `deps.fetchFacts` (import it from `./wire-replies.ts`). Without it the addressed path
  still gets a game sheet (now with the one-game line, so "tonight" is banned, but the night numbers
  are still missing). (2) `apps/discord/src/press/memory-wiring.test.ts` pins a SHA of the reply prompt
  (`GOLDEN.reply`, `GOLDEN.addressed`); the prompt changed on purpose, so 1 test fails
  ("switch OFF: the wire and addressed reply prompts are byte-identical…"). New hashes, measured:
  reply `51b41e792a53d8a9253002d687b3be46b346d1fa4656fde0e63254d101a54300`; addressed
  `dc6b05a91cd89b52b6146f5f7babea81ad9bf4621f36d51a89ca6e6976c42503` (the addressed one is the actual
  value after fixing the reply hash; with addressed.ts changed it may differ: re-measure). I did not edit
  either file. Resume: Lead OKs the two paths (or does them), then run the full discord tests.

## Report (task agent fills when state = Verify)

- **What changed (visible effect):** a game-sheet reply prompt now says "This fact sheet is ONE game:
  the game against <opponent>, played on the night of <weekday, month day>. Other games may have been
  played that night. Never call these numbers "tonight" or "the night"…" instead of "The night: …".
  New `WIRE_REPLY_RULES` rule 14 (scope). `replyFactsRequest('reply'|'addressed', item, night)` picks
  the sheet; the Reply path uses it (game sheet for a game post). Night and week sheets are unchanged.
- **How it was checked (commands, numbers):** typecheck pass; the wire-replies and addressed test
  files: 70 pass, 0 fail (6 new "wire reply scope" tests); full discord test run: 2342 tests, 2341
  pass, 1 FAIL = the `memory-wiring.test.ts` golden hash (see Log; expected, file outside my
  paths); prettier check pass on the 2 changed code files.
- **Tried, no gain:** none.
- **Not done:** `addressed.ts` still builds its own sheet request (the addressed night-sheet part of the
  fix is not live until it calls `replyFactsRequest`); `memory-wiring.test.ts` golden hashes not
  re-pinned. Both need the Lead's OK (Log).
- **Git state:** branch work/wire-reply-scope, code commit above, not rebased (main not moved by me);
  typecheck and own tests pass, 1 outside test fails on purpose.

## Verifier result (Verifier fills)

- **Ran:**
- **Got:**
- **Compared with claim:**
- **Verdict:** pass | fail | pass with notes
