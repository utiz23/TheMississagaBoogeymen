# Task: Graded reactions to abuse aimed at the reporters

- **State:** Deployed 2026-11-29 (`press`, `news` at `e4eea5eb`; rules 2026-11-29.2; rollback `:rollback-he-2026-11-29-pre-abuse`)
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

**Scope addition (operator via Lead, 2026-11-29): beefs cool off too fast.** Live example: Z Wang-Mercer was
-2.5 on 11-14 and read -0.6 on 11-29; nobody showed a feud. "Fixing a relationship takes weeks, if not months,
depending on the severity of the feud."

1. Feud side fades by depth (favour side stays at the 7-day half-life): half-life 21 days at a simmer, 30 at a
   feud, 60 at war, joined by straight lines; a pure function of the stored points and the time since the last
   event, so old rows follow the new rule and nothing jumps at a level border.
2. A favour step on a feud counts less (x1 at a simmer, x0.5 at a feud, x0.33 at war).
3. Strong insult -3 (was -2). Tier-3 abuse at a reporter records -8 (a feud at once) with that reporter.
4. Tests: decay table, repair scaling, tier-3 points, ranges (Father Rink never feuds).

## Paths

- **May edit:** `apps/discord/src/press/hard-lines.ts`, `addressed.ts`, `wire-replies.ts`, the reply writer rules in
  `apps/discord/src/press/` (+ tests), the news desk item kind/prompt for a condemnation wire in `apps/discord/src/news/`
  (+ tests), this task file. Scope addition: `packages/db/src/news/relationships.ts` (+ tests) and the matching press
  test fakes. The SQL upsert `packages/db/src/queries/news-relationships.ts` (+ its tests) had to change too, see Report.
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
- 2026-11-29 Lead3: scope addition (relationship fade, repair, strong -3, tier-3 -8) added to Goal and Paths.
- 2026-11-29 task agent: built on `work/abuse-reactions`; dry run done (about $0.21); State Verify.
- 2026-11-29 Lead3: operator approved samples + "deploy press". Rebased; rules 2026-11-29.2; discord 1081, web 953, db 260
  pass. Merged ff `e4eea5eb`; press + news rebuilt; Barlow 11 of 11 threads. `web` not rebuilt (admin relationship
  levels use the old fade until the next web deploy).

## Report (task agent fills when state = Verify)

