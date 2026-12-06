# Mythical cards: how to give them out (options)

- **Date:** 2026-12-05
- **Written by:** a Fable 5.2 agent, for Lead3 and the operator
- **Task:** `docs/tasks/2026-12-05-mythical-cards-brainstorm.md`
- **Status:** options only. No code changed. The live database was read (SELECT only), not written.

## Short answer

A mythic card is **Tier 6 ("Legend")**. Today only the operator gives one, by hand, and there is no
rule for who gets one. Nobody has earned one. The one mythic on live is a test.

I recommend: **one mythic a year, on January 11, for the MVP**, plus a **GM reserve** of one extra
card per NHL title for a club record or a historic game. Start with no code. Section 4 has the exact
rule and three questions for you.

## 1. What exists today

**Mythic is a tier and a theme at the same time.**

- Tiers 1 to 5 come from stats: Prospect, Rookie, Stud, Elite, Franchise. Tier 6 is "Legend"
  (`TIER_LABELS` in `packages/db/src/cards/badge-catalog.ts`).
- Tier 6 has five looks: **Frozen, Cyber, Inferno, Storm, Maximus** (`MYTHIC_THEMES`, same file;
  the art is in `apps/web/src/components/cards/card-themes.ts` and `fx/`).
- Stats stop at Tier 5. "T6 (mythic) is set only by the operator"
  (`docs/superpowers/specs/2026-10-07-player-cards-badges-design.md`, Part 1). The first blueprint
  said the same: "Mythic cards are curated, not automatic" (`docs/specs/cards/blueprint.md`).

**How it is given.** You pick a member, a season and a theme on `/admin/cards`
(`apps/web/src/app/admin/cards/`). A server command does the same (`card-mythic`,
`apps/worker/src/card-mythic-cli.ts`). Both call `awardMythic` in
`packages/db/src/queries/card-mythics.ts`. The card becomes Tier 6, level 10. "Clear" puts the card
back to its stats tier.

**How the other tiers are earned.** One card per NHL title, from NHL 27 on. The worker counts 21
badges from club games. A tier needs 4 badges at the tier's bar (level 5, 12, 20, 29 for Tiers 2 to
5). A card never goes down (`docs/superpowers/specs/2026-10-08-season-cards-design.md`). Since
2026-10-26 only club games count, except dekes, fights and breakaways, which still come from EA's
totals (`loadSeasonTotals`, `card-mythics.ts`).

**Where a mythic shows.**

- Site: the player page, the home carousel, the depth chart. The player can wear only the mythic he
  was given (`isThemeEquippable`, `packages/db/src/cards/card-theme.ts`).
- Discord: one post, "NAME has unlocked the **INFERNO** card!", with the card picture and a ping for
  that player (`apps/discord/src/message.ts`). It posts by itself, soon after the award. A clear
  never posts. Badge posts and card-level posts are off; new-tier posts are on.
- News desk: the writers get the fact "unlocked the INFERNO card"
  (`apps/web/src/lib/news/load-facts.ts`, `build-facts.ts`).

