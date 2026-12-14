# Games Page Club Insights Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Replace the games page's 2-line `TrendBullets` with a grouped Club / Hot / Cold insight list (one real number, an arrow and a tone dot per line, click for a last-10 detail panel).

**Architecture:** Two read-only queries in `@eanhl/db` return per-game rows (member skaters and club matches) for one title and mode. A pure, tested rules module turns those rows into at most 2 club, 2 hot and 2 cold lines. A Server Component renders them as `<details>` rows where `TrendBullets` sits today. Nothing is stored. The work is web only.

**Tech Stack:** TypeScript (strict), Drizzle `sql` templates, Next.js 15 App Router Server Components, Tailwind 4 site tokens, `node:test`.

**Spec:** `docs/superpowers/specs/2026-12-13-games-club-insights-design.md` (approved 2026-12-13). Mockup: `.superpowers/brainstorm/795640-1797218756/content/insights-layouts-v2.html`, layout A.

## Global Constraints

- Data set: the page's game title; `result <> 'DNF'`; skater rows only (`not is_goalie`); mode 6s unless the page filter is `3s` (→ 3s); filter `dev` → no insights. The result and opponent filters do not apply to the insights.
- Players: `MEMBER_CONDITION` from `club-members.ts` **and** `p.ai_goalie_side is null`; at least `INSIGHT_MIN_GAMES = 10` season games in the mode.
- Window: the player's own last `INSIGHT_WINDOW = 10` games; season = all his games in the title and mode, window included. The club window = the club's last 10 games in the mode.
- Player clear move: `|last10 − season| / season ≥ 0.40` AND `|last10 − season| ≥ floor`. Floors per game: goals 0.2, assists 0.3, points 0.4, shots 1.0, hits 1.5, takeawaysInt 1.0, giveaways 1.5. plusMinus has no ratio test: `|diff| ≥ 1.0`. A season value of 0 never passes the ratio test.
- Good for the club = up, except giveaways (up = bad).
- One line per player (largest relative change; plusMinus ranks by |diff| ÷ 1.0 against the others' ratios). At most 2 hot and 2 cold.
- Club candidates: win % move ≥ 15 points; goal share and shot share move ≥ 5 points; PP% move ≥ 8 points with ≥ 10 PP chances in the window; hits for per game move ≥ 20%. At most 2 club lines, the biggest normalized move first (move ÷ its threshold).
- Goal share fell by ≥ 5 points while shot share moved by < 5 points → that club line's headline is "Outshooting, not outscoring".
- Names = gamertag. Copy: plain and short, mild ribbing, never an insult beyond the mockup's tone. No AI, no stored rows, no invented numbers.
- Commits follow CLAUDE.md (focused, `feat(web)` / `feat(db)` / `test`), each ending with `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.

## Review Focus

- A player with exactly 10 games: the window and the season are the same games, so no move and no line. Tested in Task 2.
- A season value of 0 (for example a D-man's goals): no division by zero and no line from the ratio. Tested in Task 2.
- A 3s filter on a title with few 3s games: club lines need ≥ 10 club games, else none; the section is hidden when all groups are empty. Tested in Task 2 (club) and Task 3 (render nothing).
- Negative plus/minus seasons (season −0.5, last 10 −1.6): the direction and dot must say cold, with no ratio on a negative base. Tested in Task 2.
- The insights read fails (database error): the games page still renders, without the section. Handled in Task 3 by a try/catch around the insights fetch, and checked in the preview step.

---

### Task 1: Insight queries in `@eanhl/db`

**Files:**

- Create: `packages/db/src/queries/games-insights.ts`
- Modify: `packages/db/src/queries/index.ts` (add `export * from './games-insights.js'`)
- Test: `packages/db/src/queries/__tests__/games-insights.test.ts`

**Interfaces:**

- Produces:
  - `type InsightMode = '6s' | '3s'`
  - `interface InsightPlayerGame { playerId: number; name: string; matchId: number; playedAt: string; opponentName: string; goals: number; assists: number; shots: number; hits: number; takeawaysInt: number; giveaways: number; plusMinus: number }` (`takeawaysInt` = takeaways + interceptions)
  - `interface InsightClubGame { matchId: number; playedAt: string; opponentName: string; result: 'WIN' | 'LOSS' | 'OTL'; scoreFor: number; scoreAgainst: number; shotsFor: number; shotsAgainst: number; hitsFor: number; ppGoals: number; ppOpportunities: number }`
  - `insightPlayerGamesQuery(args: { gameTitleId: number; gameMode: InsightMode }): SQL` and `listInsightPlayerGames(args): Promise<InsightPlayerGame[]>`
  - `insightClubGamesQuery(args: { gameTitleId: number; gameMode: InsightMode }): SQL` and `listInsightClubGames(args): Promise<InsightClubGame[]>`
  - Both lists are ordered oldest first (`played_at, id`).

- [ ] **Step 1: Write the failing test.** Follow `__tests__/chemistry-lines.test.ts`: set a placeholder `DATABASE_URL`, dynamic import, render with `new PgDialect().sqlToQuery(...)`. Assertions:
  - The player SQL contains `m.result <> 'DNF'`, `not s.is_goalie`, `p.ai_goalie_side is null`, the `MEMBER_CONDITION` text (`ea_member_season_stats`), `m.game_title_id = $` and `m.game_mode = $`, and `order by m.played_at, m.id`. The params include the title id and `'6s'`.
  - The club SQL contains `m.result <> 'DNF'`, `m.game_mode = $` and `order by m.played_at, m.id`.
  - Every column in both SQL texts is qualified (`m.`, `s.`, `p.`). Regex: no bare `result`, `game_mode` or `played_at` without an alias prefix. This guards against the Drizzle unqualified-column trap.
  - A row mapper test: string numbers from postgres (`'3'`) become numbers, and `takeawaysInt` = takeaways + interceptions.
- [ ] **Step 2: Run it and see it fail.** `pnpm --filter @eanhl/db build && node --test packages/db/dist/queries/__tests__/games-insights.test.js` → FAIL (module not found).
- [ ] **Step 3: Implement** both queries with raw `sql` templates and aliases `m` (matches), `s` (player_match_stats), `p` (players). The player query joins `matches m → player_match_stats s → players p`. The club query reads `matches m` only: `shots_for`, `shots_against`, `hits_for`, `pp_goals`, `pp_opportunities`, `score_for`, `score_against`, `opponent_name`. Export row mappers (`insightPlayerGameFromRow`, `insightClubGameFromRow`) for the test.
- [ ] **Step 4: Run it and see it pass.** Same command → PASS. Also `pnpm --filter @eanhl/db typecheck` → no errors.
- [ ] **Step 5: Commit** `feat(db): insight queries for the games page (member skater games, club games)`.

### Task 2: Pure insight rules

**Files:**

- Create: `apps/web/src/lib/games/insights.ts`
- Test: `apps/web/src/lib/games/insights.test.ts`

**Interfaces:**

- Consumes: `InsightPlayerGame` and `InsightClubGame` from `@eanhl/db/queries` (types only; this module never imports the db client).
- Produces:
  - `insightModeOf(filter: string | null): '6s' | '3s' | null` (`null`, `'6s'` and `'finals'` → `'6s'`; `'3s'` → `'3s'`; `'dev'` → `null`)
  - `type Tone = 'good' | 'bad' | 'neutral'`, `type Direction = 'up' | 'down'`
  - `interface InsightLine { key: string; group: 'club' | 'hot' | 'cold'; headline: string; metricLabel: string; value: string; direction: Direction; tone: Tone; seasonText: string; detail: InsightDetail }`
  - `interface InsightDetail { summary: string; bars: { label: string; value: number; over: boolean }[]; seasonValue: number; facts: { label: string; value: string }[] }` (bars oldest → newest; `over` = the game beat the season value in the good direction)
  - `interface Insights { club: InsightLine[]; hot: InsightLine[]; cold: InsightLine[] }`
  - `buildInsights(input: { players: readonly InsightPlayerGame[]; club: readonly InsightClubGame[] }): Insights`
  - Exported constants: `INSIGHT_WINDOW = 10`, `INSIGHT_MIN_GAMES = 10`, `PLAYER_RATIO = 0.4`, `PLAYER_FLOORS` (the values in Global Constraints), and `CLUB_THRESHOLDS = { winPct: 15, goalShare: 5, shotShare: 5, ppPct: 8, ppMinChances: 10, hitsRatio: 0.2 }`.

- [ ] **Step 1: Write the failing tests** with a `game(i, over)` fixture builder like `press-box/form.test.ts`. Tests and their assertions:
  - `hot: hits up 85% gives one hot line` — 20 games at 3 hits, then 10 at 7.4 average → `hot[0]`: `metricLabel 'Hits / game'`, `value '7.4'`, `direction 'up'`, `tone 'good'`, `seasonText` showing the full-season average to 1 decimal.
  - `cold: goals dried up` — season 0.5 a game, last 10 = 1 goal → `cold[0]`: `metricLabel 'Goals, last 10'`, `value '1'`, `direction 'down'`, `tone 'bad'`.
  - `giveaways up is cold, arrow up` → `group 'cold'`, `direction 'up'`, `tone 'bad'`.
  - `below 40% no line` — hits 4.0 → 5.2 (+30%) → no line.
  - `below floor no line` — goals 0.10 → 0.15 (+50% but 0.05 < 0.2) → no line.
  - `exactly 10 games no line` and `9 games no line`.
  - `season 0 never passes ratio` — goals all 0 then 1 goal in the last 10 → no goals line (no throw).
  - `negative plus/minus goes cold` — season −0.5, last 10 −1.6 → cold, `direction 'down'`.
  - `one line per player, strongest move` — a player with hits +85% and shots +45% → exactly one line, the hits one.
  - `caps at 2 hot and 2 cold, strongest first`.
  - `club rough stretch` — season 62% wins, last 10 = 4 wins → club line `value '4'`, `metricLabel 'Wins, last 10'`, `tone 'bad'`.
  - `club outshooting not outscoring` — goal share 58.4 → 48.3, shot share 58.2 → 57.7 → headline `'Outshooting, not outscoring'`.
  - `club PP needs 10 chances` — a PP% move of 20 points with 6 chances → no PP line.
  - `fewer than 10 club games no club lines`.
  - `detail bars` — the hot hits line's `detail.bars` has 10 entries, oldest first, labels = opponent names, `over` true where value > season.
  - `insightModeOf` mapping, all five inputs.
- [ ] **Step 2: Run them and see them fail.** `cd apps/web && node --test src/lib/games/insights.test.ts` → FAIL (module not found).
- [ ] **Step 3: Implement `buildInsights`.**
  - Group the players by `playerId`. Per stat, compute the season mean and the last-10 mean. Apply the ratio and floor rules, keep each player's strongest candidate, split into hot and cold by tone, sort and cap.
  - The club lines follow the thresholds, then sort and cap.
  - Headline templates: one per stat × direction, in the mockup tone. Required wording: hits up "{name} is running people over", goals up "{name} found the net", goals down "{name}'s goals dried up", shots down "{name} stopped shooting", wins down "Rough stretch", wins up "On a roll", and the outshooting case. Write the rest in the same voice.
  - Values: counts as integers. Per-game values to 1 decimal. Shares and PP as `48.3%`.
  - The "Goals, last 10" count form is used when both the season and window per-game values are under 1.0 for goals and assists. Otherwise "/ game".
- [ ] **Step 4: Run them and see them pass.** Same command → PASS.
- [ ] **Step 5: Commit** `feat(web): pure club-insight rules (hot/cold vs own season, club trend)`.

### Task 3: Grouped list on the games page

**Files:**

- Create: `apps/web/src/components/games/club-insights.tsx`
- Modify: `apps/web/src/app/games/page.tsx` (the `TrendBullets` render at ~line 279 and its definition at ~lines 796–852; the data fetch at ~lines 179–207)
- Test: `apps/web/src/components/games/club-insights.test.ts` (or `.test.tsx` if the repo's other component tests use that)

**Interfaces:**

- Consumes: `buildInsights`, `insightModeOf`, `Insights` from Task 2; `listInsightPlayerGames` and `listInsightClubGames` from Task 1.
- Produces: `ClubInsights({ insights }: { insights: Insights }): JSX.Element | null` (a Server Component; returns `null` when all three groups are empty).

- [ ] **Step 1: Write the failing test.** Render with `react-dom/server` `renderToStaticMarkup` (as the repo's other component tests do; if none do, test a pure `insightRows(insights)` view-model helper instead). Assert:
  - The empty insights → `null` / empty string.
  - Group labels appear only for groups that have lines.
  - Each line renders inside `<details>`, with the headline, `metricLabel · value` and an arrow `↑` / `↓`.
  - A good tone uses the win colour class and a bad tone the loss colour class.
  - The detail renders 10 bars and the season value.
- [ ] **Step 2: Run it and see it fail.** `cd apps/web && node --test src/components/games/club-insights.test.ts` → FAIL.
- [ ] **Step 3: Implement the component** to match mockup layout A:
  - Section labels CLUB / HOT / COLD (condensed, uppercase, muted).
  - Each row: a 7 px dot (`bg-win` / `bg-loss` / zinc), the headline, `metricLabel · **value** arrow` (the arrow coloured by tone) and the season text right-aligned in muted text.
  - The open row has a left accent border.
  - The `<summary>` is the row. The panel holds the summary sentence, plain-div bars with heights as a percent of the max, a dashed season line, opponent labels truncated, and the facts row.
  - Use the site tokens (`bg-surface`, `border-border`, `text-zinc-*`, `accent`); no new colours. The page must work at 375 px wide: the season text hides below `sm`.
- [ ] **Step 4: Wire it into the page.**
  - Compute `const insightMode = insightModeOf(gameMode)`.
  - When it is not null, fetch `listInsightPlayerGames` and `listInsightClubGames` for `gameTitle.id`. Use a separate `try/catch`, so a failure logs and leaves `insights = null`; the page must still render.
  - Replace `{formMatches.length > 0 && <TrendBullets .../>}` with `{insights && <ClubInsights insights={insights} />}`.
  - Delete the `TrendBullets` function, plus the `FormMatch` interface if nothing else uses it.
  - Insights ignore `result`, `opponent` and `matchIds`.
- [ ] **Step 5: Run the checks.**
  - `pnpm --filter @eanhl/db build`
  - `pnpm --filter web typecheck` → 0 errors (the untracked `apps/web/src/app/preview/` folder is not yours: run in the worktree, where it does not exist)
  - `cd apps/web && node --test src/lib/games/insights.test.ts src/components/games/club-insights.test.ts` → all pass
  - `pnpm --filter web test:unit` → all pass
  - `npx prettier --check` on the changed files → clean
  - Do NOT run `next build` (a live dev server may share `.next`).
- [ ] **Step 6: Commit** `feat(web): grouped club insights replace the games page trend bullets`.

### Task 4: Preview check (Lead)

- [ ] Run a local dev preview on the live database read-only (the SSH tunnel + `default_transaction_read_only` recipe in the Lead's notes; never write).
  - Open `/games`, `/games?mode=3s` and `/games?mode=dev`.
  - Expect on `/games`: the club and player lines, matching a hand query of the same data.
  - Expect on `/games?mode=3s`: 3s lines or no section.
  - Expect on `/games?mode=dev`: no section.
- [ ] Take screenshots at 1280 and 375 widths for the operator. The operator approves the look before the merge and deploy.