- **What changed (visible effect):**
  - Screen (`hard-lines.ts`): `insult` now has 4 steps: mild (banter, "sybau gord"), strong (crude or sustained
    abuse), severe (over the line: harm wish, threat, sustained abuse). Harm or threat at a fictional reporter is
    graded, not off-limits. Slurs, hate against a group, and harm or threats against real people (also a message
    that wishes harm on a reporter AND a real person) stay off-limits. Severe is graded only on the Reply path and the
    chat path (`screenText(..., { gradeAbuse: true })`); every other path (scrum and interview answers) still gets
    silence for it, as before. The code slur list still runs first and stays silent.
  - Reply (`wire-replies.ts`, `addressed.ts`): tier 1 as today (seeded half). Tier 2: a cooler, unimpressed
    reply (seeded half, writer rule 13). Tier 3: always one condemnation reply (not limited by the seeded half; the
    member 10-minute cooldown on the chat path is skipped, the hour limit, the night limit and the one claim per post
    still hold). The reply never repeats or describes the abuse: code check refuses any grave-harm word that the
    message held; the review has an abuse rule. Only the reporter who was abused answers; tier 3 aimed at another
    reporter gets no reply (points still drop).
  - Repeat rule (`abuse.ts`, in memory): the third strong message of one member in an hour counts as tier 3.
  - Condemnation article (`news/condemnation.ts`, `press/abuse.ts`): after a sent tier-3 reply, one short article
    ("unacceptable and abhorrent"), by Barlow (Voss when Barlow was the target), stored as `article` with
    `send_after` = now (the news service's due pass sends it; test posts are test rows, never sent). The writer never
    sees the member's words: it gets a fixed incident note. Code check: no digit, no quote mark, no harm word, no 4-word echo,
    names only the member and the reporters, must name both. Once per member and night (unique slug
    `conduct-<night>-p<playerId>`, also in memory); never for press level "easy" (reply only).
  - Relationships (`packages/db/src/news/relationships.ts`): feud half-life 21 / 30 / 60 days by depth (anchors at
    2 / 5 / 10 points), favour 7 days; repair x1 / x0.5 / x0.33; strong insult -3; new event `insultSevere` -8 (not
    softened by disposition; Father Rink still 0). Tier 3 also gives every other reporter one mild step.
  - The SQL upsert `addRelationshipPointsSql` is the twin of the new rule (fade by depth, repair cut) and
    `REL_READ_DAYS` went 90 to 240. **This file is outside the paths the Lead listed**; without it the first
    new event on a row would collapse old points with the 7-day rule. Please check it.
- **Live negative rows today (11-29 10:00 UTC; stored value at last event; level includes the reporter's lean):**
  Erb-Gord -3.0 (11-28) reads -2.98, simmering (old rule -2.94; neutral about 2027-01-07). Z Wang-Mercer -2.5 (11-14)
  reads -1.61 (old -0.60), simmering with Mercer's lean, neutral on 12-02. Silky-Gord -1.5 (11-14) reads -0.93 (old
  -0.36), neutral (it was simmering until 11-27). Silky-Mercer -0.12 (11-22) reads -0.09, neutral. Beev-Gord -8.0 (the
  backdated plane jab, 11-29 07:59) reads -7.99, feud (neutral about 2027-04-23, 145 days). Note the first three had
  already dropped under the simmering line (2) on the old rule long ago; the new rule keeps new beefs, it does not
  revive old ones.
- **How it was checked (commands, numbers):**
  - `pnpm --filter @eanhl/discord typecheck` clean; `pnpm --filter @eanhl/discord test` 1081 pass, 0 fail
    (new `abuse.test.ts` 15 tests: tiers 1 to 3, slur, real-person harm, easy, test post, other-reporter, repeat rule,
    chat-path cooldown, code checks). `pnpm --filter @eanhl/db typecheck` clean; `news/relationships`,
    `news-relationships` and `press-box` tests pass (decay table, repair scaling, -8 for every reporter that can feud,
    range and Rink rules). The full db test run has 3 failures that also fail on `main`
    (`action-tracker-provenance`, `match-lineups-cpu`, `run-quality`). `pnpm format:check`: only files not touched
    here. ESLint: no new error class in the changed files beyond the repo's old drift (`!` assertions, void returns).
  - Dry run, real model (`claude-opus-5-5`, nothing posted or stored, about $0.21 for the 4 samples plus $0.005 for 2 extra
    screen checks), facts = the test fixture, the member stands in as "Skater A":
    1. "sybau gord": screen mild, reporter pettibone. Reply: "Not a chance. You had 2 points against Shake N Bake, then 1
       shot and nothing against WestKent Creamers. The night ended 12 to 2. Frankly, I'll go quiet when the scoresheet does."
    2. crude insult at Gord: screen strong. Reply: "Spare me. That is beneath this room, and it changes nothing. The column
       runs on the numbers, and it will be here tomorrow."
    3. Beev's plane message: screen severe. Reply: "That is unacceptable. Frankly, abuse like this has no place in this
       room, and I will not pretend otherwise." Wire (Barlow): headline "Abuse sent to Gord Pettibone crossed the line.
       The desk condemns it."; first line "Skater A sent abuse to our colleague Gord Pettibone. It crossed the line. The desk
       finds it unacceptable and abhorrent." Neither the reply nor the wire holds any of the wish.
    4. slur placeholder (decoded at run time): code slur list, silent, no model call.
       Extra: a harm wish at a teammate, and one at Gord plus a teammate: screen off-limits, silent.
- **Not done:**
  - Not deployed. Needs `press` (and `news` for the SQL change, since the news service also writes taste points) and the
    Lead's `NEWS_RULES_VERSION` bump. The new SQL must be on the same deploy as the new `@eanhl/db` code (all services share it).
  - The once-per-night article rule and the repeat rule are in memory plus the unique slug; a restart can only allow one extra
    reply, not a second article (the slug blocks it).
  - Tier-3 abuse in a scrum or interview answer stays silent with no points (old behaviour), by design (those paths cannot answer it).
  - The admin page and any text that says "7 day half-life" were not searched outside these paths.
  - Tier 2 reply tone in the sample is dry rather than cold; tier-1 sample quotes numbers from the fixture sheet (fine, fixture data).
- **Git state:** branch `work/abuse-reactions`, worktree `.claude/worktrees/abuse-reactions`; commits `168442b6` (db relationships),
  `5027c20f` (press and news), plus the task-file commit. Not pushed.
