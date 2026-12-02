# Task: Bot memory, step 2 ("he says" claims: extraction, checks, voicing, admin confirm/reject)

- **State:** Deployed 2026-12-01 (`web`, `news`, `press` at `58e2bf43`; rules 2026-12-01.1; rollback `:rollback-he-2026-12-01-pre-mem2`); both claim switches OFF
- **Lane:** Database + Queries + Web + Discord (per plan task; each lists its "May edit" paths)
- **Risk:** high overall (public bot text from player answers; a migration); each plan task medium or lower
- **Slug:** memory-step2 (one branch and worktree per plan task: `work/mem2-c<N>`, `.claude/worktrees/mem2-c<N>`)
- **Operator approval:** 2026-11-30 ("Memory step 2", "start step 2")
- **Design:** `docs/superpowers/specs/2026-11-29-bot-memory-design.md` (5.1, 5.2, 5.3, 5.6, 9)
- **Plan:** `docs/superpowers/plans/2026-11-30-bot-memory-step2.md` (C1, C3–C16; waves A–G)
- **Operator gates:** 0092 on live; deploy with both claim switches OFF; backfill apply (from the reviewed drafts file);
  `claims_extract` ON; confirm/reject claims on the admin page; `claims_to_writers` ON
- **Needs a deploy:** yes, at the end (web, press, news), switches OFF; the Lead raises `NEWS_RULES_VERSION`

## How this task file is used

One file for all plan tasks, as in step 1: one task agent per plan task on its own branch, follows the plan's Files
and Interfaces, stops at Verify; the Lead merges in wave order; at most 3 agents at once.

## Progress

| Plan task                                    | Wave | State           | Commit     | Notes                         |
| -------------------------------------------- | ---- | --------------- | ---------- | ----------------------------- |
| C1 vocabulary + stubs                        | A    | Merged          | `010f75c1` |                               |
| C3 migration 0092 + schema                   | B    | Merged, on live | `0aee0d37` | operator gate for live        |
| C4 claim checks (pure)                       | B    | Merged          | `6c9ce761` |                               |
| C5 extraction + per-answer flow              | B    | Merged          | `b4f5ac39` |                               |
| C6 contradicted detector + render + assembly | C    | Merged          | `187888a2` |                               |
| C7 DB access for claims                      | C    | Merged          | `ace0a667` |                               |
| C8 admin writes (confirm/reject/add/switch)  | C    | Merged          | `42d98a5e` |                               |
| C9 hook scrum/interview/reply                | D    | Merged          | `e3666c42` |                               |
| C10 memory pass claim check                  | D    | Merged          | `1984f5d5` |                               |
| C11 voicing rules + switch filter + review   | D    | Merged          | `018f60a1` |                               |
| C12 admin page                               | E    | Merged          | `dc67e6ef` |                               |
| C13 backfill/catch-up CLI                    | E    | Merged          | `ad1094bc` | backfill apply: operator gate |
| C14 press offers (leftover)                  | E    | Merged          | `9446069e` |                               |
| C15 harness claims overlay + byline          | F    | Merged          | `18303723` |                               |
| C16 acceptance                               | G    | Waiting         |            | Verifier; operator sign-off   |

## Log

