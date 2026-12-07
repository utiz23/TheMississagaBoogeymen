# When the Boogeymen play: days and times (NHL 27)

Status: finished 2026-12-07 (task `docs/tasks/2026-12-07-docs-play-times-map.md`). Read-only data from the live database.
Data runs from Fri 2026-09-04 to Sun 2026-12-06 19:47. All times are **America/Edmonton** (MDT until 2026-11-01, MST after).
Every number comes from a query in the appendix (query ids in brackets).

This is the base for the "who's ready to play tonight?" ping (task `2026-12-07-discord-whos-ready-ping.md`).

## 1. Main findings

| Question                  | Answer                                                                                                                                                                            |
| ------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Busiest weekdays          | Saturday (10 nights, 66 games), then Friday (8 nights, 42 games). Sunday, Thursday, Monday follow with 5, 5 and 4 nights.                                                         |
| Usual first start         | 18:01 (middle half of nights: 17:27 to 18:50). Saturday 18:51, Friday 18:24, Sunday 16:10.                                                                                        |
| Usual night               | 4 games (median), about 2 hours 10 minutes from first start to last end. Saturday is longest: 6 games, about 2 h 40.                                                              |
| Last game ends            | Median 20:00. Saturday 22:03, Friday 21:45.                                                                                                                                       |
| Habit now (last 4 weeks)  | Fewer nights, longer nights: 2.3 nights a week and 7.6 games a night (all season: 2.7 nights, 4.9 games). Saturday every week.                                                    |
| Who plays                 | Silky and Stick Menace are on 35 of 37 nights, Erb on 32. Beev (21) and Raz (20) follow; in the last 8 weeks Beev is on 12 of 15 nights, Raz on 5. Joey is away since 2026-10-08. |
| Mode                      | 6s is 158 of 181 games. 3s is 23 games (13%), on 10 of 37 nights.                                                                                                                 |
| Probable night (proposal) | A weekday with a game night in 4 or more of the last 8 weeks. Today that is **Saturday** only. Ping at **16:30**.                                                                 |

## 2. How I counted

| Item             | Rule used                                                                                                                                                                                                                                                                                           |
| ---------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Games            | All 181 NHL 27 games in `matches` (6s and 3s, all match types). Every game has at least one member in it. [Q0a, Q0d]                                                                                                                                                                                |
| Game time        | `matches.played_at` is the game **end**. I estimate the **start** as end minus 25 minutes. Gaps between game ends inside a night: median 29 minutes (game plus lobby), so 25 is fair. [Q8]                                                                                                          |
| Chain            | Games with less than 90 minutes between one end and the next end form one chain (the rule from the task). 181 games make 40 chains.                                                                                                                                                                 |
| Game night       | One chain, except that chains on the same **evening** are joined (3 cases: 2026-09-04, 2026-09-27, 2026-10-12; gaps of 90 to 120 minutes). An evening starts at 05:00, so a game at 00:13 belongs to the night before. Result: **37 game nights**.                                                  |
| Night weekday    | The weekday of the first game start. A night that runs past midnight keeps the weekday it started on.                                                                                                                                                                                               |
| Share of weeks   | Whole Monday-to-Sunday weeks only: the 13 weeks 2026-09-07 to 2026-12-06. The launch weekend (Fri 09-04, Sat 09-05) is in the night counts but not in the shares.                                                                                                                                   |
| Members          | Players 1 Erb, 2 Silky, 3 Stick Menace, 5 Joey, 6 Raz, 8 Beev, and 11 Z Wang (41 games, last game 2026-11-14). Other players with more than 5 game rows in the data: Benson (player 12, 0 NHL 27 games). Guests with fewer games are left out. AI goalies (players 229 and 230) are left out. [Q0c] |
| "Played a night" | The member has a row in at least one game of that night.                                                                                                                                                                                                                                            |
| Joey             | Games 3413 to 3420 (2026-11-07 and 11-08) were the operator on Joey's account. They count as club games. They are **not** Joey's numbers: in the attendance tables they are credited to Silky.                                                                                                      |

## 3. Weekday table [Q1]

Nights = all 37 nights. Share = nights in the 13 whole weeks divided by 13. Times are estimated start (first game) and last game end.

| Weekday | Nights | Share of weeks | Games | Games per night (median) | First start, median | First start, middle 50% | Last end, median | Night length, median |
| ------- | -----: | -------------: | ----: | -----------------------: | ------------------: | ----------------------: | ---------------: | -------------------: |
| Mon     |      4 |            31% |    14 |                        3 |               17:48 |             17:31-17:57 |            19:30 |               1 h 56 |
| Tue     |      2 |            15% |    11 |                      5.5 |               18:01 |             17:49-18:12 |            20:34 |               2 h 33 |
| Wed     |      3 |            23% |     9 |                        3 |               17:55 |             17:41-18:18 |            19:37 |               1 h 48 |
| Thu     |      5 |            38% |    17 |                        3 |               18:01 |             17:31-18:16 |            19:40 |               1 h 24 |
| Fri     |      8 |            54% |    42 |                      4.5 |               18:24 |             17:27-19:24 |            21:45 |               2 h 32 |
| Sat     |     10 |            69% |    66 |                        6 |               18:51 |             18:02-19:42 |            22:03 |               2 h 40 |
| Sun     |      5 |            38% |    22 |                        5 |               16:10 |             15:52-16:52 |            19:46 |               1 h 58 |
| All     |     37 |              - |   181 |                        4 |               18:01 |             17:27-18:50 |            20:00 |               2 h 11 |

Notes:

- Friday and Saturday: 8 and 10 nights in all; 7 and 9 of them fall in the 13 whole weeks (the rest is the launch weekend). 12 of the 13 whole weeks had at least one game night. [Q1c]
- Night length = first game start to last game end (start estimated). A very long Saturday was 2026-11-28: 14 games, 18:25 to 01:35.
- Tuesday and Wednesday have 2 and 3 nights only. Do not trust their medians much.
- Sunday is the early day: first start about 16:00. Monday to Thursday start at 17:48 to 18:01 (median). Friday and Saturday start later and spread more.

