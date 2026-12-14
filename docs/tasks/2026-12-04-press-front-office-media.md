# Task: Media scenes with the front office (Ray, Bunk, Hal, Sully; not Dot)

- **State:** Merged 2026-12-14; `frontoffice` deploy in TRIAL (`FO_MEDIA_MODE=trial`; operator: "trial first")
- **Helper model:** Opus (safety boundary + design)
- **Lane:** Discord (press + front office)
- **Risk:** medium-high (public bot text about real teammates; made-up rumours)
- **Slug:** press-fo-media (branch `work/press-fo-media`)
- **Operator approval:** 2026-12-07 (build start); idea given 2026-12-04: "add media interactions with the front office (minus dot).
  For example, someone asks the gm when Joey is coming off LTIR and if he is now injury prone (compares the amount of
  games played in the past to now), or locker room rumors (can be made up)")
- **Operator gate before merge:** yes (sample scenes, real-model run)
- **Needs a deploy:** `press`, `frontoffice` (operator's OK)

## Goal and visible result

Reporters put questions to the front office in public, and the front office answers in voice:

- **Injury / availability:** "When is Joey back from LTIR? Is he injury prone now?" — the reporter uses real data (games
  played this title vs earlier titles); Ray or Bunk answers.
- **Contracts and talks:** after a signing, a breakdown or a deadline (only what is public: no private negotiation
  state, R85).
- **Locker-room rumours:** a reporter floats a made-up rumour; the front office confirms nothing, denies, or deflects.
- Sully can speak for a player he represents; Hal rarely (big moments only). Dot is not part of it.

## Open questions (operator)

1. **Rumour limits.** Lead advice: rumours are clearly labelled as rumours, stay inside the game (ice time, lines, a
   trade request, chemistry, "wants a raise"), never about a player's real life, health or family, never claim a
   player said something he did not, and obey press levels ("Go easy" mild only; "Leave me out" never). OK?
2. **How often:** e.g. one front office scene per game night, plus one when a contract event happens?
3. **Who asks:** any reporter, or a fixed pairing (e.g. Gord asks Bunk, Mercer asks Ray)?
4. **Where:** #chel (live) as a short scene thread, like scrums?

## Build scope (step 1, Lead 2026-12-07)

- **Manual trigger (GM only):** a command with `who` (ray | bunk | sully | hal), `topic` (free text: the GM's brief, never
  posted word for word), optional `reporter` and `player`. The reporter asks one question in his/her own voice, the front
  office character answers in character, and the reporter may ask one follow-up that the character answers. It posts as a
  short scene thread in the channel of the mode (test channel in trial). First test case: Joey Flopfish's return (Barlow
  asks Bunk; real data: his own last game 2026-10-08, game 3391; games 3413–3420 on his account were the operator).
- **Automatic:** at most one scene per game night (after the night's press work) and one after a contract event
  (signing, breakdown, deadline). Any reporter may ask; Dot never answers; Hal only on big moments.
- **Switch:** `FO_MEDIA_MODE=off | trial | live`, default `off` (fail closed). Trial posts only in the test channel.
- **Checks reused:** `front-office/checks.ts` line checks (Bunk never talks money, no swearing), press levels
  (`full` only for critical, `easy` mild, `out` never), the private-negotiation boundary (F14 tests extended to scenes),
  the news fact check for numbers. A rumour is labelled as a rumour and is never stored as a fact.

## Paths

- **May edit:** new files `apps/discord/src/front-office/media-*.ts` (+ tests); `apps/discord/src/front-office/config.ts`,
  `service.ts`, `gateway.ts`, `prompts.ts`, `boundary.test.ts` and their tests; `apps/discord/src/front-office-main.ts`
  (+ test); `apps/discord/src/front-office/sim/**` (scene cases); `apps/discord/src/press/gm.ts` and its test only if the
  trigger lives in `/gm`; new files under `packages/db/src/front-office/` for read-only data (Queries lane: name the
  consumers); `docker-compose.yml` only to pass existing reporter tokens to the `frontoffice` service; a new runbook
  `docs/operations/runbooks/front-office-media.md`; this task file
- **Shared paths needed (Lead OK required):** none
- **Must not touch:** `packages/db/src/schema/`, `packages/db/migrations/` (if a table is needed: stop, write the plan in
  the Log, the operator decides); `apps/discord/src/press/pass.ts`, `press/asker.ts`, `press/question.ts`,
  `press/rules.ts`, `apps/discord/src/news/*` (the big-return task edits them now: import, do not change);
  everything else

## Checks

- `pnpm format:check` on changed files; `pnpm --filter @eanhl/db build` + `typecheck` if `packages/db` changed;
  `pnpm --filter @eanhl/discord typecheck`; `pnpm --filter @eanhl/discord test`; the front office simulator
  (`fo:sim`) with the new scene cases and the old cases still 0 fail; `pnpm --filter web typecheck` if `packages/db` changed.
- **No live-model calls** (cost): the fake model only. The Lead runs the real-model samples.
- **Evidence:** a dry run (fake model, read-only data snapshot) of 6 scenes: the Joey/Bunk test case, a contract event
  for Ray, a Sully defence, a rumour that Ray deflects, a Hal big-moment line, and one refused case (an `out` player).

## Done when (written before the work starts)

- **Done when:** the manual trigger and the automatic rule produce scene threads in trial mode (dry-run evidence); every
  number in a scene comes from data; Bunk never states money; no private negotiation state appears (boundary tests);
  press levels are obeyed; `FO_MEDIA_MODE` defaults to off; all checks green.
  Reason: the operator wants reporters to put the team's real questions (a player's return, a deal, a rumour) to the
  front office in public, with the front office's own voices, and without leaking the private talks.
