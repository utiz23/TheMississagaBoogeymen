# Task: Map when the team plays (days and times)

- **State:** Ready
- **Lane:** Docs (read-only data analysis)
- **Risk:** low (read-only queries, one planning document)
- **Slug:** play-times-map (branch `work/play-times-map`, worktree `.claude/worktrees/play-times-map`)
- **Operator approval:** 2026-12-07 ("lets start a card that maps when we play most often. days and times.")
- **Operator gate before merge:** no (the Lead reads it; the operator reads it after the merge)
- **Needs a deploy:** no
- **Helper model:** Sonnet

## Goal and visible result

One document, `docs/planning/2026-12-07-play-times-map.md`, that shows when the Boogeymen play, in Edmonton time:
which weekdays have game nights, when the first game of a night usually starts, how long a night lasts, and which
members usually play on which weekdays. It is the base for step 2 (a coach/GM "who's ready to play tonight?" ping,
task `2026-12-07-discord-whos-ready-ping.md`).

## Content (all numbers from data)

- **Game night:** games of the club with less than 90 minutes between the end of one game and the end of the next
  (`matches.played_at` is the game END: memory `played_at` semantics; a game lasts about 20 to 30 minutes). Say the rule
  you used.
- **Weekday table:** for each weekday: game nights, share of weeks with a game night, games per night (median), first
  game start (median and middle 50%), last game end (median).
- **Hour heat map:** weekday × hour (Edmonton), count of games; as a Markdown table.
- **Trend:** the same weekday shares for the last 4 and last 8 weeks against all of NHL 27, so a change in habit shows.
- **Members by weekday:** for each member (not guests, not AI goalies), the share of that weekday's game nights he
  played. Players 2 (Silky), 3, 1, 8, 6, 5 at least; Joey (5): leave out games 3413–3420 (the operator on his account) and
  say he is away since 2026-10-08.
- **Mode:** 6s and 3s apart where it matters.
- **Probable game night (proposal):** a simple rule from the data (e.g. a weekday with a game night in 60%+ of the last
  8 weeks) and a suggested ping time (e.g. 60 to 120 minutes before the median first start). Give the numbers behind it.
- **Limits:** what the data cannot say (nights with no game because nobody was on; EA's ~5-match window means missed
  games are not in the data; time zones of players).

## Paths

- **May edit:** `docs/planning/2026-12-07-play-times-map.md` (new), this task file
- **Shared paths needed (Lead OK required):** none
- **Must not touch:** everything else (no code)

## Checks

- **Checks (guide section 6):** `pnpm exec prettier --check` on the two files
- **Evidence:** the SQL used, in an appendix of the document, so the Lead can re-run it

## Done when (written before the work starts)

- **Done when:** the document has every section above, each number comes from a query shown in the appendix, times are
  America/Edmonton, Joey's games 3413–3420 are handled as said; prettier clean.
  Reason: the "who's ready tonight?" ping must fire on nights the team really plays, at a useful time, to the players
  who usually play that night.
- **Not done if:** a time is in UTC without saying so; a number has no query.

## Stop conditions

Stop and write "Blocked" in the Log when: a path outside "May edit" is needed; the "done when" rule
is unclear; an operator decision is needed; a live write, deploy or anything irreversible comes next.

## Log

- 2026-12-07 Lead4: written from the operator's message. Resume: create the worktree, run read-only SQL on live, write the document.

## Report (task agent fills when state = Verify)

- **What changed (visible effect):**
- **How it was checked (commands, numbers):**
- **Tried, no gain:**
- **Not done:**
- **Git state:** branch, last commit, rebased on `main` at <hash>, checks pass/fail
