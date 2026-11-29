# Task: Interview quality: time-aware sheets, varied questions, follow the player's story

- **State:** Running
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
- Resume: task agent starts.

## Report (task agent fills when state = Verify)

- **What changed (visible effect):**
- **How it was checked (commands, numbers):**
- **Not done:**
- **Git state:**
