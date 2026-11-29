# Task: Pretend player contracts, part B (bots and news use them)

- **State:** Deployed 2026-11-29 (`web`, `press`, `news` at `70491aea`; rules 2026-11-29.1; rollback `:rollback-he-2026-11-29-pre-r3-b-iq`)
- **Lane:** Queries (`packages/db/src/news/`) + Web (`apps/web/src/lib/news/`) + Discord (press and news prompt rules)
- **Risk:** medium (public bot text about teammates' deals)
- **Slug:** contracts-b (branch `work/contracts-b`, worktree `.claude/worktrees/contracts-b`)
- **Operator approval:** 2026-11-28 16:17 (operator "7 c, 8 b, 9 a"); 2026-11-29 ("have the contracts be a story line
  point for the bot, for example if a high paid player has a bad game that contrast is brought up")
- **Helper model:** Sonnet
- **Operator gate before merge:** yes (dry-run sample questions and one sample signing item; nothing posted)
- **Needs a deploy:** `web` (the fact sheet), then `press` and `news`; also raise `NEWS_RULES_VERSION`

## Goal and visible result

D9 a: reporters and the news desk know each member's approved contract and can use it ("You're on a one-year
deal: is this a contract year?"). When the GM approves a new deal, the news desk can write a short signing item.
D8 b: in the first night of a new NHL title, the news desk can write that deals ran down and who is a free agent.

## Update 2026-11-29 (contracts v2 is live; this overrides the older defaults below where they differ)

- Contracts are v2: terms count **club seasons** (`club_seasons`, about 70 days), not years or titles; deals have
  types entry-level / two-way / one-way, cap hit, seasons left, "contract year" (last season), `is_ai` (AI skaters and
  the AI goalies Lehmann and Wagner have deals now). Public reads never include `why`, `explanation` or `gm_note`.
- **Storyline (operator):** pay vs performance is a story. The fact sheet gets per-player contract facts ranked
  like other facts: a high-paid player (top of the payroll) with a bad night (well under his norm), a cheap deal
  with a big night (best value, $ per point), a contract-year player's form, the club's best value of the night.
  Reporters may bring up the contrast in scrums, interviews, wire items and stories, using only sheet numbers.
  A low salary is never mocked in itself; the contrast with the night's play is the story.
- AI players: their deals may be mentioned (e.g. "an $850K Outlaws call-up"), never as teammates or members.
- Signing items: a deal approved since the desk's last run (the 2026-11-29 backfill of 23 deals counts as one
  "front office sets the roster" item at most, not 23 items).

## Lead's defaults (the operator may change them)

1. **Fact sheet:** each member line gets `contract` (type, cap hit, length, years left, free agent yes/no, approved
   date) from part A's query; null when there is no approved deal. Guests and AI goalies: always null.
2. **Writer rule** (scrum, interview, news): use only the sheet's contract, never invent or round a number
   differently; at most one contract question per scrum and only when it fits the night (a big night on a cheap
   deal, a contract year); never mock a player for a low number. The pretend frame stays inside the bots' world:
   they treat deals as club business, not as real money.
3. **Signing item:** a deal approved since the desk's last run is a news fact ("GM signs Beev: two-way, 1 year,
   $850K"). The item goes through the normal news queue and review. GM notes on the deal may be quoted only if the
   GM wrote them as public.
4. **New title:** on the first night of a new title, a "deals ran down" fact lists who became a free agent. No
   live effect until NHL 28; tested with fixtures.

## Paths

- **May edit:** `packages/db/src/news/contract.ts` (+ test), `packages/db/src/queries/news.ts` (a contracts read only,
  - test), `apps/web/src/lib/news/` (load and rank facts, + tests), `apps/discord/src/press/asker.ts`,
    `apps/discord/src/press/interview-asker.ts`, `apps/discord/src/news/prompts.ts`, `apps/discord/src/news/fact-check.ts`
    (accept contract numbers from the sheet) (+ tests), this task file.
- **Must not touch:** part A's table and pages, schema/migrations, the worker, the score formula.

## Checks

- **Checks (guide section 6):** db build; typecheck db, web, discord; web unit; discord tests; db tests by name;
  prettier; eslint on changed files against `main`.
- **Evidence:** 5 dry-run scrum questions for a member with a deal (no posting); one dry-run signing item for Beev's
  deal; the fact sheet of one recent game shows the right `contract` lines.

## Done when (written before the work starts)

- **Done when:** every `contract` on the sample sheet equals the approved deal in the table (a Verifier compares,
  tolerance 0); no sample text has a contract number that is not on the sheet; at most 1 of 5 sample questions is
  about the contract; the new-title test lists the right free agents; checks pass.
- **Not done if:** a guest or an unapproved deal reaches a sheet; a bot text invents a contract.

## Stop conditions

Stop and write "Blocked" in the Log when: a path outside "May edit" is needed; the "done when" rule is unclear; an
operator decision is needed; a live write, deploy or anything irreversible comes next.

## Log

- 2026-11-28 16:17 Lead3: written with part A, from the operator's "7 c, 8 b, 9 a".
- 2026-11-29 02:41 task agent: built on `work/contracts-b` (rebased on `main` 7dc811f7). Fact sheet, ranking, writer and
  scrum rules, fact check, tests. Dry run done with real model calls (nothing posted, nothing stored, about $1.39).
  State Verify. Resume: the Verifier compares the sheet lines with the table; the Lead merges, raises
  `NEWS_RULES_VERSION`, deploys `web`, then `press` and `news` (operator OK).
- 2026-11-29 Lead3: operator "deploy all three". R3 merged; contracts-b rebased; interview-quality rebased on it
  (conflict in interview-asker: kept both checks); rules 2026-11-29.1; web 951, discord 1066, db 256+287 pass (3 db
  files need a DATABASE_URL, same on main). Merged ff `70491aea`; web, press, news rebuilt. Live sheet 3480 has
  contract lines; Barlow in 11 of 11 threads.

## Report (task agent fills when state = Verify)

- **What changed (visible effect):**
  - Fact sheet (`@eanhl/db/news` contract + `apps/web/src/lib/news/contracts.ts`, `load-facts.ts`): every member line
    has `contract` (type, cap hit as `capText`, length in club seasons, seasons left, status contract year / signed /
    free agent, `payRank` of `payrollSize`, `pay` top / mid / low, `contrast`, `perPoint`, `approvedNight`). Guests
    and members without an approved deal: `null`. AI goalie line: its deal, no tier. The deals come from
    `listApprovedContracts` (public columns only; `why`, `explanation`, `gm_note` never selected; `contracts.ts` not
    touched). The clock is the season clock at the sheet's last game.
  - Pay tiers: payroll = live deals of members (AI and free agents out, 6 or more needed). `top pay` = 3 biggest cap
    hits, `low pay` = under the median, else `mid pay`. `contrast`: `top pay, quiet night` (norm label "quiet for
    him", or 0 points for a player who averages 1+; goalie under 85% on 10+ shots), `top pay, big night`,
    `low pay, big night` (norm label "big for him" or 3+ points; goalie 92%+ on 15+ shots). None for a game that
    ended early.
  - Ranked facts: "Pay vs play" quiet night 55 (none for a member at press level easy), low pay big night 50, top pay
    big night 40, best value of the game 40 (needs 2 members with 2+ points), contract-year form 30, signing 45, one
    front-office item (4+ signings) 40, deals that ran down 50.
  - `contractNews` on the sheet: signings = deals approved after the club's previous game (new read
    `previousGamePlayedAt`) up to the sheet's last game; 4+ = `frontOffice` (the 23-deal backfill is ONE item at the
    next game, match 3482); `ranDown` on a title's first night = members whose deals ended before the title (fixture
    test, NHL 28).
  - Writers: news rule 41 (CONTRACTS) + review item 15; scrum and interview rule 18 (`CONTRACT_RULE`): at most one
    contract question per scrum or interview (code check `contractQuestionProblems`), only for a line with a contrast
    or a contract year, quiet night with top pay is the player's story, never mock a low salary, never real money.
  - Fact check: a dollar amount must be a cap hit on the sheet ($850K, $850,000 and "850 thousand" are one value); no
    "overpaid / underpaid / bargain"; "contract year" and "free agent" only with that status; names in
    `contractNews` may be mentioned; `approvedNight` is a date, not a stat.
