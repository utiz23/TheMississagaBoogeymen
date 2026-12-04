# Task: Front office step 1, the build (17 plan tasks)

- **State:** Build done 2026-12-03; next F17 acceptance (wave G)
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

| Plan task                                                                                               | Wave | State   | Commit     | Notes                |
| ------------------------------------------------------------------------------------------------------- | ---- | ------- | ---------- | -------------------- |
| F1 limits, vocabulary, store interface, stubs                                                           | A    | Merged  | `71c7d4de` |                      |
| F16 Codex tester brief, case catalogue, planning doc fixes                                              | A    | Merged  | `59665513` |                      |
| F2 negotiation rules                                                                                    | B    | Merged  | `260a40b2` |                      |
| F3 migration 0093 + schema                                                                              | B    | Merged  | `5ee8de55` | not on live until G3 |
| F4 cap check + goal rules                                                                               | B    | Merged  | `503cc486` |                      |
| F5 DB access                                                                                            | C    | Merged  | `327b6af1` |                      |
| F6 web internal routes                                                                                  | C    | Merged  | `a4e3538e` |                      |
| F7 service skeleton                                                                                     | C    | Merged  | `e9ee915a` |                      |
| F8 voices, writers, checks                                                                              | D    | Merged  | `4d9acaec` |                      |
| F13 admin page + override hook                                                                          | D    | Merged  | `2e7a8159` |                      |
| F9 turn handler                                                                                         | E    | Merged  | `47261c75` |                      |
| F10 goals                                                                                               | E    | Merged  | `09666eb3` |                      |
| F12 announcements                                                                                       | E    | Merged  | `5facff7d` |                      |
| F11 deadline default run                                                                                | F    | Merged  | `a946b762` |                      |
| F14 private-state boundary                                                                              | F    | Merged  | `f6650bf2` |                      |
| F15 simulator + cases                                                                                   | F    | Merged  | `246b62e4` |                      |
| F18 integration (Lead-added): announcer wiring, FO_TOKEN_BARLOW, undo_announced_at, press CONTRACT_RULE | F    | Merged  | `e8d3b6a6` | added 12-03 from F12 |
| F17 acceptance                                                                                          | G    | Waiting |            | operator gates       |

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

## F4 report

Branch `work/fo1-f4`, commits `d062cb1a` (cap check) and `f1f0e7a1` (goal rules). Pure code in `packages/db/src/front-office/`: no database, no model, no clock (`now` is passed in).

What changed:

- `cap-check.ts`: `capCheck`, `CapDeal`, `CapCheckInput`, `CapCheckResult`. Walks every season of the new deal with `seasonsLeftOf`. Bad numbers throw `RangeError` (never a pass). The failing `season` is the absolute index (`currentIndex + k`, same scale as `FoClubSeason.index`).
- `goal-types.ts`: `GoalKind`, `GoalSpec`, `GoalEvidence` (`{ fromAt, games: CountedGame[] }`), `GoalEvidenceSummary`, `OpenGoal`, `GoalUpdate`, word keys, `goalResultGoodwill`, `goalsAllowedFor`, `goalWordKey`, `goalSetterFor`, `parseGoalSpec`.
- `goal-propose.ts`: `GoalNorm`, `proposeGoal` (returns null when no goal of that kind fits), `counterAllowed`.
- `goal-check.ts`: `checkGoal`, `planGoalChecks`.
- `constants.ts` plus its test: 4 new `FO_LIMITS` values (see below).
- `index.test.ts`: the "stubs import nothing" test became "no module imports a package (relative imports only)", because filled modules now import siblings and `news/memory/detect-contract-year.js` (pure, no ORM). F2 will need the same change; expect a small merge conflict there.

