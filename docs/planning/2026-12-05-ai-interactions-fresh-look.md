# Fresh look: why the AI interactions feel stale, and what would make them feel alive

- **Date:** 2026-12-05
- **Written by:** a Fable 5.2 review agent, for Lead3 and the operator
- **Task:** `docs/tasks/2026-12-05-ai-interactions-fresh-look.md`
- **Status:** a review. No code changed, no model call, no database, no Discord.

## Short answer

The bots are built as **forms**. A form asks a question, puts the answer in a box, and goes to the
next question. The players want a **person**: someone who hears what they said, answers it,
remembers it next week, and sometimes starts something.

Three causes are under everything else:

1. **Code decides the shape of every exchange.** The AI gets one slot to fill. It cannot react.
2. **The prompts hold 4 to 12 times more rules than character.** The AI is told what not to do
   much more than who it is.
3. **Memory keeps facts about players, not what was said.** So there are no callbacks, no running
   jokes, and no grudge with a cause.

Talk v3 ("code sets reference guidelines, AI can make its own decisions") is the right fix for the
front office. The reporters have the same fault and need the same fix. Most of the ideas are already
in the character bible. They were written down and then kept out of the prompts.

## What I read, and what I did not

Read closely: the prompts and rules in `apps/discord/src/press/` (`asker.ts`, `wire-replies.ts`,
`addressed.ts`, `interview-asker.ts`, `interview-rules.ts`, `hard-lines.ts`, `fallbacks.ts`,
`rules.ts`), `apps/discord/src/news/prompts.ts` (rules 1 to 41, the review prompt),
`apps/discord/src/memory/format.ts`, `packages/db/src/news/memory/` (cards, storylines, render),
`packages/db/src/news/reporters.ts` and `character.ts`, `apps/discord/src/front-office/`
(`prompts.ts`, `voices.ts`, `templates.ts`), the bible header and Gord's section, the media guide,
the pack review, `docs/decisions.md`, the talk v2 and v3 tasks, and the step 1 Lead log.

I also read the real November exchanges in `_local/character-art/chatgpt-pack/04-real-samples.md`
(player names are already replaced there by "Player A" to "Player F"). That file is in the main
checkout, not in the worktree. I only read it.

Skimmed for structure only: `news/cycle.ts`, `news/assign.ts`, `press/pass.ts`, `front-office/turn.ts`
and `flow.ts`. Not read: the web admin pages, the tests, and the talk v3 code (it is being written now).

## 1. Diagnosis: why the interactions feel stale

### 1.1 The bots run forms, not conversations

Each format has a fixed shape with hard limits. The AI cannot make it longer or shorter.

- **Scrum:** each reporter asks one question. A reporter gets at most one follow-up, then a closing
  line (`press/rules.ts`: "At most one follow-up per reporter").
- **Interview:** `INTERVIEW_QUESTIONS = 7` and `INTERVIEW_MAX_FOLLOWUPS = 1` (`interview-rules.ts`).
  Seven questions, one follow-up in the whole interview.
- **Reply to a post:** `WIRE_REPLY_CHANCE = 0.5`: half of the replies get no answer, chosen by a
  fixed seed. One answer per person per post ("already answered on this post"). A message that
  names a reporter gets one answer per 10 minutes (`ADDRESSED_MEMBER_COOLDOWN_MS`).

So a player can never have a second exchange with a reporter on the same post. The judge may only
write a follow-up **question** or a **closing** line. It has no field for a plain answer.

Real lines:

- A player after interview 5: "lyle didnt go back and forth with me, he just asked questions and he
  answered, then onto the next one." (argument-mode task)
- Interview 5, Bergstrom's openers: "Different subject." / "Let's take the bigger view." / "Let me
  credit a big one." / "Last one, and the long view." That is a questionnaire.

### 1.2 The bots do not answer what the player said

The code first **sorts** the answer (usable, joke, unusable, off-limits). Then the next slot runs.
The player's point is lost on the way. This is the same fault that talk v3 names for the front
office: "an intent sorter + fixed decision code lost the player's argument".

- Scrum 3. Player A: "This is the norm Gord. I got 3 points playing D. Im not even on forward."
  The answer was graded unusable. Gord: "Moving on. The team got out-hit 23 to 5 tonight." The
  player was right, and Gord did not hear it.