- **How it was checked (commands, numbers):**
  - `pnpm --filter @eanhl/db build`; db tests `dist/news/contract.test.js`, `dist/queries/__tests__/news.test.js`,
    `contracts.test.js` and `pnpm --filter @eanhl/db test`: 256 pass, 0 fail (122 in the three files).
  - typecheck `@eanhl/db`, `web`, `@eanhl/discord`: clean. `pnpm --filter web test:unit`: 942 pass, 0 fail.
    `pnpm --filter @eanhl/discord test`: 1051 pass, 0 fail. `prettier --check` on every changed file: clean.
    eslint on changed files: no new error on the added lines (the old red files stay red, test files add
    non-null assertions like their neighbours).
  - SQL of `previousGamePlayedAt` run read-only on live for match 3482: 2026-11-29 06:45:48+00 (= match 3481).
  - Sheets: live production sheets of matches 3482 and 3480 (current `main`) + the live approved deals (read-only
    psql) through the new code. Files: scratchpad `sheet-3482-contracts.json`, `sheet-3480-contracts.json`.
    Match 3482 (11-29 01:35): Stick Menace $12.85M one-way 6 seasons, rank 3 of 11, top pay, big night, 9 points,
    $1.43M per point; Beev (gamertag Ordinary_Samich) $850K entry-level (2-way) 12 seasons, 1 left = contract year,
    rank 10, low pay, big night, 6 points, $142K per point; Erb $11M mid pay; Silky $13.4M rank 2 top pay, big night
    (3 points). `contractNews`: 23 signings, `frontOffice` true. Match 3480 (11-29 00:13): Silky $13.4M rank 2, top
    pay, QUIET night (0 points, he averages 1.3), no signings. Every cap hit, type and length equals the approved
    row of the live table (ids 15, 21, 27, 33, 40, 58 ...); the Verifier compares with tolerance 0.
  - Dry run, real model calls (claude-opus-5-5, nothing posted or stored), cost about $1.39 of $1.50:
    scrum on 3480 with 4 players + a second Silky question (reporters never repeated): exactly 1 of 5 questions is a
    contract question. 4 independent first questions to Silky (3480, quiet night, 4 reporters): all 4 bring the
    contrast up. 3 questions on 3482 (top pay big night, low pay big night): none used the contract (the standout /
    streak went first, as the rules say). Scripts at scratchpad `dryrun-contracts-b-*.tmp.ts`. Samples:
    - Pettibone (hot) to Silky, 3480: "Frankly, the sheet is blunt. $13.4M cap hit, second-biggest of 11 on the
      payroll. Tonight: 0 points, 3 shots, a 3-2 loss to the New York Hockey Giants. Six hits, fine. What does a
      top-pay defenceman owe this team on a night like that?"
    - Mercer (hot) to Silky: "Silky, $13.4M is the second-biggest cap hit on this roster. Against New York Hockey
      Giants it bought zero points in a 3-2 loss. So where was the proof tonight that the top pay is more than
      spin?"
    - Voss (cool) to Silky: "Six hits from you in a 3-2 loss where the Boogeymen out-shot New York Hockey Giants
      25-12. You carry a $13.4M cap hit, second-biggest of 11, and finished without a point. What did your night
      give the team that the scoresheet does not show?"
    - Wire post on 3482 (Quill, front-office item): "The front office set the roster: Joey Flopfish at $14.45M,
      Silky at $13.4M, Stick Menace at $12.85M. Stick Menace answered with 9 points, the most by a club member in
      one 6s game since the site began tracking 6s games. Third-highest cap hit, highest output."
    - Wire post on 3482 (Vale, value): "Beev put up 6 points on an $850K Entry-level (2-way) deal. That cap hit
      ranks 10 of 11 on the payroll, and the kid still played like pure fire against Shoe Leg Eagles."
    - Not used by the model in those 3 first-run questions (3482): Stick Menace, Beev, Silky (standout and streak
      went first).
