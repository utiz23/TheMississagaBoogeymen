# Overall Section on the Player Page Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or
> superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A tabbed Overall section on the player page (Overview, Breakdown, Positions, Form, Compare, Team) with point
drop-downs, fed by a profile the worker writes after each game.

**Architecture:** Pure rules in `packages/db/src/skill/profile.ts` turn the stored game scores and the title's skater lines
into one `SkillProfileDetail` per player. The worker writes them to a new table `skill_profiles` (migration 0098) right
after it saves the Overalls; the back-fill tool fills them. The web page reads one title's profiles in one query and
renders a client component with tabs. No skill work happens when the page opens.

**Tech Stack:** TypeScript strict, Drizzle ORM + PostgreSQL 16 (hand-written idempotent migration), Node worker, Next.js
15 App Router (Server Component page, one Client Component section), `node --test`, Lucide icons.

**Spec:** `docs/superpowers/specs/2026-12-21-overall-player-section-design.md` (approved by the operator 2026-12-21).
Parent: `docs/superpowers/specs/2026-12-19-overall-and-game-score-design.md`. Mock-up with real numbers (git-ignored,
private data, Lead only): `_local/design-mockups/2026-12-21-overall-section-v10.html`.

## Global Constraints

- Recipe version 1 is locked: nothing in `RECIPE_V1`, `parts.ts`, `overall.ts` or `today-score.ts` changes behaviour.
- Project rule: aggregates are precomputed by the worker; the page never computes skill numbers on read.
- Migrations 0046+ are hand-written idempotent SQL applied with psql; the Drizzle journal stays frozen at 0045.
- A skill failure never stops ingestion, the game save or the Discord post (`skillStep` pattern).
- Plain values: no added passes or seconds. Counts per 60 = totals over total minutes, for player and opponents alike.
  Pass % = completed / attempts. Giveaways per puck minute = giveaways / (possession seconds / 60). EA ratings = average
  per game. A zero denominator gives `null`, shown as "–".
- Opponent plain averages: opponent lines of the title that `gameParts` can score, per position group, mixed by the
  player's share of counted games per position.
- "Counted" = the games `listSkillCountedGames` counts (members, no DNF, not left out, 6s, 20 minutes or more).
- Form from 40 counted games (last 20 + an Overall before them). Arrow from 30 (Overall 10 counted games ago, whole
  number). "Steady" = within 8% of the season.
- Dates in America/Edmonton (the worker container runs UTC).
- Guests never appear. Compare and Team list the players the Overall ranks in that title.
- Tab icons (Lucide): Overview `gauge`, Breakdown `chart-no-axes-column`, Positions `map-pinned`, Form `activity`,
  Compare `arrow-left-right`, Team `users`; parts `target`, `shield`, `repeat-2`; `trophy`, `circle-help`,
  `chevron-down`, `chevron-up`.
- Position colours: `var(--pos-w)`, `var(--pos-c)`, `var(--pos-d)` (`apps/web/src/lib/position-colors.ts`).
- Copy is plain English, short; no summary sentences, no text tags (operator: "too noisy", "too AI").
- After changing `packages/db/src/`, run `pnpm --filter @eanhl/db build` before typechecking a consumer.
- The `@eanhl/db` test script misses `dist/queries/__tests__/*`: run those files by name.

## Review Focus

1. A player whose games are almost all at one position, with 1-9 games at another: the points must still add up and the
   short position must not dominate (Task 1, test `points add up for a one-game position`).
2. A zero denominator (no pass attempts in the last 20, no puck time): `null`, never `NaN` or `Infinity` in the stored
   JSON (Task 1, test `zero denominators give null`; Task 2 `replaceProfiles` refuses non-finite numbers).
3. A part clamped at 99 or 40: the drop-down still adds up to the shown number (Task 1, test `clamped part adds up`).
4. Compare when the player is unranked, or is the only ranked player: no Compare tab, no crash (Task 4, test
   `defaultCompareTarget edge cases`).
