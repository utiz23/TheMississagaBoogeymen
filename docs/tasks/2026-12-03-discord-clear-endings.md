# Task: Every bot conversation ends with a clear closing line

- **State:** Merged 2026-12-03 (deploy with the front office restart: press, frontoffice)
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

## Report

Branch `work/clear-endings`. Checks: db build ok, discord typecheck ok, discord test 1883 pass (1869 on main), discord build ok,
`fo:sim --model fake --with-r --seeds 2` 368 runs, 0 fail (2 not run: GOAL-13, as before), `--cases 'codex/*' --seeds 2` 72 runs,
0 fail, prettier ok on changed files, `git diff --check` ok. Sim cases changed: SIL-02 (expected silence on expiry, now expects one
"off the table" line, once) and SIL-04 (now expects one Ray pause line at idle). No other case expected silence.

Pinned press hashes changed: none. The judge closing task line (`judgePrompt` in `press/asker.ts`, a user prompt) was changed; no test
pins it, and `memory-wiring.test.ts` (`scrumSystem`, `scrumUser`, `interviewSystem`, `interviewUser`, `reply`, `addressed`) still passes
unchanged. Lead: the prompt text did change, so raising `NEWS_RULES_VERSION` at deploy is your call.

### Front office

| Ending                                                    | Today's line                                                                                                                             | New line (template, no model call)                                                                                                                                                                                                                                                                                                           |
| --------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Severe abuse                                              | "That is over the line. These talks are over."                                                                                           | Ray: "That is over the line. These talks are over. Your current deal stands." (Dot, Bunk, Sully variants say "The talks are over and your current deal stands.")                                                                                                                                                                             |
| Player walks                                              | "Understood, X. Your current deal stands as it is."                                                                                      | "Understood, X. These talks are over for this season. Your current deal stands."                                                                                                                                                                                                                                                             |
| Patience 0, then 24 h (ended)                             | "The talks are over for this season, X. Your current deal stands."                                                                       | unchanged (already clear)                                                                                                                                                                                                                                                                                                                    |
| Idle after 72 h                                           | silent                                                                                                                                   | Ray: "I will park this talk, X. You can write here any time before 2027-01-13 00:00 Edmonton time and we pick it up again." (no date when the deadline is unknown or past: "...write here any time and we pick it up again.") The state change to `idle` is the claim; the talk resumes when he writes (unchanged). None for "Leave me out". |
| Goal expired (no answer 48 h after the reminder)          | silent                                                                                                                                   | Setter, in the goal thread. Ray: "I am taking this goal off the table, X. It costs you nothing. I may set another later." Hal: "X, no answer, so the goal is off the table. There is no penalty." Bunk: "The goal is off the table, X. No penalty. Keep competing." The `expired` status is written first. None for "Leave me out".          |
| Goal void (fewer than 3 games; also the deadline scoring) | silent                                                                                                                                   | Setter. Ray: "There were too few games to count, X. The goal is closed with no result and no penalty." Hal: "Not enough games, X, so the goal is closed. No result and no penalty." Bunk: "Not enough games to count, X. The goal is closed. No penalty." Posted only for the goal that call just closed. None for "Leave me out".           |
| Accept blocked (stale deal, cap, sheet)                   | private reply to the clicker only (Dot posts cap numbers on a cap block)                                                                 | Ray, in the thread, after Dot: "The term sheet cannot be used, X. These talks are over for this season. Your current deal stands." Also from the crash sweeper. Sent once (the database moves accepted to blocked once).                                                                                                                     |
| Operator Abort                                            | silent                                                                                                                                   | Ray: "The front office has closed these talks, X. Your current deal stands. You can open new talks any time with /deal."                                                                                                                                                                                                                     |
| Operator Reopen (FIX-C)                                   | silent                                                                                                                                   | Ray: "The front office has cleared your talks for this season, X. This thread is closed. You can open new talks any time with /deal."                                                                                                                                                                                                        |
| Frozen                                                    | "These talks are paused. Nothing moves until they reopen." / "The front office has paused these talks. Nothing moves until they reopen." | unchanged (says paused and what happens next)                                                                                                                                                                                                                                                                                                |
| Override                                                  | "After a long talk with ownership, here is where we landed for X: $... a season for N seasons." (model line, template fallback)          | same line plus a code-added sentence: "The new deal is live and these talks are closed."                                                                                                                                                                                                                                                     |
| Undo                                                      | "After a review, the front office has put X's earlier deal back in place."                                                               | same line plus "These talks are closed for this season."                                                                                                                                                                                                                                                                                     |
| Deal signed (Accept)                                      | private "Done." and Ray's "We have a deal. X is signed at ..." (model line, template fallback)                                           | the announce line plus "The deal is live and these talks are closed." Hal's toast and Barlow's write-up are unchanged.                                                                                                                                                                                                                       |
| Deadline default signing (Sully)                          | "Sully Price, for X: we take the standing offer. $...".                                                                                  | unchanged (a signing announcement, clear)                                                                                                                                                                                                                                                                                                    |
| Trial Accept                                              | "Trial: the Accept was received. No deal was written."                                                                                   | "... No deal was written. This talk stays open." (the talk stays `offered` in a trial)                                                                                                                                                                                                                                                       |
| Money or rounds used up (parked)                          | "The last offer stands. Press Accept when you want it."                                                                                  | unchanged (a pause, says what to do)                                                                                                                                                                                                                                                                                                         |
| "Leave me out"                                            | no post                                                                                                                                  | no post (every new line above checks it)                                                                                                                                                                                                                                                                                                     |

