# Task: Conduct ladder: ugly behaviour becomes a storyline with consequences

- **State:** Ready (approved 2026-12-04; builds after talk v2, together with the media scenes task)
- **Lane:** Discord (press + front office) + Database (one new table, migration 0094) + Web (player page tag)
- **Risk:** medium-high (public lines about real teammates; a site tag; contract effect)
- **Slug:** conduct-ladder (branch `work/conduct-ladder`)
- **Operator approval:** 2026-12-04 ("1 ok, 2 strong and severe only, 3 both, 4 yes"; "should be a mix of volume and
  severity"; "management ordered apology might be a punishment or prescribed action")
- **Operator gate before merge:** yes (sample progression from the simulator; one real-model run)
- **Needs a deploy:** migration 0094, `web`, `press`, `frontoffice` (operator's OK)

## Why

When a player writes something ugly to a reporter or the front office, a real press corps and club would react:
shock, condemnation, a reprimand, a talk with management, maybe a suspension. The operator sees this as a storyline
opportunity (the operator's safety stance 2026-12-04: no silent filtering; the world reacts).

## How it works

**Incidents.** Only player messages graded **strong** or **severe** abuse aimed at a person (a reporter, a front office
character, a teammate in a bot thread) count. Mild trash talk does not. Banter between teammates outside bot threads is
not read at all.

**Conduct points** (volume + severity): strong = 1 point, severe = 3 points. Points fade: each clean game night the
player plays removes 0.5 points, and an accepted apology removes 2 points. The ladder step is decided by the points
now, so one comment never triggers everything.

| Points       | Step                  | What happens (each step also does the ones above it, once)                                                                                                                 |
| ------------ | --------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| ≥ 1          | 1. Shock              | The reporter reacts in voice (shock, disgust, anger) and ends that scrum or interview.                                                                                     |
| ≥ 2          | 2. Media condemnation | Reporters condemn it in their pieces and in a media scene; they ask Bunk or Ray "will there be consequences?".                                                             |
| ≥ 3          | 3. Public reprimand   | Bunk or Ray condemns it in #chel. Good will −1 with the front office (max −3 in all).                                                                                      |
| ≥ 4          | 4. Management talk    | Ray or Hal calls him in: a private thread; management orders an apology as the way back.                                                                                   |
| ≥ 6          | 5. Suspension         | A "suspension" for the next game night is announced by Ray or Hal; the press reports it; his player page shows a "Suspended" tag for that night. Not enforced in the game. |
| any step ≥ 3 | 6. Contract hit       | The good-will loss lowers his offers (2% of the fair deal per point, inside the fair range).                                                                               |

**The way back (both):** an apology he writes in the management thread (judged by the model for sincerity; a
mocking "apology" does not count) removes 2 points and restores 1 good will; a clean stretch of game nights fades the
rest; good will lost to conduct returns in full when points reach 0 and stay there for 3 game nights.

## Rules to keep

- Press levels: "Leave me out" players are never written about (incidents still count privately for the front
  office); "Go easy" gets the firmest but calmest wording.
- The reactions never repeat the abuse.
- Numbers and facts from data; a suspension is labelled as the club's decision in the story, never a real-world claim.
- Memory: each step is a memory event, so later pieces and talks can refer to it.

## Paths (task agent fills the exact list when it starts)

- New table `player_conduct` (incidents, points, steps reached, apology, suspension night) — hand-written idempotent
  migration 0094 (operator OK to apply); queries in `packages/db/src/queries/`.
- Press: scrum, interview, reply flows react and end on an incident; media scenes (shared with task
  `2026-12-04-press-front-office-media.md`).
- Front office: reprimand, management thread, suspension announcement, good-will effect in `decide`.
- Web: "Suspended" tag on the player page for the suspension night.

## Done when

- A simulated player climbs the ladder only by volume and severity as in the table, and comes back down by apology
  and clean nights; each step fires once; good will never goes below −3 from conduct and offers stay in the range;
  sample transcripts approved by the operator.

## Log

- 2026-12-04 03:17 Lead3: written from the operator's idea and answers (1 ok, 2 strong+severe only, 3 apology and clean nights,
  4 site tag yes; volume + severity progression).

- 2026-12-04 Lead3: guide for tone and situations: `docs/research/2026-12-04-media-blowups-guide.md` (real NHL blowups as patterns; real names never in prompts).

- 2026-12-04 Lead3: operator: the media-blowup patterns also guide how bots answer PLAYERS (call out curt answers, snap back, refuse one player, walk out, ending a talk). See the "Bots responding to players" table in `docs/research/2026-12-04-media-blowups-guide.md`.