5. A title with no opponent lines at a position the player played: the average uses the positions that have lines,
   shares renormalised; no position at all gives `null` averages (Task 1, test `missing opponent position`).

---

## Part 1: worker and table (branch `work/skill-profiles`)

### Task 1: The profile rules

**Files:**

- Create: `packages/db/src/skill/profile.ts`
- Modify: `packages/db/src/skill/index.ts` (one export line)
- Test: `packages/db/src/skill/profile.test.ts`

**Interfaces:**

- Consumes: `CountedGame`, `computeOveralls`, `OverallNumbers` (`overall.ts`); `gameParts`, `positionGroup`,
  `ReferenceGroup`, `SkaterLine` (`parts.ts`); `Ingredient`, `Part`, `PositionGroup`, `SkillRecipe` (`recipe.ts`).
- Produces (exported from `@eanhl/db/skill`):

```ts
export const FORM_GAMES = 20
export const FORM_MIN_GAMES = 40
export const ARROW_GAMES = 10
export const ARROW_MIN_GAMES = 30
export type FormStat =
  | 'goals'
  | 'assists'
  | 'shots'
  | 'takeaways'
  | 'interceptions'
  | 'passesCompleted'
  | 'passPct'
  | 'giveawaysPerPuckMinute'
export interface ProfileGame extends CountedGame {
  playedAt: Date
  /** The capped steps stored in skill_game_scores.ingredients. */
  ingredients: Record<Ingredient, number>
}
export interface ProfileLine {
  matchId: number
  side: 'us' | 'opp'
  playerId: number | null
  line: SkaterLine
}
export interface PointsRow {
  /** An ingredient, a part (Overall drop-down), or 'other' (the remainder row). */
  key: Ingredient | Part | 'other'
  /** Recipe weight (0.35) or the player's share of a part (0.42); null for 'other'. */
  weight: number | null
  points: number
}
export interface SkillProfileDetail {
  overall: OverallNumbers | null
  rank: number | null
  /** Players with a main Overall in the title ("of 7"). */
  rankedPlayers: number
  positions: { position: PositionGroup; games: number; overall: number | null }[]
  stats: Record<Ingredient, { mine: number | null; average: number | null }>
  /** null under recipe.minGames.main. */
  points: Record<Part | 'overall', PointsRow[]> | null
  form: {
    from: string // 'YYYY-MM-DD', America/Edmonton
    to: string
    before: OverallNumbers
    positions: Record<PositionGroup, number>
    season: Record<FormStat, number | null>
    last: Record<FormStat, number | null>
  } | null
  /** Whole-number Overall 10 counted games ago, or null. */
  arrowFrom: number | null
}
export interface PlayerProfile {
  playerId: number
  games: number
  detail: SkillProfileDetail
}
export function buildProfiles(input: {
  recipe: SkillRecipe
  reference: ReferenceGroup
  /** All counted games of the title, all players, oldest first (as listSkillCountedGames orders them). */
  games: readonly ProfileGame[]
  /** All skater lines of the title, both sides. */
  lines: readonly ProfileLine[]
}): PlayerProfile[]
export function fitPoints(plain: PointsRow[], target: number): PointsRow[]
export function edmontonDate(d: Date): string
```

The points, exactly as the Overall weights games (`overall.ts`: `mainValue` mixes positions by plain game counts,
`average` divides by the weights plus `priorGames`). For a player with N counted games, n_p at position p, game weights
w_g (1 with `halfWeightGames: null`; otherwise the same `0.5 ** (ago / halfWeightGames)` as `prepare`):

```
c_g          = (n_p / N) * w_g / (sum of w at p + recipe.priorGames)
part point_i = 25 * sum_g c_g * recipeWeight_i * step_i,g / reference.parts[p_g][part].sd
overall pt_q = 25 * sum_g c_g * overallMix[p_g][q] * part_q,g          (q = offence, defence, possession)
share_q      = sum_p (n_p / N) * overallMix[p][q]
```

