# Guide: real NHL media blowups as patterns for the bots

Written 2026-12-04 from the operator's examples. **Real names stay in this file only:** no bot prompt may name a
real person (house rule). The bots use the _patterns_, played by our cast and our players.

## The four examples

1. **The hostile introduction (John Chayka, Maple Leafs GM, May 4, 2026).** At the introductory press conference a
   columnist (Steve Simmons) said his sources called the new GM a "con artist, liar and salesman" and asked the club
   president (Keith Pelley) how he reached a different view so fast; he said he had asked 20 people and one supported
   the hire. The president paused, then repeated one stock line ("deep due diligence") and said he had no issue with
   the past. Reaction split: some said the question was fair, others too harsh for an introduction.
2. **The "pissy" scrum (Leon Draisaitl, Oilers, Jan 18, 2022).** During a losing streak, a veteran beat writer (Jim
   Matheson) asked what the team must improve and got a short answer; he asked "why are you so pissy?"; the star:
   "I'm not, I'm just answering… I gave you an answer," and earlier "You know everything." Fans split on who was right;
   the star later snapped at a reporter again after a loss.
3. **Kessel and the press (Phil Kessel, Maple Leafs, 2013–2015).** After a 6–2 loss he refused to talk and told a
   reporter "Get away from me", then days later half-apologised: "I think you have the responsibility to talk… Maybe I
   need to do more, but not every day. My answers aren't always that great." He called a reporter "such an idiot" in
   another interview and ranted about unfair treatment of his captain. A columnist (Simmons) wrote, on a source's word,
   that he visited a hot-dog stand daily; the story was disputed; after winning the Cup, Kessel ate hot dogs out of it.
4. **Tortorella and the beat writer (John Tortorella vs Larry Brooks, Rangers, ~2009–2013).** Rare but big blowups:
   he refused to answer any of the writer's questions; the writer answered with sarcasm; Tortorella: "Have you ever
   fought before?" and "You were probably beat up at the bus stop most of the time." He was fined for telling the
   writer to get out. Years later, after the writer's death, he called him a colleague and spoke warmly of him.

## Similar incidents (same patterns)

- A coach walks out after two questions (Tortorella, 2020; fined $25,000 by the league).
- A coach tells a reporter "I'm not answering any of your questions" over a trade rumour the reporter published
  (Tortorella, Flyers).
- A coach criticises one of his own players in public, then leaves the podium (Sheldon Keefe).
- A coach is "disappointed" and "disgusted" with his team and walks out in under a minute (Rick Bowness, Jets).
- A coach snaps at a question about the record against good teams and walks out (Gerard Gallant, Golden Knights).
- A coach snaps at a question and storms out before a game (Martin St. Louis).
- A coach gets "feisty" with the local press (Craig Berube, Maple Leafs, 2025).

## Patterns to cultivate (and where they live in our tasks)

| Pattern                       | What it looks like here                                                                                                                                            | Task                                       |
| ----------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------ |
| Hostile introduction          | At a signing or the deadline roundup, a reporter quotes "sources" (made up, labelled as sources) against a deal; Ray or Hal repeats one stock line and stays calm. | media scenes                               |
| Curt star vs veteran reporter | A player gives one-word answers; a reporter calls it out ("why so short tonight?"); the player can push back; a feud may start.                                    | media scenes, argument mode, relationships |
| Refusal and half-apology      | A player refuses the scrum or snaps "get away"; later he can half-apologise; the press remembers.                                                                  | conduct ladder (step 1–2), memory          |
| The dubious column            | A reporter prints a rumour on a source's word (a rumour, labelled); the player can deny, mock it or troll back; the reporter may double down.                      | media scenes (rumours)                     |
| Refuses one reporter          | Bunk or a player says "I'm not answering your questions" to one reporter after a rumour; the reporter writes about the snub.                                       | media scenes, relationships                |
| Insult and fine               | Strong abuse at a reporter: shock, condemnation, a "fine" or "suspension" story from Ray or Hal.                                                                   | conduct ladder (3–5)                       |
| Coach buries his player       | Bunk criticises a slumping player in public; the send-down threat; the player's response.                                                                          | send-down threat                           |
| Disgusted rant and walkout    | After a bad loss Bunk is "disgusted", says three sentences, walks out; reporters write about the walkout.                                                          | media scenes                               |
| Feud that heals               | A long reporter–player feud can soften after a big moment (a win, an apology); warm words years later.                                                             | relationships, memory                      |

## Bots responding to players (operator, 2026-12-04: "This is for bot interaction but potential responses to players as well")

The same patterns apply when a **player** is the one in the scrum, interview, reply thread or contract talk. The bots
may answer a player the way the people in these clips did:

