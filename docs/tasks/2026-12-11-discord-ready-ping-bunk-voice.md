# Task: Who's-ready ping in Bunk's voice (rotating lines)

- **State:** Merged (12-11, Lead; 2134/2134 discord tests, db 3/3, typecheck, prettier re-run; approved lines checked word for word)
- **Lane:** Discord
- **Risk:** low-medium (text only + one read-only query; the no-ping rule must hold)
- **Slug:** ready-bunk-voice (branch `work/ready-bunk-voice`, worktree `.claude/worktrees/ready-bunk-voice`)
- **Operator approval:** 2026-12-11 ("Maybe fix the tone and pov to match bunk here" · "A and C are the right direction,
  maybe a little more. rays version is ok" · "go with this set")
- **Operator gate before merge:** no (the set is approved word for word); the Lead checks the dry-run text
- **Needs a deploy:** yes, `frontoffice` (operator's OK)

## Goal and visible result

The ping and the lineup card post speak in Bunk's voice (first person, terse, gruff, never swears), with a different
opener and closer each night. Ray's Club Finals text changes to the approved version. Everything else stays as built
(task `2026-12-07-discord-whos-ready-ping.md`).

## The approved lines (use them word for word; `{Day}` = Friday or Saturday, `{time}` = 6:30 on Friday, 7:00 on Saturday)

Bunk openers:

1. "{Day}. Puck drops around {time}. I need five skaters and I'm not chasing anybody."
2. "Game night. The ice doesn't care how your week went. Who's dressing?"
3. "{Day} night. Sticks taped, heads up. Who's in?"
4. "{Day}. {streak} straight. Nobody in this room gets comfortable. Who's dressing?" (only when the live win streak is 3
   or more)
5. "{Day}. Last week is last week. I want to see who shows up tonight."

Bunk closers:

1. "✅ you're in. ❌ you're out. No answer is an answer. Five yeses and the lineup goes up."
2. "✅ in, ❌ out. I need five. Don't make me come looking."
3. "✅ or ❌. Pick one. Five and I post the lineup. That's it."

Lineup card post: 5 or more in: "Lineup's set. {names}. Be on time." or "That's five. {names}. Tape your sticks." (rotate);
4 in: "Four. We play short. {names}. Nobody takes a lazy shift."

Ray (Club Finals nights): "{Day} night. Club Finals are open: attempt {a}, round {r}, {w}-{l}. Every game counts. Who's
available?" + names + "✅ if you're in, ❌ if you're not. Coach posts the lineup at five." (No finals facts: "{Day}
night. Who's available?")

The message layout stays: (trial tag line) / opener / names or tags / closer.

## Rules

- **Choice:** worked out from the Edmonton date (a restart gives the same text). The (opener, closer) pair is never the
  same as the previous ping night's pair (Friday then Saturday, Saturday then next Friday). Opener 4 only with a streak
  of 3 or more.
- **Streak:** a new read-only query: consecutive WINs in the active title, newest first, DNF games skipped (site rule;
  a DNF does not break a streak). If the query fails, opener 4 is not used; the ping still goes.
- **No-ping rule unchanged:** trial = no mention anywhere; live = only the tagged members. Every new line goes through
  `assertNoMention`. No line may contain `@`.

## Scope and paths

- **May edit:** `apps/discord/src/front-office/ready*.ts` (+ tests), `packages/db/src/queries/ready-ping.ts`,
  `packages/db/src/queries/__tests__/ready-ping.test.ts`, `docs/operations/runbooks/whos-ready-ping.md`, this task file.
- **Do not:** post to Discord (any channel), write to the live DB, change the post-game lineup card or the timing rules.

## Checks

- Tests: every opener x closer in trial has no mention; live mentions only the tag list; `{Day}`/`{time}` right for
  Friday and Saturday; opener 4 only at streak >= 3 and never when the query fails; two consecutive ping nights never
  share a pair; card text for 5, 6 and 4 in; Ray with and without finals facts; streak query skips DNF.
- `pnpm --filter @eanhl/db build`, `pnpm --filter @eanhl/discord test`, typecheck db + discord, prettier.
- Dry run (read-only live data): print the ping for the next Friday and Saturday, and both card variants.

## Done when

Tests pass, the dry-run text matches the approved lines, and the Report says what changed.

## Log

- 2026-12-11 Lead4: written (Ready).
- 2026-12-11 task agent: worktree made; streak query, voice text, tests, runbook done; checks green; dry run printed (no Discord, read-only DB over tunnel).

## Report (voice part)

**Changed:** `ready-text.ts` (approved openers/closers/card lines, pure choice from the Edmonton date),
`ready-time.ts` (`startTimeText`), `ready.ts` (reads the streak, passes date + streak; a failed read is
logged and the ping still goes), `ready-store.ts`, `ready-testkit.ts`, `packages/db` `ready-ping.ts`
(`getWinStreak`, DNF skipped), tests, runbook.

**Choice rule:** closer = night number mod 3, opener = 5-night cycle. Friday, Saturday and the next
Friday are neighbours, so two nights in a row never share a closer or an opener. Opener 4 sits in one slot of
the cycle; with streak under 3 or unknown the opener of two nights later takes the slot.

**Checks:** db build ok; db typecheck ok; `ready-ping.test.js` from dist 3/3; discord typecheck ok;
discord test 2123/2123 (new `ready-text.test.ts`: 14 tests); prettier clean on changed files.

**Dry run (live read-only data, streak is live 16 but the date picked another opener):**

Friday 2026-12-18 trial ping:

```
[TRIAL: nobody is pinged]
Friday night. Sticks taped, heads up. Who's in?
Stick Menace, Silky, Erb, Beev, Raz, Joey Flopfish and Z Wang
✅ in, ❌ out. I need five. Don't make me come looking.
```

Saturday 2026-12-19 trial ping:

```
[TRIAL: nobody is pinged]
Saturday. Puck drops around 7:00. I need five skaters and I'm not chasing anybody.
Stick Menace, Silky, Erb, Beev, Raz, Joey Flopfish and Z Wang
✅ or ❌. Pick one. Five and I post the lineup. That's it.
```

Card (5 in), Friday: `Lineup's set. Stick Menace, Silky, Erb, Beev and Raz. Be on time.`
Card (5 in), Saturday: `That's five. Stick Menace, Silky, Erb, Beev and Raz. Tape your sticks.`
Card (4 in): `Four. We play short. Stick Menace, Silky, Erb and Beev. Nobody takes a lazy shift.`
Live variants: same text with `<@id>` tags in the names line; `allowed_mentions` = `{parse:[],users:[the 7 tagged]}`
on the ping, `{parse:[]}` on the card.

**Notes for the Lead:** (1) "That's five." is also used with 6+ in (approved rule says "5 or more"). (2) The
streak opener (16 straight) does not show on 12-18 or 12-19; it falls on other nights of the cycle. (3) Needs a
`frontoffice` deploy (operator's OK).

- 2026-12-11 task agent: voice part committed (610a652e). Lead scope add (card names who starts where) done as a second commit.

## Report (scope add: positions on the card)

**Changed:** new `ready-lineup.ts` (`fetchPregameLineup`: GET `/internal/discord/pregame/lineup?title=&players=`, header
`x-internal-token`, 10 s timeout, shape check; any failure throws), `ready-text.ts` (`buildCardPost(mode, names, ymd,
lineup)`, `startersText`, `benchText`, `CARD_LINES_STARTERS`), `ready.ts` (optional `deps.lineup`; failure logs one line
`lineup positions unreadable, card names only` and the card goes with names), `ready-wire.ts` (real fetch wired),
`ready-dry-run.ts`, runbook. `render.ts` untouched. Tests: `ready-lineup.test.ts` (4) and 7 new tests in `ready-text.test.ts`.

**Checks:** discord typecheck ok; discord test 2134/2134; prettier clean.

**Dry run (read-only live members; the web route is not deployed, so SAMPLE slots LW, C, RW, D, D in the given order):**

- 5 in, Friday: `Lineup's set. Starting tonight: LW Stick Menace, C Silky, RW Erb, D Beev and Raz. Be on time.`
- 5 in, Saturday: `That's five. Starting tonight: ... Tape your sticks.`
- 4 in: `Four. We play short. Starting tonight: LW Stick Menace, C Silky, RW Erb, D Beev. Nobody takes a lazy shift.`
- 6 in, Friday: `Lineup's set. Starting tonight: LW Stick Menace, C Silky, RW Erb, D Beev and Raz. Bench: Joey Flopfish. Be on time.`
- Fallback (route fails, bad JSON, null, no skater named): the names-only text from the voice part (tested).

**Notes:** (1) The card is always posted by Bunk in the current code, also on Ray nights; Ray's card therefore uses
the same "Starting tonight" text. If Ray should post it, that is a separate change. (2) Bench with 2 or more names is
joined by commas ("Bench: f, g."). (3) The route is called after the card claim; worst case it adds 10 s before the
card is sent. (4) Needs the web route deployed before the positions show; until then the card names only (one log
line per card).
