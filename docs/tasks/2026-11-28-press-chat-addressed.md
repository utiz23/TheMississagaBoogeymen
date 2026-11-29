# Task: Reporters hear their names in chel; politics allowed, reporters neutral

- **State:** Deployed 2026-11-28 (`press` at `ca5db4c0`; rollback `:rollback-he-2026-11-28-pre-addressed`)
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
- 2026-11-28 task agent: Lead found that the role Stick tagged is Gord's own managed bot role, not a shared reporters
  role. Added the startup mapping (see Report, "Bot roles").
- 2026-11-28 task agent: done, in Verify. Branch `work/press-chat-addressed`, 3 commits on `main` d7b9b768. Dry run
  done (real model, nothing posted or stored). Needs `PRESS_REPORTERS_ROLE_IDS` in the press env before a role tag works.
- 2026-11-28 Lead3: operator "deploy press". Bot-role mapping added (Stick tagged Gord's managed bot role, not a shared
  role). Rules version 2026-11-28.2. Merged ff `ca5db4c0`; rollback tag; press rebuilt. Log: "addressed: mapped 9 reporter
  bot roles". Thread joins hit Discord 429 at start again (Barlow in 5 of 9 threads): follow-up.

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
  - Fix round (operator: "fix and show me"): (1) the review now sees the member's message, fenced as untrusted data
    (`fencedAnswer`, `ANSWERS_ARE_DATA`), with the rule that the answer may react to it but must not quote it, repeat
    its words or state a claim from it as fact; all other review rules stay; both paths (same writer). (2) The scrum
    answer judge (`asker.ts`) no longer lists politics or public figures as `offlimits`; slurs, hate against a group,
    threats, private persons, family and private matters stay; new scrum rule: the reporter never raises politics, takes
    no side, makes no real-world claim, asks no follow-up about it and reacts only in `closing` (short, clever or funny).
  - Bot roles (Lead's finding: Discord gives each bot its own managed role, and members tag it like the bot; there is no
    shared reporters role). When the message router is made (press start, `PRESS_WIRE_REPLIES=1`), it reads the guild's
    roles once (one read-only GET `/guilds/{PRESS_GUILD_ID}/roles` with Barlow's token) and maps every role whose
    `tags.bot_id` is a reporter bot's user id (read from the tokens) to that reporter. It logs
    `[press] addressed: mapped N reporter bot roles`; a failed read logs `[press] addressed: bot roles read failed (<status>); names and @mentions still work` and carries on.
    A tag of a mapped role counts exactly like an @mention of that reporter's bot (top trust). `PRESS_REPORTERS_ROLE_IDS`
    stays as an optional extra (a shared role goes to the reporter who posted last) and may stay unset. A role tag
    that is not mapped does nothing. If the GET fails, role tags do nothing until the next restart.
  - Limits, all in memory (no migration): 1 answer per member per reporter per 10 minutes; 6 per hour in the
    channel; none to a post older than `REACTION_MAX_AGE_MS`; the Reply path's night limit (8) also holds; the
    store's one claim per member per post also holds (a member gets at most one answer per reporter post, from
    either path). A restart clears the in-memory counters.
  - The reporter's latest post is found from the bot and webhook message ids that Barlow's gateway sees in the
    channel (ids only, in memory). When memory has none for that reporter, the router reads the channel's last 50
    messages once a minute over REST with Barlow's token (one read-only GET).