| Player does                         | A bot may respond like                               | Example (our cast)                                                            |
| ----------------------------------- | ---------------------------------------------------- | ----------------------------------------------------------------------------- |
| One-word or dismissive answers      | the veteran writer: call it out                      | Gord: "That's three words for a two-goal night. Why so short tonight?"        |
| Pushes back hard on a fair question | the writer who holds his ground                      | Mercer: "It was a fair question. I'll ask it again."                          |
| Insults a reporter                  | shock, a cold refusal, sarcasm, ending the scrum     | Vale: "Okay. We're done here." (then the conduct ladder)                      |
| Keeps attacking one reporter        | the reporter stops asking him; writes about the snub | Quill: "He didn't want my questions tonight, so here's what the numbers say." |
| Trolls a rumour                     | the columnist doubles down or laughs it off          | Pettibone: "Deny it all you want. My source stands."                          |
| Rude or circular in a contract talk | the GM or coach snaps, then ends it                  | Bunk: "I've heard enough." / Ray: "This conversation is over for today."      |
| Apologises (even half)              | the feud softens, slowly                             | Bergstrom: "Noted. We'll see if it holds."                                    |

Limits that still apply: the front office cast never swears; a bot never repeats a slur or a threat; "Go easy" players
get the calm version; "Leave me out" players are never written about. Everything else follows the additive stance:
fix a bad line after it happens.

## Rules that make these work (from the operator's stance 2026-12-04)

- No silent filtering: ugly or curt messages get a realistic reaction, not silence.
- Rumours and "sources" are allowed and labelled as such; never presented as fact or as a player's own words.
- Press levels stay ("Leave me out" never written about; "Go easy" calm wording).
- Front office cast stays clean of swearing; reporters keep their own voice rules.

## Sources

- John Chayka introduction: NBC Sports https://www.nbcsports.com/nhl/news/john-chayka-faces-harsh-questions-while-being-introduced-as-maple-leafs-gm ;
  SI https://www.si.com/nhl/maple-leafs-called-out-reporter-hiring-con-artist-john-chayka ; TSN
  https://www.tsn.ca/nhl/article/pelley-leafs-jumped-at-opportunity-to-hire-chayka-sundin-tandem-not-concerned-with-gms-arizona-past
- Draisaitl "pissy": CTV https://edmonton.ctvnews.ca/why-are-you-so-pissy-leon-oilers-star-hall-of-fame-reporter-trade-heated-exchange-1.5745080 ;
  SI https://www.si.com/extra-mustard/2022/01/19/leon-draisaitl-jim-matheson-heated-exchange-press-conference-video
- Kessel: theScore https://www.thescore.com/nhl/news/633219 ; NBC https://nhl.nbcsports.com/2014/11/17/kessel-admits-responsibility-to-talk-to-reporters-but-not-every-day/ ;
  Global News https://globalnews.ca/news/1758537/watch-angry-phil-kessel-calls-reporter-an-idiot-during-interview ;
  CBS https://www.cbssports.com/nhl/news/look-phil-kessel-fills-stanley-cup-with-hot-dogs-trolls-toronto-columnist
- Tortorella–Brooks: Forever Blueshirts https://www.foreverblueshirts.com/new-york-rangers-analysis/rangers-rivalry-best-of-larry-brooks-vs-john-tortorella ;
  Sportskeeda https://widgets.sportskeeda.com/us/nhl/news-john-tortorella-condemns-old-clips-run-ins-larry-brooks-going-viral-rangers-beat-writer-s-death ;
  Inquirer https://inquirer.com/flyers/john-tortorella-history-of-media-blowups-suspensions-fines-20220622.html
- Similar: TSN (Tortorella/Flyers) https://www.tsn.ca/nhl/flyers-coach-john-tortorella-lashes-out-at-reporter-about-cutter-gauthier-trade-report-1.2060894 ;
  Hockey Feed (Keefe) https://www.hockeyfeed.com/nhl-news/sheldon-keefe-buries-his-own-player-before-storming-out ;
  Awful Announcing (Bowness) https://awfulannouncing.com/nhl/winnipeg-jets-rick-bowness-press-conference-disgusted.html ;
  NBC (Gallant) https://www.nbcsports.com/nhl/news/vegas-golden-knights-philadelphia-flyers-gerard-gallant-press-conference-angry-mad ;
  Hockey Feed (St. Louis) https://www.hockeyfeed.com/nhl-news/martin-st-louis-snaps-at-reporter-s-question-and-storms-out ;
  Daily Hive (Berube) https://dailyhive.com/toronto/leafs-coach-berube-feisty
