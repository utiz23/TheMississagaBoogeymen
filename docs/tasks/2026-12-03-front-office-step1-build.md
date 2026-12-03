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
| F2 negotiation rules                                       | B    | Merged  | `260a40b2` |                      |
| F3 migration 0093 + schema                                 | B    | Merged  | `5ee8de55` | not on live until G3 |
| F4 cap check + goal rules                                  | B    | Running |            |                      |
| F5 DB access                                               | C    | Waiting |            |                      |
| F6 web internal routes                                     | C    | Running |            |                      |
| F7 service skeleton                                        | C    | Running |            |                      |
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

## F3 report

Branch `work/fo1-f3`, commit `ddcc4cf6` (code). SQL not applied anywhere (no database here). The Lead does the BEGIN...ROLLBACK parse check and the real apply at G3.

What changed:

- `packages/db/migrations/0093_front_office.sql` (new, 0092 form): 6 new tables, 13 indexes (one on `player_contracts`), CHECKs in DO blocks, the settings row seeded OFF, `player_contracts` CHECK widened to `site, gm, office` and the unique partial index `player_contracts_fo_batch_uniq` on `batch LIKE 'fo:%'`. Header has apply command, deploy order, rollback.
- `packages/db/src/schema/front-office.ts` (new), one export line in `schema/index.ts`, `player-contracts.ts` (`CONTRACT_PROPOSERS` now has `office`, the CHECK text and the new index).
- `packages/db/src/queries/__tests__/front-office-migration.test.ts` (11 tests): SQL tables, columns (type, NOT NULL, default, order), CHECKs and indexes equal the Drizzle schema both ways; CHECK lists equal `FO_STATES` and the other `FO_*` lists; defaults equal `FO_LIMITS`; SQL is idempotent in form, additive, only `front_office_settings` is inserted, `news_ai_usage` is not mentioned; rollback drops every new table (children first). Mutation-checked: 5 deliberate SQL edits each fail a test.
- One out-of-lane line: `apps/web/src/lib/contracts/admin.ts` `proposedBy` type widened to `'site' | 'gm' | 'office'`. Web typecheck fails without it once `CONTRACT_PROPOSERS` has `office`. The admin page shows "GM deal" only for `gm`; F13 may want a label for `office`.

Choices:

- Do-not-sign flag: new table `front_office_no_sign` (`player_id`, `club_season_id`, private `note` up to 500 characters, `created_at`; unique per player per club season). A row means the deadline run skips that player for that season; delete the row to undo. F11 reads it, F13 writes it, F5 adds the store methods (`FoStore` has none yet).
- No CHECK on `front_office_goals.kind` (F4 owns the kinds). No FK from `front_office_spend.ref_id` (talk id or goal id).
- `front_office_turns` keeps the whole `Decision` in one jsonb column plus `intent` and `stance` columns; no player text column.
- Extra constraints beyond the plan, for F5 to know: `front_office_negotiations_executed_check` (state `executed` needs `executed_contract_id` and `executed_at`), unique index on `executed_contract_id`, `front_office_spend_ref_check` (kinds `talk` and `goal` need a `ref_id`), `front_office_settings_limits_check` (round cap 1 to 30, caps in range). `FO_SPEND_KINDS` lives in the schema file (types.ts only has the `SpendKind` type; a compile-time check keeps them equal).
- Rollback needs a step 0 if office deals exist: Undo them, then relabel history rows (`UPDATE player_contracts SET proposed_by = 'gm' WHERE proposed_by = 'office'`), else the old CHECK cannot return. It is in the header.

Checks: db build OK; db, discord and web typecheck exit 0; `node --test packages/db/dist/queries/__tests__/front-office-migration.test.js` 11 pass; `node --test packages/db/dist/front-office/*.test.js` 11 pass; `pnpm --filter web test:unit` 979 pass; prettier clean on changed TS files (SQL not covered by prettier).

- 2026-12-03 Lead3: F3 merged (`5ee8de55`; 6 tables, `office` proposer, `fo:` batch index; do-not-sign = table `front_office_no_sign`). Lead scratch-apply: schema-only copy of live in a throwaway database on HE, 0093 applied twice (both exit 0), 6 tables, 18 CHECKs, 18 indexes, settings row all OFF; scratch database dropped. Live read-only: 0 `fo:` batches, proposers only gm/site, so the new CHECK and index fit. Checks: 22 db tests, web 979, discord/web typecheck clean. Notes for later tasks: F5 must set `executed_contract_id` + `executed_at` in the same update as state `executed`, and add store methods for `front_office_no_sign`; F13 may label `office` deals.

## F2 report

Branch `work/fo1-f2` (from `1ded56c8`), 5 commits `a7bc2bb8`..`a407d0c8`. Only F2 paths touched, plus the two F1 test files named below.

What changed (all in `packages/db/src/front-office/`): `range.ts`, `ladder.ts`, `patience.ts`, `goodwill.ts`, `sheet.ts`, `standing.ts` filled in, each with a `.test.ts`. Pure: a test per file reads the source and checks for no clock, no random and no `mode`.

