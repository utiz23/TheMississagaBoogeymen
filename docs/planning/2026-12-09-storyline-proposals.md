# Ten storylines for the press and front-office bots (proposals)

Written for: the operator (you pick; nothing here is armed). Helper of Lead4. Date: 2026-12-09 (Wednesday).
Status: **proposal**. Nothing is posted, no code changed, no database write. All numbers come from read-only queries
(ids `Qn`, text in the appendix). Data ends at game 3497 (Mon 2026-12-07 21:04 Edmonton); no game since [Q31].
Refresh every number at post time. "From memory" means a real-NHL fact I did not check online; it is for planning
only. Posts never name real people or real teams.

## Summary

| #   | Title                                       | Hook                                                                   | Main cast                                                      | When it could run                       | Effort | Fun/fit |
| --- | ------------------------------------------- | ---------------------------------------------------------------------- | -------------------------------------------------------------- | --------------------------------------- | ------ | ------- |
| 1   | Stick Menace Sweepstakes                    | Best forward, 3rd-highest pay, deal ends Jan 14. Sign or test?         | Stick; Ray, Sully, Hal, Dot, Bunk; Barlow, Voss, Mercer, Quill | 12-14 to 01-12 (tail to 01-14)          | M      | 5       |
| 2   | Beev's Sacrifice                            | Moved to defence for the club; $850K deal ends; Ray's goal may not fit | Beev; Ray, Sully, Bunk; Gord (feud), Bergstrom, Voss, Halberd  | 12-12 to 01-12                          | M      | 4       |
| 3   | Deadline Day                                | Four deals, one clock: Jan 12, 5:00 PM                                 | Stick, Beev, Z Wang, McBum; Ray, Dot, Sully; Barlow            | 01-05 to 01-14                          | S      | 4       |
| 4   | The Streak: Luck or Law                     | 16 straight, 75 goals for, 21 against. Is it real?                     | Whole club; Quill, Halberd vs Rink, Vale, Mercer; Bunk         | Now until it ends                       | S      | 4       |
| 5   | Unfinished Business (Club Finals, Season 2) | Lost the final 1-4, last game in OT 2-3. Round 4 again?                | Whole club; Rink, Vale, Bergstrom, Voss, Quill; Bunk, Hal      | About 12-31 to 01-14 (date not checked) | M      | 5       |
| 6   | Crease Court                                | Lehmann (home) .814 vs Wagner (away) .855. Who is our goalie?          | The two AI goalies; Gord, Barlow, Quill, Halberd; Bunk         | 12-15 to 12-30, fill-in                 | S      | 3       |
| 7   | Erb: Norris or Hart?                        | Best D-man, 11-game point streak, 2.83 a game when at wing             | Erb; Mercer (war), Bergstrom, Voss, Halberd; Bunk, Ray         | 12-15 to 01-11                          | S      | 4       |
| 8   | Comet Watch (Raz)                           | 1.20 goals a game, 6.8 shots a game, in 9 of the last 20 games         | Raz; Vale, Quill, Barlow, Gord; Bunk, Sully                    | After 12-11, per Raz appearance         | S      | 3       |
| 9   | Awards Night Campaign                       | Jan 11 awards; nine reporters endorse; one day before the clock        | All reporters; Hal; the candidates                             | 12-28 to 01-11                          | M      | 3       |
| 10  | The 3s Question                             | 3s was 30% of games last title, 12% now. Last one: Nov 24              | Vale vs Gord and Bergstrom; Quill; Bunk                        | Any quiet week                          | S      | 2       |

Effort: **S** = the Lead writes 6 to 15 posts by hand in one sitting. **M** = a scheduled job like `joey-return`
(20 to 40 posts, live numbers, approval files). **L** = needs code. No storyline needs code. Rating: 5 = best.

## Rules for every storyline here

- Joey Flopfish is on "Leave me out" until his official return (Fri 12-11). No post before then names him. After his
  return, the Lead sets his level back to full first. Any line below that names him waits for that.
- Banter only. No real life, no attendance jokes that sound like blame, never cruel. My advice: each teammate sees their
  own storyline text before it is armed (your "yes" per player).
- Only **one** news storyline can be pinned (`news_storylines`). Joey IR holds the pin now [Q23]. Hand-run jobs do not
  need the pin. Derived memory storylines (contract_year, feud, absence) reach the automatic writers on their own [Q21].
- Keep at most 3 storylines live at once. Suggested order is in the last section.

## Calendar anchors (all Edmonton time)

| Date            | What                                                                   | Source                                          |
| --------------- | ---------------------------------------------------------------------- | ----------------------------------------------- |
| Fri 12-11       | Joey's official return                                                 | docs/planning/2026-12-07-joey-return-content.md |
| About Thu 12-31 | Club Finals start (the in-game "33 days" on 11-29). Not checked again. | docs/decisions.md (2026-11-29)                  |
| Tue 01-05       | Deadline preview (operator-run CLI, prints only)                       | docs/decisions.md                               |
| Mon 01-11       | Annual awards                                                          | docs/decisions.md (2026-12-02)                  |
| Tue 01-12 17:00 | Front-office deadline default run (24 h before season end)             | docs/decisions.md, deadline.ts                  |
| Thu 01-14       | Season 2 ends (`club_seasons` 27 ends 2027-01-14 UTC)                  | Q2                                              |

---

## 1. Stick Menace Sweepstakes

**Hook.** The club's best scorer has a deal that ends with Season 2. Will he sign, or will he test free agency?

**Conflict.**

- Stick Menace wants the pay and the years that match his numbers. He is 3rd in pay and 1st in points a game.
- Ray wants him here "at the right number". Ray pays for what a player has done, with each older title counting less.
- Sully wants more than Ray offers. Hal does not like to pay top money on "my nickel". Dot states the cap.
- The room has a pecking order already: Joey $14.45M, Silky $13.4M, Stick Menace $12.85M, Erb $11M [Q4].
- At stake: the pretend top line of the roster for six more seasons, and the club's biggest "will he stay" story.

**Real-NHL comparables (planning only, from memory).** A star scorer who left in free agency after a career year and
a long public wait (Gaudreau, 2022). A superstar who re-signed on a short deal to keep
options open (McDavid). A star who left through a sign-and-trade after a long public wait (Marner, 2025). Use the
pattern: the wait, the "no comment", the last-day answer. Never the names.

**Data.**

- Deal: one-way, $12.85M, 4 seasons from Season 4, NHL 26; ends with Season 2, NHL 27 (01-14). You shortened it from 6
  to 4 seasons on 11-29 [Q4, Q5, decisions 11-29]. Contract-year storyline open since 11-19 [Q21].
- Production, NHL 27, 6s: 2.06 points a game in 158 games, 159 goals [Q13]. NHL 26, 6s: 2.11, the best of the six [Q14].
  All modes: 179 goals and 372 points, next is Erb with 265 points [Q17]. Last 12 games: 3.08 a game, 19 goals [Q42].
  Best night: 6 goals and 3 assists, game 3482, 11-29 [Q52]. His 21-game point streak ended on 12-07 [Q48].
- Pay rank against production rank (6s points a game, Q13): Joey pay 1st, production 4th. Silky pay 2nd, production 5th.
  **Stick Menace pay 3rd, production 1st.** Erb pay 4th, production 3rd. Raz pay 5th, production 2nd.
- Shooting: Stick Menace scores on 21.6% of his shots. The others: 15.5% to 18.5% [Q80]. Quill can argue "it will cool".
- Money: payroll $84.25M of $104M; without the four expiring deals $64.575M [Q50, Q89]. Room is not a problem.
- Front office: talk 9 opened 12-06, state "idle", 0 rounds [Q7, Q84]. Ray's active goal for him: 3.08 points a game over
  8 games, set 12-06 [Q77]. No "do not sign" flag [Q20]. Deadline switch is on [Q6].
- Press: Voss +3.78 and Vale +3.06 are warm to him; nobody is cold [Q25]. He won MVP in NHL 25 (vote) [Q41].
- Not usable: the team's record without him (3 games, 1 win) is too small [Q67]. No opponent faced him 3 times [Q51].

**Trigger and end.** Starts Fri 12-11 night, after Joey (Gord already plants the payroll order on Thu 12-10).
Ends when a new deal is approved for player 3 (`player_contracts` row with a later `signed_season_id`), or at the
deadline run on 01-12 17:00. If you set "do not sign", it runs on to a free-agency tail after 01-14.

**Cast and sides.**
| Bot | Side |
| -------- | -------------------------------------------------------------------------------------- |
| Ray | Wants him. Wants a number the club can live with. Will not go back on an offer. |
| Sully | Pushes the case: first in points a game, third in pay. Always asks for more. |
| Hal | Rare. Ends a stalled talk. One line, gruff. |
| Dot | Cap facts only: space, term end date. |
| Bunk | The hockey case. Never talks money. "He plays." |
| Barlow | "Contract Watch" countdown. Fair, dry. |
| Voss | For him. Talks about the weight he carries in the room. |
| Mercer | Doubts the max. "Show me the proof." |
| Quill | The number: 21.6% shooting is a loan, not a skill. |
| Gord | After Joey is back: "the pecking order is Joey, then Menace." |

**Arc (5 beats).**

1. **The clock (Sat 12-12 / Mon 12-14).** Barlow: "Contract Watch. Stick Menace's deal ends with Season 2. The signing
   deadline is January 12 at 5:00 PM. The front office says talks are open." Dot: "Cap space: $19.75M. His deal ends
   January 14. Both are facts."
