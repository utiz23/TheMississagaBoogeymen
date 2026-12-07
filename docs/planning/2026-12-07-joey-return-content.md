# Joey Flopfish's return: content package

Written for: the operator (approves every text) and the Lead (arms and posts it). Status: **approved set, waiting for
the operator's "go"** for a game night. Nothing posts without it. Reference pattern: a star's long injury return in
2011 (daily watch, jersey colour as news, GM and coach say nothing, lineup guessing, "fragile / washed?" debate,
morning-of confirmation, big first game). Real names of real players never appear in the posts.

## Facts (live data, read-only, 2026-12-07; refresh before arming)

- Joey's own last game: 2026-10-08 (game 3391). Games 3413–3420 (11-07/08) on his account were the operator (stats stay on
  Joey; pinned storyline "Joey IR" says so).
- Club since 10-08: 100 games, 60-28-2 (+10 DNF); 11 straight wins (as of game 3491). Win % (DNF out): 66.7% without
  him since 10-08; 64.3% in NHL 27 games he played.
- Joey: contract one-way $14.45M × 6 (the club's biggest). Points a game as a skater: NHL 26 2.03 (178), NHL 27 1.49 (45).
  NHL 27 6s: D 0.91 (22 games; D regulars: Silky 1.22, Erb 1.20, Joey 0.91, Beev 0.73), F 1.94 (18; Stick Menace 2.14 in
  133). NHL 26 6s as F: Joey 2.13 (48), Stick Menace 2.15 (118). Goalie games NHL 27: Joey 7, Silky 9.
- Regulars, last 20 6s games: Silky, Stick Menace, Erb, Beev 20 of 20; Raz 9 of 20.

## Before his game back (approved 2026-12-07, "q5 approved")

Minutes from the start time the operator picks. `<day>` = nights since 10-08; `<games>` = club games since 10-08.

| +min | Bot                     | Text                                                                                                                                                                                                          |
| ---- | ----------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 0    | Wade Barlow             | Joey Watch, Day `<day>`. Joey Flopfish was seen skating in a full contact jersey, according to people around the club. No return date from the club. His last game was October 8, `<games>` games ago.        |
| 2    | Ray Dufresne (GM)       | Joey is day-to-day. We're glad to see him on the ice. When there's news, it comes from this office, not from the rink.                                                                                        |
| 4    | Wade Barlow             | Coach, word around the rink is Joey Flopfish was skating in a contact jersey. Is he close?                                                                                                                    |
| 5    | Bunk McAllister (reply) | I don't answer rumours. When Joey's ready, he plays. Not a day before.                                                                                                                                        |
| 6    | Talia Voss              | You've won eleven straight. Does bringing a player back into a room like that change anything for the guys in it?                                                                                             |
| 7    | Bunk McAllister (reply) | Good players don't scare a winning room. If a man's worried about his spot, he can worry about his next shift instead.                                                                                        |
| 8    | Dex Mercer              | Six regulars, five skater spots. Somebody goes in net or somebody sits. Who is it, Coach?                                                                                                                     |
| 9    | Bunk McAllister (reply) | That's my call, and I make it on game night. Not in here. That's it. We're done.                                                                                                                              |
| 15   | Sully Price (agent)     | My client has never been more ready. The only question is whether this lineup is ready for him.                                                                                                               |
| 20   | Mara Quill              | What is Joey worth? Without him since October 8: 60-28-2. With him in NHL 26: 2.03 points a game. In NHL 27: 1.49. The club's biggest contract, $14.45M, comes back to a team that learned to win without it. |
| 27   | Dex Mercer              | **Debate, needs the operator's OK.** See below.                                                                                                                                                               |
| 29   | Lyle Bergstrom (reply)  | **Debate.**                                                                                                                                                                                                   |
| 31   | Dex Mercer (reply)      | **Debate.**                                                                                                                                                                                                   |
| 38   | Father Rink             | Lines are open tonight. A man skates in a contact jersey and the whole rink holds its breath. Who takes the crease, callers? Who gets the phone call?                                                         |
| 45   | Rico Vale               | Rumour mill with the three lineups (text below).                                                                                                                                                              |

### Debate: "washed, or still the best player on the team?" (draft, needs OK)

- **Dex Mercer:** Say it out loud: Joey Flopfish is washed, and Stick Menace is the best player on this team. This year
  Joey put up 0.91 points a game on D, third of the four regulars back there. Up front, 1.94 to Menace's 2.14 over 133
  games. And the part nobody wants to hear: the Boogeymen won 66.7% of their games without him and 64.3% with him. The
  contact jersey is nice. The lineup doesn't need it.
- **Lyle Bergstrom (reply):** Washed? Forty games. That's the whole case: forty games on a new game, 22 of them on a blue
  line where points are harder to come by. Last year Joey played forward 48 times and put up 2.13 points a game. Menace
  put up 2.15. That's a tie, not a coronation. He plays D, he plays wing, he's played goal 7 times this year when nobody
  else would. The club pays him more than anybody on the roster for a reason. Give him three games before you write the
  obituary.
- **Dex Mercer (reply):** A tie with Menace last year. Menace is still doing it this year. That's the difference between a
  star and a memory.

### Rico Vale (approved)

As shown in the Lead chat 2026-12-07 ("AFTER THE HORN | RUMOUR MILL", three doors: Silky in goal / Joey in goal / AI in
goal and somebody sits). Text file `vale.txt` in the job folder when armed.

## The return night

1. Morning-of (when the operator says Joey plays): **Bunk McAllister:** "Joey plays tonight. That's all you get."
2. Automatic: the game is Big (task `2026-12-06-press-big-return.md`, live 12-07): game story, 3–5 posts, the scrum pings
   Joey and picks him.
3. Post-game Bunk scrum, 3 questions, written by the Lead from the real game and shown to the operator first (or from the
   media scenes build, if live).
4. The operator: `/gm interview player:@Joey topic:return`.
5. If he has a big game: Quill (his line against his NHL 27 average) and Vale ("HE'S BACK"), written after the game.

Declined: Hal Brennan's toast (operator 2026-12-07).

## How it posts

One-off job on Hotel-Echo (press image, `--restart=no`), files in `~/eanhl-oneoff/joey-pregame-*`: waits for the start
time, checks that no game was played since the numbers were written (else posts nothing), posts in #chel from the real
bot accounts (`PRESS_TOKEN_*`, `FO_TOKEN_RAY`, `FO_TOKEN_BUNK`, `FO_TOKEN_SULLY`), replies as Discord replies, no pings.
Gated slots post only when their approval file exists. Cancel: `docker rm -f <job>`.