Checks: db build OK; `node --test packages/db/dist/front-office/*.test.js` 78 pass, 0 fail (F2 adds 67: range 15, patience 7, goodwill 3, sheet 11, ladder 24, standing 7); db and discord typecheck exit 0; prettier and eslint clean on the changed files. RED was seen for range, patience and sheet (build failed on the missing exports). For `convertOffer` and `standing.ts` the test and the code were written in one step, so no separate RED run.

Property tests (seeded, 10,000 runs each): `ladder.test.ts` runs 10,000 talks of up to 8 rounds with random asks, terms, reasons, abuse, good will and coach, and checks I1 (every offer passes `validateSheet` and stays in the range), I4 (no offer below an earlier one for the same term, none above C of its term, no raise without a move/final/agree, a move only with a checked reason), I5 (an extra `mode` field changes nothing), I11 (first wild ask free, fair ask free, abuse costs), plus no agreed deal below the player's ask. It asserts it reached more than 1,000 moves, finals and agrees. `range.test.ts`: ceiling and opening inside the range; converting a term there and back never raises an offer. `standing.test.ts`: standing offer is a legal sheet, never below the table offer or the shifted fair deal, same with an extra Sully argument, monotone in good will.

Changes to F1 files (needed, outside the F2 list): `constants.ts` and `constants.test.ts` got 8 numbers (below); `index.test.ts`: the "stubs import nothing" test now skips a file that no longer carries the line "Stub from F1" (a filled-in module must import). F4 will need the same change for its files: if F4 changed that test differently, expect a trivial conflict in `index.test.ts`.

FO_LIMITS additions (each with a design comment): `minCapHit` 850000, `maxCapHit` 20800000, `elcMaxCapHit` 1000000, `minSeasons` 1, `maxSeasons` 7 (design 5.2); `patienceAskCost` 1, `patienceStrongAbuseCost` 2, `patienceFinalAt` 1 (design 6.5).

Choices a later task should know:

- `decide` takes two optional inputs the plan did not list: `verifiedReasons` (the reasons the caller checked against facts: `goal_met`, `contract_year`, `stat_cited`, `comparable_asked`; a claimed reason not in the list moves nothing; `term_trade` is checked inside) and `prevAsk` (last turn's ask, to catch "same ask again, no new reason"). F9 must pass them. `Intent.asksAbout === FINAL_OFFER_TOPIC` (`'final_offer'`) means the player asked for the final offer.
- `round` is counted from 1 (the player's messages, this one included). Final offer at `round >= finalOfferRound`, on request, or when patience after this message is at or below `patienceFinalAt`.
- Reading of design 5.4 / 6.3: an ask above Ray's offer and at or below C is agreed only after a checked reason or at the final stage (else hold). An ask above C does not get C at once; it gets C at the final stage. An ask at or below Ray's offer is answered with the offer (`agree` at the offer). A term trade only reprices (it moves nothing by itself), so flipping the term cannot walk Ray up to C.
- Term change: an earlier offer is converted along Ray's own ceiling line (F x (1+shift) x 2% per season), rounded down, and an offer the range floor held up is first cut to the exact line (`offerFloorAt`). This is what keeps every offer at or below C for its term. An offer is never lowered: if good will drops mid-talk, Ray's last offer stands even above the new C (a unit test pins it).
- Rounding: ceiling and opening to the nearest $25K (ties up), range inward, an agreed ask up to the next step (never below the ask), converted floors down.
- `openingOffer(ceiling, snap, seasons)` ignores `seasons` (C already holds the term). `decide` never emits `sullyLine: 'nudge'` (that is a clock matter for F9/F11); `final_advice` only when the final offer is first posted.
- `validateSheet`: type must be the type the snapshot fixed; an `'entry-level'` type is `elc_cap` above $1M, else `bad_type`; `min_max` is the contract rules ($850K..$20.8M), checked before `out_of_range` (range and $25K step). It does not check C (only `decide` knows good will).
- `standingOffer` compares raw cap hits (the table offer wins ties and keeps its own term); a table offer that fails `validateSheet` is ignored.
- `sheetHash` uses `node:crypto` (sha256 over a JSON array of the binding fields); `sheetOf` text is fixed: "Term sheet, version N / Type / Cap hit: $X a season / Length: N seasons, this season included / First season / Last season / Press Accept to sign exactly these terms."
- Extra exports besides the plan's: `Abuse`, `PatienceEvent`, `DecideInput`, `FINAL_OFFER_TOPIC`, `SheetCode`, `basisPoints`, `roundCapUp`, `roundCapDown`, `roundCapNearest`, `convertOffer`, `offerFloorAt`.

- 2026-12-03 Lead3: F2 merged (`b39df432`..`260a40b2`; 67 tests incl. 10,000-run seeded property tests, which found and fixed an overshoot after a term change). front-office + migration tests 89 pass; discord typecheck clean. Notes for F9: pass `verifiedReasons` and `prevAsk` to `decide`; `round` counts from 1; Ray never lowers an offer. F6 and F7 started (they need only F1/F3); F5 waits for F4.
