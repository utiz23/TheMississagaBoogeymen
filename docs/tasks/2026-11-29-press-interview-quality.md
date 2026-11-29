# Task: Interview quality: time-aware sheets, varied questions, follow the player's story

- **State:** Deployed 2026-11-29 (`press` at `70491aea`; rules 2026-11-29.1; rollback `:rollback-he-2026-11-29-pre-r3-b-iq`)
- **Lane:** Discord (`apps/discord/src/press/`) + Web/Queries (the interview's facts) only as needed
- **Risk:** medium (public bot text)
- **Slug:** interview-quality (branch `work/interview-quality`, worktree `.claude/worktrees/interview-quality`)
- **Operator approval:** 2026-11-29 ("review the current joey flopfish interview, its going a bit flat"; "make proposed
  fixes based on joeys interview")
- **Helper model:** Sonnet
- **Operator gate before merge:** yes (dry-run interview samples)
- **Needs a deploy:** `web` if the sheet changes, then `press`; raise `NEWS_RULES_VERSION` (the Lead, at merge)

## Why (interview 7, Dex Mercer with Joey Flopfish, started 2026-11-29 02:05)

The interview was built on Joey's latest night, **2026-11-08**, three weeks old; Dex called it "tonight's sheet".
Joey: "seems like he only knows about my last 3 games, I havent played in more then a month". The six questions
(read from `news_interview_answers`, interview_id 7):

1. "15 shots ... Was that volume proof of nerve, or twelve misses dressed up as pressure?"
2. "four goals on 7 shots ... pure finishing, or a shooter who stops looking for anybody else ...?"
3. "30 goals and 59 assists ... the finisher, or a passer who just found the net this week ...?"
4. "Goals in 3 straight games ... real proof, or a hot hand that hides a team getting outworked?"
5. (follow-up) "Three games counts as 'that many' now? Brady Budo HC out-shot the club 21 to 16 ..." — Dex mixed up the
   club's 11-game out-shooting run with Joey's 3-game goal run; Joey caught it.
6. "club goals mark of 628 ... points mark of 1471 ... record chase still alive, or ... a museum piece now?"
   Joey's best material came unprompted: "ive been on IR for a couple months now, aswell ive change my POS to defense from
   offense, when I get my mojo back itll be a different story". Dex's last question then turned it into an accusation.

## Goal and visible result

1. **Time-aware interviews:** when the interview's night is old (more than about 7 days), the facts say so: last game
   date, days since, the club's games and record since, and the reporter frames it as an absence or a return story,
   never "tonight". The season, career and record-chase facts lead; the old night is context.
2. **Varied question shapes:** at most two "X or Y?" either-or questions per interview; the rest open questions, a
   setup that invites a story, a stat to react to, a callback to his own earlier answer. Aggressive reporters (Dex,
   Gord) stay sharp but not formulaic.
3. **Follow the player's story:** when an answer opens a new storyline (injury, position change, role, a teammate, a
   goal), the next question follows it with curiosity first; a challenge may come after, not as the first reaction.
4. **No misquotes in follow-ups:** a follow-up that restates a number must take it from the sheet (or the player's own
   words) and match it; a check rejects a follow-up whose numbers are not on the sheet or that mixes two facts.
5. **Freshness:** a GM-triggered interview on a player whose last game is old says so in the offer/opening line.

## Paths

- **May edit:** `apps/discord/src/press/interview-asker.ts`, the interview flow files in `apps/discord/src/press/`
  (+ tests), the interview facts builder in `apps/web/src/lib/news/` or `packages/db/src/news/` only for the new
  "time since" facts (+ tests), this task file.
- **Must not touch:** contracts code; the scrum asker's other rules; everything else. Another agent (part B, branch
  `work/contracts-b`) edits `apps/web/src/lib/news/` (contract facts): keep your change there small and separate
  (a new field/module) so both merge cleanly.

## Checks

- typecheck discord (+ web/db if touched); discord tests; web unit if touched; prettier; eslint on changed files.
- **Evidence (operator gate):** dry run, real model, nothing posted or stored: replay interview 7's situation (Joey,
  night 2026-11-08, Dex) with the new rules: 6 questions, using Joey's real answers where they fit; plus one fresh-night
  interview sample for contrast. Show both.

## Done when

