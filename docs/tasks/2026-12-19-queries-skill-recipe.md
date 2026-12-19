# Task: Player Overall, part 1: the recipe and the report

- **State:** Merged 2026-12-19 (Gate 1: the operator said yes, version 1 without a position correction)
- **Lane:** Queries
- **Risk:** medium
- **Slug:** skill-recipe (branch `work/skill-recipe`, worktree `.claude/worktrees/skill-recipe`)
- **Operator approval:** 2026-12-19 ("approved, start part 1, the recipe and the report")
- **Operator gate before merge:** yes (Gate 1: the operator reads the report and says yes)
- **Needs a deploy:** no

Plan: [Tasks 1 to 3](../superpowers/plans/2026-12-19-overall-and-game-score.md). Design:
[spec](../superpowers/specs/2026-12-19-overall-and-game-score-design.md). Read both fully. The plan's Global Constraints and
Review Focus apply.

## Goal and visible result

The rules for the part scores, the new game score and the Overall exist as one tested module. The operator gets one report page:
the ranking, and old stars next to new stars for the last 30 games. The site does not change.

## Paths

- **May edit:** `packages/db/src/skill/**`, `packages/db/package.json` (the `./skill` export only),
  `apps/web/src/lib/match-recap.ts` (move today's skater formula only), `docs/planning/overall/**`, `.gitignore`, this task file
- **Shared paths needed (Lead OK required):** `packages/db/package.json`, `.gitignore`: Lead OK 2026-12-19
- **Must not touch:** everything else, existing web tests included

## Checks

- **Checks (guide section 6):** `@eanhl/db` (build, typecheck, test); `@eanhl/web` (typecheck, `test:unit`); typecheck of worker and
  discord (they use `@eanhl/db`); prettier on the changed files
- **Evidence:** `lab.ts --check` output, and `report.html`

## Done when (written before the work starts)

- **Done when:** every test named in plan Tasks 1 and 2 exists and passes; `lab.ts --check` prints `parity OK` (each regular within
  0.5 of `parts.py`, star table equal to `parts2.py`); each open choice is settled by the plan's fixed rule; the report has its
  five sections.
- **Not done if:** a limit or a rule was changed to make a number fit; an existing web test was edited; a name, `rows.csv` or the
  report is in a commit.
- **Tolerance for the Verifier:** Overall within 0.5; star counts equal; a shared rank may differ only where the "sure" chance is
  within 3 points of 80%.

## Stop conditions

Stop and write "Blocked" in the Log when: a path outside "May edit" is needed; the "done when" rule is unclear; no parts share
passes the star rule; an operator decision is needed; a live write, deploy or anything irreversible comes next.

## Log

- 2026-12-19 Lead4: task written; exports made read-only (437 games, the last is 3543, the same games as the design's analysis).
  Resume: a task agent takes it.
- 2026-12-19 Task agent: worktree `work/skill-recipe` made; install and builds ok.
- 2026-12-19 Task 1 steps 1-2: tests written first (today-score, parts, boundary); build failed on missing `parts.js` as expected.
- 2026-12-19 Task 1 steps 3-4: today's formula moved to `packages/db/src/skill/today-score.ts`; `match-recap.ts` imports and re-exports it; `recipe.ts`, `parts.ts`, `index.ts` written; `./skill` export added.
- 2026-12-19 Task 1 step 5: db test 480 pass (9 new in skill); web test:unit 1323 pass (no web test edited); typecheck web, worker, discord ok. Committed.
- 2026-12-19 Task 2: `overall.test.ts` (9 tests) written first, build failed; `overall.ts` written; db test 489 pass. Committed.
- 2026-12-19 Task 3 step 1: `node lab.ts` before it existed: "Cannot find module" (fails as wanted).
- 2026-12-19 Task 3 step 2: `lab.ts --check` prints `parity OK` first run: regulars' Overall within 0.05 of parts2.py (whole-number columns of parts.py within rounding), games equal, star table equal at all 9 shares.
- 2026-12-19 Task 3 step 3: rules written in `docs/planning/overall/README.md` first, then run. Half-weight: none (error 8.31 vs 9.07 for 60: more than 2% lower; 120 also lower). Mix: draft kept (no mix gains 0.05 in both). Parts share: 20% fails (D 24.7% of all stars), 30% passes, 40% fails (1 big night missed): 30%. Cap and constants: draft kept; order of regulars never changes.
- 2026-12-19 Task 3 step 4: `report.html` (5 sections) and `results.json` written; copied to the scratchpad; both git-ignored.
- 2026-12-19 Rebased on main; checks pass; Report filled; State = Verify.
  Resume: the Lead: Verifier (step 5), Gate 1 (step 7).

## Report (task agent fills when state = Verify)

- **What changed (visible effect):** The site does not change. New pure module `packages/db/src/skill/` (`@eanhl/db/skill`): today's
  skater formula (moved from `match-recap.ts`, which re-exports it), part scores, the new game score, the Overall with shared ranks.
  `docs/planning/overall/lab.ts` runs it on the export and writes `report.html` and `results.json` (both git-ignored).
- **How it was checked (commands, numbers):** `lab.ts --check` prints `parity OK`: counted lines equal (NHL 27 862/822, NHL 26 522/480),
  each regular's Overall within 0.05 of `parts2.py` (whole-number `parts.py` columns within rounding), star table equal at all 9 shares.
  `@eanhl/db` test 489 pass (19 new); `web test:unit` 1323 pass (no web test edited); typecheck of db, web, worker, discord pass;
  prettier pass. Fixed-rule results: half-weight **none** (mean error 8.31 Overall points vs 9.07 at 60; 120 is 8.68, 30 is 9.89;
  only 59 predictions); Overall mix **draft** (no mix gains 0.05 in both numbers); parts share **30%** (20% fails: defencemen 24.7% of
  all stars, under 25%; 40% fails: 1 big night misses the stars); cap and constants **draft** (order of regulars never changes, largest
  move 0.41).
- **Tried, no gain:** other mixes and a 60-game half-weight (see above). The 60-game half-weight is not better than no recency weight.
- **Not done:** Task 3 step 5 (Verifier) and step 7 (Gate 1) are the Lead's. `DRAFT_RECIPE` is unchanged (still half-weight 60): the
  rule result "none" is for the Lead and operator to decide at Gate 1. Report not looked at on a real phone (checked at 390 px width in
  headless Chromium: no sideways page scroll; tables scroll inside their box).
- **Git state:** branch `work/skill-recipe`, rebased on `main`, 3 commits, nothing pushed or merged.

## Verifier result (Verifier fills)

- **Ran:** Own Python script from the spec, the plan and `recipe.ts` only, written and its numbers saved before the report,
  `results.json`, `lab.ts`, `parts.py` and `parts2.py` were opened. (The task Report text was seen by mistake before the script
  was written; its figures were not used.) Then: db build, typecheck and test (489 pass, 0 fail); web typecheck and `test:unit`
  (1323 pass, 0 fail, no web test edited); worker and discord typecheck; prettier on the changed files; `lab.ts --check`; a 20,000-input
  test that the moved formula equals the old one in `main`; a path check against "May edit"; a scan of the branch diff for names,
  secrets and data.
- **Got:** All three parts of the recalculation match the claim. Overall (7 NHL 27 and 7 NHL 26 regulars, no half-weight): same to 2
  decimals, all parts, all games, all shared ranks. With the 60-game half-weight of `recipe.ts` (what the code has now) the
  order is different (NHL 27: Stick 1, Henry 2, Joey 3, camrazz 4, silky 4); the library gives the same numbers as my script.
  Parts share: 20% fails (D 24.7% of all stars), 30% passes (26.3%), 40% fails (1 big night missed); NHL 26 never misses.
  Half-weight errors 8.31 / 9.89 / 9.07 / 8.68 (none/30/60/120), 59 predictions. Last 30 NHL 27 games (the site's own star
  list: goalies at .900, uncounted skaters, both teams): stars change as a set in 7 games, the first star in 1. All 26 rows of the
  season star table equal.
- **Compared with claim:** Equal, with these differences that I explain. (1) My first star counts used counted skaters with our
  own `player_dnf` lines in; the lab leaves our DNF lines out (15 lines in NHL 27). That moves D's share of all stars by one star
  (24.5% vs 24.7% at 20%, 26.2% vs 26.3% at 30%); no pass or fail changes. With the DNF lines out I equal the lab. (2) "Last 30": on
  counted skaters only I get 11 games with a changed set (13 if the order counts) and 3 first-star changes; on the site's own
  list I get 7 and 1, the claim. The report uses the site's list and says so; the plan does not say which one. (3) One cell of the mix test:
  odd/even for "0.10 from offence to defence" is 0.89 in the report and 0.93 with me. The lab rounds each Overall to 2
  decimals, which makes a tie (78.53 and 78.53 in one half) and a tie breaks by sort order. The rule outcome (keep draft) is the same.
  (4) "Constants doubled" largest move 0.12 vs my 0.114: rounding. (5) My rank draws differ from the lab's seeds; the
  "sure" chance of camrazz (6) and silky (2) is 0.81 to 0.83 against 0.80, so those two are inside the 3-point band; my rank for
  them equals the report's.
- **Report text:** One thing a reader can miss: the header says "Recipe: v1-draft", and `DRAFT_RECIPE` still has half-weight 60,
  but every number in section 1 uses no half-weight (the rule result). The page never says that the ranking has no recency
  weight. Add one sentence, or set the code to match at Gate 1. "Only 7 regulars", "same games for choosing and testing" and the goalie
  note are fair. No sentence claims more than the numbers show.
- **Path check:** every file of `git diff --name-only main...work/skill-recipe` is inside "May edit"; `packages/db/package.json`
  changes only the `./skill` export. No web test changed. `match-recap.ts` change: formula moved, exports kept, `1.0` became
  `WIN_BONUS` (= 1.0); 0 differences in 20,000 random inputs. No gamertag, hash, CSV, report, `results.json`, key or secret in any commit
  (4 commits checked); the three files are ignored by `.gitignore`.
- **Not checked:** the 2000-draw rank with the lab's exact seed; the report on a phone; the live site; DB tests (none needed here).
  `main` has moved since the branch's merge base (5c0f2f47); I did not rebuild on the new `main`.
- **Verdict:** pass with remarks.