- **Not done if:** a scene posts in live mode without the switch; Dot speaks; a rumour is stored as a fact.

## Rules to keep

- Every number from data (games played by title, LTIR/IR from the roster pin and claims); nothing invented except a
  rumour, which is labelled.
- Private negotiation state never enters (F14 boundary tests extend to this).
- Front office stays clean (no swearing); reporters keep their own rules.
- Memory: a scene can create a storyline; a rumour is never stored as a fact.
- 2026-12-14 Lead4: real-model samples x2 ($0.16), play-along leak fixed (`002e7a74`); rebase conflict in front-office-main.ts (send-down import vs media import) resolved keeping both; discord 2224 pass; merged ff.

## Report (task agent fills when state = Verify)

- **What changed (visible effect):** a reporter asks the front office a question in public, and the answer comes in a
  thread. The reporter's own bot posts the question in the channel. The front-office member starts a thread on it and
  answers. One follow-up and its answer can follow. Ray, Bunk, Sully and Hal can answer. Dot never answers. Hal answers
  only on a big moment (a Club Finals win or round win). Sully answers only about a client.
  - Manual: `/media` on Ray's app, GM only (`who`, `topic`, optional `reporter`, `player`, `angle`). The brief is
    never posted word for word (5 words in a row = refused).
  - Automatic: one scene per game night (3 to 20 hours after the last game) and one per day after a contract event.
    Runs only when the talks switch is ON.
  - Switch `FO_MEDIA_MODE` = off | trial | live. Unset = off. Live needs `FO_MODE=live` too. Trial posts only in the
    test channel. A missing token or channel = off, with one log line.
  - Checks: `lineProblems` of checks.ts (Bunk never states money, no swearing, numbers only from the facts, names),
    press levels (`out` = refused, no model call), the F14 boundary (`publicFacts`: an explicit copy of public fields
    only; boundary test PRIV-03 for scenes), a rumour must be labelled and is never confirmed, no health words. A bad
    line gets one rewrite, then a fixed line. Every call goes through the spend gate and is recorded.
  - Marker: one audit row (`news_press_box_audit`, kind `fo_media_scene`) before the post. No migration, no schema
    change. Nothing writes a memory event: a rumour is never stored.
  - New files: `apps/discord/src/front-office/media-scene.ts`, `media-prompts.ts`, `media-writer.ts`, `media-store.ts`,
    `media-run.ts`, `media-dry-run.ts` and their tests; sim cases `sim/cases/media.json`. Changed: config.ts,
    gateway.ts, front-office-main.ts, boundary.test.ts, the sim (world, runner, cases, invariants, model,
    sim-checks), docker-compose.yml (`frontoffice` only: `FO_MEDIA_MODE` and the 9 `PRESS_TOKEN_*`). Runbook:
    `docs/operations/runbooks/front-office-media.md`.
- **How it was checked (commands, numbers), after the second rebase on `main` (045c3e5f, 12-14) and the retired-reporter
  change:** `pnpm --filter @eanhl/db build` ok (db not changed); `pnpm --filter @eanhl/discord typecheck` ok;
  `pnpm --filter @eanhl/discord test` 2195/2195; boundary test 28/28 (PRIV-03 included); `fo:sim` (fake) 179 pass,
  0 fail, 1 not run, 43 skipped, MEDIA 6/6 (`/tmp/claude-1000/s/845339393491/scratchpad/media-rebase/sim/rebase/summary.md`);
  prettier check ok on every changed file. New tests: planScene refuses `halberd` (`retired_reporter`) and accepts the
  other 8; `/media reporter:halberd` is refused with no model call and no post; 40 automatic nights plus manual scenes
  with all 9 tokens never post as `halberd`; with only her token set nobody asks; the `/media` reporter choices are 8
  (no Halberd). No live-model call. No post. No database write (the dry run read the live DB once, read-only).
