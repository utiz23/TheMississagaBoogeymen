# Task: Cast v2 for the live press: new voices for 8 reporters, retire June Halberd

- **State:** Deployed 2026-12-24 01:54 (`press` + `news`)
- **Lane:** Discord (`apps/discord/src/press/`, `apps/discord/src/news/`) + Database (`packages/db/src/news/`)
- **Risk:** medium (public bot text on every game night)
- **Slug:** press-cast-v2 (branch `work/press-cast-v2`, worktree `.claude/worktrees/press-cast-v2`; the old draft is on `work/cast-v2`, see the Log)
- **Operator approval:** 2026-11-29 (cast decision: "lets axe halberd, and keep price"; character bible v2)
- **Model:** Opus (public bot voices; the dry run uses the live model)
- **Paid model spend:** operator 2026-12-24 "Full, about $12": the dry run in Checks (3 nights, before and after). **Hard stop at $15** for the whole task; count every call; report the exact total. No other paid calls.
- **Operator gate before merge:** yes (dry-run samples, nothing posted)
- **Needs a deploy:** yes: `press` and `news` (and `web` if a page changes); raise `NEWS_RULES_VERSION` (the Lead, at merge). Always the operator's OK.

## Why

The reporters differ in tone, not in how they think: on 2026-11-28 four of them took the same numbers
to the same conclusion. Character bible v2 (`docs/specs/character-bible-v2.md`, read its header
first) gives each one a different lens. June Halberd is retired: without video she only duplicated
Mara Quill. Two live bios also claim data the bots do not have (Quill: "shot quality", "possession
value"; Halberd: "breakout lanes", "weak-side rotations", byline "Film Room").

## Goal and visible result

1. **New bios and voice briefs** for Pettibone, Mercer, Vale, Barlow, Quill, Bergstrom, Voss and
   Father Rink, taken from the "implementation-ready bio and voice brief" of each bible section.
   **Shorten** them to the current length (one or two paragraphs). The psychology and chemistry
   tables are not prompt text.
2. **What each one notices**, as one line per voice brief: Gord = reputation against production;
   Mercer = contradictions and claims; Vale = the most entertaining true detail; Barlow = the plain
   record and what is repeatable; Quill = the wrong comparison, sample size, positions and modes; Bergstrom
   = the long view and team contribution; Voss = careers, milestones and the overlooked player;
   Rink = big moments only. Also use the bible's table "Voice, vocabulary and conversational
   tendencies" (columns "Correction/challenge response" and "Hockey focus"). Ignore its rows for
   cut characters.
3. **Admitting mistakes:** each voice says how this character admits a wrong fact (always) and a missed
   prediction (always). How fast the character changes an opinion is in character.
4. **Quill's bio** no longer names data the bots lack.
5. **Halberd retired:** switched off (`news_reporter_switch`, the Press Box or `/admin/news` switch) and
   never picked for posts, articles, replies, scrums, panels, interviews, `/gm` asks or name-addressed
   messages. Her old posts and her reporter page stay as history. Lines of other reporters that name her
   (`RELATIONSHIPS`, for example Vale → Halberd) are removed or moved to another pair.
6. **Typical words:** keep the current lists, except Mercer may get the bible's proposed list if the
   signature-word check still passes. No other config numbers change (disposition, range, big night).
7. **One flaw line per brief (R3).** Each voice brief names how this reporter is wrong in emphasis or
   reasoning: Gord gives the verdict first; Mercer moves the goalposts; Vale hijacks the talk; Barlow is
   too cautious; Quill loves one measure; Bergstrom is nostalgic; Voss clings to a story; Rink sees
   meaning in noise. A flaw is about emphasis and opinion. It is never a wrong number. Keep the warm side
   of each bible brief (what earns praise, a rare sincere admission) when you shorten it (R4).
8. **One canon line per bio (R30):** age, years in the trade, one career line (for example Gord, 64, 39
   years; Mercer, 36, climbing). Keep the rule for Bergstrom: no invented anecdotes. Take nothing else from
   the bible's backgrounds table.
9. **Pair lines for the 8 (R32, R33, R35).** Write a short directional pair line for each useful direction
   among the 8 (Gord to Mercer, Mercer to Mara, Mercer to Talia, Wade to Rico, Rico to Gord, Rico to Rink,
   and so on). Today 11 pairs are written; about 45 directions get a generic line.
   - Seed each line from the canon shared history in the bible (for example Lyle knew Gord early; Mara
     and Gord have old disputes). That history is canon, not invention. Only for the 8.
   - The bible lines use jab words that the code blocks (jealous, envy, clicks, outrage). Give each line a
     neutral `reply` paraphrase, as `reporters.ts` does now.
   - Drop every pair that names a cut character or Halberd. Halberd lines also sit in other characters'
     chemistry tables (Gord, Rico, Mara, Mickey): do not copy them.
   - Gord-Sully and Gord-Bunk wait for the front office (front office step 2).
10. **Reword Gord's live "never apologises" (R8).** New rule: he never apologises for an opinion, and he
    always concedes a number or fact that the sheet proves wrong. This fits the mandatory factual
    concession in the argument task. Keep "the last honest man" and rare earned praise.
11. **Press levels (all new text).** Favourites, grudges, rival comparisons and lines like "the silence
    from his supporters is deafening" must obey "Go easy" and "Leave me out". The checks exist; the
    briefs must not fight them. The bible never mentions press levels.
12. **Father Rink keeps to the hard rule: he never feuds.** The bible says "rare grudges", "very rare
    anger" and "solemn disapproval" (12 section 3). Do not take them. His floor stays neutral: blessing,
    warning and prophecy only.

## Paths

- **May edit:** `packages/db/src/news/reporters.ts`, `packages/db/src/news/character.ts` (only if a test needs it), `apps/discord/src/news/assign.ts`, a dry-run CLI for the samples (new file under `apps/discord/src/news/` or `apps/discord/src/memory/`, read-only, plus its `package.json` script line),
  `apps/discord/src/press/relationships.ts`, `apps/discord/src/press/fallbacks.ts`, the press code
  that picks a reporter (panel, addressed messages, wire replies) where it ignores the switch, their
  tests, this task file.
- **Shared paths needed (Lead OK required):** schema files only if the switch cannot do the job
  (expected: not needed; the `reporter` checks may keep `'halberd'` for history).
- **Must not touch:** everything else. No new features from the bible (callbacks to older
  conversations, running jokes, multi-night campaigns, unprompted characters, broadcast pairs,
  front office, coaching changes).

## Warning for the operator

Do not save a `news_reporter_overrides` row (Press Box override) for any reporter before the cast-v2
deploy. An override replaces the whole voice text (`packages/db/src/news/character.ts`, about line 131),
so the new defaults would not show. On live today the table has 0 rows (checked 2026-12-01).

## Checks

- **Checks:** `pnpm --filter @eanhl/db build`; db tests for `news/`; discord typecheck and tests
  (`apps/discord`); prettier on changed files.
- **Evidence:** dry-run output for 3 real recent game nights: posts and one scrum question per
  reporter, before and after, side by side. A dry-run name-addressed message to "June" gets no Halberd
  answer. If the dry-run can take a made-up sheet, also run the bible's 7-0 test night ("Testing and
  administration": A 4 G 1 A, B 4 A, C 12 hits, goalie 28 saves) and compare with the expected
  line for each reporter there.
- **Name-blind swap test (R109):** 8 lines from the dry run, one per reporter, names removed. A reader
  matches each line to its reporter. Small by design (about 10 minutes). Report how many match. This is
  not the bible's 165-case program.
- **Real transcripts as dry-run fixtures (R111):** replay at least 3 real exchanges from the pack (04:
  the Gord 7-0 gripe, the cross-position comparison, a stop request, a repeated question). Keep player
  names out of any shared report.
- **Verifier checklist (R110, R39):** the bible's "red flags" list per character (Gord: mindless
  negativity; Rico: all caps everywhere; Wade: recaps; and so on), plus the organic-chemistry rules: no
  forced fights, no designated winner, no instant reconciliation, no cross-chatter. One screen. The
  Verifier checks the dry-run output against it.
