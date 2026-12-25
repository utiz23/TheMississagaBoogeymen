# Task: Game-day questions (light, goofy pre-game media in #chel)

- **State:** Running
- **Lane:** Discord (press)
- **Risk:** medium (public bot text in #chel)
- **Slug:** press-game-day (branch `work/press-game-day`, on top of `work/press-card-a`)
- **Operator approval:** 2026-12-05 ("go game day")
- **Operator gate before merge:** yes (a real-model dry run of 3 sample nights, questions read by the operator)
- **Needs a deploy:** `press` (operator's OK); Lead raises `NEWS_RULES_VERSION`

## Why (players' own words, 12-05 club night, team call)

- "Are we gonna get the media that go around and ask us questions, like funny questions? I always see the Utah
  Mammoth and they're asking him goofy-ass questions." / "game day questions".
- The fun is the beef: "I swear to god if Dex or Pettibone walks up to me and asks me that"; "generational beef";
  "I'll stand on business against Dex"; "Fuck you, Wade."

## What

- Once per game night, before or around the first game: one reporter posts 2 or 3 light questions in #chel (NHL team
  social-video style: would-you-rather, best chirp, worst teammate habit, pre-game ritual, who is buying). Not hockey
  analysis.
- Trigger: the team voice call (the bench `VoiceTracker`, T7) has 3+ members on an evening (Edmonton time), once per
  night; plus a manual trigger for the GM. No trigger when the night has a press level that says no.
- The reporter is picked with the relationship state: Dex or Pettibone may go after a player they have beef with
  (relationship scores already exist); answers and roasts get in-character replies (existing addressed-reply path,
  short lines, no review).
- Good answers can be used in that night's post-game scrum as a callback ("you said before the game...").
- Press levels and "Leave me out" still apply. Numbers only from data. Additive safety stance (no new topic bans).
- Counts toward F4 (at most 3 bot-started things a week)? Lead default: game day does NOT count (players asked for it);
  the operator can change this.

## Log

- 2026-12-05 Lead3: written from the operator's "go game day" and the 12-05 call transcript (team part only).
- 2026-12-05 Lead3: card A live fixes back (`3d3c3a7f`..`b5e4d1d8`); agent started on `work/press-game-day`.
- 2026-12-06 Lead3: built (`56660747`, `ab620f66`, `7cf2816b`; discord 2077 pass). New switch `PRESS_GAME_DAY=1` (off by
  default) + GM `/gm gameday`. Guard state in memory (restart recovery reads the channel). Next: Lead real-model dry
  run of 3 nights, operator read-through, press deploy with card A.
- 2026-12-25 Lead5: operator "delete the old branches". `work/press-game-day` deleted; its commits are kept in the git bundle `_local/branch-archive/2026-12-25-old-branches.bundle` on the main PC (restore: `git fetch _local/branch-archive/2026-12-25-old-branches.bundle work/press-game-day:work/press-game-day`).
