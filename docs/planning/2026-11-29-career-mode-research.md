# Research: sports-game career-mode features for the front office

Status: research notes (2026-11-29), input to the front office design
(`docs/planning/2026-11-29-front-office-characters.md`). Sources: official pages and fetched articles for Madden,
NBA 2K27, NHL 25 and FM24; community guides or search snippets for FM press conferences and agents, OOTP and EHM
(softer). Not opened (HTTP 403): EA FC 27 deep dive, Axios Madden 27, F1 Manager mentality, Sortitoutsi.

## Ranked shortlist for this club (best first)

| #   | Idea                                   | How it works here                                                                                                                                                       | From             | Size         |
| --- | -------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------- | ------------ |
| 1   | Promise ledger                         | Every promise a front-office bot makes ("more minutes", "extension at season end") is stored with a deadline and shown publicly; a hit target means Ray owes the payoff | FM, NBA 2K       | medium       |
| 2   | GM Trust meter                         | One public number (start 50); kept promises and re-signs raise it, broken ones lower it; low trust = players ask more                                                   | NBA 2K27         | small        |
| 3   | Non-cash asks                          | A player can ask for a role, a linemate, a rival off his line, a no-trade, a loyalty pledge instead of money                                                            | NBA 2K27, Madden | medium       |
| 4   | Motivations per player                 | 2–3 tags (money, winning, role, loyalty, spotlight) shape what Sully pushes for                                                                                         | Madden, FHM      | small–medium |
| 5   | Patience + interest meters             | Patience strikes plus an interest bar that rises as moves land; both shown in the thread                                                                                | Madden, NHL 25   | small        |
| 6   | Mood with visible reasons              | "Why he is unhappy" as 3–5 named factors (role, minutes, promises, results, media)                                                                                      | FM, FC, FHM      | medium       |
| 7   | Curveball moment                       | One twist per round: a leak, an injury, a teammate vouching                                                                                                             | Madden           | small        |
| 8   | Leaks and news ticker                  | Talks and walk-outs leak to the reporters; the leak moves mood                                                                                                          | Madden 27, FM    | medium       |
| 9   | Feuds with cause tags                  | Each feud stores who started it, an event log, severity and a decay timer                                                                                               | FM               | small        |
| 10  | Targets tied to promises               | A deal target ("15 points by the break") shown on the site; an injury excuses a miss                                                                                    | FM               | medium       |
| 11  | Owner confidence in Ray                | Hal scores Ray on cap health, results and deal fairness; low confidence = earlier sign-off                                                                              | FM, OOTP         | small–medium |
| 12  | Friendships and rivalries from history | Pairs from real data (linemates, games together); duos get news angles                                                                                                  | NBA 2K27         | medium       |
| 13  | Bonus clauses with odds                | Incentives (likely / unlikely) that count against the cap only if hit                                                                                                   | NBA 2K27         | medium–large |
| 14  | Role vs reality                        | Bunk states each player's expected role; mood reacts to real deployment                                                                                                 | FM, FC, FHM      | medium       |
| 15  | Proactive check-ins                    | Bunk or Ray call one player a week with a short goal chat; cooldown after a refusal                                                                                     | NHL 25           | small        |

## Avoid

- Hidden morale that causes random moves (FC and NHL players turn it off).
- Morale that changes play results (we cannot change EA results; it invites blame).
- Too many meters (FM dynamics, OOTP hidden chemistry): keep 3–4 visible numbers.
- Harsh punishment for one broken promise: warn first (FM tolerates one).
- Long press-conference tone puzzles (FM): one question per scrum.
- Owner goals that fight a sound plan (OOTP): Hal's asks few and clear.
- Real-time offer wars with rival clubs (NHL 25): no rival clubs; pressures players to log in.
- Multi-year legacy and family systems (NBA 2K27): does not fit a two-month season.
- Brand and endorsement grinds (NBA 2K VC): a currency chase with no value here.

## Per-game notes (with sources)

- **Football Manager:** tracked promises tolerated by clout; individual targets tied to promises with 3 severity
  levels and injury excuses; dynamics (influencers, social groups); happiness by named factors; journalists form
  opinions, criticising a key player tanks morale; agents open with demands, loyalty bonus forfeited on a transfer
  request. thesixthaxis.com/2025/05/31/relationships-through-the-lens-of-football-manager-2024/,
  footballmanager.com/features/individual-player-targets-and-interaction-logic, footballmanager.com/node/722,
  community.sports-interactive.com/manual/football-manager-2021/your-squad-team-report-and-dynamics-r766,
  gamepressure.com/football-manager-2022/negotiating-contracts/zff1ce
- **NBA 2K27 MyNBA:** GM Trust (start 50); stars' non-cash demands; friendships, rivalries, "Dynamic Duo" and
  "Big 3"; bonus clauses labelled guaranteed / likely / unlikely. hoopsgamers.com/nba-2k27-mynba-new-legacy-mode-gm-trust-team-dynamics-more,
  nba.2k.com/2k27/features/mynba/
- **Madden 27:** Persona Engine; patience and interest meters; curveballs; 3 motivations per player; Face of the
  Franchise media answers; news ticker and breaking news. ea.com/games/madden-nfl/madden-nfl-27/features/m27-franchise,
  destructoid.com/all-player-tags-and-motivations-in-madden-26-franchise-mode/
- **EA NHL 25 Franchise:** contract interest and organisation interest bars; promises lift interest; length first;
  charm at the start; proactive conversations with objectives and cooldowns; forums call morale weak.
  ea.com/games/nhl/nhl-25/news/franchise-blog
- **EA FC career:** morale from playing time vs role, wages, length, press answers, with visible reasons; board
  objectives; forums call morale erratic. ea.com/news/pitch-notes-fifa-20-career-mode-deep-dive
- **MLB The Show:** a player must be 50% motivated before an offer (thin sourcing).
- **OOTP:** owner goals by owner personality; partly hidden chemistry (forum).
- **FHM7 / ZenGM:** happiness with recent events that linger; captaincy and roles matter; talks break off when
  frustrated; mood with named components; rookie "eager to sign" bonus. magicgameworld.com/?p=125489,
  zengm.com/blog/tag/player-mood
- **F1 Manager / Motorsport Manager:** a happy driver is more patient; sponsor money vs happiness; 1–3 offer chances
  by patience (search snippet).
