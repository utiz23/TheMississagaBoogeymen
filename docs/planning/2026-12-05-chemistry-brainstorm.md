# Line chemistry brainstorm: what's out there, what we have, what's possible, what we can do

- **Date:** 2026-12-05
- **Written by:** a Fable 5.2 research agent, for the Lead and the operator
- **Task:** `docs/tasks/2026-12-05-chemistry-brainstorm.md`
- **Status:** a brainstorm. No code changed. The live database was read only (SELECT).

## Short answer

1. **chelstats.app shows a rink picture with a 0-100 "chemistry" score between positions.** It looks
   good. For our club it uses **10 games** (EA's recent list) or **1 game** (its own tracker). Most
   of the score comes from a formula with fixed weights, not from games played together.
2. **We already have more data than any outside site: 152 NHL 27 6s games** with the position of
   each player in each game. We show pairs. We do not show lines, positions, or goals.
3. **Blunt truth: our numbers cannot yet prove that one pair is better than another pair.** The 18
   pairs with 20 or more shared games win between 51% and 65%. The team wins 60.4%. Chance alone
   gives a spread of that size.
4. **So the feature must be a club record book first, and a judge second.** Show who plays with
   whom, where, and what happened. Show the number of games each time. Pull small samples toward
   the team average. Say "too close to call" when it is.
5. **First card: a "Lines" tab** in the Chemistry section of `/stats`: forward trios and defence
   pairs, with record, goal difference and games. It needs no schema change.

## How I checked

- **chelstats.app:** the page is client-rendered (the HTML is an empty shell). I read its JavaScript
  bundle (`/static/js/main.db419322.js`) and called the same JSON endpoints the page calls:
  `/api/clubs/stats?teamname=The%20Boogeymen&console=common-gen5` (gives club id `1650`),
  `/api/clubs/1650/tracked-summary`, and `/api/clubs/1650/line-chemistry` with `source=tracker` and
  `source=ea`. **I did not see the page in a browser.** The layout facts below come from the code.
- **Our code:** I read the files named in section 2.
- **Live database:** read-only counts on Hotel-Echo, 2026-12-05. All numbers in 2.6 come from there.
- **Other sites:** ChelHead (`chelhead.com/llms.txt`) and MoneyPuck (`moneypuck.com/lines.htm`)
  loaded. Natural Stat Trick returned HTTP 403. Items marked **[memory]** are from my knowledge of
  the field and not re-checked today.

## 1. What's out there

### 1.1 chelstats.app "Line Chemistry" tab

**What the user sees** (from the code):

- A rink picture with slots **LW, C, RW, LD, RD, G** (6s) or **C, W, D, G** (3s).
- Curved links between slots: LW-C, C-RW, LW-RW ("Offense"), LD-RD, and LD-RD with the centre
  ("Defense"). Each link has a **score from 0 to 100** and a word: Elite (75+), Strong (60+), Average
  (40+), Weak (25+), Poor.
- One **"Team Chemistry"** number: the mean of the link scores, plus 0.12 x the centre's faceoff %.
- A tap on a link opens a small compare card: per-game goals, assists and defensive plays for each
  player, and a style tag (Sniper, Playmaker, Enforcer, Shutdown, Balanced).
- Controls: swap a player into a slot, add an outside player by gamertag, choose the games (last 5 /
  10 / 20 / 30, a date range, one game, leave games out, match type), and move three weight sliders.

**How the score is made:**

- Score = **40% win % together + 40% production + 20% style** (the default; the user can change it).
- Production for forwards = the pair's points per game, where 4.5 points a game = 100. For defence =
  blocks + interceptions + takeaways (12 a game = 100) and goals against (0 = 100, 6 = 0).
- Style = how **different** the two players are. A shooter with a passer scores high. Two shooters
  score low. This is an opinion in the formula, not a measured result.
- Small samples: the real pair number is mixed with a projection from each player's own stats. The
  real number gets the weight `games / (games + 2)`. With no shared games the score is marked
  "(proj.)".

**What it shows for us today:**

| Source                                | Games                                        | Players | Shared games per pair |
| ------------------------------------- | -------------------------------------------- | ------- | --------------------- |
| "EA recent games"                     | 10 (5 public, 5 club finals)                 | 8       | 1 to 7                |
| "Club tracker" (chelstats' own store) | 1 (first seen 2026-11-07, tier "background") | 5       | 1                     |

**Honest view:** the picture is the good part. The number is weak. Seven games together get 78% of
the weight (7 / 9), so a 6-1 week reads as "85.7% win, Elite". The +2 is a very light brake. The
style part rewards a mix of types with no proof that the mix wins. We have 15 times more games than
chelstats has for us.

### 1.2 Other EASHL sites

- **ChelHead** (`chelhead.com`): club and player pages, per-position splits, match pages with shot
  locations, a "DTW" (deserve to win) number, club compare with a win estimate, a Discord bot. **No
  chemistry, line, pair, or with/without tool** in its feature list.
- **EA's own Pro Clubs pages:** club and member totals only. No pairs.
- I found no other EASHL site with a chemistry tool. **Guess:** league sites (LeagueGaming and
  similar) keep lineups for their own leagues, but those are not for public club games.

**So chelstats is the only one, and its tool runs on EA's short recent list.** A club site that
keeps every game can do this better than any public tracker.

### 1.3 Real hockey analytics

| Method                                                                                        | What it shows                                                                                                                  | Fit for us                                                                                                                  |
| --------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------- |
| **WOWY** (with or without you) **[memory]**                                                   | A player's or team's results with teammate X on the ice, and without him.                                                      | **Partly.** We can do it per game, not per shift. We have it for team record. We do not have it for a player's own numbers. |
| **Line and pairing tables** (MoneyPuck lines page; Natural Stat Trick line tool **[memory]**) | Each forward line and defence pair: ice time, goals, shot attempts, expected goals for and against. A minimum ice time filter. | **Yes, per game.** Our "ice time" is games together. Goals for and against are real. We have no expected goals.             |
| **Line combination lists** (Daily Faceoff, Frozen Tools **[memory]**)                         | Who played with whom last game, and how often this season.                                                                     | **Yes. Easy.** "Most used lines" is a plain count and cannot lie.                                                           |
| **Assist network**                                                                            | Who assists whose goals. A matrix or a node picture.                                                                           | **NHL 26 only today** (video data). See 2.3.                                                                                |
| **Pass network** (soccer analytics; hockey tracking projects **[memory]**)                    | Every pass: passer, receiver, count, completion.                                                                               | **No.** Needs video tracking. Engine work (section 3c).                                                                     |
| **RAPM and pair synergy models** (Evolving-Hockey style **[memory]**)                         | Each player's effect with all teammates and opponents held equal, from tens of thousands of shifts.                            | **No.** We have no shifts, and the same 4 or 5 people play almost every game. The model cannot separate them.               |
| **Lineup net rating** (basketball 5-man units **[memory]**)                                   | Points for and against per 100 possessions for each 5-player unit.                                                             | **Partly.** Our top 5-skater set has 14 games. Too thin to rank.                                                            |

### 1.4 Small-sample methods

- **Minimum sample.** Do not show a rate below N games. Real sites all do this (minimum ice time).
- **Shrinkage** (also "regression to the mean", "padding", empirical Bayes **[memory]**). Add K
  make-believe games at the team's average to each pair, then compute the rate. Few games: the rate
  stays near the team average. Many games: the real rate shows. This is the standard fix.
- **Show the range, not only the point.** "61% (52 to 70)" is honest. "61%" alone is not.
- **Use goals, not only wins.** One game gives one win or loss, but about 6 goals. Goal difference
  per game carries more information from the same games.

## 2. What we have

### 2.1 Live on the site

`/stats` has a **Chemistry** section with three tabs (`apps/web/src/app/stats/page.tsx`,
`apps/web/src/components/stats/chemistry-section.tsx`). Queries are in
`packages/db/src/queries/chemistry.ts`.

| Tab                                          | Query                        | Rule                                                                                                                                                |
| -------------------------------------------- | ---------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------- |
| Pair Win Matrix (`pair-win-matrix.tsx`)      | `getPairWinMatrix`           | Skaters with 5+ games. Win % of each pair. DNF games are not in the divisor. A "Min GP together" slider (1 to 25, starts at 3) dims cells below it. |
| Best Pairs (`chemistry-tables.tsx`)          | `getPlayerPairs`             | Pairs with 5+ shared games. Record plus **team** goals for and against. Ranked by goal difference.                                                  |
| Team With / Without (`chemistry-tables.tsx`) | `getPlayerWithWithoutSplits` | Team record with and without each player. 3+ games on each side. Sorted by the win % difference.                                                    |

Faults in what is live:

- **No shrinkage and no range.** With / Without sorts by the win % difference with only 3 games
  needed on each side. Our most active player has 6 games "without". Those 6 games set his rank.
- **Best Pairs ranks by total goal difference.** That mostly ranks by games played together. It
  shows who plays the most, not who plays the best.
- **The tabs do not agree on the rules.** The matrix leaves DNF games out of the divisor. With /
  Without keeps them in. Best Pairs and With / Without count goalie games; the matrix does not.
- **No position.** A pair is "both were in the game". LW with C and LD with RD look the same.
- **No lines.** No trio, no defence pair, no full lineup.
- **These queries compute on read.** The repo rule is "aggregates are precomputed". At 175 games it
  is fast, so it is a rule fault, not a speed fault.
- Archive titles NHL 22 to 25 have no match-level data, so they have no chemistry.

### 2.2 News desk and front office

- **News:** `apps/web/src/lib/news/chemistry.ts` gives each game sheet the record of up to 3 pairs
  "up to this game" (5+ games, DNF left out). The fact has weight 8 in
  `apps/web/src/lib/news/rank-facts.ts`.
- **Front office:** `getTeamRecordSplit` (`packages/db/src/queries/front-office-goals.ts`,
  `packages/db/src/front-office/splits.ts`) puts the team record with and without a player in the
  contract-talk dossier. The same file has a position split (forward / defence / goalie) per player.

### 2.3 Stored but not used for chemistry

- **Position per game:** `player_match_stats.position` (leftWing, center, rightWing, defenseMen,
  goalie) and `pos_sorted` (EA lineup slot 1 to 5). Both wings are told apart. **Left and right
  defence are not** (one value, `defenseMen`).
- **Per-player game stats** (`packages/db/src/schema/player-match-stats.ts`): goals, assists, +/-,
  shots, shot attempts, hits, takeaways, giveaways, interceptions, blocks, passes, possession
  seconds, faceoffs, time on ice, three EA ratings (offence, defence, teamplay), build class.
- **Goal events:** `match_goal_events` (scorer and up to 2 assists) from video. **NHL 26 only: 72
  games. NHL 27 has none.** 262 of our goals; 111 have the scorer and the first assist both linked
  to a player. That gives 16 scorer-passer pairs; the top pair has 18 goals.
- **Other video events (NHL 26):** 2,723 hits (1,155 name the player who was hit), 1,853 shots,
  1,509 faceoffs. Not chemistry by themselves.
- **Opponent player stats:** `opponent_player_match_stats`, 1,632 rows for 379 games.
- **Archetype per player:** `packages/db/src/schema/player-archetype.ts` (playmaker, sniper,
  grinder, and 8 more). This is our version of the chelstats style tag.
- **Loadouts:** 5,027 loadout snapshots (build, X-Factors) from video.

### 2.4 Planned only

- Assist web: `docs/ocr/features-and-metrics.md` (lines 166-172). Marked "v1 ready", not built.
- Win rate by centre-wing pair and by defence pair, CPU slot vs full human lineup, "my best
  chemistry partners": `docs/ocr/metrics-feature-brainstorm.md` (lines 178-182, 285-302, 554).
- Chemistry heatmap "deferred until 80 to 100+ matches": `docs/planning/product-roadmap.md` (lines
  60, 142). **We passed that mark.** The matrix that is live is that heatmap.

### 2.5 Data limits

- **EA gives no shifts and no on-ice events.** One row per player per game.
- **EASHL has no line changes.** All 5 skaters play the whole game. So "on the ice with X" equals
  "in the game with X". On-ice splits are parked in the engine plan
  (`eanhl-live-engine/docs/planning/2026-12-04-m5-events-stats-spec-draft.md`, section 8.3; the
  "no line changes" fact is still marked "to confirm" there).
- **Pass networks need video tracking** (engine milestones M4 and M5;
  `eanhl-live-engine/docs/planning/2026-11-10-advanced-stats-outlook.md`, near line 331).
- **AI and guests fill slots.** EA sends no row for an AI skater. We can find the empty slot by
  count. The goalie is AI in 134 of 152 NHL 27 6s games.
- **OCR work is in the sister repo.** New video data for NHL 27 comes from the engine, not from here.

### 2.6 Sample sizes (live database, 2026-12-05)

Games: NHL 27 6s **152** (81-47-6, 18 DNF; win % without DNF **60.4%**; goal difference +0.36 a
game, standard deviation 2.93). NHL 27 3s **23**. NHL 26 6s 143, 3s 61.

NHL 27 6s, skaters:

| What                                                                         | Number                                                          |
| ---------------------------------------------------------------------------- | --------------------------------------------------------------- |
| Different human skaters                                                      | 66. Only **7** have 5+ games; 5 have 50+; 3 have 100+.          |
| Games with 5 regulars / 4 regulars and a guest / 4 regulars and an AI skater | 62 / 66 / 18                                                    |
| Defence slots played by guests                                               | 58 rows, 46 different guests. Forward slots: 13 rows.           |
| Pairs (any position) with 5+ / 20+ / 50+ / 100+ shared games                 | 21 / 18 / 9 / 3 (the most: 123)                                 |
| Same two players in the same two positions, 10+ / 20+ / 30+ games            | 33 / 19 / 8 (the most: 62)                                      |
| Forward trios (same 3 players in the same 3 slots)                           | 40 different. 6 with 5+ games, 3 with 20+. Top: 26, 22, 20, 15. |
| Defence pairs (2 human D)                                                    | 57 different. 3 with 10+ games. Top: 14, 13, 10. None with 20+. |
| Full 5-skater sets                                                           | 76 different in 152 games. 55 were used once. Top: 14 games.    |
| With / without a player (games)                                              | 146/6, 136/16, 128/24, 97/55, 76/76, 51/101, 41/111             |

What the spread says:

- The 18 pairs with 20+ games win **51% to 65%**. Goal difference a game: -0.17 to +0.65.
- The error on a win % is about **+/-9 points at 113 games, +/-13 at 53, +/-17 at 31** (95% range).
  **Every one of the 18 pairs has the team's 60.4% inside its range.** My estimate, not a formal
  test: we cannot tell these pairs apart yet.
- Record with 5 regulars: 33-19-5. With 4 regulars and a guest: 36-21-1. With 4 regulars and an AI
  skater: 10-6-0. **No clear difference.** That is a result too: the guest slot does not sink us.
- With both titles together, 12 pairs have 100+ shared games (the most: 257). More sample, but two
  different games.

## 3. What's possible

Effort: **S** = one small card. **M** = one normal card with a design pass. **L** = more than one card.

### (a) From data we already store (no schema change)

| #   | Idea                                         | What the user sees                                                                                                                                     | Data                  | Honest at our size?                                                                                                                     | Effort |
| --- | -------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------ | --------------------- | --------------------------------------------------------------------------------------------------------------------------------------- | ------ |
| A1  | **Honest numbers kit**                       | Each rate shows its games, is pulled toward the team average, and says "too close to call" when it is. One DNF rule in all tabs. Guests are one group. | The live queries      | Yes. This is the fix for the faults in 2.1.                                                                                             | S      |
| A2  | **Lines tab**                                | Most used forward trios and defence pairs: names, games, record, goals for and against a game.                                                         | `position` per game   | Counts are exact. Records: 3 trios have 20+ games, no D pair has. Show rates for 10+ only.                                              | M      |
| A3  | **Position pairs**                           | The matrix with a position filter: "C with LW", "D with D", "forward with D".                                                                          | `position` per game   | 19 combinations have 20+ games. Fair for the core, empty for the rest.                                                                  | S-M    |
| A4  | **Partners block on a player page**          | "With X: 93 games, 63%. Your points a game with X: 1.9. Without X: 1.4." Top 3 partners.                                                               | Per-player game stats | Better than win %: points and shots happen many times a game. 26 of 42 player-teammate cases have 15+ games on both sides; 15 have 30+. | M      |
| A5  | **Rink lineup picture** (the chelstats look) | A rink with our most used line. Links show games and record together, not a 0-100 score.                                                               | As A2 and A3          | The picture is honest if the label is games and record.                                                                                 | M-L    |
| A6  | **Full strength or not**                     | Record with 5 regulars, with a guest, with an AI skater. Which slot was empty.                                                                         | Row count per game    | 62 / 66 / 18 games. Says "no clear difference" today.                                                                                   | S      |
| A7  | **Tonight's line** on the game sheet         | "This trio: 27th game together, 15-9-0 before tonight."                                                                                                | As A2                 | A count plus a record. Honest.                                                                                                          | S      |
| A8  | **Assist web, NHL 26**                       | A matrix: who set up whom.                                                                                                                             | `match_goal_events`   | 111 linked goals, 16 pairs, top 18. A history piece. It will not grow.                                                                  | S-M    |
| A9  | **Style fit tag**                            | "Sniper + Playmaker" on a pair card.                                                                                                                   | Archetypes            | A label, not a result. Fun. Say so.                                                                                                     | S      |
| A10 | **Game-night chemistry**                     | Record of each line per night, and "last 10 together".                                                                                                 | Match dates           | A few games a night (**guess**: 3 to 8). Trivia only.                                                                                   | S      |

### (b) Needs a small schema or worker change

| #   | Idea                                   | What the user sees                                                      | Change                                                                                               | Honest at our size?                                                             | Effort         |
| --- | -------------------------------------- | ----------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------- | -------------- |
| B1  | **Precomputed chemistry tables**       | Nothing new. Pages keep the repo rule and stay fast.                    | New aggregate tables for pairs, trios, D pairs; the worker fills them after each game.               | Same numbers. Do it when A2-A4 are live, not before.                            | M              |
| B2  | **Link more NHL 26 goal names**        | A bigger assist web: up to about 200 goals in place of 111 (**guess**). | An identity review of the unlinked scorer and assist names. A data write on live: the operator's OK. | Still NHL 26 only.                                                              | S-M            |
| B3  | **Opponent strength**                  | "Record together against strong clubs."                                 | Store the opponent's rank or record with each match.                                                 | It cuts each sample in 2 or 3. Too thin this season.                            | M              |
| B4  | **NHL 27 goal events from the engine** | An assist web that grows with each game.                                | The engine sends scorer and assists per goal; we store them in `match_goal_events`.                  | About 3 goals a game: 100 games give about 300 goals. Enough for the top pairs. | L (both repos) |

### (c) Needs video tracking from the engine repo

| #   | Idea                         | What the user sees                                                  | Needs                                                | Honest?                                                                                      | Effort |
| --- | ---------------------------- | ------------------------------------------------------------------- | ---------------------------------------------------- | -------------------------------------------------------------------------------------------- | ------ |
| C1  | **Pass network**             | Passer to receiver: count, completion %, by player and by position. | Engine M4/M5: possession, passer and receiver names. | The best chemistry data there is: about 100+ passes a game. A few games give a real picture. | L      |
| C2  | **Who finds whom for shots** | Shot assists: the pass before each shot.                            | C1 plus shot events.                                 | Good. Many more events than goals.                                                           | L      |
| C3  | **Unit play**                | Zone exits and entries by the D pair or the forward line.           | Engine events with positions.                        | Unknown until the engine measures it.                                                        | L      |

True on-ice splits are **not** possible and not needed: no line changes.

## 4. What we can do (recommendation)

### Ranked list

1. **Lines tab (A2) with the honest numbers kit (A1) inside it.** The first card. See below.
2. **Put the kit on the three live tabs (rest of A1).** Small. It stops With / Without from
   ranking a player on 6 games, and makes Best Pairs rank by a rate. Add the position filter to the
   matrix (A3) in the same card if it stays small.
3. **Partners block on the player page (A4).** `/roster/[id]`. This is the "my best partners" idea
   from the old brainstorm. It uses points and shots, so it says more than win % can.
4. **Tonight's line (A7) on the game sheet and in the news desk.** `/games/[id]` gets one line. The
   news fact sheet gets a trio fact next to the pair fact it has. The front office dossier can read
   the same partner numbers. Keep the fact plain; add no new bot rule.
5. **Assist web for NHL 26 (A8).** A small history piece on `/stats` with the NHL 26 title picked.
6. **Later: the rink picture (A5), then the pass network (C1)** when the engine can name passers.
   C1 is the real answer to "chemistry". All of the above is a stand-in for it.

**Do not build:** a 0-100 chemistry score, a style-fit number that changes a rank, RAPM or any
model, or a chemistry section for 3s this season (23 games).

### The first card: "Lines" tab

- **Where:** `/stats`, Chemistry section, a 4th tab named **Lines**. No new page.
- **What:** two lists. **Forward lines** (LW, C, RW by slot) and **Defence pairs**. Each row: the
  names, games together, the record in the form the other chemistry tables use (W-L with OTL as a
  loss; DNF in the detail), goals for and against a game, and a rate only at 10+ counted games. One line on top: "Team: 81-47-6, 60.4%" so each row has a baseline.
- **Guests and AI:** a line with a guest shows as "X - Y - guest". All guests are one group. A line
  with an AI skater shows "AI". Do not hide these games; they are 84 of 152.
- **Data:** `player_match_stats.position`, `matches.result`, `score_for`, `score_against`. One new
  query file next to `chemistry.ts`. No migration.
- **On a phone:** one card per line, stacked. Names on the first row (short names, as the matrix
  does). Second row: a big record, then "26 GP" as a chip, then goals for-against a game. No wide
  table, no side scroll. The top 5 lines show; "Show all" opens the rest. A tap on a name goes to
  the player page (use `PlayerLink`).
- **Not in this card:** the rink picture, shrinkage on the old tabs, any score.
- **Checks:** a query test with fixture games (trio with a guest, an AI slot, a DNF game), and a
  compare against the counts in section 2.6 (top trio: 26 games, 15 wins, 9 losses, 2 DNF).

### How to stop small samples from lying

One shared helper. Use it in each chemistry view, the news facts, and the dossier.

1. **Always show the games.** Each rate has "N GP" beside it. No exception.
2. **Counted games = W + L + OTL.** DNF games are shown but not in the divisor. One rule for all.
3. **Minimums.** Under 10 counted games: show the record only, no %. Under 20: never in a "best" or
   "worst" list. These numbers are a **guess** that fits our data (18 pairs pass 20).
4. **Shrink the rate.** Shown % = (wins + K x team rate) / (counted games + K), with **K = 25**
   (a **guess**; set it from the data later). Examples at the team rate of 60.4%:
   - 20 wins in 31 games: raw 65%, shown **63%**.
   - 18 wins in 35 games: raw 51%, shown **55%**.
   - 69 wins in 113 games: raw 61%, shown **61%**.
   - 6 wins in 7 games (the chelstats case): raw 86%, and we show **no %** (under 10 games).
5. **Say when it is a tie.** If the 95% range holds the team rate, the label is "too close to call".
   Today that is every pair. That is the honest state, and it will change as games add up.
6. **Lead with goal difference a game,** shrunk the same way. Put win % second.
7. **Compare like with like.** One title and one mode at a time. Never mix 3s with 6s. An "all
   titles" switch is fine if it is marked.
8. **Regulars only in ranks.** A player needs 5+ games to have a row of his own. Guests are a group.

### Questions for the operator

1. Is "too close to call" on most rows fine for now, or does that make the section feel empty?
2. Do you want the chelstats rink look (A5) soon, or is a clean list enough for the first card?
3. Should NHL 26 and NHL 27 count together in an "all titles" view, to get bigger samples?
