# The Overall section on the player page: design

Status: draft for the operator, 2026-12-21. A builder check ran on it; its questions are answered in place (marked "Lead's call"). Parent design: `2026-12-19-overall-and-game-score-design.md` (the recipe, the
tables, the arrow and the "How it works" page). This document covers only the player-page section. The Stats page ranking
(E), the card (A1/K3) and the "How it works" page text are separate steps of the parent design.

Mock-up (real numbers from 2026-12-21, git-ignored because it holds names and game data):
`_local/design-mockups/2026-12-21-overall-section-v10.html`. The scripts that made its numbers are in the same folder
(`bd.ts`, `form.ts`, `recent.ts`; they run the real rules from `packages/db/dist/skill`).

## Why

The Overall answers "who is the best player on the team, all things counted". Teammates will want three more things the
moment they see their number: why it is that number, how it is moving, and how they stand against a teammate. The section
answers those questions on the player page, with numbers that add up and nothing made up.

## Decisions (operator, 2026-12-21)

- **Wide, tabbed section** on the player page, built on pick B ("against the average"). The wireframes were too small for a
  1248 px section.
- **Calm, with some visual weight:** no tab numbers, no summary sentences, no text tags; boxes, a red edge, position colours,
  icons (Lucide, already used on the site), the triangle.
- **Tabs:** Overview, Breakdown, Positions, Form, Compare, Team.
- **"Improve" was dropped** and replaced by **Form** (recent form). Reason: against the average opponent, the top four have
  no weak habit, the steps were worth +0.3, and the advice was obvious.
- **Drop-downs** that show the points behind a score, on Overview, Breakdown and Compare.
- **EA's ratings stay** in version 1 (tested 2026-12-21, see below).

## Goals, non-goals, anti-goals

Goals:

- A player sees his Overall, his rank, the three parts and his positions at a glance.
- He can open any score and see which ingredient gave how many points, adding up to the number shown.
- He sees whether his last 20 games are better or worse than his season, and which positions he played in them.
- He can put himself next to any teammate who has an Overall.

Non-goals: a recipe change (version 1 is locked); Discord posts about the Overall; goalies; opponents' Overalls; a
career Overall; a chart of the Overall over time (the history is stored, the chart can come later).

Anti-goals (a failure even if it works):

- Points that do not add up to the number on the screen.
- A number that looks precise but is noise (a 0.3 step, a "2nd" that is really a tie).
- A wall of labels and captions. The operator rejected the first mock-up as "too noisy" and "too AI".
- Work done when the page opens. Project rule: the worker precomputes, the page reads.

## Approaches