**Who has one (live check, 2026-12-05).** One card: **Utiz23, Cyber, awarded 2026-10-24**. It was
the Discord test (`docs/journal/2026-10.md`: "The mythic is real — the operator clears it on
`/admin/cards`"). It is still there. EA's member totals show 0 games for Utiz23. No stats card is
near Tier 6:

| Player          | NHL 27 card       | Best badge level (of 30) | Club games |
| --------------- | ----------------- | -----------------------: | ---------: |
| Stick Menace    | Stud (T3) level 5 |                       17 |        167 |
| silkyjoker85    | Stud (T3) level 5 |                       18 |        153 |
| HenryTheBobJr   | Stud (T3) level 4 |                       17 |        141 |
| camrazz         | Stud (T3) level 2 |                       16 |         82 |
| Ordinary_Samich | Rookie (T2) lv 10 |                       13 |        100 |
| JoeyFlopfish    | Rookie (T2) lv 7  |                       12 |         60 |
| MrHomiecide     | Rookie (T2) lv 5  |                       11 |         41 |

NHL 27 has 175 club games in 13 weeks. Seven members play. That is the whole pool.

**Loose end for you:** clear the Utiz23 test card on `/admin/cards`. A clear makes no Discord post.

### Five facts that touch every option

1. **A mythic hides the stats tier.** While a card is Tier 6, the worker does not touch its tier or
   level (`packages/db/src/cards/recompute-plan.ts`). The player gets no more tier-ups that season.
2. **A mythic belongs to one season's card.** NHL 28 starts a new card with no mythic. Old cards are
   stored but the site shows only the newest card (season-cards spec, "future UI work"). So a
   mythic leaves the site when the next NHL title starts.
3. **No card before NHL 27.** `card-mythic` refuses `nhl26`. An award for an old season must go on
   the NHL 27 card.
4. **The card cannot say why.** The tables hold the theme and the date, not a reason
   (`packages/db/src/schema/player-card-progression.ts`). A reason line needs a small schema change.
5. **AI goalies.** Lehmann and Wagner have ordinary stats cards on their own ladder
   (`AI_GOALIE_LADDERS`). The admin page offers only real members, so use the page. The server
   command accepts any gamertag, also an AI goalie or a guest.

## 2. What other games do

This part is from general knowledge and from our own research file
(`docs/research/card-progression-deep-research-round-1.md`). I did not check live sources today.

| Where                        | How the rarest thing is given                                                                                  | What we can use                                         |
| ---------------------------- | -------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------- |
| EA FC Ultimate Team, NHL HUT | **Team of the Year**, once a year in January. EA makes a short list from the season; the players vote.         | One yearly moment. Stats make the list, people choose.  |
| EA FC, HUT                   | **Team of the Season**: the best of one season, at its end. **Team of the Week**: the best of one week.        | Season-end is good. Weekly is too often for 7 players.  |
| EA FC, HUT                   | **Icons**: retired greats. EA picks them. Nobody earns one by play.                                            | A "legend" is chosen for a career, not for one hot run. |
| Sports cards (Topps, UD)     | **1 of 1** and numbered cards ("7/10"). The number is printed on the card.                                     | Print the count and the reason on the card.             |
| Rocket League                | A rarity ladder up to "Black Market", and **season rewards** tied to the rank you reached. Nobody can buy one. | Earned, dated, never for sale. We have this already.    |
| Fortnite                     | **Mythic** is the top colour. A mythic weapon is often one per match; you take it from the holder.             | A card that only one player holds, and that can move.   |
| Steam, Xbox, PlayStation     | The system **measures** rarity: "3.1% of players have this". Under 5 to 10% is called rare.                    | Show "1 of 7 members". Rarity as a fact, not a claim.   |
| Destiny                      | A title stays for ever; a seasonal mark on it must be earned again each season.                                | Keep the honour for ever; let the shine be seasonal.    |
| Real hockey                  | Conn Smythe and Hart (votes). Retired numbers and the Hall of Fame (a committee, years later).                 | Votes for a season. A slow, chosen honour for a career. |

Our research file says the same for a club this small: Tier 6 by hand, "0 active Tier 6 most of the
time", and a mythic must stand out by curation and a written reason, not by more glow. It also
warns against timers, packs and anything that pushes people to grind.

**What fits a club of 7 to 20 friends:** a count you can see (1 a year), a reason on the card, one
yearly ritual, and a human choice at the end. **What does not fit:** weekly cards, percent ladders
(the top 15% of 7 players is 1 player), and luck.

## 3. Options

"Now" means the live data on 2026-12-05. Effort: S = hours, M = days, L = a week or more.

### A. GM's pick, with a cap and a reason (today's way, tidied)

- **Rule:** the GM gives at most 1 mythic per NHL title, and writes one sentence why.
- **Who gets one now:** nobody, until you pick. Today's only card is the test.
- **Rarity:** as rare as you keep it. At most 1 a year by the rule.
- **Shown:** as today (site card, Discord post with ping, news fact). The reason goes in the news
  post or a GM note until the card can show it.
- **Unfair or gamed:** nobody can game it. But you are the GM and also a top player. If you pick
  yourself it looks bad. If you never do, you are the one player who cannot get one. Teammates can
  feel it is favouritism, because there is no rule to point at.
- **Effort:** none for the rule. M for a reason line on the card (schema, admin form, card back).
- **Data:** none.

### B. Award winners on January 11

- **Rule:** each yearly trophy winner gets a mythic on awards day. Small form: the MVP only.
- **Who gets one now:** the last trophies on the site are NHL 25, all by team vote: MVP **Stick
  Menace**, Defense **HenryTheBobJr**, Rookie **Ordinary_Samich** (`club_awards`, shown by
  `packages/db/src/queries/club-awards.ts`). NHL 26 trophies are not entered yet.
- **Rarity:** MVP only = 1 a year. The four MVPs so far are 3 players (JoeyFlopfish twice,
  silkyjoker85, Stick Menace). All three trophies = 3 a year for 7 players. Then most regulars have
  one in two years, and it is not rare.
- **Shown:** as today, on the day. The trophy case on the player page already shows the trophy. Each
  trophy can own a theme (for example MVP = Maximus) so the look says what it is for.
- **Unfair or gamed:** MVP goes to scorers. A defender or a goalie gets one only through his own
  trophy. No new way to game it: the trophies exist already.
- **Effort:** S. You enter the trophies, then award on `/admin/cards`. No code.
- **Data:** the trophy winners. All there.

### C. Team vote: one "Legend" a year

- **Rule:** once a year each member votes for one teammate, not himself; the winner gets the mythic.
- **Who gets one now:** nobody until the vote. The club voted for the NHL 25 trophies, so a vote is
  normal here.
- **Rarity:** 1 a year. Add "a past Legend cannot win again for 2 years" or the same player can win
  each year.
- **Shown:** as today. The news desk can report the count ("5 of 7 votes").
- **Unfair or gamed:** it is a popularity vote. Seven voters tie easily and two friends can decide
  it. A public vote can hurt; a secret vote needs somebody to count, and that is you.
- **Effort:** S with a Discord poll and a hand award. M to L for voting on the site.
- **Data:** none.

### D. Stat bar (automatic)

- **Rule:** a card that reaches a fixed bar becomes mythic by itself. Example: Franchise (Tier 5)
  and three badges at level 30.
- **Who gets one now:** nobody. The best card is Stud level 5 and the best badge is level 18 of 30.
  My guess for the end of NHL 27 is 0 to 2 players. The season runs behind the spec's pace table,
  probably because only club games count since 2026-10-26.
- **Rarity:** the bar decides, and it is hard to set. Too low: the four regulars all get one each
  year. Too high: nobody ever does.
- **Shown:** as today, at the moment the bar is passed. That can be 2 a.m. on a Tuesday.
- **Unfair or gamed:** it pays for games played. The members who play most win; a part-timer
  never can. People can pad stats in 3v3 against weak clubs. Dekes, fights and breakaways still
  count drop-in games. And it makes mythic "Tier 5 with more glow", which the blueprint warns
  against.
- **Effort:** M. Tier 6 is hand-only by design. The worker, the never-downgrade rule and the tests
  must change, and somebody must still choose the theme.
- **Data:** the badge levels. All there.

### E. Record card (one of one)

- **Rule:** each named club record has one mythic; the record holder wears it; if the record
  falls, the card moves.
- **Who gets one now:** most goals in a game: **silkyjoker85, 7** (NHL 26, 3v3, 2026-05-22). Most
  points in a game: **silkyjoker85, 10** (same night). Best 6v6 game: **Stick Menace, 6 goals and 9
  points** (NHL 27, 2026-11-29). These come from the stored games only (NHL 26 and NHL 27). Season
  records: the news desk already tracks the best goals, assists and points season
  (`apps/web/src/lib/news/records.ts`). The best old seasons are about 1,400 to 1,500 points
  (JoeyFlopfish, NHL 24 6v6: 1,471). Stick Menace's NHL 27 pace is about 1,200 (335 points in 13
  of 48 weeks).