## 4. Hour heat map [Q3]

Games by weekday of the night and by hour of the estimated **start**. A game after midnight counts to the night before ("00-05" column).

| Weekday |  15 |  16 |  17 |  18 |  19 |  20 |  21 |  22 |  23 | 00-05 | Total |
| ------- | --: | --: | --: | --: | --: | --: | --: | --: | --: | ----: | ----: |
| Mon     |   0 |   0 |   3 |   6 |   4 |   1 |   0 |   0 |   0 |     0 |    14 |
| Tue     |   0 |   0 |   1 |   4 |   5 |   1 |   0 |   0 |   0 |     0 |    11 |
| Wed     |   0 |   0 |   3 |   3 |   3 |   0 |   0 |   0 |   0 |     0 |     9 |
| Thu     |   0 |   0 |   3 |   7 |   6 |   1 |   0 |   0 |   0 |     0 |    17 |
| Fri     |   0 |   1 |   5 |   6 |   9 |  12 |   8 |   1 |   0 |     0 |    42 |
| Sat     |   0 |   2 |   5 |   9 |   9 |  13 |  12 |  10 |   4 |     2 |    66 |
| Sun     |   2 |   5 |   5 |   5 |   5 |   0 |   0 |   0 |   0 |     0 |    22 |
| Total   |   2 |   8 |  25 |  40 |  41 |  28 |  20 |  11 |   4 |     2 |   181 |

No game starts before 15:00. All 181 games are in the table.

Peak cells: Saturday 20:00 (13 games), Saturday 21:00 (12), Friday 20:00 (12). Monday to Thursday play is early and short: nearly all starts are 17:00 to 19:59. Friday and Saturday run late: 20:00 to 22:59 holds 56 of their 108 games.

## 5. Trend [Q4]

Share of weeks with a game night, by weekday. Whole Monday-to-Sunday weeks ending Sunday 2026-12-06. Last 4 = 2026-11-09 to 12-06. Last 8 = 2026-10-12 to 12-06. All = the 13 whole weeks.

| Weekday | All 13 weeks | Last 8 weeks | Last 4 weeks |
| ------- | -----------: | -----------: | -----------: |
| Mon     |   31% (4/13) |    25% (2/8) |    25% (1/4) |
| Tue     |   15% (2/13) |    13% (1/8) |    25% (1/4) |
| Wed     |   23% (3/13) |     0% (0/8) |     0% (0/4) |
| Thu     |   38% (5/13) |    25% (2/8) |    25% (1/4) |
| Fri     |   54% (7/13) |    25% (2/8) |    25% (1/4) |
| Sat     |   69% (9/13) |    63% (5/8) |   100% (4/4) |
| Sun     |   38% (5/13) |    38% (3/8) |    25% (1/4) |

| Window       | Nights | Nights a week | Games a night (avg) |   First start, median |
| ------------ | -----: | ------------: | ------------------: | --------------------: |
| All 13 weeks |     35 |           2.7 |                 4.9 | 18:01 (all 37 nights) |
| Last 8 weeks |     15 |           1.9 |                 6.1 |                 18:25 |
| Last 4 weeks |      9 |           2.3 |                 7.6 |                 18:25 |

What changed:

- **Friday fell**: a night in each of the first 5 whole weeks, in 2 of the last 8 (and 1 of the last 4). Wednesday has had no night since 2026-10-07 [Q6l].
- **Saturday held**: every Saturday in the last 4 weeks had a night, and they had 7 to 14 games each.
- **Quiet stretch**: from Tue 2026-10-13 to Wed 2026-11-04 the data has one night (Sun 10-25, one game) [Q6l]. The data cannot say why (see section 9).
- **Fewer, longer nights**: the last 4 weeks had 68 games on 9 nights (7.6 a night), against 4.9 for the whole season.
- Per week [Q4b]: weeks of 2026-09-14 and 09-21 had 5 and 6 nights. The last four weeks had 4, 1, 2 and 2.

## 6. Members by weekday

Share of that weekday's game nights on which the member played at least one game. The number of nights is in the header. Joey's games 3413 to 3420 are left out of his numbers (credited to Silky).

### 6.1 All of NHL 27 [Q5]

| Member (player id) | Mon (4) | Tue (2) | Wed (3) | Thu (5) | Fri (8) | Sat (10) | Sun (5) | Nights played (of 37) |
| ------------------ | ------: | ------: | ------: | ------: | ------: | -------: | ------: | --------------------: |
| Silky (2)          |    100% |    100% |    100% |     80% |    100% |     100% |     80% |                    35 |
| Stick Menace (3)   |    100% |    100% |     67% |    100% |    100% |      90% |    100% |                    35 |
| Erb (1)            |    100% |    100% |     67% |     80% |     88% |      80% |    100% |                    32 |
| Beev (8)           |     50% |     50% |     33% |     80% |     50% |      70% |     40% |                    21 |
| Raz (6)            |     25% |      0% |     67% |     80% |     75% |      40% |     60% |                    20 |
| Z Wang (11)        |     25% |      0% |     67% |      0% |     63% |      40% |     20% |                    13 |

Notes: the "nights played" column comes from [Q5c]. Crediting games 3413 to 3420 to Silky changes none of his numbers (he also played other games on 11-07 and 11-08). Beev's first NHL 27 game is 2026-09-17. Z Wang's last game is 2026-11-14.

Joey (player 5) played 16 of the 20 nights up to his last own game on 2026-10-08, with 52 games. By weekday (nights played of nights up to 10-08) [Q5d]:

| Mon | Tue | Wed | Thu | Fri | Sat | Sun |
| --: | --: | --: | --: | --: | --: | --: |
| 2/2 | 1/1 | 2/3 | 2/3 | 4/5 | 3/4 | 2/2 |