2. **The ask (12-15 to 12-19).** Ray: "Stick Menace is the best forward in this room. I want him here, at the right
   number." Sully: "My client has 159 goals in 158 games. Ray can do that math. I'd like him to do it in public."
3. **The doubt (12-21 to 01-04).** Quill: "He shoots 21.6%. The rest of the room: 15.5% to 18.5%. That is trend, not
   signal." Mercer: "Everybody asks if he will sign. Nobody asks if he is worth the max. Show me the proof." Voss: "Some
   players change the weight of a room. When he is on the ice, everyone else exhales." Ray (if talk is still idle):
   "I called. I have not heard back. The offer stands."
4. **The last week (01-05 to 01-11).** Barlow daily countdown. Hal: "I've heard enough. Ray, give him the years."
   Sully: "My client has never been more patient. And never less."
5. **The deadline (01-12 17:00).** Automatic if the run signs him: "Sully Price, for Stick Menace: we take the standing
   offer." Barlow's roundup (automatic). Hand-run: Ray and Bunk close it: "He's here. That's it. We're done."
   **Free-agency branch:** with "do not sign" set, Ray posts the deadline passed, Dot lists the open $12.85M, and the
   tail runs by hand (see decisions).

**What exists.** Contract talks and check-ins (live), the deadline default run with Sully's fixed line and Barlow's
roundup, the contract_year memory storyline (reaches the automatic writers), a "do not sign" toggle on the admin page.
**Hand-run:** the countdown, every reporter reaction, Hal and Dot lines, and the whole free-agency tail. The code has no
"free agent" step: after 01-14 the site shows "free agent" and talks are yours [design step 1, sec. 7].

