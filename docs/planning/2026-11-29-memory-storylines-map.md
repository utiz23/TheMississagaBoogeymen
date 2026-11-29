# Bot memory and storylines: how it works today (map, 2026-11-29)

Status: investigation notes, input to the memory and storyline redesign. Read-only study of code and live data.

## What each writer gets today

| Memory                                         | Source                                               | Reaches                                                 | Limits                                                                                   |
| ---------------------------------------------- | ---------------------------------------------------- | ------------------------------------------------------- | ---------------------------------------------------------------------------------------- |
| Fact sheet                                     | one game / night / week; people = members who played | all writers                                             | top 25 ranked facts; writer gets 5 "story" + 15 background lines; last 3 nights W/L only |
| Threads (streaks, droughts, rivals, hot/slump) | derived in `apps/web/src/lib/news/threads.ts`        | all writers (in the sheet)                              | only for players on the sheet; never stored; key resets with the streak                  |
| Stances                                        | `news_stances` (29 rows)                             | news + scrum/interview                                  | only on streak threads; never aged                                                       |
| Pinned storyline                               | `news_storylines` (one pin)                          | game posts, game/night articles, scrum asker            | not interviews, replies, week features, reactions; title + angle only                    |
| Takes                                          | `news_reporter_takes` (9 rows, all 10-26)            | news (1/player/7 days), scrum/interview                 | not replies                                                                              |
| Relationships                                  | `news_press_relationships`                           | night article, week feature, scrum/interview/reply tone | not game posts or game articles                                                          |
| Confirmed background                           | `news_background_facts` (0 rows)                     | night article, scrum/interview                          | 2/player, 10/recap, ordered by part not relevance                                        |
| GM notes                                       | `news_gm_notes` (1 ever)                             | that night only: night article, scrum                   | not interviews; die after the night                                                      |
| Scrum and interview answers                    | `news_interview_answers` etc.                        | same night's article only                               | never reach a later writer                                                               |
| Own past pieces                                | news items                                           | the writer's own last 5                                 | nobody sees other reporters' pieces                                                      |
| Profiles, nicknames                            | `news_player_profiles`, `news_player_aliases`        | admin page only                                         | 0 rows each                                                                              |

Token use (16 days): game post ~14k in, night article ~37k, week feature ~58k, press writes ~11k; most is the sheet JSON.

## Storylines today

Typed by the admin on `/admin/press-box/storylines` (no digits) or made by pinning/closing a derived thread. At most one
pinned at a time; unpinned and closed rows are read by nobody. No score, no aging, no link to a player, no arc steps.
Live: 3 rows ("Joey IR" pinned only on 11-29; two unpinned, unused).

## Misses found in live output

- Joey Flopfish: absent a month and moved to defence: 0 items named him 11-09 → 11-29. Absent players are not on the
  sheet, and the name check allows only sheet people; his interview answer about defence is stored nowhere usable.
- Club Finals: eliminated in round 4 (game 3431, 11-12); no item mentions it then or since.
- Stick Menace's contract year: data only since 11-29; no "wants a big deal" arc exists.
- Beev–Gord feud: game posts (80% of output) get no relationship line.
- Streaks: used heavily, but every piece says "N straight" with no context.

## Weaknesses, ranked

1. No memory across nights: what a player said or decided reaches no later writer.
2. Absent players and off-ice stories (injury, position change, return) cannot be written.
3. Storylines: one manual pin, flavour only, not linked to players, no aging; most writers never see them.
4. Memory reaches writers unevenly: game posts and replies get the least.
5. Stored memory is nearly empty or stale (takes from 10-26, 0 background facts, 1 GM note).
6. No arc detection beyond numeric streaks (playoff runs, feuds, contract years, comebacks).
7. Fixed-weight ranking; streak and stance facts crowd out the rest.
8. Facts carry no age: notes die after a night; a stale storyline never expires.