He has played no club game on his own account since 2026-10-08. His return is being prepared (see `docs/decisions.md`). His numbers will change the tables once he plays again.

### 6.2 Last 8 weeks only [Q5b]

15 nights: Mon 2, Tue 1, Wed 0, Thu 2, Fri 2, Sat 5, Sun 3. Wednesday had no night.

| Member       | Mon (2) | Tue (1) | Thu (2) | Fri (2) | Sat (5) | Sun (3) |
| ------------ | ------: | ------: | ------: | ------: | ------: | ------: |
| Silky        |    100% |    100% |    100% |    100% |    100% |    100% |
| Stick Menace |    100% |    100% |    100% |    100% |    100% |    100% |
| Erb          |    100% |    100% |     50% |    100% |    100% |    100% |
| Beev         |     50% |    100% |     50% |    100% |    100% |     67% |
| Raz          |      0% |      0% |     50% |     50% |     40% |     33% |
| Z Wang       |      0% |      0% |      0% |      0% |     20% |      0% |
| Joey         |      0% |      0% |      0% |      0% |      0% |      0% |

Reading: Silky, Stick Menace and Erb are the core. Beev is the fourth: on every Friday and Saturday night. Raz plays about half of the Thursday and Friday nights and 2 of 5 Saturdays. Sample sizes are small (2 to 5 nights a weekday). Treat 100% as "every night we saw".

### 6.3 Member summary [Q5c]

| Member       | Games | Nights | First game | Last game  | Games in last 8 weeks | Nights in last 8 weeks (of 15) |
| ------------ | ----: | -----: | ---------- | ---------- | --------------------: | -----------------------------: |
| Stick Menace |   173 |     35 | 2026-09-04 | 2026-12-06 |                    91 |                             15 |
| Silky        |   159 |     35 | 2026-09-04 | 2026-12-06 |                    82 |                             15 |
| Erb          |   147 |     32 | 2026-09-04 | 2026-12-06 |                    85 |                             14 |
| Beev         |   106 |     21 | 2026-09-17 | 2026-12-06 |                    73 |                             12 |
| Raz          |    88 |     20 | 2026-09-04 | 2026-12-06 |                    24 |                              5 |
| Joey         |    52 |     16 | 2026-09-04 | 2026-10-08 |                     0 |                              0 |
| Z Wang       |    41 |     13 | 2026-09-04 | 2026-11-14 |                     4 |                              1 |

Silky's 159 games are on his own account. The 8 games on Joey's account are not added.

## 7. Mode: 6s and 3s [Q3d, Q3e]

| Weekday | 6s games | 3s games |
| ------- | -------: | -------: |
| Mon     |       11 |        3 |
| Tue     |        8 |        3 |
| Wed     |        7 |        2 |
| Thu     |       15 |        2 |
| Fri     |       40 |        2 |
| Sat     |       60 |        6 |
| Sun     |       17 |        5 |
| All     |      158 |       23 |

- 27 nights were 6s only, 3 nights 3s only (09-05, 09-16, 11-05, each 2 games), 7 nights had both [Q3e, Q3f].
- 34 of 37 nights have 6s games, so the first-start numbers above describe 6s nights.
- Counts of 3s games per weekday are small (2 to 6). Sunday has the highest share (5 of 22 games). I found no weekday where 3s matters for the ping.

## 8. Probable game night (proposal)

### 8.1 The rule

> A weekday is a **probable game night** when it had a game night in **4 or more of the last 8 weeks** (the same weekday in the 56 days before).

Numbers behind it [Q4, Q6e]:

- On 2026-12-07 the rule gives **Saturday only** (5 of 8). Sunday has 3 of 8. Monday, Thursday, Friday have 2. Tuesday 1. Wednesday 0.
- Back-test [Q6c, Q6e, Q6f]: for each day from 2026-11-02 to 2026-12-06 (35 days, 13 game nights), I asked "would the rule have called this day probable, using only the 56 days before?"

| Rule (last 8 weeks)  | Days called probable | Of them, a night happened | Hit rate | Nights caught (of 13) |
| -------------------- | -------------------: | ------------------------: | -------: | --------------------: |
| 3 or more of 8       |                   24 |                        11 |      46% |                    11 |
| **4 or more of 8**   |               **13** |                     **8** |  **62%** |                 **8** |
| 5 or more of 8 (63%) |                    4 |                         3 |      75% |                     3 |

- The rule with 4 of 8 is the middle choice: 8 of 13 nights covered, and about 6 of 10 pings land on a real night. "3 of 8" pings on 24 of 35 days (too many). "5 of 8" is the 60% rule from the task: right 3 times in 4, but it misses 10 of 13 nights.
- Today both "4 of 8" and "5 of 8" give the same answer: Saturday. Saturday in the back-test window: 5 Saturdays, 5 nights.
- What it misses: 5 of the 13 nights in the back-test fell on days that did not yet have 4 of 8. The "3 of 8" rule catches 11 of 13 but pings on 24 of 35 days. I found no simple rule that does both.
- The window moves every week, so the rule follows a change of habit by itself. Friday was 7 of 13 whole weeks but only 2 of the last 8, so it is off now. If Friday returns, it needs 4 nights in 8 weeks again.

### 8.2 Suggested ping time

Rule: **120 minutes before the median first start of that weekday** (all NHL 27 nights), rounded **down** to :00 or :30, never before 12:00 [Q6k].

| Weekday | Median first start | Ping time | Nights that started after the ping | Earliest first start |
| ------- | -----------------: | --------: | ---------------------------------: | -------------------: |
| Mon     |              17:48 |     15:30 |                             4 of 4 |                17:03 |
| Tue     |              18:01 |     16:00 |                             2 of 2 |                17:38 |
| Wed     |              17:55 |     15:30 |                             3 of 3 |                17:27 |
| Thu     |              18:01 |     16:00 |                             5 of 5 |                17:26 |
| Fri     |              18:24 |     16:00 |                             8 of 8 |                16:53 |
| **Sat** |          **18:51** | **16:30** |                       **10 of 10** |            **16:35** |
| Sun     |              16:10 |     14:00 |                             5 of 5 |                15:13 |