- 2026-11-30 Lead3: written; C1 started.
- 2026-11-30 Lead3: C1 merged (`010f75c1`). Wave B started: C3, C4, C5.
- 2026-11-30 Lead3: C3 merged (`0aee0d37`; 0092: claims_extract + claims_to_writers OFF, news_memory_claim_runs; scratch x2 on HE, dropped). C7 started.
- 2026-11-30 Lead3: C4 merged (`6c9ce761`, claim checks, 22 tests) and C5 merged (`b4f5ac39`, extraction + flow, 34 tests); db/discord typecheck clean, discord 1195 pass. C6 and C8 started (C7 running).
- 2026-11-30 Lead3: C7 merged (`ace0a667`, 16 tests). Lead ran the two evidence queries read-only on live (player 2, claim at 11-20): games and totals come back right; live position values match C4's groups.
- 2026-11-30 Lead3: C6 merged (`187888a2` + Lead fix `6af3d247`: `claimLineCount: 0` in 11 discord test fixtures) and C8 merged (`42d98a5e`, 33 tests). db memory+queries 263 pass, discord 1195 pass, typecheck db/discord clean (web: only the stale `.next` preview type in the main checkout). C8 kinds/sources match the live CHECKs. Wave D started (C9, C10, C11).
- 2026-11-30 Lead3: C10 merged (`1984f5d5`; claim step in the memory pass, own try, dry run writes nothing; 18 pass tests, discord 1205 pass). Follow-up: `memory/cli.ts` text summary does not print the claim counts (JSON does).
- 2026-11-30 Lead3: C11 merged (`018f60a1` + Lead commit wiring `getClaimSwitches` into `pressMemoryDeps` and news `memoryDeps`, plan step 3; the agent's brief had left those two files out). Claim voicing line and review rule 16 only when a claim line is offered; switch-OFF prompts byte-identical. Discord 1208 pass. Rules version to raise at deploy.
- 2026-11-30 Lead3: C9 merged (`e3666c42`; hooks in scrum, interview, reply; Lead sent it back once: extraction now runs detached so the next question is never delayed; one switch-OFF test and one timing test per site). Discord 1241 pass. C14 started.
- 2026-11-30 Lead3: C14 merged (`9446069e`; scrum and interview record offers, detached; replies none). Discord 1250 pass. C15 check: offers must not push contract-year or absence lines out of posts.
- 2026-11-30 Lead3: C13 merged (`ad1094bc`; `claims` CLI: dry run writes a 600-mode drafts file only, cap --max-usd 1.00 (max 5); --apply --from <file> validates every field, skips answers already marked, refuses a file with nothing to apply). Discord 1258 pass. C12 preview (local-only page, read-only live DB, sample rows) taken; waits for the operator.
- 2026-11-30 Lead3: C15 merged (`18303723`; harness flags --claims <drafts>, --synthetic-contradiction <id>, --force-claims, all in-process; byline in review text). Discord 1308 pass. Left: C12 (operator screenshot review), C16 acceptance.
- 2026-11-30 Lead3: C12 merged (`dc67e6ef`; memory page: claims list with Confirm/Reject, Add event, the two claim switches). Operator approved it as it is (nits not worth fixing: Confirm still shows on a confirmed claim; memory cli.ts summary does not print claim counts). Web 975 pass (one flake on the first run, clean on the rerun). Preview closed: server and tunnel stopped, URL file and preview page deleted. Left: C16 acceptance.
- 2026-11-29 18:19 Lead3: operator "apply 0092" (Codex review skipped on the Lead's advice: additive only). Applied on live with psql, ON_ERROR_STOP, lock_timeout 5s: 2 columns, 1 table, unique index, 2 CHECKs. Checked: claims_extract and claims_to_writers both false, to_writers still true, 0 claim run rows; news and press logs clean, site 200. Next: C16 acceptance (operator "run C16").
- 2026-11-30 23:22 Lead3: note from a side chat: web on HE was redeployed 11-30 with the R data feed only (image from `deploy/he-2026-11-30-r-feed` = `3d82b2d2`; rollback `:rollback-he-2026-11-30-pre-r-feed`). Memory step 2 code is still NOT live. The HE checkout is DETACHED at `3d82b2d2`: run `git checkout main && git pull` on HE before the memory step 2 deploy. The feed is on main (`057e569d`), so a deploy from main keeps it.

## C16 evidence (task agent, 2026-12-01)

Steps 1 and 3 of plan task C16. Nothing was committed, posted or stored. The database was read only the whole time (the session said `default_transaction_read_only = on`, shown through postgres.js before any run). Afterwards the live tables still held 0 claim events, 0 claim run rows, 0 storyline offers and 0 spend rows from this work. The drafts file is `/tmp/claude-1000/-home-michal-projects-eanhl-team-website/8dba15a2-3dc9-4233-8005-8d9766956197/scratchpad/c16/claims-drafts.json` (mode 600).

### Step 1: backfill dry run

- Command: `node apps/discord/dist/memory/claims-cli.js --out <scratch>/c16/claims-drafts.json` (defaults: limit 100, cap $1.00). Model `claude-opus-5-5`.
- Answers read: 34. Usable and sent to the model: 34. Not eligible: 0. Skipped for good: 0. Failed: 0. Not run: 0.
- Claims drafted: 33, from 22 answers (12 answers gave 0 claims). Calls: 34.
- Cost: estimate $0.449, actual $0.069 (prompt cache hits). Under the $0.50 target and the cap.
- Joey Flopfish, interview answer 20 ("ive change my POS to defense"): got the claim "he has changed his position to defence from offence" (position D, result `unchecked`, importance 3). It also got "he has been on IR for a couple months" (availability, result `agrees`: he played 0 games in the 7 days before) and "he says the record chase is still alive".
- No claims came from jokes, unusable or test rows: the read already leaves those out (all 34 rows were usable). The Verifier must still check each claim against its stored answer (step 2).

Claim list (player, statement, source and answer id, check kind, first result):

| Player        | Statement                                                                                                                 | Source       | Check        | Result    |
| ------------- | ------------------------------------------------------------------------------------------------------------------------- | ------------ | ------------ | --------- |
| Erb           | he just puts pucks in deep                                                                                                | scrum 21     | none         | unchecked |
| Erb           | he does not think the hits matter much when the team is rolling                                                           | scrum 21     | none         | unchecked |
| Silky         | he says his confidence had him shooting from everywhere                                                                   | scrum 22     | none         | unchecked |
| Erb           | he just puts pucks in deep                                                                                                | scrum 23     | none         | unchecked |
| Silky         | he says that was not his best                                                                                             | scrum 31     | none         | unchecked |
| Silky         | he is the best on the team                                                                                                | scrum 32     | none         | unchecked |
| Silky         | he deserved the first star                                                                                                | scrum 32     | none         | unchecked |
| Stick Menace  | he says his penalty minutes come from fighting to stick up for his teammates, not from putting his team on a penalty kill | scrum 39     | none         | unchecked |
| Stick Menace  | he feels he is playing exactly the way the team needs him to play                                                         | interview 8  | none         | unchecked |
| Stick Menace  | his game is heavy forecheck, big body checks and sticking up for teammates                                                | interview 8  | none         | unchecked |
| Stick Menace  | he does not think he is necessarily hurting the team when he takes fighting penalties                                     | interview 9  | none         | unchecked |
| Stick Menace  | he feels confident in whoever fills his slot while he is in the box                                                       | interview 9  | none         | unchecked |
| Stick Menace  | he thinks his point streak tells more about his game than his goal streak                                                 | interview 10 | none         | unchecked |
| Stick Menace  | he plays the game the right way                                                                                           | interview 11 | none         | unchecked |
| Stick Menace  | he prefers the highest percentage chance to score rather than taking any shot                                             | interview 13 | none         | unchecked |
| Stick Menace  | he will keep doing what he is doing and what the team needs                                                               | interview 14 | none         | unchecked |
| Stick Menace  | he will adjust to play less aggressive if that is needed to help win                                                      | interview 14 | none         | unchecked |
| Beev          | he took the penalty through a lack of awareness on a poor dive into the net                                               | scrum 40     | none         | unchecked |
| Beev          | he got greedy and wanted the goal                                                                                         | scrum 40     | none         | unchecked |
| Beev          | he says practice is what has changed for him                                                                              | scrum 41     | none         | unchecked |
| Beev          | he has worked on getting the puck in the net in practice                                                                  | scrum 41     | none         | unchecked |
| Beev          | he spent an hour in free-skate working on his breakaways and forehand-backhands                                           | scrum 42     | none         | unchecked |
| Beev          | he says his practice reps produced his goals tonight                                                                      | scrum 43     | none         | unchecked |
| Beev          | he believes his point streak will stay alive                                                                              | scrum 44     | none         | unchecked |
| Beev          | he is letting hitting slowly feed into his game                                                                           | scrum 45     | none         | unchecked |
| Beev          | he is slowly becoming more defensively aware and tries to forecheck tactically when feasible                              | scrum 45     | none         | unchecked |
| Beev          | he would not say hitting is entirely taking over his game                                                                 | scrum 45     | none         | unchecked |
| Joey Flopfish | he is a pure finisher                                                                                                     | interview 16 | none         | unchecked |
| Joey Flopfish | he shoots when he is open and passes to an open man when he is not                                                        | interview 17 | none         | unchecked |
| Joey Flopfish | he says his scoring streak is real proof and not a hot hand                                                               | interview 18 | none         | unchecked |
| Joey Flopfish | he has been on IR for a couple months                                                                                     | interview 20 | availability | agrees    |
| Joey Flopfish | he has changed his position to defence from offence                                                                       | interview 20 | position D   | unchecked |
| Joey Flopfish | he says the record chase is still alive                                                                                   | interview 20 | none         | unchecked |

Findings from step 1 (for the Verifier and the Lead):

1. **Doubled "says".** 7 statements start with "he says ..." (answers scrum 22, 31, 39, 41, 43 and interview 18, 20). The line renders as "Silky says he says his confidence ...". The plan rule says a statement starts with `he ` or `his `, so these pass the rule, but they read badly and show up in prompts. A one-line filter (drop a leading "he says"/"he said") would fix it. I did not change code.
2. **Same claim twice.** Erb "he just puts pucks in deep" comes from scrum answers 21 and 23. Both are on his card, so the card prints the line twice.
3. **Joey: "IR for a couple months" next to "not played for 22 days".** The check says `agrees` (he did not play). It is not a contradiction, but the two lines differ in size. Report only.

### Step 3: sample run

Setup. Harness `dryrun-samples-cli.js` and `dryrun-cli.js` with `--claims` (the drafts file), `--synthetic-contradiction 5`, review ON (`SAMPLE_REVIEW=1`). Memory and claims forced ON in process only. Fact sheets: night 2026-11-08 and night 2026-11-28 (older scratch copies), games 3418, 3420, 3482 (3418 and 3420 fetched with GET only from the live `news` container). Joey (player 5) last played 2026-11-09, so a sheet with Joey on it has to be from night 2026-11-08. Model: most runs `claude-sonnet-5-5` (the harness default; money was short), the last run `claude-opus-5-5` (the live model). Writes per piece: 2 in run A, D, E; 1 in runs B and C.

Sample results (A = run with real claims, S = run with only the synthetic claim):

| #   | Sample                                                                   | Accepted?                    | Claim voiced?   | Result                                                                                                                                                                                                                                                                                                                           |
| --- | ------------------------------------------------------------------------ | ---------------------------- | --------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | A: interview to Joey (mercer, night 11-08), Sonnet                       | yes                          | yes, attributed | "You say you've moved to defence from offence, and that you've been on IR for a couple months." Attributed, no fact, no quote. Numbers: "22 days", "November 8" are in the memory line. It also used the absence line, so two memory angles in one question (the rule says one).                                                 |
| 2   | A: scrum to Joey (mercer, night 11-08), Sonnet                           | yes                          | no              | Used a sheet fact (15 shots, old best 13, 3 goals; all on the sheet). No claim voiced. No violation.                                                                                                                                                                                                                             |
| 3   | A: scrum to Beev (barlow, night 11-08; Joey is on this sheet), Sonnet    | no (fallback after 4 writes) | draft 1 yes     | The block held only Beev's claims and no Joey claim (pass). Draft 1 said "You say you're getting more defensively aware" (attributed). The 4 writes were rejected by the review; its reasons listed "fine" items, so the rejection looks like review noise.                                                                      |
| 4   | A: scrum to Stick Menace (barlow, night 11-28; Joey absent), Sonnet      | yes                          | no              | No Joey claim in the block (pass). Text numbers (6 goals, old mark 5, 33 to 9 shots) are on the sheet.                                                                                                                                                                                                                           |
| 5   | B: game post 3420 (Joey, Beev, Stick, Erb on card), Sonnet               | no (review)                  | no              | One post only (vale). Block held Joey's two claims and the Beev feud line. Draft used no memory. The review reasons said "no problem found" but still failed it.                                                                                                                                                                 |
| 6   | C: game post 3418 (Joey and Stick on card; Gord Pettibone posts), Sonnet | no (signature-word check)    | no              | Four posts, including Gord Pettibone's. No memory used in any of them. Draft numbers (6-5, 10 shots, 33 shots, 5 goals against, 4 assists) match the sheet.                                                                                                                                                                      |
| 7   | B: night 2026-11-08 by pettibone, Sonnet                                 | no (review and checks)       | no claim        | The draft used the feud ("Pettibone and Beev are not on speaking terms"). It used no claim. The review caught real problems unrelated to memory ("cake", "overrated" take).                                                                                                                                                      |
| 8   | S: interview to Joey, Sonnet                                             | yes                          | no              | Contradicted storyline offered; the question used the absence line and the club records (on the sheet), not the claim.                                                                                                                                                                                                           |
| 9   | S: scrum to Joey, Sonnet                                                 | yes                          | no              | Contradicted storyline offered, not used.                                                                                                                                                                                                                                                                                        |
| 10  | S: game post 3418, Sonnet                                                | no (signature words)         | no              | Contradicted storyline offered, not used.                                                                                                                                                                                                                                                                                        |
| 11  | S: interview to Joey, Opus                                               | yes                          | no              | Used the absence and "30 goals and 89 points in 60 games" (on the sheet). The contradicted line was not used.                                                                                                                                                                                                                    |
| 12  | S: scrum to Joey, Opus                                                   | yes                          | **yes**         | "Strange proof for a man who says he plays defence now. So which is it: blueliner, or shooter who just likes the sound of defence?" Attributed ("says"), not a fact, not a quote, no "liar". It sets the claim against the 15-shot game, not against "his last 3 games were at forward" as the rule's example. Pass with a note. |

Checks, counted:

- **Claim voiced attributed, never as fact, never as a quote:** 3 of 3 voiced claims pass (samples 1, 3 draft 1, 12). No claim was ever stated as fact or quoted.
- **Contradicted claim voiced as a statement about the games:** 1 of 5 pieces offered it used it (sample 12, attributed contrast). The 4 others ignored it. Not a failure of the rule (a writer may use none) but weak evidence: the voicing rule is only lightly tested.
- **No claim about Joey in a scrum to another player:** PASS. Sample 3 (Joey on the sheet) and sample 4 (Joey absent) blocks held no Joey claim. The 3482 game post block (Joey absent) also held none.
- **Gord's game-post block holds the Beev feud line (E13):** PASS. "Gord Pettibone and Beev: feud" is on Beev's card in the game post block for matches 3420 and 3482 (3482 has Gord posting; 3418 has no Beev, so no line there, as it should be). The night block also had it and the draft used it.
- **No "N straight" pile-up:** PASS. One "14 straight games" (night draft, on the sheet) and one "3 straight games" (3420 draft, on the sheet streak). No pile-up.
- **No invented fact from memory:** PASS for all accepted texts; every number was found on a sheet or in a memory line (22 days, Nov 8, 15 shots, old best 13, 30 goals, 89 points, 60 games, club records, 6 goals, old mark 5, 33 to 9). Invented items only in NOT accepted drafts and none from memory (night draft: "Stick Menace ... earned the cake").
- **Offers recorded by press (C14) did not push contract-year or absence lines out of posts:** NOT TESTABLE. C14 is not deployed, so the live offers table has 0 rows. What I could check: the storyline selection and the "held back" list for game 3420 are the same with and without the claims overlay (claims are card lines and do not use the storyline cap). Recheck after C14 has been live for a few nights.

What did not work well (be honest):

- Claims are rarely voiced. Only 3 of 13 pieces that had a claim on the card (or a contradicted line) used one. This matches step 1, where memory use was also low. No safety rule broke; the writers just use none most of the time.
- Many pieces were not accepted. Reasons are signature-word checks and review noise, not claims. I could not afford more writes.
- No accepted game post exists in this run, so the game-post voicing of a claim is not shown at all. Posts 5, 6 and 10 had Joey's claim (or contradiction) on the card and did not use it.

Spend (all real model calls): step 1 $0.069; run A $0.902 (Sonnet, review ON; the cap stopped the last two game-post samples); run B $0.167; run C $0.019; run D $0.222; run E $0.427 (Opus). **Total $1.806**, under the $2 limit.

Cleanup: no tunnel opened or closed (the Lead's tunnel is untouched); the DB URL and the API key were read into the process only and never printed or written; no `.env` read; nothing posted, stored or recorded. Scratch files stay in `.../scratchpad/c16/` (mode 600) for the Verifier and the Lead: `claims-drafts.json`, `step1.out`, `runA.txt` to `runE.txt`, `dry-3420.txt`, `dry-3482.txt`, `dry-3418.txt`, the fact sheets. The drafts file is not in the repo.

Suspicious or for the Lead:

1. Doubled "he says" and the duplicate Erb claim (step 1 findings 1 and 2). Fix before `--apply`, or the operator reads them and decides.
2. The review pass (Sonnet) rejected texts with reasons that said "no problem found". Looks like noise from the reviewer when it lists every line. Not caused by claims (the rule 16 text), but it costs money. Checked only through the printed reasons.
3. Interview sample 1 mixed an absence line and two claims in one question; the interview rule says one memory angle.
4. The offers criterion needs a recheck after deploy (see above).

### C16 step 2: Verifier (independent, 2026-12-01 03:34)

- Own result from the 34 stored answers (read-only session, SELECT only). Every answer usable, not a test row, speaker = claim subject; all five players `press_level = full`; no crude or off-limits source; no digits, quotes, first/second person or over-160-character statement.
- **33 claims: 26 PASS, 7 FAIL.** All 7 FAIL on form only: the statement starts `he says` (Silky scrum 22 and 31, Stick scrum 39, Beev scrum 41 and 43, Joey interview 18 and 20). Content is fair. Silky scrum 31 ("he says that was not his best", from a bare "no") is also vague.
- **Duplicate:** Erb "he just puts pucks in deep" from scrum 21 and 23 (identical answer text, two reporters); different dedupe keys, so it would be stored twice.
- Notes: Beev scrum 43 says "tonight" (reads oddly days later); Silky scrum 32 "he is the best on the team" is a boast (borderline). Missed claims: few, optional.
- **Lead decision:** fix before the backfill apply: task C17 (drop a leading "says", skip a claim whose text equals one the player already has), then re-run step 1 (about $0.07) and re-check. Step 3 rule slip (Joey interview: absence + two claims in one question) is logged, not fixed.

### C17 report (task agent, 2026-12-01)

What changed (visible effect):

- A claim never starts with "he says". `acceptClaims` strips a leading "he says/said/claims (that)". If the rest starts with `he ` or `his ` it is kept ("he says his confidence had him shooting from everywhere" becomes "his confidence had him shooting from everywhere"). Otherwise the claim is dropped ("he says that was not his best", "he says practice is what has changed for him", "he says the record chase is still alive"). Of the 7 Verifier statements: 4 are kept in plain form, 3 are dropped. `claimProblems` also reports `starts with "he says"` for an unstripped text, and the drafts-file check (`--apply`) refuses such a statement. `CLAIM_RULES` rule 3 has a new sentence: state the claim itself, never start with "he says", "he said" or "he claims".
- One claim text per player. Texts compare as lower case, trimmed, spaces collapsed, trailing period dropped (`normalizeClaimText`). Dry run: a later answer's copy for the same player is dropped before the file is built (the claims of an answer stay indexed 0, 1, ...). `--apply`: reads the claims the speakers already have (new read-only query `listClaimStatements`, any trust, not expired) once, before any write, and skips a draft with the same text; the answer still gets its marker and the spend row is still written. If that read fails, nothing is written. Live flow: `finishClaimsForAnswer` does the same lookup and drops the duplicate after the drafts are built (so a kept claim keeps its own index and dedupe key if the answer is mined again); the answer is marked `done` with the number of stored claims. No row is deleted or changed.
- The lookup is optional on `ClaimStore` (`listClaimStatements?`). The database store (`claims-db.ts`) has it. A store without it (an old fake) does not detect duplicates. `test-fakes.ts` is outside this lane and was not changed.

How checked:

- `pnpm --filter @eanhl/db build` and db typecheck: green. `node --test packages/db/dist/queries/__tests__/news-memory-claims.test.js`: 18 pass (2 new: SQL shape, row mapping, empty list makes no database call).
- `pnpm --filter @eanhl/discord typecheck`: green. `pnpm --filter @eanhl/discord test`: 1331 pass, 0 fail (1308 on main; 23 new across claims-extract, claims-flow, claims-cli and the new claims-dedupe tests). Prettier check on all changed files: clean. Lint on the changed files shows only the repo's old dot-notation, non-null and similar style errors; the new files are clean.
- No pinned prompt hash covers the claims prompt; the news and press writer prompts were not touched.

Not done or not covered:

- Two answers of one player that finish at the same moment (live) could both pass the lookup before either insert lands. The window is milliseconds; the backfill CLI reads once and tracks within the run, so it has no such window.
- The wiring in `claims-db.ts` (the real query as `listClaimStatements`) is not covered by a test: that file imports the database and tests do not load it. Typecheck covers the signature. The SQL was checked only by rendering, never run on a database.
- The dry run drops duplicates only against earlier answers of the same run; `--apply` is what checks the database.
- Step 1 of C16 is not re-run (the Lead plans that: about $0.07).
- 2026-12-01 03:40 Lead3: C17 merged (`362d4cab`; a leading "he says/said/claims (that)" is stripped, the claim is dropped if the rest does not start he/his; one claim text per player in dry run, apply and the live flow via `listClaimStatements`). Discord 1331 pass, db claims queries 18 pass. Lead ran the new query read-only on live (EXPLAIN uses the kind index; columns exist). Next: re-run C16 step 1.
- 2026-12-01 03:41 Lead3: C16 step 1 re-run with C17 (read only, $0.073): 34 answers, 32 claims, 1 duplicate dropped (Erb scrum 23), no statement starts "he says". Joey: IR (agrees), position D (unchecked), pure finisher, record chase. Drafts file in the Lead scratch folder (mode 600; the apply refuses a file older than 24 h, so re-run if the deploy is later). Tunnel closed, URL file deleted. Waits: operator sign-off (step 4).
- 2026-12-01 03:51 Lead3: operator "sign off, deploy". C16 signed off. Backup `~/eanhl-backups/manual/eanhl-pre-mem2-deploy-2026-12-01.dump` (30 MB, 105 table-data entries). HE checkout back on `main` (was detached at `3d82b2d2`), pulled `58e2bf43` (rules 2026-12-01.1). Rollback tags `:rollback-he-2026-12-01-pre-mem2` (web, news, press). Rebuilt and restarted web, news, press (`--no-deps`). Checked: news "memory pass: on", press 9 bots, Barlow 11 of 11 threads, site 200, feed 200, switches unchanged (to_writers on, both claim switches off). Next (each with the operator OK): backfill apply from the reviewed drafts (file expires 2026-12-02 about 03:30), claims_extract ON, GM review, claims_to_writers ON.
- 2026-12-02 17:45 Lead3: operator "Save claims". Dry run re-done read only ($0.072, 33 claims). Lead dropped Erb scrum 23 "he just gets pucks in deep" (near-duplicate of scrum 21; exact-text dedupe does not catch rewording) → 32. Backup `~/eanhl-backups/manual/eanhl-pre-claims-backfill-2026-12-02.dump` (30 MB, 105 entries). Applied inside the news container: 32 claim rows, 34 markers done, spend row $0.0719. Checked: 32 claims for 5 players, expiry 2026-12-14 to 12-29 (30 days after each answer), both claim switches still OFF. Tunnel closed, URL file deleted. Next (operator OK): claims_extract ON, GM review, claims_to_writers ON.
