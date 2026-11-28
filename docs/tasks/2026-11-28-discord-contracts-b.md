# Task: Pretend player contracts, part B (bots and news use them)

- **State:** Ready (starts after part A is deployed)
- **Lane:** Queries (`packages/db/src/news/`) + Web (`apps/web/src/lib/news/`) + Discord (press and news prompt rules)
- **Risk:** medium (public bot text about teammates' deals)
- **Slug:** contracts-b (branch `work/contracts-b`, worktree `.claude/worktrees/contracts-b`)
- **Operator approval:** 2026-11-28 16:17 (operator "7 c, 8 b, 9 a")
- **Helper model:** Sonnet
- **Operator gate before merge:** yes (dry-run sample questions and one sample signing item; nothing posted)
- **Needs a deploy:** `web` (the fact sheet), then `press` and `news`; also raise `NEWS_RULES_VERSION`

## Goal and visible result

D9 a: reporters and the news desk know each member's approved contract and can use it ("You're on a one-year
deal: is this a contract year?"). When the GM approves a new deal, the news desk can write a short signing item.
D8 b: in the first night of a new NHL title, the news desk can write that deals ran down and who is a free agent.

## Lead's defaults (the operator may change them)

1. **Fact sheet:** each member line gets `contract` (type, cap hit, length, years left, free agent yes/no, approved
   date) from part A's query; null when there is no approved deal. Guests and AI goalies: always null.
2. **Writer rule** (scrum, interview, news): use only the sheet's contract, never invent or round a number
   differently; at most one contract question per scrum and only when it fits the night (a big night on a cheap
   deal, a contract year); never mock a player for a low number. The pretend frame stays inside the bots' world:
   they treat deals as club business, not as real money.
3. **Signing item:** a deal approved since the desk's last run is a news fact ("GM signs Beev: two-way, 1 year,
   $850K"). The item goes through the normal news queue and review. GM notes on the deal may be quoted only if the
   GM wrote them as public.
4. **New title:** on the first night of a new title, a "deals ran down" fact lists who became a free agent. No
   live effect until NHL 28; tested with fixtures.

## Paths

- **May edit:** `packages/db/src/news/contract.ts` (+ test), `packages/db/src/queries/news.ts` (a contracts read only,
  - test), `apps/web/src/lib/news/` (load and rank facts, + tests), `apps/discord/src/press/asker.ts`,
    `apps/discord/src/press/interview-asker.ts`, `apps/discord/src/news/prompts.ts`, `apps/discord/src/news/fact-check.ts`
    (accept contract numbers from the sheet) (+ tests), this task file.
- **Must not touch:** part A's table and pages, schema/migrations, the worker, the score formula.

## Checks

- **Checks (guide section 6):** db build; typecheck db, web, discord; web unit; discord tests; db tests by name;
  prettier; eslint on changed files against `main`.
- **Evidence:** 5 dry-run scrum questions for a member with a deal (no posting); one dry-run signing item for Beev's
  deal; the fact sheet of one recent game shows the right `contract` lines.

## Done when (written before the work starts)

- **Done when:** every `contract` on the sample sheet equals the approved deal in the table (a Verifier compares,
  tolerance 0); no sample text has a contract number that is not on the sheet; at most 1 of 5 sample questions is
  about the contract; the new-title test lists the right free agents; checks pass.
- **Not done if:** a guest or an unapproved deal reaches a sheet; a bot text invents a contract.

## Stop conditions

Stop and write "Blocked" in the Log when: a path outside "May edit" is needed; the "done when" rule is unclear; an
operator decision is needed; a live write, deploy or anything irreversible comes next.

## Log

- 2026-11-28 16:17 Lead3: written with part A, from the operator's "7 c, 8 b, 9 a".
- Resume: starts after part A is deployed (rebase on `main` first).

## Report (task agent fills when state = Verify)

- **What changed (visible effect):**
- **How it was checked (commands, numbers):**
- **Tried, no gain:**
- **Not done:**
- **Git state:**

## Verifier result (Verifier fills)

- **Ran:**
- **Got:**
- **Compared with claim:**
- **Verdict:**