- For Saturday: ping at **16:30**. The earliest Saturday first game was at 16:35 (2026-11-14). All 10 Saturday nights started after 16:30. The last-8-week median is 18:35, which gives the same 16:30.
- A ping at 17:00 would have come after the first game on 1 of 10 Saturdays and on 1 of 8 Fridays [Q6g]. 16:30 does not.
- If the operator wants a shorter lead, 90 minutes gives 17:00 for Saturday (9 of 10 nights after the ping).
- All ping times are America/Edmonton local time.

### 8.3 Who to ping

Ping the members who played **60% or more** of that weekday's nights in the last 8 weeks [Q5b]. For Saturday (5 nights): Silky, Stick Menace, Erb and Beev, all at 100%. Raz is at 40% (2 of 5): not in the list now. Joey and Z Wang: 0% and 20% in the last 8 weeks.

With 5 nights, one night changes a share by 20 points. Use the 60% line as a start, not as a fact. Silky, Stick Menace and Erb are on about 90% of all nights, so a ping to the three of them is nearly always a ping to people who will play.

## 9. Limits: what the data cannot say

- **Nights with no game.** A night when members were on but no game finished is not in the data. We see only finished games. A night is "a night with at least one game".
- **EA's window.** EA returns only about the 5 most recent matches. The worker polls every 5 minutes, so a gap longer than the window would lose games for good. The data cannot show such a loss. If it happened, a night looks shorter than it was.
- **Quiet stretch.** From 2026-10-13 to 2026-11-04 the data holds one night (10-25, one game). I did not check whether this is no play or missing games. The Lead can compare with the worker logs.
- **Start time is an estimate.** Start = end minus 25 minutes. Real games are 20 to 30 minutes. The error is a few minutes and shifts all start numbers the same way.
- **Played at night, not played in a game.** "Played a night" means one or more games. It does not say how many games.
- **Small samples.** Tuesday (2 nights), Wednesday (3), Monday (4) and any single member-weekday cell rest on 2 to 5 nights. Only Friday and Saturday have 8 and 10.
- **Guests.** Guest players are not in the attendance tables. They can start a night when a member is missing.
- **Time zones of players.** All times are Edmonton time. We do not know where each player lives. The pattern (start 17:30 to 18:30 on weekdays, later on Friday and Saturday, early on Sunday) fits one time zone, but the data does not prove it.
- **Short history.** NHL 27 has 13 whole weeks. Habits can change with school terms, holidays and new game updates. The back-test covers only 5 weeks (35 days).
- **Joey.** His return will change the member tables. His own numbers cover 20 nights up to 2026-10-08.

## 10. NHL 26, short comparison [Q7]

NHL 26 data runs from 2026-01-04 to 2026-08-05: 204 games on 47 nights, in 18 of 31 weeks. Most nights fall in May and June (33 of 47). Before April the club played little. Treat NHL 26 as a rough comparison, not a base.

| Weekday | NHL 26 nights | Share of nights | First start, median | NHL 27 share of nights |
| ------- | ------------: | --------------: | ------------------: | ---------------------: |
| Mon     |             6 |             13% |               18:16 |                    11% |
| Tue     |             2 |              4% |               17:14 |                     5% |
| Wed     |            10 |             21% |               18:17 |                     8% |
| Thu     |             4 |              9% |               17:58 |                    14% |
| Fri     |             9 |             19% |               19:08 |                    22% |
| Sat     |             8 |             17% |               17:47 |                    27% |
| Sun     |             8 |             17% |               17:11 |                    14% |

- NHL 26 was spread more evenly. Wednesday was big (10 nights) and Saturday was not the top day. NHL 27 is Friday and Saturday heavy.
- First start about 17:00 to 18:30 in both seasons. Friday starts later in both (19:08 and 18:24).

## 11. Next step for the ping task

Use section 8: rule "4 or more of the last 8 whole weeks", ping at 120 minutes before the weekday's median first start (Saturday 16:30), to members at 60% or more for that weekday. Recompute the three numbers from the database on each run, so the rule follows habit changes. Open choices for the operator: the lead time (120 or 90 minutes), and whether Sunday and Friday get a ping when they pass the rule.

## Appendix: SQL used

How to re-run (read-only):

```
ssh hotel-echo 'docker exec -i -e PGOPTIONS="-c default_transaction_read_only=on" eanhl-team-website-db-1 psql -U eanhl -d eanhl -v title=nhl27' < file.sql
```

All blocks marked "needs A0" start with the shared prefix A0 (a `with` chain: `g` games, `l` lag, `s` chains, `n`, `c`, `nm`, `nn` nights). Put A0 in front of the block, then run it. Several blocks inside one query file are separated by `---`: run each alone with A0 in front. For NHL 26 use `-v title=nhl26`.

### A0. Shared prefix (needs nothing; goes in front of every "needs A0" block)

```sql
-- Shared prefix. Game night = chain of NHL 27 games, each less than 90 min after the previous game END.
-- Start of a game is estimated as end - 25 min. Times are America/Edmonton.
with g as (
  select m.id, m.game_mode, m.result, m.played_at,
         m.played_at at time zone 'America/Edmonton' as t
  from matches m join game_titles gt on gt.id = m.game_title_id
  where gt.slug = :'title'
),
l as (select g.*, lag(played_at) over (order by played_at) as prev from g),
s as (
  select l.*, sum(case when prev is null or played_at - prev >= interval '90 minutes' then 1 else 0 end)
              over (order by played_at) as sid
  from l
),
n as (
  select sid,
         count(*) as games,
         min(played_at) as first_end, max(played_at) as last_end,
         (min(played_at) - interval '25 minutes') at time zone 'America/Edmonton' as first_start_t,
         max(played_at) at time zone 'America/Edmonton' as last_end_t,
         count(*) filter (where game_mode='6s') as g6, count(*) filter (where game_mode='3s') as g3
  from s group by sid
),
c as (
  select n.*, ((first_start_t - interval '5 hours')::date) as nd
  from n
),
nm as (
  select nd, sum(games) as games, sum(g6) as g6, sum(g3) as g3, count(*) as chains,
         min(first_end) as first_end, max(last_end) as last_end,
         min(first_start_t) as first_start_t, max(last_end_t) as last_end_t
  from c group by nd
),
nn as (
  select nm.*,
         extract(isodow from nd)::int as dow,
         extract(hour from first_start_t)*60 + extract(minute from first_start_t) as start_min,
         extract(epoch from (last_end_t - nd::timestamp))/60 as end_min,
         extract(epoch from (last_end - first_end))/60 + 25 as span_min,
         date_trunc('week', nd::timestamp)::date as wk
  from nm
)
```