The plain rows add up to the unclamped value minus 70, minus the small comparison-group mean term. `fitPoints(rows,
target)` with `target = shown number - 70`: when the plain sum S has the same sign as `target` and `|S| >= 2`, it scales
every row by `target / S`; otherwise it keeps the rows and appends `{ key: 'other', weight: null, points: target - S }`.
Points are rounded to 1 decimal after fitting; the shown total is the whole number.

- [ ] **Step 1: Write the failing tests** in `profile.test.ts`, on a synthetic title built like `parts.test.ts` builds
      one (opponent lines per position, our lines for three players). Tests and assertions:
  - `points add up`: for every part and the Overall of every ranked player,
    `Math.abs(sum(points) - (shown - 70)) < 0.05 + rows * 0.05` where `shown` is `detail.overall[part]`.
  - `points add up for a one-game position`: a player with 30 W games and 1 D game: same assertion, and the D game's
    share of each point is below its 1/31 game share times 2.
  - `clamped part adds up`: a player whose possession steps are all at `+recipe.cap`: `detail.overall.possession === 99`
    and the possession rows add up to 29.
  - `fitPoints scales or adds other`: `fitPoints([{key:'goals',weight:.25,points:4},{key:'shots',weight:.15,points:6}], 12)`
    gives 4.8 and 7.2; `fitPoints([...same], -3)` keeps 4 and 6 and adds `other` = -13; `fitPoints([{..., points: 1}], 5)`
    (|S| < 2) adds `other` = 4.
  - `plain stats`: a player with two counted games (goals 1 and 2, TOI 3600 and 1800) has `stats.goals.mine === 2`
    (3 goals / 1.5 h); pass % = completed / attempts with no added passes; EA offence = mean of the two ratings.
  - `opponent average mixed by position`: a player with 3 W and 1 D games: `stats.goals.average` equals
    `0.75 * W average + 0.25 * D average`, each a total over minutes.
  - `missing opponent position`: no opponent D lines: the average equals the W average; no opponent lines at all: `null`.
  - `zero denominators give null`: a player whose last 20 games have 0 pass attempts: `form.last.passPct === null`;
    a walk over `detail` finds only finite numbers or `null` (a `NaN` would turn into `null` silently in JSON).
  - `form`: a player with 45 counted games: `form.before` equals `computeOveralls(games up to his 26th game's
predecessor in the team order)` main numbers; `form.positions` counts his last 20; `form.from`/`to` are the Edmonton
    dates of the first and last of those 20 (use a game at 03:00 UTC to prove the date shift). 39 games: `form === null`.
  - `arrow`: 30 games: `arrowFrom === Math.round(main overall after his 20th game)`; 29 games: `null`.
  - `rank fields`: `rank` and `rankedPlayers` match `computeOveralls(all games, recipe)`; a player under 20 games has
    `overall: null`, `points: null`, his `positions` and `stats` filled.
- [ ] **Step 2: Run them to see them fail**
      Run: `pnpm --filter @eanhl/db build; node --test packages/db/dist/skill/profile.test.js`
      Expected: FAIL (`buildProfiles` not exported).
- [ ] **Step 3: Implement `buildProfiles`, `fitPoints`, `edmontonDate` in `profile.ts`**. Use `gameParts(line,
    reference, recipe) !== null` as "an opponent line that counts". Player plain stats come from his `us` lines whose
      `(matchId, playerId)` is in his counted games. Run `computeOveralls` for the current numbers with the recipe as is
      (same ranks as stored); for `form.before` and `arrowFrom` use a copy with `rank.draws: 1` (main numbers do not
      depend on draws). This equals the saved `skill_overalls` row the spec names; computing it here keeps the rules pure
      and needs no history query. `edmontonDate` = `Intl.DateTimeFormat('en-CA', { timeZone: 'America/Edmonton' })`.
