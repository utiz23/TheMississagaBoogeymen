# Task: Two reporters must not make the same point about one game

- **State:** Merged (2026-12-24; deploy news + press)
- **Lane:** Discord news (`apps/discord/src/news/`)
- **Risk:** medium (changes what the 8 game posts say; paid samples needed to judge)
- **Slug:** press-angle-rule (branch `work/press-angle-rule`, worktree `.claude/worktrees/press-angle-rule`)
- **Operator approval:** 2026-12-24, "Same-point fix" (follow-up of the cast v2 dry run)
- **Operator gate before merge:** yes: the operator reads before/after samples
- **Needs a deploy:** yes: `news` and `press`; raise `NEWS_RULES_VERSION` (the Lead, at merge). Always the operator's OK
- **Paid model spend:** operator 2026-12-24 02:35 "budget $5": hard stop at $5.00 for the whole task, counted per call from usage; report the exact total. No other paid calls
- **Model:** Opus

## Goal and visible result

In the cast v2 dry run (12-24), every real game had 2 or 3 reporters on the same point, before and after the new voices.
Examples: 3555 Bergstrom, Rink and Pettibone all on Silky's ended streak; 3547 Gord and Barlow on "top pay delivered",
Mercer and Vale on the goalie's 73.9%; the 7-0 test night Barlow, Mercer and Vale all on the power play. Likely cause:
the assign step hands out different `topFacts` ids that hold the same player fact, so the angle check does not see the
repeat. After the fix, each game's posts make different points; a reply post may answer another post's point but not
restate it.

Start by reading `apps/discord/src/news/assign.ts`, `apps/discord/src/news/prompts.ts` and the cast v2 dry-run tool
`apps/discord/src/news/cast-dryrun-cli.ts` (it can re-run samples; with `--fake` it costs nothing). Fix it in code where
possible (group facts by player and subject before handing out angles), and in the prompt only if code cannot.

## Paths

- **May edit:** `apps/discord/src/news/assign.ts`, `apps/discord/src/news/prompts.ts`, their tests, the dry-run CLI,
  this task file
- **Shared paths needed (Lead OK required):** `packages/db/src/news/*` only if the fact shape must change
- **Must not touch:** everything else; the reporter voices (cast v2, just merged)

## Checks

- discord tests and typecheck, db news tests, prettier.
- A test with the 3555 and 3547 fact shapes: no two posts get the same subject.
- Paid samples only after the operator sets a budget.

## Done when

- The tests above pass, and a sample of 3 game nights shows no two posts on one point.

## Log

- 2026-12-24 02:35 Lead5: operator "start the angle rule task, budget $5". Reuse the cast v2 dry-run fact sheets (scratch folder, outside git); no live database needed. The 3550 sheet still says overtime (made before the 12-24 fix): ignore that fact.
- 2026-12-24 02:36 task agent: started on `work/press-angle-rule` from main `98120600`. State Running.
- 2026-12-24 02:54 task agent: cause found and fixed in code (`b6673f7b`): `pointKeys` groups top facts by subject and topic; failing tests first (3555 and 3547 shapes), now green; discord 2530/2530. Dry-run CLI prints each post's facts; `--verbose` shows drafts. Paid samples running (spend so far $0.8422).
- 2026-12-24 03:15 task agent: samples done ($3.5196 in 40 calls), checks pass, Report written. State Verify. No rebase needed (main still `98120600`).
- 2026-12-24 03:21 task agent: Verifier PASS WITH NOTES; operator "free fixes + re-run". Lead OK 12-24 for `apps/discord/src/news/fact-check.ts` (reporter ids in `allowedNames` only; its test in `fact-check.test.ts`). Fixes test-first: reporter ids pass in `mentions`; the mode angle draws no rule about the mode; the game prompt asks for full names in `mentions`; an early-ended game keeps the recap's facts in the story; the "Not about" line names players only. Discord 2533/2533.
- 2026-12-24 03:30 task agent: re-run on the final code (`a955c81f`): 3555 accepted; 3547 and 3550 not accepted (review and fact-check reasons, none a repeated point); 3554 not judged (budget stop). Task total $4.8899 in 55 calls. Report updated; State Verify.
  Resume: the Lead reads the re-run; budget spent, no more paid calls in this task.
