# Bot memory and storylines (design)

Status: **draft for the operator's approval** (2026-11-29). Approach C (hybrid) picked by the operator. Builder check
done; decisions in section 9.
Map of today's system: `docs/planning/2026-11-29-memory-storylines-map.md`.

## 1. Intent and why

The reporter bots (and, later, the front office: GM Ray, Coach Bunk, Capologist Dot, Owner Hal, agent Sully) must
have **the facts, the storylines and the history** at hand every time they talk to or about a player. Today they
remember almost nothing past one night:

- what a player says (scrum, interview) reaches no later writer (Joey's "I moved to defence" is lost);
- a member who did not play cannot be written about (Joey was not named once in three weeks away);
- a storyline is one manual pin, linked to no player, seen by few writers, never aged;
- game posts (about 80% of output) get the least memory (no relationships, no background);
- the only automatic arcs are numeric streaks; nothing detects a Club Finals run or elimination, a contract year, a
  comeback, a position change or a feud.

Success looks like: the bots bring up the right history unprompted, stay consistent over weeks, never invent, and
the operator can see and fix what they "know".

## 2. Goals, non-goals, anti-goals

**Goals**

1. A **journal**: every meaningful event stored, linked to the people it is about, with its source and a trust level.
2. **"He says" claims**: what players say is remembered at once, attributed, checked against data when possible.
3. **Automatic storylines**: many at once, each linked to players or the club, with a lifecycle and an age-out.
4. **Memory cards**: a short, current summary per player (and one for the club) that every writer gets.
5. **Every writer gets memory**: game posts, game/night articles, week features, scrum and interview askers,
   replies, condemnation and signing items, and later the front office.
6. An **admin view** to read and correct all of it.

**Non-goals (now)**: front office characters themselves (they will reuse this); stats or results changes; any
change to EA data or the worker's ingestion; rewriting the scoring or the fact-sheet stats.

**Anti-goals (a failure even if it works)**

- A bot states something as fact that only a player said, or that the data contradicts.
- A bot quotes crude or off-limits words from the journal, or anything about real life, family or health beyond
  what the player chose to say in a press answer.
- Players who chose "Leave me out" show up anywhere; "Go easy" players get hard storylines.
- The same storyline in every post ("N straight" everywhere); memory that crowds out the night's own game.
- A runaway cost, or a context so big that writes fail or slow down.

## 3. Constraints

- Data lives in the existing PostgreSQL; new tables by hand-written, idempotent migrations (journal frozen at 0045;
  next numbers after 0090), applied by the Lead with the operator's OK.
- Writers keep their safety layers: the code fact check (numbers must be on the sheet), the review pass, hard lines,
  press levels. Memory numbers must be checkable the same way.
- AI spend stays inside the news desk's monthly limit ($100); target for this feature: **about $0.05–0.10 a night**.
- Context budgets per writer (today: game post ~14k tokens in, night article ~37k, press writes ~11k).
- Deploys and live-database writes: operator's OK. Verification never uses `.env`.

## 4. Approaches considered (operator picked C)

|       | Approach                                                                                                                         | Trade-off                                                                                     |
| ----- | -------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------- |
| A     | Rule-based only: code writes the journal, fixed detectors find storylines, cards from a template                                 | Cheap, predictable, never invents; only the arcs we program; cards read like a form           |
| B     | AI archivist: a model reads each night and rewrites storylines and cards in prose                                                | Catches subtle arcs, natural cards; $0.10–0.30 a night; can invent or drift; less predictable |
| **C** | **Hybrid: journal and core storylines by rules; AI only extracts claims and polishes cards, with every number from the journal** | Reliable facts, readable cards, ~$0.05–0.10 a night; more to build than A                     |

## 5. Design

### 5.1 The journal

One table of events (name left to the builder, e.g. `news_memory_events`). Each event:

- `kind` (see below), `occurred_at`, `night`, optional `match_id`, `game_title_id`;
- **subjects**: one or more of: a player, the club, a reporter (later: a front-office character);
- `summary`: one plain sentence, no crude words; `data`: structured values (numbers, positions, amounts);
- `source`: `game_data`, `contract`, `relationship`, `club_finals`, `press_answer`, `gm_note`, `gm_admin`, `news_item`;
- `trust`: `fact` (from data or the GM), `claim` (a player said it), `contradicted` (data says otherwise),
  `confirmed` / `rejected` (the GM decided);
- `importance` (1–5) and an optional `expires_at`.

**Who writes events**

| Source                                    | Events (examples)                                                                     | How                                             |
| ----------------------------------------- | ------------------------------------------------------------------------------------- | ----------------------------------------------- |
| Game data (worker results already stored) | milestone, record, standout, position played, long absence started/ended, return game | code, after each ingest cycle or nightly        |
| Club Finals attempts                      | run started, round reached, eliminated, won                                           | code                                            |
| Contracts                                 | signed, shortened, expiring (contract year), expired, override                        | code                                            |
| Relationships                             | feud started/deepened/healed, condemnation incident                                   | code                                            |
| Press answers (scrum, interview, replies) | **claims** ("moved to defence", "on IR")                                              | one small model call per usable answer (~$0.01) |
| GM                                        | notes, confirm/reject a claim, add an event, add a storyline                          | admin page and `/gm note`                       |
| News items                                | "covered" marker (which storyline a piece used)                                       | code, after each published item                 |

Off-limits and crude answers are never stored as text (counts only, as today). Press level "Leave me out": no events
stored about that player beyond pure game data, and nothing reaches writers.

### 5.2 Claims ("he says")

- Extraction: one model call per usable answer returns 0–3 short claims (subject, statement, checkable kind if any).
- **Checkable claims** are checked by code against data at once and again after later games:
  - position ("I play D now") against `player_match_stats.position` of recent games;
  - availability ("I've been out", "on IR") against games played;
  - simple stat claims against stored stats.
    Result: `claim` stays `claim` (unchecked or agrees), or becomes `contradicted`.
- **Unchecked claims** (injury, gear, reasons) stay `claim`.
- Writers must voice a claim as attributed ("Joey says he has been on IR"), may voice a contradiction as a storyline
  ("Joey says he is a defenceman; his last three games were at forward"), and may state only `fact` and `confirmed`
  as plain fact. The GM can confirm or reject any claim on the admin page.

### 5.3 Storylines

A storyline is an arc with: kind, subjects, title, a one-line angle, status (`building` → `peaking` → `resolved`),
`opened_at`, `last_event_at`, `age_out_at`, a score, linked journal events, and a "covered" count (how often writers
used it lately). **Many can be active at once.**

**Detectors at launch (code rules)**

| Kind                | Opens when                                                                          | Resolves / ages out                                                            |
| ------------------- | ----------------------------------------------------------------------------------- | ------------------------------------------------------------------------------ |
| Absence / return    | a member has no game for 10+ days while the club played                             | return game (then "return" arc for ~5 games), or 30 days after the season ends |
| Position change     | the claimed or played position differs from the player's main position for 3+ games | 10 games at the new spot, or a return to the old one                           |
| Contract year       | the running deal is in its last season                                              | the deal is extended, signed or expires                                        |
| Club Finals run     | an attempt starts                                                                   | elimination or a title; the elimination arc stays "recent" for ~2 weeks        |
| Streak with context | a streak reaches its threshold                                                      | the streak ends (with "what ended it"), or a club record is set                |
| Feud                | a relationship reaches feud or war                                                  | it heals to neutral                                                            |
| Record chase        | a member is within reach of a club record or a milestone                            | the record falls or he drops out of reach                                      |
| Slump               | well under his norm over 5+ games                                                   | back to norm                                                                   |
| Claim contradicted  | a claim is contradicted by data                                                     | the GM rules on it, or 2 weeks                                                 |
| GM storyline        | the GM adds one (free text, may name players)                                       | the GM closes it, or an end date                                               |

**Ranking for a writer**: score from importance, recency, the subject being in this game or this conversation,
and a **freshness penalty** when the storyline was covered often lately (stops "N straight" everywhere). Each
writer gets at most a set number (see 5.5).

The single "pinned storyline" becomes one input among many: a GM storyline with a high priority.

### 5.4 Memory cards

One card per player (and one for the club), rebuilt after events that touch it and refreshed nightly.

- **Structured part (code)**: identity and role, deal (from contracts), current storylines (top 3), recent claims
  (with trust), relationships of note (feud or fan, with whom), last game and days since, notes from the GM.
- **Prose part (AI polish, nightly, optional)**: 2–4 sentences written from the structured part only; a code check
  refuses any number or name not in the structured part. If the polish fails, the structured part alone is used.
- Size cap per card (e.g. about 600 characters prose + structured fields); the GM can edit or pin a line.
- "Go easy" players: cards hold no criticism-driving storylines (slump, contradicted claim) for writers.

### 5.5 Who gets what

| Writer                      | Memory given                                                                                           |
| --------------------------- | ------------------------------------------------------------------------------------------------------ |
| Game post, game article     | cards of the players named in the top facts (max ~4) + top 2 storylines touching this game + club card |
| Night article, week feature | cards of featured players + top 5 storylines + club card                                               |
| Scrum asker                 | the asked player's card + his top 2 storylines + relationship with this reporter                       |
| Interview asker             | the player's card + his storylines (absence/return first) + his earlier interview claims               |
| Replies (addressed / wire)  | the speaker's card + the reporter's relationship with him                                              |
| Later: front office         | the same cards and storylines, plus promises and negotiation history                                   |

**Naming rule change**: a writer may name a member who did not play when a storyline or card given to it names him
(today only sheet people may be named). Numbers in memory text must be in the card's structured data or the sheet,
and the fact check accepts them from there.

### 5.6 Admin

`/admin/press-box` gains:

- **Journal**: filter by player, kind, trust; confirm or reject claims; add an event.
- **Storylines**: all active ones with status, score, coverage; pin a priority, close, edit title/angle, add one.
- **Cards**: read each card, edit or pin a line, rebuild now.

### 5.7 Cost and size

- Claim extraction: ~$0.01 per usable answer (a few cents a night).
- Card polish: one call per changed card per night (~10–15 cards; small model calls), target ≤ $0.05 a night.
- Writer context grows by a capped amount (cards ~150–250 tokens each; storylines ~40 tokens each).
- Spend is counted in the news desk's monthly limit; a kill switch per part (claims, polish) on the admin page.

## 6. Rollout (left to the builder to split into tasks; suggested order)

1. Journal + detectors for absence/return, Club Finals, contract year, feud; structured cards (no AI); cards and
   storylines to all writers; the naming rule; admin read views.
2. Claims (extraction + checks + "he says" rules) and the admin confirm/reject.
3. Card polish (AI) with its check; remaining detectors (position change, streak context, record chase, slump);
   freshness ranking; admin edit tools.
4. Backfill: run detectors over stored history (Joey's absence and position, the round-4 elimination on 11-12, the
   streaks, Stick Menace's contract year, Beev–Gord) so memory starts full.

## 7. How we will know it works

Dry runs on real nights (nothing posted) must show: Joey's absence and return voiced in posts and interviews;
the round-4 Club Finals elimination remembered in the next nights; Stick Menace's contract year used once, not
everywhere; the Beev–Gord feud visible in Gord's posts about Beev; fewer "N straight" lines; no invented facts
(Verifier compares every memory claim with the journal, tolerance 0).

## 8. Left to the builder

Table and column names; the exact scores, thresholds and caps (inside the ranges above); how the journal is fed
(per cycle or nightly); which model for extraction and polish (inside the budget); admin page layout; how tasks are
split, as long as each step ships something visible and the safety layers stay intact.

## 9. Decisions after the builder check (Lead's calls, marked; the operator may change them)

1. **Old tables stay, as sources (Lead's call).** `news_stances`, `news_reporter_takes`, `news_background_facts`,
   `news_gm_notes`, `news_press_relationships` and `news_storylines` keep working and feed the journal and cards. A
   writer gets each item once: the card/storyline assembly de-duplicates against the lines the writer already gets,
   and over time the separate lines are folded into the card. No big cut-over. "Leave me out" and trust are applied
   at the card assembly, the one place every writer reads.
2. **GM notes persist (Lead's call, intended change).** A GM note becomes a journal `fact` and stays on the card
   until it expires or the GM removes it (today it dies after one night).
3. **Streak sameness (Lead's call).** The freshness penalty also applies to the fact sheet's ranking: a streak
   thread that writers covered often lately is demoted in `rank-facts.ts` (ranking only; no stat or sheet value
   changes). This is allowed; the non-goal is about the stats themselves.
4. **Backfill of claims (answered from the repo).** Usable answer text is stored in `news_interview_answers` (and
   scrum answers); the backfill runs claim extraction over stored usable answers (cost counted, Verifier-checked).
   Off-limits and crude answers were never stored as text and stay out.
5. **Rollout (Lead's call).** A master switch "memory to writers" (off by default) plus the per-part switches. Each
   step is dry-run first; the operator signs off on real-night samples before the switch goes on. The "may name an
   absent member" rule ships together with the trust rules for claims (no live naming before step 2's rules).
6. **Active member and season end (Lead's call).** Absence/return arcs only for members (`MEMBER_CONDITION`, AI
   goalies out, pinned/AI deal players out) who played in the current or previous **club season** (`club_seasons`);
   "season ends" = that club season's `ends_at`. A new title launch (no games yet for anyone) opens no absence arcs.
7. **Injury and health claims (operator, 2026-11-29: "it is highly unlikely a player will talk to the ai about their
   actual irl health. joey was playing along with the roleplay").** Claims such as "I'm on IR", "I'm injured", "I was
   sick" are in-world roleplay: extracted and used like any other claim, voiced as "he says" ("Joey says he has been on
   IR"), and they may open an absence or comeback storyline. Writers never add real-world health detail of their own,
   and the existing screen still keeps a message that is clearly about real-life health or private matters off-limits
   (never stored, never used).