- [ ] **Step 4: Run the tests and see them pass**
      Run: `pnpm --filter @eanhl/db build && node --test packages/db/dist/skill/profile.test.js && pnpm --filter @eanhl/db test`
      Expected: all pass, the existing skill tests unchanged.
- [ ] **Step 5: Commit** `feat(db): profile rules for the Overall section`

### Task 2: Table `skill_profiles` and its queries

**Files:**

- Create: `packages/db/migrations/0098_skill_profiles.sql`
- Modify: `packages/db/src/schema/skill.ts`, `packages/db/src/queries/skill.ts`
- Test: `packages/db/src/queries/__tests__/skill.test.ts`

**Interfaces:**

- Consumes: `PlayerProfile`, `ProfileGame`, `SkillProfileDetail` (Task 1); `getSkillVersionFor`, `countsInOverallSql`,
  `countedGamesQuery` conditions, `mustBeFinite` (existing in `queries/skill.ts`).
- Produces (exported from `@eanhl/db/queries`):

```ts
export function profileGamesQuery(conn: SkillDb, versionId: number, gameTitleId: number) // for toSQL tests
export async function listProfileGames(
  versionId: number,
  gameTitleId: number,
  conn?: SkillDb,
): Promise<ProfileGame[]>
export async function countProfiles(
  versionId: number,
  gameTitleId: number,
  conn?: SkillDb,
): Promise<number>
export async function replaceProfiles(
  versionId: number,
  gameTitleId: number,
  afterMatchId: number,
  profiles: readonly PlayerProfile[],
  conn?: SkillDb,
): Promise<void>
export interface TitleProfile {
  playerId: number
  gamertag: string
  games: number
  detail: SkillProfileDetail
}
export async function getTitleProfiles(gameTitleId: number, conn?: SkillDb): Promise<TitleProfile[]>
```

Table (`skill_profiles`): `version_id integer NOT NULL REFERENCES skill_versions(id) ON DELETE CASCADE`,
`game_title_id integer NOT NULL REFERENCES game_titles(id)`, `player_id integer NOT NULL REFERENCES players(id) ON DELETE
CASCADE`, `after_match_id bigint NOT NULL REFERENCES matches(id) ON DELETE CASCADE`, `games integer NOT NULL`,
`detail jsonb NOT NULL`, `updated_at timestamptz NOT NULL DEFAULT now()`, primary key `(version_id, game_title_id,
player_id)`, index on `after_match_id` (cascade). Header, apply and rollback text in the form of 0097 (no GRANT: 0094
default privileges; apply as `eanhl`; deploy order: migration, then worker, then `skill-recompute`).

- [ ] **Step 1: Write the failing tests** (`toSQL()` checks, the memory rule on unqualified columns):
  - `profileGamesQuery` selects `skill_game_scores.ingredients` and `matches.played_at`, has the same `where` conditions
    as `countedGamesQuery` without the `until` condition, and orders by `played_at, matches.id, player_id`.
  - `replaceProfiles` throws `/not finite/` for a profile whose `detail.overall.overall` is `NaN` and writes nothing
    (fake connection that records calls).
  - `getTitleProfiles` query filters `skill_profiles.version_id` and `game_title_id` with qualified column names.
- [ ] **Step 2: Run them to see them fail**
      Run: `pnpm --filter @eanhl/db build; node --test packages/db/dist/queries/__tests__/skill.test.js`
      Expected: FAIL (functions missing).
- [ ] **Step 3: Write the migration, the Drizzle table `skillProfiles` and the five functions.** `replaceProfiles` runs
      one transaction: delete every row of `(version_id, game_title_id)`, insert the new ones in chunks of 500; it checks
      every number in `detail` with `mustBeFinite` first (walk the object). `getTitleProfiles` resolves the version with
      `getSkillVersionFor(gameTitleId)`, returns `[]` when there is none, joins `players` for the gamertag.