- 2026-12-24 22:53 Lead5: merged together with [rewrite-one-post](2026-12-24-discord-press-rewrite-one-post.md) (its samples tested both: 18 of 18). State Merged.

## Report (task agent fills when state = Verify)

- **Cause:** `assignGamePosts` gave each post the next `topFacts` id, and the ids are distinct, but several
  ids hold one point. Game 3555: 3 ids on one forward's ended streak (a closed thread, the point streak, the
  goal streak) went to Bergstrom, Rink and Pettibone. Game 3547: 3 "pay vs play" ids on two forwards. Game
  3550: two "tied club record" ids on one forward, two "career night" ids on one defenceman. The recap's free
  "one key number" also took a later post's fact (3547: the AI goalie's 73.9%). The 7-0 test night has no top
  facts at all, so every post chose freely and three chose the power play.
- **Fix (code first, `assign.ts`):** `pointKeys(fact)` gives the points a fact makes: its subject (one
  player, opponent or AI goalie per post), one pay-vs-play story, one pair record, one team stat (a label and
  a pattern on the same stat; shots for and against are one stat), one result line (blowout, shutout,
  season-best score), one team streak. Each post gets the next fact on a point that no earlier post has; none
  left: no fact (never a used point again). `samePointFacts` lists, per post, the other facts on its point.
