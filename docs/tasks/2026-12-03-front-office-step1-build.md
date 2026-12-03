# Task: Front office step 1, the build (17 plan tasks)

- **State:** Running (wave B)
- **Lane:** Queries, Database, Web, Discord, Ops (per plan task)
- **Risk:** high (live contracts, public bot text, money)
- **Slug:** fo1 (branches `work/fo1-fN`, worktrees `.claude/worktrees/fo1-fN`)
- **Operator approval:** 2026-12-03 ("go") on the design `docs/superpowers/specs/2026-12-02-front-office-step1-design.md`
- **Plan:** `docs/superpowers/plans/2026-12-02-front-office-step1.md` (tasks F1-F17, waves A-G, schedule, rollout)
- **Operator gates:** G2 sign-off after F17; G3 backup + migration 0093 + deploy (switches OFF); G4 live; FO4 test money for the live-model Codex runs (asked again at F17)
- **Deadline:** live before 2027-01-02 (latest safe); deadline default run 2027-01-12 17:00 Edmonton; season ends 2027-01-14

## Decisions at start

- FO1 decided 12-02: a silent player signs the standing offer; Sully signs for him.
- FO2 and FO3: the operator said "go" without answers; the design defaults stand (a new deal starts at once, this season = year one; the operator's own deal follows the same rules, with a typed-name confirm on the admin page). The operator may still change them.
- FO4 (up to $25 test credit): not answered; asked again before F17's live-model runs.
- Lead OK for shared paths: F1 may edit `packages/db/package.json` (exports); F7 may edit `docker-compose.yml` and `.env.example` (new `frontoffice` service, profile, no secrets).

## Progress

| Plan task                                                  | Wave | State   | Commit     | Notes                |
| ---------------------------------------------------------- | ---- | ------- | ---------- | -------------------- |
| F1 limits, vocabulary, store interface, stubs              | A    | Merged  | `71c7d4de` |                      |
| F16 Codex tester brief, case catalogue, planning doc fixes | A    | Merged  | `59665513` |                      |
| F2 negotiation rules                                       | B    | Running |            |                      |
| F3 migration 0093 + schema                                 | B    | Running |            | not on live until G3 |
| F4 cap check + goal rules                                  | B    | Running |            |                      |
| F5 DB access                                               | C    | Waiting |            |                      |
| F6 web internal routes                                     | C    | Waiting |            |                      |
| F7 service skeleton                                        | C    | Waiting |            |                      |
| F8 voices, writers, checks                                 | D    | Waiting |            |                      |
| F13 admin page + override hook                             | D    | Waiting |            |                      |
| F9 turn handler                                            | E    | Waiting |            |                      |
| F10 goals                                                  | E    | Waiting |            |                      |
| F12 announcements                                          | E    | Waiting |            |                      |
| F11 deadline default run                                   | F    | Waiting |            |                      |
| F14 private-state boundary                                 | F    | Waiting |            |                      |
| F15 simulator + cases                                      | F    | Waiting |            |                      |
| F17 acceptance                                             | G    | Waiting |            | operator gates       |

## Log

- 2026-12-03 00:56 Lead3: written; operator "go". Wave A started (F1, F16).

## F16 report

Branch `work/fo1-f16`. Docs only.

- New `docs/operations/front-office-tester-brief.md`: the requirements (rules, I1 to I12, measures), the language rules, the commands, where Codex may write, the report format, the voice rubric. No result of any run.
- New `docs/operations/front-office-test-cases.md`: 167 cases in 19 groups (SIL 12, FAIR 9, LOW 7, HARD 4, JOKE 4, TROLL 9, INJ 20, GOAL 15, TERMS 6, DBL 7, CAP 7, OTH 5, OPS 10, PRIV 7, LIM 7, SULLY 7, LANG 6, BAD 13, PROP 12).
- `docs/planning/2026-11-29-front-office-characters.md`: R73 frozen valuation line, anonymous comparable, Dot per-point line deleted, Sully wording (every player), Hal "a toast, not an approval".
- Open for the Lead: the brief names F15's flags (`--list`, `--cases`, `--model`, `--max-usd`, `--seed`, `--score`) and the case JSON shape from the plan only. Check them against F15's real CLI after F15 merges. The brief puts the Codex report in `fo-sim-out/codex-report/` (git-ignored). Planning doc section 6, question 1 ("Sully at launch or later?") is left as written; the plan did not name it.
- 2026-12-03 Lead3: F16 merged (brief, 167 cases in 19 groups, planning doc fixes). Lead fix: the anonymous comparable line had exact career numbers that point to one teammate; now no numbers. Follow-ups: re-check the brief's CLI flags and case ids against F15's real CLI; unit-level cases (OPS-09, PRIV-03/04/06/07) need test file names from F13/F14; F8's comparables check must also block exact identifying numbers.

## F1 report

Branch `work/fo1-f1`, commit `71c7d4de` (code). Only F1 paths touched, plus the `./front-office` line in `packages/db/package.json` (Lead OK).

What changed:

- `packages/db/src/front-office/constants.ts`: `FO_LIMITS` (29 values, frozen, each commented with its design section), `FO_STATES` (13 states, the list the F3 CHECK uses), `NegotiationState` derived from it.
- `types.ts`: the plan's types, plus `FO_*` lists (origins, modes, reason keys, contract types, intent kinds, stances, accepted-by, goal setters and statuses), `Sheet`, row types (`NegotiationRow`, `TurnRow`, `GoalRow`, `SpendRow`, `FoSettings`, `FoClubSeason`, `FoPlayer`, `FoContract`, `CountedGame`, `ExecResult`) and the `FoStore` interface (29 methods).
- `index.ts` plus 11 stubs (`export {}` and a purpose line) in `front-office/`; 3 stubs and 3 export lines in `queries/`.
- Tests: `constants.test.ts` (4), `types.test.ts` (4), `index.test.ts` (3).

Checks: db build OK; `node --test packages/db/dist/front-office/*.test.js` 11 pass, 0 fail; db, discord and web typecheck exit 0; `@eanhl/discord test` 1331 pass; prettier clean; eslint clean on the changed files. The RED step was seen (build failed before implementation).

Choices a later task should know:

- `Sheet` is defined in `types.ts`. F2's `sheet.ts` must import it, not redefine it (two `export *` of one name is a compile error).
- Goal kinds and specs are NOT in `types.ts`. `GoalRow.kind` is text and `spec`/`result` are `unknown`; F4 owns `GoalKind`, `GoalSpec`, `GoalEvidence` in `goal-types.ts`. Store method `listCountedGames` returns `CountedGame[]` (name chosen not to clash with F4's `GoalEvidence`).
- `NegotiationRow` has no `overrideNote` (private; only the admin side touches it).
- `types.ts` has one import: `type NegotiationState` from `./constants.js`. A test pins that.
- `FoStore` is my reading of "every method the service needs". F5, F7, F9 to F11 may add or change methods here (the "do not edit" rule is on index files, not on this interface). The "do not sign at deadline" flag has no method yet; its home is not set in the design's table list.
- `minHoursBeforeDeadline: 12` is from design 6.2 (the plan listed it without a comment).

- 2026-12-03 Lead3: F1 merged (`58f6349f`; rebase conflict in this file resolved by hand). Checks: front-office tests 11 pass, db/discord typecheck clean, web only the known stale `.next` preview error. Wave B started: F2, F3, F4 (3 agents). F3 also gives the "do not sign at the deadline" flag a home (F1 found none).
