# Task: Single-game records and personal bests on the fact sheet; reporters lead with them

- **State:** Deployed 2026-11-28 17:35 (`web`, `press`, `news` at `ce695480`; rollback `:rollback-he-2026-11-28-pre-contracts-records`)
- **Lane:** Queries (`packages/db/src/news/`, `packages/db/src/queries/`) + Web (`apps/web/src/lib/news/`) + Discord
  (`apps/discord/src/press/`, `apps/discord/src/news/` prompt rules)
- **Risk:** medium (public bot text; claims "club record" numbers: a Verifier checks them)
- **Slug:** single-game-records
- **Operator approval:** 2026-11-22 00:02 ("D1 D2 yes"; written on the operator's "write the records task")
- **Helper model:** Sonnet
- **Operator gate before merge:** yes (dry-run sample questions)
- **Needs a deploy:** `web` (the fact sheet), then `press` and `news`

## Why (from the game)

Game 3460 (11-21, 4-1 vs Toxic Walrus): Stick Menace had 52 PIM in 21:42 (0 G, 1 A, 1 shot, 4 hits, 5 penalties
drawn). 52 is the most PIM by anyone in any game the site stores (next: 30, 2026-09-12). The scrum asked about
his 14-game point streak and his 1 shot; Dex then read the PIM as a weakness. Player feedback: "Ask about me
being a goon, dont ask me about the 1 point." Cause: the fact sheet flags season-total records, streaks and
milestones, but no single-game record and no personal best, so a routine streak outranks a record night.

## Goal and visible result

1. **Fact sheet:** per game, per player, a "standouts" list: a **club single-game record** (new or tied) and a
   **personal single-game best**, for goals, assists, points, shots, hits, PIM, takeaways, interceptions,
   blocked shots, penalties drawn, and for goalies saves. Each line has the stat, the value, the old record
   and its holder/date, and the scope in words: "most in one game since the site began tracking games (NHL 26,
   January 2026)". Older titles have only season totals: never called a game record.
2. **Reporters:** one rule (scrum writer, interview writer, news writer): a standout on the sheet comes before a
   routine number or a streak. A big PIM line is described as it is (minutes, record), never assumed to be
   good or bad; EA has no fight data, so the bots never say "fight" unless the player or a confirmed
   background fact says it.

## Operator answers (2026-11-22, "D1 D2 yes")

- **D1:** club records count **team members only** (the member-only rule for player pages: EA member list for
  any title, member archive, pinned); **AI goalies out**. Drop-ins never hold or break a club record.
- **D2:** a personal best only from a player's **3rd stored game** on, and only for a value of **2 or more**.

## Operator answer (2026-11-22 16:12, "D6 b")

- **D6:** records and personal bests compare **the same mode only** (3s with 3s, 6s with 6s); the scope words
  name the mode.

## Paths (draft; the task agent may not go wider)

- **May edit:** `packages/db/src/news/contract.ts` (+ test), a new query in `packages/db/src/queries/` (+ test),
  `apps/web/src/lib/news/` (build/load facts, rank, + tests), `apps/discord/src/press/asker.ts`,
  `apps/discord/src/press/interview-asker.ts`, `apps/discord/src/news/prompts.ts` (+ tests), this task file.
- **Must not touch:** schema/migrations, the worker, the score formula.

## Checks

db build; typecheck db, web, discord; web unit; discord tests; db tests by name; prettier; eslint on changed
files. Evidence: the fact sheet of game 3460 shows the 52 PIM club record (old 30) and nothing false; 5
dry-run scrum questions for Stick Menace on game 3460 (no posting).

## Done when (written before the work starts)

- **Done when:** a Verifier recomputes the club single-game maxima from `player_match_stats` and the sheet's
  standouts match for games 3460 and 3 more recent games (0 mismatches); at least 4 of 5 dry-run questions for
  Stick Menace on 3460 lead with the PIM record; checks pass. Reason: a record night must be the first
  question, and a "record" the bots claim must be true.