- **Retired reporter (task retire-june):** June Halberd is never the asking reporter. One check, the same one the press
  uses: `isRetired` from `apps/discord/src/news/assign.ts` (list `RETIRED_REPORTERS`; no second list). Used in
  `media-scene.ts` `planScene` (new refusal `retired_reporter`, before any model call), in `media-run.ts` (the automatic
  pick skips her; manual `reporter:halberd` is refused up front) and in `gateway.ts` (her name is not offered in the
  `/media` reporter choices). The `frontoffice` service in docker-compose.yml still passes `PRESS_TOKEN_HALBERD`: the
  retire-june change kept it for `news` and `press`, so the 9-token pass is kept (the code never uses it).
- **Evidence (dry run, 6 scenes), re-run 12-14 after the second rebase:**
  `/tmp/claude-1000/s/845339393491/scratchpad/media-rebase/scenes.md` (new read-only snapshot `.../media-rebase/snapshot.json`;
  `--replay` gives the same output; "halberd" appears 0 times). The 12-07 run was `.../dry-run/scenes.md` (files gone). Fake model,
  fixed clock 2026-12-07 08:00 UTC.
  1. Joey/Bunk: Barlow asks for a timeline. Bunk's first answer "back in 2 weeks" is refused (number not in data);
     the rewrite is used. Bunk's facts have no deal.
  2. Ray, contract event (automatic rule): Stick Menace's real deal "$12.85M, 4 seasons" is allowed. STAGED: the
     "signed" event (the live data has no contract event yet).
  3. Sully defends Raz against a labelled rumour, with a follow-up.
  4. Rumour: Ray's first answer "Yes, that's true" is refused (confirms the rumour); "I don't comment on rumours" is
     used.
  5. Hal on a big moment (automatic night scene). STAGED: the Club Finals round win (none on 2026-12-06).
  6. Refused: a player with press level `out`: no model call, no post. STAGED: Scoot's press level `out` (no live
     player is `out`).
- **Tried, no gain:** the deal words in media-store.ts made the simulator import the db; moved to `dealWords` in
  media-scene.ts.
- **Not done / open:**
  - Joey's last game: the stored data has the operator's games 3413-3420 on Joey's account (decision Q4). So his
    facts say 28 days and 64 club games since his last game (2026-11-08), not his own last game (2026-10-08, game
    3391). Data-only numbers cannot say 10-08. Lead/operator to decide.
  - The automatic rule needs the talks switch ON. `/media` has its own switch (`FO_MEDIA_MODE`).
  - `/media` is on Ray's app, not `/gm` (the scene runs in the `frontoffice` process).
  - No model review call: code checks plus one rewrite only.
  - Talks that ended: the reason is not read (private); the scene only knows "talks ended".
  - Not checked: does the `press` service react to messages in a media thread?
  - No memory storyline from a scene (Rules to keep: "a scene can create a storyline"): not built in step 1.
  - `FO_TOKEN_BARLOW` is not a fallback: Barlow needs `PRESS_TOKEN_BARLOW` (the same bot).
  - The real-model samples are the Lead's (operator gate before merge).
- **Git state:** branch `work/press-fo-media`, see the last commit; rebased a second time on `main` at 045c3e5f
  (12-14; conflicts in `front-office-main.ts` and `docker-compose.yml` kept both sides: the ready ping and media scenes);
  checks pass (above). Not merged, not pushed.

## Verifier result (Verifier fills)

## Log

- 2026-12-04 03:04 Lead3: written from the operator's idea; waits for answers. Relates to the plan's "Front office step 2" list
  (press reacts to the front office, R70).
