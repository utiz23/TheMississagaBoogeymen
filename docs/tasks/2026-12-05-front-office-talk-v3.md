# Task: Front office talk v3: card-based AI (character card, player dossier, interaction journal, task card)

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

## Goal and visible result (operator design 2026-12-05, "go cards")

Each AI call reads cards and decides; code only checks hard limits.

- **Character card** (`ray.md`, `sully.md`, `hal.md`, `bunk.md`, `dot.md`): real Markdown files in the repo, written
  from the character bible header + body and the media guide: who the character is, voice, temper, values, how he
  argues, concedes and pushes back, his job in a contract talk. Loaded at runtime (in the image); the operator can edit
  them. Prompt-cached.
- **Player dossier** (built per call from the database, Markdown, urgent first, size-capped): top = current deal and
  contract year, the open talk state, open/met goals, patience/conduct, last few games; below = this season vs career,
  position split of the last 26 games vs club norms per position (`getPositionSplit`, `listClubGroupNorms`), team record
  with/without him (`getTeamRecordSplit`), memory storylines and claims, relationships with the cast. Never another
  player's private talk details; press levels respected.
- **Interaction journal** (per thread): what was said, offers, the player's points, concessions, mood; recent turns in
  full, older turns summarized; stored after each turn.
- **Task card** (code, per turn, private): this turn's job + reference limits (fair deal, range, current offer and
  maximum per term, patience guidance) + rules (no deal in text; numbers only from the dossier/limits).
- **Ray's turn = one AI call** reading the four cards → JSON: reply, optional offer (≤ 2 deals), final?, bring in Hal?,
  private reason. **Code checks only hard limits** on the offer (range, ≤ max, ≥ earlier offer, ≤ player's ask, legal
  type/length; clamp or retry once), text checks for private words / invented numbers / "deal done", clean language;
  deals only via Accept. Sully and Hal: AI calls with the same cards; the opening exchange is AI-written.
- **Admin page**: `/admin/front-office` shows, per talk, the dossier and journal the AI read (so the operator sees what
  the bot saw).

## Done when

- Replaying the 12-05 trial with the real model: Ray engages with "I play D / team needs me" (uses the position split
  and the record), answers the performance pitch (no money for promises; points to a goal), a question costs no round;
  no hard-limit breach in all sims (fake + one real-model run); spend per talk ≤ $0.30.

## Log

- 2026-12-05 04:35 Lead3: written; agent started on top of `work/fo-fixh` (data: `getPositionSplit`, `listClubGroupNorms`,
  `getTeamRecordSplit`; their SQL to be run read-only on live before merge).
- 2026-12-05 04:38 Lead3: operator "go cards" → design changed to the card model above; agent started.