- **Tolerance for the Verifier:** 0 wrong standouts.

## Log

- 2026-11-21 23:55 Lead3: written from the operator's request and the 11-21 scrum. Read only: game 3460 lines; top
  single-game PIM 52 / 30 / 28.
- 2026-11-22 00:02 Lead3: operator "D1 D2 yes" → Ready.
- 2026-11-22 00:06 task agent: State Running; branch `work/single-game-records`, worktree `.claude/worktrees/single-game-records`.
- 2026-11-22 00:10 task agent: live read-only check: the 30 (2026-09-12) and 28 PIM belong to drop-ins (l Vanna l, Piwit Legend), so under D1 the members' old PIM record is 25 (SCOOT BOY 42, night 2026-01-04), not 30. "Done when" unchanged.
- 2026-11-22 00:12 task agent: contract `standouts` + parser + test; query `listNewsSingleGameRows` (in `queries/news.ts`) + SQL-shape test.
- 2026-11-22 00:14 task agent: `apps/web/src/lib/news/standouts.ts` (+ test), wired in `load-facts.ts`; ranking in `rank-facts.ts` (+ test).
- 2026-11-22 00:15 task agent: rules: scrum + interview `STANDOUT_RULE` (17), news rule 40, review rule 10 (+ tests). Commit `ae39351c`.
- 2026-11-22 00:17 task agent: fact sheets of 3460, 3458, 3457, 3456 from this branch (next dev on live, read-only tunnel); own SQL recompute: 3 standouts, 0 mismatches.
- 2026-11-22 00:18 task agent: 5 dry-run scrum questions for Stick Menace on 3460 (real model calls, nothing posted or stored): 5 of 5 lead with the 52 PIM.
- 2026-11-22 00:21 task agent: checks pass; Report written; State Verify.
- 2026-11-22 16:12 Lead3: operator "D6 b" → Running again (split by mode). The task agent's chat had closed.
- 2026-11-25 02:33 Lead3: operator "do it yourself". Rebased on `main` (`4f5151e4`).
- 2026-11-25 02:39 Lead3: D6 b done (commit `9e310d86`): rows carry `gameMode`; a game compares with earlier games of
  its mode; scope "in one 6s game ... since the site began tracking 6s games (NHL 26, January 2026)"; no mode = no
  standouts; writer rules name the mode. 3 new tests. Checks pass. Live check (read only): 30 latest games, branch
  logic = own recompute, 7 lines, 0 mismatches. State Verify.
- 2026-11-25 02:58 Lead3: Verifier re-check (own SQL, own worktree): pass, 0 wrong standouts. Fixed my count of 3s games
  in the window (5, not 6).
- 2026-11-28 17:35 Lead3: operator "merge and deploy" (both). Rebased on contracts A; `NEWS_RULES_VERSION` 2026-11-28.1
  (`ce695480`); checks pass (web 849, discord 1003, db 114). Merged ff; rollback tags; web, press, news rebuilt.
  Live sheet 3460: Stick Menace club record PIM 52 (old 25), scope "in one 6s game ... 6s games". Press: 2 thread
  joins got Discord 429 at start (5 of 7 threads joined).
- Resume: follow-up idea: news `fact-check.ts` accepts "club record" from standouts (operator to ask).

## Report (task agent fills when state = Verify)

