# Task: Memory step 3: reporter self-memory, running jokes, more storyline detectors, no repeated question

Source: `docs/planning/2026-12-01-chatgpt-pack-review.md` (ideas R55, R56, R57, R66; R9 and R14 need R56).
Steps 1 and 2: `docs/tasks/2026-11-29-memory-step1.md`, `docs/tasks/2026-11-30-memory-step2.md`.

- **State:** Proposed
- **Lane:** Discord (`apps/discord/src/news/`, `apps/discord/src/press/`) + Database (`packages/db/src/news/`)
- **Risk:** medium (public bot text; new memory reads)
- **Slug:** memory-step3 (branch `work/memory-step3`, worktree `.claude/worktrees/memory-step3`)
- **Operator approval:** pending
- **Operator gate before merge:** yes (dry-run samples, nothing posted)
- **Needs a deploy:** yes: `news` and `press` (always the operator's OK). A migration only if a new table is
  unavoidable; prefer the existing journal and storyline tables.

**Start only after** both claim switches of memory step 2 are on and have been watched for a night or two.

## Goal and visible result

Memory steps 1 and 2 give the bots a journal, storylines, cards and attributed claims. They do not give a
reporter a memory of himself. This task adds that, in small parts, so a reporter can stand by an opinion,
keep a concession, and share a joke the operator feeds in.

1. **Reporter self-memory (R56).** For each reporter, the system keeps: his standing opinion on a player
   (a short line), the concessions he made (a fact he gave up), and a record of what he said. A reporter
   may say "I said so" only when a record exists. He may keep a conceded point conceded. Show the record
   in the Press Box memory page so the operator can read and correct it.
2. **Two things that need R56 (do them after item 1 works):**
   - **R9:** Gord jokingly claims credit ("some of us said so earlier"), only with a record.
   - **R14:** Mercer is caught contradicting himself (he defended a player Monday and attacks him
     Friday; others notice).
3. **Running jokes fed by the operator (R57).** The operator adds each joke as a GM storyline (step 1
   already has the free-text kind). Add one "joke" label and one rule line: the writers voice it
   sparingly, never as a prediction, never about a "Go easy" or "Leave me out" player. No automatic joke
   registry (rejected as R59).
4. **More storyline detectors (R66).** For example a scoring race between two members, a breakout, and
   reporter credibility. Existing kinds: absence, position change, contract year, Club Finals, streak,
   feud, record chase, slump, contradicted claim, GM. Pick the ones that need no new data; list the
   rest as "later".
5. **No repeated question (R55).** `usedQuestions` (`apps/discord/src/press/question.ts`) covers one scrum for
   one player only. Extend it so a player is not asked the same question again across scrums and
   interviews. Keep the check cheap (a stored list of recent question keys, not a model call).
6. **Operator decision (not part of the build until he decides): slower decay for feud and war.**
   Relationship decay has a 7-day half-life (`apps/discord/src/press/relationships.ts`), so a feud heals in
   about 2 to 3 weeks by itself. A slower decay for the feud and war levels is a small change. Ask
   the operator first. Mark the answer in the Log.

## Paths

- **May edit:** `packages/db/src/news/` (journal and storyline code, the memory card builder),
  `apps/discord/src/news/prompts.ts`, `apps/discord/src/press/question.ts`, the memory page in
  `apps/web` (only if the operator needs to read or correct a reporter record there; ask the Lead first),
  their tests, this task file.
- **Shared paths needed (Lead OK required):** schema or migration files (expected: not needed);
  `apps/discord/src/press/relationships.ts` only after the operator decides item 6.
- **Must not touch:** everything else. No automatic joke registry, no vector search, no new model call
  on every message.

## Checks

- **Checks:** `pnpm --filter @eanhl/db build`; db tests for `news/`; discord typecheck and tests; prettier
  on changed files. Web typecheck if a page changes.
- **Evidence:** dry-run output for 3 recent game nights and one scrum: a reporter with a record says
  "I said so"; a reporter without a record does not; a conceded point stays conceded; a joke from a GM
  storyline appears at most once per night; the same question is not asked twice across two scrums.

## Done when (written before the work starts)

- **Done when:** in the dry runs, a reporter claims "I said so" only when a record exists, a concession
  is not argued again, a fed joke is voiced sparingly and never as a prediction, a new detector opens a
  storyline from real data, and no question repeats across sessions. Reason: the bots should
  feel consistent over many nights, and must not invent a past.
- **Not done if:** a reporter claims an opinion he never recorded; a joke or record touches a "Go easy"
  or "Leave me out" player; any number in a line is not on the sheet; item 6 is built before the operator
  decides.

## Stop conditions

Stop and write "Blocked" in the Log when: a path outside "May edit" is needed; the "done when" rule
is unclear; an operator decision is needed (item 6 is one); a live write, deploy or anything irreversible
comes next.

## Log

Newest last. One line each: date, what was done, result. End with `Resume: <the next step>` (keep
only the latest Resume line).

- 2026-12-01: task written from the ChatGPT pack review (Lead3 request). Not on the board yet.
  Resume: the Lead puts it on the board after both claim switches have run for a night or two.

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
- 2026-12-02 17:36 Lead3: operator on feud length: "depends on severity and if any action was taken to defuse the tension" → feud decay scales with severity and slows unless a defusing act happens (apology, concession, kind words); no fixed half-life.