- 2026-12-04 03:08 Lead3: operator safety stance: "safety guidelines are causing more issues than not ... we will take an additive rule approach where we fix issues after they (and if) happen". So: rumours are free (model judgement; labelled as a rumour, never presented as a fact or a quote); no extra topic bans; KEEP press levels (players' own choice), numbers from data, no private negotiation state. Lead defaults for the open questions: one front office scene per game night plus one after a contract event; any reporter may ask (Dot never answers); a short scene thread in #chel like the scrums.

- 2026-12-04 Lead3: guide for tone and situations: `docs/research/2026-12-04-media-blowups-guide.md` (real NHL blowups as patterns; real names never in prompts).

- 2026-12-04 Lead3: operator: the media-blowup patterns also guide how bots answer PLAYERS (call out curt answers, snap back, refuse one player, walk out, ending a talk). See the "Bots responding to players" table in `docs/research/2026-12-04-media-blowups-guide.md`.

- 2026-12-07 Lead4: operator "start the build that lets reporters question the front office". Scope, paths, checks and done-when written (above). Resume: task agent creates `work/press-fo-media`, reads `front-office/voices.ts`, `checks.ts`, `boundary.test.ts`, `announce-barlow.ts`, then designs the scene module.
- 2026-12-07 task agent: worktree `.claude/worktrees/press-fo-media` on `work/press-fo-media` made; install and builds pass. Read voices, checks, boundary test, announce-barlow, config, service, gateway, main, the sim. Data snapshot (read-only): Joey = player 5, press level `full`; NHL 27: 60 games on his account, NHL 26: 180; memory has his claim "he has been on IR for a couple months" (trust `claim`). Design: new files `media-scene.ts` (pure: who may answer, facts, checks, templates), `media-prompts.ts`, `media-writer.ts` (fake-model testable), `media-store.ts` (read-only SQL over the `SqlRunner` of announce-store; scene markers are `fo_media_scene` audit rows, so no new table), `media-run.ts` (poster, `/media` handler, automatic rule). Trigger: a new `/media` command on Ray's app (GM only), not `/gm`, because the scene runs in the `frontoffice` process. Resume: config + `media-scene.ts` test-first.
- 2026-12-07 task agent: step 1 committed: `FO_MEDIA_MODE` in config.ts (off by default; live only with `FO_MODE=live`; trial = test channel; reporter tokens from `PRESS_TOKEN_*`), `media-scene.ts` (plan, facts per speaker, checks, fixed lines), `media-prompts.ts`, `media-writer.ts`. Tests pass. Resume: `media-store.ts` (read-only SQL) and `media-run.ts` (poster, `/media`, automatic rule).
- 2026-12-07 task agent: step 2 committed: `media-store.ts` (read only; the marker is an audit row), `media-run.ts` (poster: question in the channel by the reporter, thread by the speaker, rest in the thread; `/media` GM only; automatic: one scene per night 3 to 20 hours after the last game, one per day after a contract event), `/media` in gateway.ts (registered only when media is on; its own switch, not `talks_on`), wiring in front-office-main.ts, boundary test PRIV-03 for scenes (it found a real leak path; fixed with `publicFacts`). Typecheck green. Resume: sim scene cases, the dry-run CLI, docker-compose tokens, runbook.
- 2026-12-07 task agent: step 3 committed: six MEDIA- cases in the simulator (fo:sim 179 pass, 0 fail; MEDIA 6 of 6); the dry run `media-dry-run.ts` (fake model, read-only snapshot, no post, no write; three events staged because the live data has none: a contract event, a big moment, a player with press level `out`); `FO_MEDIA_MODE` and the 9 `PRESS_TOKEN_*` passed to `frontoffice` in docker-compose.yml; runbook `docs/operations/runbooks/front-office-media.md`. Discord test 2083 pass. Resume: rebase on main, re-run all checks, Report, State: Verify.
- 2026-12-07 task agent: rebased on `main` (d3f7b05c); all checks re-run and pass (discord test 2115/2115, fo:sim 179 pass 0 fail); Report written; State: Verify. Resume: Verifier re-runs the checks; Lead runs the real-model samples.
- 2026-12-14 task agent: rebased on `main` (045c3e5f). Two conflicts (`front-office-main.ts`, `docker-compose.yml`): kept both the ready-ping and the media code. No earlier commit was rewritten beyond the rebase.
- 2026-12-14 task agent: June Halberd retired on `main`: media scenes now use `isRetired` (news/assign.ts). `planScene` refuses her, the automatic pick skips her, `/media reporter:halberd` is refused, and the reporter choices omit her. Tests added. `PRESS_TOKEN_HALBERD` kept in the `frontoffice` service (retire-june kept it too).
- 2026-12-14 task agent: re-ran all checks (discord test 2195/2195, boundary 28/28, fo:sim 179 pass 0 fail MEDIA 6/6, prettier ok) and the dry run (`.../media-rebase/scenes.md`, no Halberd). Resume: Verifier re-runs the checks; Lead runs the real-model samples; then the Lead merges.
- 2026-12-14 task agent (Lead's request after the real-model sample MEDIA-02 leaked "IR is a play-along word"): `media-prompts.ts` now tells the model to use "IR"/"LTIR" as plain hockey words and never say "play-along", never explain IR, never say anything is pretend (availability angle + reporter rule 6 + front-office rule 6). New line check `play_along` (`/play[\s-]*along/i`, in `media-scene.ts` `sharedExtras`, so questions and answers): one rewrite, then the fixed line. Tests: scene check + writer rewrite/fixed line. Checks: discord typecheck ok; test 2196/2196; boundary 28/28; fake fo:sim 179 pass 0 fail, MEDIA 6/6; prettier ok.