- Scrum 20. Player A to Mercer: "you asked me this recently ... you said 'you'd see about that.' so
  you tell me, what did you see tonight?" The next line is another reporter with another stat.
  Nobody answered him.
- Scrum 20. Bergstrom asked why the shots were low. Player A: "it was low because the game did not
  last a full 60 minutes, the opponents forfeited." No reporter said "fair, my mistake".
- Front office, trial 12-05: a real argument (playing D, the team needs him) got "That's a number,
  not an argument."

Rules that cause it: `wire-replies.ts` rule 3 "Never take a number or a fact from the teammate's
reply" and rule 4 "Never quote the teammate and never repeat their words"; front office rule 7
"never repeat or quote it". A bot that may not touch the player's words cannot answer them.

### 1.3 The rules are much louder than the character

I counted the words in the fixed prompt text.

| Writer            | Rule text                               | Character text (one reporter) |
| ----------------- | --------------------------------------- | ----------------------------- |
| Scrum question    | about 1,570 words, 35 times "never"     | 176 to 278 words              |
| News desk post    | about 2,700 words, 41 rules, 52 "never" | 176 to 278 words              |
| Reply to a player | about 820 words, 28 times "never"       | 176 to 278 words              |

Then 6 "locked rules" (about 170 words) are added after the character, so the rules also have the
last word.

