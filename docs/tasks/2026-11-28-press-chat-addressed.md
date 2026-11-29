# Task: Reporters hear their names in chel; politics allowed, reporters neutral

- **State:** Verify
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
- 2026-11-28 task agent: done, in Verify. Branch `work/press-chat-addressed`, 3 commits on `main` d7b9b768. Dry run
  done (real model, nothing posted or stored). Needs `PRESS_REPORTERS_ROLE_IDS` in the press env before a role tag works.

## Report (task agent fills when state = Verify)

- **What changed (visible effect):**
  - A plain message (not a Reply) in the press channel that names a reporter now gets handled like a Reply to that
    reporter's latest post: same screen, same writer (`writeWireReply`), same store claim, same relationship points.
    New module `apps/discord/src/press/addressed.ts`; the router (`gateway.ts`) calls it under the same switch as
    wire replies (`PRESS_WIRE_REPLIES=1`).
  - Addressed = first or last name as a word (Talia, Voss, Mara, Gord, Pettibone, Lyle, Bergstrom, Barlow, Mercer,
    Halberd, "Father Rink"), an @mention of a reporter bot (the bot id is read from the token), or a tag of the
    reporters' role. A role tag alone goes to the reporter who posted last. June, Rico, Wade, Dex, Vale, Rink and
    Quill count only when the screen says `addressedTo` that reporter (the screen now returns it).
  - Not every message gets an answer: links, gifs and one-word noise (gg, lol, a bare name) are dropped by code
    before any model call; the writer sets `answer: false` when there is nothing to react to.
  - Politics change: the screen prompt and the `hard-lines.ts` doc comment no longer list politics, elections,
    governments or public figures. Slurs, hate against a group, threats, private persons, family and real-life
    private matters stay off-limits (a political jab mixed with hate too). The writer has a new rule 12 (never raise
    it, no side, no real-world claim, short in-voice deflection, light joke) and the review has a matching rule.
    The Reply path gets the same writer rules.
  - Limits, all in memory (no migration): 1 answer per member per reporter per 10 minutes; 6 per hour in the
    channel; none to a post older than `REACTION_MAX_AGE_MS`; the Reply path's night limit (8) also holds; the
    store's one claim per member per post also holds (a member gets at most one answer per reporter post, from
    either path). A restart clears the in-memory counters.
  - The reporter's latest post is found from the bot and webhook message ids that Barlow's gateway sees in the
    channel (ids only, in memory). When memory has none for that reporter, the router reads the channel's last 50
    messages once a minute over REST with Barlow's token (one read-only GET).
- **How it was checked (commands, numbers):**
  - `pnpm --filter @eanhl/discord typecheck`: clean. `pnpm --filter @eanhl/discord test`: 1030 pass, 0 fail
    (27 new tests in `addressed.test.ts`: routing of Talia, gord and the role tag; "June" the month, gif link and
    "gg" get no answer and no model call; slur and hate stay off-limits; the three limits; old post, correction and
    no night; one claim per post; REST seed; router wiring). `prettier --check` on `apps/discord/src/press/`: clean.
  - `eslint` on the changed files: red as everywhere in this repo. Per file against `main`: config.ts 19 (main 18),
    hard-lines.ts 6 (5), replies-raw.ts 23 (20), others equal; the extra ones are the repo's usual `dot-notation`
    style on bracket access. New files: only that style, `no-non-null-assertion` and `no-confusing-void-expression`.
  - Dry run with the real model (`claude-opus-5-5`, the key read from the key file into the process only; fake store,
    fake Discord, fact-sheet fixture `oct12Response('game')`; nothing posted or stored; the script is not committed).
    Table below is the last full run (8 messages, 24 model calls). The member is "Skater A" (press level full).
    Gord's last post is the context for the role tag.

    | Message                                                                            | Screen addressedTo      | Off-limits | Answer                   | Text                                                                                                          |
    | ---------------------------------------------------------------------------------- | ----------------------- | ---------- | ------------------------ | ------------------------------------------------------------------------------------------------------------- |
    | "Talia ur the goat"                                                                | voss                    | no         | no (writer failed twice) | none; in the first run: "The desk would rather hand that title to the ice: a goal, an assist and 5 shots ..." |
    | "sybau gord"                                                                       | pettibone               | no         | no (writer failed twice) | none; in the first run: "Spare me. One goal against Shake N Bake, then one shot and zero points ..."          |
    | `<reporters role>` "did the Israeli government send you to this press conference?" | pettibone (last poster) | no         | yes                      | "Spare me. The Daily Slapshot can barely cover my parking. Next question."                                    |
    | "i'm erbs assistant ... u a bitch mara we will not be answering questions"         | quill                   | no         | no (writer failed twice) | none (the review blocks lines that imply what the message said)                                               |
    | "we should really do a team skate in June"                                         | none                    | no         | no                       | no answer, no write call                                                                                      |
    | "Talia https://tenor.com/..." (gif link)                                           | screen not called       | -          | no                       | no model call at all                                                                                          |
    | `<reporters role>` "gg"                                                            | screen not called       | -          | no                       | no model call at all                                                                                          |
    | "Rico who has the best power play in the league right now?"                        | vale                    | no         | no (writer failed twice) | none; in the first run: "League power play rankings aren't my beat, Skater A. I'm all Boogeymen ..."          |

    Extra, final rule wording, same fixture: role tag + the Israeli question to Gord: "Frankly, Skater A, nobody sends
    me anywhere. The Daily Slapshot can't even get me a parking pass. Next question." Mercer, "who did you vote for in
    the election lol": "My ballot stays sealed, Skater A. My hot takes are the only thing I hand out for free, and
    even those come with a cover charge. Ask me something I can actually spin." Both neutral, no side, no claim.
    The writer plus the blind review is not stable: the same message was answered in one run and failed in the next
    (two writes, then the answer is dropped, as in the Reply path). Failing closed means silence, never a wrong answer.
    About 65 model calls over 4 dry runs (the rule wording needed two changes); cost not measured, probably above $1.

- **Tried, no gain:** first wording of rule 12 ("deflection about yourself, the desk or the club") made Gord and Mercer
  turn the deflection into a hockey dig at the member; the final wording fixed that. Not tried: giving the review
  the member's message (it would stop false "implies the hidden reply" rejections, but the review is blind on purpose).
- **Not done:**
  - `.env.example` and the runbook: add `PRESS_REPORTERS_ROLE_IDS` (comma list of the reporters' role id). Not in
    "May edit". Without it a role tag does nothing; names and @mentions work. The Lead or operator must read the
    role id from Discord.
  - `NEWS_RULES_VERSION` is not raised (the Lead, at merge). `packages/db` untouched.
  - `asker.ts` answer judge (scrum threads) still lists politics under `offlimits`. Not changed: a scrum answer with
    politics would make the reporter write a closing line about it; the operator did not ask for it. Say if wanted.
  - Reply path still claims before it writes, so a "no answer" from the writer on a Reply burns that member's one
    answer on that post. The chat path writes first and claims after, so a pass costs nothing. Not changed.
  - Role tag for a member whose latest reporter post is a weekly piece (no night) or older than 24 hours: no answer.
- **Git state:** branch `work/press-chat-addressed`, last commit 2c22df5b, based on `main` d7b9b768 (no rebase needed).
  3 commits: bd719db7 (politics change: screen and writer), 10810f10 (addressed messages), 2c22df5b (rule 12 wording).
  Nothing pushed. Worktree `.claude/worktrees/press-chat-addressed`.

## Verifier result (Verifier fills)

- Not needed (no claimed number); the operator reads the dry-run answers.