- [ ] **Step 4: Run the tests and see them pass**
      Run: `pnpm --filter @eanhl/db build && node --test packages/db/dist/queries/__tests__/skill.test.js && pnpm --filter @eanhl/db typecheck`
      Expected: PASS.
- [ ] **Step 5: Commit** `feat(db): skill_profiles table (0098) and its queries`

### Task 3: The worker writes the profiles

**Files:**

- Modify: `apps/worker/src/skill.ts`, `apps/worker/src/skill-recompute-cli.ts`
- Test: `apps/worker/src/__tests__/skill.test.ts`

**Interfaces:**

- Consumes: `buildProfiles` (Task 1); `listProfileGames`, `countProfiles`, `replaceProfiles` (Task 2); existing
  `listTitleSkaters`, `skillStep`, `SkillDeps`.
- Produces:

```ts
// SkillDeps gains:
listProfileGames(versionId: number, gameTitleId: number): Promise<ProfileGame[]>
countProfiles(versionId: number, gameTitleId: number): Promise<number>
replaceProfiles(versionId: number, gameTitleId: number, afterMatchId: number, profiles: readonly PlayerProfile[]): Promise<void>
/** Writes every profile of the title from the stored scores. Returns the number written. */
export async function updateProfiles(version: SkillVersion, gameTitleId: number, deps?: SkillDeps): Promise<number>
// RecomputeResult gains: profiles: number
```

`updateProfiles`: games = `listProfileGames`; no games → `replaceProfiles(..., [])` is not called, return 0; lines =
`listTitleSkaters(gameTitleId)` mapped to `ProfileLine`; `afterMatchId` = the last game's `matchId`.
`updateOveralls` calls it through `skillStep('profiles', ...)` when it filled at least one game or `countProfiles` is 0.
`skill-recompute`: after the Overalls are saved, `updateProfiles` and print `profiles: N`; on `--dry-run` build them in
memory, write nothing, and print per ranked player one line per part: `Stick Menace offence +8.7 goals ...`.

- [ ] **Step 1: Write the failing tests** (fake `SkillDeps`, as the existing tests do):
  - `updateOveralls writes profiles after a new game`: one game filled → `replaceProfiles` called once with the version,
    the title, the last counted game id and one profile per player with counted games.
  - `updateOveralls skips profiles when nothing changed`: 0 filled and `countProfiles` 5 → not called; 0 filled and 0 →
    called (first run after the deploy).
  - `a profile failure does not fail the Overalls`: `replaceProfiles` throws → `updateOveralls` still resolves with the
    filled count, and the error is logged with the label `profiles`.
  - `recompute dry run writes no profiles`: `replaceProfiles` never called; the result has `profiles` > 0.
- [ ] **Step 2: Run them to see them fail**
      Run: `pnpm --filter @eanhl/db build && pnpm --filter @eanhl/worker build && node --test apps/worker/dist/__tests__/skill.test.js`
      Expected: FAIL.
- [ ] **Step 3: Implement** the deps, `updateProfiles`, the hook in `updateOveralls`, the tool output.
- [ ] **Step 4: Run the checks**
      Run: the Step 2 command, then `pnpm --filter @eanhl/worker typecheck`, `pnpm --filter web typecheck`,
      `pnpm --filter @eanhl/discord typecheck`, prettier on the changed files.
      Expected: PASS, no type errors.
- [ ] **Step 5: Commit** `feat(worker): write the Overall profiles after each game`
- [ ] **Step 6 (Lead, not the task agent): real-data check.** With the read-only tunnel (HANDOFF recipe), run
      `node apps/worker/dist/skill-recompute-cli.js --title nhl27 --dry-run` once 0097 is live (it needs a version; before
      that, use `--new-version --dry-run`). Compare with `_local/design-mockups/bd.json` and `form.json`: totals exact
      (part − 70), each row within 1.0 point (the mock-up used an approximate weighting), Form numbers equal to 2
      decimals. Then the operator's OK for: backup, 0098, worker deploy, `skill-recompute --title nhl26` and `nhl27`.