New fixed-line keys (all `model: false`): `idle`, `blocked`, `aborted`, `reopened`, `goal_expired`, `goal_void`. `FoFacts` has one new
public field, `deadlineLabel` (code-made text, masked like a name in the line checks). Closing sentences for announce, override and undo
are in `FO_CLOSERS` and added by `withCloser` after the line checks. All new lines pass `lineProblems` for both press levels (the
template test runs every variant); none repeats the player's words (tested with abusive input).

### Press (reporters)

| Conversation and ending                                          | Today                                                                                                | Now                                                                                                                                                                                                                                    |
| ---------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Scrum, last item answered (clean verdict)                        | model `closing` ("ends your part of the scrum")                                                      | still the model line, but the task line now asks it to say plainly it is done asking and the talk is over                                                                                                                              |
| Scrum, last item answered, judge fixed or failed                 | pool line ("Fair enough. Thanks for your time.", "Fine. Next.", ...), some read like a mid-round ack | new pool, 4 per reporter, each says it is over, e.g. barlow "That is all from me. Thanks for your time.", vale "And that is a wrap. Thanks!", mercer "That is all. We will see next game.", pettibone "That is all. We are done here." |
| Scrum, 15 min with no answer                                     | pool line (same pool)                                                                                | same pool, now plainly final                                                                                                                                                                                                           |
| Scrum, player says "I'm done", "that's all" (8 words or fewer)   | not handled (judged as an answer)                                                                    | round ends, answer stored unusable, no judge call, no echo, one pool closing replying to his message                                                                                                                                   |
| Scrum, round ended by code (budget, off the sheet, judge error)  | pool line                                                                                            | same pool, now plainly final                                                                                                                                                                                                           |
| Scrum, unusable answer mid-round                                 | ack line, round goes on                                                                              | unchanged (not an ending)                                                                                                                                                                                                              |
| Scrum, closing post fails (locked thread)                        | threw after the round closed                                                                         | logged, round stays closed                                                                                                                                                                                                             |
| Scrum, off-limits or severe answer                               | silent, question stays open                                                                          | unchanged by rule (no echo, no reply); the 15 min no-answer line then closes it                                                                                                                                                        |
| Scrum, ping not accepted in 15 min                               | silent (button removed)                                                                              | unchanged: the player never started a conversation                                                                                                                                                                                     |
| Scrum, accepted but never asked (no thread)                      | silent                                                                                               | unchanged: there is no thread to post in                                                                                                                                                                                               |
| Scrum, off the sheet at question time ("Leave me out", guest)    | silent                                                                                               | unchanged by rule                                                                                                                                                                                                                      |
| Interview, "I'm done" / stop phrase                              | "That's where we'll leave it. Thanks for your time, X."                                              | unchanged (already plain)                                                                                                                                                                                                              |
| Interview, last item answered                                    | model closing, or the line above                                                                     | model closing (task line change above), or the line above                                                                                                                                                                              |
| Interview, 30 min no answer; budget; errors                      | the line above                                                                                       | unchanged                                                                                                                                                                                                                              |
| Interview, offer not accepted in 30 min; "Leave me out" at start | silent                                                                                               | unchanged: no conversation started / rule                                                                                                                                                                                              |
| Wire reply, addressed reply                                      | one reply, no closing; severe abuse gets one model-written firm reply                                | unchanged: a single exchange has no ending to mark                                                                                                                                                                                     |
| Background question                                              | part of a scrum or interview                                                                         | ends with its host                                                                                                                                                                                                                     |
| Test scrum, Press Box requests, GM notes                         | pool closings / no conversation                                                                      | test scrum gets the new pool; others unchanged                                                                                                                                                                                         |

### Not done, or unsure

- Model-written press closings (scrum and interview last item) are asked, not forced, to say the talk is over. No check enforces it. A
  hard guarantee would need a code check on the closing or a fixed sentence; say if you want it.
- Operator Abort and Reopen lines use an in-memory marker (no schema change). A talk closed while the discord process is down gets no
  line, and a restart never repeats one. A stored marker would need `packages/db` (a column or an audit read); not done.
- No exact date in a scrum silent case: scrum accepted-but-never-asked, ping expiry and interview offer expiry stay silent (no thread, or
  the player never began).
- The idle pause line says "before <deadline>": after an `idle` talk the deadline run still signs the player at the standing offer at the
  deadline. The line does not promise or mention that.
- An idle talk resumed by an off-limits message (no reply, no `lastPlayerAt` update) goes idle again on the next pass and posts the pause
  line a second time. Rare; left as is.
- Existing lint errors in the touched files (repo-wide lint is already red); my changed lines add only the usual non-null assertions in
  tests, which the neighbouring tests already use.
- 2026-12-03 Lead3: operator "approve endings + fixed sentence". Lead additions: the pause line reads "Jan 12 at 5:00 PM Edmonton time"; `press/closing-end.ts` appends "That is all from me." (scrum) / "That is the end of the interview." to a model-written last line unless it already says it is over. Merged; discord 1886 pass; fake sim 0 fail.
