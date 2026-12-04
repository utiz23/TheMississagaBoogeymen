# Task: Media scenes with the front office (Ray, Bunk, Hal, Sully; not Dot)

- **State:** Ready (starts after talk v2; Lead defaults for 2-4, operator may change)
- **Lane:** Discord (press + front office)
- **Risk:** medium-high (public bot text about real teammates; made-up rumours)
- **Slug:** press-fo-media (branch `work/press-fo-media`)
- **Operator approval:** pending (idea given 2026-12-04: "add media interactions with the front office (minus dot).
  For example, someone asks the gm when Joey is coming off LTIR and if he is now injury prone (compares the amount of
  games played in the past to now), or locker room rumors (can be made up)")
- **Operator gate before merge:** yes (sample scenes, real-model run)
- **Needs a deploy:** `press`, `frontoffice` (operator's OK)

## Goal and visible result

Reporters put questions to the front office in public, and the front office answers in voice:

- **Injury / availability:** "When is Joey back from LTIR? Is he injury prone now?" — the reporter uses real data (games
  played this title vs earlier titles); Ray or Bunk answers.
- **Contracts and talks:** after a signing, a breakdown or a deadline (only what is public: no private negotiation
  state, R85).
- **Locker-room rumours:** a reporter floats a made-up rumour; the front office confirms nothing, denies, or deflects.
- Sully can speak for a player he represents; Hal rarely (big moments only). Dot is not part of it.

## Open questions (operator)

1. **Rumour limits.** Lead advice: rumours are clearly labelled as rumours, stay inside the game (ice time, lines, a
   trade request, chemistry, "wants a raise"), never about a player's real life, health or family, never claim a
   player said something he did not, and obey press levels ("Go easy" mild only; "Leave me out" never). OK?
2. **How often:** e.g. one front office scene per game night, plus one when a contract event happens?
3. **Who asks:** any reporter, or a fixed pairing (e.g. Gord asks Bunk, Mercer asks Ray)?
4. **Where:** #chel (live) as a short scene thread, like scrums?

## Rules to keep

- Every number from data (games played by title, LTIR/IR from the roster pin and claims); nothing invented except a
  rumour, which is labelled.
- Private negotiation state never enters (F14 boundary tests extend to this).
- Front office stays clean (no swearing); reporters keep their own rules.
- Memory: a scene can create a storyline; a rumour is never stored as a fact.

## Log

- 2026-12-04 03:04 Lead3: written from the operator's idea; waits for answers. Relates to the plan's "Front office step 2" list
  (press reacts to the front office, R70).
- 2026-12-04 03:08 Lead3: operator safety stance: "safety guidelines are causing more issues than not ... we will take an additive rule approach where we fix issues after they (and if) happen". So: rumours are free (model judgement; labelled as a rumour, never presented as a fact or a quote); no extra topic bans; KEEP press levels (players' own choice), numbers from data, no private negotiation state. Lead defaults for the open questions: one front office scene per game night plus one after a contract event; any reporter may ask (Dot never answers); a short scene thread in #chel like the scrums.

- 2026-12-04 Lead3: guide for tone and situations: `docs/research/2026-12-04-media-blowups-guide.md` (real NHL blowups as patterns; real names never in prompts).

- 2026-12-04 Lead3: operator: the media-blowup patterns also guide how bots answer PLAYERS (call out curt answers, snap back, refuse one player, walk out, ending a talk). See the "Bots responding to players" table in `docs/research/2026-12-04-media-blowups-guide.md`.
