# Player Overall and New Game Score: Build Plan (steps 1 and 2)

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Settle the Overall recipe with a report the operator approves, then let the worker store part scores, the new game score and the Overall for every game, with nothing visible on the site yet.

**Architecture:** The recipe is one pure rules module in `packages/db/src/skill/`. An offline "lab" script and the worker both use it, so the recipe the operator approves is the code that runs. The worker stores each game's scores straight after the game, and the Overall after the aggregates. Both happen before the pass is marked finished, and the Discord post waits for that mark.

**Tech Stack:** TypeScript (strict), Drizzle ORM, PostgreSQL 16, `node --test`, PGlite in the scratchpad for SQL checks. No new repo dependency.

**Spec:** [docs/superpowers/specs/2026-12-19-overall-and-game-score-design.md](../specs/2026-12-19-overall-and-game-score-design.md) (approved 2026-12-19)

## What this plan covers

| Design step                      | Here                                                    | Operator gate                      |
| -------------------------------- | ------------------------------------------------------- | ---------------------------------- |
| 1. Settle the recipe             | Tasks 1 to 3                                            | **Gate 1:** reads the report, yes  |
| 2. Tables, worker, old games     | Tasks 4 to 6                                            | **Gate 2:** OK for live and deploy |
| 3 to 6. Pages, switch, wheel, v2 | Not here: "Later plans" at the end lists what they need | One gate each                      |

Workflow v2: Tasks 1 to 3 = one task file and branch (`work/skill-recipe`). Tasks 4 and 5 = a second (`work/skill-store`), started only after Gate 1. Task 6 is the Lead's.

## Global Constraints

- Counted skater line: 6s game, result not `DNF`, skater, `toi_seconds >= 1200`, position C/W/D, both EA ratings present. Our own line also needs `player_dnf = false` to count in the Overall.
- Position groups: `center` = C; `leftWing` and `rightWing` = W; `defenseMen` = D. Anything else: no score row.
- Draft part weights: Offence = EA offence .35, goals .25, assists .25, shots .15. Defence = EA defence .50, takeaways .20, interceptions .15, blocked shots .15. Possession = completed passes .40, pass % .25, giveaways per puck minute −.35.
- Counts are per 60 minutes. Pass % = (completed + 7) / (attempts + 10). Giveaways = (giveaways + 1.5) / ((possession seconds + 50) / 60). Each ingredient is capped at ±3 steps. Standard deviation is the sample one (n − 1).
- Comparison group: opponent lines only, same title and position, drop-in opponents too. At least 100 lines per position, else use the last earlier title's group.
- Overall: mix C 40/30/30, W 45/25/30, D 25/45/30 (offence/defence/possession); 15 pretend average games per position; no half-weight (Gate 1, 2026-12-19: all games count the same); 70 = average opponent, 25 points per step, limits 40 to 99.
- Minimum 10 games for a position number, 20 for the main Overall and a rank. Under the minimum we store the games and **no number**.
- Team members only (`MEMBER_CONDITION`). Player 5, games 3413 to 3420, is left out of the Overall.
- Shared rank unless at least 80% sure. Same games in, same rank out.
- Goalies, 3s, lines under 20 minutes and games with no stored row keep today's formula.
- A failure in this code never stops a game from being stored or posted.
- No real names in committed files that come from the export. Never commit `rows.csv`, `names.csv` or the report.
- No live database write and no deploy without the operator's OK.

## Review Focus

1. **A game arrives late or is reprocessed:** every Overall saved for a later game must be rebuilt, not only the newest one (test in Task 5).
2. **The skill step throws, or no version exists yet:** the game is still stored, the pass is still marked finished, the post still goes out (test in Task 5).
3. **EA sends no rating, no ice time or an unknown position:** no score row and no crash; never a score built from zeros (test in Task 1).
4. **A run is repeated:** the same rows, no doubles, same ranks (tests in Tasks 2, 4 and 5).
5. **The comparison group is too small or has no spread:** the tool refuses, and no `NaN` or `Infinity` is ever stored (tests in Tasks 1 and 5).

