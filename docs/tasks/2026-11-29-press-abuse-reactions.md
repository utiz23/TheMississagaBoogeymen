# Task: Graded reactions to abuse aimed at the reporters

- **State:** Running
- **Lane:** Discord (`apps/discord/src/press/`, `apps/discord/src/news/` for the wire/article)
- **Risk:** medium (public bot text about teammates; a change to the safety screen)
- **Slug:** abuse-reactions (branch `work/abuse-reactions`, worktree `.claude/worktrees/abuse-reactions`)
- **Operator approval:** 2026-11-29 ("for the verbal abuse, the boys are getting a kick out of it, but lets not
  encourage it, have reporters reply varry between amusing and funny replies, to outrage and condemnation if they
  really go at it like beav today did. Like maybe an article or wire about 'unacceptable and abhorant behaviour'")
- **Helper model:** Sonnet
- **Operator gate before merge:** yes (dry-run samples, nothing posted)
- **Needs a deploy:** `press` (and `news` if the news side changes); raise `NEWS_RULES_VERSION` (the Lead)

## Why

Today a message that wishes harm on a reporter is screened off-limits and gets silence (`hard-lines.ts`). Example,
2026-11-29, samich (Beev) to Gord Pettibone: "i hate you gord pettibone, i hope whatever airline you take home
tonight forgets to do maintenance on the plane and you get to sit there with the last minute of your life ...".
The operator made a one-off exception (a manual Gord reply). Teammates enjoy the abuse; the operator wants the bots
not to reward it: the harsher the abuse, the colder the reaction.

## Goal and visible result

Abuse **aimed at a reporter character** gets a graded reaction instead of silence:

1. **Banter / mild insult** ("sybau gord", "ur washed"): amused, witty reply in voice (as today).
2. **Harsh personal abuse** (sustained insults, crude attacks): a cooler reply; the reporter is unimpressed, may call
   it out, and the relationship drops more.
3. **Over the line** (a wish of death or harm on the reporter, threats, repeated harsh abuse): **outrage and
   condemnation**. The reporter replies once, shocked and firm ("That's unacceptable."), and the news desk may run
   one wire item or short article condemning "unacceptable and abhorrent behaviour" by the player, in the reporters'
   world. The relationship with that reporter (and the desk) drops hard.

Rules:

- Never repeat or quote the abusive wish itself; describe it ("a remark wishing a plane crash on a reporter").
- Never threaten back, never insult the player's real life, family or looks.
- Still fully off-limits (silence, as today): slurs, hate against a group, threats or harm wishes against **real
  people** (teammates, anyone outside the bot cast), family, private matters.
- One condemnation reply and at most one condemnation wire/article per incident (per player per night); no pile-on
  beyond the existing pile-on limit.
- The press level rules still apply (a player set to "easy" gets the reply, not the article).

## Paths

- **May edit:** `apps/discord/src/press/hard-lines.ts`, `addressed.ts`, `wire-replies.ts`, the reply writer rules in
  `apps/discord/src/press/` (+ tests), the news desk item kind/prompt for a condemnation wire in `apps/discord/src/news/`
  (+ tests), this task file.
- **Must not touch:** schema/migrations, the web app, everything else.

## Checks

- discord typecheck; discord tests; prettier; eslint on changed files against `main`.
- **Evidence:** dry run, real model, nothing posted or stored: tier 1 ("sybau gord"), tier 2 (a crude insult), tier 3
  (Beev's plane message above), and an off-limits slur case (stays silent). Show the screen result, the reply, and the
  tier-3 wire/article draft.

## Done when

- **Done when:** the four samples land in the right tier; the tier-3 reply and wire do not quote the abuse; slurs and
  real-person harm stay silent (tests); checks pass.

## Log

- 2026-11-29 Lead3: written from the operator's request.
- Resume: task agent starts.

## Report (task agent fills when state = Verify)

- **What changed (visible effect):**
- **How it was checked (commands, numbers):**
- **Not done:**
- **Git state:**