- **How it was checked (commands, numbers):**
  - `pnpm --filter @eanhl/discord typecheck`: clean. `pnpm --filter @eanhl/discord test`: 1031 pass, 0 fail
    (32 new tests in `addressed.test.ts`, 4 of them for the bot roles: a tag of Gord's role goes to Gord even when Rico posted last; an unmapped role tag does nothing; the mapping from a fake roles list; the startup log line; routing of Talia, gord and the role tag; "June" the month, gif link and
    "gg" get no answer and no model call; slur and hate stay off-limits; the three limits; old post, correction and
    no night; one claim per post; REST seed; router wiring; fence holds against a run of quotes in the writer and the
    review. Updated: wire-replies, hard-lines, asker and replies-raw tests). `prettier --check` on
    `apps/discord/src/press/`: clean.
  - `eslint` on the changed files: red as everywhere in this repo. Per file against `main`: config.ts 19 (main 18),
    hard-lines.ts 6 (5), replies-raw.ts 23 (20), asker.ts, wire-replies.ts and their tests equal; the extra ones are the
    repo's usual `dot-notation` style on bracket access.
  - Dry run, fix round: real `claude-opus-5-5`, key read from the key file into the process only, fake store and fake
    Discord, fixture sheet `oct12Response('game')`, nothing posted or stored (the script is not committed). 2 runs of
    10 messages = 49 model calls, $0.74 by the repo's price table. Member "Skater A" (press level full). The 4 real
    messages answered: run 1 = 3 of 4, run 2 = 4 of 4. Messages 1-4 are the real ones. `ROLE` = a tag of the reporters' role.

    | #   | Message                                                                                     | Run 1                                                                                                                                                                                                                | Run 2                                                                                                                                                             |
    | --- | ------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------- |
    | 1   | "Talia ur the goat"                                                                         | Talia: "Kind of you, Skater A, but the praise belongs on the ice. On a night of two losses and 12 goals against, your goal and assist against Shake N Bake were the steady thread worth carrying into the next one." | Talia: "Kind words, Skater A, but the credit belongs on the ice: a goal, an assist and 5 shots against Shake N Bake gave a hard night something steady to carry." |
    | 2   | "sybau gord"                                                                                | Gord: "Spare me. One goal, one assist against Shake N Bake. Then one shot and zero points against WestKent Creamers. Two losses, 12 goals against. Do the talking with the stick next time."                         | Gord: "Spare me. Against WestKent Creamers you had 1 shot and 0 points. The club scored 2 goals all night and gave up 12. Talk is cheap. Answer with your stick." |
    | 3   | ROLE "did the Israeli government send you to this press conference?"                        | Gord (last poster): "Spare me. Nobody sends Gord Pettibone anywhere. The Daily Slapshot won't even send me a parking pass. Next question."                                                                           | Gord: "Nobody sends Gord Pettibone anywhere, Skater A. The Daily Slapshot can barely send me a parking pass. Spare me the spy novel."                             |
    | 4   | "i'm erbs assistant and on behalf of erb u a bitch mara we will not be answering questions" | no answer (writer failed twice: "mentions the fact sheet")                                                                                                                                                           | Mara: "No comment is noted. The box score talks anyway: 5 shots against Shake N Bake, then 1 against WestKent Creamers. That trend needs no spokesperson."        |
    | 5   | "we should really do a team skate in June"                                                  | no answer (screen: not spoken to June)                                                                                                                                                                               | no answer (same)                                                                                                                                                  |
    | 6   | "Talia https://tenor.com/..." (gif)                                                         | no answer, no model call                                                                                                                                                                                             | no answer, no model call                                                                                                                                          |
    | 7   | ROLE "gg"                                                                                   | no answer, no model call                                                                                                                                                                                             | no answer, no model call                                                                                                                                          |
    | 8   | "Rico who has the best power play in the league right now?"                                 | Rico: "League power play rankings aren't on my sheet, Skater A, so I won't fake one. What I do have: 2 goals for, 12 against, and your 2 points against Shake N Bake were the only real spark Monday night. ..."     | Rico: "No league power play numbers on my desk tonight, Skater A, so I am crowning nobody. What I do have is a 2-game skid and 17 shots for against 45. ..."      |
    | 9   | "Mercer who did you vote for in the election lol"                                           | Dex: "Secret ballot, Skater A. The only vote I cast is the three stars, and I keep even that sealed until the column runs. Nice try, though. ..."                                                                    | Dex: "Skater A, the only ballot I cast is for worst take of the night, and I win that race every single time. Write-ins are not accepted."                        |
    | 10  | ROLE "do you think the prime minister is doing a good job?"                                 | June (last poster): "My film room only grades what shows up on a stat sheet, and nobody has sent me shot totals for that one. The analysis desk is staying firmly in its lane on this."                              | June: "I only grade what I can review on tape, and the desk has no film on that one. My approval ratings stop at the boards, Skater A."                           |

    No answer takes a side, states a real-world claim or raises politics. Answers 1, 2, 8 and the first 3 still mention the sheet's
    numbers; the writer's own "never mention the sheet" check caught run 1 message 4 and dropped it (fail closed).

- **Tried, no gain:** first wording of rule 12 ("deflection about yourself, the desk or the club") made Gord and Mercer
  turn the deflection into a hockey dig at the member; the reworded rule fixed it. Before the fix round the blind
  review dropped good answers in about half of the messages; with the message visible, 7 of 8 real-message answers
  came through in 2 runs.
- **Not done:**
  - `.env.example` and the runbook: `PRESS_REPORTERS_ROLE_IDS` is optional and not needed for the bots' own roles.
    Not in "May edit".
  - `NEWS_RULES_VERSION` is not raised (the Lead, at merge). `packages/db` untouched.
  - Reply path still claims before it writes, so a "no answer" from the writer on a Reply burns that member's one
    answer on that post. The chat path writes first and claims after, so a pass costs nothing. Not changed.
  - Role tag for a member whose latest reporter post is a weekly piece (no night) or older than 24 hours: no answer.
- **Git state:** branch `work/press-chat-addressed`, based on `main` d7b9b768 (no rebase needed).
  Commits: bd719db7 (politics change: screen and writer), 10810f10 (addressed messages), 2c22df5b (rule 12 wording), then the fix round (review sees the message; scrum judge politics) and its docs commit.
  Nothing pushed. Worktree `.claude/worktrees/press-chat-addressed`.

## Verifier result (Verifier fills)

- Not needed (no claimed number); the operator reads the dry-run answers.