### Q0. Checks on the data (run as they are, no prefix)

**Q0a (no prefix) games per title, and members per game (every NHL 27 game has a member)**

```sql
select gt.slug, count(*), min(played_at at time zone 'America/Edmonton') first_game, max(played_at at time zone 'America/Edmonton') last_game
from matches m join game_titles gt on gt.id = m.game_title_id group by 1 order by 1;
```

**Q0b (no prefix) match types and modes**

```sql
select gt.slug, match_type, game_mode, ea_game_type_code, count(*), min(played_at)
from matches m join game_titles gt on gt.id=m.game_title_id group by 1,2,3,4 order by 1,2,3,4;
```

**Q0c (no prefix) who is in the data: players with more than 5 game rows, games per title, last game**

```sql
select p.id, p.gamertag, pp.player_name, p.ai_goalie_side,
  count(*) filter (where gt.slug='nhl27') g27, count(*) filter (where gt.slug='nhl26') g26,
  max(m.played_at at time zone 'America/Edmonton') last_game
from players p left join player_profiles pp on pp.player_id=p.id
 join player_match_stats s on s.player_id=p.id join matches m on m.id=s.match_id join game_titles gt on gt.id=m.game_title_id
group by 1,2,3,4 having count(*)>5 order by g27 desc;
```

**Q0d (no prefix) every NHL 27 game with its Edmonton end time and the number of member rows (min is 1)**

```sql
select m.id, m.game_mode, m.result, (m.played_at at time zone 'America/Edmonton') as t, to_char(m.played_at at time zone 'America/Edmonton','Dy') d,
 (select count(*) from player_match_stats s where s.match_id=m.id and s.player_id in (1,2,3,5,6,8,11)) mem
from matches m join game_titles gt on gt.id=m.game_title_id where gt.slug='nhl27' order by played_at;
```

### Blocks that need A0 (add the prefix, then run)

**Q1**

```sql
-- Q1 weekday table (NHL 27)
select to_char(date '2026-12-07' + (dow-1), 'Dy') as weekday,
  count(*) as nights,
  count(*) filter (where nd >= '2026-09-07') as nights_full_wks,
  round(100.0 * count(*) filter (where nd >= '2026-09-07') / 13) as pct_of_13_weeks,
  percentile_cont(0.5) within group (order by games) as med_games,
  sum(games) as games,
  to_char(date '2000-01-01' + make_interval(mins => floor(percentile_cont(0.5) within group (order by start_min))::int), 'HH24:MI') as first_start_med,
  to_char(date '2000-01-01' + make_interval(mins => floor(percentile_cont(0.25) within group (order by start_min))::int), 'HH24:MI') as first_start_p25,
  to_char(date '2000-01-01' + make_interval(mins => floor(percentile_cont(0.75) within group (order by start_min))::int), 'HH24:MI') as first_start_p75,
  to_char(date '2000-01-01' + make_interval(mins => floor(percentile_cont(0.5) within group (order by end_min))::int), 'HH24:MI') as last_end_med,
  round(percentile_cont(0.5) within group (order by span_min)) as med_span_min
from nn group by dow order by dow;
```

**Q1b**

```sql
select count(*) nights, sum(games) games, percentile_cont(0.5) within group (order by games) med_games,
  to_char(date '2000-01-01' + make_interval(mins => floor(percentile_cont(0.5) within group (order by start_min))::int), 'HH24:MI') as first_start_med,
  to_char(date '2000-01-01' + make_interval(mins => floor(percentile_cont(0.25) within group (order by start_min))::int), 'HH24:MI') as p25,
  to_char(date '2000-01-01' + make_interval(mins => floor(percentile_cont(0.75) within group (order by start_min))::int), 'HH24:MI') as p75,
  to_char(date '2000-01-01' + make_interval(mins => floor(percentile_cont(0.5) within group (order by end_min))::int), 'HH24:MI') as last_end_med,
  round(percentile_cont(0.5) within group (order by span_min)) as med_span,
  round(avg(games),1) as avg_games
from nn;
```

**Q1c**

```sql
-- weeks with at least one night, out of 13
select count(distinct wk) from nn where nd >= '2026-09-07';
```

**Q1d**

```sql
select count(*) filter (where nd>='2026-09-07') as n_in, round(avg(extract(epoch from (last_end-first_end))/60) ) from nn;
```

**Q3**

```sql
-- Q3 heat map: games by weekday of the NIGHT (a game after midnight counts to the evening before; evening day starts 05:00)
-- and hour of estimated START (end minus 25 min), NHL 27, America/Edmonton
select to_char(date '2026-12-07' + (dow-1), 'Dy') as weekday,
  count(*) filter (where h=15) as "15", count(*) filter (where h=16) as "16", count(*) filter (where h=17) as "17",
  count(*) filter (where h=18) as "18", count(*) filter (where h=19) as "19", count(*) filter (where h=20) as "20",
  count(*) filter (where h=21) as "21", count(*) filter (where h=22) as "22", count(*) filter (where h=23) as "23",
  count(*) filter (where h between 0 and 5) as "00-05",
  count(*) as total
from (select extract(isodow from (t - interval '25 minutes' - interval '5 hours'))::int as dow,
             extract(hour from (t - interval '25 minutes'))::int as h from g) x
group by dow order by dow;
```