## Part 2: the section (branch `work/overall-section`, after Part 1 is live)

### Task 4: Section model

**Files:**

- Create: `apps/web/src/lib/overall/section-model.ts`
- Test: `apps/web/src/lib/overall/section-model.test.ts`

**Interfaces:**

- Consumes: `TitleProfile` (`@eanhl/db/queries`, `import type` only: the queries module opens the database on import),
  `PointsRow`, `FormStat`, `Ingredient` (`@eanhl/db/skill`).
- Produces:

```ts
export const INGREDIENT_LABELS: Record<Ingredient, string> // "EA's offence rating", "Goals", ... "Fewer giveaways"
export const FORM_STAT_LABELS: Record<FormStat, string> // "Giveaways per puck min" for giveawaysPerPuckMinute
export const LOWER_IS_BETTER: ReadonlySet<Ingredient | FormStat> // giveawaysPerPuckMinute
export function defaultCompareTarget(
  profiles: readonly TitleProfile[],
  playerId: number,
): number | null
export function leader(
  a: number | null,
  b: number | null,
  digits: number,
  lowerIsBetter: boolean,
): 'a' | 'b' | 'tie' | null
export function formChange(
  season: number | null,
  last: number | null,
  lowerIsBetter: boolean,
): { kind: 'better' | 'worse' | 'steady'; percent: number | null } | null
export function arrowOf(nowOverall: number | null, arrowFrom: number | null): number | null
export function trianglePoints(
  values: readonly [number, number, number],
  size: number,
): [number, number][]
export function rankLabel(rank: number, profiles: readonly TitleProfile[]): string // "1ST · SHARED", "3RD"
export function leadCount(rows: readonly ('a' | 'b' | 'tie' | null)[]): { a: number; b: number }
```

- [ ] **Step 1: Write the failing tests:**
  - `defaultCompareTarget`: ranked by overall desc then playerId; player 3rd → the 2nd; the 1st → the 2nd; unranked
    player → `null`; only one ranked player → `null`.
  - `leader`: `leader(87.0, 86.5, 0, false) === 'tie'` (both show 87); `leader(1.23, 1.53, 2, true) === 'a'`;
    `leader(null, 2, 2, false) === null`.
  - `formChange`: `(0.70, 1.45, false)` → better, 107; `(1.28, 1.47, true)` → worse, 15; `(3.05, 3.23, false)` →
    steady; `(0, 1, false)` → better, `null`; `(null, 1, false)` → `null`.
  - `arrowOf`: `(86.98, 85) === 2`; `(85.4, 85) === null`; `(87, null) === null`.
  - `trianglePoints([99, 70, 40], 200)`: first point is the top corner at radius `0.40 * 200`; the third is the centre;
    values below 40 or above 99 are clamped.
  - `rankLabel(1, profiles with two rank-1 players) === '1ST · SHARED'`; `rankLabel(3, ...) === '3RD'`.
- [ ] **Step 2: Run them to see them fail**
      Run: `cd apps/web && node --test src/lib/overall/section-model.test.ts`
      Expected: FAIL.
- [ ] **Step 3: Implement `section-model.ts`.** Triangle: centre `(size/2, size*0.56)`, radius `size*0.40`, angles
      −90° (Offence), 150° (Defence), 30° (Possession), value 40 at the centre and 99 at the corner.
- [ ] **Step 4: Run the tests and see them pass** (Step 2 command). Expected: PASS.
- [ ] **Step 5: Commit** `feat(web): Overall section model`

### Task 5: The section and the page

**Files:**

