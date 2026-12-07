# Task: Front office live fixes, round 1 (from the first live talks of 12-05)

- **State:** Deployed 12-06 (watch the next talks)
- **Lane:** Discord (`apps/discord/src/front-office/` only; the dossier SQL if the position split needs LW/C/RW)
- **Risk:** medium (live bot)
- **Slug:** fo-live-fixes-1 (branch `work/fo-live-fixes-1`)
- **Operator approval:** 2026-12-06 ("fix: the 3 front office bugs from Beav's talk. Also look at the other front office
  interactions that happened today to find more feedback")
- **Operator gate before merge:** real-model replay of Beav's talk (Lead)
- **Needs a deploy:** `frontoffice` (operator's OK)

## Findings (live talks 7-10, 12-05 23:03-23:26)

1. Talk 7 round 2: "as a right wing I average 1.9 pts per game" → Ray's AI turn `bad_answer` (2 calls), the ladder
   answered with the fixed "That's a number, not an argument." Likely: the reply quoted the player's own 1.9 (not in
   the dossier). Also the dossier split is F/D/G only, no LW/C/RW.
2. Talk 7 round 1 (`wild: true`, $5M ask): Sully posted the fixed line "I hear you, Beev. Give Ray something he can
   check: ..." — ignores the client's stated reason (23-game point streak), rulebook wording.
3. A failed AI turn falls back to a dismissive fixed line even when the player made an argument.
4. Talk 10 opening: Sully said "the goal Hal set at 1.41"; goal 2 was set by Ray (`setter ray`). Wrong setter.
5. Club norms differ per player (D norm 1.15 for Beav, 0.98 for Erb, 1.07 for Silky; F 2.23 / 2.11 / 2.24) because
   each player is left out of his own norm. Correct, but players compare: word it as "the rest of the club's ... norm".

## Fix

1. Ray may quote a number the player just wrote, as the player's claim ("you say 1.9 at right wing"); the reply check
   allows numbers from the player's latest message when attributed. Add LW/C/RW to the dossier's position split
   (games and points a game per slot) if the data allows.
2. Wild-ask Sully line: an AI side line that backs the client's own reason (cheap call, same checks), fixed line only
   as a last fallback, reworded without "check".
3. Failed AI turn fallback: neutral ("Let me look at that. My offer stands at ...").
4. Dossier states who set each goal; Sully/Ray must use that setter.
5. Norm wording in the dossier: "the rest of the club's defence norm".

## Log

- 2026-12-06 Lead3: written from the operator's "fix" and the 4 live talks; agent started.
- 2026-12-06 Lead3: merged (`057d3f26`..`1530a428`); frontoffice deployed 12-06 (rollback `:rollback-he-2026-12-06-pre-fo-fixes1`).