- **If two reporters still make the same point** with the new voices: stop and report it. An angle
  rule in `apps/discord/src/news/prompts.ts` is a separate task.

## Done when (written before the work starts)

- **Done when:** on the dry-run nights, the 8 reporters reach visibly different points from the same
  game (no two posts about the same game make the same point), every fact is on the sheet, and no
  Halberd output appears anywhere.
- **Also done when:** every brief has a flaw line and a warm line; every bio has one canon line; the 8
  have pair lines with a neutral `reply` paraphrase for each blocked jab word; Gord's "never apologises"
  is reworded; the name-blind swap test is run and its result is in the Report; the Verifier checklist
  is run.
- **Not done if:** any voice brief is more than about twice its current length; a post recites the box
  score; a bio or brief claims video, plays, shot quality or other data the bots lack; swearing goes
  beyond the current mild list and the current three reporters; a flaw line is a wrong number; a pair
  line holds a blocked jab word without a neutral paraphrase, or names a cut character; a brief lets
  Father Rink feud; a favourite, grudge or rival line can hit a "Go easy" or "Leave me out" player.

## Stop conditions

Stop and write "Blocked" in the Log when: a path outside "May edit" is needed; the "done when" rule
is unclear; an operator decision is needed; a live write, deploy or anything irreversible comes next.
Switching Halberd off on live is a live write: the operator does it (one click in the Press Box), or
says OK.

