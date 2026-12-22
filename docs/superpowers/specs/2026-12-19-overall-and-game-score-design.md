# Player Overall and the new game score: design

- **Status:** approved by the operator (2026-12-19: "approved, write the build plan"). Plan for steps 1 and 2: [build plan](../plans/2026-12-19-overall-and-game-score.md)
- **Size:** a project (database, worker, web, Discord card)
- **Evidence:** scripts in `docs/planning/overall/`, run on 2026-12-19 on a read-only export of 437 games (no names in it)

## Why

Teammates asked for it: they want to know who is the best on the team. The answer is a skill ranking, not a points table
(the site has one) and not "who was good tonight" (the game score does that).

## Decisions (operator, 2026-12-19)

1. "Best" means the **complete player**: offence, defence and possession all count.
2. **One Overall per position** (C, W, D). The main Overall weighs them by games played.
3. Each position is compared with **opponents in the same position**.
4. It **moves slowly**. One great night barely changes it.
5. Players who are **too close to call share a rank**.
6. **Club games only**, with a minimum number of games.
7. **No goalie Overall** for now.
8. Approach B: **one set of parts** feeds both the game score and the Overall.
9. The third part is not called "puck care". Working name: **Possession**.

## Approaches

|                | What                                                                           | Trade-off                                                                                                                |
| -------------- | ------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------ |
| A              | A separate Overall from season averages; the game score stays                  | Smallest job. Two systems that can disagree                                                                              |
| **B (picked)** | Each game gives part scores; the game score and the Overall mix the same parts | Always explainable, fair to defencemen. Biggest job; the stars change from the switch on                                 |
| C              | Average EA's three ratings                                                     | Quick and steady. EA does not explain them, and the offence rating is at its maximum in about a third of forwards' games |

## What we measured

Small samples: only 7 regulars have 20 or more counted games, so read these as a guide. The first two points use games of 50 minutes
or more; the rest uses the design's own rule (20 minutes).

- Today's game score: points explain 77% to 86% of it, by position. Our defencemen average 4.6, our forwards about 7.5.
- Games needed before a number separates our regulars well (reliability 0.70): today's game score about 75 for forwards,
  points about 120, EA's average about 18, the **draft Overall about 8**.
- Draft parts: Possession settles in about 7 games, Defence in about 23, Offence in about 70. So Offence needs the most help,
  and that is where the engine's shot quality can add the most.
- The ranking from a player's odd games and from his even games agree (rank correlation 0.89); first half and second half of
  the season too (0.93). The top two, and the order below them, hold in three different mixes.
- **Trap found:** if the stars went only by "compare with your position", defencemen would take about half of the first stars with
  38% of the lines. Today they take 10% (NHL 27). The game score needs its own mix (see below).
- Possession may partly show a player's role (who carries the puck), not only skill. It is capped for that reason.

## The parts

Every skater's 6s game gives three part scores. A part is a mix of ingredients. Each ingredient is turned into "how far above
or below the average opponent in this position" (per 60 minutes, capped at 3 steps each way), then mixed, then put on the same
spread again, so the three parts have equal size.

| Part           | Ingredients in version 1 (approved)                                                       |
| -------------- | ----------------------------------------------------------------------------------------- |
| **Offence**    | EA offence 35%, goals 25%, assists 25%, shots 15%                                         |
| **Defence**    | EA defence 50%, takeaways 20%, interceptions 15%, blocked shots 15%                       |
| **Possession** | completed passes 40%, pass % 25%, giveaways per minute with the puck 35% (counts against) |

- Pass % and giveaways are pulled towards a normal value in games with few passes or little puck time.
- Hits, penalties, faceoffs and plus-minus are **not** in the parts. Plus-minus is a team number. Penalties and faceoffs stay
  in the game score as small extras. EA teamplay is mostly hits and faceoffs, so it is left out.
- **The comparison group** is every opponent skater with 20 or more minutes in a finished 6s game of the same title, drop-in
  opponents too (about a quarter): that is who we really play. It is saved as a numbered version and changes only when we
  recalculate on purpose, so old numbers do not drift. A new title uses the last title's group until each position has 100 counted
  opponent lines. NHL 27 has 177 C, 317 D and 328 W lines; NHL 26 has 106, 185 and 189.