## Files

| File                                           | Job                                                                 |
| ---------------------------------------------- | ------------------------------------------------------------------- |
| `packages/db/src/skill/today-score.ts`         | Today's skater formula, moved from the web app so the worker has it |
| `packages/db/src/skill/recipe.ts`              | Types, `DRAFT_RECIPE`, the left-out games                           |
| `packages/db/src/skill/parts.ts`               | Ingredients, comparison group, part scores, new game score          |
| `packages/db/src/skill/overall.ts`             | Overall per position, main Overall, shared ranks                    |
| `packages/db/src/skill/index.ts`               | Exports; new package path `@eanhl/db/skill`                         |
| `docs/planning/overall/lab.ts`                 | Offline tests of recipes on the export, and the report              |
| `packages/db/migrations/0097_skill_scores.sql` | Three tables                                                        |
| `packages/db/src/schema/skill.ts`              | Drizzle tables                                                      |
| `packages/db/src/queries/skill.ts`             | Every read and write of the three tables                            |
| `apps/worker/src/skill.ts`                     | Store one game, update the Overall                                  |
| `apps/worker/src/skill-recompute-cli.ts`       | New version, back-fill, dry run                                     |

`packages/db/src/skill/` is pure: no import from `client.js`, `queries/` or `schema/`. Tests sit next to their file (`src/skill/x.test.ts`), because the db test script does not run deeper folders.

---

### Task 1: Part scores and the new game score

**Files:**

- Create: `packages/db/src/skill/{today-score,recipe,parts,index}.ts`, `packages/db/src/skill/{today-score,parts,boundary}.test.ts`
- Modify: `packages/db/package.json` (export `./skill`), `apps/web/src/lib/match-recap.ts:34-41,130-200` (import and re-export the moved code)

**Interfaces (produces):**

```ts
// today-score.ts: moved unchanged
export interface ScoreFactor {
  label: string
  value: number
  weight: number
  contribution: number
}
export interface SkaterScoreInput {
  /* the 13 fields of match-recap.ts */
}
export const WIN_BONUS = 1.0
export function skaterBreakdown(p: SkaterScoreInput): ScoreFactor[]
export function todaySkaterScore(p: SkaterScoreInput, won: boolean): number // sum + win bonus

// recipe.ts
export type PositionGroup = 'C' | 'W' | 'D'
export type Part = 'offence' | 'defence' | 'possession'
export type Ingredient =
  | 'eaOffence'
  | 'goals'
  | 'assists'
  | 'shots'
  | 'eaDefence'
  | 'takeaways'
  | 'interceptions'
  | 'blockedShots'
  | 'passesCompleted'
  | 'passPct'
  | 'giveawaysPerPuckMinute'
export type PartMix = Record<Part, number>
export interface SkillRecipe {
  key: string // 'v1-draft'; Gate 1 makes it 'v1'
  minToiSeconds: number
  cap: number
  weights: Record<Part, Partial<Record<Ingredient, number>>>
  passPct: { addCompleted: number; addAttempts: number }
  giveaways: { add: number; addPossessionSeconds: number }
  overallMix: Record<PositionGroup, PartMix>
  gameScoreMix: Record<PositionGroup, PartMix> // draft C,W .50/.25/.20; D .35/.40/.20
  gameScorePartsShare: number // draft 0.3
  priorGames: number
  halfWeightGames: number | null // null = no recency weight
  scale: { centre: number; perStep: number; min: number; max: number }
  minGames: { position: number; main: number }
  rank: { sure: number; draws: number; seed: number } // 0.8, 2000, 20261219
  minReferenceLines: number // 100
}
export const DRAFT_RECIPE: SkillRecipe
export const LEFT_OUT_OF_OVERALL: readonly {
  playerId: number
  fromMatchId: number
  toMatchId: number
}[]

// parts.ts
export interface SkaterLine extends SkaterScoreInput {
  position: string | null
  toiSeconds: number | null
  passAttempts: number
  passCompletions: number
  possession: number // seconds
  ratingOffense: number | null
  ratingDefense: number | null
  won: boolean
}
export interface Spread {
  mean: number
  sd: number
  n: number
}
export interface ReferenceGroup {
  ingredients: Record<PositionGroup, Record<Ingredient, Spread>>
  parts: Record<PositionGroup, Record<Part, Spread>> // raw parts, before the second standardising
  today: Spread // today's score, all 6s skaters, both teams
  partsMix: Spread // gameScoreMix of the parts, same lines
  blend: Spread // the blend before it is put back on today's size
}
export interface GameParts {
  position: PositionGroup
  ingredients: Record<Ingredient, number>
  offence: number
  defence: number
  possession: number
}
export function positionGroup(position: string | null): PositionGroup | null
export function buildReference(
  opponents: SkaterLine[],
  both: SkaterLine[],
  recipe: SkillRecipe,
): ReferenceGroup
export function gameParts(
  line: SkaterLine,
  ref: ReferenceGroup,
  recipe: SkillRecipe,
): GameParts | null
export function newGameScore(
  line: SkaterLine,
  parts: GameParts,
  ref: ReferenceGroup,
  recipe: SkillRecipe,
): number
```