- **Done when:** the replay frames the night as three weeks old and leads with season/career; at most two either-or
  questions; the IR/defence answer gets a curious follow-up; no follow-up misquotes a number (test); checks pass.

## Log

- 2026-11-29 Lead3: written from interview 7 and Joey's feedback.
- 2026-11-29 task agent: built on `work/interview-quality` (commit f5ce8218), dry-run replay and contrast done, Report written, State Verify.
- 2026-11-29 Lead3: operator "deploy all three". R3 merged; contracts-b rebased; interview-quality rebased on it
  (conflict in interview-asker: kept both checks); rules 2026-11-29.1; web 951, discord 1066, db 256+287 pass (3 db
  files need a DATABASE_URL, same on main). Merged ff `70491aea`; web, press, news rebuilt. Live sheet 3480 has
  contract lines; Barlow in 11 of 11 threads.

## Report (task agent fills when state = Verify)

- **What changed (visible effect):**
  - **Old night (more than 7 days).** New `apps/discord/src/press/interview-absence.ts`. The interview now carries a time check:
    "the night on the sheet was N days ago ... since then the club played G games (W-L-OTL)". The question writer and the
    follow-up judge get it as a desk note; the numbers are allowed. The prompt tells the reporter to frame an absence or a
    return, lead with season, career, records and milestones, and use the old night as background only (one question at most).
    A code check refuses "tonight", "last night", "yesterday", "this week", "today", "just now" for an old night, in questions,
    follow-ups, and the Q&A article (headline, dek, intro; the article prompt also gets the time check).
  - **Offer and opening line.** When the last game is more than 7 days back, the offer (GM or auto) and the `/interview`
    opening line add: "Your last game was Sunday, November 8, N days ago, so the questions start from your season and career."
  - **Question shapes.** New `interview-shape.ts` plus rules 2a-2d in `INTERVIEW_RULES`: at most 2 either-or questions per
    interview (code check counts the history, a third is sent back; the prompt says how many are used and suggests a shape:
    open, stat to react to, setup for a story, look ahead, callback, bigger picture). Sharp reporters keep the edge in tone.
  - **Follow his story.** Rule 2c and a prompt line when an earlier answer exists: read the last answer; a new storyline
    (position change, role, time away, teammate, goal) gets a curious question first, challenge later; hockey side only (never
    injury or health). The same guide is added to the follow-up judge.
  - **Follow-up numbers.** The judge (via new optional fields in `asker.ts`: `when`, `followUpGuide`, `followUpCheck`,
    `reviewExtra`; the scrum does not set them, so scrums are unchanged) refuses a follow-up that puts numbers of different
    facts together (each object of the sheet is one fact), a third either-or, or "tonight" on an old night; the review gets a
    rule against joining facts or misstating his words.
  - **Data.** One new read-only query `clubResultsAfterNight` in `packages/db/src/queries/news-interviews.ts` (club games
    after a night, active title, not DNF; plus a SQL test) wired through the interview store. **No change to the fact sheet,
    the contract or `apps/web`** (the time facts are built in the press service), so no `web` deploy and no overlap with
    `work/contracts-b`. This is a deviation from the "May edit" line: the one query lives in `packages/db/src/queries/`
    (the interview query file) because the discord service reads the database only through `@eanhl/db/queries`.
