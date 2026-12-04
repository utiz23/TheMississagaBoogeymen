# Task: Every bot conversation ends with a clear closing line

- **State:** Running
- **Lane:** Discord (front office + press)
- **Risk:** medium (public bot text)
- **Slug:** clear-endings (branch `work/clear-endings`, worktree `.claude/worktrees/clear-endings`)
- **Operator approval:** 2026-12-03 ("yes ... start the endings task")
- **Operator gate before merge:** yes (a list of every ending with its exact closing line)
- **Needs a deploy:** yes: `press`, `frontoffice` (with the front office deploy); the Lead raises `NEWS_RULES_VERSION` if a press prompt changes

## Why

Players told the operator they do not know when a bot conversation has ended. The operator expects a clear
line such as "I'm done talking to you" when a conversation ends.

## Goal and visible result

Every way a conversation with a bot can end posts ONE short closing line in the speaker's voice that says
plainly (a) it is over or paused, and (b) what happens next (the deal stands / write here to resume / the next
step). No ending is silent.

Front office (known today):

- severe abuse: "That is over the line. These talks are over." → add what happens next ("Your current deal stands.").
- the player walks away: "Understood. Your current deal stands." → say the talks are over for the season.
- patience runs out (ended): already clear; keep.
- no reply for 72 h (idle): today silent → Ray (or Sully) posts a pause line ("I'll park this. Write here any time
  before <deadline> to pick it up.").
- a season goal nobody answers (expired): today silent → the setter posts one line that the goal is off the table,
  with no penalty.
- frozen / override / undo / reopen / deal signed / trial Accept: check each has a line that says what happens next.
  Press (audit, then fix gaps): scrums, interviews, wire replies, addressed replies, background questions. List every
  way each ends (all questions done, the player stops answering, timeout, the player says stop, "Leave me out",
  abuse, the GM ends it) and give each a closing line where it is missing.

## Paths

- **May edit:** `apps/discord/src/front-office/` (templates, flow/turn/goals-pass for the new posts, + tests),
  `apps/discord/src/press/` (closing lines and their tests), the front office test cases and brief
  (`docs/operations/front-office-*.md`, `apps/discord/src/front-office/sim/cases/`), this task file.
- **Shared paths needed (Lead OK required):** `packages/db` only if an ending needs a stored marker (say so first).
- **Must not touch:** news desk writers and rules, the web, schema/migrations, everything else.

## Checks

- **Checks (guide section 6):** discord typecheck + test (pinned press prompt hashes: update only deliberately and
  list them); front office fake sim (`fo:sim --model fake --with-r --seeds 2`, 0 fail); prettier, eslint on
  changed files; `git diff --check`.
- **Evidence:** a table in the Report: every ending (front office and press) → today's line → the new line.

## Done when (written before the work starts)

- **Done when:** every ending in the table posts exactly one closing line that says it is over/paused and what
  happens next; template-only lines pass the front office line checks (no swearing, no binding words before a deal,
  no private words); "Leave me out" players still get NO post; no line repeats the player's abuse.
- **Not done if:** any ending is silent; a closing line posts twice; a closing line names a real person or promises a
  deal.

## Stop conditions

Stop and write "Blocked" in the Log when: a path outside "May edit" is needed; the "done when" rule
is unclear; an operator decision is needed; a live write, deploy or anything irreversible comes next.

## Log

- 2026-12-03 20:49 Lead3: written from operator feedback (players do not know when interactions end) and "yes ... start the
  endings task".
- Resume: task agent works on the branch.
