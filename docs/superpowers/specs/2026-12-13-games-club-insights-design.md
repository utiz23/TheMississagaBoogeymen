# Club insights on the games page — design

Status: awaiting operator approval (2026-12-13). Size: small change (web only).
Mockup: `.superpowers/brainstorm/795640-1797218756/content/insights-layouts-v2.html`, layout **A (grouped list)**, picked by the operator.

## Intent

The operator wants the games page to give a quick read on **who's hot, who's cold, and how the club is trending**. It upgrades the existing `TrendBullets` in `apps/web/src/app/games/page.tsx`: at most 2 good-news bullets from the club's last 10 games. Reference: ChelHead's insight list (headline, one metric, an arrow, a tone dot, click for more).

## Decisions (operator)

- "Hot" and "cold" mean **a player against himself**: his last 10 games against his own season. It does not mean leading the team.
- Build it **the Press Box way**: work it out on read from the per-game stats the site already has. No new table and no worker change. The Press Box's Trends panel (`apps/web/src/app/admin/press-box/form.ts`) is the model.
- Layout: **A, grouped list.** Sections Club, Hot and Cold. Each line has a dot, a headline, `Metric · value arrow` and the season value at the right in muted text.

## Goals

- Up to 2 club lines, 2 hot players and 2 cold players. Bad news is shown as well as good.
- Each line has one real number, an arrow showing which way it moved, and a dot showing whether that is good or bad for the club. Example: giveaways up = red dot, up arrow.
- A click on a line opens a detail panel: the 10 games as bars, a dashed season-average line, opponent names, and last 10 / season / change.

## Non-goals and anti-goals

- No AI text, no reporter voice, no stored insights.
- Never an invented or rounded-away number. Every figure is computed from the stats rows.
- Never a guest, an AI goalie (`ai_goalie_side`) or a non-member in a player line.
- No noise. A week with no clear moves shows fewer lines, or only club lines. Weak lines are never added to fill space.

## Rules (Lead's calls; the operator can change them)

**Data set**

- Game title = the title the page shows.
- DNF games are left out.
- Goalie rows are left out (skater stats only).
- Mode:
  - the page's mode filter is all, 6s or finals → 6s games;
  - the filter is 3s → 3s games;
  - the filter is dev → no insights.
- The result and opponent filters do **not** apply to the insights. The last-10 strip still follows them.

**Players**

- Club members only: use the same member rule as `PlayerLink` / `club-members.ts`.
- At least 10 season games in the mode.
- Window = the player's own last 10 games (not the club's last 10).
- Season = all his games in that title and mode, the last 10 included.
- Candidate stats, per game:
  - points, goals, assists, shots, hits;
  - takeaways + interceptions;
  - giveaways (up = bad);
  - plus/minus.
- **A line needs a clear move.** Both of these:
  - |last10 − season| / season ≥ 40%;
  - the change is at least the stat's floor: goals 0.2, assists 0.3, points 0.4, shots 1.0, hits 1.5, takeaways+INT 1.0, giveaways 1.5.
  - Plus/minus has no ratio test, only an absolute move of ≥ 1.0 a game.
- One line per player: his strongest move, ranked by relative change.
- Up to 2 hot (good for the club) and 2 cold (bad for the club), strongest first.

**Club**

- Window = the club's last 10 games in the mode, against the season.
- Candidates, each shown only when it moved:
  - win rate: |last-10 win % − season win %| ≥ 15 points;
  - goal share and shot share: a move of ≥ 5 points;
  - power play % (from `pp_goals` / `pp_opportunities`): a move of ≥ 8 points, and only with ≥ 10 chances in the window;
  - hits for per game: a move of ≥ 20%.
- Up to 2 lines, the biggest moves first.
- When goal share fell but shot share held, use the "Outshooting, not outscoring" headline.

**Wording**

- One short template per stat and direction, with mild ribbing. Examples from the mockup:
  - "Stick Menace is running people over";
  - "HenryTheBobJr's goals dried up";
  - "JoeyFlopfish stopped shooting";
  - club: "Rough stretch".
- Names = the name the site shows elsewhere (gamertag today).
- Metric labels: "Hits / game", "Goals, last 10" (a count when the per-game figure is under 1), "Goal share", "Wins, last 10".

## How it is built

- **Query** (`packages/db/src/queries/`):
  - Each member's last games in the title and mode, plus the club's matches.
  - It is one read when the page loads, a few thousand small rows.
  - `listNewsPlayerGames` or the Press Box's loader may be reused if it fits.
- **Rules:** a pure module, for example `apps/web/src/lib/games/insights.ts`, with unit tests on fixed game lists. It covers the thresholds, the one-line-per-player rule, the caps, the dot/arrow direction for giveaways, and too few games → no line.
- **UI:** replaces `TrendBullets` in the same spot under the last-10 strip.
  - Each line is a `<details>`, so the detail panel opens with no client JavaScript (a Server Component).
  - The bars are plain HTML/CSS.
  - The site tokens are used: `--color-win` and `--color-loss` for the dots, and the accent for the open line.
- Nothing shows when there are no lines.
- Web deploy only.

## Left to the builder

- The exact headline templates for each stat and direction, in the mockup's tone.
- Whether to reuse the Press Box loader or write a new query.
- The detail panel's mobile layout.
- Caching: the page is already dynamic; any extra cache only if the read is measurably slow.

## Approaches considered

1. **On read, the Press Box way (picked).** Web only, easy to tune, matches the logic the press already uses. It bends "precompute, never compute on read", as the Press Box already does.
2. **The worker precomputes into a new table.** It follows the precompute rule, but needs a live migration, a worker deploy and a copy for each mode, and it goes stale if the worker stalls.
3. **The news desk writes the lines.** It costs AI money on every game, and the lines read as opinion. Dropped.