- **Prompt (`prompts.ts`, the user prompt of game posts only; the system prompt and voices are unchanged):**
  the facts on a post's point are listed with that post only ("Only this post may also use: ...") and are
  taken out of the shared story and background lists; the recap gets "Its key number comes from: <its
  fact>"; a reply or counterpoint "answers that post's point with its own fact; it does not restate that
  post's point or number"; a post without a fact "finds its own point on the sheet" and is told the players
  the other posts have ("Not about A, B: other posts have them"; a reply keeps its target's player). The
  closing line now says a post's facts are that post's alone, the recap's key number included. These lines
  are needed where code cannot decide: what the recap picks and what a post without a fact picks.
- **Dry-run CLI:** prints each post's fact and its listed facts; `--verbose` prints every draft and review.
- **Tests:** 4 new (3 in `assign.test.ts`, 1 in `prompts.test.ts`) with the 3555 and 3547 fact shapes
  (ids, weights and subjects as on the real sheets, names replaced). The assign test failed on the old
  picking ("streak ended 1: a subject twice") and passes now: over 59 seeds, no subject twice, at most one
  pay post, one pair record, one post per team stat. Discord typecheck pass, tests 2530/2530 (2526 before);
  db `dist/news` tests 384/384; prettier on the changed files pass. Repo-wide `pnpm format:check` fails on
  8 old files outside this diff (worker test, `docs/archive`, `docs/calibration` json), not changed here.
- **Samples (paid, `claude-opus-5-5`, whole live cast, as the news cycle writes them):** before = the cast v2
  "after" column (main). Same-point pairs:
  - 3555 (L 2-3): before 3 (Bergstrom, Rink and Pettibone all on the ended streak); after 0.
  - 3547 (OTL 5-6): before 2 as the Verifier listed (Pettibone and Barlow "top pay delivered"; Mercer's recap
    and Vale on the 73.9%), 5 by my reading (also Barlow and Voss on one forward's pay return, Barlow and
    Bergstrom on his 4 points on 12 shots, Pettibone and Rink on the other forward's 4 points); after 0.
  - 3550 (W 11-0, sheet copy without the overtime bug): before 2 (Barlow and Bergstrom on the tied club
    record; Mercer and Rink on the defenceman's career night); after 0.
  - 7-0 test night: before 3 posts on the power play (Barlow, Mercer, Vale); after 0 (Mercer on the power
    play, Vale answers him with the hits, the others on 6 other points).
  - The rejected drafts tell the same: all 3 drafts of 3555 on the final code and all 6 later drafts of 3550
    have 8 different points. One 3550 draft before `e6a8ad02` put Pettibone and Voss on the same defenceman
    (a post without a fact drifted to him): that is why the "Not about" line was added; the next drafts put
    Voss on the goalie. A post sometimes names a recap scorer in passing; its point is another one.
- **Acceptance (not met as well as before):** 4 of 9 samples accepted (cast v2 after: 4 of 4). No reject
  was for a repeated point. Rejects: the review called a Mercer "mode" post a mode-wide lesson from one game
  (3 drafts) and a Bergstrom rematch line unsupported (2); the fact check refused `"mercer"` in `mentions`
  when Vale answers Mercer (2 samples: the same failure as the 7-0 "before" run, in `fact-check.ts`, not this
  lane); one draft put two posts in the wrong order. The "mode" angle now often gets a fact that does not fit
  it (the rematch, a scoring record); that may add to the review rejects. Possible follow-ups (not done):
  give the "mode" angle a team number or no fact; accept a reporter id in `mentions` or ask for full names.
- **Free fixes after the Verifier (`a955c81f`, operator "free fixes + re-run", Lead OK 12-24 for
  `fact-check.ts`):** tests first, all green. (1) A reporter id in `mentions` passes the fact check
  (`REPORTER_IDS` added to `allowedNames`; nothing else in that file). `mentionsOf` (cycle.ts) keeps only
  people of the sheet, so an id is never stored (read in the code). (2) `ANGLE_TEXT.mode`: the post stays
  about this game only and draws no rule or lesson about the mode. (3) The game prompt with 2+ posts asks for
  full names in `mentions`, never an id (only there, so the memory-OFF golden hashes stay as they are). (4) An
  early-ended game: the recap's same-point facts stay in the shared story (they were hidden but never
  shown). (5) The "Not about" line names players only, never the opponent of a rematch or surprise fact.
  Discord tests 2533/2533 (3 new), typecheck pass, prettier pass.
- **Re-run on the final code (run 6):** pass rate **1 of 3 judged** (3554 not judged: the $5 stop came after
  its first write). 3555 accepted (3 writes; 0 same-point pairs). 3547 not accepted: the review twice (an
  unattributed "damn", "silverware", "scored the rest" read as an invented sequence), then the fact check
  ("174" not on the sheet). 3550 not accepted: the review twice ("a 4-goal hat trick" called a wrong stat,
  Vale attributing a claim to Mercer; a Mercer mode post still drew a mode-wide rule), then the fact check (a
  post said "the sheet"). The `"mercer"` mentions failure did not come back. Every draft (7) had 8 different
  points. Over the whole task: 5 of 12 samples accepted; no reject was for a repeated point. The rejects are
  the review's style and support rules, mostly on single phrases, so on live a game could get no posts;
  that needs its own task (for example, rewrite only the failing post).
- **Spend:** task total **$4.8899 in 55 calls** (re-run $1.3703 in 15). Before the re-run: $3.5196 measured in 40 calls (5 runs: $0.8422, $0.7946, $0.6759, $0.3925, $0.8144). No "before"
  runs. Under the $5.00 stop. No other paid calls.
- **Samples file (holds member names, not in git):** `/tmp/claude-1000/s/058630686788/scratchpad/angle-after.txt`
  (before and after per game, each post's facts, the rejected drafts, the spend). Raw runs:
  `.../scratchpad/angle-after-run1.txt` to `angle-after-run5.txt`. The 3550 sheet copy:
  `.../scratchpad/sheets/game-3550-no-ot.json`.
- **Deploy note for the Lead:** `news` and `press` images; raise `NEWS_RULES_VERSION` (the user prompt of game
  posts changed). Nothing written to a database, nothing posted, no tunnel, no `.env` read.
- **Git state:** `work/press-angle-rule` at the commit of this Report, on main `98120600` (main has not
  moved). Samples file: the re-run is under "RE-RUN after free fixes".