The new game score, exactly:

```
t     = (todaySkaterScore − today.mean) / today.sd
p     = (gameScoreMix · parts) / partsMix.sd
b     = share × p + (1 − share) × t
score = today.mean + today.sd × (b − blend.mean) / blend.sd
```

`buildReference` fills `today`, `partsMix` and `blend` from `both` (both teams' counted lines). It throws `Error('reference: ...')` when a position has fewer than `minReferenceLines` opponent lines, or when any spread is 0 or not finite.

- [ ] **Step 1: Write the failing tests.** Names and what they assert:
  - `today-score.test.ts` › `todaySkaterScore`: 2 goals, 1 assist, +2, the rest 0, won → `12.65`; same line, lost → `11.65`.
  - `parts.test.ts` › `positionGroup`: the five values above, plus `null`, `'goalie'` and `''` → `null`.
  - › `gameParts is null without enough data`: one test each for `toiSeconds` null, `toiSeconds` 1199, `ratingOffense` null, `ratingDefense` null, unknown position. 1200 seconds gives a result.
  - › `the average opponent scores zero`: over the group itself, each part has mean 0 and sd 1 per position (±1e-9).
  - › `an ingredient stops at the cap`: a line with 40 goals has `ingredients.goals === 3`.
  - › `giveaways count against`: two lines equal but for giveaways; more giveaways → lower `possession`, same `offence` and `defence`.
  - › `the new score keeps today's size`: over `both`, mean and sd of `newGameScore` equal those of `todaySkaterScore` (±1e-9).
  - › `share 0 is today's score`: `gameScorePartsShare: 0` → `newGameScore` equals `todaySkaterScore` (±1e-9).
  - › `buildReference refuses`: 99 lines in one position throws; a group where every line has 0 goals throws.
  - `boundary.test.ts`: no file in `src/skill/` imports `client.js`, `queries/` or `schema/` (copy the method of `src/front-office/boundary.test.ts`).
- [ ] **Step 2: Run them, expect failure.** `pnpm --filter @eanhl/db build` → errors: the modules do not exist.
- [ ] **Step 3: Move today's formula** with its comments. `match-recap.ts` imports it from `@eanhl/db/skill`, re-exports the same names, and uses `WIN_BONUS` in `toEntry` and `computeSeasonAvgs`. The goalie code stays in the web app. No number changes.
- [ ] **Step 4: Implement** `recipe.ts`, `parts.ts` and `index.ts`.
- [ ] **Step 5: Run the checks.** `pnpm --filter @eanhl/db test`, then `pnpm --filter web test:unit` and `pnpm --filter web typecheck`. Expected: all pass, and no existing web test was edited. (On the main PC, 2 failures from the old `dist/discord/card-updates.test.js` are known and not yours; a fresh worktree does not have them.)
- [ ] **Step 6: Commit** `feat(db): skill parts and the new game score as pure rules`.

### Task 2: The Overall and shared ranks

**Files:**

- Create: `packages/db/src/skill/overall.ts`, `packages/db/src/skill/overall.test.ts`
- Modify: `packages/db/src/skill/index.ts`

**Interfaces:**

- Consumes: `SkillRecipe`, `PositionGroup` from Task 1.
- Produces:

```ts
export interface CountedGame {
  playerId: number
  matchId: number
  position: PositionGroup
  offence: number
  defence: number
  possession: number
}
export interface OverallNumbers {
  overall: number
  offence: number
  defence: number
  possession: number
} // on the 40-99 scale, 2 decimals
export interface PlayerOverall {
  playerId: number
  games: number
  main: OverallNumbers | null // null under minGames.main
  rank: number | null // shared ranks: 1, 1, 3
  positions: { position: PositionGroup; games: number; numbers: OverallNumbers | null }[]
}
/** `games` is oldest first. Sorted by main Overall; players without one last, by playerId. */
export function computeOveralls(games: readonly CountedGame[], recipe: SkillRecipe): PlayerOverall[]
```

The calculation, exactly:

```
w(game)      = 0.5 ^ (own counted games since / halfWeightGames); 1 when halfWeightGames is null
value(pos)   = Σ w·x / (Σ w + priorGames)          x = overallMix[pos] · parts, or one part alone
value(main)  = Σ games(pos)·value(pos) / Σ games(pos)   games = plain count; positions under 10 count too
shown        = clamp(centre + perStep × value, min, max)
```

Ranks: make `rank.draws` versions of each ranked player's main value. Each version redraws his games with replacement inside each position, and a game keeps its weight. Each player has his own seeded generator (mulberry32, seed from `rank.seed` and `playerId`), so adding a player does not change the others. Go down the list: a player starts a new rank when his draw is below the group's **first** player's draw in at least 80% of the pairs; else he shares the group's rank. Use unrounded, unclamped values.

- [ ] **Step 1: Write the failing tests:**
  - `an average player is 70`: 30 games of zeros → main 70.
  - `one great night barely moves it`: 60 games at 0.5 each, then one more at 3.0 → main changes by less than 1.5.
  - `15 pretend games`: 20 C games at 1.0, `halfWeightGames: null` → main = 70 + 25 × 20/35 = `84.29`.
  - `recent games count more`: 60 games at 0 then 60 at 1 is above 60 at 1 then 60 at 0; with `halfWeightGames: null` they are equal.
  - `minimums`: 19 games → `main` and `rank` null, `games` 19. 12 C and 8 W → main has a number, C has a number, W null.
  - `limits`: 400 games at 3.0 stays at or under 99; at −3.0 at or over 40.
  - `two equal players share a rank, the third gets 3`: players A and B with the same games, C clearly lower (−1.0) → ranks 1, 1, 3.
  - `same input, same ranks`: two runs deep-equal; adding a fourth player with 5 games changes no other rank.
- [ ] **Step 2: Run, expect failure.** `pnpm --filter @eanhl/db build` → `overall.ts` missing.
- [ ] **Step 3: Implement** `computeOveralls`.
- [ ] **Step 4: Run** `pnpm --filter @eanhl/db test`. Expected: pass.
- [ ] **Step 5: Commit** `feat(db): the Overall per position with shared ranks`.

### Task 3: The lab and the report (Gate 1)

**Files:**

- Create: `docs/planning/overall/lab.ts`, `docs/planning/overall/names.sql`
- Modify: `docs/planning/overall/README.md`, `.gitignore` (`docs/planning/overall/*.csv`, `docs/planning/overall/report.html`)

**Interfaces:**

- Consumes: everything from Tasks 1 and 2, imported from `packages/db/dist/skill/index.js`; `rows.csv` from `export.sql` (column names as in that file; `side`, `mid` and `t` give team, game and time).
- Produces: `node docs/planning/overall/lab.ts <rows.csv> <names.csv> [--check]` writes `report.html` next to the script. `--check` only runs the parity test.

The Lead runs both exports read-only. `names.sql` lists `player_id, gamertag, member` for our players. An opponent is shown as "Opponent W, 3 G 2 A", never by name.

- [ ] **Step 1: Parity test first (`--check`).** With the draft recipe, `halfWeightGames: null` and today's player set, the lab must give what `parts.py` and `parts2.py` print on the same `rows.csv`: each regular's Overall within 0.5, and the same star table (0%: 10% and 21% to D; 30%: 17% and 26%, 0 big nights missed). Run it before the lab exists → fails.
- [ ] **Step 2: Implement the lab** until `--check` prints `parity OK` and exits 0. If a number differs, find the reason. Do not widen the limit.
- [ ] **Step 3: Test the open choices.** The rule is fixed now, before the results are seen, because the sample is small:

  | Choice                           | Try                                                 | Rule                                                                                                                                                                     |
  | -------------------------------- | --------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
  | Half-weight                      | none, 30, 60, 120 games                             | Predict each regular's next 10 games from the games before. Keep 60 unless another has a mean error more than 2% lower                                                   |
  | Overall mix                      | draft; equal thirds; draft ±10 points between parts | Keep the draft unless another is better by 0.05 or more in **both** the link with goal difference and the odd/even rank correlation                                      |
  | Parts in game score              | 20%, 30%, 40%                                       | NHL 27 and NHL 26: no big night misses the stars and D get at least 25% of all stars in NHL 27. If more than one passes, take 30%. If none passes, stop and ask the Lead |
  | Cap, pass and giveaway constants | cap 2.5, 3, 4; constants halved and doubled         | Keep the draft unless the top order changes; report what moves                                                                                                           |

- [ ] **Step 4: Build `report.html`**, in plain English, for the operator: (a) the ranking for NHL 27 and NHL 26, with parts, positions, games and shared ranks; (b) the last 30 finished NHL 27 6s games, old stars next to new stars, changed games marked, with the goals and assists that explain each; (c) who gains and who loses stars over the season; (d) the choices table with its results; (e) what we are not sure of.
- [ ] **Step 5: Verifier.** A fresh agent recalculates the ranking and the star shares from `rows.csv` in Python, without reading `lab.ts`. The numbers must match the report.
- [ ] **Step 6: Commit** `docs(overall): recipe lab` (no CSV, no report).
- [ ] **Step 7: GATE 1.** The Lead sends the operator the report. On yes: set the approved values, `key: 'v1'`, rename `DRAFT_RECIPE` to `RECIPE_V1`, update the numbers in the design, commit, merge. On no: change the recipe and repeat Steps 3 to 5.

### Task 4: Tables and queries

**Files:**

- Create: `packages/db/migrations/0097_skill_scores.sql`, `packages/db/src/schema/skill.ts`, `packages/db/src/queries/skill.ts`, `packages/db/src/queries/__tests__/skill.test.ts`
- Modify: `packages/db/src/schema/index.ts`, `packages/db/src/queries/index.ts`

**Tables** (hand-written idempotent SQL, header and form as `0096`; rollback = drop the three tables):

- `skill_versions`: `id` serial PK; `game_title_id` FK; `recipe_key` text; `recipe` jsonb; `reference` jsonb; `is_active` boolean; `created_at`. Unique index on `game_title_id` where `is_active`. A row is never edited, only made active or not.
- `skill_game_scores`: `id` bigserial PK; `version_id` FK; `match_id` FK `ON DELETE CASCADE`; `side` text (`us`, `opp`); `player_id` FK null; `ea_player_id` text null; `position_group` text (`C`, `W`, `D`); `offence`, `defence`, `possession` double precision; `ingredients` jsonb; `game_score` double precision; `created_at`. Check: `us` has only `player_id`, `opp` has only `ea_player_id`. Unique indexes: (`version_id`, `match_id`, `player_id`) where `side = 'us'`; (`version_id`, `match_id`, `ea_player_id`) where `side = 'opp'`.
- `skill_overalls`: `version_id` FK; `game_title_id` FK; `after_match_id` FK `ON DELETE CASCADE`; `player_id` FK; `scope` text (`main`, `C`, `W`, `D`); `games` integer; `overall`, `offence`, `defence`, `possession` numeric(5,2) null; `rank` smallint null (only for `main`). PK (`version_id`, `game_title_id`, `after_match_id`, `player_id`, `scope`). Check: the four numbers are all null or all filled.

The foreign keys cascade from `matches`, so a quarantined game takes its scores away and never blocks the delete.

**Interfaces (produces).** The last argument of each is `conn: SkillDb = db`, so PGlite can run them:

```ts
export interface SkillVersion {
  id: number
  gameTitleId: number
  recipe: SkillRecipe
  reference: ReferenceGroup
}
export interface MatchSkaters {
  gameTitleId: number
  playedAt: Date
  us: (SkaterLine & { playerId: number })[]
  opp: (SkaterLine & { eaPlayerId: string })[]
}
export function getSkillVersionFor(gameTitleId: number): Promise<SkillVersion | null> // own active one, else the active one of the nearest earlier title by release_order
export function createSkillVersion(
  gameTitleId: number,
  recipe: SkillRecipe,
  reference: ReferenceGroup,
): Promise<number> // not active yet
export function activateSkillVersion(versionId: number): Promise<void> // the title's old one becomes inactive, one transaction
export function getMatchSkaters(matchId: number): Promise<MatchSkaters | null> // null for 3s, DNF or an unknown game
export interface TitleSkater {
  matchId: number
  side: 'us' | 'opp'
  playerId: number | null
  eaPlayerId: string | null
  countsInOverall: boolean
  line: SkaterLine
}
export function listTitleSkaters(gameTitleId: number): Promise<TitleSkater[]> // finished 6s games, oldest first; reads no skill table
export function replaceGameScores(
  versionId: number,
  matchId: number,
  rows: NewSkillGameScore[],
): Promise<void> // delete then insert, one transaction; also deletes this version's skill_overalls for this game and every later game of the title
export function listGamesWithoutOverall(versionId: number, gameTitleId: number): Promise<number[]> // games with score rows but no skill_overalls row, oldest first
export function listCountedGames(
  versionId: number,
  gameTitleId: number,
  untilMatchId: number,
): Promise<CountedGame[]> // same rule as countsInOverall: member, no DNF, not left out; order played_at, match id
export function insertOveralls(
  versionId: number,
  gameTitleId: number,
  afterMatchId: number,
  overalls: PlayerOverall[],
): Promise<void>
```

"Later game" means `(played_at, id)` is greater. Ratings are `numeric`, so Drizzle gives text: change them to numbers here, and keep null as null. The "counts in the Overall" rule is one SQL fragment, used by both `listTitleSkaters` and `listCountedGames`.

- [ ] **Step 1: Write the failing test** `skill.test.ts` with `.toSQL()` (the house pattern): `listCountedGames` and `listTitleSkaters` have `MEMBER_CONDITION`, `player_dnf` and the left-out games; `getMatchSkaters` asks for `game_mode = '6s'` and `result <> 'DNF'`; the delete in `replaceGameScores` is limited to one version.
- [ ] **Step 2: Run, expect failure.** `pnpm --filter @eanhl/db build`.
- [ ] **Step 3: Write** the migration, schema and queries. Use the query builder, not `db.execute` (PGlite and postgres-js return different shapes).
- [ ] **Step 4: Run** `pnpm --filter @eanhl/db test` and `node --test packages/db/dist/queries/__tests__/skill.test.js`. Expected: pass.
- [ ] **Step 5: PGlite script in the scratchpad.** Apply 0097 twice, then call every function above on two small invented titles. Show: the fallback to the earlier title; a version that is not active is never returned; a second `replaceGameScores` gives the same row count; replacing game 2 of 3 removes the overalls of games 2 and 3 and keeps game 1; deleting a match removes its rows; a guest, a DNF line and player 5 in game 3415 are not in `listCountedGames`. Put the output in the task file.
- [ ] **Step 6: Commit** `feat(db): tables and queries for skill scores (0097)`.

### Task 5: The worker

**Files:**

- Create: `apps/worker/src/skill.ts`, `apps/worker/src/skill-recompute-cli.ts`, `apps/worker/src/__tests__/skill.test.ts`
- Modify: `apps/worker/src/ingest.ts` (`persistTransform`, `runIngestionCycleSteps`, `runQuickMatchCheck`), `apps/worker/src/reprocess.ts` (after the aggregates), `apps/worker/package.json` (`skill-recompute`)

**Interfaces:**

- Consumes: the queries of Task 4; `gameParts`, `newGameScore`, `buildReference`, `computeOveralls`, `RECIPE_V1`.
- Produces:

```ts
export interface SkillDeps {
  /* the query functions used, so tests pass fakes */
}
export function storeGameSkill(
  matchId: number,
  deps?: SkillDeps,
): Promise<'stored' | 'no version' | 'not counted'>
export function updateOveralls(gameTitleId: number, deps?: SkillDeps): Promise<number> // games filled in
export function skillStep(label: string, run: () => Promise<unknown>): Promise<void> // catches and logs '[skill] <label> failed:'; never throws
```

Where they run:

- `persistTransform`: after its transaction has committed, `skillStep(() => storeGameSkill(matchRow.id))`. Not inside the transaction: a fault here must never undo a stored game. This one place covers the normal pass, the quick check and `reprocess`.
- `updateOveralls(title.id)` in a `skillStep`: after `recomputeAggregates` in the normal pass, in `afterNewGames` and in `reprocess`. All of them come before `markCycleFinished`.
- `updateOveralls` walks `listGamesWithoutOverall`, so a new game costs one calculation and a late game rebuilds everything after it.

The tool: `pnpm --filter @eanhl/worker skill-recompute --title <slug> [--new-version] [--dry-run]`. It prints the database name first (as `card-recompute` does). `--new-version` builds the comparison group from the saved games, makes a new version, stores all games and Overalls under it, and only then makes it active; last, it stores any game that came in meanwhile. Without it, the active version is calculated again. `--dry-run` calculates in memory, prints the ranking with parts, games and shared ranks, and writes nothing. `--new-version --dry-run` reads no skill table, so it also works before migration 0097. Unknown arguments stop the tool. With no version for this title or an earlier one, and no `--new-version`, it stops with a clear message.

- [ ] **Step 1: Write the failing tests** (fake `SkillDeps`, no database):
  - `stores both teams`: 6 of ours and 6 opponents with 1 short line (900 s), 1 without a rating and 1 goalie → 9 rows; every number is finite.
  - `no version`: returns `'no version'`, writes nothing.
  - `3s or DNF`: `getMatchSkaters` gives null → `'not counted'`, writes nothing.
  - `skillStep never throws`: a failing `run` resolves and logs one line.
  - `a late game`: three games without an Overall → `insertOveralls` is called three times, oldest first, each with only the games up to that game.
  - `dry run writes nothing`: no write function of the fake is called; with `--new-version` no function that reads a skill table is called.
  - `a new version goes active last`: `activateSkillVersion` is called after the last `insertOveralls` of the back-fill.
  - `new version with a small group stops`: 99 lines in a position → error; `createSkillVersion` is not called.
- [ ] **Step 2: Run, expect failure.** `pnpm --filter @eanhl/worker build`.
- [ ] **Step 3: Implement** `skill.ts`, the tool and the hooks.
- [ ] **Step 4: Run** the db build, `pnpm --filter @eanhl/worker build`, `node --test apps/worker/dist/__tests__/skill.test.js apps/worker/dist/__tests__/quick-check.test.js apps/worker/dist/__tests__/live-checks.test.js`, and worker typecheck. Expected: pass. (The worker's database suite needs Docker, which this PC does not have. Say so in the task report.)
- [ ] **Step 5: Time it.** In PGlite, load 437 invented games with 12 players and run the whole back-fill. Report the total, and the time for one new game. Limit: 2 seconds for one new game. If it is slower, lower `rank.draws` to 1000 and report the effect on the ranks.
- [ ] **Step 6: Commit** `feat(worker): store skill scores and the Overall after each game`.

### Task 6: Go live, nothing visible (Lead; Gate 2)

- [ ] **Step 1: Review and merge.** Read the full diff, re-run every check, run the migration and the queries in PGlite again.
- [ ] **Step 2: Dry run on live data, read-only.** Run the tool with `--new-version --dry-run` for `nhl26` and `nhl27` over the read-only tunnel (`default_transaction_read_only=on`). The NHL 27 ranking must match the approved report; more games since then may move it a little, so compare on the same last game.
- [ ] **Step 3: GATE 2.** Ask for the OK. Name each action: the backup, migration 0097 on the live database, the `worker` deploy, the back-fill of NHL 26 and NHL 27.
- [ ] **Step 4: Go live, not during a game night.** Manual dump → 0097 with `ROLLBACK`, then for real → rollback tag → build and start `worker` only → `skill-recompute --title nhl26 --new-version`, then the same for `nhl27`, in the new worker image.
- [ ] **Step 5: Verifier.** A fresh agent compares, read-only: rows per game against counted lines; 20 random stored lines against `parts.py`; the live ranking against the report; no null or `NaN` where a number must be; a second back-fill changes nothing.
- [ ] **Step 6: After the next game night:** a score row and an Overall exist for each 6s game, the Discord post was not later than before, and there is no `[skill]` error in the log.
- [ ] **Step 7:** Update the board, the operator's page, the handoff and the journal.

Going back: start the rollback image. The tables can stay, because nothing reads them.

## Later plans

Each gets its own plan after the step before it is live, because the mock-up pick and the report can change it.

- **Step 3, pages (Web).** Looks are picked: B on the player page, E on the Stats page, card A1 and K3. Also the up or down arrow (read from the saved copies in `skill_overalls`: newest against the one 10 counted games earlier, same version; no new storage) and a "How it works" page, whose numbers come from the active recipe, not typed by hand. New read queries for the newest Overall per title. It shows "12 of 20 games" from `games`, a shared rank, and one line that says why, from `ingredients`.
- **Step 4, the switch (Web, Discord, news).** A switch date. `starsForMatch` and `buildAllTeamScores` take the stored scores, so the game page (`games/[id]/page.tsx`), the Discord post (`load-game-result.ts`) and the news sheet (`load-facts.ts`) change together. The breakdown shows the parts. `getSeasonPlayerMatchStats` returns the stored scores, so "vs season average" compares new with new. Two traps found while planning: game pages are cached for good (`revalidate = false`), so a page opened before its scores exist must be refreshed; and reporters must still never quote the game score.
- **Step 5, contribution wheel.** New name or new parts: the operator picks.
- **Step 6, engine data.** A new recipe key, run as an inactive version next to the active one.
- **A new title (NHL 28).** It uses NHL 27's group by itself. At 100 opponent lines per position, someone runs `skill-recompute --title nhl28 --new-version`, on purpose, with the operator's OK.

## Choices made here (tell the Lead if one is wrong)

1. The score is stored just after the game's own transaction, not in it. A fault in the new code then cannot lose a game. The Discord post still waits, because it only goes out when the whole pass is finished.
2. The comparison group is saved inside the version row, together with the recipe. One number (the version) explains every score.
3. Shared ranks count like a golf table: 1, 1, 3.
4. Under the minimum games, the number is not stored at all, so no page can show it by mistake.
5. The report shows opponents by position and stats, not by name.