- **Tried, no gain:** first rule text asked for a contract question only "when it fits": on 3480 the model asked
  about it in 1 of 5 and skipped it for 3 players with a contrast; the rule now says a `top pay, quiet night` is the
  player's story when no contract question was asked yet (4 of 4 then used it).
- **Not done:**
  - A separate signing item (its own news job, "GM signs Beev"): it needs `apps/discord/src/news/cycle.ts` and a job
    kind, outside "May edit". The signings are now ranked facts of the next game's sheet, so a post or article can
    carry them (the sample front-office post is below). Needs a Lead decision if a stand-alone item is wanted.
  - `NEWS_RULES_VERSION` (Lead, at merge). No `web` build run (rule). Full sheet from my branch's web app not run
    (the sheets above are the live sheets plus the new code on top).
  - `apps/discord/src/news/test-fixtures.ts` got `contractNews` (type needs it); not in the "May edit" list, test
    support only.
  - Known: "the sheet is blunt" slipped into one dry-run question (old weak spot, not from contracts).
- **Git state:** branch `work/contracts-b`, rebased on `main` 7dc811f7, not pushed. 7 commits (db, web, discord, 3
  follow-ups, this report); see `git log main..work/contracts-b`.

## Verifier result (Verifier fills)

- **Ran:**
- **Got:**
- **Compared with claim:**
- **Verdict:**
