# Task: Map when the team plays (days and times)

- **State:** Merged 2026-12-07 00:33 (`7ffe3bf8`)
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

## Verifier result

- **Verifier:** independent run, 2026-12-07 (own SQL, read-only on live, `default_transaction_read_only=on`). Numbers got before the document was read.
- **Ran:** my own CTE chain on NHL 27 matches (`game_titles.slug = 'nhl27'`): sort by `played_at` (game end); a new chain when the gap to the previous end is 90 minutes or more; chains whose first game falls on the same evening (05:00 to 05:00, Edmonton) joined into one night; start = end minus 25 minutes; weekday = weekday of the first start. Member nights from `player_match_stats` rows per night. Also: Joey's rows with and without matches 3413 to 3420; 6s/3s mix per night; heat map by weekday and start hour.
- **Got:**
  - 181 games, 40 chains, 37 game nights. Games per weekday (Mon to Sun): 14, 11, 9, 17, 42, 66, 22 (sum 181). Nights per weekday: 4, 2, 3, 5, 8, 10, 5.
  - Median first start: all nights 18:01 (middle 50% 17:27 to 18:50); Saturday 18:51; Friday 18:24. Other weekdays: Mon 17:48, Tue 18:01, Wed 17:55, Thu 18:01, Sun 16:10. Games per night (median): all 4, Sat 6, Fri 4.5.
  - Last 8 whole weeks (2026-10-12 to 12-06): Saturday 5 nights, Friday 2 nights. Last 4 weeks: Saturday 4, Friday 1. All 13 whole weeks: Saturday 9, Friday 7. Saturday median first start in the last 8 weeks: 18:35.
  - Nights played out of 37: Silky (2) 35, Stick Menace (3) 35, Erb (1) 32, Beev (8) 21, Raz (6) 20, Z Wang (11) 13. Last 8 weeks (of 15 nights): Silky 15, Stick Menace 15, Erb 14, Beev 12, Raz 5.
  - Joey (5): 60 rows in NHL 27, 52 without games 3413 to 3420; his last own game 2026-10-08 19:31. Nights played without those games: 16 of the 20 nights up to 10-08. Games 3413 to 3420 are 8 NHL 27 games on 2026-11-07 and 11-08; Joey has a row in each, Silky has none (so "credited to Silky" changes no number: he played other games those nights).
  - Mode: 158 games 6s, 23 games 3s. Nights: 27 only 6s, 3 only 3s, 7 both (3s on 10 nights).
  - Heat map (weekday by start hour) from my SQL equals the document table cell by cell; rows sum to 181.
- **Compared with claim:** Every count equals the document (181 / 40 / 37; weekday nights and games; Sat 5 and Fri 2 in the last 8 weeks; all member night counts; Joey 52 games, 16 of 20 nights, 8 excluded games; mode split; heat map). Medians equal to the minute or within one minute (document shows 18:01, 18:51, 18:24; mine 18:01:14, 18:51:47, 18:24:54). Every `[Qxx]` reference in the document has a block in the appendix. Times are in America/Edmonton and say so. `pnpm exec prettier --check` on the two files passes. Not re-run by me: the back-test of the ping rule (section 8.1), NHL 26 section 10, and the ping-time table (arithmetic on the medians above: Saturday 18:51 minus 120 minutes is 16:51, rounded down to 16:30, as the document says).
- **Notes (no effect on the verdict):** (1) Section 9 says Joey's "own numbers cover 20 nights up to 2026-10-08"; the correct reading is 16 played of 20 nights up to that date (section 6.1 says it right). (2) "Credited to Silky" is only a labelling choice: Silky has no rows in games 3413 to 3420.
- **Verdict:** pass with notes
- 2026-12-07 00:33 Lead4: path check (2 files, both in May edit), prettier clean, Verifier pass with notes (counts exact, medians within 1 min). Merged ff `7ffe3bf8`. Done. Step 2: `2026-12-07-discord-whos-ready-ping.md`.