- **What changed (visible effect):**
  - Fact sheet: every player line has `standouts` (contract `NewsStandout`): kind `club record` / `club record tied` /
    `personal best`, `stat`, `value`, `old`, `oldHolder` (club record only; a member not at press level out, else null),
    `oldNight` (YYYY-MM-DD the old best was first set), `scope` in words ("most penalty minutes in one game by a club
    member since the site began tracking games (NHL 26, January 2026)"). Stats: goals, assists, points, shots, hits,
    pim, takeaways, interceptions, blockedShots, penaltiesDrawn (skater rows), saves (goalie rows).
  - The rule (for the Verifier): history = every `player_match_stats` row of a club member (`MEMBER_CONDITION`: pinned,
    EA member list any title, member archive; AI goalies out) in a match with result WIN/LOSS/OTL, every title and
    mode, strictly before the game (played_at, then id). Club record: value > 0 and value >= the best earlier row of
    the same role (equal = tied). Else personal best: 2+ earlier rows of the player in that role, value >= 2, value >
    his own best. One standout per stat. A game that ended early: only goals, assists, points. Guests get none.
  - Ranked facts: club record 90, tied 65, personal best 55 (goals/assists/points/saves) or 45; above a 14-game point
    streak (57); the same-stat season/career high is dropped. Fact text never uses the word "record" (see Not done).
  - Writers: scrum and interview `STANDOUT_RULE` (rule 17, after rule 16): a standout leads (after a desk topic), with
    value, old best and scope; never "all-time"/"ever"/"franchise"; PIM never assumed good or bad; no "fight",
    "fought", "gloves", "scrap" unless the player's answer or a confirmed background fact says it. News: rule 40, same
    content, and it says "the most ... in one game since ..." instead of "record". Review rule 10 accepts
    `standouts` and flags an unsupported single-game best or fight.
- **How it was checked (commands, numbers):**
  - Sheets from this branch: `next dev` in the worktree on the live DB through an SSH tunnel with
    `default_transaction_read_only=on`, `GET /internal/news/game/<id>`. Tunnel and server stopped, URL file deleted.
  - 3460: Stick Menace `club record pim 52, old 25, Scoot, 2026-01-04` and `personal best penaltiesDrawn 5, old 3,
2026-05-06` (club best before was 7). Top ranked fact = the 52 PIM (90), then the point streak (57). Raz, Silky,
    Beev: none. okc13362 (guest) and Matteo Lehmann (AI goalie) not on the sheet lines.
  - 3458: Stick Menace `personal best pim 20, old 19, 2026-05-26`. 3457, 3456: no standouts.
  - Own SQL recompute (unpivot of `player_match_stats`, members, counted matches, same role, strictly earlier):
    exactly these 3 lines for the 4 games; 0 mismatches. (Not the independent Verifier.)
  - Dry run (`askQuestion`, Opus, heat normal, question 1, 5 reporters, about 0.38 USD, nothing posted or stored):
    5 of 5 lead with the 52 PIM and the old mark 25; 0 say "fight". Barlow: "52 penalty minutes. That is the most in one
    game by a club member since the site began tracking games, and the old mark was 25. The club still won 4-1 over
    Toxic Walrus. How did the night get to 52, and how did the room handle that much time with you off the ice?"
    Voss: "...Walk me through it: what was going on out there that added up to that number?" Mercer: "...No spin, just
    the story: how does a 52-minute night happen, and was any of it a choice?" Halberd: "...You also drew 5 penalties,
    a personal best. How do you read that split in a 4-1 win?" Vale: "...Walk me through the chaos. What was happening
    out there to pile up that many?"
  - Checks: db build ok; typecheck db, web, discord ok; web test:unit 785/785; discord 1003/1003; db
    `contract.test.js` + `queries/__tests__/news.test.js` 107/107; db test script 254/254; prettier ok on every changed
    file (`pnpm format:check` is red on 40 other files, the same 40 on `main`); eslint on added lines: only
    `no-non-null-assertion` (tests) and `dot-notation` (`o['key']` in the parser), the patterns these files already use.
- **Tried, no gain:** `pnpm format` rewrote 40 unrelated files (old drift); reverted, not committed.
- **Not done:**
  - The task's Evidence line says "old 30": under D1 the old record is 25 (30 and 28 were drop-ins). Lead/operator: note.
  - News code check (`apps/discord/src/news/fact-check.ts`, not in my paths): the "record" claim passes only with
    `newRecords`, and `mentions` allows only `records` holders. So rule 40 tells news writers to use the scope words,
    not "record", and to name an old holder only when he is in `people`. Follow-up task if the news should say
    "club record": let `standouts` support the claim and the holder name there. Scrum and interview questions do not
    run that check.
  - `NEWS_RULES_VERSION` (`packages/db/src/news/rules-version.ts`, not in my paths) not bumped; earlier prompt changes
    after 2026-11-14 did not bump it either. Lead's call.
  - No interview or news dry run; worker integration tests not run (no Docker).
- **Git state:** branch `work/single-game-records`; rebased on `main` at `e63ff87e`; checks pass (above).

- **D6 b re-work (2026-11-25, Lead3, commit `9e310d86`):**
  - Rule change: the history of a game is the rows of earlier counted games **of the same mode**
    (`matches.game_mode`, from the query's new `gameMode` column); `trackingStart` and the scope use the first row of
    that mode: 6s "NHL 26, January 2026", 3s "NHL 26, April 2026". Scope words: club record "most <stat> in one <mode>
    game by a club member since the site began tracking <mode> games (<start>)"; personal best "the player's most
    <stat> in one <mode> game since ...". Personal bests also count only the player's games of that mode (D2's 3rd
    game is the 3rd game in that mode). A game without a mode: no standouts (live: every counted game has a mode).
  - Writers: scrum/interview `STANDOUT_RULE` and news rule 40 say standouts count only games of the same mode and give
    the example with "6s".
  - Checks: db build; typecheck db, web, discord ok; web test:unit 788/788 (3 new: 6s ignores 3s and the reverse,
    first game of a mode / personal best per mode, no mode); discord 1003/1003; db `contract.test.js` +
    `queries/__tests__/news.test.js` 107/107; db test script 254/254; prettier ok on changed files; eslint: no new
    rule (`standouts.ts` clean; the test file uses the same `!` pattern).
  - Live (read only): the branch's `listNewsSingleGameRowsSql` (rendered offline, run in a read-only transaction) →
    1,283 member rows up to 3468 → the branch's `applyStandouts` for the 30 latest counted games (25 6s, 5 3s;
    `endedEarly` false for all). A separate Python recompute of the same rule from the same rows gives the same 7
    lines, 0 mismatches:
    - 3460 Stick Menace: club record PIM 52, old 25 (SCOOT BOY 42, 2026-01-04), 6s; personal best penalties drawn 5,
      old 3 (2026-05-06), 6s.
    - 3458 Stick Menace: personal best PIM 20, old 19 (2026-05-26), 6s.
    - 3451 HenryTheBobJr: club record tied takeaways 10 (his own 10, 2026-09-12), 6s.
    - 3445 HenryTheBobJr: club record tied interceptions 4 (Ordinary_Samich, 2026-11-09), **3s** (new: hidden before
      by 6s games).
    - 3443 HenryTheBobJr: personal best takeaways 8, old 7 (2026-11-09), **3s** (new).
    - 3442 silkyjoker85: personal best interceptions 4, old 3 (2026-03-08), 6s.
  - Not done: no new dry-run questions (the rule change is the word "6s" in the scope and one sentence; the 5
    samples from 11-22 stay the operator's evidence). The news "club record" follow-up and `NEWS_RULES_VERSION` stay
    as in "Not done" above.
  - Git state: `work/single-game-records` at `9e310d86` + this docs commit, on `main` `4f5151e4`.

## Verifier result (Verifier fills)

- **Ran:** (2026-11-22, own detached worktree at `3f82b2d3`; no code edits.) db build; typecheck db, web, discord:
  ok. web test:unit 785/785; discord 1003/1003; db `contract.test.js` 49/49 + `queries/__tests__/news.test.js`
  58/58; db test script 254/254. Prettier: the 16 changed files pass (`pnpm format:check` fails only on files
  outside the diff). Eslint per changed file, branch against `main`: increases only in `dot-notation` and
  `no-non-null-assertion`, rules these files already break; no new rule. Diff: every path is in "May edit"
  (`queries/news.ts` is an existing file with a new query added). Main is 4 docs commits ahead, no overlap.
- **Got (own recompute, before I read the Report):** my own SQL on live (read-only transaction), not the
  branch's code: unpivot of `player_match_stats`, club members by the player-page rule minus AI goalies, strictly
  earlier games, every title and mode. Games 3460, 3459, 3458, 3457:
  - 3460 Stick Menace: PIM 52, club record new, old 25 (SCOOT BOY 42, 2026-01-04, a 6s game).
  - 3460 Stick Menace: penalties drawn 5, personal best, old 3 (club best 7: no club record).
  - 3458 Stick Menace: PIM 20, personal best, old 19.
  - 3457, 3459: none (3459 is a DNF, so no sheet game).
  - Same 3 lines with DNF games counted, and with goalie rows counted for skater stats.
  - Then the branch's own `listNewsSingleGameRowsSql` (rendered offline, run read-only by psql) into the branch's
    `applyStandouts`: the same 3 lines, with the same old values and old nights.
  - Extra: the 25 latest games, both ways: 5 standouts (the 3 above, 3451 HenryTheBobJr takeaways 10 club record
    tied, 3442 silkyjoker85 interceptions 4 personal best). My SQL also shows 5 personal-best ties; correct to leave
    out (the task asks for "new or tied" only for club records). 0 mismatches.
- **Compared with claim:** Report lines for 3460 and 3458 match exactly; 3456 (Report) and 3459 (mine) both have
  none. 0 wrong standouts (tolerance 0). Check counts match the Report.
- **Not run by the Verifier:** the 5 dry-run scrum questions. They need the full sheet from the live database
  (`next dev` on a tunnel) and a paid model call; the step that reads the live database password was denied in
  this session, so I did not try another way. The "4 of 5 lead with the PIM record" rule rests on the Report
  (5 of 5, quoted) and on the operator gate.
- **Notes for the Lead:** records mix 3s and 6s games and every title; review rule 10 says highs count only the
  same mode. No effect on these games (every cited old mark is a 6s game), but a later 3s game can hold a "club
  record". Operator's call, not a defect of this task.
- **Verdict:** pass with notes

**Re-check after D6 b (2026-11-25, own detached worktree at `12e505df`, no code edits)**

- **Ran:** db build; typecheck db, web, discord ok; web test:unit 788/788; discord 1003/1003; db `contract.test.js` +
  `queries/__tests__/news.test.js` 107/107; prettier on the 15 changed code files pass. Not run: eslint, the db test
  script. Diff: every path in "May edit".
- **Code read of `9e310d86`:** the query adds `m.game_mode`; `applyStandouts` keeps only rows of the game's mode and
  cuts "earlier" inside that list; no mode = no standouts; personal bests count only games of that mode; the scope
  names the mode and its first game; writer rules 17 and 40 say "same mode only". Matches D6 b.
- **Got (own SQL on live, read-only, before reading the Report):** 3460 and the 30 latest counted games (5 are 3s:
  3443, 3444, 3445, 3446, 3462). Exactly 7 standouts, the same game, player, stat, kind, value and old value as the
  Report. 3460: Stick Menace PIM 52, 6s club record, old 25 (SCOOT BOY 42). First game per mode: 6s January 2026,
  3s April 2026 (both NHL 26), so the scope words are right. (My dates are UTC; one day off the Report's local night.)
- **Not run:** no new dry-run questions; the live fact-sheet route was not called; the branch's own query not
  rendered (independent SQL only).
- **Notes:** 1 personal-best tie in the window, correctly left out. Every live counted game has a mode, so "no mode"
  has no live effect. News `fact-check.ts` "club record" wording and `NEWS_RULES_VERSION` stay open.
- **Verdict:** pass