- **Rarity:** fixed by the list. Five records = at most five cards, for ever. A true "1 of 1".
- **Shown:** the card moves in public, which is a story for the news desk. It needs the reason on
  the card ("Most goals in a game: 7") or it makes no sense.
- **Unfair or gamed:** old season totals probably include drop-in games (a guess; checked for NHL
  27 only). NHL 27 cards count club games only. So an old season record may never fall. A
  single-game record can come from one blowout in 3v3. One player can hold several cards. Taking a
  card away is new: today a card never goes down.
- **Effort:** M. A single-game record query, the reason line, and the move (clear plus award).
- **Data:** per-game stats exist for NHL 26 and NHL 27 only. Older seasons have totals only.

### F. Season crowns (top 1 at the end of the season)

- **Rule:** when an NHL title ends, the leader of each named category gets a mythic on that
  season's card: for example goals, assists, goalie wins.
- **Who gets one now:** nobody (NHL 27 is not over). Today **Stick Menace** leads goals (160),
  assists (175), points (335) and hat-tricks (15). So the rule needs "one crown per player".
- **Rarity:** the number of categories per year. Three categories = 3 a year, the same problem as
  the three trophies in B.
- **Shown:** on a card that is finished. The site then shows the new NHL 28 card, so almost nobody
  sees the crown unless we build a page for past cards.