**Q3d**

```sql
-- Q3d: games by mode and weekday of the night
select to_char(date '2026-12-07' + (dow-1), 'Dy') as weekday,
  count(*) filter (where game_mode='6s') as games_6s, count(*) filter (where game_mode='3s') as games_3s
from (select game_mode, extract(isodow from (t - interval '25 minutes' - interval '5 hours'))::int as dow from g) x
group by dow order by dow;
```

**Q3e**

```sql
-- Q3e: nights by mode
select count(*) filter (where g6>0 and g3=0) only6s, count(*) filter (where g3>0 and g6=0) only3s, count(*) filter (where g3>0 and g6>0) both from nn;
```

**Q3f**

```sql
select to_char(nd,'YYYY-MM-DD Dy') nd, games, g6, g3 from nn where g3>0 order by nd;
```

**Q4**

```sql
-- Q4 trend: share of weeks with a game night, per weekday. Windows are whole Mon-Sun weeks ending Sun 2026-12-06.
-- last 4 = 2026-11-09..2026-12-06, last 8 = 2026-10-12..2026-12-06, all = 13 full weeks 2026-09-07..2026-12-06
select to_char(date '2026-12-07' + (d.dow-1), 'Dy') as weekday,
  round(100.0*count(nn.nd) filter (where nn.nd >= '2026-11-09')/4) as last4_pct,
  count(nn.nd) filter (where nn.nd >= '2026-11-09') as last4_n,
  round(100.0*count(nn.nd) filter (where nn.nd >= '2026-10-12')/8) as last8_pct,
  count(nn.nd) filter (where nn.nd >= '2026-10-12') as last8_n,
  round(100.0*count(nn.nd) filter (where nn.nd >= '2026-09-07')/13) as all13_pct,
  count(nn.nd) filter (where nn.nd >= '2026-09-07') as all13_n
from generate_series(1,7) d(dow) left join nn on nn.dow = d.dow
group by d.dow order by d.dow;
```

**Q4b**

```sql
-- Q4b per week: nights, games, which weekdays
select wk, count(*) nights, sum(games) games, string_agg(to_char(nd,'Dy'), ' ' order by nd) days from nn group by wk order by wk;
```

**Q4c**

```sql
-- Q4c median first start by window
select w, count(*) nights, round(avg(games),1) avg_games,
  to_char(date '2000-01-01' + make_interval(mins => floor(percentile_cont(0.5) within group (order by start_min))::int), 'HH24:MI') first_start_med
from (select 'last4' w, * from nn where nd>='2026-11-09' union all select 'last8', * from nn where nd>='2026-10-12'
      union all select 'all', * from nn) x group by w order by w;
```

**Q4d**

```sql
-- Q4d: Sep-Oct vs Nov-Dec per month
select to_char(nd,'YYYY-MM') mon, count(*) nights, sum(games) games from nn group by 1 order by 1;
```

**Q5**

```sql
-- Q5 members by weekday: share of that weekday's game nights on which the member played >=1 game. NHL 27.
-- Games 3413-3420 (Silky on Joey's account) are credited to Silky (2), not to Joey (5). Guests and AI goalies are not listed.
select coalesce(pp.player_name, pl.gamertag) as member, m.pid as player_id,
 to_char(date '2026-12-07' + (d.dow-1), 'Dy') as weekday,
 count(x.nd) filter (where x.dow = d.dow) as played,
 (select count(*) from nn where nn.dow = d.dow) as nights,
 round(100.0 * count(x.nd) filter (where x.dow = d.dow) / (select count(*) from nn where nn.dow = d.dow)) as pct
from (values (1),(2),(3),(5),(6),(8),(11)) m(pid)
 join players pl on pl.id = m.pid left join player_profiles pp on pp.player_id = pl.id
 cross join generate_series(1,7) d(dow)
 left join (
   select p.player_id, p.nd, nn.dow from (
     select distinct case when s.player_id = 5 and g.id between 3413 and 3420 then 2 else s.player_id end as player_id, (g.t - interval '25 minutes' - interval '5 hours')::date as nd
     from player_match_stats s join g on g.id = s.match_id
     where s.player_id in (1,2,3,5,6,8,11)) p
   join nn on nn.nd = p.nd) x on x.player_id = m.pid
group by 1,2,d.dow order by m.pid, d.dow;
```

**Q5b**

```sql
-- Q5b same, last 8 weeks only (nights from 2026-10-12)
-- Games 3413-3420 (Silky on Joey's account) are credited to Silky (2), not to Joey (5). Guests and AI goalies are not listed.
select coalesce(pp.player_name, pl.gamertag) as member, m.pid as player_id,
 to_char(date '2026-12-07' + (d.dow-1), 'Dy') as weekday,
 count(x.nd) filter (where x.dow = d.dow and x.nd >= '2026-10-12') as played,
 (select count(*) from nn where nn.dow = d.dow and nn.nd >= '2026-10-12') as nights,
 round(100.0 * count(x.nd) filter (where x.dow = d.dow and x.nd >= '2026-10-12') / nullif((select count(*) from nn where nn.dow = d.dow and nn.nd >= '2026-10-12'),0)) as pct
from (values (1),(2),(3),(5),(6),(8),(11)) m(pid)
 join players pl on pl.id = m.pid left join player_profiles pp on pp.player_id = pl.id
 cross join generate_series(1,7) d(dow)
 left join (
   select p.player_id, p.nd, nn.dow from (
     select distinct case when s.player_id = 5 and g.id between 3413 and 3420 then 2 else s.player_id end as player_id, (g.t - interval '25 minutes' - interval '5 hours')::date as nd
     from player_match_stats s join g on g.id = s.match_id
     where s.player_id in (1,2,3,5,6,8,11)) p
   join nn on nn.nd = p.nd) x on x.player_id = m.pid
group by 1,2,d.dow order by m.pid, d.dow;
```

