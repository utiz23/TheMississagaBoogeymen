# Task: Front office talk v3: the AI negotiates, code keeps reference guidelines and hard limits

- **State:** Running
- **Lane:** Discord (front office) + Queries (read only)
- **Risk:** medium-high (public bot text, contract terms)
- **Slug:** fo-talk-v3 (branch `work/fo-talk-v3`, based on `work/fo-fixh` data layer)
- **Operator approval:** 2026-12-05 ("go v3, I think of it as code sets reference guidelines, AI can make its own
  decisions")
- **Operator gate before merge:** yes (a real-model sample talk replaying the 12-05 trial)
- **Needs a deploy:** `frontoffice` (operator's OK)

## Why

Trial talk 12-05 (diagram: https://claude.ai/artifact/S4rFBkdeGkk7eWBqTdDH8r): an intent sorter + fixed decision code
lost the player's argument ("I play D now; the team needs me") and his performance pitch; Ray answered "That's a
number, not an argument" and a question used up a round. More rule boxes do not fix this.

## Goal and visible result

- **Ray = one AI decision per turn** (Sonnet or Opus, whichever samples better): input = the whole talk thread, the
  player's real data (current deal, this-season vs career ppg, position split of the last 26 games vs club norms per
  position, team record with/without him, open/met goals, contract year), Ray's reference guidelines (fair deal, the
  range, his current offer per term, his maximum per term — private, never quoted), and the character/tone guide. Output
  JSON: reply text, an optional new offer (cap hit + seasons, max two deals), whether this is his final, whether to
  bring in Hal, a short private reason.
- **Code enforces only hard limits** on the output: offer inside the fair range, ≤ his maximum for that term, ≥ his
  earlier offer for that term, ≤ the player's own latest ask at that term, legal deal type and length; a breach is
  clamped (and the reply's numbers re-checked) or the call is repeated once; text checks keep: no private words, numbers
  only from the offer/data, no "deal done" before Accept, clean language. Deals only via the Accept button on a
  code-made sheet. Rounds and patience become guidance for the AI (soft), with a hard ceiling on turns (spend cap).
- **Sully and Hal** = AI calls with the same context; Sully speaks for the player when it helps (and when addressed),
  Hal when the AI says the talk is going in circles; opening exchange stays (AI-written).
- The operator's "Ray may cite the with/without record" holds; press levels hold; tone per the media guide.

## Done when

- Replaying the 12-05 trial with the real model: Ray engages with "I play D / team needs me" (uses the position split
  and the record), answers the performance pitch (no money for promises; points to a goal), a question costs no round;
  no hard-limit breach in all sims (fake + one real-model run); spend per talk ≤ $0.30.

## Log

- 2026-12-05 04:35 Lead3: written; agent started on top of `work/fo-fixh` (data: `getPositionSplit`, `listClubGroupNorms`,
  `getTeamRecordSplit`; their SQL to be run read-only on live before merge).
