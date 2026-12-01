# Task: Bot memory, step 2 ("he says" claims: extraction, checks, voicing, admin confirm/reject)

- **State:** Running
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
