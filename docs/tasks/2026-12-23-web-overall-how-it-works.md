# Task: "How the Overall works" page

- **State:** Deployed 2026-12-23 14:27 (`web`)
- **Lane:** Web (a new page; one link in the Overall section)
- **Risk:** low (a static text page; no database change)
- **Slug:** overall-how-it-works (branch `work/overall-how-it-works`, worktree `.claude/worktrees/overall-how-it-works`)
- **Operator approval:** 2026-12-19, design point 5 ("A 'How it works' page", linked from the Overall), in
  [the Overall design](../superpowers/specs/2026-12-19-overall-and-game-score-design.md). Started 2026-12-23 by the Lead
  during the crunch night (operator via the engine Lead: "take initiative ... worst case scenario is I say no")
- **Operator gate before merge:** yes: **the operator reads the text before it goes live** (design point 5). The Lead
  shows him the text; the branch is merged only after his OK
- **Needs a deploy:** yes, later: `web` (the operator's OK)
- **Model:** Opus

## Goal and visible result

A page at `/overall` that explains the Overall in plain words, and the "How it works" link in the footer of the Overall
section on the player page, which points to it (the section hides the link until this page exists).

The page answers, in this order, as design point 5 lists them: what 70 means; what is in each part (Offence, Defence,
Possession) and the weights; why hits and plus-minus are left out; why 20 games; what a shared rank means; what the arrow
means; what Form means (40 games, last 20, steady within 8%); that the mix for each position is fixed and the top 4 stayed
the same under all eight mixes tried on 2026-12-21; that centre is harder (design line 81); that EA does not explain its own
ratings (section design line 214); and that the number is for comparing teammates, not for comparing with other sites.

Every number on the page comes from the code, not from memory: `packages/db/src/skill/recipe.ts` (`RECIPE_V1`: weights,
minimum games, the 70 anchor, shared-rank rule) and the two designs. Read them; quote values exactly. If the code and a design
disagree, the code wins; write the difference in the Log.

## Rules for the text

- Plain English, short active sentences, one term for one thing (the operator's style: ASD-STE100 / plain language).
- No summary sentences, no hype, no "AI" tone (operator: "too noisy", "too AI"). Headings are the questions.
- No player names and no live numbers (the page must stay true as numbers change). One worked example with invented round
  numbers is fine (for example a part at 84 = "70 average +14").
- Look: the site's dark style (see `apps/web/src/app/legal/*/page.tsx` for a plain text page and the site's type scale).
  Server Component, no client code. Add `metadata` (title "How the Overall works").

## Paths

- **May edit:** `apps/web/src/app/overall/page.tsx` (new), other new files under `apps/web/src/app/overall/`,
  `apps/web/src/components/roster/overall/overall-section.tsx` (the footer link only), this task file
- **Shared paths needed (Lead OK required):** none
- **Must not touch:** everything else (`packages/db/`, other pages, `apps/web/src/app/preview/`)

## Checks

- `pnpm --filter web typecheck`; web unit tests (`cd apps/web && node --test "src/**/*.test.ts"`); eslint and prettier on the
  changed files. Do not run `pnpm --filter web build`.
- PC limits tonight: `nice -n 10`, at most 8 threads; about 6 GB RAM free.
- **Evidence:** the full page text in the Report (so the operator can read it there), and a table: each number on the page →
  the code line it comes from.

## Done when (written before the work starts)

- **Done when:** the page answers every point in "Goal" above; every number matches `RECIPE_V1` or the design as the evidence
  table shows; the footer link points to `/overall`; checks pass.
- **Not done if:** a number on the page differs from the code; the page names a player or shows a live number; the text
  claims something the bots or the site do not do.

## Stop conditions

Stop and write "Blocked" in the Log when a path outside "May edit" is needed, the code and the designs disagree in a way that
changes the meaning, or anything live or irreversible comes next.

- 2026-12-23 03:55 Lead5: 4 code paths, all in "May edit". Checks re-run: web typecheck, numbers.test 5/5, eslint, prettier: pass. Text read in full: answers every Goal point, no player names, no live numbers. Gate: the operator reads the text (decisions Q17) before the merge; 3 points for him: the hits sentence is new wording (no reason in the designs), "eight mixes" wording, "about 8 games" from a draft. Resume: his answer, then merge.
- 2026-12-23 14:16 Lead5: operator "yes" to Q16-Q18, then "All 3, editor in log" (keep the 3 wording points as written). Rebased on main, web typecheck OK. Merged --ff-only.
- 2026-12-23 14:27 Lead5: operator "yes" + "All 3, editor in log". No game in progress (last 12-22 21:05). HE `git pull` to `fdd2f01b`; `web` tagged `:rollback-he-2026-12-23-pre-overall`, built, `up -d --no-deps`; 0 restarts. Live check (Playwright, boogeymen.app): silkyjoker85 1440/390: 6 tabs, no NaN, "How it works" link; fafafooey99: under-20 box; /games/3558 and /overall: 200, no sideways scroll, 0 page errors.

## Report

**Branch head:** see the last commit on `work/overall-how-it-works` (the Report commit; the code commit is `6a3d7581`).
Rebased on `main` (`e372a264`), nothing to replay.

**Files:** `apps/web/src/app/overall/page.tsx` (new, Server Component, `metadata.title` "How the Overall works"),
`apps/web/src/app/overall/numbers.ts` (new: prints the weights and mixes from `RECIPE_V1`),
`apps/web/src/app/overall/numbers.test.ts` (new: pins every recipe number the page prints),
`apps/web/src/components/roster/overall/overall-section.tsx` (a footer with the link "How it works" → `/overall`,
`CircleHelp` icon, `prefetch`; shown in both states of the section, with and without tabs).

The page reads the recipe numbers from `RECIPE_V1` and `@eanhl/db/skill` (`FORM_*`, `ARROW_*`), so the text cannot drift
from the code. Numbers from the designs (test results) are written as text.

### Checks

- `pnpm --filter web typecheck`: pass (exit 0).
- Web unit tests `node --test "src/**/*.test.ts"`: 1346 pass, 0 fail (the 5 new tests included).
- eslint on the 4 changed files: pass. Prettier check on the changed files and this task file: pass.
- Not run: `pnpm --filter web build` (task rule).
- Picture: `next dev` on port 3107 in this worktree with a dead `DATABASE_URL` (no database read), desktop 1280 px and phone
  375 px full-page screenshots of `/overall`: dark site style, tables readable on the phone, page title "How the Overall
  works". Files (not committed): `/tmp/claude-1000/s/058630686788/scratchpad/overall-desktop.png`, `overall-phone.png`.
  The footer link on the player page was not seen in a browser (needs the live database tunnel); typecheck and lint cover it.

### Points for the operator

1. **Hits: the designs give no reason.** The 12-19 design says only that hits, penalties, faceoffs and plus-minus are not in
   the parts, and why for plus-minus ("a team number") and EA teamplay ("mostly hits and faceoffs"). The page's hit sentence
   ("A hit shows how you play, not if the play worked. Defence counts what a play wins: takeaways, interceptions and blocked
   shots.") is the agent's wording. Keep, change or drop it.
2. **"Eight mixes":** the design (line 131) says eight; the journal (2026-12-21) and `docs/decisions.md` say "seven other
   mixes". The page says "eight mixes: version 1 and seven others", which fits both.
3. **"About 8 games"** is the 2026-12-19 result for a _draft_ of the Overall (design line 39), and the page says "a draft".

No disagreement between the code and the designs in any number.

### The page text (as rendered)

OVERALL · VERSION 1 — **How the Overall works**

The Overall rates a skater on three parts: Offence, Defence and Possession. Each part compares you with the opponents we
play, at your position. Goalies have no Overall.

(A "Questions" list links to the 11 headings below.)

**What does 70 mean?**
70 is the average opponent at your position. Centres are compared with the centres we play against, wingers with wingers,
defencemen with defencemen. These opponents are the skaters we played in 6s games of the same game title, with 20 minutes or
more on the ice. Drop-in players on the other team count too.
The scale runs from 40 to 99. A step is the usual spread between opponents in a stat (the standard deviation). One step
above the average opponent is worth 25 points. So 95 is one step above the average, and 45 is one step below.
Example: a part at 84 is "70 average +14". On the player page, the drop-down under a score shows which stats gave those 14
points.
Each game title has its own Overall. Games in one title do not count in another.

**What is in each part?**
Each part mixes some stats. For each game, the site compares each stat with the average opponent at your position, in
steps. Goals, assists and the other counts are per 60 minutes, so a short game and a long game compare fairly. EA's two
ratings are used as they are. No stat counts more than 3 steps above or below the average in one game.
The steps are added with the weights below. Then each part is put on the same spread again, so the three parts have the
same size.
Offence: EA's offence rating 35%, Goals 25%, Assists 25%, Shots 15%.
Defence: EA's defence rating 50%, Takeaways 20%, Interceptions 15%, Blocked shots 15%.
Possession: Completed passes 40%, Pass % 25%, Giveaways per puck minute (counts against) 35%.
Giveaways per puck minute is your giveaways for each minute you have the puck. More giveaways lower Possession. In a game
with few passes or little time with the puck, pass % and giveaways per puck minute are pulled toward a normal value, so one
odd game does not count too much.

**Why are hits and plus-minus left out?**
Hits, plus-minus, penalties and faceoffs are not in the parts, so they are not in the Overall. They still count a little in
the game score.
Plus-minus is a team number. It shows what the players on the ice did together, not what you did.
A hit shows how you play, not if the play worked. Defence counts what a play wins: takeaways, interceptions and blocked
shots.
EA's teamplay rating is mostly hits and faceoffs, so it is left out too.

**Why does the Overall need 20 games?**
A counted game is a finished 6s club game where you played 20 minutes or more. 3s games and DNF games do not count. Only
team members get an Overall.
A few games can mislead: a hot week can look like skill. So the Overall and the rank start at 20 counted games. In our
tests on 2026-12-19, a draft of the Overall told our regular players apart well after about 8 games. 20 is more than twice
that, so nobody is judged on a few nights.
The Overall also moves slowly on purpose. At each position, your games are averaged together with 15 pretend games of an
average opponent. After 15 games at a position, your own games and the pretend games weigh the same. The more you play, the
less the pretend games count. All games of a title count the same: an old game counts as much as last night's.
A position needs 10 games before its own number shows. Those games still count in the main Overall. The main Overall mixes
your positions by the number of games you played at each.

**What does a shared rank mean?**
A shared rank means the numbers are too close to tell the players apart. The page shows it as "1ST · SHARED", and the next
rank skips a place: 1, 1, 3.
The site goes down the list from the top. Each player shares the rank of the group above, unless the site is at least 80%
sure that the player is below the best player in that group.
To get that chance, the site makes 2000 new seasons for each player. Each new season picks games at random from the
player's own counted games, and a game can be picked more than once. When the player is below the best player of the group
in at least 80% of these seasons, the player gets a rank of their own.
The random picks are the same every time, so the same games always give the same ranks.

**What does the arrow mean?**
The arrow compares your Overall now with your Overall 10 counted games ago. The change is the difference between the two
whole numbers. Example: 10 counted games ago your Overall was 85, and now it is 87. The arrow shows ▲2. A drop shows ▼.
No change: no arrow. Under 30 counted games: no arrow.

**What does Form show?**
Form starts at 40 counted games. It compares your last 20 games with your season:

- your Overall and each part before these 20 games, and now
- the positions you played in these 20 games
- your stats in these 20 games next to your season stats. The season is all your counted games in this title, the last 20
  too.
  A stat is steady when its value in the last 20 games is within 8% of its season value. For giveaways per puck minute, lower
  is better. A position change can explain a jump: wing is easier than centre.

**How are the three parts mixed?**
Each position has its own mix of the three parts (Offence / Defence / Possession): Centres 40% / 30% / 30%; Wingers 45% /
25% / 30%; Defencemen 25% / 45% / 30%.
The mix for each position is fixed. It is the same for every player and does not change during the season. A new mix would
be a new version, and every game would be calculated again.
On 2026-12-21 we tried eight mixes: version 1 and seven others. The top 4 stayed the same under all eight.

**Is centre harder than wing?**
Yes. The same player scores about 4 points lower at centre than on the wing. Most of the gap is in Offence. In Defence, a
centre scores a little higher than a winger.
Version 1 does not correct for this. We tested one correction for everybody, and it did not predict how each player's
positions differ. So the Positions tab on the player page shows your number at each position.

**Why does the Overall use EA's ratings?**
Offence and Defence each use one of EA's own ratings. EA's offence rating is 35% of Offence, and EA's defence rating is 50%
of Defence. Together they are about 30% of the Overall. EA does not explain how it makes these ratings.
On 2026-12-21 we tested the Overall without them. The order of the players hardly changed. But the Overall followed goal
difference less closely and changed more from game to game. So the ratings stay in version 1.

**Can I compare my Overall with other sites?**
No. Our 70 is the average opponent we played, at your position, in this game title. Other sites use other scales, other
opponents and other weights, so their numbers mean something else. Use the Overall to compare teammates.

### Evidence: each number → its source

| Number on the page                                                      | Source                                                                                                    |
| ----------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------- |
| 70 (average opponent)                                                   | `packages/db/src/skill/recipe.ts:73` `scale.centre: 70`; opponents only: `parts.ts:5`, `parts.ts:169-197` |
| 40 to 99                                                                | `recipe.ts:73` `min: 40, max: 99`; clamp `overall.ts:65-68`                                               |
| 25 points per step; 95 and 45                                           | `recipe.ts:73` `perStep: 25`; `overall.ts:67` (70 ± 25)                                                   |
| step = standard deviation                                               | `parts.ts:80-85`, `parts.ts:128`                                                                          |
| 20 minutes                                                              | `recipe.ts:51` `minToiSeconds: 1200`; `parts.ts:94`                                                       |
| 6s, finished, no DNF, members only                                      | `packages/db/src/queries/skill.ts:571-587`, `:103-111`                                                    |
| drop-in opponents count                                                 | `queries/skill.ts:336`; design 12-19 line 63                                                              |
| one Overall per title                                                   | `queries/skill.ts:637-643` (per `gameTitleId`); design 12-19 line 88                                      |
| per 60 minutes; EA ratings as they are                                  | `parts.ts:96-106`                                                                                         |
| 3 steps cap                                                             | `recipe.ts:52` `cap: 3`; `parts.ts:128`                                                                   |
| part weights 35/25/25/15, 50/20/15/15, 40/25/35 (giveaways against)     | `recipe.ts:54-56`                                                                                         |
| parts put on the same spread again                                      | `parts.ts:149-156`                                                                                        |
| pass % and giveaways pulled to normal                                   | `recipe.ts:58-59`; `parts.ts:107-112`                                                                     |
| hits, plus-minus, penalties, faceoffs not in parts; still in game score | `recipe.ts:6-17` (no such ingredient); `today-score.ts:20-25`; design 12-19 line 61                       |
| EA teamplay mostly hits and faceoffs                                    | design 12-19 line 61                                                                                      |
| 20 games for the Overall and the rank                                   | `recipe.ts:74` `minGames.main: 20`; `overall.ts:148`                                                      |
| about 8 games (draft, 2026-12-19)                                       | design 12-19 line 39                                                                                      |
| 15 pretend games; equal weight after 15                                 | `recipe.ts:71` `priorGames: 15`; `overall.ts:55-63` (sum / (n + 15))                                      |
| all games of a title count the same                                     | `recipe.ts:72` `halfWeightGames: null`; `overall.ts:97`                                                   |
| 10 games for a position                                                 | `recipe.ts:74` `minGames.position: 10`; `overall.ts:159`                                                  |
| main Overall mixes positions by games                                   | `overall.ts:109-123`                                                                                      |
| 80% sure; best player of the group                                      | `recipe.ts:75` `sure: 0.8`; `overall.ts:173-188`                                                          |
| 2000 new seasons, picks with repeats                                    | `recipe.ts:75` `draws: 2000`; `overall.ts:125-140`                                                        |
| same games → same ranks                                                 | `recipe.ts:75` `seed`; `overall.ts:42-52`, `:127`                                                         |
| 1, 1, 3 and "1ST · SHARED"                                              | `overall.ts:185-187`; `apps/web/src/lib/overall/section-model.ts:69-72`                                   |
| arrow: 10 games ago, whole numbers, no change = no arrow                | `profile.ts:11`, `:437-441`; `section-model.ts:136-141`                                                   |
| arrow from 30 games                                                     | `profile.ts:12` `ARROW_MIN_GAMES = 30`                                                                    |
| Form from 40, last 20                                                   | `profile.ts:9-10`, `:416-435`                                                                             |
| steady within 8%                                                        | `apps/web/src/lib/overall/section-model.ts:37` `STEADY = 0.08`, `:132` (`<=`)                             |
| giveaways: lower is better                                              | `section-model.ts:32-34`                                                                                  |
| mixes C 40/30/30, W 45/25/30, D 25/45/30                                | `recipe.ts:60-64`                                                                                         |
| new mix = new version and recalculation                                 | `recipe.ts:2`, `:21`                                                                                      |
| eight mixes, top 4 the same (2026-12-21)                                | design 12-19 line 131; journal 2026-12 line 277                                                           |
| centre about 4 points lower, mostly offence; defence a little higher    | design 12-19 line 79; section design line 215; `docs/planning/overall/README.md:77-78`                    |
| no position correction                                                  | design 12-19 line 79; `overall.ts:98-99` (no correction term)                                             |
| EA ratings 35% of Offence, 50% of Defence                               | `recipe.ts:54-55`                                                                                         |
| about 30% of the Overall                                                | section design line 212 (by the mixes: C 29%, W 28%, D 31%, `recipe.ts:54-55,61-63`)                      |
| EA does not explain its ratings; test without them                      | section design lines 212-214                                                                              |
| 84 = 70 + 14; 87 and 85 → ▲2; 1, 1, 3                                   | invented round examples (task rule)                                                                       |

## Log

- 2026-12-23 Lead5: task written from design point 5 (operator 2026-12-19). The section's footer link is hidden until this
  page exists. Resume: a task agent takes it.
- 2026-12-23 task agent: State Running. Worktree `.claude/worktrees/overall-how-it-works`, branch
  `work/overall-how-it-works` from `e372a264`. Resume: read recipe.ts and the two designs, then write the page.
- 2026-12-23 03:53 task agent: page and link built (`6a3d7581`); checks green. Code and designs agree on every number; three
  points for the operator are in the Report ("Points for the operator"). Resume: the Lead verifies, then shows the operator the
  page text (gate before merge).
