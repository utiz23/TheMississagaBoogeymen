# Task: Bot memory, step 1 (journal, first storylines, cards, memory to every writer behind a switch)

- **State:** Running
- **Lane:** Database + Queries + Web + Discord (per plan task; each plan task lists its "May edit" paths)
- **Risk:** high overall (new tables; every writer's prompt); each plan task medium or lower
- **Slug:** memory-step1 (one branch and worktree per plan task: `work/mem-t<N>`, `.claude/worktrees/mem-t<N>`)
- **Operator approval:** 2026-11-29 (design "approval"; "start step 1")
- **Design:** `docs/superpowers/specs/2026-11-29-bot-memory-design.md`
- **Plan:** `docs/superpowers/plans/2026-11-29-bot-memory-step1.md` (14 tasks, waves 1–6)
- **Operator gates:** migration 0091 on live; the backfill apply; dry-run sign-off; turning the master switch on
- **Needs a deploy:** yes, at the end (web, press, news), switch OFF by default

## How this task file is used

One file for all 14 plan tasks. Each plan task is done by one task agent on its own branch, follows the plan's
"Files" and "Interfaces" exactly, and stops at Verify. The Lead merges each plan task into `main` in wave order
(no deploy until the end). Up to 3 agents at once; tasks in the same wave touch different files.

## Progress (Lead keeps this table current)

| Plan task                                 | Wave | State                | Branch / commit | Notes                         |
| ----------------------------------------- | ---- | -------------------- | --------------- | ----------------------------- |
| T1 vocabulary + stubs                     | 1    | Merged               | `4ef1f690`      |                               |
| T2 migration 0091 + schema                | 2    | Merged (not on live) | `94dafee7`      | operator gate for live        |
| T3 absence/return/contract-year detectors | 2    | Merged               | `70633fe1`      |                               |
| T4 Club Finals/feud/GM-note detectors     | 2    | Merged               | `feadb686`      |                               |
| T5 storyline lifecycle + ranking          | 2    | Merged               | `8bb5ba9f`      |                               |
| T6 cards + trust + press levels           | 2    | Merged               | `9a09cfb0`      |                               |
| T7 assembly per writer                    | 3    | Merged               | `e9011fe0`      |                               |
| T8 DB access layer + sources              | 3    | Merged               | `50c6b92b`      |                               |
| T9 runner + backfill CLI                  | 4    | Merged               | `369ceca5`      | backfill apply: operator gate |
| T10 loader + prompt block                 | 4    | Merged               | `c9ad6ece`      |                               |
| T13 admin views + switch                  | 4    | Merged               | `75f022be`      |                               |
| T11 wire news writers                     | 5    | Merged               | `b3de2f6e`      |                               |
| T12 wire press writers                    | 5    | Merged               | `9e8d453c`      |                               |
| T14 dry-run harness + acceptance          | 6    | Running              |                 | Verifier; operator sign-off   |

## Log

- 2026-11-29 Lead3: written; T1 started.
- 2026-11-29 Lead3: T1 merged (`4ef1f690`, 4 tests). Wave 2 part 1 started: T2, T3, T4.
- 2026-11-29 Lead3: T4 merged (`feadb686`, 22 tests; GM notes past 30 days skipped; one round_won per round). T5 started.
- 2026-11-29 Lead3: T3 merged (`70633fe1`, 19 tests). T5 and T6 started (T5 was marked started earlier but launched now).
- 2026-11-29 Lead3: T2 merged (`94dafee7`; 4 tables, switch row OFF; scratch dry-run x2 on HE, dropped). Live apply waits for the operator. T8 started.
- 2026-11-29 Lead3: T5 merged (`8bb5ba9f`, 32 tests; freshness penalty 8 per cover, max 4).
  **Notes for T9 (runner):** set `gm_priority = 2` on the `gm:pin:*` storyline; set `resolvedAt` when upserting a
  draft with status `resolved`. **For T6/T10 (rendering):** derived data holds no now-dependent numbers; render
  "days away" at read time (spec D2).
- 2026-11-29 Lead3: T6 merged (`9a09cfb0`, 18 tests; out = null card; easy drops critical lines; claims attributed;
  contradicted/rejected never plain). Lead fix: return storyline data now carries `gapDays` (T6 reads it). 101 memory
  tests pass. **Note for T7:** GM storyline and GM-note text is admin-typed and may name any player: treat it like
  the pinned block (not scrubbed by the card code). T7 started.
- 2026-11-29 Lead3: T8 merged (`50c6b92b`, 23 tests; read-only source checks on live OK). **Notes for T9:**
  `loadDeriveContext` throws when its read fails: skip that pass (log, no partial write). The storyline upsert
  (ON CONFLICT, qualified columns) was never run on Postgres: T9 must run its runner once against a scratch copy on
  HE (schema + 0091 + data of the source tables) before any live write. A new `gm` storyline gets `gm_priority` 2 on
  insert only. T9 and T13 started.
- 2026-11-29 Lead3: T7 merged (`e9011fe0`, 21 tests; caps: cards 4 game / 6 night+week / 1 partner; storylines 2/5/2/0;
  block chars 1800/3500/1500/900). **Note for T10:** the GM-text name scan only knows players present in
  `playerCards`: the loader must also pass the names of out and absent players so a GM storyline naming them is
  blocked. T10 started.
- 2026-11-29 Lead3: T9 merged (`369ceca5`; discord 1089 pass). Scratch backfill on HE (dropped): idempotent, 24 events,
  9 storylines; Joey absence, Stick contract year, Beev–Gord feud present; round-4 elimination event present (arc aged
  out, D14 club-card line to check in T14). **Bug found:** live `club_finals_attempts` attempt 3 is still `active`
  (Club Finals closed with Season 1 on 11-19), so its storyline stays "peaking" forever. Fix task T9b started: an
  attempt still active after its club season ended counts as over ("Club Finals closed").
- 2026-11-29 Lead3: T10 merged (`c9ad6ece`, 18 tests; memory block null when switch OFF or any read fails) and T13
  merged (`75f022be`, 8 tests; /admin/press-box/memory, switch OFF, fail-soft before 0091). discord 1107, web 961 pass.
  **Notes for T11/T12:** wire `guardPlayersLoader(...)` into MemoryLoadDeps and pass the sheet response's
  `forbiddenNames` to `loadMemoryForWriter`, so GM text naming an out/absent member is blocked. T11, T12, T9b started.
- 2026-11-29 T9b: closed-attempt fix on `work/mem-t9b`. An `active` attempt whose club season ended (or, with no season end, idle over 14 days) gives a terminal event of kind `club_finals_eliminated` with `data.outcome 'closed'` and key `finals_closed:<title>:<attempt>` (the live CHECK on `kind` has no new kind: no migration). Storyline resolves with outcome `closed`; the club card keeps the best finish. `detectClubFinals(attempts, now)`: Lead to pass `now` in `apps/discord/src/memory/pass.ts`.
- 2026-11-29 Lead3: T9b merged (`1ab85eca` + Lead fix passing `now`; closed run = `club_finals_eliminated` with
  outcome 'closed'; club card keeps the best finish). T11 merged (`b3de2f6e`; game post, game article, night, week;
  switch-OFF prompts pinned by SHA-256; discord 1123 pass). **Note for T14:** a game post passes reporter null (several
  reporters), so feud storylines reach only game articles, night and week; check the Beev–Gord acceptance there.
- 2026-11-29 Lead3: T12 merged (`9e8d453c`; scrum, interview, replies; switch-OFF hashes pinned; discord 1142 pass).
  Press offers are not noted (no freshness penalty from press writers in step 1); abuse replies get no memory.
  T14 started (acceptance on a scratch copy on HE until 0091 is applied on live).