- **How it was checked (commands, numbers):**
  - `pnpm --filter @eanhl/db build`, `pnpm --filter @eanhl/discord typecheck`: clean.
  - `pnpm --filter @eanhl/discord test`: 1056 pass, 0 fail (1041 before; 15 new). db: `node --test dist/queries/__tests__/news-interviews.test.js`: 12 pass.
  - `pnpm exec prettier --check` on all changed files: clean (`pnpm format:check` lists old unrelated docs/research files only). eslint: the two new modules and their tests are clean; the changed old files add no new error (old repo-wide drift unchanged).
  - **Dry run** (real `claude-opus-5-5`, the press's own writer, nothing posted or stored, live fact sheets read-only): 16 model calls, about $1.24 (cost table of `news/cost.ts`) for both interviews.
  - Check on the real interview 7 data: 5 of its 6 questions were either-or by the new detector (new rule allows 2).
- **Replay of interview 7** (Joey Flopfish, night 2026-11-08, Dex Mercer; clock set to 2026-11-29 02:05 Edmonton = 20 days after the night by the
  night-key rule; club since: 52 games, 31-20-1, read from the live database). Answers marked "real" are Joey's own words from interview 7; "SAMPLE" were
  written by the task agent in his style, because his real answers did not fit the new questions.
  1. Q: "Joey, 52 games have gone by since your last one on November 8, and the club went 31-20-1 in them. You're sitting on 89 points in 60 games this season. So what does that record say about what your 89 points are actually worth to this team?"
     A (real): "its still alive, ive been on IR for a couple months now, aswell ive change my POS to defense from offense, when I get my mojo back itll be a different story"
  2. Follow-up (the judge, after answer 1): "Forward to defense is no small swing for a guy with 89 points in 60 games up front this season. Walk me through it: what made you give up the scoring role for the blue line?"
     A (SAMPLE): "the team needed bodies back there and i can see the whole ice from the blue line, still learning my gaps tho"
  3. Q: "Seeing the whole ice is a nice line, but gaps are exactly where new defensemen get exposed. Take me back to the switch: what does a guy with 30 goals this season see from the blue line that he never saw up front?"
     A (real, from old Q3): "a point is a point, if im open for the shot you know its going in, if im not open for it, its going to get to an open man"
  4. Q: "A point is a point, you say. Fine. The club went 31-20-1 without you, so the comeback has to be proof, not spin. When you step back in on the blue line, what does getting your mojo back actually look like on the scoresheet?"
     A (SAMPLE): "more points from the point honestly, clean breakouts, and i just want to get back to scoring every night"
  5. Q: "You said you just want to get back to scoring every night. You hold the club's NHL 24 points record at 1471. Tell me how that scoring-every-night standard survives a blue line where, by your own words, you're still learning your gaps."
     A (SAMPLE): "ill take points where i can get them, the chase isnt over it just got a longer route"
  6. Q: "A longer route, you say. You set the club's NHL 23 goals record at 628, and a club that went 31-20-1 without you didn't exactly fold. So tell me about the chase: where does a blue-line version of it actually lead on this team?"
  - Reading it: no "tonight"; question 1 leads with the absence, season and club since; zero either-or questions (interview 7 had 5 of 6); the IR/defence answer gets a curious "walk me through it" follow-up, then a callback; no follow-up misquote (the only follow-up uses 89 points and 60 games from one fact). Weak spots: question 1 reads a little stiff ("what does that record say about what your 89 points are worth"); follow-up 2 assumes "give up the scoring role"; questions 4-6 lean on the same "31-20-1 without you" line, and 5 and 6 are two record-chase questions in a row. The reporter did not pick up "IR" itself (health: kept out on purpose).
- **Contrast: a fresh-night interview** (Beev, Dex Mercer, real sheet of 2026-11-24; clock set to the next day, so the night is fresh; the live latest night is 11-28 with 14 games, too costly for the budget). No time check, the sheet's own "The night" line:
  1. Q: "First hat trick of the season against The Dons114, four points, first star. Credit given. Now walk me through what changed, because a four-game goal streak has to be more than one hot night before anyone calls it proof."
     A (SAMPLE): "i just got open more, the guys kept finding me in the slot and i didnt overthink it"
  2. Q: "Eight shots against The Dons114, when your norm is 4.7 a game. That backs your slot story, I will give you that. So tell me what you actually did differently to get open there, because 'the guys found me' sounds like spin until you show the work."
- **Not done / limits:**
  - The follow-up number check cannot catch a coincidence of values: on the real 11-08 sheet, interview 7's own follow-up ("Three games ... 21 to 16") still passes, because the game's score 3-2 and its shots 21/16 sit in one fact. It does catch numbers from different facts (tested on a small sheet and in the judge test). The prompt guide and the review rule carry the rest; it is not a proof.
  - In the replay 3 of the 5 answers are SAMPLE text; only 2 are Joey's real words. The replay judged only answer 1 (cost). Relationships, takes and confirmed background were not set in the replay (neutral).
  - Not run: worker integration tests, the pre-push OCR suite (no Docker); no `pnpm --filter web build`. A real Discord check of the offer text is the operator's trial.
  - `NEWS_RULES_VERSION` not raised (the Lead, at merge). Deploy: `press` only (the discord image); the `web` image is untouched.
- **Git state:** branch `work/interview-quality`, on top of `main` (7dc811f7), commit f5ce8218 (code and tests) plus the docs commit with this Report. Not pushed.