- Create in `apps/web/src/components/roster/overall/`: `overall-section.tsx` (`'use client'`, tab state, the header and
  footer, the one-box states), `overview-tab.tsx`, `breakdown-tab.tsx`, `positions-tab.tsx`, `form-tab.tsx`,
  `compare-tab.tsx`, `team-tab.tsx`, `triangle.tsx`, `points-drop.tsx`, `overall.css`
- Modify: `apps/web/src/app/roster/[id]/page.tsx` (load, rail entry, sheet)

**Interfaces:**

- Consumes: Task 4's model; `getTitleProfiles` (Task 2); `PlayerLink` (`@/components/ui/player-link`); position
  colours; `lucide-react`.
- Produces: `export function OverallSection(props: { playerId: number; titleName: string; profiles: TitleProfile[] })`.

Page: load `getTitleProfiles(focalEaRow.gameTitleId)` only when `selectedRole === 'skater'` and `focalEaRow` exists,
inside `try/catch` like `getPlayerPartners` (a failure hides the sheet). `showOverall` = the list has a row for this
player. Rail entry `{ id: 'sheet-overall', code: 'OVR', title: 'Overall' }` and the sheet
`<div id="sheet-overall" className="scroll-mt-24">` both directly before Club Stats.

Behaviour, all from the spec's "The section", "Drop-downs" and "States":

- Under `recipe.minGames.main` (profile `overall === null`): one box "12 counted games. The Overall starts at 20.", no
  tabs. Header right side: `${titleName} · ${games} games`. Footer link "How it works" hidden until that page exists
  (render nothing).
- Tabs are buttons with `role="tab"`/`aria-selected`; the Compare tab is not rendered when `defaultCompareTarget` is
  `null`; Form shows its one-line box when `form === null` ("36 counted games. Recent form starts at 40.").
- Drop-downs: Overview part rows and "How 87 is made"; Breakdown "Points behind 88" per box; Compare part rows with both
  players' rows side by side. Each shows its `PointsRow[]` (label from `INGREDIENT_LABELS`, part names, or "Other:
  position mix and the pull toward 70"), the weight as a whole percent, a bar from the middle, the points to 1 decimal,
  and "70 average +18 = 88" with whole numbers.
- Compare picker: a `<select>` of the other ranked players, default `defaultCompareTarget`; changing it does not reload.
- Phone (below 640 px): tabs scroll sideways; Overview, Breakdown, Positions boxes stack; Compare header boxes stack with
  the triangle between them; each Compare row puts its label on its own line above the two bars.

- [ ] **Step 1: Build the components and wire the page** to the behaviour above, matching the mock-up's look (the Lead
      shares screenshots of `_local/design-mockups/2026-12-21-overall-section-v10.html` in the task file; the agent does
      not open `_local/`).
- [ ] **Step 2: Run the checks**
      Run: `pnpm --filter @eanhl/db build && pnpm --filter web typecheck && cd apps/web && node --test "src/**/*.test.ts"`,
      eslint on the new files only (repo lint is red for old reasons), prettier on the changed files.
      Expected: PASS. Do not run `pnpm --filter web build` while a dev server is up (shared `.next`).
- [ ] **Step 3: Commit** `feat(web): the Overall section on the player page`
- [ ] **Step 4 (Lead): preview** with `next dev` on the live database through the read-only tunnel. Playwright
      screenshots at 1440 px and 390 px of each tab for a player with 150+ games (Silky), one with 30-39 (no Form), and a
      guest-free Compare; every drop-down total equals its number. The operator looks, then gives the OK to deploy `web`.

## Execution

Workflow v2: Part 1 is one task agent on `work/skill-profiles` (Tasks 1-3; lane Database + Worker; risk high: a new
migration and code inside the ingestion pass). Part 2 is one task agent on `work/overall-section` (Tasks 4-5; lane Web),
started after Part 1 is live. A Verifier checks Part 1's numbers (Step 6) before the merge.