- **Unfair or gamed:** it pays for games played, like D. A race in the last week can turn into stat
  padding. With few goalie games, "goalie wins leader" can be a player with 9 games.
- **Effort:** M to L. No job runs when an NHL title ends, and past cards have no page.
- **Data:** season totals. All there.

A weaker form of F is a **travelling card** that the current leader holds all season. I do not
recommend it: the card would move often, each move posts and pings, and Stick Menace would hold it
almost all the time.

### Side by side

| Option          | Cards a year | Who decides  | Can be gamed | Effort | Feels like       |
| --------------- | -----------: | ------------ | ------------ | ------ | ---------------- |
| A GM's pick     |       0 to 1 | the GM       | no           | none   | a gift           |
| B Award winners |       1 or 3 | the trophies | no           | S      | a trophy         |
| C Team vote     |            1 | the team     | by friends   | S      | an election      |
| D Stat bar      |  0 to 4 (\*) | the numbers  | yes          | M      | Tier 5 plus      |
| E Record card   | 0, then rare | the numbers  | a little     | M      | a title belt     |
| F Season crowns |       1 to 3 | the numbers  | yes          | M to L | a scoring trophy |

(\*) a guess; it depends on the bar.

## 4. Recommendation

**B (MVP only) as the main rule, and A as a small reserve. Not D.**

Why: the club already has awards day and already votes. One mythic a year for 7 players is rare and
everybody understands it. It needs no code, so you can try it on 2027-01-11 and change it after. The
stat bar (D) is the most work and gives the least: it makes the mythic a reward for hours played.
The record card (E) is the best idea for later, when a card can show a reason.

**The exact rule:**

1. **The Legend card.** On January 11 each year, the MVP gets a mythic on his current card. He picks
   one of the five themes. One per year. It is not cleared while that season runs.
2. **The GM reserve.** The GM may give one more mythic per NHL title, only for a club record or a
   historic game, with one written sentence why. Never to himself. If the GM is the one who did it,
   the team decides in Discord.
3. **Never:** AI goalies, guests, or a second mythic on a card that has one. Award on `/admin/cards`
   only.
4. **Say it once in Discord before the first award**, so the first card is not a surprise. The
   award itself posts and pings by itself, and it cannot be unsent.

**Later, in this order, if you like the result:** the reason and "1 of 1" on the card back (M); the
record card (E) with that reason line (M); a page for past seasons' cards so an old mythic stays
visible (M to L).

**Three questions only you can answer:**

1. **What do the January 11 awards cover?** NHL 26, or the calendar year 2026? And is the MVP the
   right winner for the mythic, or do you want a separate "Legend" vote (option C)?
2. **For ever, or one season?** Today a mythic leaves the site when NHL 28 starts. Is that right
   (the Legend wears it from January to September), or must a mythic follow the player to his new
   cards? The second needs code.
3. **A mythic hides the stats tier.** The MVP's card will show "Legend" and stop its climb to Elite
   and Franchise for the rest of NHL 27. Is that OK, or must the mythic be a look the player wears
   on top of his real tier? The second needs code (M).
