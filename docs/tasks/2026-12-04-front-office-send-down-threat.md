# Task: Send-down threat: Bunk or Ray warns a slumping good player about the Oregon Outlaws

- **State:** Ready (operator answers 2026-12-04; starts after talk v2)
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