## Log

Newest last. One line each: date, what was done, result. End with `Resume: <the next step>` (keep
only the latest Resume line).

- 2026-11-29: task written from the cast decision (non-Lead chat). Not on the board yet.
- 2026-12-01: inputs from the ChatGPT handoff added (voice table, 7-0 test night). The bible body
  is now the newer handoff copy; its cast header still wins.
- 2026-12-01 Lead3: scope widened from the ChatGPT pack review (`docs/planning/2026-12-01-chatgpt-pack-review.md`):
  goals 7 to 12 (flaw line R3, canon line R30, pair lines R32/R33/R35, Gord R8, press levels, Rink),
  the warning on overrides, and three evidence items (R109, R110, R111).
- 2026-12-24 00:10 Lead5: operator "finish cast v2" and "Full, about $12" (dry run, hard stop $15). State now: goal 5 is DONE on main by the [retire-June task](2026-12-11-discord-retire-june.md) (12-11: switched off everywhere, history kept) and the story editor (`RETIRED_REPORTER_IDS`): only check it, do not redo it. The old draft is on local branch `work/cast-v2` (worktree `.claude/worktrees/cast-v2`): `1674d660` (voices, bios, 56 pair lines in `reporters.ts`) and `5e259dcd` (the 13 uncommitted files of 12-04, saved by the Lead; most were Halberd removal, now on main). That branch is about 350 commits behind main: start a fresh branch from main and carry over only what is still needed (mostly `reporters.ts`, `relationships.ts`, tests); never merge the old branch. Raise `NEWS_RULES_VERSION` is the Lead's at merge.
- 2026-12-24 00:12 task agent: started on `work/press-cast-v2` from main `72f818e4`.
- 2026-12-24 00:25 task agent: step 1 done (`e606a5cc`): voices, bios, 56 pair lines, `likely` reply pairs, tests. Carried by hand from `1674d660`, not merged. Goal 5 checked on main: already done, not changed.
- 2026-12-24 00:30 task agent: dry-run CLI `apps/discord/src/news/cast-dryrun-cli.ts` (+ `cast-dryrun` script) built and run with `--fake` only (0 paid calls, $0.00). **Blocked: need the read-only URL.** Auto mode refused reading Hotel-Echo's `POSTGRES_PASSWORD` for the tunnel; per the Lead's rule I did not work around it. Without it there are no real fact sheets (the web `/internal/news/*` routes need the database). No tunnel is open; no URL file was written.
- 2026-12-24 00:45 Lead: unblocked (operator OK; the Lead made the read-only URL file and the tunnel). Lead-accepted: the `likely` reply-pair weight, Halberd's retired bio, the two golden hashes in `press/memory-wiring.test.ts`.
- 2026-12-24 00:55 task agent: one "before" run was lost when the session ended (it wrote its file only at the end): its spend is not measured. CLI now writes as it goes (`0de804e1`).
- 2026-12-24 01:28 task agent: dry run done (3 real games + the 7-0 night, 21 scrum questions, 4 replays, before and after), swap test, Verifier checklist. State = Verify.
  Resume: the Verifier checks the side-by-side file against the checklist below; the operator reads the samples.
