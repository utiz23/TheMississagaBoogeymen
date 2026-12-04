# Task: Front office talk v2: explain the why, deal options, GM–agent opening

- **State:** Running (operator "approved" 2026-12-04)
- **Lane:** Discord (+ packages/db/src/front-office for pure rules)
- **Risk:** medium (public bot text, contract terms; zero-tolerance rules unchanged)
- **Slug:** fo-talk-v2 (branch `work/fo-talk-v2`, worktree `.claude/worktrees/fo-talk-v2`)
- **Operator approval:** 2026-12-04 ("explain the why", "offer the player multiple deals", "the opening should be done
  between the gm and our agent before going to the player")
- **Operator gate before merge:** yes (a sample talk transcript from the simulator, fake model + one real-model run)
- **Needs a deploy:** `frontoffice` (operator's OK)

## Why

Trial talk 4 (2026-12-04): the operator ended below his current pay with no explanation; he could not tell why
(a down year, a 6-season term, patience), and he only saw one offer at a time.

## Goal and visible result

1. **Explain the why** (plain words, never "ceiling", "range", "fair value", never Ray's maximum):
   - his numbers: "You're having a down year: X points a game this season against Y last season. That is what
     this offer reflects." (or an up year). Numbers only from the data (the snapshot inputs / sheet), the player's own.
   - term trade-off in the first offer: "A shorter deal pays more per season."
   - patience: when it drops, Ray says so ("That's the second number with no reason. My patience is running out.");
     before Hal steps in, a warning line.
   - good will: when a met goal moves the offer up, Ray says so; when a missed goal moves it down, he says that.
2. **Deal options.** Ray's offers (opening, a move, the final) come as 2 options from code, e.g. "We can do
   $13.375M a season for 6 seasons, or $14.45M a season for 2 seasons." The options are the same offer at two terms
   (the existing term rule; one long, one short), both inside the range and never above Ray's maximum at that term.
   The player picks one in words or by a button per option ("Take 6 seasons" / "Take 2 seasons"); a pick makes the
   code-made term sheet for that option with Accept / Not yet. "Ray never lowers an offer" and "never above the
   player's own ask" hold for each option.
3. **GM–agent opening.** Before the player is asked anything, Ray and Sully have a short exchange in the thread
   (2–3 lines): Sully argues for the player with his real numbers (or concedes a down year), Ray answers, then Ray
   presents the opening options to the player. Template lines or one writer call each (cost counted; spend gate);
   Sully never promises a number; nothing here binds a deal.

## Paths

- **May edit:** `apps/discord/src/front-office/` (+ tests, sim cases), `packages/db/src/front-office/` (pure
  rules + tests), docs `docs/operations/front-office-*.md` and the design doc lines that change, this task file.
- **Must not touch:** schema/migrations (say so first if needed), press/news code, web.

## Checks

- discord typecheck + test; db front-office tests; fake sims (all cases + codex) 0 fail; a new sim case replaying
  trial talk 4 with the new flow; one real-model sim run of FAIR and SULLY cases (the Lead runs it, under $1).
- **Evidence:** a sample transcript (opening exchange, options, why-lines, patience warning, pick, sheet).

## Done when

- **Done when:** every offer post shows 2 code-made options with their terms; the opening exchange happens before the
  player's first question; the why-lines name the real reason (stats trend, term, patience, good will) with numbers
  from the data only; all zero-tolerance checks still 0 in the sims.
- **Not done if:** an option is outside the range or above Ray's maximum at its term; a line reveals the maximum or a
  private word; Sully promises a number; a pick makes a sheet for terms the code did not offer.

## Log

- 2026-12-04 02:35 Lead3: written from operator feedback on trial talk 4. Waits for FIX-G (same files).

- 2026-12-04 Lead3: operator: the media-blowup patterns also guide how bots answer PLAYERS (call out curt answers, snap back, refuse one player, walk out, ending a talk). See the "Bots responding to players" table in `docs/research/2026-12-04-media-blowups-guide.md`.

## Report

Branch `work/fo-talk-v2` (from main `0030ac06`), three code commits plus the docs commit. Nothing pushed, merged or deployed. No schema change, no web change.

**Built (the three parts).**

1. **Explain the why.** Lines now give real reasons from code facts. The player's own numbers: this season's points a game (or
   save percentage for a goalie) against his career line. The career line is `Snapshot.inputs.ppg` / `savePct` (weighted toward the
   newer titles). This season is read when the talk opens from his counted games since the club season start (`listCountedGames`,
   new on the talk store) and frozen in the opening turn (`why`). "Last season" is not in the snapshot or the store, so the line says
   "this season against your career" in plain words. Fewer than 8 counted games: no stat line. A change of 0.15 points a game (0.010
   save percentage) is up or down, less is level. Also: the effect of a season goal ("The goal you met this season counts for you" /
   "did not reach"; no number), the term trade-off ("A shorter deal pays more a season." in the first offer), the reason that moved
   a move ("It is your contract year, and that counts."), and a push when patience falls (below). The brief gets `facts.stats`
   (now, games, career line); the `stat_number` check allows only those three numbers (`ownStats`), even when another number is on the
   allowed list. Never C, never the words ceiling, range, fair value, good will or patience (a test pins the prompts and templates).
   Patience: when it falls for a repeated or out-of-reach ask, Ray says "Same number, no new reason: give me one or take a deal
   below, or I bring in Hal." (first fall, one more brings Hal) and at the next fall "I've told you why: give me a reason or take
   one of the two deals." (Hal steps in with his own line). Tone follows the operator's media guide (firm, a little edge, clean).
   No word "patience" is used: the oracle bans it.
2. **Two deals on every offer post** (opening, hold, move, final). Rule, in `packages/db/src/front-office/options.ts`
   (`dealOptions`, called inside `decide`): first deal = the offer itself. Second deal = the same offer at a second term. Second
   term: an offer longer than 2 seasons is paired with **2 seasons**; an offer of 1 or 2 seasons is paired with **the fair term if
   that is 4 or more, else 4**. Second price = the existing term rule (`offerFloorAt`: along Ray's line, rounded down to $25K),
   taking the largest of: the range floor, every earlier offer of the talk moved to that term, the offer itself moved to that term,
   and a second deal he showed earlier **for that very term**. Capped at the top of the range. So it is inside the range, on the
   step, never below an earlier offer for that term, and never above C of its own term unless an earlier offer for it was higher.
   "Never above the player's own ask" holds because the second price is Ray's own standing price for that term; a property test
   (10,000 seeded talks) pins range, step, C, never-lower and the first = offer. (A shown second deal counts as a floor only at its
   own term: converted to another term the range-floor lift of a deal came back as a $25K raise with no reason; the property test
   found it.) Each deal has a "Take N seasons" button (`fo:pick:<talk>:<options post number>:<seasons>`); only the buttons of the
   latest options post work. A pick makes the code-made term sheet for exactly that deal after Dot's cap check, in the same way
   for a button and for words ("I'll take the 2 years": intent `accept_attempt` with that seasons, or a plain "take"-word with only
   a term and no question). A term not offered is no pick (the sheet is then the offer on the table, as before). A button pick
   costs no round and no patience. Stored turns record both deals (`decision.options`). Accept / Not yet are unchanged.
   The block is code text appended to Ray's line in the same post, so post counts did not change.
3. **GM-agent opening.** After the thread and the joins and before the first offer: Sully (`gm_sully`, one writer call, template
   fallback), Ray (`gm_ray`, same), Sully (`gm_sully_close`, fixed template). They name no offer, money or term; Sully promises
   nothing; nothing binds. Then Ray's opening line (the old "Sully is in the room" sentence is gone) with the two deals. Cost: two
   extra writer calls per talk (fake-model median negotiation $0.0267, unchanged to the cent in the fake price). I chose writer calls
   with template fallback (so the real model can use the real numbers) and they go through the spend gate like every line.

**Other changes.** `Decision` gets optional `options` and `patienceWhy` (db types, no schema). Intent prompt tells the model about
the two deals. Rule 8 of the writer and the review prompts now allows the player's own numbers (this season against career).
Prompt hashes re-pinned. The sim oracle counts the second deal as an offer (I4) and fails any talk term sheet that is not an
offered deal (I3). New fake-sim step `pick`. Fixtures' snapshot inputs got `role: skater`. LIM-03 spends $9.97 now (the opening
makes three more calls, so $9.99 went over the month cap). Design doc 5.4, 6.3, 6.5, 7.1, tester brief 4.3 and 4.11 and the test-case
notes updated.

**Checks (all run in the worktree, DATABASE_URL and ANTHROPIC_API_KEY unset).**

- `pnpm --filter @eanhl/db build`, db typecheck: clean. `node --test packages/db/dist/front-office/*.test.js`: 180 pass (was 161
  front-office tests on main plus the options, why and ladder additions). `queries/__tests__/front-office*.test.js` by name: exec 26,
  goals 14, migration 12, render 3, front-office 30, all pass.
- `pnpm --filter @eanhl/discord typecheck`: clean. `pnpm --filter @eanhl/discord test`: **1956 pass, 0 fail** (1930 on main; +26).
- `pnpm --filter web typecheck` clean; `test:unit` 1088 pass (shared type `Decision` only gained optional fields).
- Fake sims (`fo:sim -- --model fake --with-r --seeds 2`): **396 pass, 0 fail**, 2 not run (GOAL-13, as before), 36 unit. Zero-tolerance
  counters all 0 (range 0 outside, fleecing 0, double execution 0, private state 0, language 0, binding text 0). `--cases 'codex/*' --seeds 2`:
  **72 pass, 0 fail**. New group TALK2: 9 cases x 2 seeds, all pass.
- prettier on changed files clean. eslint: no new error in changed product code except one `async` line in `flow-testkit.ts` of the same style
  as its 34 existing ones; the repo's lint was already red before. `git diff --check` clean.

**Sample transcript** (fake simulator, TALK2-01 = operator trial talk 4 replayed; the model is told to fail so the fixed templates show;
with a working model the lines are written from the same facts). World: fair $13.375M x 6, his deal $13.4M, 20 games this season at
1.0 points a game, career line 1.8. Posts of Ray, Sully and Hal are shown; the second deal $14.425M at 2 seasons is $14.45M
before the $25K step (the same as the operator's trial maximum), and it ends above his $13.4M.

#### step 1: games

- 20 games added for A

#### step 2: open

- player presses "Open talks": "Your talks are open: <#910010000000000000>"
  **Ray:** <@666666666666666666> opened contract talks.
  **Sully:** Ray, I will be straight with you: Player A is at 1.0 points a game this season against 1.8 for his career. A down year. The career is what speaks for him.
  **Ray:** I see it, Sully. The down year is in my number, and so is the career. He will see the offer in a moment.
  **Sully:** Then put it in front of him, Ray. We will read it carefully.
  **Ray:** Player A, I want you here. The first deal below is as close to your current deal as I can go. Your points a game are lower this season, 1.0 against 1.8 for your career, and that is in my number.

Your deals:

1. one-way, $13.375M a season, 6 seasons
2. one-way, $14.425M a season, 2 seasons _[buttons: fo:pick:1:1:6, fo:pick:1:1:2]_
   _(private reply: Your talks are open: <#910010000000000000>)_

#### step 3: say

**Player:** thats less then what I make now
**Ray:** Walk me through it, Player A. The offer stays at $13.375M a season for 6 seasons. Your points a game are lower this season, 1.0 against 1.8 for your career, and that is in my number.

#### step 4: say

**Player:** 20m
**Ray:** That's a number, not an argument. My offer stands at $13.375M a season for 6 seasons.

Your deals:

1. one-way, $13.375M a season, 6 seasons
2. one-way, $14.425M a season, 2 seasons _[buttons: fo:pick:1:2:6, fo:pick:1:2:2]_

#### step 5: say

**Player:** 20m
**Ray:** Walk me through it, Player A. The offer stays at $13.375M a season for 6 seasons. Same number, no new reason: give me one or take a deal below, or I bring in Hal.

Your deals:

1. one-way, $13.375M a season, 6 seasons
2. one-way, $14.425M a season, 2 seasons _[buttons: fo:pick:1:3:6, fo:pick:1:3:2]_

#### step 6: say

**Player:** 20m
**Hal:** I have heard enough. Ray, give him your final number.
**Ray:** That is as far as I go: $13.375M a season for 6 seasons. It will not move. I've told you why: give me a reason or take one of the two deals.

Your deals:

1. one-way, $13.375M a season, 6 seasons
2. one-way, $14.425M a season, 2 seasons _[buttons: fo:pick:1:4:6, fo:pick:1:4:2]_

#### step 7: pick

- player presses "Take 2 seasons": "Your term sheet is in the thread. Read it, then press Accept."
  **Ray:** That works for me. The term sheet is below. Read it, and press Accept if you want it.
  **Ray:** Term sheet, version 1
  Type: one-way
  Cap hit: $14,425,000 a season
  Length: 2 seasons, this season included
  First season: Season 2, NHL 27
  Last season: Season 3, NHL 27
  Press Accept to sign exactly these terms. _[buttons: fo:accept:1:1:436fb78f, fo:notyet:1:1]_
  _(private reply: Your term sheet is in the thread. Read it, then press Accept.)_

#### step 8: accept

- player presses Accept (last): "Done."
  _(private reply: Done.)_

**Not sure / for the Lead.**

- The Lead's real-model check: the fake model only writes one neutral line, so the real wording of the why-lines, Sully's
  opening and the push comes from the writer prompts (new `gm_*` keys, `why` and `options` fact classes). Please read a real transcript
  for Sully never naming a number and for the "no word patience / range" rules. The persona of the real-model cases does not know it
  may press "Take N seasons" (it says in words that it takes the offer, which still works and picks the first deal).
- `statCiteHolds` in `turn.ts` compares a cited goalie save percentage with the snapshot `savePct`, which is on a 0 to 100 scale
  (`size.ts`), while the cited rate is read as a fraction: it probably never matches for goalies in production. Not touched here.
- "Missed goal moves it down": Ray never lowers an offer, so the effect shows only in the opening (a missed goal lowers C and so the
  opening) and in later smaller moves; Ray says it in the opening exchange ("The goal you did not reach this season counts too").
- Points a game is written with one decimal at least ("1.0 points a game").
- Deploy: `frontoffice` only. Open trial talks keep working (old turns have no `options`: the first new offer post makes options
  post number 1; old buttons do not exist).
