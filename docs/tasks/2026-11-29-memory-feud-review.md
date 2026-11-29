# Task: The review accepts a feud that the MEMORY block shows

- **State:** Deployed 2026-11-29 (`news` at `8199d6b5`; rules 2026-11-29.4; rollback `:rollback-he-2026-11-29-pre-feud-review`)
- **Lane:** Discord (`apps/discord/src/news/prompts.ts`, review prompt only)
- **Risk:** low (review rule wording; no new facts)
- **Slug:** feud-review (branch `work/feud-review`, worktree `.claude/worktrees/feud-review`)
- **Operator approval:** 2026-11-29 ("fix the feud rule")
- **Operator gate before merge:** no (the Lead checks a review sample)
- **Needs a deploy:** `news` (operator's OK); raise `NEWS_RULES_VERSION` (the Lead)

## Why

With memory ON, a writer may voice a feud from its MEMORY block (relationship line "X and Y: feud" or a feud
storyline). The review prompt (`buildReviewPrompt`, `apps/discord/src/news/prompts.ts` ~952 and rule 11 ~991) still
says "The writer was offered no reporter take: a running grudge or beef against a player is a problem" and "A grudge
against a player without an offered take." In the memory-nudge Opus sample, Gord's article on game 3482 ("Beev and I
are not on speaking terms, but 6 points is 6 points") was rejected for that reason.

## Goal

A grudge or beef between the **writing reporter** and a player is acceptable when the MEMORY lines given to that
writer show a feud (or war) between exactly that reporter and that player; everything else in rule 11 stays. Without
such a memory line the rule stays as today. Keep the change confined to the review prompt; when memory is OFF or has
no feud line, the review prompt text is unchanged.

## Paths

- **May edit:** `apps/discord/src/news/prompts.ts` (review prompt only) + `prompts.test.ts`, this task file.

## Checks

- discord typecheck and tests (writer-prompt switch-OFF hashes must still pass); prettier.
- Evidence: one review call (Opus, nothing posted) on Gord's feud article draft with its memory lines: accepted for
  the feud (or rejected only for other reasons); spend under $0.50. The memory-nudge harness has `SAMPLE_REVIEW=1`.

## Log

- 2026-11-29 Lead3: written.
- 2026-11-29 task agent: done, State Verify. See Report.

## Report (task agent, 2026-11-29)

- **Rule change** (`apps/discord/src/news/prompts.ts`, review prompt only): new `feudsOfNotes(notes)` reads the trusted notes
  for a feud or war of a desk reporter: the storyline sentence ("Gord Pettibone and Beev are not on speaking terms" / "are at open
  war") and the card line ("Gord Pettibone and Beev: feud" / ": open war"). For each pair found, the review prompt gets the line "The
  desk notes show a feud or war between R and P: a grudge or beef voiced by R against P, as his own view and about hockey, is not a
  problem." and "A grudge against any other player, or by any other reporter, is still a problem."; rule 11 ends with ", unless a desk
  note above shows the feud between that reporter and that player". Simmering, warm, fan and glazing give nothing. With no feud note
  (memory OFF, no trusted notes, other notes) the review prompt text is unchanged, and the "no offered take" line stays. Rest of
  rule 11 untouched. Writer prompts untouched.
- **Checks:** failing test first (1 fail), then green. discord typecheck clean; discord tests 1161 pass, 0 fail (writer-prompt
  switch-OFF hashes pass); prettier clean on the changed files (`pnpm format:check` lists 8 old docs/worker files, not mine).
- **Review sample** (claude-opus-5-5, effort low, nothing posted or stored; live database only read, through an SSH tunnel and a
  600-mode URL file with `default_transaction_read_only=on`, both now gone; key only in the process): fact sheet for match 3482 from the
  `news` container (GET only). The harness's own review call (`SAMPLE_REVIEW=1`, one run, $0.30) rejected Gord's article, but its
  `textForReview` has no "By Gord Pettibone" byline (the live cycle adds it), so the review said no reporter was named: a harness gap
  (`dryrun-samples-cli.ts` is outside my paths; not changed). So I reviewed that draft directly with the live shape (byline added, the
  4 memory lines as trusted notes: card "Gord Pettibone and Beev: feud", storyline "... not on speaking terms"). Two reviews of the same draft: with the unsupported "500th goal" sentence, REJECTED, but only for "played like the top-paid man he is" (his cap hit is third on the sheet), not for the feud; with that sentence removed, ACCEPTED (ok = true). The review is not fully stable on the other problems, but the feud is no longer a finding in either run. Spend: $0.30 + 2 x $0.046 = about $0.39 (cap $0.50).
- **Not done:** `NEWS_RULES_VERSION` not raised (Lead); no deploy (news needs the operator's OK); the harness byline gap is for the Lead.
- **Git state:** branch `work/feud-review` from `main` `8ac37221`; two code commits and this report commit. Not pushed.
- 2026-11-29 Lead3: merged ff `8199d6b5` (discord 1161 pass); operator "deploy news"; news rebuilt ("memory pass: on").
  Follow-up: `dryrun-samples-cli.ts` review text lacks the live "By <reporter>" byline.
