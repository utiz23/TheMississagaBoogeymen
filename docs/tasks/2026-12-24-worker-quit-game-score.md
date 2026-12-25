# Task: Quit games: use EA's raw goal count when EA's score leaves out a goal

- **State:** Deployed 2026-12-24 18:19 (`worker` + reprocess of 4 games)
- **Lane:** Worker (`apps/worker/src/transform.ts`, `apps/worker/src/reprocess.ts`)
- **Risk:** medium (changes stored scores; live write)
- **Slug:** dnf-raw-score (branch `work/dnf-raw-score`), done by the Lead
- **Operator approval:** 2026-12-24, by voice via the engine Lead ("Let's go with your suggestion"), then in the Lead's
  chat: "All 4 games" (971, 3397, 3444, 3464)
- **Needs a deploy:** yes: `worker`, then reprocess of the 4 games only (live write; backup first)

## Goal and visible result

Game 971 (2026-05-22) shows 4-1; the video shows 4-2. EA's club `score` leaves out the quitting player's goal; EA's
`gfraw`/`garaw` and the player lines say 4-2. New rule in `quitGameRawScore` (transform.ts): when either club has
`winnerByDnf` = 1, EA's score is not a 3-0 / 0-3 forfeit, and the raw count equals the player-line goals on both
sides, the raw count is the score. Run on all 452 stored payloads (main PC, no database): 448 unchanged, 0 failed, 4
changed: 971 4-1 → 4-2, 3397 4-1 → 4-2, 3444 4-1 → 4-2 (the engine's video reading also says 4-2), 3464 2-5 → 3-5 (DNF).
Game 2684 (raw 5-4, player lines 5-2) and the 48 forfeits stay. `reprocess --ea-match-id A,B` reprocesses only named
payloads.

## Checks

- `apps/worker/src/transform-dnf-score.test.ts` (6 tests: 971 shape, 2684 shape, 3-0 and 0-3 forfeits, no quit, no raw
  fields; the 971 test failed first) + transform.test.ts: 15/15. Worker typecheck, build, eslint on reprocess.ts clean.
- Live: snapshot of every stored score before and after; only the 4 games may differ.

## Log

- 2026-12-24 Lead5: history check: no earlier decision against the rule (09-12 handoff note on a forfeit-coded 4-1 game;
  D21 is Club Finals). First count (27 differ) used only the NHL 26 club id; corrected to 53 (48 forfeits, 5 real).
- 2026-12-24 18:19 Lead5: operator "All 4 games". Backup `~/eanhl-backups/manual/eanhl-pre-quit-score-2026-12-24.dump` (31.3 MB, 119 tables). `worker` deployed at `5c50402b` (rollback `worker:rollback-he-2026-12-24-pre-quit-score`), 0 restarts. `reprocess --ea-match-id` for the 4 payloads: 4/4 success, aggregates for titles 1 and 7; `ai-goalie-sync-cli`; reprocess once more to rebuild totals after the goalie sync (stable). Before/after of all 452 stored scores: exactly 971 4-1→4-2, 3397 4-1→4-2, 3444 4-1→4-2, 3464 2-5→3-5. CPU goalie lines: 971, 3397, 3444 now 2 GA (one fewer save). Live pages show the new scores. Snapshots in HE `~/eanhl-oneoff/quit-score-2026-12-24/`.
