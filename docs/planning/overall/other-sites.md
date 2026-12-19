# How other EASHL sites make an Overall (read 2026-12-19)

Read from the sites' own pages. No player was looked up. Our design:
[spec](../../superpowers/specs/2026-12-19-overall-and-game-score-design.md).

|                   | ChelHead                                                               | ChelStats (chelstats.app)                                     | ChelClub                                  | ChelScan                   | Ours (draft)                           |
| ----------------- | ---------------------------------------------------------------------- | ------------------------------------------------------------- | ----------------------------------------- | -------------------------- | -------------------------------------- |
| Scale             | to 99; 70 = median at the position                                     | 50 to 99                                                      | 50 to 99                                  | letter grades              | 40 to 99; 70 = average opponent        |
| Parts             | Offense, Possession, Defense, Discipline, Team results                 | Shooting, Passing, Handeye, Physicality, Defense              | Scoring, Defense, Physical, Puck Skills   | none (plus-minus per game) | Offence, Defence, Possession           |
| Compared with     | same position and same mode (3s, 6s)                                   | fixed weights per position                                    | fixed marks                               | same role                  | opponents in the same position         |
| Weights           | fitted to real games, not published                                    | published, set by hand                                        | published, set by hand (forward, defence) | one number                 | set by hand, tested on our games       |
| Few games         | starts at the average, moves as games come; shown after 5 games        | pulled down only when the stats are better than "proven"      | under 10 games, mixed with 50             | 20 games                   | 15 pretend average games; shown at 20  |
| Several positions | judged in the position played                                          | one mixed weight table, plus a limit for very strong forwards | not said                                  | rank per role              | one number per position, main by games |
| Winning           | plus-minus left out; own part: result against what the lineups predict | plus-minus is a small part of Defense                         | not said                                  | everything                 | left out                               |
| Goalies           | yes, from save %                                                       | yes                                                           | yes                                       | save %                     | no                                     |

## What we take from it

- **ChelHead came to nearly the same design by itself:** 70 as the middle, the same position, a slow start, no plus-minus, and a
  "Possession" part. That supports the approved design.
- **The trap is real.** On ChelStats' player ranking all of the first 15 were defencemen (seen 2026-12-19). Its own page explains a special
  limit for strong forwards who also play defence. We compare within the position, so we do not need such a limit.
- **Idea 1: test it on games it has not seen.** ChelHead reports how often its rating picks the better side in unseen games: 79% in 6s,
  against 76% for points. We can report the same check for our recipe.
- **Idea 2 (later): a team results part,** how much better a team does than its lineup predicts. We have one team and few lineups, so
  it is not for version 1.
- **Not for us:** grades that never go down with more games, fights, dekes (we have no dekes per game), and a rating from plus-minus only.

Pages: <https://chelhead.com/blog/eashl-player-overall-rating-explained/>, <https://chelhead.com/methodology>,
<https://www.chelstats.app/overall-ratings>, <https://www.chelstats.app/leaderboards/player-rankings>,
<https://chelclub.ca/how-it-works>, <https://chelscan.com/how-it-works/player-ranking>.
