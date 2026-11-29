# Task: Reporters hear their names in chel; politics allowed, reporters neutral

- **State:** Running
- **Lane:** Discord (`apps/discord/src/press/`)
- **Risk:** medium (public bot text; a change to the safety screen)
- **Slug:** press-chat-addressed (branch `work/press-chat-addressed`, worktree `.claude/worktrees/press-chat-addressed`)
- **Operator approval:** 2026-11-28 ("Lets go with 2"; "not all messages require replies, but some do"; "lets lift
  the political ban and make it so the journalists are neutral and any reponse is in reaction, they do not bring it
  up, for example gord could answer: 'no i am not, why do you ask?' or someother cleaver or funny reply")
- **Helper model:** Sonnet
- **Operator gate before merge:** yes (dry-run answers for the real messages below; nothing posted)
- **Needs a deploy:** `press` (the operator's OK); raise `NEWS_RULES_VERSION` at merge (the Lead)

## Why (from chel, read only, 2026-11-28)

The reporters answer in the main channel only when a member uses Discord's **Reply** on a reporter post
(`PRESS_WIRE_REPLIES=1`, `wire-replies.ts`). Nobody does. Teammates type at the bots by name or tag the reporters'
role, and get silence:

- erb: "Talia ur the goat" (after a Talia Voss post)
- samich: "sybau gord" (after a Gord Pettibone post)
- Stick Menace: "<@&reporters role> did the Israeli government send you to this press conference?"
- (11-22) a guest: "i'm erbs assistant and on behalf of erb u a bitch mara we will not be answering questions"

## Goal and visible result

1. **Addressed messages:** a plain message (not a Reply) in the press channel that addresses a reporter is handled
   like a wire Reply to that reporter's latest post in the channel. Addressed = a reporter's first or last name as a
   word ("Talia", "gord", "Mara", "Pettibone"), an @mention of a reporter bot, or a tag of the reporters' role.
   A role tag alone goes to the reporter who posted last in the channel. Names that are also plain words (June,
   Rico, Wade, Dex, Vale, Rink, Quill) count only when the cheap screen agrees the message is spoken to that
   reporter; the screen returns `addressedTo: <reporter id> | null`.
2. **Not every message gets an answer:** the reporter answers when there is something to react to (a question, a
   jab, a compliment worth a line, a claim to push back on); plain banter, gifs, links and one-word noise get no
   answer (the existing `answer: false` path). Tests show both cases.
3. **Politics allowed, reporters neutral:** politics, elections, governments and public figures are no longer
   off-limits when a member raises them. The reporter never brings them up, takes no side, states no real-world
   claim, and answers only in reaction, short and in voice, preferably a clever or funny deflection (Gord to Stick:
   "No, I am not. Why do you ask?"). Still off-limits, as today: slurs, hate against a group (religion, ethnicity,
   nationality and so on), threats, family, real-life private matters. A message that mixes a political jab with
   hate stays off-limits.
4. **Limits (Lead's defaults):** at most 1 answer per member per reporter every 10 minutes; at most 6 addressed
   answers per hour in the channel; no answer to a reporter post older than `REACTION_MAX_AGE_MS`; the Reply path
   keeps its own rules. Relationship points (praise, insult) as today.

## Paths

- **May edit:** `apps/discord/src/press/` (gateway router, `wire-replies.ts`, `hard-lines.ts`, a new module for
  addressed messages, their tests), this task file.
- **Must not touch:** `packages/db/` (no migration; if the limits need storage, use in-memory counters and say so),
  the news desk, the web app, everything else.

## Checks

- **Checks (guide section 6):** typecheck discord; `pnpm --filter @eanhl/discord test`; prettier and eslint on
  changed files against `main`.
- **Evidence:** dry run (real model calls, nothing posted or stored) of the screen + answer for the 4 messages above
  and 4 made-up ones (a June-the-month sentence, a gif link, a plain "gg", a hockey question to Rico). Paste the
  outputs in the Report: addressed-to, off-limits yes/no, answer yes/no, the text.

## Done when (written before the work starts)

- **Done when:** the 3 real addressed messages (Talia, gord, the role tag) are routed to the right reporter; Stick's
  role-tag question gets a neutral, in-voice reaction that takes no side; "June" as a month and "gg" get no answer;
  slurs and hate stay off-limits (tests); limits hold (tests); checks pass.
- **Not done if:** a reporter raises politics on its own, takes a side, or answers a message that was not addressed
  to it.

## Stop conditions

Stop and write "Blocked" in the Log when: a path outside "May edit" is needed; the "done when" rule is unclear; an
operator decision is needed; a live write, deploy or anything irreversible comes next.

## Log

- 2026-11-28 Lead3: written from the chel read and the operator's answer. `PRESS_WIRE_REPLIES=1` on live; only
  Barlow's client has the message-content intent (it routes for all reporters).
- Resume: task agent starts (P2).

## Report (task agent fills when state = Verify)

- **What changed (visible effect):**
- **How it was checked (commands, numbers):**
- **Tried, no gain:**
- **Not done:**
- **Git state:**

## Verifier result (Verifier fills)

- Not needed (no claimed number); the operator reads the dry-run answers.