**Risks.** He is a real teammate: ask him first, and let him write his own "answer". Do not invent suitors or
offers from other clubs (the posts cannot claim facts that are not in the data). Facts that can change: the talk
state (he may answer Ray's check-in), his form (a 3.08 run will cool), the deadline time. Do not use Joey's pay in a
line before 12-11.

**You decide.**

1. Fake-out (he signs on 01-12 at the standing offer, the story is the wait) or real test (you set "do not sign" and
   he stays unsigned past 01-14)? My advice: fake-out.
2. Does Stick Menace agree to play along?
3. Do you want the Joey pay-order line in his storyline, or kept to Gord only?

---

## 2. Beev's Sacrifice

**Hook.** The $850K iron man moved to defence for the club. Beev's deal ends Jan 14. Beev's numbers fell. Who pays for that?

**Conflict.**

- Beev wants a fair raise. Beev played where the club asked.
- Ray set Beev a goal of 2.00 points a game over 8 games, based on the last 32 games (1.91 a game) [Q77]. Beev now plays
  defence, with 0.70 a game, so the goal may not fit. Ray's own character reads "games by position" when a player
  says the move was for the team.
- Sully argues the position change. Bunk backs the work. Gord (feud, set to -8 by you on 11-29) says the defence
  numbers are the lowest on the club [Q25, Q83].
- At stake: Beev's first real contract, and whether the club pays for sacrifice or only for points.

**Real-NHL comparables (planning only, from memory).** A forward moved to defence (or the other way) for the team:
Byfuglien, Burns. The old "I did what the coach asked, now pay me for the old job" talk.

**Data.**

- Deal: entry-level $850K, signed in Season 1, NHL 25, 12 seasons, ends 01-14 [Q4, Q5]. Rookie trophy NHL 25 [Q41].
- Position, NHL 27, 6s, no DNF rows: right wing 2.00 points a game in 49 games; defence 0.70 in 44 games [Q85]. Last
  right wing game 11-29 [Q86]. In December: 13 games on defence, 10 points [Q56]. Defence regulars: Erb 1.34, Silky 1.22,
  Joey 1.00, Z Wang 0.86, Beev 0.70 [Q83]. (Beev is last of the five. Say so honestly.)
- Presence: in 20 of the last 20 and 39 of the last 40 club games [Q40, Q57]. Team wins 66.0% with Beev (97 games) and
  58.3% without (48 games) [Q67].
- No goal in 5 games; the last was game 3491 [Q43, Q58].
- Front office: talk 7 opened 12-06, "idle", 3 rounds, no sheet [Q7]. Goal 5 "proposed", reminded 12-08 [Q76, Q77].
  Contract_year storyline and Gord feud both open [Q21].

**Trigger and end.** Trigger today (position split is already in the data). Ends at the deadline (a new deal) or when
Beev plays right wing again for 5 games and the numbers recover.

**Cast and sides.**
| Bot | Side |
| -------- | ---------------------------------------------------------------------------------- |
| Ray | Fair. "Position counts. Points count more." Reads the split. |
| Sully | "Beev changed jobs for this club." |
| Bunk | "Does the job. Doesn't ask where." Never money. |
| Gord | The feud: the defence number is the lowest of five. |
| Bergstrom| For Beev: "twenty of the last twenty". |
| Voss | The quiet player who does what the team needs. |
| Halberd | The split table, plain. |

**Arc (4 beats).**

1. **The split (12-12 / 12-13).** Halberd: "Beev by position, NHL 27: right wing 2.00 a game, defence 0.70. The gap is
   1.30. The team needed the defence." Gord: "Notes. 1. 0.70 a game on D. 2. Lowest of the five men back there. 3. I did not write the sheet."
2. **The defence (12-16 to 12-23).** Bergstrom: "Twenty of the last twenty. In my experience that is the only stat a
   room really counts." Sully: "My client changed positions for this club. You don't pay a player less for doing what
   you asked."
3. **The offer (12-28 to 01-04).** Ray: "Beev has played every night I asked and every position I asked. I know it.
   The number has to know it too." Bunk: "Beev does the job. Beev doesn't ask where to play. That's it."
4. **The answer (01-12).** Automatic default sign plus a hand-run closer from Ray: "Beev: we are not a club that
   forgets who moved." Voss closes.

**What exists.** Talk and goal machinery, Ray's "position" argument rule (in his character file), the feud and
contract_year memory storylines. **Hand-run:** the beats; a note from Ray that the goal is re-set for the new position.

**Risks.** Beev is the one who sits between two jokes (feud and the lowest D number). Keep the numbers true and let Gord
stay mild: no "overpaid" jab on an $850K deal. Ask Beev. Facts that can change: Beev can move back to wing; the
goal can be missed or met; Beev can answer Ray.

**You decide.** (1) Does Beev agree, with Gord in the story? (2) Do you want Ray to say out loud that the goal will be
re-set for defence? (3) Stay on D, or is the story "Beev goes back to wing" from the start?

---

## 3. Deadline Day

**Hook.** Four pretend deals end on January 14. The front office signs them all at 5:00 PM on January 12, or it does
not. A countdown with a game-night feel.

**Conflict.**

- Ray, Dot and Sully against the clock and the cap. Dot checks every deal in order of cap hit.
- Each of the four players has a different mood: Stick Menace (star), Beev (iron man), Z Wang (away since 11-14),
  McBum (pinned, "long-term injured reserve", no games in our data [Q87]).
- At stake: $19.675M of cap and the shape of next season [Q88].

**Real-NHL comparables (planning only).** The NHL trade-deadline day broadcast: insiders, a ticking clock, "no
news is news", a flood of minor deals at the last hour.

**Data.**

- Four deals end 01-14: Stick Menace $12.85M, Beev $0.85M, Z Wang $1.3M, McBum (player 13) $4.675M; total $19.675M
  [Q4, Q88]. Payroll $84.25M, 23 deals; without the four $64.575M; cap $104M [Q50, Q89].
- All four have a contract_year storyline [Q21]. Talks: 4 open, all idle, no sheets [Q84].
- Z Wang: 41 games this title, last on 11-14; an "absence" storyline is open [Q16, Q21]. McBum: no games, pinned [Q87, Q3].
- The run would sign Z Wang and McBum too (both count as members: Z Wang is an EA member of NHL 27 [Q54]; McBum is
  pinned). I did not run the preview; it prints who and at what terms (`fo:deadline --preview`, 01-05).
- No "do not sign" flag [Q20]. Deadline switch on [Q6].

**Trigger and end.** Starts Tue 01-05 (preview day). Ends 01-14 with the roundup.

**Cast and sides.** Ray (calm, "the clock does not move"), Dot (cap line each day), Sully ("my clients, all four"),
Barlow (the day-of roundup, automatic), Hal (a toast if a deal is over $10M).

**Arc (4 beats).**

1. **T minus 7 (01-05).** Dot: "Four deals end January 14. Cap space today: $19.75M. Cap space if all four left:
   $39.425M." Barlow: "Deadline Watch begins."
2. **T minus 3 (01-09).** Ray: "Four players. One clock. I have talked to the ones who talked to me." (true only if
   it is true; check the talk states first).
3. **Deadline Day (01-12).** Hourly Barlow posts, 12:00 to 17:00. Sully's fixed lines at 17:00, one per player, are
   automatic.
4. **After (01-13/14).** Barlow's roundup (automatic). Hal's toast if a deal is over $10M.

**What exists.** All of it except the countdown: the run, Sully's fixed line, Barlow's roundup, the preview CLI.
**Hand-run:** the daily posts before 01-12 and the hourly ones on the day.

**Risks.** Z Wang's absence is not a joke. Never guess why. If you want, set "do not sign" for Z Wang, or write no line
that names Z Wang. Check Dot's cap line on the day (a signing changes it). The roundup for four deals can collapse into one
line ("the front office set the roster", threshold 4) [design step 1, item 6].

**You decide.** (1) Z Wang: named, silent, or "do not sign"? (2) McBum as a running joke or left alone? (3) Do you
want hourly posts on the day, or only 12:00 and 17:00?

---

## 4. The Streak: Luck or Law

**Hook.** 16 straight wins. The reporters split: it is luck, or it is the best hockey this club has played.

**Conflict.**

- Quill and Halberd say the numbers show a real gap. Rink and Vale say the streak is fate and fire. Mercer says the
  record has a footnote (a DNF after win 16 does not count).
- Bunk will not talk about it. "Shifts win games."
- At stake: the club's longest run in our data (NHL 26 best: 12) and the next number, 20.

**Real-NHL comparables (planning only, from memory).** A 16-game win run in the league (Columbus, 2016-17), second only
to a 17-game run in 1992-93. Use for scale. Posts do not name the clubs.

**Data.**

- Streak: 16 wins, games 3481 to 3496, from 11-29 00:45 to 12-07 20:47. It began after a 2-3 loss. The next longest run this
  title is 8 [Q26, Q27]. Best in NHL 26: 12 [Q29]. All 16 were 6s ranked games (type 5) [Q62].
- Margins: 75 goals for, 21 against (4.69 and 1.31 a game). Shots 21.1 for, 9.9 against, against 19.0 and 14.5 in the
  other 129 games. Team save rate .868 against .823 [Q59, Q61]. 13 of 16 wins were by 3 or more; none by one [Q61].
- The next game, 3497 on 12-07 21:04, was a DNF at 0-5. By your rule it does not count [Q60].
- Record this title, DNF out: 105-58 (24 DNF); Season 2: 30-10 [Q28, Q30].

**Trigger and end.** Trigger: any game from Fri 12-11. Ends the night it breaks (the "streak ends" branch is ready).

**Cast and sides.**
| Bot | Side |
| -------- | ----------------------------------------------------------------------------------------- |
| Quill | "Not luck. The shot gap is 21 to 10." |
| Halberd | The gap and the margin. |
| Rink | "The ghosts are counting." |
| Vale | "Fire." |
| Mercer | The DNF footnote: "Convenient." |
| Bunk | "Streaks don't win games. Shifts do. That's it." |

**Arc (4 beats, tied to the count).**

1. **16 (now).** Quill: "Sixteen straight. Goals for 4.69, against 1.31. Shots against 9.9; the season average is
   14.5. This is not variance. This is signal." Mercer: "A 0-5 DNF sits right after win 16. The rule says it doesn't
   count. Convenient."
2. **17.** Rink: "Seventeen. The ghosts always know the number."
3. **20.** Vale: "TWENTY. Somebody call the fire marshal." Quill and Rink bet a (pretend) round on it.
4. **The break.** Barlow: "The streak ends at {n}. The last loss before it: {score}." Mercer: "Told you." Quill: "The
   shot gap was the same in the loss. Look at the next five."

**What exists.** Streak threads in the writers' fact sheets (automatic; every game piece says "N straight"). **Hand-run:**
the Quill and Rink exchange and the milestone posts at 17 and 20.

**Risks.** Do not guess why game 3497 was a DNF (a teammate may have dropped). A loss is coming: do not write copy that
sounds like a curse. Facts that can change: the streak itself.

**You decide.** (1) Is the DNF "asterisk" bit OK? (2) Pretend bet between Quill and Rink, or none?

---

## 5. Unfinished Business (Club Finals, Season 2)

**Hook.** Last time the club reached the final round, won one game of five, and lost the last in overtime, 2-3. This time?

**Conflict.**

- The room wants the round-four rematch. The reporters want to know if the same five can do it with the same goalie.
- Rink, Vale and Bergstrom carry the mood. Quill carries the cold number: the AI goalies fell in the Finals [Q69, Q70].
- At stake: the biggest prize in the data, with only the first 3 attempts to learn from.

**Real-NHL comparables (planning only, from memory).** A club that lost a Final 4-1 and won it the next year
(Florida, 2023 then 2024). Use the arc: "the loss, the summer, the return."

**Data.**

- Season 1 had 3 attempts: A1 22 games, 13-9, reached round 4; A2 0-4 in round 1; A3 round 1 (4-1) and round 2 (4-2)
  and stopped when the season ended [Q9, Q10].
- A1 round 4: W 5-0, L 2-4, L 4-8, L 0-2, then an OT loss 2-3 (game 3431, 11-12) [Q10, Q33]. Rounds 1 to 3: 4-2, 4-3, 4-0.
- Finals play: Stick Menace 63 points in 36 games (1.75 a game, below his 2.06); Erb 42 in 37; Silky 39 in 31; Beev 39
  in 32 [Q34]. (Joey and Raz played only 5 and 7; some of Joey's games were yours, so skip his.)
- AI goalies in the Finals: Wagner .807 (19 games), Lehmann .795 (18). In the regular 6s games: .855 and .814 [Q69, Q70].
- Lineup change in A1: Raz replaced Beev in game 4, and Silky moved to defence in game 5 [Q33].
- Start date: about 12-31. Not checked; check the in-game screen first.

**Trigger and end.** Trigger: the first Season 2 Finals game (the Discord Finals posts start by themselves). End: the
elimination or the Final.

**Cast and sides.**
| Bot | Side |
| -------- | --------------------------------------------------------------------------------- |
| Rink | Ghosts of round four. Omens. |
| Vale | Heat, chaos, "that was a wound, not a loss". |
| Bergstrom| The room is hungry, not broken. |
| Voss | What it weighs on the five who stood there. |
| Quill | The goalie number. |
| Bunk | "I remember the score. 2-3. That's it." |
| Hal | Rare: one line before round one and, if it happens, a toast after the Final. |

**Arc (4 beats).**

1. **12-26 to 12-30, the build.** Rink: "Round four. Game five. Overtime. The ghosts have been waiting since
   November." Bunk: "We lost the last one in overtime. 2-3. I remember it. That's it."
2. **First game.** Vale: "CLUB FINALS. Same room. Same ice. New attempt."
3. **Each round won.** Quill: "Round {n} won. {x} wins, {y} losses. The AI goalie is at {sv} this run, against .807
   last time." Bergstrom: "In my experience a room that loses a final is broken or hungry. This one is hungry."
4. **Round four, game one.** Rink: "The ghosts are back. Say hello." Voss: "Five players know exactly how this feels."

**What exists.** Club Finals Discord posts after each game (CF2), Finals memory events, the club_finals storyline kind,
Finals games weigh more in news and scrums. **Hand-run:** the build week, the round-four ghost run, any "redemption"
frame. The pin could carry "Unfinished Business" for the automatic writers.

**Risks.** The start date is unverified. A first-round exit makes the build-up look silly: write beats that survive
that (Bunk: "One round. We learn."). Do not use Joey's Finals numbers (they were on your account).

**You decide.** (1) Is the date right? (2) Pin this storyline once Joey IR closes? (3) Hal on or off?

---

## 6. Crease Court

**Hook.** Two AI goalies, one name for home games and one for away. One is better. Nobody asked.

**Conflict.**

- Gord thinks the weaker goalie hurts the club. Quill and Halberd say the sample is thin and the shots are the same.
- Bunk: "I don't pick the goalie. The building does."
- At stake: bragging rights. Low stakes, no feelings at risk (AI goalies are not members).

**Real-NHL comparables (planning only, from memory).** The Penguins' 2016 goalie switch: a veteran replaced by a young
goalie mid-run, and the Cup followed.

**Data.**

- Lehmann is in our data only in home games (79), Wagner only in away games (89) [Q68]. 6s regular games: Wagner .855,
  Lehmann .814 [Q70]. All 6s games with the Finals: Wagner 76 games, 47-24, .844; Lehmann 70 games, 40-23, .810 [Q36].
  Goals against a game: 2.12 and 2.64 [Q36]. Shutouts: Wagner 14, Lehmann 13 [Q71].
- Humans in net this title: Silky 9 games .717 (3-3); Joey 6 games .724 (2-1); last human game 10-09 (Silky) [Q36, Q37, Q38].
  With an AI goalie the club is 87-47 [Q38].
- Shots faced a game are about the same (13.4 and 13.1) [Q36].

**Trigger and end.** Any quiet week. Ends when you stop. Avoid 12-11 (Joey's phase 2 already has a goalie bit).

**Cast and sides.** Gord ("the worst goalie on the roster"), Barlow (fair numbers), Quill ("the shots are the same"),
Halberd (home and away split), Bunk (the joke).

**Arc (3 beats).**

1. Gord: "Notes. 1. Lehmann, .814. 2. Wagner, .855. 3. Frankly, the home crowd deserves the better goalie."
2. Barlow: "Lehmann plays our home games. Wagner plays our away games. In 6s: .814 and .855." Quill: "Same shots, 13 a game.
   The gap is .041. That is 4 goals a hundred shots. Small sample."
3. Bunk: "I don't pick the goalie. The building does. That's it."

**What exists.** The facts reach the writers already (sheets name them). **Hand-run:** the whole arc.

**Risks.** None for feelings. A bot must not say the goalies are "real people". Facts: sample is 70 to 76 games each.

**You decide.** Run it, or keep it for a holiday gap? Do you want a human-goalie "call for volunteers" (Silky/Joey in net)?

---

## 7. Erb: Norris or Hart?

**Hook.** The best defenceman on the club has 11 straight games with a point, and scores 2.83 a game when Erb plays wing.
Where should Erb play, and which trophy is Erb running for?

**Conflict.**

- Mercer (war with Erb, floor -12) calls it hockey's oldest trick: a defenceman who plays forward when it pays.
- Bergstrom and Voss say the club is better for a player who goes where it is needed.
- Ray: Erb is paid as a defenceman, $11M. Bunk decides the lineup.
- At stake: the Defence trophy (Erb won it in NHL 22, 23, 25 [Q41]) or a run at MVP.

**Real-NHL comparables (planning only, from memory).** A defenceman who won both Norris and Hart in one year (Pronger,
2000). A defenceman moved to forward for stretches (Byfuglien).

**Data.**

- NHL 27, 6s, no DNF rows: defence 1.34 a game in 65 games (best of the club's five D-men); left wing 2.83 in 36;
  centre 1.93 in 15; right wing 1.64 in 11 [Q85]. D-men: Silky 1.22, Joey 1.00, Z Wang 0.86, Beev 0.70 [Q83].
- Point streak: 11 games now (games 3486 to 3496). Erb's best this title: 25 games, 11-21 to 12-05. The club's longest
  is Raz's 29 [Q44, Q48, Q49].
- Left wing games all fell between 09-19 and 11-13; Monday 12-07 Erb played right wing for 6 games, 9 points [Q81, Q49].
- Team win rate by position (small samples): D 61.5% (65), LW 57.1% (35), C 73.3% (15), RW 81.8% (11) [Q47].
- Mercer vs Erb: war, -12; Gord -5.46; both feuds open since 12-06 [Q21, Q25]. Erb's Ray goal is active [Q76].
- Not supported: NHL 26 awards are not in the database (no row for NHL 26) [Q41]. Do not claim a "streak of trophies".

**Trigger and end.** Starts 12-15. Ends at the 01-11 awards.

**Cast and sides.**
| Bot | Side |
| -------- | ------------------------------------------------------------------------------- |
| Mercer | Anti. "Pick a position." |
| Bergstrom| For. "Erb goes where the room needs a player." |
| Voss | For. The glue. |
| Halberd | The position table. |
| Ray | "I pay Erb as a defenceman. Erb plays like a utility knife. I'm not complaining."|
| Bunk | "Where Erb plays is my call." |

**Arc (4 beats).**

1. **The table (12-15).** Halberd: "Erb by position, NHL 27: defence 1.34, left wing 2.83, centre 1.93, right wing
   1.64." Mercer: "A defenceman who is a forward when it suits. Pick a position, Erb."
2. **The streak (while it lives).** Barlow: "Erb has a point in 11 straight." At 15 and 20, the same line.
3. **The campaign (12-28 to 01-10).** Bergstrom: "Norris and Hart in one jersey." Voss: "Erb is the one who is
   never the story. Erb keeps being the story."
4. **The vote (01-11).** Joins storyline 9.

**What exists.** Mercer's war with Erb (automatic game-post lines), streak threads. **Hand-run:** the position table, the
awards frame.

**Risks.** Mercer's war is already harsh. Keep the new lines to numbers. Do not push the lineup in public. Facts that
change: Erb's position and streak.

**You decide.** (1) Is Erb fine being the "Norris or Hart" guy? (2) Should Bunk get a line about "where Erb plays"?

---

## 8. Comet Watch (Raz)

**Hook.** Raz scores 1.20 goals a game and shoots 6.8 times a game, the best of the club. Raz plays about half the
nights. Each night Raz appears is an event. A natural follow-on to Joey's return: six regulars, five skater spots.

**Conflict.**

- Vale and Quill: the scoring rate is the biggest on the club. Pettibone: "a part-time job at $8.25M".
- Bunk: who dresses is his call. Sully: "my client's rate speaks".
- At stake: nothing hard. It is the fun of an appearance.

**Real-NHL comparables (planning only, from memory).** A scoring star who played fewer games and still led the league
in points a game (Lemieux in the early 1990s).

**Data.**

- Goals a game, 6s, no DNF rows: Raz 1.20 in 74 games; Stick Menace 1.05 in 150; next 0.64 [Q80]. Shots a game 6.78
  (club best); 17.7% [Q80]. Points a game 6s: 1.93 [Q13].
- Longest point streak this title: 29 games, 09-25 to 10-10 [Q48].
- In 9 of the last 20 club games [Q40]. Away 14 days (11-21 to 12-06), then 9 games in the week of 11-30 with 14 goals
  [Q21, Q78]. Not in the 12-07 lineup [Q66].
- Team win rate with Raz 62.5% (72 games), without 64.4% (73) [Q67]. **No luck-charm angle: the data says no.**
- Deal: $8.25M one-way, 5 seasons from Season 4, NHL 26; 2 left [Q4]. Ray's goal: active, 2.10 over 8 games [Q77].

**Trigger and end.** Each night Raz plays. Ends when it stops being fun.

**Cast and sides.** Vale (hype), Quill (rate and volume), Barlow (the fair "who is in tonight"), Gord (the jab,
gentle), Bunk ("My lineup, my call"), Sully (client).

**Arc (3 beats, repeating).**

1. **Appears.** Vale: "RAZ IS IN THE BUILDING. 1.20 goals a game. 6.8 shots a game. Somebody call the fire marshal."
2. **After a big night.** Quill: "{g} goals tonight. Raz's season rate was 1.20. The rate held."
3. **Away.** Barlow: "Comet Watch: no sighting tonight." (Only if Raz is happy with the joke.)

**What exists.** Absence/return storylines for Raz are already in memory (closed) [Q21]. **Hand-run:** all posts.

**Risks.** The attendance angle touches real life. No blame lines. Ask Raz. Raz's seat after 12-11 is the touchy part;
keep it out of the storyline (Joey's phase 2 handles it).

**You decide.** Does Raz want it? Is "Comet Watch" the right tone or should it be only "goals a game"?

---

## 9. Awards Night Campaign

**Hook.** The annual awards are on Jan 11, the day before the deadline. Nine reporters endorse. Joey's old trophies
and Stick Menace's one are the history.

**Conflict.**

- Reporters back different players. The vote is the stage for their feuds.
- At stake: three trophies (MVP, Defence, Rookie) and one day of bragging.

**Real-NHL comparables (planning only).** Hart voting season: columnists' ballots, "my ballot" columns, a late
surge. No names.

**Data.**

- History: MVP NHL 22 Joey, NHL 23 Joey, NHL 24 Silky, NHL 25 Stick Menace (vote). Defence NHL 22 and 23 and 25 Erb,
  NHL 24 Joey. Rookie NHL 25 Beev. NHL 26 has no rows [Q41]. NHL 22 to 24 were by stats; NHL 25 by vote [Q41].
- Race this title (6s points a game, Q13): Stick Menace 2.06, Raz 1.93, Erb 1.71, Joey 1.59 (partly your games),
  Silky 1.50, Beev 1.28. Stick Menace 372 points against Erb 265 (all modes) [Q17]. **It is a coronation, not a race.**
- Defence (6s, no DNF rows): Erb 1.34, Silky 1.22, Joey 1.00 [Q83]. A real race: Erb vs Silky (you).
- No rookie race in the data: nobody new has played more than a night [Q39].

**Trigger and end.** 12-28 to 01-11.

**Cast and sides.** Voss: Stick Menace ("my ballot is quiet"). Vale: Raz ("the chaos pick"). Mercer: "evidence only".
Bergstrom: Erb. Quill: the rates. Gord: contrarian. Hal: gruff host on the night. Rink: omens.

**Arc (3 beats).**

1. **Ballots open (12-28).** Barlow: "Awards are January 11. MVP, Defence, Rookie. The reporters have views."
2. **Endorsements (12-29 to 01-09).** One a day, one reporter, one name, one number.
3. **Night (01-11).** Hal presents. Reaction posts.

**What exists.** Nothing for awards in the bots. The site has award pages. **Hand-run:** all posts. **Needs a decision
before it starts:** how winners are chosen (vote or stats).

**Risks.** Silky is a candidate and the operator. Joey's trophies need his press level back at full. A one-sided MVP race
is dull unless the stage is the reporters, not the vote.

**You decide.** (1) Vote or stats? (2) Do you accept being named for Defence? (3) Which three trophies?

---

## 10. The 3s Question

**Hook.** The club hung a 3s banner in NHL 24. 3s was 30% of games last title. Now it is 12%, and the last 3s game
was Nov 24. The reporters want to know why.

**Conflict.**

- Vale (loves 3s) against Gord (3s is a side show) and Bergstrom (3s is shinny). Quill: "compare in the same mode".
- At stake: nothing. A low-pressure feud.

**Real-NHL comparables (planning only).** The league's 3-on-3 overtime and the argument about whether it is "real".

**Data.**

- Share of games: NHL 26 61 of 204 (29.9%); NHL 27 23 of 187 (12.3%) [Q75]. Last 3s games: 11-24 (a loss, two DNF);
  last win 11-14 [Q73].
- Record, DNF out: NHL 27 3s 13-5 (72.2%) against 6s 92-53 (63.4%). NHL 26 3s 40-14 (74.1%), 6s 86-33 (72.3%) [Q72].
  Goals for and against NHL 27: 3s 3.44 and 2.67; 6s 3.46 and 2.43 [Q72].
- 3s points a game: Joey 3.00 (7), Stick Menace 2.69 (16), Erb 2.56 (9), Raz 2.50 (6), Silky 2.00 (15) [Q74].
- Banners: 3s banner NHL 24 (Silky, Stick Menace, Joey, Raz); arcade banner NHL 23 [Q41].

**Trigger and end.** Any quiet week; or the "who's ready" ping on a Sunday as a 3s night.

**Cast and sides.** Vale, Gord, Bergstrom, Quill, Bunk ("whatever mode, same shifts").

**Arc (3 beats).**

1. Vale: "3s is the only hockey with room to breathe. 13-5 this year. We have a banner. We stopped playing."
2. Gord: "Spare me. A 72% side show is still a side show." Bergstrom: "In my experience 6s is hockey. 3s is shinny."
3. Quill: "Compare like with like. 3s goal margin is +0.77; 6s is +1.03. The win rate is higher; the margin is lower."

**What exists.** The mode opinions are in the character files. **Hand-run:** the arc.

**Risks.** The bots must not push anyone to play. It is banter. Small sample (23 games).

**You decide.** Run it, or skip? Link to a Sunday 3s night?

---

## Ideas I dropped (and why)

| Idea                           | Why not                                                                                                                                                             |
| ------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Newest member                  | Only catman1170: a guest, one night (6 games, 8 points, defence) [Q39, Q63]. Not a member. Revisit if catman1170 returns twice.                                     |
| A slump                        | No real slump. Beev's dip is a position cost (storyline 2). Silky's last 12 games are above the season average [Q42].                                               |
| All-time record chase          | The live data starts at NHL 26, the archive is a different scope [Q17, Q19]. "Stick Menace's best title is 207 goals" is false against the archive (312 in NHL 23). |
| Cap Court (pay against points) | Teammates already argue about pay. Risk of reopening it. The pay-rank table stays in storyline 1.                                                                   |
| Stick Menace vs opponents      | No opponent faced him 3 times [Q51].                                                                                                                                |
| Z Wang's absence               | Real life. Only a line inside storyline 3, if Z Wang agrees.                                                                                                        |
| Season rank "division title"   | The `club_season_rank` row (3-1-0, 16 points to the title) does not match 187 games [Q32]. I do not know what it counts.                                            |
| Silky's own deal               | Conflict of interest as a joke. Your call; four talks of yours were aborted [Q7]. Skipped.                                                                          |

## Suggested order

| Window               | Live storylines                                                              |
| -------------------- | ---------------------------------------------------------------------------- |
| 12-09 to 12-14       | Joey (running), 4 Streak (cheap), 2 Beev starts                              |
| 12-14 to 12-27       | 1 Stick, 2 Beev, 7 Erb (3 live), 6 Crease Court as filler                    |
| 12-28 to 01-04       | 1, 9 Awards opens, 5 build-up                                                |
| About 12-31 to 01-14 | 5 Club Finals (main), 1 and 3 and 9 around it (the Club Finals take the pin) |
| 01-12 17:00          | 3 Deadline Day with 1 and 2 finishing                                        |

## Top 3 picks

1. **#1 Stick Menace Sweepstakes.** Your idea. It has the best data (best producer, 3rd in pay, deal ends 01-14),
   a built engine (talks, deadline run, Sully's line), a hard date, and an honest twist (the system signs him unless
   you stop it).
2. **#5 Unfinished Business.** A calendar story the club makes itself, with automatic posts already running. The
   round-four loss in OT, 2-3, is a real scene. It also pulls every cast member in.
3. **#2 Beev's Sacrifice.** The best conflict in the data: a position change, a goal that may not fit, a feud, a contract year.
   Ray's own character is built for the argument. It needs Beev's yes.
   Runner-up: **#4 The Streak**. It is cheap, it is live today, and it can start before Friday.

## Could not check

- The real start date of Season 2 Club Finals (about 12-31 from the 11-29 screenshot).
- What Ray would offer Stick Menace and Beev (the private snapshot; not read). Run `fo:deadline --preview`.
- Whether `club_awards` winners for NHL 26 exist elsewhere (no rows) and how the 01-11 vote will run.
- Whether Hal and Dot have bot tokens for a hand-run job (Joey's job used Ray, Bunk and Sully).
- Real-NHL comparables are from memory.
- What `club_season_rank` counts (Q32).
- Whether the deadline run treats Z Wang and McBum as candidates (preview not run).

## Appendix: queries

Run as: `ssh hotel-echo 'docker exec -i -e PGOPTIONS="-c default_transaction_read_only=on" eanhl-team-website-db-1 psql -U eanhl -d eanhl' < file.sql`
Read-only session. I did not read `news_scrum_answers`, interview answers or claim text. Counts and titles only.
`\echo Qn` lines give the ids used above. Q1 to Q89 below ran with no error on 2026-12-09.

```sql
\echo Q1 titles
select id,slug,name,release_order,is_active,is_default from game_titles order by release_order;
\echo Q2 club_seasons
select cs.id,gt.slug,cs.number,cs.starts_at::date,cs.ends_at::date from club_seasons cs join game_titles gt on gt.id=cs.game_title_id where gt.release_order >= (select release_order from game_titles where slug='nhl26') order by gt.release_order, cs.number;
\echo Q3 players
select id,gamertag,position,is_active,pinned_to_roster,ai_goalie_side,(discord_user_id is not null) as has_discord from players where id in (1,2,3,5,6,8,11,12,13,229,230) order by id;
\echo Q4 approved contracts
select p.id pid,p.gamertag,c.id cid,c.contract_type,c.cap_hit,c.length_years,gt.slug sign_title,cs.number sign_season,cs.id sign_season_id,c.proposed_by,c.batch,c.approved_at::date
from player_contracts c left join players p on p.id=c.player_id join game_titles gt on gt.id=c.signed_title_id join club_seasons cs on cs.id=c.signed_season_id
where c.status='approved' and c.is_ai=false order by c.cap_hit desc;
\echo Q5 contract history for members
select c.player_id,p.gamertag,c.id cid,c.status,c.contract_type,c.cap_hit,c.length_years,c.signed_season_id,c.proposed_by,left(c.batch,28) batch,c.approved_at,c.replaced_at
from player_contracts c join players p on p.id=c.player_id where c.player_id in (1,2,3,5,6,8,11,13) order by c.player_id,c.id;
\echo Q6 FO settings
select talks_on,goals_on,deadline_on,round_cap from front_office_settings;
\echo Q7 FO negotiations
select n.id,n.player_id,p.gamertag,n.club_season_id,n.origin,n.state,n.mode,n.rounds_used,n.patience,n.opened_at,n.accepted_at,n.executed_at,n.ended_reason
from front_office_negotiations n join players p on p.id=n.player_id order by n.id;
\echo Q8 FO goals
select g.id,g.player_id,g.status,g.setter from front_office_goals g order by id desc limit 20;
\echo Q9 club finals attempts
select * from club_finals_attempts order by game_title_id, attempt;
\echo Q10 club finals games, attempt 1 by round
select attempt, round, count(*) g, sum((counted_as='win')::int) w, max(round_results) res, bool_or(round_won) round_won
from club_finals_games where game_title_id=7 group by attempt, round order by attempt, round;
\echo Q11 last 12 matches
select id, played_at at time zone 'America/Edmonton' as t_mt, match_type, game_mode, result, score_for, score_against, opponent_name from matches where game_title_id=7 order by played_at desc limit 12;
\echo Q12 totals nhl27
select game_mode, match_type, result, count(*) from matches where game_title_id=7 group by 1,2,3 order by 1,2,3;
\echo Q13 nhl27 per member skater by mode (non-goalie rows)
select p.id, p.gamertag, m.game_mode, count(*) gp, sum(s.goals) g, sum(s.assists) a, sum(s.goals+s.assists) pts, round(sum(s.goals+s.assists)::numeric/count(*),2) ppg, sum(s.shots) sh, sum(s.hits) hits, sum(s.takeaways) tk, sum(s.giveaways) gv
from player_match_stats s join matches m on m.id=s.match_id join players p on p.id=s.player_id
where m.game_title_id=7 and p.id in (1,2,3,5,6,8,11,13) and s.position<>'goalie' and not s.is_goalie group by 1,2,3 order by 1,3;
\echo Q14 nhl26 per member skater 6s
select p.id, p.gamertag, m.game_mode, count(*) gp, sum(s.goals+s.assists) pts, round(sum(s.goals+s.assists)::numeric/count(*),2) ppg, sum(s.goals) g
from player_match_stats s join matches m on m.id=s.match_id join players p on p.id=s.player_id
where m.game_title_id=1 and p.id in (1,2,3,5,6,8,11,13) and not s.is_goalie and m.game_mode='6s' group by 1,2,3 order by 1;
\echo Q15 nhl27 by position 6s
select p.id,p.gamertag,s.position,count(*) gp, sum(s.goals+s.assists) pts, round(sum(s.goals+s.assists)::numeric/count(*),2) ppg
from player_match_stats s join matches m on m.id=s.match_id join players p on p.id=s.player_id
where m.game_title_id=7 and m.game_mode='6s' and p.id in (1,2,3,5,6,8,11,13) group by 1,2,3 order by 1,3;
\echo Q16 date range per member nhl27
select p.id,p.gamertag, min(m.played_at at time zone 'America/Edmonton')::date first_g, max(m.played_at at time zone 'America/Edmonton')::date last_g, count(*) gp
from player_match_stats s join matches m on m.id=s.match_id join players p on p.id=s.player_id
where m.game_title_id=7 and p.id in (1,2,3,5,6,8,11,13) group by 1,2 order by 1;
\echo Q17 title stats rows (member, title, mode)
select s.player_id,p.gamertag,gt.slug,coalesce(s.game_mode,'ALL') mode,s.skater_gp,s.goals,s.assists,s.points
from player_game_title_stats s join players p on p.id=s.player_id join game_titles gt on gt.id=s.game_title_id
where s.player_id in (1,2,3,5,6,8,11) and coalesce(s.game_mode,'ALL')='ALL' order by s.player_id, gt.release_order;
\echo Q18 career totals ALL rows
select s.player_id,p.gamertag,sum(s.skater_gp) gp,sum(s.goals) g,sum(s.assists) a,sum(s.points) pts
from player_game_title_stats s join players p on p.id=s.player_id
where s.player_id in (1,2,3,5,6,8,11) and s.game_mode is null group by 1,2 order by pts desc;
\echo Q18b modes present
select coalesce(game_mode,'NULL') m,count(*) from player_game_title_stats group by 1;
\echo Q19 historical club-member archive: title totals (skater), top 12 by goals and by points
select gt.slug, h.player_id, h.gamertag_snapshot, h.game_mode, h.role_group, h.skater_gp gp, h.goals, h.points, h.review_status
from historical_club_member_season_stats h join game_titles gt on gt.id=h.game_title_id
where h.player_id in (1,2,3,5,6,8,11) order by gt.release_order, h.player_id, h.game_mode, h.role_group;
\echo Q20 no_sign rows
select * from front_office_no_sign;
\echo Q21 memory storylines (kind,status,title only)
select id,kind,status,title,subject_player_ids,importance,gm_priority,opened_at::date,age_out_at::date from news_memory_storylines order by id;
\echo Q22 memory events kind counts
select kind,count(*) from news_memory_events group by 1 order by 2 desc;
\echo Q23 news_storylines
select id,thread_key,title,pinned,opened_at::date,closed_at::date from news_storylines order by id;
\echo Q24 press levels
select pp.player_id, p.gamertag, pp.press_level, pp.press_level_set_by from player_profiles pp join players p on p.id=pp.player_id where pp.player_id in (1,2,3,5,6,8,11,13) order by 1;
\echo Q25 relationship points (reporter x member) abs>=3
select r.player_id, r.reporter, r.points, r.frozen, r.override_level from news_press_relationships r where abs(r.points)>=3 and r.player_id in (1,2,3,5,6,8,11,13) order by r.player_id, r.points;
\echo Q26 current streak (DNF skipped), and longest NHL27 streak, all match types
with g as (select id, played_at, result, row_number() over (order by played_at, id) rn from matches where game_title_id=7 and result<>'DNF'),
b as (select g.*, rn - row_number() over (partition by (result='WIN') order by played_at, id) grp from g)
select result, count(*) len, min(played_at at time zone 'America/Edmonton') start_t, max(played_at at time zone 'America/Edmonton') end_t, min(id) first_id, max(id) last_id from b where result='WIN' group by grp, result order by len desc limit 4;
\echo Q27 last non-win
select id, played_at at time zone 'America/Edmonton' t, result, game_mode, match_type, score_for, score_against, opponent_name from matches where game_title_id=7 and result in ('LOSS','OTL') order by played_at desc limit 3;
\echo Q28 record by season (S1 vs S2) nhl27, DNF out
select cs.number s, count(*) filter (where result='WIN') w, count(*) filter (where result in ('LOSS','OTL')) l, count(*) filter (where result='DNF') dnf
from matches m join club_seasons cs on cs.game_title_id=m.game_title_id and m.played_at>=cs.starts_at and m.played_at<cs.ends_at where m.game_title_id=7 group by 1 order by 1;
\echo Q29 club streak history nhl26 longest win streak
with g as (select id, played_at, result, row_number() over (order by played_at, id) rn from matches where game_title_id=1 and result<>'DNF'),
b as (select g.*, rn - row_number() over (partition by (result='WIN') order by played_at, id) grp from g)
select count(*) len, min(played_at)::date s, max(played_at)::date e from b where result='WIN' group by grp order by len desc limit 3;
\echo Q30 total nhl27 record DNF out
select count(*) filter (where result='WIN') w, count(*) filter (where result in ('LOSS','OTL')) l, count(*) filter (where result='DNF') dnf from matches where game_title_id=7;
\echo Q31 latest match
select max(played_at at time zone 'America/Edmonton') from matches where game_title_id=7;
\d club_season_rank
\echo Q32 season rank rows
select * from club_season_rank order by game_title_id desc, 1 limit 8;
\echo Q33 club finals attempt1 R4 games: score, roster of members, goalie
select g.game_in_round gir, m.id, m.result, m.score_for sf, m.score_against sa, m.shots_for shf, m.shots_against sha,
 (select string_agg(p.id::text||':'||left(s.position,2)||(case when s.is_goalie then '(G)' else '' end), ' ' order by p.id) from player_match_stats s join players p on p.id=s.player_id where s.match_id=m.id and p.id in (1,2,3,5,6,8,11,13,229,230)) lineup
from club_finals_games g join matches m on m.id=g.match_id where g.game_title_id=7 and g.attempt=1 and g.round in (3,4) order by g.round, g.game_in_round;
\echo Q34 club finals members' totals all attempts (skaters)
select p.id,p.gamertag,count(*) gp,sum(s.goals) g,sum(s.assists) a,sum(s.goals+s.assists) pts, round(sum(s.goals+s.assists)::numeric/count(*),2) ppg
from club_finals_games g join player_match_stats s on s.match_id=g.match_id join players p on p.id=s.player_id
where p.id in (1,2,3,5,6,8,11) and not s.is_goalie and s.position<>'goalie' group by 1,2 order by pts desc;
\echo Q35 club finals goalie rows
select p.id,p.gamertag,count(*) gp, sum(s.saves) sv, sum(s.shots_against) sa from club_finals_games g join player_match_stats s on s.match_id=g.match_id join players p on p.id=s.player_id where s.position='goalie' group by 1,2 order by gp desc;
\echo Q36 goalies nhl27 (all players with goalie rows >=3 games), 6s
select p.id,p.gamertag,count(*) gp, sum(s.saves) sv, sum(s.shots_against) sa, round(sum(s.saves)::numeric/nullif(sum(s.shots_against),0),3) svpct, round(sum(s.goals_against)::numeric/count(*),2) gaa_g,
 sum((m.result='WIN')::int) w, sum((m.result in ('LOSS','OTL'))::int) l, sum((m.result='DNF')::int) dnf, sum((s.goals_against=0 and m.result='WIN')::int) so_ish
from player_match_stats s join matches m on m.id=s.match_id join players p on p.id=s.player_id
where m.game_title_id=7 and m.game_mode='6s' and s.position='goalie' group by 1,2 having count(*)>=3 order by gp desc;
\echo Q37 goalie games by date for Silky and Joey
select p.id, (m.played_at at time zone 'America/Edmonton')::date d, count(*) from player_match_stats s join matches m on m.id=s.match_id join players p on p.id=s.player_id where m.game_title_id=7 and s.position='goalie' and p.id in (2,5,12) group by 1,2 order by 1,2;
\echo Q38 team result by who was in net (6s, nhl27, DNF out)
select case when p.id in (229,230) then 'AI' else p.gamertag end net, count(*) gp, sum((m.result='WIN')::int) w
from player_match_stats s join matches m on m.id=s.match_id join players p on p.id=s.player_id where m.game_title_id=7 and m.game_mode='6s' and s.position='goalie' and m.result<>'DNF' group by 1 order by gp desc;
\echo Q39 players seen with >=8 NHL27 games, not core
select p.id,p.gamertag,p.position,p.is_active,p.pinned_to_roster,p.first_seen_at::date fs,count(*) gp,min(m.played_at)::date first_g,max(m.played_at)::date last_g, sum(s.goals+s.assists) pts
from player_match_stats s join matches m on m.id=s.match_id join players p on p.id=s.player_id
where m.game_title_id=7 and p.id not in (1,2,3,5,6,8,11,229,230) group by 1,2,3,4,5,6 having count(*)>=5 order by gp desc limit 15;
\echo Q40 members last 20 club games played, last-5-nights
select p.id,p.gamertag, count(*) filter (where m.rn<=20) g20 from (select id, row_number() over (order by played_at desc, id desc) rn from matches where game_title_id=7 and result<>'DNF') m join player_match_stats s on s.match_id=m.id join players p on p.id=s.player_id where m.rn<=20 and p.id in (1,2,3,5,6,8,11,13) group by 1,2 order by 1;
\echo Q41 club awards
select a.id,a.kind,a.trophy,a.mode,gt.slug,a.source,(select string_agg(p.gamertag, ',') from club_award_players cap join players p on p.id=cap.player_id where cap.award_id=a.id) winners from club_awards a join game_titles gt on gt.id=a.game_title_id order by gt.release_order desc, a.id;
\echo Q42 per member: last 12 club games they played vs season (6s+3s all types, skater rows)
with ranked as (
 select s.player_id, m.id mid, m.played_at, s.goals+s.assists pts, s.goals g, row_number() over (partition by s.player_id order by m.played_at desc, m.id desc) rn
 from player_match_stats s join matches m on m.id=s.match_id where m.game_title_id=7 and s.position<>'goalie' and s.player_id in (1,2,3,5,6,8) and not s.player_dnf)
select p.gamertag, count(*) filter (where rn<=12) n12, round(avg(pts) filter (where rn<=12),2) ppg12, round(avg(pts),2) ppg_season, sum(g) filter (where rn<=12) g12, round(avg(pts) filter (where rn<=5),2) ppg5, min(played_at) filter (where rn<=12)::date from_d
from ranked r join players p on p.id=r.player_id group by p.gamertag order by 1;
\echo Q43 scoreless streaks now (games since last point, skater rows)
with x as (select s.player_id, m.played_at, m.id, s.goals+s.assists pts, s.goals g, row_number() over (partition by s.player_id order by m.played_at desc, m.id desc) rn from player_match_stats s join matches m on m.id=s.match_id where m.game_title_id=7 and s.position<>'goalie' and s.player_id in (1,2,3,5,6,8) and not s.player_dnf)
select p.gamertag, coalesce((select min(rn)-1 from x y where y.player_id=p.id and y.pts>0),0) games_since_point, coalesce((select min(rn)-1 from x y where y.player_id=p.id and y.g>0),0) games_since_goal, (select count(*) from x y where y.player_id=p.id) from players p where p.id in (1,2,3,5,6,8) order by 1;
\echo Q44 point streak (consecutive games with a point) current
with x as (select s.player_id, row_number() over (partition by s.player_id order by m.played_at desc, m.id desc) rn, s.goals+s.assists pts, s.goals g from player_match_stats s join matches m on m.id=s.match_id where m.game_title_id=7 and s.position<>'goalie' and s.player_id in (1,2,3,5,6,8) and not s.player_dnf)
select p.gamertag, (select min(rn)-1 from x y where y.player_id=p.id and y.pts=0) pt_streak, (select min(rn)-1 from x y where y.player_id=p.id and y.g=0) goal_streak from players p where p.id in (1,2,3,5,6,8) order by 1;
\echo Q45 longest point streaks per member (title, consecutive games played with >=1 point, DNF rows excluded)
with x as (
 select m.game_title_id t, s.player_id, m.played_at, m.id, (s.goals+s.assists>0) hit, row_number() over (partition by m.game_title_id, s.player_id order by m.played_at, m.id) rn
 from player_match_stats s join matches m on m.id=s.match_id where m.game_title_id in (1,7) and s.position<>'goalie' and s.player_id in (1,2,3,5,6,8) and not s.player_dnf),
y as (select *, rn - row_number() over (partition by t, player_id, hit order by played_at, id) grp from x where hit)
select t, p.gamertag, count(*) len, min(played_at)::date s, max(played_at)::date e from y join players p on p.id=y.player_id group by t, p.gamertag, grp having count(*)>=11 order by len desc limit 10;
\echo Q46 Erb by position by week since 11-15, games
select date_trunc('week', m.played_at at time zone 'America/Edmonton')::date wk, s.position, count(*) gp, sum(s.goals+s.assists) pts from player_match_stats s join matches m on m.id=s.match_id where m.game_title_id=7 and s.player_id=1 and m.played_at>='2026-11-01' group by 1,2 order by 1,2;
\echo Q47 team win pct by Erb position, DNF out, 6s
select s.position, count(*) gp, sum((m.result='WIN')::int) w, round(100.0*sum((m.result='WIN')::int)/count(*),1) winpct from player_match_stats s join matches m on m.id=s.match_id where m.game_title_id=7 and m.game_mode='6s' and s.player_id=1 and m.result<>'DNF' group by 1 order by 2 desc;
\echo Q48 point streaks NHL27 >=15, local dates, current flag
with x as (
 select s.player_id, m.played_at, m.id, (s.goals+s.assists>0) hit, row_number() over (partition by s.player_id order by m.played_at, m.id) rn, max(m.id) over (partition by s.player_id) lastid
 from player_match_stats s join matches m on m.id=s.match_id where m.game_title_id=7 and s.position<>'goalie' and s.player_id in (1,2,3,5,6,8) and not s.player_dnf),
y as (select *, rn - row_number() over (partition by player_id, hit order by played_at, id) grp from x where hit)
select p.gamertag, count(*) len, min(played_at at time zone 'America/Edmonton')::date s, max(played_at at time zone 'America/Edmonton')::date e, max(y.id)=max(lastid) is_current from y join players p on p.id=y.player_id group by p.gamertag, y.player_id, grp having count(*)>=11 order by len desc limit 12;
\echo Q49 last 14 Erb games
select m.id, (m.played_at at time zone 'America/Edmonton') t, s.position, s.goals, s.assists, s.player_dnf from player_match_stats s join matches m on m.id=s.match_id where m.game_title_id=7 and s.player_id=1 order by m.played_at desc, m.id desc limit 14;
\echo Q50 payroll: approved deals sum, count (real+AI)
select count(*) deals, sum(cap_hit) total, sum(cap_hit) filter (where is_ai) ai_total from player_contracts where status='approved';
\echo Q51 Stick Menace goals by opponent nhl27 (>=3 games)
select m.opponent_name, count(*) gp, sum(s.goals) g, sum(s.assists) a, sum(s.goals+s.assists) pts from player_match_stats s join matches m on m.id=s.match_id where m.game_title_id=7 and s.player_id=3 and s.position<>'goalie' and not s.player_dnf group by 1 having count(*)>=3 order by pts desc limit 8;
\echo Q52 Stick Menace biggest games nhl27
select m.id, (m.played_at at time zone 'America/Edmonton')::date d, s.goals, s.assists, m.game_mode, m.result from player_match_stats s join matches m on m.id=s.match_id where m.game_title_id=7 and s.player_id=3 and s.goals>=4 order by s.goals desc, m.played_at desc limit 6;
\echo Q53 Stick Menace 6s by month
select to_char(m.played_at at time zone 'America/Edmonton','YYYY-MM') mo, count(*) gp, sum(s.goals) g, sum(s.goals+s.assists) pts, round(avg(s.goals+s.assists),2) ppg from player_match_stats s join matches m on m.id=s.match_id where m.game_title_id=7 and m.game_mode='6s' and s.player_id=3 and s.position<>'goalie' and not s.player_dnf group by 1 order by 1;
\echo Q55 Beev last 14 games
select m.id, (m.played_at at time zone 'America/Edmonton') t, s.position, s.goals, s.assists, s.hits, s.takeaways, m.result from player_match_stats s join matches m on m.id=s.match_id where m.game_title_id=7 and s.player_id=8 order by m.played_at desc, m.id desc limit 14;
\echo Q56 Beev by position by month 6s
select to_char(m.played_at at time zone 'America/Edmonton','YYYY-MM') mo, s.position, count(*) gp, sum(s.goals+s.assists) pts from player_match_stats s join matches m on m.id=s.match_id where m.game_title_id=7 and m.game_mode='6s' and s.player_id=8 and not s.player_dnf group by 1,2 order by 1,2;
\echo Q57 Beev attendance of last 40 club games (non-DNF)
select count(*) filter (where s.player_id is not null) played, count(*) total from (select id from matches where game_title_id=7 and result<>'DNF' order by played_at desc limit 40) mm left join player_match_stats s on s.match_id=mm.id and s.player_id=8;
\echo Q58 Beev goal-less games since
select max(m.played_at at time zone 'America/Edmonton') from player_match_stats s join matches m on m.id=s.match_id where m.game_title_id=7 and s.player_id=8 and s.goals>0;
\echo Q54 EA member rows nhl27
select p.id,p.gamertag, e.game_title_id from ea_member_season_stats e join players p on p.id=e.player_id where e.game_title_id=7 and p.id in (1,2,3,5,6,8,11,13) group by 1,2,3 order by 1;
\echo Q59 streak window 3481-3496 vs rest of nhl27 6s: GF, GA, shots, AI sv%
with w as (select m.*, (m.id between 3481 and 3496 and m.result<>'DNF') in_streak from matches m where m.game_title_id=7 and m.game_mode='6s' and m.result<>'DNF')
select in_streak, count(*) gp, round(avg(score_for),2) gf, round(avg(score_against),2) ga, round(avg(shots_for),1) sf, round(avg(shots_against),1) sa,
 round(1 - sum(score_against)::numeric/nullif(sum(shots_against),0),3) team_svpct, round(100.0*sum((result='WIN')::int)/count(*),1) winpct
from w group by in_streak order by in_streak desc;
\echo Q60 DNF games in window 3481..3497
select id, result, game_mode, (played_at at time zone 'America/Edmonton') t, score_for, score_against from matches where game_title_id=7 and id between 3481 and 3497 and result='DNF';
\echo Q61 close wins in streak (1-goal), count and OT
select count(*) filter (where score_for-score_against=1) one_goal, count(*) filter (where score_for-score_against>=3) big, count(*) n, sum(score_for) gf, sum(score_against) ga from matches where game_title_id=7 and id between 3481 and 3496 and result='WIN';
\echo Q62 streak modes/types in window
select game_mode, match_type, count(*) from matches where game_title_id=7 and id between 3481 and 3496 and result<>'DNF' group by 1,2;
\echo Q63 catman1170 games
select m.id,(m.played_at at time zone 'America/Edmonton') t, s.position, s.goals, s.assists, s.player_dnf, m.result, m.game_mode from player_match_stats s join matches m on m.id=s.match_id where s.player_id=272 order by m.played_at;
\echo Q64 guests count nhl27: players not in core with >=1 game, by number
select count(distinct s.player_id) guests, count(*) rows from player_match_stats s join matches m on m.id=s.match_id where m.game_title_id=7 and s.player_id not in (1,2,3,5,6,8,11,13,229,230);
\echo Q65 members with discord id/claims (counts only)
select count(*) filter (where discord_user_id is not null) manual_ids, count(*) from players where id in (1,2,3,5,6,8,11,13);
\echo Q66 who is in the lineup on Monday 12-07 games (positions)
select m.id, string_agg(p.id::text||':'||left(s.position,2), ' ' order by p.id) from player_match_stats s join matches m on m.id=s.match_id join players p on p.id=s.player_id where m.id between 3490 and 3497 group by m.id order by m.id;
\echo Q67 team win pct with / without each member, NHL27 6s, DNF out
with g as (select id, result from matches where game_title_id=7 and game_mode='6s' and result<>'DNF'),
t as (select p.id pid, p.gamertag from players p where p.id in (1,2,3,5,6,8,11))
select t.gamertag,
 count(*) filter (where exists (select 1 from player_match_stats s where s.match_id=g.id and s.player_id=t.pid)) with_gp,
 round(100.0*count(*) filter (where g.result='WIN' and exists (select 1 from player_match_stats s where s.match_id=g.id and s.player_id=t.pid))/nullif(count(*) filter (where exists (select 1 from player_match_stats s where s.match_id=g.id and s.player_id=t.pid)),0),1) with_pct,
 count(*) filter (where not exists (select 1 from player_match_stats s where s.match_id=g.id and s.player_id=t.pid)) without_gp,
 round(100.0*count(*) filter (where g.result='WIN' and not exists (select 1 from player_match_stats s where s.match_id=g.id and s.player_id=t.pid))/nullif(count(*) filter (where not exists (select 1 from player_match_stats s where s.match_id=g.id and s.player_id=t.pid)),0),1) without_pct
from g cross join t group by t.gamertag order by 1;
\echo Q68 AI goalie vs home/away
select p.gamertag, m.bgm_was_home, count(*) from player_match_stats s join matches m on m.id=s.match_id join players p on p.id=s.player_id where p.id in (229,230) and m.game_title_id=7 group by 1,2 order by 1,2;
\echo Q69 AI goalies in club finals sv%
select p.gamertag, count(*) gp, sum(s.saves) sv, sum(s.shots_against) sa, round(sum(s.saves)::numeric/sum(s.shots_against),3) svp from club_finals_games g join player_match_stats s on s.match_id=g.match_id join players p on p.id=s.player_id where p.id in (229,230) group by 1;
\echo Q70 AI goalies regular (non-finals) sv% 6s
select p.gamertag, count(*) gp, round(sum(s.saves)::numeric/sum(s.shots_against),3) svp from player_match_stats s join matches m on m.id=s.match_id join players p on p.id=s.player_id where p.id in (229,230) and m.game_title_id=7 and m.game_mode='6s' and m.id not in (select match_id from club_finals_games) group by 1;
\echo Q71 AI goalies shutouts-ish 6s: games with 0 GA (any result non-DNF)
select p.gamertag, count(*) filter (where s.goals_against=0) shutouts, count(*) gp from player_match_stats s join matches m on m.id=s.match_id join players p on p.id=s.player_id where p.id in (229,230) and m.game_title_id=7 and m.game_mode='6s' and m.result<>'DNF' group by 1;
\echo Q72 3s vs 6s record per title (DNF out)
select gt.slug, m.game_mode, count(*) filter (where result='WIN') w, count(*) filter (where result in ('LOSS','OTL')) l, count(*) filter (where result='DNF') dnf, round(100.0*count(*) filter (where result='WIN')/nullif(count(*) filter (where result<>'DNF'),0),1) winpct, round(avg(score_for) filter (where result<>'DNF'),2) gf, round(avg(score_against) filter (where result<>'DNF'),2) ga
from matches m join game_titles gt on gt.id=m.game_title_id where m.game_title_id in (1,7) group by 1,2 order by 1,2;
\echo Q73 last 3s games
select id,(played_at at time zone 'America/Edmonton') t, match_type, result, score_for, score_against from matches where game_title_id=7 and game_mode='3s' order by played_at desc limit 5;
\echo Q74 3s nhl27 points per member (skater, DNF rows out)
select p.gamertag, count(*) gp, sum(s.goals) g, sum(s.goals+s.assists) pts, round(avg(s.goals+s.assists),2) ppg from player_match_stats s join matches m on m.id=s.match_id join players p on p.id=s.player_id where m.game_title_id=7 and m.game_mode='3s' and s.position<>'goalie' and not s.player_dnf and p.id in (1,2,3,5,6,8,11) group by 1 order by ppg desc;
\echo Q75 3s share of games by title
select m.game_title_id, count(*) filter (where game_mode='3s') n3, count(*) n, round(100.0*count(*) filter (where game_mode='3s')/count(*),1) pct3 from matches m where game_title_id in (1,7) group by 1;
\echo Q76 FO goals kind/status for members (no spec text)
select g.id,p.gamertag,g.setter,g.kind,g.status,g.club_season_id,g.proposed_at::date from front_office_goals g join players p on p.id=g.player_id order by g.id;
\echo Q77 FO goal specs
select g.id,p.gamertag,g.spec,g.result,g.from_at::date from front_office_goals g join players p on p.id=g.player_id order by g.id;
\echo Q78 raz absence/return facts: Raz games by week since 10-01
select date_trunc('week', m.played_at at time zone 'America/Edmonton')::date wk, count(*) gp, sum(s.goals) g, sum(s.goals+s.assists) pts from player_match_stats s join matches m on m.id=s.match_id where m.game_title_id=7 and s.player_id=6 and m.played_at>='2026-10-01' group by 1 order by 1;
\echo Q79 Raz 6s: games, goals, ppg, goals/game, vs club regular rows; position
select s.position, count(*) gp, sum(s.goals) g, round(avg(s.goals),2) gpg, round(avg(s.goals+s.assists),2) ppg from player_match_stats s join matches m on m.id=s.match_id where m.game_title_id=7 and m.game_mode='6s' and s.player_id in (6) and not s.player_dnf group by 1;
\echo Q80 goals per game, 6s, skaters, DNF out, NHL27
select p.gamertag, count(*) gp, sum(s.goals) g, round(avg(s.goals),2) gpg, round(avg(s.shots),2) spg, round(100.0*sum(s.goals)/nullif(sum(s.shots),0),1) shpct from player_match_stats s join matches m on m.id=s.match_id join players p on p.id=s.player_id where m.game_title_id=7 and m.game_mode='6s' and s.position<>'goalie' and not s.player_dnf and p.id in (1,2,3,5,6,8,11) group by 1 order by gpg desc;
\echo Q81 Erb LW games date span NHL27 6s
select min(m.played_at at time zone 'America/Edmonton')::date a, max(m.played_at at time zone 'America/Edmonton')::date b, count(*) from player_match_stats s join matches m on m.id=s.match_id where m.game_title_id=7 and m.game_mode='6s' and s.player_id=1 and s.position='leftWing';
\echo Q82 Erb by position NHL26 6s
select s.position, count(*) gp, round(avg(s.goals+s.assists),2) ppg from player_match_stats s join matches m on m.id=s.match_id where m.game_title_id=1 and m.game_mode='6s' and s.player_id=1 and not s.player_dnf group by 1 order by 2 desc;
\echo Q83 D-men NHL27 6s ppg ex-DNF
select p.gamertag, count(*) gp, round(avg(s.goals+s.assists),2) ppg, round(avg(s.hits),2) hits, round(avg(s.takeaways),2) tk, round(avg(s.blocked_shots),2) blk from player_match_stats s join matches m on m.id=s.match_id join players p on p.id=s.player_id where m.game_title_id=7 and m.game_mode='6s' and s.position='defenseMen' and not s.player_dnf and p.id in (1,2,5,8,11) group by 1 order by ppg desc;
\echo Q84 Erb contract / FO standing offer? (no snapshot) just negotiation state for each member talk
select n.player_id, n.state, n.origin, n.sheet_version, n.rounds_used from front_office_negotiations n where n.state<>'cancelled';
\echo Q85 position ppg NHL27 6s ex-DNF: Erb(1), Beev(8)
select s.player_id, s.position, count(*) gp, sum(s.goals+s.assists) pts, round(avg(s.goals+s.assists),2) ppg from player_match_stats s join matches m on m.id=s.match_id where m.game_title_id=7 and m.game_mode='6s' and s.player_id in (1,8) and not s.player_dnf and s.position<>'goalie' group by 1,2 having count(*)>=5 order by 1,3 desc;
\echo Q86 Beev RW vs D by period: Nov RW; Dec D (6s ex DNF)
select s.position, min(m.played_at at time zone 'America/Edmonton')::date a, max(m.played_at at time zone 'America/Edmonton')::date b, count(*) gp, sum(s.goals+s.assists) pts, round(avg(s.goals+s.assists),2) ppg from player_match_stats s join matches m on m.id=s.match_id where m.game_title_id=7 and s.player_id=8 and not s.player_dnf and m.played_at>='2026-11-01' and m.game_mode='6s' group by 1 order by 2;
\echo Q87 McBum (13) and Z Wang (11) last games any title
select s.player_id, gt.slug, count(*) gp, max(m.played_at at time zone 'America/Edmonton')::date last_g from player_match_stats s join matches m on m.id=s.match_id join game_titles gt on gt.id=m.game_title_id where s.player_id in (11,13) group by 1,2 order by 1,2;
\echo Q88 sum of cap hits of the 4 expiring (Stick, Beev, Z Wang, McBum), and with 12.85
select sum(cap_hit) from player_contracts where status='approved' and player_id in (3,8,11,13);
\echo Q89 payroll excl expiring four
select sum(cap_hit) from player_contracts where status='approved' and coalesce(player_id,0) not in (3,8,11,13);
```
