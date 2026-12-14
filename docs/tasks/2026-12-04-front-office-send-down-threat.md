# Task: Send-down threat: Bunk or Ray warns a slumping good player about the Oregon Outlaws

- **State:** Merged 2026-12-14 (`4e77918c`); operator OKd the 4 lines ("OK these 4 send-down lines")
- **Lane:** Discord (front office) + Queries (read-only form check)
- **Risk:** medium (public lines about real teammates' form)
- **Slug:** fo-send-down (branch `work/fo-send-down`)
- **Operator approval:** 2026-12-04 ("words only, bunk, public")
- **Operator gate before merge:** yes (sample lines)
- **Needs a deploy:** `frontoffice` (operator's OK)

## Goal and visible result

When a player who is normally good is playing badly (his last few games well under his own usual level), Bunk (the
coach) or Ray (the GM) can warn him that he could be sent down to the Oregon Outlaws (the club's AI farm club, already
used for "call-ups"). One short line in voice, in #chel or in his goal thread, at most once per player per few weeks.

## Open questions (operator)

1. **Words only, or a real effect?** Lead advice: words only (a warning, a storyline the press can pick up), no change
   to the roster or the deal. A real effect (e.g. a two-way deal) is a bigger change.
2. **Who says it:** Bunk for ice-time and form, Ray for contract weight — or Bunk only?
3. **Where:** public in #chel, or private in the player's goal thread?

## Rules to keep

- Only data-based: "usually good" and "playing badly" from his own numbers (e.g. last 5 games vs his weighted norm, the
  same form data the coach's word uses); never invented.
- Press levels: "Go easy" → none; "Leave me out" → none.
- At most one threat per player per 21 days; never two players on the same night.
- Clean language; never mocks; the line says what would avoid it ("Get back to your game and it never happens").
- A memory event so reporters can ask about it later (storyline "on notice").

## Log

- 2026-12-04 03:04 Lead3: written from the operator's idea; waits for answers.
- 2026-12-04 03:08 Lead3: operator answers: words only (no roster or deal effect), Bunk only, public in #chel. Safety stance (operator): fewer content rules, fix problems additively; keep press levels and data-only numbers.

- 2026-12-04 Lead3: guide for tone and situations: `docs/research/2026-12-04-media-blowups-guide.md` (real NHL blowups as patterns; real names never in prompts).
- 2026-12-04 task agent (branch `work/fo-send-down`): built. `apps/discord/src/front-office/send-down.ts` (pass step
  `send_down` under `goals_on`, four fixed lines by Bunk, no model call); `coachFormOf` and `listFoAuditSince` in the
  queries (no schema change: the last warning is a `fo_send_down` audit row). Trigger: member, press level "full",
  coach's word -1 (last 10 games 20% or more under his own norm), norm at or above the roster's median, played in the
  last 24 hours; one per player per 21 days, one player a night; trial: the GM's player only. A `slump` memory event
  is written after the post. Not pushed, not merged, not deployed.
- 2026-12-14 operator: "yes bunk does" = Bunk's public warning PINGS the player (a real Discord @mention).
- 2026-12-14 task agent: rebased on `main` (045c3e5f); one conflict in `front-office-main.ts` (the ready-ping
  imports and the send-down import): kept both. The line now writes `<@id>` where the name stood (the player's
  linked Discord id, `FoPlayer.discordId`, the same field Ray's "opened contract talks" post and the goal starter
  use; no new helper or column). No linked id: the plain name. `allowed_mentions` is `{ parse: [], users: [id] }`
  (exactly that user; no `@everyone`, no role), or `{ parse: [] }` without an id. Channel: `config.channelId` =
  `FO_LIVE_CHANNEL_ID` (#chel) in live mode, `FO_TEST_CHANNEL_ID` in trial: the same channel as Ray's talks post
  and the goal starter. Trial still posts only for the GM's own player. Trigger rules not changed. Not pushed,
  not merged, not deployed. Resume: Verifier, then operator gate (sample lines) before merge.
- 2026-12-14 Lead4: rebased, checks re-run (db front-office tests 53, discord 2160, typecheck clean), merged ff `4e77918c`. Operator: "OK these 4 send-down lines". Posts under FO_MODE=live in #chel.

## Report

- **What changed (visible effect):** Bunk's send-down line now pings the player: the `<@id>` mention stands where
  the name stood, the rest of the line is word for word. The four lines as they post (example: `<@123>` for the
  player, 4 points in the last 10 games, norm 2.14):
  1. `<@123>. 4 points in your last 10 games. Your own standard is 2.1 a game. That is not it. Keep this up and you are on the bus to the Oregon Outlaws. Get back to your game and it never happens.`
  2. `I will say it in public, <@123>. 4 points in your last 10 games, from a player who gives us 2.1 a game. I know what you can do, and this is not it. The Oregon Outlaws have a sweater in your size. Play your game again and it stays on the hook.`
  3. `<@123>, you are on notice. 4 points in the last 10 games. You set the bar at 2.1 a game, not me. Nobody here has a seat for life, and the Oregon Outlaws always need bodies. Get back to your game and this talk is over.`
  4. `Not interested in excuses, <@123>. 4 points in 10 games is well under the 2.1 a game you set yourself. One more stretch like it and you ride the bus to the Oregon Outlaws. The fix is simple. Play your game. Then I never bring it up again.`
- **How it was checked (commands, numbers):** `pnpm --filter @eanhl/db build` ok; `pnpm --filter @eanhl/discord
typecheck` ok (0 errors); `pnpm --filter @eanhl/discord test` 2160 tests, 2160 pass, 0 fail (send-down file: 13 of
  13; new tests: mention in every line and the rest word for word, mention in the post with `allowed_mentions` =
  that one user, no id = plain name and `{ parse: [] }`, `allowed_mentions` helper rejects a bad id); prettier ok;
  eslint clean on `send-down.ts` and `front-office-main.ts`. `send-down.test.ts` has 27 eslint errors of the
  repo-wide "possibly undefined" kind (23 before this change; the test file's style, same as the repo's other
  tests; `pnpm lint` is red repo-wide).
- **Tried, no gain:** none.
- **Not done:** no live post, no deploy (the operator's OK). In trial the mention is sent (as Ray's talks post does),
  but trial only warns the GM's own player.
- **Git state:** branch `work/fo-send-down`, rebased on `main` at 045c3e5f; last commit: see `git log -1`
  (commits: db queries, send-down step, ping change). Checks pass.