- The small constants (how hard pass % and giveaways are pulled to normal, the 3-step cap) are those of `parts.py`. Step 1 tested others: the order of the regulars never changed, so they stay.

## The Overall

- **Counts:** finished 6s club games, 20 or more minutes played, no DNF, team members only (the `PlayerLink` member rule, as of
  today: a member's older games count too). Games with drop-in teammates count.
- **Left out:** games 3413 to 3420, when Silky played on Joey's account. The stats stay on Joey; the skill number does not use them.
  The effect is 0.1 point.
- **Mix by position:** C 40 offence / 30 defence / 30 possession; W 45 / 25 / 30; D 25 / 45 / 30.
- **Slow and careful:** for each position, the average is taken together with 15 pretend games of an average opponent, so a short hot
  streak cannot give a huge number. All games of a title count the same: step 1 tested a lower weight for older games, and it
  predicted the next 10 games worse.
- **No position correction:** the same player scores about 4 points lower at centre than on the wing (the offence part). One correction
  for everyone did not predict how other players change, so version 1 has none. The position numbers always stand next to the
  main Overall, and the "How it works" page says that centre is harder.
- **Main Overall:** the position numbers, weighted by games. A position with fewer than 10 games is not shown by itself, but its games
  count here.
- **Scale:** 70 = the average opponent in that position. Range 40 to 99. Our NHL 27 regulars land between 70 and 87.
- **Minimum:** 10 games for a position, 20 for the main Overall and a rank. Below that the page says "12 of 20 games".
- **Rank:** going down the list, a player shares the rank of the group above unless we are at least 80% sure that he is
  below the top of that group. Same games in, same rank out (a fixed random seed).
- **One per title.** NHL 26 also gets one. No career Overall yet.

## The game score

- It is a blend: **today's formula for the night's production, corrected by the three parts**. Win, penalties and faceoffs stay
  small extras inside it.
- It keeps today's size: the average and spread of all 6s skaters together, both teams. So "17.5" still means a great night, and a
  goalie on today's formula still compares.
- A skater with less than 20 minutes, a game without a stored score yet, a goalie and a 3s game use today's formula. The size
  matches, so they can stand in one list.
- **The trade-off we measured** (finished NHL 27 6s games; 38 big nights = 4 or more goals, or 6 or more points):

  | Weight of the parts | First stars to D | All three stars to D | Big nights that miss the stars |
  | ------------------- | ---------------- | -------------------- | ------------------------------ |
  | 0% (today)          | 10%              | 21%                  | 0                              |
  | **30% (version 1)** | 17%              | 26%                  | 0                              |
  | 50%                 | 20%              | 28%                  | 1                              |
  | 70%                 | 29%              | 31%                  | 3                              |

  Defencemen are 38% of the lines. They will not reach that share, and should not: the stars reward the big night. The
  Overall is the place where a defenceman is judged fairly.

- **Before the switch:** no big night in our games misses the stars (a test, not a special rule in the code); defencemen get at least
  25% of all stars; and the operator compares the last 30 games, old stars next to new stars, and says yes.
- **Old games keep their stars.** Games before the switch date show the old score, as now. "Against his season average" compares
  new with new: the season's earlier games get a new score in the background for that.
- **Goalies and 3s keep today's formula** because there are too few human goalie games (21 in NHL 27 6s) and too few 3s games. Today's
  .900 rule for a goalie star stays.
- **One name, one number.** The contribution wheel on player pages shows a different "Net Game Score" (a published NHL formula). It
  is renamed, or moved to the new parts, in the last step.

## Where you see it

1. **Player page:** the Overall, the three parts and the positions, with one line that says why ("strong passing, average
   defence"). A tap shows the ingredients.
2. **A team ranking** on the Stats page: rank, player, Overall, parts, games.
3. **Game page and the Discord game post:** the new game score and stars. The breakdown shows the parts.

4. **An arrow next to the Overall** (operator, 2026-12-19), for example "87 ▲2": the Overall now against the Overall 10 of the
   player's own counted games ago. The change is the difference between the two whole numbers on the page. No change: no arrow. No
   Overall 10 games ago (under 30 counted games): no arrow. On the player page and in the team ranking, not on the card.
5. **A "How it works" page** (operator, 2026-12-19), linked from the Overall on the player page and the Stats page. In plain words:
   what 70 means, what is in each part, why hits and plus-minus are left out, why 20 games, what a shared rank means, what the arrow
   means, and that the number is for comparing teammates, not for comparing with other sites. Also: the mix for each position is fixed; the top 4 stayed the same under all eight mixes tried on 2026-12-21. The operator reads the text
   before it goes live.

The operator picks the looks from mock-ups before the pages are built (picked, see below).

**Change (operator, 2026-12-19):** the Overall on the player card is now an option too. Five wireframes, each as its own component
and on the card: <https://claude.ai/artifact/Fb82HxEksHWCzTFUJJWRgQ>. Picked on
2026-12-19: front **A1** (corner: OVR, position, cap hit, win %; the jersey number takes the badge slot; no "contract year" tag on the
front) and back **K3** (two backs: skill and stats, then contract and badges). Player page: **B** (against the
average). Stats page: **E** (the team line).

**Not in this project:** Discord posts or bot talk about the Overall, the contracts (they keep their own
rule), opponents' Overalls, a career Overall. Each can come later as its own request.

## Version 2: the engine

The parts stay. The engine adds ingredients to them, and one new part.

| Stage                                               | What the engine gives                                                             | Goes into                                                                                           |
| --------------------------------------------------- | --------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------- |
| 2a: post-game action tracker (before puck tracking) | each shot and hit with place and player                                           | Offence: shot distance and danger                                                                   |
| 2b: puck and events (engine milestones 4 and 5)     | passes with receiver, shot attempts, zone entries and exits, turnovers with place | Offence: chances made; Defence: exits, pressure; Possession: where passes go, what a turnover costs |
| 2c: tracks                                          | distance, top speed, speed bursts                                                 | a new part, **Skating**                                                                             |
| Later                                               | expected goals (the engine's plan asks for about 200 goals with a place first)    | Offence: chance quality instead of raw goals                                                        |

Rules for version 2:

- An engine ingredient joins only when the engine has passed its own check for it, and when it makes the Overall steadier or ties
  it closer to winning. A nice stat that does neither stays a stat.
- The engine knows only the recorded games. A game without engine data uses the version 1 ingredients. An ingredient
  needs 100 opponent lines per position first (about 50 recorded games), so there is something to compare with.
- A wrong name from the engine must not hurt a player: rows with an unsure player are left out.
- Version 1 and version 2 run side by side and the operator says yes before the switch. The page says which version made the number.
- Skating speed depends on the build a player picks. That is discussed before Skating counts.

## How it is stored

- Worked out by the worker after each game, never when a page opens (project rule). New tables, hand-written migration:
  part scores per player and game (ours and opponents), the comparison group by version, and the Overall per player, title and position, with one saved copy after each game (so
  a chart of the Overall over time is possible later).
- If the worker has not finished a game yet, the page and the Discord post do not wait: they show today's formula. The Discord post
  goes out only once, so the worker stores the score in the same step as the game, before the post.
- Every row carries the recipe version. A recipe change is a new version plus a recalculation from the saved games. Nothing raw is
  changed.
- One shared, pure rules file for the parts, the game score and the Overall, used by the worker, the web and Discord.

## What would make this a failure

- A number nobody can explain, or a rank that jumps every night.
- A points table with a new name.
- False precision: a "1st" and a "2nd" when the data cannot tell them apart.
- A player who feels judged on 12 games.

## Steps

| Step | What                                                                                               | The operator's part             |
| ---- | -------------------------------------------------------------------------------------------------- | ------------------------------- |
| 1    | Settle the recipe offline: mixes, half-weight, the game score tests above. One side-by-side report | Read it, say yes                |
| 2    | Tables, worker calculation, fill in the old games (nothing visible)                                | OK for the migration and deploy |
| 3    | Mock-ups, then the player page and the team ranking                                                | Pick a look; OK for the deploy  |
| 4    | Switch the game score and the stars, on a date                                                     | OK for the date                 |
| 5    | Contribution wheel: new name or new parts                                                          | Pick one                        |
| 6    | Version 2, as engine data arrives                                                                  | Yes to each new ingredient      |

## Left to the builder

Table and file names, the exact way to calculate the 80% rule, caching, test layout.