| Approach                                                                                                        | Trade-off                                                                                                                 | Pick                     |
| --------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------- | ------------------------ |
| **A. The worker stores a "profile" per player and title** after each game, next to the Overall it already saves | One new table; the page reads one row per player. Follows the project rule. The back-fill tool fills it for old games     | **Chosen (Lead's call)** |
| B. The page works it out from `skill_game_scores` and the game stats when it opens                              | No new table, but it breaks "never compute on read", and Compare would need every teammate's games on each page load      | Rejected                 |
| C. A JSON column on `skill_overalls`                                                                            | No new table, but `skill_overalls` keeps one row per player per game per scope; the profile is only needed for the latest | Rejected                 |

Layout: tabs (operator) instead of one long section or a separate page.

## The section

Place: a new sheet on the player page, `id="sheet-overall"`, rail code `OVR`, title "Overall", directly before Club Stats
(Lead's call). Skater view only. Title: the same title the Club Stats sheet uses (the player's newest EA title). Version:
the one the worker scores that title with (`getSkillVersionFor`, including its fall-back to the earlier title's version);
the page reads the rows the worker wrote for that title and version. If there are none, or the player has no counted game
in that title, the sheet is not shown and not in the rail (Lead's call).

Who is ranked: everyone the Overall already ranks in that title (`MEMBER_CONDITION`, present and past members, approved
with the ranking on 2026-12-19). "of 7 on the team" counts the players with a `main` Overall in that title. Compare and
Team list the same players. Guests never.

Header: "OVERALL" with the red mark, right side "NHL 27 · 176 games" (counted games). Footer: "How it works" link (the
page from the parent design; hide the link until that page exists).

Tabs: icon plus word, the open tab white with a red line under it and a red icon. Icons (Lucide): Overview `gauge`,
Breakdown `chart-no-axes-column`, Positions `map-pinned`, Form `activity`, Compare `arrow-left-right`, Team `users`.
Parts: Offence `target`, Defence `shield`, Possession `repeat-2`. Others: `trophy` on the rank label, `circle-help` on
"How it works", `chevron-down` / `chevron-up` on the drop-downs.

### 1. Overview

- Left: the Overall as a big whole number, the arrow from the parent design ("▲2", only from 30 counted games), a red
  label "1ST · SHARED" (or "3RD") and "of 7 on the team". Under it a button "How 87 is made".
- Middle: the triangle. Corners Offence (top), Defence (bottom left), Possession (bottom right); scale 40 at the centre to
  99 at the corners; a dashed triangle at 70 (the average opponent); the player's shape filled red.
- Right: one bar per part from the 70 line, the whole number at the end, a scale under the bars (40, 70 average, 99).
- Tapping a part row opens its drop-down (see Drop-downs). "How 87 is made" opens the Overall drop-down under the whole
  row, full width.

### 2. Breakdown

Three boxes, one per part, headed by the part and its number. Each ingredient of the part (version 1: 4, 4 and 3) has a
row: the name, the player's number per 60 minutes, the average opponent's number in small grey, and a bar with a white mark
at the average. Red when the player is at or better than the average, grey when worse. Giveaways per puck minute is
labelled "fewer is better" and counts lower as better. At the bottom of each box: "Points behind 88" opens that part's
drop-down inside the box. One note under the boxes: "Per 60 minutes; EA's ratings: average per game. Average = opponents at the same positions."

### 3. Positions

Three boxes in the site's position colours (wing green, centre red, defence teal; use the site's existing tokens): the
position, its Overall (or "needs 10 games" under 10), a bar for its share of counted games, "123 games · 70%". One note:
"Centre is the hardest position: about 4 points lower for the same player" (the 2026-12-19 test).

### 4. Form

From 40 counted games (the last 20 plus an Overall from before them). Under 40: one box, "36 counted games. Recent form
starts at 40."

- Left box: "Last 20 games · Dec 14 to Dec 20" (dates in America/Edmonton). The Overall before these games and now,
  "80 → 81 ▲1"; the same for each part; a bar with the positions played in these 20 games (W/C/D counts).
- Right: a table with a column for the season and one for the last 20, by part: Offence (goals, assists, shots), Defence
  (takeaways, interceptions), Possession (completed passes, pass %, giveaways per puck minute). All per 60 minutes. Change
  chip: green ▲/▼ when better, red when worse, "steady" when within 8% of the season. Giveaways: lower is better.
- One note: "Stats per 60 minutes. Steady = within 8% of the season. A position change can explain a jump: wing is easier
  than centre."

"Before" is the player's `main` row in `skill_overalls` saved after the game just before his 20th-last counted game. If
that row has no number (possible after a late game or a left-out range), Form shows its one-line box. "Season" is all his
counted games in the title, the last 20 included. "Counted" everywhere (form, arrow, games) means the games the Overall
counts (`listSkillCountedGames`: the same exclusions, left-out ranges, minimum minutes).

### 5. Compare

- Header: two boxes facing each other. Left: this player, red top edge, name, Overall, rank, counted games, a W/C/D bar
  with percentages. Right: a teammate picker (white top edge) with the same content, mirrored.
- Middle: both triangles on one chart (this player filled red, the teammate as a white dashed outline on top) and a lead
  count bar: how many of the rows below each player leads.
- Rows, in two groups, Parts (Offence, Defence, Possession) and Stats (goals, assists, takeaways, interceptions, pass %,
  giveaways per puck minute; per 60): the value, a bar growing outward from the label in the middle, the other bar, the
  other value. The leader's bar is bright (red for this player, white for the teammate), the other grey. The leader is
  decided on the numbers as shown (rounded), so 87 against 86.5 shown as 87 is a tie and lights both. Part bars use the
  40-99 scale.
- Tapping a part row opens a two-sided drop-down: each ingredient with this player's points on the left and the
  teammate's on the right.
- Picker: every teammate with a `main` Overall in the same title, not the player himself. Default (Lead's call): the
  player one place above in the ranking; for the top player, the one below. Choosing a teammate does not reload the page.
- If the player has no `main` Overall, the tab is not shown.

### 6. Team

The team line from the parent design (pick E, the same component the Stats page will use): every player with a `main`
Overall, rank (shared ranks as 1, 1, 3), name as a member link (PlayerLink), a dot on a 40-99 line with the 70 mark, the
whole number, and the arrow. This player's row has a red edge and a red tint.

## Drop-downs: the points behind a score

A part is built per game: each ingredient is a capped step against the average opponent at the game's position, the part
is the weighted sum of the steps, rescaled by the spread of that sum among opponents, then the Overall averages the games
with 15 pretend average games and mixes the positions. The drop-down shows how many of the points above or below 70 come
from each ingredient:

1. For each counted game: `25 × weight × step / spread of the part at that position`.
2. Average over the player's counted games the same way the Overall weights them, times the pull toward 70
   (`games / (games + 15)`).
3. Scale these numbers so that together they equal the part minus 70 exactly. (The pull and the position mix make the
   plain sum differ by 1 to 6 points; the scale shares that difference out in proportion.) Only when the plain sum and the
   part minus 70 have the same sign and the plain sum is at least 2 points from zero. Otherwise show the plain numbers and
   one more row, "Other: position mix and the pull toward 70", with the remainder, so the rows still add up (Lead's call;
   a scale would blow up near zero or flip signs).

The Overall drop-down does the same with the parts: share = the player's position mix of the part weights (for example
Stick: offence 42%, defence 28%, possession 30%), points = share × (part − 70), scaled to the Overall minus 70.

Display: one decimal, a bar from the middle (red to the right for a plus, grey to the left for a minus), the weight in
grey, and a total line "70 average +18 = 88" with the shown whole number. One-decimal rows may differ from the total by a
rounding step; that is allowed.

Example, Stick, Possession 95: completed passes +15.8, pass % +2.6, fewer giveaways +6.7.

## Data

Already stored (migration 0097, deploy on 2026-12-22): `skill_versions` (recipe and comparison group), `skill_game_scores`
(part scores and capped ingredient steps per line), `skill_overalls` (Overall and parts per player, scope and game, with
rank).

New (migration 0098, hand-written and idempotent like 0097): **`skill_profiles`**, one row per version, title and player,
the latest only, replaced in the same step that writes `skill_overalls`. Columns: version, title, player, after match,
games, and one `jsonb` with:

- `stats`: per ingredient, the player's plain value and the average opponent's plain value, mixed by the player's share of
  counted games per position. Plain = no added passes or seconds (the recipe's smoothing is for scoring, not for showing).
  Counts are per 60 minutes as totals over total minutes, for the player and for the opponents alike (Lead's call). Pass %
  = completed / attempts over the same lines; giveaways per puck minute = giveaways / (possession seconds / 60). EA's two
  ratings are the plain average per game, not per 60, and the Breakdown note says so ("EA's ratings: average per game").
  The opponents' plain averages are worked out when the profile is written, from the opponent lines of that title that
  pass the same rules as the comparison group (counted lines, 20 minutes or more). They can move a little as games come
  in; the frozen comparison group in `skill_versions.reference` stays the scoring base. Nothing in `skill_versions`
  changes (Lead's call).
- `points`: per part, the points per ingredient; for the Overall, the share and points per part (rules above).
- `positions`: counted games per position.
- `form`: null under 40 counted games; else the first and last date, the `before` numbers (Overall and parts), the
  positions of the last 20, and season and last-20 values for the Form stats.
- `arrow`: the Overall 10 counted games ago (whole number), or null.

The worker writes profiles for every player of the title after each update, the back-fill tool (`skill-recompute`) fills
them for existing versions, and the page reads one title's rows (seven players) for Overview, Compare and Team.

## States

- No active version, or no counted game: no sheet.
- 1 to 19 counted games: the sheet shows only one box: "12 counted games. The Overall starts at 20." No tabs.
- Under 10 games at a position: that box says "needs 10 games".
- Under 30 games: no arrow. Under 40: Form shows its one-line box.
- Rank tied: "1ST · SHARED".
- Phone (358 px): the tabs scroll sideways; Overview stacks number, triangle, bars; Breakdown and Positions boxes stack;
  Compare stacks the two header boxes with the triangle between them, and each row puts its label on its own line above
  the two bars.

## Findings that shaped this (2026-12-21, read-only, real games)

- **Blocked shots are low for all of us because we have the puck more:** opponents shoot 12.6 times a game against our
  17.9; per shot they take, we block as often as they do (0.22 against 0.21). Blocked shots stay in version 1. Counting
  blocks per opponent shot is a version 2 candidate.
- **EA's ratings are about 30% of the Overall** (35% of Offence, 50% of Defence). Without them the order hardly moves,
  but the number tracks goal difference less well (0.88 to 0.81) and jumps more between games (0.96 to 0.86); half weight
  is also worse. Kept (operator). The "How it works" page says it plainly and says EA does not explain its ratings.
- **Centre is about 4 points harder than wing** for the same player, mostly offence. Not corrected in version 1
  (2026-12-19 test); shown on the Positions tab.

## Failure checks for the builder

- Every drop-down adds up to the number shown. Tests use synthetic fixtures (like `packages/db/src/skill/parts.test.ts`),
  including a property test over random players and the near-zero and opposite-sign cases. The real-data check is the
  Lead's: the scratch scripts that made the mock-up's numbers run on a read-only export, and the profiles the worker writes
  must match them.
- Compare with every teammate: no missing numbers, ties light both.
- A player with 25, 35 and 45 counted games: the right tabs, boxes and messages.
- The page does no skill work when it opens (one query for the title's profiles and overalls).
- Guests never appear in Compare or Team.

## Steps and the operator's part

1. Migration 0098 and the worker writing profiles, with tests (synthetic data; no Docker on the main PC). The Lead checks
   the profiles against the scratch scripts on a read-only export. Then the operator's OK for the live steps, named one by
   one: backup, migration 0098, worker deploy, and the `skill-recompute` back-fill that writes the profiles (after 0097 is
   live).
2. The web section, built after step 1 is live, checked on a preview against the live database (read-only tunnel). The
   operator looks at it.
3. The operator's OK to deploy web.

## Left to the builder

File and component names, the exact jsonb keys, query shape, how the client tabs keep state, test layout, the phone
layout details within the rules above.