**Q5c**

```sql
-- Q5c member summary NHL 27 (Joey without games 3413-3420)
select coalesce(pp.player_name, pl.gamertag) as member, m.pid,
  count(distinct g.id) as games,
  count(distinct (g.t - interval '25 minutes' - interval '5 hours')::date) as nights,
  min(g.t)::date as first_game, max(g.t)::date as last_game,
  count(distinct g.id) filter (where g.t >= '2026-10-12') as games_last8,
  count(distinct (g.t - interval '25 minutes' - interval '5 hours')::date) filter (where g.t >= '2026-10-12') as nights_last8
from (values (1),(2),(3),(5),(6),(8),(11)) m(pid)
 join players pl on pl.id = m.pid left join player_profiles pp on pp.player_id = pl.id
 join player_match_stats s on s.player_id = m.pid
 join g on g.id = s.match_id and not (m.pid = 5 and g.id between 3413 and 3420)
group by 1,2 order by 2;
```

**Q5e**

```sql
select count(*) nights_total, count(*) filter (where nd >= '2026-10-12') nights_last8, count(*) filter (where nd <= '2026-10-08') nights_to_1008 from nn;
```

**Q5d**

```sql
-- Q5d: Joey's share of nights up to his last own game 2026-10-08, by weekday
select to_char(date '2026-12-07' + (nn.dow-1), 'Dy') weekday, count(*) nights_to_1008,
  count(*) filter (where exists (select 1 from player_match_stats s join g on g.id=s.match_id
     where s.player_id=5 and not (g.id between 3413 and 3420) and (g.t - interval '25 minutes' - interval '5 hours')::date = nn.nd)) joey_played
from nn where nn.nd <= '2026-10-08' group by nn.dow order by nn.dow;
```

**Q5f**

```sql
select count(*), sum(case when s.player_id=5 then 1 else 0 end) from g join player_match_stats s on s.match_id=g.id where s.player_id=5 and g.id between 3413 and 3420;
```

**Q5g**

```sql
select g.id, g.t, s.player_id from player_match_stats s join g on g.id=s.match_id where g.id between 3413 and 3420 and s.player_id in (1,2,3,5,6,8,11) order by g.id, s.player_id;
```

**Q6a**

```sql
-- Q6a first start per night, last 8 weeks (nights from 2026-10-12) and all, per weekday
select to_char(date '2026-12-07' + (dow-1), 'Dy') weekday,
  count(*) filter (where nd >= '2026-10-12') nights_l8,
  to_char(date '2000-01-01' + make_interval(mins => floor(percentile_cont(0.5) within group (order by start_min) filter (where nd >= '2026-10-12'))::int), 'HH24:MI') med_l8,
  to_char(date '2000-01-01' + make_interval(mins => min(start_min) filter (where nd >= '2026-10-12')::int), 'HH24:MI') earliest_l8,
  to_char(date '2000-01-01' + make_interval(mins => max(start_min) filter (where nd >= '2026-10-12')::int), 'HH24:MI') latest_l8
from nn group by dow order by dow;
```

**Q6b**

```sql
-- Q6b list of nights in last 8 weeks
select to_char(nd,'YYYY-MM-DD Dy') nd, games, to_char(first_start_t,'HH24:MI') first_start, to_char(last_end_t,'HH24:MI') last_end from nn where nd >= '2026-10-12' order by nd;
```

**Q6c**

```sql
-- Q6c back-test: for each date D in 2026-11-02..2026-12-06, the weekday of D had a night in >=k of the 8 weeks before D?  (week window: D-56..D-1)
select k, count(*) days, count(*) filter (where pred) predicted, count(*) filter (where pred and actual) hits,
  count(*) filter (where actual) nights, count(*) filter (where actual and pred) caught
from (select k, d::date d,
        (select count(*) from nn where nn.nd >= d::date-56 and nn.nd < d::date and nn.dow = extract(isodow from d)::int) >= k as pred,
        exists (select 1 from nn where nn.nd = d::date) as actual
      from generate_series('2026-11-02'::date,'2026-12-06'::date,'1 day') d, generate_series(2,4) k) z
group by k order by k;
```

**Q6d**

```sql
-- Q6d date by date for k=3
select to_char(d,'MM-DD Dy') d, pred, actual from (select d::date d,
        (select count(*) from nn where nn.nd >= d::date-56 and nn.nd < d::date and nn.dow = extract(isodow from d)::int) >= 3 as pred,
        exists (select 1 from nn where nn.nd = d::date) as actual
      from generate_series('2026-11-02'::date,'2026-12-06'::date,'1 day') d) z where pred or actual order by d;
```

**Q6h**

```sql
select max(nd) filter (where nd < '2026-11-02') last_before_gap, min(nd) filter (where nd > '2026-10-19') next_after from nn;
```

**Q6e**

```sql
-- Q6e back-test of simple rules, dates 2026-11-02..2026-12-06 (35 days). cnt8 = nights on that weekday in the 8 weeks before D; cnt4 = in the 4 weeks before D.
select rule, count(*) filter (where pred) predicted, count(*) filter (where pred and actual) hits,
       round(100.0*count(*) filter (where pred and actual)/nullif(count(*) filter (where pred),0)) precision_pct,
       count(*) filter (where actual) nights, count(*) filter (where pred and actual) caught
from (
 select d, c8, c4, actual, r.rule,
   case r.rule when '>=3 of 8' then c8>=3 when '>=4 of 8' then c8>=4 when '>=5 of 8' then c8>=5
               when '>=2 of 4' then c4>=2 when '>=3 of 4' then c4>=3 when '>=3 of 8 and >=1 of 4' then c8>=3 and c4>=1 end as pred
 from (select d::date d,
        (select count(*) from nn where nn.nd >= d::date-56 and nn.nd < d::date and nn.dow = extract(isodow from d)::int) c8,
        (select count(*) from nn where nn.nd >= d::date-28 and nn.nd < d::date and nn.dow = extract(isodow from d)::int) c4,
        exists (select 1 from nn where nn.nd = d::date) actual
       from generate_series('2026-11-02'::date,'2026-12-06'::date,'1 day') d) z
 cross join (values ('>=3 of 8'),('>=4 of 8'),('>=5 of 8'),('>=2 of 4'),('>=3 of 4'),('>=3 of 8 and >=1 of 4')) r(rule)
) y group by rule order by rule;
```