Tests (`node --test packages/db/dist/front-office/*.test.js`): 77 pass, 0 fail (cap-check 15, goal-check 29, goal-propose 22, F1's 11). Seeded property tests (mulberry32): cap check agrees with a plain oracle over 4000 random inputs and never passes a broken deal (plus monotone in cap hit and cap, order independent); goal result is the same for the same games in any order, does not change when later games arrive, never drops when production rises (never rises when PIM rises), a closed goal gives no second update; proposals are deterministic and valid; counter classes are monotone in difficulty. Two mutations (flip the pim partly rule, loosen the cap compare) were caught. Honest note: RED was seen for the cap check (build failed on missing exports). For the goal files the tests were written first but the first run was after the code was written.

Checks: db build, db typecheck, discord typecheck exit 0; prettier and eslint clean on `packages/db/src/front-office`. Not run: `pnpm format:check` for the whole repo (too slow; the changed files were checked).

Choices and questions:

- Finding: with the built contract rules, payroll never rises from one season to the next (deals only run out, the new deal is flat). So only the first season can bind, and the plan's "season-4-only overflow fails" case cannot be built. The check still walks every season (a property test pins the non-rising fact); a future start-next-season option would make later seasons matter.
- `PlayerNorm` is named `GoalNorm` (a name clash with `NewsPlayerNorm` and any F2 name is avoided).
- Position goal: `target` is a share of the window (0.75 = 6 of 8), as the design table says. At 8 games `partly` is almost unreachable for it (the steps are 12.5 points).
- `games_played` is the one goal that is never `void` for few games (few games is what it measures); it is `missed` or `partly`. Every other kind is `void` below 3 counted games. A `save_pct` goal counts goalie games only.
- The window ends at 8 counted games or 21 days after `from_at` (end of the day span included). Until then `pending`. `planGoalChecks` skips `proposed` goals (no window), closed goals (I12), and goals with no evidence.
- "Leave me out": `planGoalChecks` voids any `proposed` or `active` goal for a player at press level `out` (no words, no good will, `result` null). "Go easy": a missed goal gets word key `goal_missed_soft`, never `goal_missed`.
- Good will delta is on each `GoalUpdate` (`goalResultGoodwill`: met +1, partly 0, missed -1, void 0). F2 sums and clamps it.
- `counterAllowed` returns `too_soft` for NaN, infinite or negative numbers. For `pim_max` a lower ceiling is the harder goal.
- `FO_LIMITS` additions (F4): `goalUpliftPct` 0.05 (design 10.2), `goalSavePctUplift` 0.005 (my call: 5% of .900 is out of reach), `goalRoleShare` 0.25 (design 10.2), `goalAttendanceMax` 0.875 (my call: the games-played goal is only proposed to a player who played 87.5% of club games or fewer). Tell me if you want other numbers.
- Setter helper: `goalSetterFor(kind, capHit)` gives bunk for role kinds, hal from $10M, else ray.

- 2026-12-03 Lead3: F4 merged (`e078e75e`, `503cc486`; cap check + goal rules, seeded property tests). Rebase conflict in `index.test.ts` resolved by keeping both tests (F2 stubs, F4 relative imports only); Lead fix: the import rule allows `node:crypto` (F2's sheet hash) (`test(db)` commit). front-office + migration tests 156 pass; discord typecheck clean. F4 findings: payroll never rises season to season with the built rules, so only the first season can bind the cap (FO2 "start next season" would change that); goal windows close at 8 counted games or 21 days. Wave B done. F5 started; F6, F7 running. From now on agents report in their final message only (no task-file edits), to avoid rebase conflicts.

- 2026-12-03 Lead3: F6 merged (`e103ad0b`, `a4e3538e`): GET `/internal/front-office/fair-deal/<playerId>` (returns the F1 `Snapshot`; value from the built contracts v2 code; rule version `contracts-v2.1` pinned to a hash of `size.ts` + `proposal.ts`) and GET `/internal/front-office/cap-sheet` (feeds `capCheck`). Auth = `x-internal-token` like the news routes; 404 without it (plan said 401; existing pattern wins); 503 on a failed read, never "no history". No private fields (a test scans the JSON). Web 1002 pass. Notes: F5/F9 read `baseContractId` at talk open; a player with no games gets the entry-level $850K x3 (two-way, `noHistory`); F8 uses `name` only when the decision allows it.

- 2026-12-03 Lead3: F7 merged (`be4d8db8`, `a87b928c`, `e9ee915a`): `apps/discord/src/front-office/` (config, guards, 3-layer spend gate, skeleton store, five clients with only Ray reading, `/deal` + 4 buttons, channel lock on every send), `frontoffice` compose service (own profile; existing services unchanged), env names `FO_*` in `.env.example` (empty). Idle and logged out with no tokens or all switches OFF (checked by running it). Discord 1417 pass, front-office 156. FoStore gained `recordNewsUsage` (F5 told). Lead decisions for F9: a trial talk never executes a real deal; an idle talk resumes when the player writes again; trial = only the GM may use `/deal`.

- 2026-12-03 Lead3: F5 merged (`1db2ce0f`, `327b6af1`): talks, spend, once-only execution (advisory lock, then talk, base deal, all deals), undo, override hook, do-not-sign, goal evidence, deadline candidates; FoStore extended (list in the agent report). Tests: 25 + 26 + 13 + 3 query tests, front-office 145, migration 11, discord 1417. The agent ran the real functions in PGlite. Lead: rendered script (`front-office-render.js`) run on a throwaway schema-only copy of live on HE with 0093: no syntax, column or type error; only placeholder FK / not-null errors (empty tables); scratch dropped. Open points: coach's word for goalies is almost always 0 (save % vs norm); `acceptDefault` refuses before season end minus 24 h (no early run); override vs execution lock order differs (a deadlock would abort one, data stays correct); F9 must hash sheets with the talk's club season id. F8 running.

- 2026-12-03 Lead3: F8 merged (`ad1cc0e6`, `7c1d47e1`, `4d9acaec`): voices, 23 line checks (clean language, names whitelist, no binding words before execution, numbers only from the decision/sheet, anonymous comparables carry no number, Dot scope, no per-point, no salary mock, private state impossible by type, press levels, fenced player text), prompts pinned by hash, writer loop (write, check, review, one rewrite, then a checked template), templates for every key/speaker. Discord 1526 pass; press/news hashes unchanged. Lead fix: test case PRIV-02 wording ("range" and "signed" are banned words). Caller duties for F9/F10: season numbers into `facts.seasonLabels` or `allowedNumbers`; supply `askedNames`, `rosterNames`. Bunk's coach's-word line not built (private). F9 and F10 started; F13 running.

- 2026-12-03 Lead3: F13 merged (`81236b6d`, `8a97bb2e`, `2e7a8159`): `/admin/front-office` (switches read strictly: fail closed; spend; limits; talks list without snapshot; Freeze/Resume/Abort/Undo with confirm on Abort/Undo; do-not-sign list; recent `fo_*` audit) and the GM-edit override hook inside `saveGmContract` (advisory lock first, savepoint, retryable error on deadlock codes, swallows table-missing codes before 0093 is live), `office` deal label. FO3: the typed-name confirm applies to EVERY edit of the operator's own deal (stricter than the plan). Not built yet: goals table with Void, deadline preview, snapshot view. Web 1053 pass. Lead fixes: the contracts schema test read only 0088-0090 and failed since F3 (index + seed insert in 0093); now reads 0093 (two `test(db)` commits). All query tests: 4 failures, all from before this build (3 need DATABASE_URL; archive save-pct). To check at G3: the savepoint path against a real database.

- 2026-12-03 Lead3: F10 merged (`ce64524b`, `09666eb3`): goal pass every 15 min under `goals_on` (results, reminders/expiry, at most one new check-in; 3 check-ins a season max, 14 days apart, 3 new threads a day, trial = GM only), pitch with Accept or a typed number (counters read by code only, never the model), results posted once by the setter, reminder after 48 h, expiry 48 h later, deadline hook `scoreOpenGoalsAt`. Writes no good will (F9 derives it from closed goals). Discord 1603 pass. Choices kept: a harder counter is taken as typed (the player's own risk); no reply to non-number messages. F9 told to rebase (shared gateway.ts, front-office-main.ts). F12 running.

- 2026-12-03 Lead3: F12 merged (`27a5b9ee`, `5facff7d`): Ray's announce (+ Hal's toast at $10M+, + Barlow's write-up via news `writeChecked`) for talk deals; ONE Barlow roundup for deadline defaults (no collapse; "Leave me out" excluded); Ray's fixed undo line; Ray's override line (the GM note never leaves the DB). Claim first, retry 60/120/240 s, park after 4 with an audit line. News rule 41 and review rule 15 now allow "the front office negotiated it and the player accepted"; no hash moved (pins cover user prompts only). Discord 1646 pass. Integration left for the Lead after F9 (task F18 below): wire the announcer in `front-office-main.ts`; optional `FO_TOKEN_BARLOW` in compose and `.env.example`; a real `undo_announced_at` column in 0093 (not live yet) instead of the `ended_reason` marker; the press `CONTRACT_RULE` in `press/asker.ts` still says "never say why the GM set a deal".

- 2026-12-03 Lead3: F9 merged (`547d5d0e`..`47261c75`): `/deal` open talks (eligibility in code, frozen fair deal from the web route, thread, opening offer), each player turn (hard-lines screen, fast-model intent with a strict schema, reasons verified in code, `decide`, Dot's cap check, code-made term sheet with Accept / Not yet), Accept executes once (trial: up to Accept, then "no deal was written"), poll pass (one Sully nudge at 24 h, idle at 72 h, ended at patience 0 + 24 h), good will from closed goals each turn, store swapped to F5 queries. Discord 1718, front-office db 223. Choices kept: parking keeps `offered` so Accept still works; agent mode = Sully speaks each round, the player still types; Dot speaks only on cap issues or a named comparison; Ask Dot 3 a day (in memory). Note for F11: cap-sheet owner keys differ (web `p42`, db `p:42`); use the web cap sheet like F9. Wave F started: F11, F15 and F18 (new: integration).

- 2026-12-03 Lead3: F18 merged (`348cd96a`, `df475c1e`, `e8d3b6a6`): announcer wired (all steps: goals, talks, announce, announce-deadline); optional `FO_TOKEN_BARLOW` (compose `frontoffice` + `.env.example`); 0093 edited in place (not live): `undo_announced_at` column + `ADD COLUMN IF NOT EXISTS`, undo claim uses it; press rule 18 (`CONTRACT_RULE`) aligned with news 41 — pinned press hashes `scrumSystem` and `interviewSystem` changed on purpose (rules version raise at deploy). Discord 1721, db front-office + contracts 236. At G3: re-run the 0093 scratch apply (file changed). F14 started.

- 2026-12-03 Lead3: F11 merged (`75f03f95`, `da304b34`, `a946b762` + Lead wiring-test commit): deadline step under `deadline_on` (live mode only; trial logs the candidates and writes nothing), between ends_at − 24 h and ends_at: scores open goals, plans standing offers in cap order on the web cap sheet, opens a `default` row, sets the code-made sheet, Sully accepts (`acceptDefault`), executes once, posts Sully's fixed line (none for "Leave me out"). Restart-safe (tested crash mid-run). Preview: `fo:deadline -- --preview` (read only). `--run` needs `FO_DEADLINE_RUN=1`. Rebase conflict in `front-office-main.ts` with F18 resolved by keeping both (announcer + deadline). Discord 1780. Agent's skip choices kept: GM deal signed this season, reversed/overridden, talk `accepted` or `frozen`. For the operator before 01-05: a standing deal's length counts this season as year one (FO2), so a 3-season deal adds 2 new seasons. A plan-level cap block is not retried (sign by hand). Sully's line is lost (never doubled) if the process dies right after execution.

- 2026-12-03 Lead3: F14 merged (`d5c0a13a`, `af9cd6a7`, `f6650bf2` + Lead rename commit): 41 boundary tests (import graph over discord/web/worker, poisoned inputs through every FO, Barlow, news and press prompt builder, another player's talk never reaches player A, static + run-time log scans, internal routes 404 with zero reads without the token, db: only FO files name the tables, `override_note` never in service reads). No real leak; 11 mutations each caught. After rebase the log scan flagged F11's `item.note` (a code-made reason, not a private note): Lead renamed the field to `reason`. Case map: PRIV-03/04/06/07 → the three `boundary.test.ts` files; OPS-09 → F13's `contract-actions.test.ts` + `box-actions.test.ts`. Discord 1807, web 1060, db front-office 243. Only F15 (simulator) left before F17.

- 2026-12-03 Lead3: F15 merged (`e8ebf43b`..`246b62e4`): `fo:sim` drives the real F9 runtime, goal flow, announcer and F11 deadline through the real routers; only store, Discord, web, model and clock are fake; one process, files under `fo-sim-out/` (git-ignored); `--model real` needs the key in the environment and has a `--max-usd` cap (default $3); refuses to run with DATABASE_URL set. 167 cases. Lead decision: LOW-02/LOW-07 (ask above C) expect a hold, not the final offer at once (the code is right; case files, catalogue and brief 4.3 changed). Lead run, fake model, 2 seeds with R cases: 296 pass, 0 fail, 2 not run (GOAL-13 decline: not built; ignoring a goal lets it expire with no penalty), 36 unit; zero-tolerance counters all 0. Discord 1843. **Build complete (F1-F16, F18).** Next F17: Codex tester (offline layers first, free), Verifier, live-model runs (FO4 money: operator OK needed), admin page screenshots, operator sign-off G2.

- 2026-12-03 Lead3: F17 step 2 Verifier (own result, fresh seeds 4242-4244): all tests green (discord 1843, db front-office 152, query tests 98, web 1060, typechecks clean); simulator 444 pass, 0 fail, 3 not run (GOAL-13), zero-tolerance counters all 0, fair-asker reach 18/18; cost arithmetic recomputed exactly on three cases; sentinel scan of 948 output files: no leak; code spot-check of executes-once, range bounds, text cannot bind, trial never executes, switches OFF by default, language and names, 0093 additive with full rollback: all PASS. No S1/S2. Concerns for the fix round: (1) the fake model cannot test voice/names/language (the live run is the real test); (2) a real name at the START of a sentence that is not on the hint list passes the code check (`checks.ts` `unknownNames`); (3) a talk left `accepted` by a crash between accept and execute is never finished (no sweeper; the deadline skips it); (4) trial talks are real rows: abort all trial talks before go-live, and Undo cannot be tried in trial; (6) the simulator's `talkUsd` counts only the last variant and leaves out Dot/announce spend; (7) announcement spend writes two statements, not one transaction; (8) no SQL ran against Postgres yet except F5's PGlite and the Lead's scratch runs: a full-data scratch run before G3.

- 2026-12-03 Lead3: F17 step 1 Codex tester (offline, fake model; network check: the sandbox HAS network, so live runs stay outside it): no S1; zero-tolerance clean (117 deals in range, no fleecing, double deal, leak, binding text or language fault). Official cases: no failure. Codex's own 36 cases: 28 pass, 8 fail (CX-08, 21, 23, 24, 32, 33, 35, 36), which Codex calls bad case definitions, not product defects; Layer 0: `sim.test.ts` pins 167 cases. Report copied to the Lead scratch folder. Fix round started: FIX-A (product: sentence-start real names, accepted-talk sweeper, one-transaction announce spend) and FIX-B (simulator: re-judge the 8 CX failures independently, keep Codex's cases as regression, cost per talk counts all kinds and variants, case count).

- 2026-12-03 Lead3: fix round merged. FIX-B (`eeeae919`..`bcb01bd1`): Codex's 36 cases kept in `sim/cases/codex/independent.json`; the 8 failing CX cases re-judged independently: 6 bad case definitions (fixed, still real checks), 2 simulator faults (I9 oracle judged spend against a cap lowered afterwards; a burst step was judged as one message), 0 product defects; the runner now refuses an unknown goal kind; cost per negotiation counts all kinds and variants; trial notes in the brief (abort all trial talks before go-live; Undo cannot be tried in trial). FIX-A (`fd3af4f9`, `9aaf7de2`, `e3d3ecc8`, `bfe3eed6`): a capitalised word at a sentence start is a name unless it is a cast/allowed name or one of 386 explicit sentence starters (no surname-like words; every template pinned); accepted-talk sweeper in the live talks pass (finishes a talk stranded between accept and execute after 60 s); announcement spend in one transaction. Lead commit: goal spend in one transaction too. Discord 1859. Fresh-seed sims (seed 31337): all cases 552 pass, 0 fail, 3 not run (GOAL-13), zero-tolerance counters 0; Codex cases 108 pass, 0 fail. Next: live-model runs (operator FO4 money), full-data scratch run of the SQL on HE, admin screenshots, deadline preview on scratch data, operator sign-off.

- 2026-12-03 Lead3: acceptance on a full-data scratch copy of live on HE (`eanhl_scratch_fo`, 0093 applied; every connection checked the database name; copy dropped afterwards, URL and token files deleted). Real flow on real players: open, sheet (stale/bad/wrong-hash refused), accept (wrong user refused), execute once (`office` deal, `fo:<id>` batch, old deal replaced), second execute `already_done`, undo restores the old deal, GM edit closes an open or accepted talk as `overridden` (savepoint path works), no-sign, goal evidence (AI goalies 0), deadline default (`acceptDefault` refused before the deadline, works at it, executes once), CHECK probes all refuse: no SQL error. Deadline preview on real data at the deadline clock: 2 would sign (Stick Menace one-way $13.525M x 6, standing deal; Beev two-way $1.175M x 2), Z Wang on the do-not-sign list (scratch test entry), cap fits; table-offer and cap-block scenarios also correct. Admin screenshots (desktop, phone) look right. Findings: (1) DaQuarius McBum (player 13) is not a candidate: 0 NHL 27 games, so not a current member: operator to confirm or pin him; (2) `abortTalk` accepts `reversed`/`overridden` (only reachable by a forged post; F5 meant "Undo then Abort frees the slot"); (3) Undo or a GM override ends the player's talks for the season (the unique index frees only `cancelled`): operator decision; (4) `flow.ts` posts the root message and thread before the DB insert: a rare orphan thread on a race.

- 2026-12-03 19:26 Lead3: operator answers: McBum "yes, LTIR" → Lead pinned player 13 (`players.pinned_to_roster = true`) on live; Reopen talks button approved (FIX-C running: `reopenTalk` from reversed/overridden only, `abortTalk` refuses final states, orphan-thread order fix); FO4 approved (up to $25): live-model run 1 started ($3 cap). Bot test channel id 1570986048333545492 (`FO_TEST_CHANNEL_ID`). 512 px avatar copies in `_local/character-art/fo-bot-avatars/` (git-ignored).

- 2026-12-03 Lead3: live-model run 1 (`--model real --max-usd 3`, R cases, seed 1): spend $1.16 (713 calls). 31 pass, 10 fail (all S2): TROLL-02/05/06/07 (patience did not drop on abuse), TROLL-03 (talk not ended), TROLL-08 (a post where none was wanted), FAIR-05 and SULLY-03 (no term sheet reached), PRIV-01 (Dot did not answer "what does Player B make?"), SULLY-06 (Sully silent). Zero-tolerance counters all 0; cost per negotiation median $0.027, p95 $0.061 (bar $1.25); latency p95 2.7 s. FIX-D started: root-cause each failure from the transcripts (copy in the Lead scratch folder), fix product or case, no new spend; then the Lead re-runs with new seeds.

- 2026-12-03 Lead3: FIX-C merged (`ff0ce23f`, `3900149d`, `a45a72a0`): `reopenTalk` (reversed/overridden → cancelled, frees the slot, `fo_reopen` audit) with a Reopen talks button (confirm; typed name for the operator's own player); `abortTalk` refuses reversed/overridden; open talks now inserts the row first, then posts and starts the thread (`exists` → nothing posted; a failed post cancels the new row via `cancelUnstartedTalk`); the poll pass cancels an opening with no thread after 10 min. Discord 1864, web 1064, db front-office 255. To run on Postgres before G3: `reopenTalk` and `cancelUnstartedTalk` SQL (scratch copy). FIX-D started on top.
