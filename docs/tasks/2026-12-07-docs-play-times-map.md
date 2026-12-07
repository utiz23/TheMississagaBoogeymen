# Task: Map when the team plays (days and times)

- **State:** Verify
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
- 2026-12-07 00:30 task agent: worktree made, State Running; SQL run on live (read-only); document written; State Verify. Resume: Lead reads the document, optional Verifier re-runs the appendix SQL.

## Report (task agent fills when state = Verify)

- **What changed (visible effect):** New document `docs/planning/2026-12-07-play-times-map.md` with all sections of the task: night rule, weekday table, hour heat map, trend (4 / 8 / 13 weeks), members by weekday, mode, probable-night rule with back-test and ping time, limits, short NHL 26 comparison, SQL appendix. No code, no database write.
- **How it was checked (commands, numbers):** All queries ran read-only on live (`default_transaction_read_only=on`), SQL in the appendix. NHL 27: 181 games, 40 chains, 37 game nights (3 evenings with two chains were joined), 13 whole weeks (2026-09-07 to 12-06). Heat map sums to 181. Joey's games 3413-3420 left out of his numbers and credited to Silky (no change to Silky's numbers). `pnpm exec prettier --check` on the two files: pass.
  Key numbers: busiest Sat (10 nights) then Fri (8); median first start 18:01 (Sat 18:51); probable night = 4 or more nights in the last 8 weeks (today: Saturday only); ping 16:30 (120 min before the Saturday median); back-test over 35 days: 13 pings, 8 hits, 8 of 13 nights caught.
- **Tried, no gain:** "3 of 8" rule (24 pings in 35 days, 46% hit rate: too noisy); "2 of 4" rule (27% hit rate); "5 of 8" (the 60% idea; 75% hit rate but only 3 of 13 nights caught).
- **Not done:** Cause of the quiet stretch 2026-10-13 to 11-04 (one night) not checked against worker logs. No Verifier run yet (the task claims numbers: the Lead decides). Start times are estimated (end minus 25 minutes).
- **Git state:** branch `work/play-times-map`, rebased on `main` (see the Lead message for the hash), prettier check pass.