**Q6f**

```sql
-- Q6f: same dates, by weekday: nights and day count
select to_char(d,'Dy') wd, count(*) days, count(*) filter (where actual) nights from (select d::date d, exists (select 1 from nn where nn.nd = d::date) actual from generate_series('2026-11-02'::date,'2026-12-06'::date,'1 day') d) z group by 1, extract(isodow from d) order by extract(isodow from d);
```

**Q6g**

```sql
-- Q6g: for Saturday and Sunday and Friday nights: share of nights whose first game started after a ping at 16:30 / 17:00 / 17:30
select to_char(date '2026-12-07' + (dow-1), 'Dy') wd, count(*) nights,
  count(*) filter (where start_min >= 16*60+30) after_1630,
  count(*) filter (where start_min >= 17*60) after_1700,
  count(*) filter (where start_min >= 17*60+30) after_1730,
  to_char(date '2000-01-01' + make_interval(mins => min(start_min)::int), 'HH24:MI') earliest
from nn where dow in (5,6,7) group by dow order by dow;
```

**Q6i**

```sql
select to_char(nd,'MM-DD Dy') nd, to_char(first_start_t,'HH24:MI') st from nn where dow in (6,7) order by dow, nd;
```

**Q6j**

```sql
select count(*) nights, count(*) filter (where start_min >= 17*60) after_1700, count(*) filter (where start_min >= 16*60+30) after_1630, count(*) filter (where start_min<15*60) before_1500 from nn;
```

**Q6k**

```sql
-- Q6k ping time per weekday = floor((median first start - 120 min) to :00/:30), not before 12:00; and how many nights started at or after it. NHL 27, all nights.
select to_char(date '2026-12-07' + (w.dow-1), 'Dy') wd, count(*) nights,
  to_char(date '2000-01-01' + make_interval(mins => floor(w.med)::int), 'HH24:MI') median_first_start,
  to_char(date '2000-01-01' + make_interval(mins => w.ping), 'HH24:MI') ping,
  count(*) filter (where nn.start_min >= w.ping) nights_after_ping,
  to_char(date '2000-01-01' + make_interval(mins => min(nn.start_min)::int), 'HH24:MI') earliest
from nn join (select dow, percentile_cont(0.5) within group (order by start_min) med,
        greatest(720, (floor((percentile_cont(0.5) within group (order by start_min) - 120) / 30) * 30)::int) ping
      from nn group by dow) w on w.dow = nn.dow
group by w.dow, w.med, w.ping order by w.dow;
```

**Q6l**

```sql
-- Q6l last Wednesday night and last Friday night; nights in 2026-10-13..2026-11-04
select max(nd) filter (where dow=3) last_wed, max(nd) filter (where dow=5) last_fri, count(*) filter (where nd between '2026-10-13' and '2026-11-04') nights_oct13_nov04 from nn;
```

**Q6l2**

```sql
select to_char(nd,'YYYY-MM-DD Dy') nd, games from nn where nd between '2026-10-08' and '2026-11-05' order by nd;
```

**Q6m**

```sql
-- Q6m: nights with 6s games
select count(*) filter (where g6>0) nights_with_6s, count(*) nights from nn;
```

**Q7**

```sql
-- Q7 NHL 26 comparison (title nhl26): nights by weekday, share of all nights, median games, median first start, median last end
select to_char(date '2026-12-07' + (dow-1), 'Dy') as weekday, count(*) as nights,
  round(100.0*count(*)/sum(count(*)) over ()) as pct_of_nights,
  percentile_cont(0.5) within group (order by games) as med_games,
  to_char(date '2000-01-01' + make_interval(mins => floor(percentile_cont(0.5) within group (order by start_min))::int), 'HH24:MI') first_start_med,
  to_char(date '2000-01-01' + make_interval(mins => floor(percentile_cont(0.5) within group (order by end_min))::int), 'HH24:MI') last_end_med
from nn group by dow order by dow;
```

**Q7b**

```sql
select count(*) nights, sum(games) games, min(nd), max(nd), count(distinct wk) weeks_with_night,
  ((max(nd)-min(nd))/7+1) span_weeks from nn;
```

**Q7c**

```sql
select to_char(nd,'YYYY-MM') mon, count(*) from nn group by 1 order by 1;
```

**Q7d**

```sql
-- NHL 27 same shape, for the side-by-side
select to_char(date '2026-12-07' + (dow-1), 'Dy') as weekday, count(*) as nights,
  round(100.0*count(*)/sum(count(*)) over ()) as pct_of_nights
from nn group by dow order by dow;
```

**Q8**

```sql
-- Q8 gaps between consecutive game ends inside a night chain (minutes): a game plus its lobby time
select round(percentile_cont(0.1) within group (order by gap)::numeric) p10, round(percentile_cont(0.25) within group (order by gap)::numeric) p25,
  round(percentile_cont(0.5) within group (order by gap)::numeric) p50, round(percentile_cont(0.75) within group (order by gap)::numeric) p75, count(*)
from (select extract(epoch from played_at - prev)/60 gap from s where prev is not null and played_at - prev < interval '90 minutes') x;
```

**Q8b**

```sql
select game_mode, round(percentile_cont(0.1) within group (order by gap)::numeric) p10, round(percentile_cont(0.5) within group (order by gap)::numeric) p50, count(*)
from (select game_mode, extract(epoch from played_at - prev)/60 gap from s where prev is not null and played_at - prev < interval '90 minutes') x group by 1;
```