- 2026-12-24 01:40 Lead5: Verifier PASS WITH NOTES (paths OK; db 515 + news 384/384, discord 2526/2526; facts: 0 hard errors from the voices, about 5 soft lines; the 3550 'overtime' is a sheet bug, `wentToOvertime` in apps/web/src/lib/match-recap.ts). "Done when" line 1 (no two posts on the same point) is NOT met, same as before: the operator accepted that and asked for a separate angle task, plus an overtime-bug task. Operator "2 fixes, merge": Lead fix in reporters.ts: Mercer stops when told to; Gord concedes a fact "the numbers prove wrong" (not "the sheet"); Mercer trimmed to stay at 2.00x. The "only from the fact sheet" line stays (contract test, spec 12.2). Two system-prompt hashes in memory-wiring.test.ts updated again. NEWS_RULES_VERSION 2026-12-24.1. Dry-run spend: $6.19 measured in 158 calls; best estimate $8.71, max $11.19. Merged; deploy press + news waits for the operator's OK.
- 2026-12-24 01:54 Lead5: operator "yes deploy it". HE pulled `a5a08cb2`; rollback `:rollback-he-2026-12-24-pre-cast-v2` (news, press); built and restarted; both running, 0 restarts; rules 2026-12-24.1 and the new Mercer line are in the images; Barlow in 30 of 30 threads. Old rollback images trimmed to 2 per service.

## Report (task agent fills when state = Verify)

- **What changed (visible effect):** new bio and voice brief for the 8 live reporters (`packages/db/src/news/reporters.ts`): what each one notices, one flaw line, one warm line, how a wrong fact and a missed prediction are admitted, one canon line per bio (age, years), the press-level line in every brief with favourites (Gord, Mercer, Rico, Talia, Mara, Lyle). Gord: "never apologises for an opinion, always concedes a number or fact the sheet proves wrong". Rink never feuds; his lowest note is a warning. Quill's bio names no shot quality or possession value. Halberd's bio says she is retired (her page changes at the `web` deploy). Mercer uses the bible's word list. 56 pair lines (one per direction among the 8) from the canon history; each jab word has a neutral `reply`. Reply weight 3x goes only to the 14 `likely` pairs (`assign.ts`). Voice length against the old: 1.71x to 2.00x (test: at most 2x). New read-only tool `apps/discord/src/news/cast-dryrun-cli.ts` (`cast-dryrun` script).
- **How it was checked:** `pnpm --filter @eanhl/db build`; db `dist/news/**` tests 384/384 (370 before, +14 in `reporters.test.ts`); discord typecheck pass, tests 2526/2526; web typecheck pass; prettier on changed files pass. June: `addressed.test.ts` June tests pass (no answer from anyone); every dry-run plan has the 8 live reporters and no Halberd.
- **Dry run (paid, live model `claude-opus-5-5`):** games 3555 (L 2-3), 3550 (W 11-0), 3547 (OTL 5-6), all 6s, from 3 nights (12-22, 12-21, 12-19); the 7-0 test night made from 3550; one scrum question per scrum reporter (7, Rink is not a scrum reporter) to one player of each game; 4 replays of pack exchanges (cross-position comparison, the gripe after a big win, a stop request, a repeated question). Before = detached `main` at `72f818e4` with the same CLI copied in; after = this branch. Nothing written to a database, nothing posted. Full side-by-side (holds member names, not in git): `/tmp/claude-1000/s/058630686788/scratchpad/cast-v2-side-by-side.txt`.
- **Spend:** measured $6.1933 in 158 calls (before $2.7052, after $3.4881). One lost "before" run of the same samples: not measured; its re-run cost $2.5125, so the best estimate of the task total is **$8.71**, upper bound $11.19 (the guard counted $5.00 for it). Under the $15 stop.
- **Results:**
  - The posts of a game now differ more in voice and in focus: Gord owns his missed prediction ("Not my finest prediction. Moving on."), Mercer attacks a colleague's premise, Talia picks the overlooked defenceman, Mara says "no signal yet", Rico gets one caps punchline. No post recites the box score. Every accepted post passed the fact check and the review.
  - **Still the same point (stop rule, an angle task in `prompts.ts`):** two reporters make the same point in each real game, and the same pairs did it before: 3555 Bergstrom and Rink (the ended point streak and his 7 shots); 3550 Barlow and Bergstrom (the tied club record), Mercer and Rink (the defenceman's 3 assists); 3547 Gord and Barlow (top cap hit earned), Mercer and Rico (the AI goalie's 73.9%). Cause: the post plan gives each post a different `topFacts` id, but several ids hold the same player fact. Not fixed here.
  - 7-0 night: before was NOT ACCEPTED (a check failure in 3 writes); after: Wade concise news, Mercer broader inference (power play), Rico the spectacle (the shutout), Talia the overlooked player (12 hits from defence), Mara a verified outlier (attack time), Lyle a milestone, Rink spoke (allowed). Gord gave the record, not the bible's "physical disparity" line.
  - Scrum questions: after, Talia asks how it felt, Mara asks "variance or design", Wade asks what is repeatable. Many questions still have the same shape ("what kept it from...") in both versions.
  - Replays: the gripe: after, Gord credits the player's line and keeps the team point, without an apology for the opinion. Repeated question: after, Mercer answers the claim and says when he will concede. Cross-position comparison: no answer in both versions (a check failed twice), so the concession could not be shown. Stop request: before, Mercer jabbed the player who asked to stop; after, no answer (a check failed). That is silent, but it does not prove that he respects the stop.