About a third of the character text is an **article style guide**. Barlow's voice says "His article format
has four parts. First, what happened. Second ...". The same text is used when he talks to a player
in a scrum. It does not say how he argues, what makes him laugh, how he admits a mistake, or who he
likes. The bible has all of that (for Gord: "Good player argument: engage seriously, rebut with new
relevant evidence if available, or concede. Do not simply repeat the accusation."). The bible
header keeps it out: "The psychology and chemistry tables are background for people, not prompt
text."

Rules also pile up and collide. Every scrum prompt carries the 385-word contract rule, also when
the player has no contract story. Locked rule 1 says "never ... politics"; judge rule 11 in the same
prompt says politics is "NOT offlimits" (operator decision 2026-11-28).

### 1.4 The prompts hand out catchphrases and one formula

Each voice lists "typical words and phrases". Ray's voice even quotes two full lines. The model
uses what it is given, every time.

- In the real scrum samples, **11 of Gord's 11 questions** hold "Frankly", "Spare me", "Give me a
  break" or "The truth is".
- Mercer opens with "Credit given. But ..." or a close copy in 4 of his 6 questions.
- At least **16 of 37** scrum questions end with an either-or ("a real step up, or just one good
  night?"). **34 of 37** hold numbers. The pattern is: two or three stats, then "X, or Y?".
- "since the site began tracking 6s games" is in 5 sample lines. Rules 17 and 40 demand those words.
- Talk v2 transcript: Ray says "Walk me through it, Player A." twice in three turns, and "That's a
  number, not an argument." Both are quoted in his voice text in `voices.ts`.

Interviews got a fix on 11-29 (rule 2b: at most two either-or questions; rule 2c: follow his story).
Scrums and replies did not. Rule 32 limits signature words in one piece. Nothing checks them across
pieces, and a reporter does not see his own last lines in a scrum or a reply.

Rules also force a stat into every line: "A reply argues with a number from the sheet" (rule 23),
post angles "argue with one number from the sheet". The bible says the opposite: "Reduce statistical
exposition. The fact sheet informs the writing; it need not be recited."

### 1.5 Memory keeps facts, not what was said

What the bots remember today: an absence, a return, a contract year, a Club Finals run, a feud
**level**, a GM note. The "he says" claims are built, but both switches are OFF. Memory step 3
(reporter self-memory, running jokes, no repeated question) is Proposed, not built.

The use rules then close the door. `MEMORY_RULES`: "Never quote a line, never present one as a
player's words, never say where it comes from ... Never use a line to criticise a player." The
relationship rule: "never say what the player said or did to you, and never name the level."

Result:

- **No running jokes.** Player B answered "pucks in deep" at least five times in two weeks. No
  reporter ever noticed. A real reporter would groan at it by the second night.
- **No callbacks.** Reporters asked Player A the same thing in scrums 3, 10 and 20 ("a real step
  up, or just one good night?", "closing that gap, or a hot spell?", "the new standard, or is that
  average the real proof?"). The player noticed: "you asked me this recently". The bots could not.
- **A grudge has no cause.** A reporter in a feud is "cool and pointed", but he may never say why.
  The player sees a colder tone and nothing to push against.

### 1.6 The bots never start anything, and many paths end in silence

Everything waits for a game to end or for a player to write. Between game nights the channel is
quiet (one weekly piece). An automatic interview offer comes at most once a week for the whole
club. The bible header lists "characters who speak unprompted" among the things that are not built
and need their own task.

Silence is also the answer to many messages:

- An off-limits message gets "no reply, no acknowledgement" (`hard-lines.ts`). The screen's rule 1
  counts "work, health, money, relationships, looks, age" as off-limits. If the screen fails, or
  the budget is at 80%, the message is also treated as off-limits.
- Trial talk 4: "thats less then what I make now" was screened off-limits. The operator: "is the
  system stalled?" In the live-model test run before that, "I want $4,600,000" and "sully is a
  crook" got silence for the same reason (FIX-D).
- The seeded half, the 8-a-night limit and the one-per-post claim all end in "no answer".

The front office got "no silent drops" on 12-04. The press still has them.

### 1.7 The checks keep the safest line

Every line goes: write, code check, a second AI review, and a rewrite when either one objects (up
to four writes for a scrum line). The review rejects "a
claim about what a player wanted, felt or thought", any "mood", any grudge without a registered take,
and "drama that no label on the sheet supports". A line with personality has more ways to fail than
a flat one. So flat lines pass.

When all writes fail, a stock line goes out. Three of the 37 sample questions are stock lines:
"Walk me through that one, Player B." / "Be straight with me, Player A: was that your best?" /
"Player C, give me the headline: what just happened out there?" Other fixed lines are "Noted. Moving
on." and "Fair enough — next game."

One more cause: all posts of a game are written in **one** AI call that plays every reporter
("whichever reporter you write as"). The cast v2 task notes the result: "on 2026-11-28 four of them
took the same numbers to the same conclusion."

### 1.8 The characters do not live with each other

- A reporter's reply to a colleague must "argue with one number from the sheet". He may not speak
  about the colleague's record, habits or last bad take.
- Only 11 pair attitudes are written for the 8 reporters who stay. The other 45 directions get a
  generic line ("sees X as a sparring partner").
- In a scrum, the panel only avoids repeated questions. No reporter reacts to a colleague's question.
- The press and the front office do not meet yet (the media scenes task is Ready, not built).
- In talk v2 the Sully and Ray opening is the best bot-to-bot moment so far, but its last line is a
  fixed template.

## 2. What to keep

These work. Do not lose them when the prompts change.

- **Numbers come from data, and code checks them.** This is why the players trust the bots enough
  to argue with them. Keep it as a hard limit in code.
- **Press levels** ("Go easy", "Leave me out"). They are the players' own choice.
- **The moments where a bot reacts to the player.** They are the best lines in the samples:
  - Player D: "How do you not ask me about my penalty minutes? ... terrible journalism." Mercer:
    "You want the penalty minutes? Fine. 52 of them."
  - Player C says he practised breakaways for an hour. Quill: "An hour of free-skate ... is a
    specific claim. Did those reps actually produce your 3 goals tonight?"
  - Vale: "Ha, I see the wordplay, and After the Horn respects a bit."
    All three happened inside the one follow-up the form allows. The goal is more of these.
- **The relationship scale** (open war to glazing, with a floor and a ceiling per reporter) and the
  **graded abuse tiers**.
- **The cast and the bible.** The characters are good. Gord is a real favourite.
- **The Press Box tools:** reporter editor, storylines, takes, pins, GM notes, `/gm ask`.
- **Front office hard limits:** a deal only through Accept on a code-made sheet; offers inside the
  range; no deal in text. Also the two deals, the typing indicator and the Sully and Ray opening.
- **The interview rules of 11-29** ("follow his story", "at most two either-or"). They are the
  right idea. They should become character, not rule 2b.
- **The spend limits** (monthly cap, the 80% stop) and the **simulator and dry-run tools**. They
  make it cheap to test a new prompt before it goes live.

## 3. Recommendations, ranked by impact per effort

Cost basis: the prices in `news/cost.ts`, about 12 game nights a month, about 6 players, and the
repo's own note that one checked reply costs "about $0.06". All costs are rough estimates, not
measurements. November spend was about $15. The cap is $100.

| #   | Recommendation                                     | Effort | Effect    | Cost a month |
| --- | -------------------------------------------------- | ------ | --------- | ------------ |
| R1  | Stop the catchphrases and the formula              | small  | high      | about $0     |
| R2  | No more silence                                    | small  | high      | +$2 to $5    |
| R3  | Character cards for every bot, short house rules   | medium | very high | $0 to +$3    |
| R4  | Checks guard hard limits only (short lines)        | small  | medium    | −$3 to −$8   |
| R5  | The reporter answers back                          | medium | very high | +$3 to $6    |
| R6  | Memory of what was said (interaction journal)      | medium | high      | +$1 to $2    |
| R7  | The world reacts to behaviour (conduct, both ways) | medium | high      | +$1 to $3    |
| R8  | The cast talks to each other                       | medium | medium    | +$5 to $10   |
| R9  | The bots start things                              | medium | medium    | +$2 to $5    |

All nine together: about +$10 to $25 a month. Total spend stays well under the cap.

### R1. Stop the catchphrases and the formula (variety)

- **For a player:** Gord stops saying "Frankly" in every line. Questions stop ending with "X, or
  Y?". A question can be short, with no number in it.
- **Change:** remove the quoted lines from the voices (Ray's "Walk me through it." and "That's a
  number, not an argument."). Change the word lists from "use one or two per piece" to "words he
  owns; most lines have none". Show each reporter his own last 6 to 8 lines in every format (today
  only news posts get them) with one instruction: do not open or close the way you did there. Add a
  cheap code check: the same first three words as one of his last lines is a rewrite. Drop the rules
  that force a number into every line (rule 23, the post angles). Say the "since the site began
  tracking" scope once in a piece, in the reporter's own words.
- **Cost:** about $0 (a few more input words).
- **Risks:** low. A reporter may lose a loved tic; the operator can put a phrase back in the Press
  Box.

### R2. No more silence (checks and screens)

- **For a player:** every message to a bot gets a reaction. An ugly one gets a cold line. A message
  about his job or his age gets a normal answer; the reporter just does not dig into it.
- **Change:** give the press what the front office got on 12-04: one short in-voice line where
  there is silence today. Remove the seeded half. Slim the press screen to slurs, hate and threats
  at real people (the same "slim the screen" the Lead proposed for the front office). A player who
  mentions his own work, money or age is not off-limits. When the screen fails, let the message
  through to the writer and let the code checks hold the line.
- **Cost:** +$2 to $5 (about twice as many replies).
- **Risks:** a reporter reacts to something he should have ignored. This fits the additive stance:
  fix after it happens. Press levels stay.

### R3. Character cards for every bot, and short house rules (persona-led prompts, the card model)

- **For a player:** eight reporters who think differently, not eight tones. Gord gives the verdict
  first. Mercer hunts for a contradiction. Quill corrects the comparison. Each one argues, jokes and
  gives in his own way.
- **Change:** use the talk v3 card model for the press and the news desk.
  - **Character card** (`gord.md`, `mercer.md`, ...): one Markdown file per reporter, 600 to 1,000
    words, written from the bible: who he is, what he notices, his flaw, his warm side, how he
    argues, concedes, jokes, reacts to a curt answer and to abuse, his favourites, how he feels
    about each colleague. The operator can edit it. It is cached, so length costs almost nothing.
  - **House rules card:** the hard limits only, about 8 lines: numbers only from the sheet or the
    dossier; name only the people listed; press levels; no slur, no threat, no attack on real life;
    no invented quote; the clean-language list.
  - **Player dossier:** the same builder as talk v3, plus what this reporter needs (see R6).
  - **Task card:** this turn's job. Rules for a special case (contract, record, Club Finals, bench,
    politics, abuse) appear here **only when the case applies**.
  - This replaces the cast v2 goal "shorten them to one or two paragraphs". It needs the operator
    to lift the bible header's prompt-size limit.
  - Keep a **watch list**: each rule that is removed goes on it with the bug it once fixed. A rule
    comes back only if the bug comes back.
- **Cost:** $0 to +$3.
- **Risks:** more variety means more surprise. An old bug can return (the watch list handles that).
  Test before live: replay real November scrums (3, 20, 24, 36) through the new cards in a dry run
  and read old and new side by side. Add the pack's swap test: hide the names; can you tell who
  speaks?

### R4. Checks guard hard limits only (how checks shape tone)

- **For a player:** fewer stock lines ("Noted. Moving on."). More lines with an edge.
- **Change:** for short lines (questions, closings, replies), keep the code checks (numbers, names,
  press levels, slurs, length). Drop the second AI review, or cut it to those hard limits. Tone and
  craft belong to the character card, not to a judge. Allow a reporter to speak about what he can
  see in the thread ("three words for a two-goal night"). When a line fails twice, ask for one
  short plain line before any stock line. Keep the full review for articles, which stay on the site.
- **Cost:** saves $3 to $8. The review is about half the cost of a short line. This pays for R2 and R5.
- **Risks:** a bad short line gets out. The operator deletes it and the Lead adds one rule (additive
  stance).

### R5. The reporter answers back (conversation)

- **For a player:** "I got 3 points playing D" gets "Fine. Different position. Bad comparison. But
  one hit in an overtime game is still one hit." A player can push back two or three times. A reply
  to a post can become a short exchange.
- **Change:** one AI call per player message, as in talk v3. It reads the cards and decides: answer
  his point, concede a fact, push back, ask more, joke, or close. The output gets a field for a
  plain answer, not only "followUp" and "closing". This is the argument-mode task (Ready), widened
  to all eight reporters, each in his own style (the bible has the table: Gord "limited concession
  or final verdict", Barlow "early disengagement"). A fact the sheet proves is always conceded.
  The reporter may use the player's own words back at him. Code keeps only caps: for example 3 extra
  turns per question, 4 exchanges per reply thread, and the night budget.
- **Cost:** +$3 to $6.
- **Risks:** threads get long; a player loops a bot for fun. The caps and the budget stop that. The
  bot should not always have the last word: the character card says when he walks away.

### R6. Memory of what was said: callbacks, running jokes, grudges with a cause

- **For a player:** "Pucks in deep. Again. That is four scrums now." / "Two weeks ago you told me
  it was the new standard. It was 1.2 a game since." / "After last Friday, I will keep this short."
- **Change:** build the talk v3 **interaction journal** for the press. After each scrum, interview
  or reply thread, one cheap call writes 2 or 3 lines per player and reporter: what was asked, what
  he said (as "he said"), a running bit, an open challenge, a concession, the mood. The dossier
  shows the last few entries for this pair, a short club list of running jokes (the operator can
  add, edit and pin them in the Press Box), the questions already asked, and the reporter's own
  earlier stance. Change the memory use rules: a callback to the player's own words is allowed as an
  attributed paraphrase; a reporter may point to an incident in general words ("after last Friday")
  and never repeats abuse. This is memory step 3, built in the v3 shape. It no longer needs to wait
  for the claim switches.
- **Cost:** +$1 to $2 (a small model writes the notes).
- **Risks:** a wrong memory. So: store only what he typed, mark it "he said", show it on the Press
  Box memory page with a delete button, keep nothing from off-limits messages, and nothing for
  "Leave me out".

### R7. The world reacts to behaviour, both ways (the conduct ladder)

- **For a player:** curt answers get "Why so short tonight?". An insult gets "Okay. We're done
  here." and a story the next day. An apology softens it, slowly. And the good side: a player who
  gives real answers gets a warmer reporter, the first question, an exclusive, a toast from Hal.
- **Change:** build the conduct ladder (Ready) on the cards: the conduct state is a dossier line,
  each character card says how he reacts, each step is a journal event. Use the "Bots responding to
  players" table in the media guide as the reference. Add the good side to the same scale, so the
  ladder is not only punishment.
- **Cost:** +$1 to $3.
- **Risks:** a joke between friends is read as abuse. The ladder already counts only strong and
  severe abuse and fades with clean nights. Keep the operator's override.

### R8. The cast talks to each other (bot-to-bot)

- **For a player:** Mercer answers Gord's scrum question before he asks his own ("Gord wants hits. I
  want to know why you stopped shooting."). Quill corrects Gord in public and he sulks. Gord puts a
  rumour to Bunk, and Bunk refuses to answer him.
- **Change:** write each post in its own call with that reporter's card (not one call for all).
  Put the pair attitudes into the cards (cast v2 item 9). Let a reply speak about the colleague's
  record from the journal ("you called that streak a fluke"), not only one number. In a scrum, show
  the panel the earlier questions as things to react to. Build the media scenes task (Ready). Keep
  the bible's cap: at most two bot lines in a row before a player can speak.
- **Cost:** +$5 to $10 (more calls for posts; one scene a night is about $2 a month).
- **Risks:** the bots flood a channel of six people. Keep hard counts per night.

### R9. The bots start things (initiative)

- **For a player:** on a quiet Wednesday, Gord posts: "You said the streak would hold. It ended last
  night. I am waiting." Before a game night, Vale asks who is in. After three losses, Bunk says
  three sentences and walks out. Sully asks Ray in public when his client gets an offer.
- **Change:** one small "desk meeting" pass a day. It reads the journal, the storylines and the
  calendar and picks at most one thing worth starting, or nothing. Hard limits in code: for example
  at most 3 unprompted starts a week, none in quiet hours, never a ping, one switch in the Press Box.
- **Cost:** +$2 to $5.
- **Risks:** noise is the main one. In a small club, too many bot posts kill the channel faster than
  too few. Start low. It needs R6 first, or the bots have nothing to follow up on.

## 4. Suggested order of work (5 cards)

This fits the current plan: talk v3 runs now and makes the card loader, the dossier builder and the
journal. The press cards reuse them.

1. **Card A: quick fixes (R1, R2).** Press and news prompt files only, so it can run beside talk
   v3. Catchphrases out, own last lines in, opener check, no seeded half, a line where there is
   silence, a slimmer press screen, and the politics conflict in the locked rules fixed.
   Proof: a dry run of 3 real nights, read side by side.
2. **Card B: reporter cards (R3, R4).** Starts when talk v3 is merged. It takes the place of cast
   v2. Eight character cards from the bible, the house rules card, the task card, hard-limit checks
   for short lines. Replies and scrums first, then the news posts. "Same position compare" becomes
   one line in the house rules. Proof: the replay of scrums 3, 20, 24 and 36, and the swap test.
3. **Card C: the reporter answers back (R5).** The argument-mode task, widened. Needs Card B.
   Proof: replay "I got 3 points playing D" and "what did you see tonight?"; the reporter answers
   the point.
4. **Card D: the interaction journal for the press (R6).** Memory step 3 in the v3 shape, with the
   Press Box view. Proof: a "pucks in deep" callback and no repeated question across two scrums.
5. **Card E: the world reacts and starts things (R7, R8, R9).** The three Ready tasks (conduct
   ladder, media scenes, send-down threat) built on the cards, then the daily desk meeting. This
   card can be split in two.
   - **Added 12-05 (operator, live #chel):** Sully as players' PR agent in the press channel ("his purpose");
     public contract claims get an answer once the front office is live (12-05: "the GM knows im up for the
     supermax after this season, hes writing the check as we speak" got nothing): Ray/Dot reply in character
     without private talk numbers, Sully backs his client, reporters may quote the claim in the next scrum.

## 5. Decisions for the operator

| ID  | Question                                                                                  | My advice                                      |
| --- | ----------------------------------------------------------------------------------------- | ---------------------------------------------- |
| F1  | May the reporters get long character cards (lift the bible header's prompt-size limit)?   | Yes. It is the same step as "go cards".        |
| F2  | Slim the press screen and drop the second AI review for short lines?                      | Yes. Additive stance; keep it for articles.    |
| F3  | May a reporter refer to what a player said in an earlier scrum ("last week you told me")? | Yes, as "you said", with a delete button.      |
| F4  | How many unprompted bot starts a week?                                                    | Start with 3. Raise it if the players like it. |
