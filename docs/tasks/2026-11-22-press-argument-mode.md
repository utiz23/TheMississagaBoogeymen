# Task: Argument mode: an aggressive reporter rebuts a player who pushes back

- **State:** Ready
- **Lane:** Discord (`apps/discord/src/press/`)
- **Risk:** medium (public bot text, a sharper tone; more model calls)
- **Slug:** press-argument-mode
- **Operator approval:** 2026-11-22 00:25 ("D3 D4 D5 a")
- **Helper model:** Sonnet
- **Operator gate before merge:** yes (dry-run sample exchanges)
- **Needs a deploy:** `press`

## Why (player feedback, 2026-11-22)

Stick Menace after interview 5 (Lyle Bergstrom): "lyle didnt go back and forth with me, he just asked questions
and he answered, then onto the next one." He wants the aggressive reporters to rebut: reporter "quiet night, 1
shot, 0 points", player "you arent looking at everything, we won, we played as a team", reporter answers that.
"He wants to see an argument."

Today: an interview has at most 1 follow-up (`INTERVIEW_MAX_FOLLOWUPS = 1`) and never two in a row; a scrum
follows up once on a "strong" opening and closes. So no reporter can argue past one exchange.

## Goal and visible result

When the player **pushes back** on a question from an arguing reporter (the judge already sees "a real answer
that pushes back"), the reporter may **rebut**: answer the player's point in voice, with the sheet's numbers or
the player's own words, and end on a question or a challenge. The player may answer again. After the round
limit the reporter closes in voice. Scrums and interviews both. Every rule stays: hockey only, numbers only
from the sheet / notes / answers, no profanity past the reporter's rule, never real life, "Go easy" players
never get it, hard lines never acknowledged, a player who says it is over ends it.

## Decisions (operator, 2026-11-22: "D3 D4 D5 a")

- **D3 Who argues:** **chosen: a.** a) Dex Mercer and Gord Pettibone only (Lead's advice: the two written as combative);
  b) also any reporter on the feud side with the player; c) every reporter.
- **D4 Who gets it:** **chosen: a.** a) every player at press level "full" (Lead's advice: no database change; "Go easy"
  stays out); b) only players who opt in (a new press level: a migration, high risk, slower).
- **D5 How long:** **chosen: a.** a) up to 2 rebuttals per answer, then the reporter closes (Lead's advice); interviews may
  then have up to 2 follow-ups in all; b) 1 rebuttal; c) 3 rebuttals.

## Added scope (2026-12-01, from the ChatGPT pack review)

- **Conceded stays conceded (R43).** One line in the rebuttal prompt: a point the reporter conceded in
  this conversation is not argued again. Keep a short list of conceded points for the conversation.
- **Argument ending style (R46).** One line in the Gord brief and one in the Mercer brief: Gord ends with
  a limited concession ("fair, on that one number"); Mercer ends with a reframe. Do not widen D3 beyond
  those two until the first dry run is read.
- **R5: a valid fact is always acknowledged, for all 8 reporters, in wire and addressed replies.** This
  part is part of this task's scope for now (the Lead may split it into its own task later). It is one
  clause in the prompts of wire replies and name-addressed replies (`wire-replies.ts`, the addressed
  reply code): "if the sheet shows the player is right, say so in the first clause. Only the opinion may
  survive." Today rule 3 in `wire-replies.ts` even forbids using the teammate's numbers; the clause must
  not allow a number that is not on the sheet. About 20 lines of prompt text and a test.
  Reason: on 2026-11-28 Pettibone called a defenceman "overrated" next to forwards, in a post, and the
  player was right. No format had a rule to say so.
- Press levels still hold: "Go easy" and "Leave me out" players get no hard line from any new text.

## Paths (draft)

- **May edit:** `apps/discord/src/press/asker.ts`, `interview-rules.ts`, `interview.ts`, `interview-asker.ts`,
  `question.ts`, `interactions.ts`, `panel.ts`, their tests, this task file.
- **Shared paths needed (Lead OK required) for R5:** `apps/discord/src/press/wire-replies.ts`, the
  addressed-reply code (`addressed.ts`), their tests, and the Gord and Mercer briefs in
  `packages/db/src/news/reporters.ts` (also edited by the cast-v2 task: agree an order with the Lead).
- **Must not touch:** schema/migrations (unless D4 b, as its own task), the news writer, other services.

## Checks

discord typecheck; discord tests; prettier; eslint on changed files. Evidence: dry-run exchanges (no posting)
for 3 cases: a pushback (rebuttal comes, then a close at the limit), an agreeing answer (no rebuttal), a "Go
easy" player (never a rebuttal).

## Done when (written before the work starts)

- **Done when:** in the dry runs, a pushback to an arguing reporter gets a rebuttal that answers the player's point
  (not a new topic), the exchange stops at the D5 limit with a closing line, a non-arguing reporter and a "Go
  easy" player get no rebuttal, and the checks pass. Reason: the player asked for an argument, not a longer list
  of questions.
- **Concession check (R42):** a dry run where the player is right on a fact (a number on the sheet)
  and the reporter concedes it in the first clause, keeps only the opinion that is still true, and does
  not argue the conceded point again in the next round (R43). Run it for Mercer and for Pettibone.
- **R5 check:** one dry run each for a wire reply and a name-addressed reply where the sheet shows the
  player is right. The reply says so in the first clause, for at least 3 of the 8 reporters, including
  one calm reporter (for example Barlow or Bergstrom).
- **Verifier checklist (R39):** no forced fights, no designated winner, no instant reconciliation, no
  cross-chatter between reporters (the organic-chemistry rules in the bible).
- **Not done if:** a conceded point comes back in the same conversation; a reply concedes a fact that is
  not on the sheet; a "Go easy" player gets a hard line.

## Log

- 2026-11-22 00:21 Lead3: written from Stick Menace's feedback (relayed by the operator). Read only: interview 5.
- 2026-11-22 00:25 Lead3: operator "D3 D4 D5 a" → Ready (Dex Mercer + Gord Pettibone; every "full" player; up to 2
  rebuttals, interviews up to 2 follow-ups).
- Resume: a task agent takes it (P2).
- 2026-12-01 Lead3: input from character bible v2 (`docs/specs/character-bible-v2.md`, relayed by a side chat): when a player proves a fact wrong, the reporter accepts it and keeps only the opinion that is still true (a factual concession is mandatory). No circular questioning or looping arguments.
- 2026-12-01 Lead3: scope added from the ChatGPT pack review: R42 concession dry run, R43 conceded stays conceded, R46 ending style (Gord, Mercer), R5 one-clause rule for all 8 reporters in wire and addressed replies (in scope here; the Lead may split it out later).

- 2026-12-04 Lead3: operator: the media-blowup patterns also guide how bots answer PLAYERS (call out curt answers, snap back, refuse one player, walk out, ending a talk). See the "Bots responding to players" table in `docs/research/2026-12-04-media-blowups-guide.md`.