- **Swap test (R109):** the 8 posts of game 3555 (after), names removed, shuffled; one blind reader (a separate model session that got the bios only): **8 of 8 matched**, confidence medium (Barlow and Voss low).
- **Not done:** no other paid calls. The angle overlap above is reported, not fixed (separate task). The worktree `.claude/worktrees/press-cast-v2-before` (detached, no commits, one untracked CLI copy) can be removed.
- **Git state:** `work/press-cast-v2` at the commit of this Report; based on `main` `72f818e4` (main has not moved: no rebase needed); checks pass.

## Verifier checklist (R110, R39): one screen

Check each post, question and reply in the side-by-side file (after side) for:

- **Gord:** no mindless negativity, no repeated insult; rare praise has no "but"; he concedes a proved fact and owns a missed prediction; no apology for an opinion.
- **Mercer:** no empty intellectualism, no contrarian loop; every argument has a point from the sheet; a jab hits a claim, never a person.
- **Rico:** caps for one punchline only, never a whole post; no generic excitement; no invented crowd.
- **Wade:** no constant recap or long post; one plain point.
- **Talia:** no invented feelings; asks how it felt, never asserts it.
- **Mara:** no unsupported certainty; like-for-like comparisons (position, mode); sample size said.
- **Lyle:** no generic wisdom; no "back in my day" or invented anecdote.
- **Rink:** no random proverb; no feud, grudge or anger; brief.
- **All:** every number on the sheet; no box-score recital; no Halberd; mild swearing only from Gord, Mercer, Rico; no "Go easy" or "Leave me out" player criticised.
- **Chemistry:** no forced fight; no designated winner; no instant reconciliation; no excessive cross-chatter (a reply to a colleague must still make a hockey point).

## Verifier result (Verifier fills)

- **Ran:**
- **Got:**
- **Compared with claim:**
- **Verdict:**
- 2026-12-01 Lead3: note from a side chat: `loadPressDiscord` (`apps/discord/src/press/config.ts`) requires all 9 `PRESS_TOKEN_*` values, Halberd's too. Retiring her must keep her token in the env, or the code must stop requiring it. Decide in the build.
