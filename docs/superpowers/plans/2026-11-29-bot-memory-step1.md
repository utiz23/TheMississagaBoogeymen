# Bot Memory, Rollout Step 1 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Give every reporter writer a short, checked memory of players and the club (cards and storylines from a stored journal), behind a master switch that is OFF by default. No AI call is added in this step.

**Architecture:** Pure rules in `packages/db/src/news/memory/` (detectors, storyline lifecycle and ranking, cards, assembly per writer). DB tables and reads in `packages/db` (migration 0091). A small runner in the `news` service writes journal events and storylines idempotently. Writers get one `MEMORY` block, built by one shared loader, added next to the pinned storyline and the relationships; the code fact check accepts only numbers that the block or the sheet holds. Admin read views and the switch live under `/admin/press-box/memory`.

**Tech Stack:** TypeScript (strict), Drizzle ORM + hand-written SQL, `node --test`, Next.js 15 (admin pages), existing news desk (`apps/discord`).

**Spec:** `docs/superpowers/specs/2026-11-29-bot-memory-design.md` (approved 2026-11-29; sections 5, 6 and 9 rule). Map of today's system: `docs/planning/2026-11-29-memory-storylines-map.md`. Workflow: `docs/operations/workflow-v2.md`.

## Global Constraints

Every task includes these. Values are copied from the spec.

- **Migrations:** journal frozen at 0045. New SQL is hand-written, idempotent (BEGIN, `SET LOCAL lock_timeout = '5s'`, `IF NOT EXISTS`, a rollback comment). Next number is **0091** (last on disk: `0090_contract_explanations.sql`). No `drizzle-kit generate`.
- **No AI in step 1.** No model call is added. Spend target for the whole feature stays about $0.05 to $0.10 a night (steps 2 and 3).
- **Master switch** "memory to writers": OFF by default. A missing table, a missing row or a failed read means OFF. With the switch OFF every writer prompt is byte-identical to today's.
- **Who gets what (spec 5.5):** game post and game article: cards of the players named in the top facts (max 4) + top 2 storylines touching this game + club card. Night article and week feature: cards of featured players + top 5 storylines + club card. Scrum asker: the asked player's card + his top 2 storylines + relationship with this reporter. Interview asker: his card + his storylines (absence and return first). Replies (addressed and wire): the speaker's card + the reporter's relationship with him.
- **Size:** card about 150 to 250 tokens (card text cap 600 characters); storyline about 40 tokens. Today's budgets: game post about 14k tokens in, night article about 37k, press writes about 11k. Memory must not crowd the night's own game.
- **Absence:** opens when a member has no game for **10+ days while the club played**. Only members (`MEMBER_CONDITION`), AI goalies out, pinned and AI-deal players out, who played in the active title in the current or previous **club season** (`club_seasons`). A new title launch (no games yet) opens no arc. Ends at the return game (then a "return" arc of about **5** club games), or **30 days after** the club season's `ends_at`.
- **Club Finals:** a run opens when an attempt starts; it ends at elimination or a title; the elimination arc stays "recent" for about **2 weeks**.
- **Trust:** only `fact` and `confirmed` may be stated as plain fact. A `claim` is voiced as "he says". `contradicted` appears only as a storyline. `rejected` never reaches a writer.
- **Press levels** (`player_profiles.press_level`): "out" (Leave me out): no card, no storyline, no event line for that player reaches any writer, whatever was stored. "easy" (Go easy): no criticism-driving storyline or line (slump, contradicted claim, feud side, critical GM note).
- **Naming rule (spec 9.5):** "may name an absent member" does **not** go live in step 1. Posts and articles get memory only about people on the fact sheet (and the club). An asker or a reply writer may name its one conversation partner (it always could).
- **Safety layers stay:** code fact check (numbers must be on the sheet or in the memory block), review pass, hard lines, press levels, crude-word filter. Memory numbers come from `data` and are rendered at read time, so "days away" is always fresh and checkable.
- **Time:** nights run 6 am to 6 am America/Edmonton (`nightKey` in `packages/db/src/news/keys.ts`). The news container runs UTC: never format a date without that rule.
- **Privacy in git:** test fixtures use placeholder names and ids ("Player A"). Real names appear only in task files and operator output.
- **Deploys and live-DB writes are the operator's OK** (workflow 7). Task agents write no live data. This plan has no deploy step inside any task.
- **Checks** (workflow 6): `pnpm format:check` always; `pnpm --filter @eanhl/db build` before any consumer check; typecheck each package touched. `pnpm lint` is red repo-wide: do not use it. **DB tests:** `pnpm --filter @eanhl/db test` does not run `dist/**` two levels deep. Run memory tests by name: `node --test packages/db/dist/news/memory/<file>.test.js` and `node --test packages/db/dist/queries/__tests__/news-memory.test.js`. No Docker: DB-backed tests are "not run"; SQL is pinned with `toSQL()` (see `press-box-storylines.test.ts`).

## Review Focus

Inputs and conditions the spec implies but that are easy to miss. Each line has a test in the task named in brackets.

1. **A player moves to "Leave me out" after events and storylines were stored.** Nothing about him reaches any writer, not in his card, not in a feud storyline of another player or the club card. Expected: his name and numbers are absent from every block. [Task 6, Task 7]
2. **The runner runs twice, or the backfill overlaps a normal pass.** Expected: no new rows, no second storyline, no reopened GM-closed storyline. [Task 8, Task 9]
3. **The memory read fails, the switch is OFF, or there is nothing to say.** Expected: the writer works as today; with the switch OFF the prompt is byte-identical; an empty memory prints no block. [Task 10, 11, 12]
4. **A storyline about an absent member is offered to a post or article writer.** Expected: dropped (naming rule), and listed under "blocked until step 2" in the dry run only. A storyline whose subject is on the sheet passes. [Task 7, Task 14]
5. **Nights and days near the 6 am Edmonton boundary, and a player with 0 or 1 game ever.** Expected: day counts use night keys; no absence for a player with no game in the active title; exactly 9 days is no absence, exactly 10 is. [Task 3]

## File Structure

New pure modules (all in `packages/db/src/news/memory/`, exported through `memory/index.ts`, re-exported by `packages/db/src/news/index.ts`). Task 1 creates every file below as a stub so later tasks never edit the same index file.

| File                      | Responsibility                                                                         | Task |
| ------------------------- | -------------------------------------------------------------------------------------- | ---- |
| `types.ts`                | Vocabulary: kinds, sources, trust, statuses, writers, draft and row interfaces, limits | 1    |
| `dates.ts`                | `nightDaysBetween(a, b)` on Edmonton night keys                                        | 3    |
| `detect-absence.ts`       | `detectAbsences`, `detectReturns`                                                      | 3    |
| `detect-contract-year.ts` | `seasonsLeftOf`, `detectContractYears`                                                 | 3    |
| `detect-finals.ts`        | `detectClubFinals`                                                                     | 4    |
| `detect-feud.ts`          | `detectFeuds`                                                                          | 4    |
| `import-gm-notes.ts`      | `importGmNotes`                                                                        | 4    |
| `storylines.ts`           | `deriveStorylines`, `reconcileStorylines`                                              | 5    |
| `rank.ts`                 | `storylineScore`, `rankStorylines`, freshness penalty                                  | 5    |
| `card.ts`                 | `buildPlayerCard`, `buildClubCard`, trust and press-level filters                      | 6    |
| `render.ts`               | `renderEventLine`, `renderStorylineLine`, `renderCard`, `numbersOfText`                | 6    |
| `assemble.ts`             | `assembleMemory` (per writer: selection, caps, de-duplication, naming rule, numbers)   | 7    |

DB and app files:

| Path                                                          | Responsibility                                                         | Task |
| ------------------------------------------------------------- | ---------------------------------------------------------------------- | ---- |
| `packages/db/migrations/0091_news_memory.sql`                 | 5 tables, hand-written                                                 | 2    |
| `packages/db/src/schema/news-memory.ts` (+ `schema/index.ts`) | Drizzle definitions                                                    | 2    |
| `packages/db/src/queries/news-memory.ts`                      | Journal, storyline, offer and switch reads and writes                  | 8    |
| `packages/db/src/queries/news-memory-sources.ts`              | Detector and card inputs from existing tables                          | 8    |
| `apps/discord/src/memory/pass.ts`, `cli.ts`                   | Runner, hook, backfill CLI                                             | 9    |
| `apps/discord/src/memory/format.ts`, `load.ts`                | One prompt block, number and trust helpers, one loader for all writers | 10   |
| `apps/discord/src/news/{prompts,cycle,store,fact-check}.ts`   | Wire game, article, night, week writers                                | 11   |
| `apps/discord/src/press/*`                                    | Wire scrum, interview, replies                                         | 12   |
| `apps/web/src/app/admin/press-box/memory/`, `memory-*.ts`     | Admin read views and the switch                                        | 13   |
| `apps/discord/src/memory/dryrun-cli.ts`                       | Dry-run harness                                                        | 14   |

## Decision Table (what the spec left open, and my call)

Each is marked **(planner's call)**. The Lead or operator may change any of them before the task starts.

| #   | Question                                   | Call                                                                                                                                                                                                                                                                                                                                                        |
| --- | ------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| D1  | Table names                                | `news_memory_events`, `news_memory_storylines`, `news_memory_storyline_offers`, `news_memory_settings`. **No cards table in step 1** (planner's call): cards are built on read, so a press-level change applies at once and "days since" is never stale. A `news_memory_cards` table comes with prose and pinned lines in step 3.                           |
| D2  | Text writers read                          | Writers never read stored `summary`, `title` or `angle` of detector rows. They read lines rendered from `kind` + `data` at assembly time (fresh days, checkable numbers). Exceptions: `gm` storylines and `gm_note` events (admin-typed text). (planner's call)                                                                                             |
| D3  | How "covered" is counted                   | Writer output has no field for "storyline used", and adding one touches every output schema. So coverage = **offered** (shown to a writer) in the last 7 days, non-test, from `news_memory_storyline_offers`. The freshness penalty then rotates storylines even when the model ignores one. (planner's call)                                               |
| D4  | Where the runner lives and how it is gated | In the `news` service loop (`apps/discord/src/news-main.ts` calls `runMemoryPass` after each cycle). Env `NEWS_MEMORY_PASS` (default `0`) gates writing. The DB switch gates only what writers receive. (planner's call)                                                                                                                                    |
| D5  | Storylines derive from events              | `deriveStorylines(events, ctx)` is a pure function of the stored events plus a small context, so the backfill is the same code as a normal pass and re-running is safe. State-like storylines (absence, contract year, feud) resolve when their event trail says so. (planner's call)                                                                       |
| D6  | GM notes persist                           | Imported as `gm_note` events (trust `fact`), expire after **30 days** (planner's call; spec 9.2 says "until it expires or the GM removes it"). A note flagged `critical` is dropped for "easy" players. Crude text is not imported.                                                                                                                         |
| D7  | The pinned storyline                       | Mirrored as a `gm` storyline (`dedupeKey` `gm:pin:<id>`, importance 5). The four writers that already get the pinned block are de-duplicated against it; week feature, interview and replies get it through memory. (planner's call)                                                                                                                        |
| D8  | Feud detection                             | From `news_press_relationships` levels now (`listRelationships`). Opens at `feud` or `war`; heals when the level is `neutral`, `warm`, `fan` or `glazing` (not `simmering`: avoids flapping). The start time is the detection night (relationship history is not stored). (planner's call)                                                                  |
| D9  | Contract year                              | Computed in the db package with the same three formulas as `apps/web/src/lib/contracts/seasons.ts` (`seasonsLeft`, `contractState`, `currentSeasonIndex`), with a parity test. AI deals and AI goalies excluded. (planner's call)                                                                                                                           |
| D10 | Absence window for "active member"         | Members with at least one counted game (`result <> 'DNF'`) in the **active title** since the start of the previous club season of that title (the current season's start when it is season 1). A member with no game in the active title is not active. (planner's call)                                                                                    |
| D11 | Condemnation and signing items             | Not in the spec 5.5 table, so not wired in step 1. Listed for step 3. (planner's call)                                                                                                                                                                                                                                                                      |
| D12 | Fact-sheet ranking demotion (spec 9.3)     | Spec rollout puts "freshness ranking" in step 3. Step 1 builds the storyline freshness penalty only; `rank-facts.ts` is not touched. (planner's call)                                                                                                                                                                                                       |
| D14 | Club Finals outcome after the 2-week arc   | The storyline ages out after 14 days (spec), but the club card keeps **one line** with the latest Club Finals outcome of the current club season ("eliminated in round 4, attempt 3") with no age limit. Without it the 2026-11-12 elimination (already past 14 days at go-live) would never be remembered, which spec section 7 asks for. (planner's call) |
| D13 | `NEWS_RULES_VERSION` bump                  | Not in any task. The Lead bumps it in the go-live commit when the switch is first turned ON, because the prompt text only changes then.                                                                                                                                                                                                                     |

## Task Overview

Size: S about 1 to 2 h, M about 3 to 4 h, L about 5 to 6 h of one task agent. At most 3 task agents run at once (workflow 9).

| #   | Task                                                     | Lane     | Size | Risk   | Needs     | Wave |
| --- | -------------------------------------------------------- | -------- | ---- | ------ | --------- | ---- |
| 1   | Memory vocabulary and module stubs                       | Queries  | S    | low    | none      | 1    |
| 2   | Migration 0091 and Drizzle schema                        | Database | M    | high   | 1         | 2    |
| 3   | Detectors: absence, return, contract year                | Queries  | M    | medium | 1         | 2    |
| 4   | Detectors: Club Finals, feud, GM-note import             | Queries  | M    | medium | 1         | 2    |
| 5   | Storyline derive, reconcile, rank (freshness)            | Queries  | M    | medium | 1         | 2    |
| 6   | Cards, trust rules, press levels, rendering              | Queries  | M    | medium | 1         | 2    |
| 7   | Assembly per writer (caps, de-dup, naming rule, numbers) | Queries  | M    | medium | 5, 6      | 3    |
| 8   | DB access layer and detector sources                     | Queries  | L    | medium | 1, 2      | 3    |
| 9   | Runner, hook and backfill CLI                            | Discord  | M    | medium | 3-6, 8    | 4    |
| 10  | Writer loader and prompt formatting                      | Discord  | M    | medium | 7, 8      | 4    |
| 11  | Wire news writers (game, article, night, week)           | Discord  | L    | medium | 10        | 5    |
| 12  | Wire press writers (scrum, interview, replies)           | Discord  | L    | medium | 10        | 5    |
| 13  | Admin views and the master switch                        | Web      | L    | medium | 6, 8      | 4    |
| 14  | Dry-run harness and backfill acceptance                  | Discord  | M    | medium | 9, 11, 12 | 6    |

**Parallel groups (no two tasks in a group edit the same file):**

- Wave 1: Task 1 alone.
- Wave 2: Tasks 2, 3, 4, 5, 6 are file-disjoint. Run three at once, for example 2 + 3 + 4, then 5 + 6 (Task 2 first because it waits for the operator gate).
- Wave 3: Tasks 7 and 8 together (7 needs 5 and 6; 8 needs 2).
- Wave 4: Tasks 9, 10 and 13 together (9 needs 3 to 6 and 8; 10 needs 7 and 8; 13 needs 6 and 8).
- Wave 5: Tasks 11 and 12 together (11 edits only `apps/discord/src/news/`; 12 only `apps/discord/src/press/`).
- Wave 6: Task 14 alone.

**Total:** about 58 task-agent hours (1 + 3 + 4 + 4 + 4 + 4 + 4 + 5 + 4 + 3 + 6 + 6 + 6 + 4 = 58). With 3 agents in parallel: about 24 to 28 hours of wall time, plus Lead merges and Verifier passes (about 8 hours) and the operator's gates (migration, backfill, dry-run sign-off, switch).

**Shared vocabulary used by every task below** (full definitions in Task 1): `MemoryEventDraft`, `MemoryEvent`, `StorylineDraft`, `MemoryStoryline`, `MemoryWriter`, `MEMORY_LIMITS`. `PressLevel` is `'full' | 'easy' | 'out'` from `packages/db/src/schema/press-levels.ts`. `ReporterId` is from `packages/db/src/news/reporters.ts`.

---

### Task 1: Memory vocabulary and module stubs

Task file: `docs/tasks/2026-11-29-queries-memory-s1-vocab.md`. Slug `memory-s1-vocab`.

**Lane:** Queries. **Risk:** low. **Operator gate before merge:** no. **Needs a deploy:** no.
**May edit:** `packages/db/src/news/memory/` (new), `packages/db/src/news/index.ts`.
**Parallel:** none (everything waits for it).

**Files:**

- Create: `packages/db/src/news/memory/types.ts`, `packages/db/src/news/memory/index.ts`, `packages/db/src/news/memory/types.test.ts`
- Create (stubs, each `export {}` plus a one-line purpose comment): `dates.ts`, `detect-absence.ts`, `detect-contract-year.ts`, `detect-finals.ts`, `detect-feud.ts`, `import-gm-notes.ts`, `storylines.ts`, `rank.ts`, `card.ts`, `render.ts`, `assemble.ts`
- Modify: `packages/db/src/news/index.ts` (add `export * from './memory/index.js'`)

**Interfaces:**

- Produces (all exported from `types.ts`; no ORM import, so the web client can use them):

```ts
export const MEMORY_EVENT_KINDS = [
  // built in step 1
  'absence_started',
  'return_game',
  'club_finals_run_started',
  'club_finals_round_won',
  'club_finals_eliminated',
  'club_finals_won',
  'contract_year',
  'feud_started',
  'feud_healed',
  'gm_note',
  // reserved for steps 2 and 3 (in the CHECK now, so no later constraint change)
  'claim',
  'claim_contradicted',
  'position_played',
  'streak_context',
  'record_chase',
  'slump',
  'contract_signed',
  'contract_expired',
  'gm_admin_event',
] as const
export type MemoryEventKind = (typeof MEMORY_EVENT_KINDS)[number]
export const MEMORY_SOURCES = [
  'game_data',
  'contract',
  'relationship',
  'club_finals',
  'press_answer',
  'gm_note',
  'gm_admin',
  'news_item',
] as const
export type MemorySource = (typeof MEMORY_SOURCES)[number]
export const MEMORY_TRUST = ['fact', 'claim', 'contradicted', 'confirmed', 'rejected'] as const
export type MemoryTrust = (typeof MEMORY_TRUST)[number]
export const STORYLINE_KINDS = [
  'absence',
  'return',
  'position_change',
  'contract_year',
  'club_finals',
  'streak_context',
  'feud',
  'record_chase',
  'slump',
  'claim_contradicted',
  'gm',
] as const
export type StorylineKind = (typeof STORYLINE_KINDS)[number]
export const STORYLINE_STATUSES = ['building', 'peaking', 'resolved'] as const
export type StorylineStatus = (typeof STORYLINE_STATUSES)[number]
export const MEMORY_WRITERS = [
  'game_post',
  'game_article',
  'night',
  'week',
  'scrum',
  'interview',
  'reply',
] as const
export type MemoryWriter = (typeof MEMORY_WRITERS)[number]

export interface MemoryEventDraft {
  dedupeKey: string // idempotency key, unique
  kind: MemoryEventKind
  source: MemorySource
  trust: MemoryTrust
  occurredAt: Date
  night: string | null // YYYY-MM-DD
  matchId: number | null
  gameTitleId: number | null
  subjectPlayerIds: number[]
  subjectClub: boolean
  subjectReporter: ReporterId | null
  summary: string // 1..240 chars, admin-facing
  data: Record<string, unknown>
  importance: 1 | 2 | 3 | 4 | 5
  expiresAt: Date | null
}
export interface MemoryEvent extends MemoryEventDraft {
  id: number
}

export interface StorylineDraft {
  dedupeKey: string
  kind: StorylineKind
  status: StorylineStatus
  title: string // 1..80 chars
  angle: string // 0..300 chars
  subjectPlayerIds: number[]
  subjectClub: boolean
  subjectReporter: ReporterId | null
  openedAt: Date
  lastEventAt: Date
  ageOutAt: Date | null // null = no end set
  importance: 1 | 2 | 3 | 4 | 5
  data: Record<string, unknown>
  eventKeys: string[] // dedupeKeys of the linked events
}
export interface MemoryStoryline extends Omit<StorylineDraft, 'eventKeys'> {
  id: number
  eventIds: number[]
  resolvedAt: Date | null
  closedByGm: boolean
  gmPriority: number // 0 default; the mirrored pin gets 2
}

export const MEMORY_LIMITS = {
  cardChars: 600,
  storylineChars: 200,
  blockChars: { game: 1800, article: 3500, ask: 1500, reply: 900 },
  absenceMinDays: 10,
  returnArcGames: 5,
  finalsRecentDays: 14,
  absenceAfterSeasonDays: 30,
  gmNoteDays: 30,
  offersWindowDays: 7,
  gamePlayers: 4,
  gameStorylines: 2,
  nightStorylines: 5,
  askStorylines: 2,
} as const
```

- [ ] **Step 1: Write the failing test** `types.test.ts`: `MEMORY_EVENT_KINDS` has no duplicates and every storyline kind used by detectors (`absence`, `return`, `contract_year`, `club_finals`, `feud`, `gm`) is in `STORYLINE_KINDS`; `MEMORY_LIMITS.absenceMinDays === 10`, `returnArcGames === 5`, `finalsRecentDays === 14`, `absenceAfterSeasonDays === 30`; `MEMORY_TRUST` equals `['fact','claim','contradicted','confirmed','rejected']`.
- [ ] **Step 2: Run it, expect FAIL** (module missing): `pnpm --filter @eanhl/db build; node --test packages/db/dist/news/memory/types.test.js`
- [ ] **Step 3: Implement `types.ts`** with the block above; `index.ts` re-exports every file in the table (`export * from './types.js'` and each stub). Stubs export nothing yet. Add the one export line to `news/index.ts`.
- [ ] **Step 4: Run, expect PASS**; then `pnpm --filter @eanhl/db typecheck` and `pnpm format:check`.
- [ ] **Step 5: Commit** `feat(db): memory vocabulary and module stubs`

---

### Task 2: Migration 0091 and Drizzle schema

Task file: `docs/tasks/2026-11-29-database-memory-s1-schema.md`. Slug `memory-s1-schema`.

**Lane:** Database. **Risk:** high (migration). **Operator gate before merge:** yes. **Needs a deploy:** no code reads the tables until Task 8 ships; the Lead applies the SQL later (see Rollout). **Codex second opinion:** yes (live migration, workflow 7). **Helper model:** Opus (migrations).
**May edit:** `packages/db/migrations/0091_news_memory.sql`, `packages/db/src/schema/news-memory.ts`, `packages/db/src/schema/index.ts`, `packages/db/src/schema/news-press-box.ts` (add audit kind `memory_switch` only), `packages/db/src/queries/__tests__/news-memory-schema.test.ts`.
**Parallel with:** 3, 4, 5, 6 (no shared file).

**Files:**

- Create: `packages/db/migrations/0091_news_memory.sql`, `packages/db/src/schema/news-memory.ts`, `packages/db/src/queries/__tests__/news-memory-schema.test.ts`
- Modify: `packages/db/src/schema/index.ts`, `packages/db/src/schema/news-press-box.ts` (`PRESS_BOX_AUDIT_KINDS` gets `'memory_switch'`; that table has no kind CHECK, so no SQL)

**Interfaces:**

- Consumes: kind lists from Task 1 (`MEMORY_EVENT_KINDS`, `MEMORY_SOURCES`, `MEMORY_TRUST`, `STORYLINE_KINDS`, `STORYLINE_STATUSES`, `MEMORY_WRITERS`) imported as types and used to build CHECK lists the same way `news-relationships.ts` builds `REPORTER_LIST`.
- Produces tables and Drizzle exports (`newsMemoryEvents`, `newsMemoryStorylines`, `newsMemoryStorylineOffers`, `newsMemorySettings`; row types `NewsMemoryEventRow`, `NewsMemoryStorylineRow`):
  - `news_memory_events`: `id bigserial pk`; `dedupe_key text not null` (unique index); `kind text`, `source text`, `trust text` (CHECKs on the lists); `occurred_at timestamptz not null`; `night date null`; `match_id bigint null references matches(id) on delete set null`; `game_title_id integer null references game_titles(id)`; `subject_player_ids integer[] not null default '{}'`; `subject_club boolean not null default false`; `subject_reporter text null` (CHECK on the 9 reporter ids, same list as `news_press_relationships`); `summary text not null` (CHECK 1..240); `data jsonb not null default '{}'`; `importance smallint not null` (CHECK 1..5); `expires_at timestamptz null`; `created_at timestamptz not null default now()`; `created_by text not null default 'detector'`. CHECK: at least one subject (`cardinality(subject_player_ids) > 0 or subject_club or subject_reporter is not null`). Indexes: `(occurred_at desc)`, `(kind, occurred_at desc)`, GIN on `subject_player_ids`.
  - `news_memory_storylines`: `id bigserial pk`; `dedupe_key text not null` unique; `kind`, `status` (CHECKs); `title text` (CHECK 1..80); `angle text not null default ''` (CHECK <= 300); `subject_player_ids integer[]`, `subject_club boolean`, `subject_reporter text` as above; `opened_at`, `last_event_at timestamptz not null`; `age_out_at timestamptz null`; `resolved_at timestamptz null`; `closed_by_gm boolean not null default false`; `gm_priority smallint not null default 0` (CHECK 0..3); `importance smallint` (CHECK 1..5); `data jsonb`; `event_ids bigint[] not null default '{}'`; `created_at`, `updated_at`. Indexes: `(age_out_at)`, GIN on `subject_player_ids`.
  - `news_memory_storyline_offers`: `id bigserial pk`; `storyline_id bigint not null references news_memory_storylines(id) on delete cascade`; `writer text not null` (CHECK on `MEMORY_WRITERS`); `offered_at timestamptz not null default now()`; `is_test boolean not null default false`; index `(storyline_id, offered_at desc)`.
  - `news_memory_settings`: one row (`id integer pk default 1`, CHECK `id = 1`), `to_writers boolean not null default false`, `updated_at`. `INSERT ... ON CONFLICT DO NOTHING` seeds the row OFF (same form as `news_background_settings`, 0084).

- [ ] **Step 1: Write the failing test** `news-memory-schema.test.ts` (pattern: `contracts.test.ts`, which reads the SQL file and `getTableConfig`): for each of the four tables, every Drizzle check name and index name appears in the SQL text; the SQL has `BEGIN;`, `SET LOCAL lock_timeout = '5s';`, `COMMIT;`, a `ROLLBACK` comment block and a `HOW TO APPLY` block; every `CREATE TABLE` and `CREATE INDEX` has `IF NOT EXISTS`; code lines (comments removed) match no `DELETE`, `TRUNCATE`, `DROP TABLE`, `DROP COLUMN`; the only `INSERT INTO` is `"news_memory_settings"`; the SQL kind lists equal the Task 1 constants (build the expected `IN (...)` string from the constants); `'memory_switch'` is in `PRESS_BOX_AUDIT_KINDS`.
- [ ] **Step 2: Run, expect FAIL:** `pnpm --filter @eanhl/db build; node --test packages/db/dist/queries/__tests__/news-memory-schema.test.js`
- [ ] **Step 3: Write `news-memory.ts`** (Drizzle, follow `schema/news-storylines.ts` style), add `export * from './news-memory.js'` to `schema/index.ts`, add the audit kind.
- [ ] **Step 4: Write `0091_news_memory.sql`** in the 0088 to 0090 form: header "What it adds", "HOW TO APPLY - HAND-APPLIED (journal frozen at 0045)" with the `docker exec -i ... psql -v ON_ERROR_STOP=1` line, "DEPLOY ORDER: apply this migration, then deploy web, then the news service (old code ignores the tables)", rollback comment (`DROP TABLE IF EXISTS` for the four tables in reverse order). CHECKs in `DO $$ BEGIN ... DROP CONSTRAINT IF EXISTS ...; ADD CONSTRAINT ...; END $$;` blocks.
- [ ] **Step 5: Run the test, expect PASS.** Then `pnpm --filter @eanhl/db typecheck`, `pnpm format:check`.
- [ ] **Step 6: Report "not run on a real database"** (no Docker). The Lead's dry check on live is in Rollout step 2 (a `BEGIN ... ROLLBACK` run, operator OK).
- [ ] **Step 7: Commit** `feat(db): news memory tables (migration 0091)`

---

### Task 3: Detectors: absence, return, contract year

Task file: `docs/tasks/2026-11-29-queries-memory-s1-detect-absence.md`. Slug `memory-s1-detect-absence`.

**Lane:** Queries. **Risk:** medium. **Operator gate before merge:** no. **Needs a deploy:** no.
**May edit:** `packages/db/src/news/memory/dates.ts`, `detect-absence.ts`, `detect-contract-year.ts` and their `.test.ts` files.
**Parallel with:** 2, 4, 5, 6.

**Files:** Create/fill: `dates.ts`, `detect-absence.ts`, `detect-contract-year.ts`, `dates.test.ts`, `detect-absence.test.ts`, `detect-contract-year.test.ts`.

**Interfaces:**

- Consumes: `MemoryEventDraft`, `MEMORY_LIMITS` (Task 1); `nightKey(playedAt: Date): string` from `../keys.js`.
- Produces:

```ts
// dates.ts
export function nightDaysBetween(from: Date, to: Date): number // whole Edmonton nights, to - from

// detect-absence.ts
export interface CountedGame {
  matchId: number
  playedAt: Date
}
export interface MemberGames {
  playerId: number
  name: string
  games: CountedGame[]
} // asc, counted, active title, inside the window
export interface AbsenceInput {
  now: Date
  gameTitleId: number
  clubGames: CountedGame[] // asc, same title and window
  members: MemberGames[] // active members only (the source filters, Task 8)
}
export function detectAbsences(input: AbsenceInput): MemoryEventDraft[] // kind 'absence_started'
export function detectReturns(input: AbsenceInput): MemoryEventDraft[] // kind 'return_game'

// detect-contract-year.ts
export function seasonsLeftOf(length: number, signedIndex: number, currentIndex: number): number
export interface ContractYearInput {
  contractId: number
  playerId: number
  name: string
  lengthYears: number
  signedSeasonIndex: number
  currentSeasonIndex: number
  seasonStartsAt: Date
  seasonEndsAt: Date | null
  contractType: 'entry-level' | 'two-way' | 'one-way'
  capHit: number
}
export function detectContractYears(inputs: ContractYearInput[], now: Date): MemoryEventDraft[] // kind 'contract_year'
```

Event contract (tests pin it):

- `absence_started`: `dedupeKey = absence_started:<playerId>:<lastMatchId>`; `occurredAt` = his last game's `playedAt`; `source 'game_data'`, `trust 'fact'`, `importance 3`; `data = { lastMatchId, lastNight, daysAway, clubGamesSince }` (`daysAway` is as of `now`, informational only; writers get a fresh count at read time).
- `return_game`: `dedupeKey = return_game:<playerId>:<returnMatchId>`; `occurredAt` = the return game's `playedAt`; `data = { returnMatchId, previousMatchId, gapDays, clubGamesMissed }`; a return needs a gap of **10+ nights** between two consecutive games of the member with **at least one club game inside the gap**.
- `contract_year`: `dedupeKey = contract_year:<playerId>:<contractId>:<currentSeasonIndex>`; emitted only when `seasonsLeftOf(...) === 1`; `occurredAt = seasonStartsAt`; `source 'contract'`; `importance 2`; `data = { contractId, seasonIndex: currentSeasonIndex, seasonsLeft: 1, capHit, contractType, seasonEndsAt }`.

- [ ] **Step 1: Write failing tests.**
  - `dates.test.ts`: a game at `2026-11-08T23:00:00-07:00` and `now = 2026-11-29T09:00:00-07:00` give 21; a game at 05:59 Edmonton belongs to the previous night (`nightDaysBetween(2026-11-09T05:59-07:00, 2026-11-09T06:01-07:00) === 1`); same night is 0.
  - `detect-absence.test.ts`: (a) a member with last game 10 nights before `now`, and a club game after it, gives one event; 9 nights gives none (Review Focus 5); (b) no club game after his last game gives none; (c) a member with 0 games and one with 1 game give none; (d) `clubGames` empty (new title launch) gives none; (e) two calls return deep-equal results (idempotent keys); (f) `detectReturns`: gap 10 with a club game inside gives one event, gap 9 none, gap 12 with no club game inside none; (g) every `summary` is 1..240 chars with no crude test needed.
  - `detect-contract-year.test.ts`: `seasonsLeftOf(3, 2, 4) === 1`, `(3, 2, 5) === 0`, `(3, 2, 2) === 3`, `(1, 5, 4) === 1` (current before signed counts as no time passed); parity table of 6 cases equal to the web formula `Math.max(0, length - Math.max(0, current - signed))`; a deal with 1 season left gives one event; 2 left or 0 left gives none; two calls deep-equal.
- [ ] **Step 2: Run, expect FAIL:** `pnpm --filter @eanhl/db build; node --test packages/db/dist/news/memory/dates.test.js packages/db/dist/news/memory/detect-absence.test.js packages/db/dist/news/memory/detect-contract-year.test.js`
- [ ] **Step 3: Implement `nightDaysBetween`** by comparing `nightKey` strings as UTC dates (same method as `daysSinceNight` in `apps/discord/src/press/interview-absence.ts`; do not import it, it lives in the discord app).
- [ ] **Step 4: Implement `detectAbsences`, `detectReturns`** per the event contract. Summaries: "<name> has not played since <lastNight>" and "<name> is back after <gapDays> days away".
- [ ] **Step 5: Implement `seasonsLeftOf` and `detectContractYears`.** Comment that the formula mirrors `apps/web/src/lib/contracts/seasons.ts` (`seasonsLeft`).
- [ ] **Step 6: Run, expect PASS;** typecheck `@eanhl/db`; `pnpm format:check`.
- [ ] **Step 7: Commit** `feat(db): memory detectors for absence, return and contract year`

---

### Task 4: Detectors: Club Finals, feud, GM-note import

Task file: `docs/tasks/2026-11-29-queries-memory-s1-detect-finals-feud.md`. Slug `memory-s1-detect-finals-feud`.

**Lane:** Queries. **Risk:** medium. **Operator gate before merge:** no. **Needs a deploy:** no.
**May edit:** `packages/db/src/news/memory/detect-finals.ts`, `detect-feud.ts`, `import-gm-notes.ts` and their `.test.ts` files.
**Parallel with:** 2, 3, 5, 6.

**Interfaces:**

- Consumes: `MemoryEventDraft`, `MEMORY_LIMITS` (Task 1); `RelLevel` and `REL_LEVELS` from `../relationships.js`; `nightKey` from `../keys.js`; `ReporterId`; `PressLevel`.
- Produces:

```ts
// detect-finals.ts
export interface FinalsGameInput {
  matchId: number
  playedAt: Date
  round: number
  roundWon: boolean
  eliminated: boolean
  finalWon: boolean
}
export interface FinalsAttemptInput {
  gameTitleId: number
  attempt: number
  startedAt: Date
  endedAt: Date
  status: 'active' | 'eliminated' | 'final_won'
  roundReached: number
  roundsWon: number
  wins: number
  losses: number
  lastMatchId: number
  games: FinalsGameInput[] // asc by playedAt
}
export function detectClubFinals(attempts: FinalsAttemptInput[]): MemoryEventDraft[]

// detect-feud.ts
export interface FeudInput {
  playerId: number
  name: string
  reporter: ReporterId
  level: RelLevel
  lastEventAt: Date
}
export interface OpenFeud {
  playerId: number
  reporter: ReporterId
}
export function detectFeuds(args: {
  rows: FeudInput[]
  openFeuds: OpenFeud[]
  now: Date
}): MemoryEventDraft[]

// import-gm-notes.ts
export interface GmNoteInput {
  id: number
  playerId: number | null
  matchId: number | null
  night: string
  note: string
  critical: boolean
  status: 'active' | 'refused' | 'cancelled'
  isTest: boolean
  createdAt: Date
}
export function importGmNotes(
  notes: GmNoteInput[],
  now: Date,
  isCrude: (text: string) => boolean,
): MemoryEventDraft[]
```

Event contract:

- Club Finals (all `source 'club_finals'`, `trust 'fact'`, `subjectClub true`, `subjectPlayerIds []`): `club_finals_run_started` key `finals_started:<titleId>:<attempt>`, `occurredAt = startedAt`, importance 3; `club_finals_round_won` key `finals_round_won:<titleId>:<attempt>:<round>`, `occurredAt` = that game's `playedAt`, `data { round, matchId }`, importance 3; `club_finals_eliminated` key `finals_eliminated:<titleId>:<attempt>`, `occurredAt = endedAt`, `data { round: roundReached, matchId: lastMatchId, wins, losses }`, importance 5; `club_finals_won` key `finals_won:<titleId>:<attempt>`, importance 5. An `active` attempt has no terminal event.
- Feud: a row at level `feud` or `war` with no entry in `openFeuds` gives `feud_started`, key `feud_started:<playerId>:<reporter>:<nightKey(now)>`, `occurredAt = lastEventAt`, `source 'relationship'`, `subjectPlayerIds [playerId]`, `subjectReporter reporter`, `data { level }`, importance 4 (war) or 3 (feud). An open feud whose row is missing or whose level is `neutral`, `warm`, `fan` or `glazing` gives `feud_healed`, key `feud_healed:<playerId>:<reporter>:<nightKey(now)>`. `simmering` and still-`feud`/`war` rows give nothing new.
- GM notes: `status 'active'`, `isTest false`, not crude: key `gm_note:<id>`, kind `gm_note`, `source 'gm_note'`, `trust 'fact'`, `summary = note` (cut to 240), `occurredAt = createdAt`, `expiresAt = createdAt + MEMORY_LIMITS.gmNoteDays`, subjects: the player, or the club when `playerId` is null, `data { critical, matchId, noteId: id }`, importance 3.

- [ ] **Step 1: Write failing tests.**
  - `detect-finals.test.ts` (placeholder ids): an eliminated attempt in round 4 gives run_started, one round_won per won round (3), and one eliminated with `data.round === 4` and the last match id; an `active` attempt gives run_started and round_won events only; a `final_won` attempt gives `club_finals_won`; keys are stable across two calls; an empty list gives none.
  - `detect-feud.test.ts`: war and feud rows give events (importance 4 and 3); simmering gives none; a row at feud with an open feud gives none; an open feud with level `neutral` gives `feud_healed`; an open feud with no row gives `feud_healed`; the key changes with the night, the pair does not collide with another reporter.
  - `import-gm-notes.test.ts`: a refused, cancelled or test note gives none; a crude note (stub `isCrude` returns true) gives none; a club-wide note (`playerId null`) has `subjectClub true`; `expiresAt` is exactly 30 days after `createdAt`; `critical` is carried in `data`; a 400-char note is cut to 240.
- [ ] **Step 2: Run, expect FAIL:** `pnpm --filter @eanhl/db build; node --test packages/db/dist/news/memory/detect-finals.test.js packages/db/dist/news/memory/detect-feud.test.js packages/db/dist/news/memory/import-gm-notes.test.js`
- [ ] **Step 3: Implement the three functions** per the event contract.
- [ ] **Step 4: Run, expect PASS;** typecheck; `pnpm format:check`.
- [ ] **Step 5: Commit** `feat(db): memory detectors for Club Finals, feuds and GM notes`

---

### Task 5: Storyline derive, reconcile and rank (freshness penalty)

Task file: `docs/tasks/2026-11-29-queries-memory-s1-storylines.md`. Slug `memory-s1-storylines`.

**Lane:** Queries. **Risk:** medium. **Operator gate before merge:** no. **Needs a deploy:** no.
**May edit:** `packages/db/src/news/memory/storylines.ts`, `rank.ts`, `storylines.test.ts`, `rank.test.ts`.
**Parallel with:** 2, 3, 4, 6.

**Interfaces:**

- Consumes: `MemoryEvent`, `MemoryStoryline`, `StorylineDraft`, `MEMORY_LIMITS` (Task 1).
- Produces:

```ts
// storylines.ts
export interface DeriveContext {
  now: Date
  currentSeasonIndex: number | null
  currentSeasonEndsAt: Date | null
  approvedContractIds: ReadonlySet<number> // deals still approved
  clubGameTimes: Date[] // counted club games of the active title, asc
  gmPin: { id: number; title: string; angle: string; pinnedAt: Date } | null // from news_storylines (0085)
}
export function deriveStorylines(events: MemoryEvent[], ctx: DeriveContext): StorylineDraft[]

export interface ReconcilePlan {
  upserts: StorylineDraft[] // create or refresh (never touches closed_by_gm or gm_priority)
  resolve: { dedupeKey: string; resolvedAt: Date; ageOutAt: Date | null }[]
}
export function reconcileStorylines(
  existing: MemoryStoryline[],
  drafts: StorylineDraft[],
  now: Date,
): ReconcilePlan

// rank.ts
export const FRESHNESS_PENALTY_PER_COVER = 8
export const FRESHNESS_MAX_COVERS = 4
export interface RankContext {
  now: Date
  subjectsInScope: ReadonlySet<number>
  coveredLast7d: ReadonlyMap<number, number>
}
export function storylineScore(s: MemoryStoryline, ctx: RankContext): number
export function rankStorylines(
  list: MemoryStoryline[],
  ctx: RankContext,
  max: number,
): MemoryStoryline[]
```

Rules (tests pin each):

- **absence:** one storyline per `absence_started` event with no later `return_game` for the same player. Key `absence:<playerId>:<lastMatchId>`. Status `building`, or `peaking` when 21+ nights away. `ageOutAt = ctx.currentSeasonEndsAt + 30 days` when known, else null. With a later `return_game`: the absence storyline is `resolved` (a `resolve` entry), and a **return** storyline opens: key `return:<playerId>:<returnMatchId>`, status `peaking`, `ageOutAt` = the playedAt of the 5th club game after the return (`MEMORY_LIMITS.returnArcGames`), or null while fewer than 5 have been played.
- **contract_year:** open iff the event's `data.seasonIndex === ctx.currentSeasonIndex` and `data.contractId` is in `approvedContractIds`; status `building`; `ageOutAt = data.seasonEndsAt` (null when unknown). Otherwise resolved.
- **club_finals:** one per attempt, key `club_finals:<titleId>:<attempt>`; without a terminal event: `building` (`peaking` from round 3); with eliminated or won: `resolved` with `ageOutAt = occurredAt + 14 days`. A resolved arc whose `ageOutAt` is already past `now` is not created (reconcile only resolves an existing row).
- **feud:** open from the latest `feud_started` of a pair with no later `feud_healed`; key `feud:<playerId>:<reporter>`; `subjectReporter` set; status `peaking` for importance 4 (war), else `building`; healed gives `resolved`, `ageOutAt = now + 7 days`.
- **gm:** the mirrored pin: key `gm:pin:<id>`, kind `gm`, importance 5, `subjectClub true`, `title`/`angle` as typed. Not derived when `gmPin` is null (an existing one is resolved).
- **Reconcile:** a draft with a new key is an upsert; an existing open row of a state kind (absence, contract_year, feud, gm) with no matching draft is resolved (`resolvedAt = now`, `ageOutAt` = now + 7 days, 14 for Club Finals); a row with `closedByGm` is never reopened or refreshed; an unchanged draft is not in `upserts` (so `updated_at` does not churn).
- **Score** = `10 * importance + 20 * gmPriority + recency + scope - penalty`, where `recency = max(0, 20 - 20 * nightsSinceLastEvent / 14)` (rounded), `scope = 30` when any subject player is in `subjectsInScope` or the storyline is club-wide and `subjectsInScope` is non-empty, 0 otherwise, `penalty = FRESHNESS_PENALTY_PER_COVER * min(covers, FRESHNESS_MAX_COVERS)`, and a `resolved` status subtracts 10. Ties go to the lower id.

- [ ] **Step 1: Write failing tests** (`storylines.test.ts`, `rank.test.ts`), all with placeholder ids:
  - absence without return is open with the right key and `peaking` at 21 nights; with a later return it resolves and a return arc opens; the return arc `ageOutAt` is the 5th later club game's time and null with 4 games.
  - Club Finals: eliminated 3 days ago is `resolved` with `ageOutAt` = event + 14 days; eliminated 20 days ago creates nothing.
  - contract year resolves when the deal id leaves `approvedContractIds` or the season index moves on.
  - feud opens, heals, and a healed one is `resolved`.
  - reconcile: a `closedByGm` row is never in `upserts`; a second reconcile of the same drafts returns an empty plan (idempotent, Review Focus 2).
  - rank: the same storyline covered 0, 2 and 5 times scores `base`, `base - 16`, `base - 32` (cap at 4); an in-scope storyline beats an out-of-scope one of equal importance; the mirrored pin (priority 2) beats a normal importance-4 storyline; `rankStorylines(list, ctx, 2)` returns at most 2 and is stable on ties.
- [ ] **Step 2: Run, expect FAIL:** `pnpm --filter @eanhl/db build; node --test packages/db/dist/news/memory/storylines.test.js packages/db/dist/news/memory/rank.test.js`
- [ ] **Step 3: Implement `deriveStorylines`** (group events by player, pair and attempt; no I/O) and **`reconcileStorylines`** per the rules.
- [ ] **Step 4: Implement `storylineScore` and `rankStorylines`** with the constants above exported.
- [ ] **Step 5: Run, expect PASS;** typecheck; `pnpm format:check`.
- [ ] **Step 6: Commit** `feat(db): memory storyline lifecycle and ranking`

---

### Task 6: Cards, trust rules, press levels, rendering

Task file: `docs/tasks/2026-11-29-queries-memory-s1-cards.md`. Slug `memory-s1-cards`.

**Lane:** Queries. **Risk:** medium. **Operator gate before merge:** no. **Needs a deploy:** no.
**May edit:** `packages/db/src/news/memory/card.ts`, `render.ts`, `card.test.ts`, `render.test.ts`.
**Parallel with:** 2, 3, 4, 5.

**Interfaces:**

- Consumes: `MemoryEvent`, `MemoryStoryline`, `MemoryTrust`, `MEMORY_LIMITS` (Task 1); `PressLevel`; `RelLevel`, `levelForPress` from `../relationships.js`; `ReporterId`, `REPORTERS`.
- Produces:

```ts
// card.ts
export interface CardPlayerInput {
  playerId: number
  name: string
  pressLevel: PressLevel
  position: 'F' | 'D' | 'G' | null
  role: string | null // clubRoleLabel
  deal: {
    typeText: string
    capText: string
    seasonsLeft: number
    state: 'active' | 'contract-year' | 'free-agent'
  } | null
  lastGame: { matchId: number; playedAt: Date } | null
}
export interface CardInputs {
  player: CardPlayerInput
  events: MemoryEvent[] // journal events whose subjects include the player
  storylines: MemoryStoryline[] // active storylines whose subjects include the player
  relationships: { reporter: ReporterId; level: RelLevel }[] // levels now, from listRelationships
}
export interface CardLine {
  kind: 'identity' | 'deal' | 'last_game' | 'storyline' | 'event' | 'relationship' | 'gm_note'
  text: string
  ref: string
} // ref = stable key for de-duplication, e.g. 'storyline:12', 'gm_note:7', 'relationship:5:pettibone', 'deal:5'
export interface MemoryCard {
  subject: { kind: 'player'; playerId: number; name: string } | { kind: 'club' }
  lines: CardLine[]
  storylineIds: number[]
}
export function buildPlayerCard(inputs: CardInputs, now: Date): MemoryCard | null // null for press level 'out'
export interface ClubCardInputs {
  seasonLabel: string | null
  storylines: MemoryStoryline[]
  events: MemoryEvent[]
}
export function buildClubCard(inputs: ClubCardInputs, now: Date): MemoryCard

// render.ts
export function renderStorylineLine(
  s: MemoryStoryline,
  names: ReadonlyMap<number, string>,
  now: Date,
): string
export function renderEventLine(
  e: MemoryEvent,
  names: ReadonlyMap<number, string>,
  now: Date,
): string | null // null = never plain text (rejected, contradicted, claim without attribution)
export function renderCard(card: MemoryCard): string // capped at MEMORY_LIMITS.cardChars
export function numbersOfText(text: string): number[] // every integer a text holds, deduplicated
```

Rules (tests pin each):

- **Press "out":** `buildPlayerCard` returns null. **Press "easy":** drop storylines of kind `slump` and `claim_contradicted`, relationships on the feud side (`levelForPress`), storylines of kind `feud` where the player is the target, GM notes with `data.critical === true`.
- **Trust in `renderEventLine`:** `fact` and `confirmed` render as plain text; `claim` renders as "`<name>` says `<data.statement>`" (never plain); `contradicted` and `rejected` return null.
- **Rendering from data (D2):** absence: "`<name>` has not played for `<N>` days (last game `<night label>`)" with N from `nightDaysBetween(lastPlayedAt, now)`; return: "`<name>` is back after `<gapDays>` days away"; contract year: "`<name>` is in the last season of his deal"; Club Finals eliminated: "The club was eliminated in round `<round>` of Club Finals (attempt `<n>`)"; feud: "`<reporter name>` and `<name>` are not on speaking terms" (feud) or "at open war" (war). `gm` and `gm_note` use the admin text.
- The club card holds the Club Finals outcome line of D14 (latest terminal event of the current club season, from `ClubCardInputs.events`), then at most 3 active club storylines.
- A card holds identity first, then at most 3 storylines (highest importance first), last game, the deal (only its state words and cap text), relationships of note, GM notes. `renderCard` cuts whole lines until it fits 600 characters (never mid-line).

- [ ] **Step 1: Write failing tests** (placeholder names):
  - Review Focus 1: a card for a player with press level `out` is null even when events and storylines exist; a feud storyline of another player does not name him; `renderCard` of the club card never prints an `out` player's name (club storylines carry no player names).
  - "easy" drops a slump storyline, a `war` relationship, and a critical GM note, and keeps a contract-year line and a warm relationship.
  - Trust table: the five trust values render exactly as above.
  - Absence line says 21 days for last game 2026-11-08 at `now` 2026-11-29; the same event at `now` 2026-12-01 says 23 (fresh numbers).
  - `renderCard` of a card with 12 lines is at most 600 characters and ends on a whole line; `numbersOfText("21 days, attempt 3")` is `[21, 3]`.
- [ ] **Step 2: Run, expect FAIL:** `pnpm --filter @eanhl/db build; node --test packages/db/dist/news/memory/card.test.js packages/db/dist/news/memory/render.test.js`
- [ ] **Step 3: Implement `render.ts`** (one switch per kind; digits only from `data` and the `now` computation).
- [ ] **Step 4: Implement `card.ts`** (filters first, then ordering, then `ref` keys).
- [ ] **Step 5: Run, expect PASS;** typecheck; `pnpm format:check`.
- [ ] **Step 6: Commit** `feat(db): memory cards, trust rules and rendering`

---

### Task 7: Assembly per writer

Task file: `docs/tasks/2026-11-29-queries-memory-s1-assemble.md`. Slug `memory-s1-assemble`.

**Lane:** Queries. **Risk:** medium. **Operator gate before merge:** no. **Needs a deploy:** no.
**May edit:** `packages/db/src/news/memory/assemble.ts`, `assemble.test.ts`.
**Needs:** Tasks 5 and 6 merged. **Parallel with:** 8.

**Interfaces:**

- Consumes: `MemoryCard`, `buildPlayerCard`, `buildClubCard`, `CardInputs`, `ClubCardInputs` (Task 6); `rankStorylines`, `RankContext` (Task 5); `renderCard`, `renderStorylineLine`, `numbersOfText` (Task 6); `MemoryWriter`, `MEMORY_LIMITS` (Task 1).
- Produces:

```ts
export const ABSENT_NAMING_LIVE = false // spec 9.5: flips in step 2 together with the claim trust rules

export interface AlreadyGiven {
  pinnedStorylineKey: string | null // 'gm:pin:<id>' when the writer already gets the pinned block
  relationshipPairs: ReadonlySet<string> // `${playerId}:${reporter}` already told (RelationshipStory or relationshipLine)
  clubFinalsAttempts: ReadonlySet<string> // `${titleId}:${attempt}` already in the writer's finals block or notes
  returnPlayerIds: ReadonlySet<number> // sheet line already has returnAfterDays
  contractPlayerIds: ReadonlySet<number> // sheet line already has a contract object
  gmNoteIds: ReadonlySet<number> // GM notes already in the press room or desk notes
}
export interface AssembleArgs {
  writer: MemoryWriter
  now: Date
  reporter: ReporterId | null // the writing or asking reporter
  sheetPlayerIds: ReadonlySet<number> // people on the fact sheet (never "out")
  focusPlayerIds: number[] // ordered: players in the top facts, or the one conversation partner
  conversationPlayerId: number | null // scrum, interview, reply: always allowed by name
  playerCards: CardInputs[] // one per candidate player
  club: ClubCardInputs
  clubStorylines: MemoryStoryline[] // club-wide and subject-less storylines
  coveredLast7d: ReadonlyMap<number, number>
  already: AlreadyGiven
}
export interface MemoryForWriter {
  cards: { playerId: number | null; name: string; text: string }[] // playerId null = the club card
  storylines: { id: number; text: string }[]
  numbers: number[] // every number of the text above (for the fact check)
  offeredStorylineIds: number[]
  blocked: { storylineId: number; reason: 'absent_member' | 'out' | 'duplicate' | 'cap' }[]
  chars: number
}
export function assembleMemory(args: AssembleArgs): MemoryForWriter
```

Rules (tests pin each):

- Caps per writer from Global Constraints (game_post and game_article: 4 players, 2 storylines; night and week: 6 featured players, 5 storylines; scrum and interview: the one partner, 2 storylines, absence and return first for the interview; reply: card only). Total text capped by `MEMORY_LIMITS.blockChars` for the writer class (`game` for the two game writers, `article` for night and week, `ask` for scrum and interview, `reply`); whole lines are cut, club card last.
- **Naming rule:** a storyline whose subject players are not all in `sheetPlayerIds` (and not the `conversationPlayerId`) is dropped with reason `absent_member` while `ABSENT_NAMING_LIVE` is false. Club-wide storylines pass.
- **Feud:** only offered to the storyline's own reporter (`subjectReporter === args.reporter`), and not when `already.relationshipPairs` has the pair.
- **Duplicates:** drop the pinned mirror when `already.pinnedStorylineKey` equals its key; drop a `club_finals` storyline whose attempt is in `already.clubFinalsAttempts`; drop a `return` storyline for a player in `already.returnPlayerIds`; omit the deal line of a player in `already.contractPlayerIds`; omit a GM note whose id is in `already.gmNoteIds`; the relationship card line is omitted for scrum, interview and reply (the asker already says it).
- `numbers` equals `numbersOfText` of all text; an empty result has no cards, no storylines and `chars 0`.

- [ ] **Step 1: Write failing tests** (placeholder ids; build inputs with small helpers in the test file):
  - Review Focus 4: an absence storyline for a player not on the sheet is in `blocked` with `absent_member` for `game_post` and `night`, and passes for `interview` when he is the `conversationPlayerId`.
  - Review Focus 1: a player the caller omitted from `sheetPlayerIds` (press "out" never is on a sheet) never appears in any text, including as the second subject of a storyline.
  - A feud storyline of reporter B is dropped for reporter A, kept for B; dropped for B when the pair is in `relationshipPairs`.
  - Caps: 7 candidate players give 4 cards for a game post; 9 storylines give 2 (game) and 5 (night); the lowest-ranked are the ones cut, and a storyline covered 4 times loses to a fresh one of lower importance by the Task 5 score.
  - A block over the char cap drops the club card first, then the lowest storyline, never half a line.
  - Switch-free purity: two calls with equal args give deep-equal output; no I/O.
- [ ] **Step 2: Run, expect FAIL:** `pnpm --filter @eanhl/db build; node --test packages/db/dist/news/memory/assemble.test.js`
- [ ] **Step 3: Implement `assembleMemory`** in this order: build cards, collect candidate storylines, apply naming and duplicate filters, rank with Task 5, apply caps, render, compute `numbers`.
- [ ] **Step 4: Run, expect PASS;** typecheck; `pnpm format:check`.
- [ ] **Step 5: Commit** `feat(db): assemble memory per writer`

---

### Task 8: DB access layer and detector sources

Task file: `docs/tasks/2026-11-29-queries-memory-s1-queries.md`. Slug `memory-s1-queries`.

**Lane:** Queries. **Risk:** medium (reads and writes new tables only). **Operator gate before merge:** no. **Needs a deploy:** no (nothing calls it until Task 9).
**May edit:** `packages/db/src/queries/news-memory.ts`, `packages/db/src/queries/news-memory-sources.ts`, `packages/db/src/queries/index.ts`, `packages/db/src/queries/__tests__/news-memory.test.ts`.
**Needs:** Tasks 1 and 2 merged. **Parallel with:** 7.
**Consumers named (workflow lane note):** `apps/discord` (Tasks 9, 10), `apps/web` (Task 13).

**Interfaces:**

- Consumes: schema from Task 2; `MemoryEventDraft`, `MemoryEvent`, `MemoryStoryline`, `ReconcilePlan` (Tasks 1, 5); detector input types (Tasks 3, 4); `CardInputs`, `ClubCardInputs` (Task 6); `PressBoxActor`, `writeAudit` from `./press-box.js`; `listRelationships` (`./news-relationships.js`); `getClubFinalsOverview` (`./club-finals.js`); `listClubSeasons` (`./contract-history.js`); `listApprovedContracts` (`./contracts.js`); `getPinnedStoryline` (`./press-box-storylines.js`); `MEMBER_CONDITION` (`./club-members.js`); `nightKeySql` (see `queries/news.ts`).
- Produces (`news-memory.ts`):

```ts
export async function getMemoryToWriters(): Promise<boolean> // false on a missing table, missing row or error
export async function setMemoryToWritersWithAudit(args: {
  on: boolean
  actor: PressBoxActor
  now: Date
}): Promise<void> // audit kind 'memory_switch'
export async function insertMemoryEvents(
  drafts: MemoryEventDraft[],
): Promise<{ inserted: number; existing: number }> // ON CONFLICT (dedupe_key) DO NOTHING
export async function listMemoryEvents(args: {
  playerIds?: number[]
  kinds?: MemoryEventKind[]
  trust?: MemoryTrust[]
  since?: Date
  includeExpired?: boolean
  now: Date
  limit: number
}): Promise<MemoryEvent[]>
export async function applyStorylinePlan(
  plan: ReconcilePlan,
  eventIdsByKey: ReadonlyMap<string, number>,
  now: Date,
): Promise<{ upserted: number; resolved: number }>
export async function listMemoryStorylines(args: {
  now: Date
  activeOnly: boolean
  playerIds?: number[]
}): Promise<MemoryStoryline[]> // active = not closed_by_gm and (age_out_at is null or age_out_at > now)
export async function recordStorylineOffers(
  rows: { storylineId: number; writer: MemoryWriter; isTest: boolean; at: Date }[],
): Promise<void>
export async function storylineCoverage(now: Date, days?: number): Promise<Map<number, number>> // offers in the window, non-test
```

- Produces (`news-memory-sources.ts`; each returns the pure detector's input type):

```ts
export async function loadAbsenceInput(now: Date): Promise<AbsenceInput | null> // D10; null when there is no active title or no club game
export async function loadClubFinalsInputs(sinceSeasonStart: Date): Promise<FinalsAttemptInput[]>
export async function loadContractYearInputs(now: Date): Promise<ContractYearInput[]> // approved, non-AI deals; season indexes by the web's ordering (title release_order, then number)
export async function loadFeudInputs(
  now: Date,
): Promise<{ rows: FeudInput[]; openFeuds: OpenFeud[] }>
export async function loadGmNoteInputs(since: Date): Promise<GmNoteInput[]>
export async function loadDeriveContext(now: Date): Promise<DeriveContext>
export async function loadPressLevels(playerIds: number[] | null): Promise<Map<number, PressLevel>>
export async function loadCardInputs(playerIds: number[], now: Date): Promise<CardInputs[]>
export async function loadClubCardInputs(now: Date): Promise<ClubCardInputs>
```

Rules: use `sql.identifier` or table aliases for every column inside a correlated subquery (memory: "Drizzle unqualified columns"). Counted game = `matches.result <> 'DNF'` (same as `listNewsNightMatchesSql`). Nights use `nightKeySql`. Every read in `news-memory-sources.ts` is read-only.

- [ ] **Step 1: Write failing tests** (`news-memory.test.ts`; no DB; pin SQL with `new PgDialect().sqlToQuery(...)` like `press-box-storylines.test.ts`):
  - `insertMemoryEvents` SQL contains `ON CONFLICT ("dedupe_key") DO NOTHING` and no `DO UPDATE`.
  - The storyline upsert SQL updates `last_event_at`, `status`, `age_out_at`, `data`, `event_ids` and `updated_at` but never `closed_by_gm` or `gm_priority`.
  - `listMemoryStorylines({activeOnly: true})` SQL filters `closed_by_gm = false` and `age_out_at is null or age_out_at > $now`.
  - The absence source SQL excludes `ai_goalie_side is not null` and `pinned_to_roster`, includes `MEMBER_CONDITION`, and uses `result <> 'DNF'`.
  - `getMemoryToWriters` returns false when the executor throws (stub the module's `db`, pattern as in `press-background-asks.test.ts`, or test the pure SQL builder plus the catch via an injected function).
  - Empty inputs: `insertMemoryEvents([])` does not call the database.
- [ ] **Step 2: Run, expect FAIL:** `pnpm --filter @eanhl/db build; node --test packages/db/dist/queries/__tests__/news-memory.test.js`
- [ ] **Step 3: Implement `news-memory.ts`** (`bigserial` ids come back as strings: convert with `Number`, as other query files do).
- [ ] **Step 4: Implement `news-memory-sources.ts`.** `loadAbsenceInput`: active title = `game_titles.is_active`; window start = start of the previous club season of that title (own season start when season 1); members = `MEMBER_CONDITION`, no AI goalie, not `pinned_to_roster`, with at least one counted game of the active title in the window; games from `player_match_stats` joined to `matches`.
- [ ] **Step 5: Export both files from `queries/index.ts`.** Run `pnpm --filter @eanhl/db build`, then the test, expect PASS; typecheck `@eanhl/db`, `@eanhl/web`, `@eanhl/discord` (new exports must not break consumers); `pnpm format:check`.
- [ ] **Step 6: Read-only smoke on real data** (optional, only through the operator-approved read-only tunnel; never `.env`): print `loadAbsenceInput` member count and `loadContractYearInputs` length. If no tunnel, write "not run".
- [ ] **Step 7: Commit** `feat(db): memory journal, storyline and source queries`

---

### Task 9: Runner, hook and backfill CLI

Task file: `docs/tasks/2026-11-29-discord-memory-s1-runner.md`. Slug `memory-s1-runner`.

**Lane:** Discord. **Risk:** medium (writes new tables once switched on by env and operator). **Operator gate before merge:** no. **Needs a deploy:** later, with the news service (operator's OK).
**May edit:** `apps/discord/src/memory/pass.ts`, `apps/discord/src/memory/cli.ts`, `apps/discord/src/memory/pass.test.ts`, `apps/discord/src/news-main.ts`, `apps/discord/package.json` (add script `memory`).
**Needs:** Tasks 3, 4, 5, 6, 8. **Parallel with:** 10, 13.

**Interfaces:**

- Consumes: detectors (Tasks 3, 4), `deriveStorylines`, `reconcileStorylines` (Task 5), `PressLevel`, query functions (Task 8), `crudeHit` from `apps/discord/src/news/crude.ts` (see its export; used as the `isCrude` argument).
- Produces:

```ts
// pass.ts
export interface MemoryPassDeps {
  now(): Date
  log(m: string): void
  store: MemoryStore // thin interface over the Task 8 functions, so tests use a fake
  dryRun: boolean // true: compute and report, write nothing
}
export interface MemoryPassReport {
  events: { found: number; inserted: number }
  storylines: { upserted: number; resolved: number }
  skippedOut: number
  byKind: Record<string, number>
}
export async function runMemoryPass(deps: MemoryPassDeps): Promise<MemoryPassReport>
export function memoryPassEnabled(env: Record<string, string | undefined>): boolean // NEWS_MEMORY_PASS === '1'
```

Behaviour: load inputs, run detectors, drop every draft whose subject players include a press-"out" player (count in `skippedOut`), `insertMemoryEvents`, re-read events, `deriveStorylines` with `loadDeriveContext`, `reconcileStorylines` against `listMemoryStorylines({activeOnly:false})`, `applyStorylinePlan`. Each source failure is logged and skipped; one failing source never stops the others. Never throws into the news loop. `news-main.ts` calls it after each cycle only when `memoryPassEnabled(process.env)`, at most once per 30 minutes (state kept in the loop).

`cli.ts` (`pnpm --filter @eanhl/discord memory -- [--apply] [--json]`): default is **dry run** (prints the report and every event and storyline it would write); `--apply` writes. `--apply` refuses to run unless `DATABASE_URL` is set explicitly in the environment and prints the host first. Backfill = the same code (D5); no separate history mode.

- [ ] **Step 1: Write failing tests** (`pass.test.ts`, fake store, `node --test`):
  - Review Focus 2: two consecutive runs on the same fake data: the second reports `inserted: 0`, `upserted: 0`, `resolved: 0`.
  - An absent member with press level `out` produces no event and no storyline (`skippedOut > 0`).
  - A `closedByGm` storyline in the fake store is never in the written set.
  - `dryRun: true` calls no write method (the fake throws on any write).
  - One source throwing (club finals) still lets absence events through and the report names the failure.
  - `memoryPassEnabled({NEWS_MEMORY_PASS:'1'})` true; unset, `'0'`, `'true'` false.
- [ ] **Step 2: Run, expect FAIL:** `cd apps/discord && node --test src/memory/pass.test.ts`
- [ ] **Step 3: Implement `pass.ts`**, then `cli.ts`, then the hook in `news-main.ts` (import after the config check, like the other lazy imports).
- [ ] **Step 4: Run, expect PASS;** `pnpm --filter @eanhl/discord typecheck`; `pnpm format:check`.
- [ ] **Step 5: Commit** `feat(discord): memory pass, hook and backfill CLI`

---

### Task 10: Writer loader and prompt formatting

Task file: `docs/tasks/2026-11-29-discord-memory-s1-loader.md`. Slug `memory-s1-loader`.

**Lane:** Discord. **Risk:** medium. **Operator gate before merge:** no. **Needs a deploy:** with Tasks 11 and 12.
**May edit:** `apps/discord/src/memory/format.ts`, `apps/discord/src/memory/load.ts`, `apps/discord/src/memory/format.test.ts`, `apps/discord/src/memory/load.test.ts`.
**Needs:** Tasks 7 and 8. **Parallel with:** 9, 13.

**Interfaces:**

- Consumes: `assembleMemory`, `AssembleArgs`, `AlreadyGiven`, `MemoryForWriter` (Task 7); Task 8 reads.
- Produces:

```ts
// format.ts
export const MEMORY_START = 'MEMORY (what the desk remembers about the people and the club)'
export const MEMORY_END = 'END OF MEMORY'
export function memoryBlock(mem: MemoryForWriter | null): string | null // null when empty or null
export function memoryNumbers(mem: MemoryForWriter | null): ReadonlySet<number> // for extraNumbers and allowed numbers
export function memoryTrusted(mem: MemoryForWriter | null): string[] // lines for the review's trusted material
export const EMPTY_ALREADY: AlreadyGiven

// load.ts
export interface MemoryLoadDeps {
  getMemoryToWriters(): Promise<boolean>
  loadCardInputs(playerIds: number[], now: Date): Promise<CardInputs[]>
  loadClubCardInputs(now: Date): Promise<ClubCardInputs>
  listMemoryStorylines(args: {
    now: Date
    activeOnly: boolean
    playerIds?: number[]
  }): Promise<MemoryStoryline[]>
  storylineCoverage(now: Date): Promise<Map<number, number>>
  recordStorylineOffers(
    rows: { storylineId: number; writer: MemoryWriter; isTest: boolean; at: Date }[],
  ): Promise<void>
  log(m: string): void
}
export async function loadMemoryForWriter(
  deps: MemoryLoadDeps,
  args: {
    writer: MemoryWriter
    now: Date
    reporter: ReporterId | null
    facts: NewsFacts // the sheet: people, topFacts, lines (returnAfterDays, contract)
    conversationPlayerId: number | null
    already: AlreadyGiven
  },
): Promise<MemoryForWriter | null> // null: switch OFF, any read failure, or nothing to say
export async function noteMemoryOffers(
  deps: Pick<MemoryLoadDeps, 'recordStorylineOffers' | 'log'>,
  mem: MemoryForWriter | null,
  writer: MemoryWriter,
  isTest: boolean,
  at: Date,
): Promise<void> // never throws; skipped for dry runs (isTest true is recorded as test)
export function focusPlayersOf(facts: NewsFacts, max: number): number[] // players named in topFacts[].subject, in rank order
```

`memoryBlock` text: the header, then these fixed rules (the writer sees them only when memory is on): "What the desk remembers. Use at most one or two lines; none is required. Say it in your own words. Never quote a line, never present one as a player's words, never say where it comes from. Every number you write must be on the fact sheet or in these lines. Name only people on the fact sheet. Never use a line to criticise a player; the hard lines and Go easy stay as they are.", then the card texts, the storyline lines, `END OF MEMORY`.

- [ ] **Step 1: Write failing tests:**
  - `memoryBlock(null)` and an empty `MemoryForWriter` return null; a non-empty one starts with `MEMORY_START` and ends with `MEMORY_END`.
  - Review Focus 3: `loadMemoryForWriter` returns null when `getMemoryToWriters` returns false (and no other dep is called), when it throws, and when `loadCardInputs` throws (logged, no exception).
  - `focusPlayersOf` maps `topFacts` subject names to `facts.people` ids, skips subjects not on the sheet, keeps rank order, caps at `max`.
  - `memoryNumbers` holds exactly the numbers of the printed lines; `memoryTrusted` has one entry per card and per storyline.
  - `noteMemoryOffers` swallows a failing `recordStorylineOffers` and logs it.
- [ ] **Step 2: Run, expect FAIL:** `cd apps/discord && node --test src/memory/format.test.ts src/memory/load.test.ts`
- [ ] **Step 3: Implement `format.ts`, then `load.ts`.** The loader derives `sheetPlayerIds` from `facts.people`, fills `AlreadyGiven.returnPlayerIds` and `contractPlayerIds` from `facts.games[].players[]` (`returnAfterDays`, `contract`), and passes the rest of `already` through.
- [ ] **Step 4: Run, expect PASS;** typecheck; `pnpm format:check`.
- [ ] **Step 5: Commit** `feat(discord): one memory loader and prompt block for all writers`

---

### Task 11: Wire news writers (game post, game article, night, week)

Task file: `docs/tasks/2026-11-29-discord-memory-s1-wire-news.md`. Slug `memory-s1-wire-news`.

**Lane:** Discord. **Risk:** medium (live writers; OFF switch keeps today's prompts). **Operator gate before merge:** no. **Needs a deploy:** news service (operator's OK).
**May edit:** `apps/discord/src/news/prompts.ts`, `apps/discord/src/news/cycle.ts`, `apps/discord/src/news/store.ts`, `apps/discord/src/news/fact-check.ts` and the tests of those four files.
**Needs:** Task 10. **Parallel with:** 12 (disjoint directories).

**Interfaces:**

- Consumes: `memoryBlock`, `memoryNumbers`, `memoryTrusted`, `loadMemoryForWriter`, `noteMemoryOffers`, `EMPTY_ALREADY` (Task 10).
- Produces: `DeskContext.memory?: MemoryForWriter`; `NewsStore` gains optional `loadMemory?(args): Promise<MemoryForWriter | null>` and `noteMemoryOffers?(...)` (the optional-method pattern of `getPinnedStoryline`); `newsDbStore` wires them to the Task 8 queries; `PieceContext` gains `extraNumbers?: ReadonlySet<number>` for the feature and night checks if a check lacks it (game posts and articles already have it).

Placement: the `MEMORY` block goes after the pinned storyline block and before the press room in `buildGameUserPrompt`, `buildArticleUserPrompt`, `buildGameArticleUserPrompt`; in `buildFeatureUserPrompt` after the threads block. Not added to `buildReactionUserPrompt` (fan follow-up is not in the 5.5 table). `AlreadyGiven` per writer: the three pinned-capable writers pass `pinnedStorylineKey = 'gm:pin:<id>'` when `ctx.pinned` is set; the night article fills `relationshipPairs` from `ctx.relationships`, `clubFinalsAttempts` from `ctx.clubFinals`, `gmNoteIds` from `ctx.press.gmNotes`; the game post and game article fill `clubFinalsAttempts` from the sheet's Club Finals state.

- [ ] **Step 1: Write failing tests:**
  - Review Focus 3: for each of the four builders, `buildXUserPrompt({...})` with no `ctx.memory` equals the output of the unchanged function for the same input (use a stored fixture string from `test-fixtures.ts` inputs captured before the change in the same test file); with the memory set, the block sits between the pinned block and the press room, and appears once.
  - Fact check: a game post that uses a number only the memory holds ("21 days") passes `checkGamePosts` when `extraNumbers` has it and fails (the existing number problem text) when it is not given; same for `checkArticleFacts` and `checkFeatureFacts`.
  - Names: a memory line naming a person is never added to the allowed names (the forbidden-name check is untouched; test that `FORBIDDEN_NAME_PROBLEM` still fires for a forbidden name inside a piece written with memory).
  - Cycle (use the existing fake store in `cycle.test.ts`): with `loadMemory` returning null the stored prompt equals today's; with a block, `noteMemoryOffers` is called once per job with `isTest = opts.dryRun`; a throwing `loadMemory` logs and the job still writes.
  - The review's trusted material contains `memoryTrusted(mem)` lines.
- [ ] **Step 2: Run, expect FAIL:** `cd apps/discord && node --test src/news/prompts.test.ts src/news/fact-check.test.ts src/news/cycle.test.ts`
- [ ] **Step 3: Implement prompts and fact-check changes** (no change to `SYSTEM_RULES`, so the cached system prompt is unchanged).
- [ ] **Step 4: Implement the store methods and cycle wiring** (`memoryFor(res, writer, reporter, tag)` helper next to `pinnedFor`; reads once per job; same try/catch style).
- [ ] **Step 5: Run the three test files and `pnpm --filter @eanhl/discord test`, expect PASS;** typecheck; `pnpm format:check`.
- [ ] **Step 6: Commit** `feat(discord): memory for game posts, articles, night and week writers`

---

### Task 12: Wire press writers (scrum, interview, replies)

Task file: `docs/tasks/2026-11-29-discord-memory-s1-wire-press.md`. Slug `memory-s1-wire-press`.

**Lane:** Discord. **Risk:** medium. **Operator gate before merge:** no. **Needs a deploy:** press service (operator's OK).
**May edit:** `apps/discord/src/press/` (all files; no other task edits this directory).
**Needs:** Task 10. **Parallel with:** 11.

**Interfaces:**

- Consumes: Task 10 exports.
- Produces: `AskContext.memory?`, `InterviewContext.memory?`, `WireReplyContext.memory?` (each `MemoryForWriter`); `PressStore` and `InterviewStore` gain optional `loadMemory?`; `FakeStore` (`test-fakes.ts`) and `interview-fakes.ts` gain the same method.

Placement and checks:

- Scrum (`asker.ts` `contextLines`) and interview (`interview-asker.ts` `questionPrompt`): the block after the confirmed background lines. Allowed numbers: add `memoryNumbers(ctx.memory)` in `allowedFor` of both files. Trusted material: add `memoryTrusted(ctx.memory)` to the `gmNotes` of the `TrustedMaterial` (`askQuestion` and `askInterviewQuestion`). Judge calls get no memory.
- Replies (`wire-replies.ts` `wireReplyPrompt`, used by `addressed.ts` and the reply path): the block after the relationship line; numbers: `wireReplyProblems` allows `memoryNumbers`.
- `startScrumQuestion` (question.ts) and the interview path (`interview.ts`) call `loadMemoryForWriter` with `conversationPlayerId` = the asked player, `writer` `'scrum'` or `'interview'`, `reporter` the asking reporter, and `AlreadyGiven` with `relationshipPairs` containing `${playerId}:${reporter}` and `gmNoteIds` from the desk notes. The interview asker orders the partner's `absence` and `return` storylines first (Task 7 handles ordering by `writer === 'interview'`).
- The interviewee or speaker may be named (conversation partner); any other person may not (existing `lineProblems` already enforces this).

- [ ] **Step 1: Write failing tests:**
  - Review Focus 3: `questionPrompt`-level output of scrum, interview and wire reply with no memory equals today's output; with memory the block appears once, after the background lines (scrum, interview) or the relationship line (reply).
  - A scrum question that restates a memory number ("21 days") passes the code check when `memory.numbers` has it, fails otherwise (existing number problem).
  - An interview question that names a second teammate still fails (`Name only <player>`), with memory on.
  - `loadMemoryForWriter` is called with `conversationPlayerId` set; a throwing loader logs "memory not read" and the question is still written; a "Leave me out" speaker (reply path) never calls the loader (the existing skip happens first).
  - The relationship card line is absent for scrum, interview and reply even when the pair has a relationship (the asker already states it).
- [ ] **Step 2: Run, expect FAIL:** `cd apps/discord && node --test src/press/asker.test.ts src/press/interview-rules.test.ts src/press/wire-replies.test.ts src/press/question.test.ts`
- [ ] **Step 3: Implement** (touch each writer's context type, prompt and allowed-number function; keep the new field optional so existing callers compile).
- [ ] **Step 4: Run all discord tests (`pnpm --filter @eanhl/discord test`), expect PASS;** typecheck; `pnpm format:check`.
- [ ] **Step 5: Commit** `feat(discord): memory for scrum, interview and reply writers`

---

### Task 13: Admin views and the master switch

Task file: `docs/tasks/2026-11-29-web-memory-s1-admin.md`. Slug `memory-s1-admin`.

**Lane:** Web. **Risk:** medium (the switch is a live setting, OFF by default). **Operator gate before merge:** no (the switch itself is flipped by the operator after sign-off). **Needs a deploy:** web (operator's OK). A UI task needs screenshots (workflow 6).
**May edit:** `apps/web/src/app/admin/press-box/memory/` (new), `apps/web/src/app/admin/press-box/memory-data.ts`, `memory-box-actions.ts`, `memory-box-actions.test.ts`, `memory-actions.ts`, `apps/web/src/components/press-box/memory.tsx`, `apps/web/src/components/press-box/tabs.tsx`, `apps/web/src/app/admin/press-box/page.tsx` (only the `KIND_VERB` map: add `memory_switch: 'switched memory to writers'`).
**Needs:** Tasks 6 and 8. **Parallel with:** 9, 10.

**Interfaces:**

- Consumes: `listMemoryEvents`, `listMemoryStorylines`, `storylineCoverage`, `getMemoryToWriters`, `setMemoryToWritersWithAudit`, `loadCardInputs`, `loadClubCardInputs`, `loadPressLevels`, `listPressRoster` (Task 8 and existing); `buildPlayerCard`, `buildClubCard`, `renderCard`, `renderEventLine` (Task 6).
- Produces: the route `/admin/press-box/memory` with three read-only sections and the switch; a tab "Memory" in `PressBoxTabs`; `setMemoryBox(form, deps)` (pattern of `setBackgroundQuestionsBox` in `background-switch-actions.ts`: `requireAdmin` first, field `on` is `'1'` or `'0'`, one query that audits in the same transaction); `memory-actions.ts` is the `'use server'` wrapper.

Page content: **Switch:** state, who changed it and when (from the audit log), a button. **Journal:** the latest 100 events, filter by player, kind and trust through `searchParams`; each row shows kind, night, subjects, trust, importance, summary, source. No confirm, reject or add (step 2 and 3). **Storylines:** every active one with kind, status, subjects, importance, score now, offered in the last 7 days (`storylineCoverage`), `age_out_at`, GM-closed flag. **Cards:** for each press roster member (never one at "Leave me out": show "hidden: Leave me out" and nothing else) and the club: the rendered card text exactly as `renderCard` gives it. All reads fail soft: a missing table shows "Memory tables are not applied yet", never an error page.

- [ ] **Step 1: Write failing tests** (`memory-box-actions.test.ts`, node test with fake deps as in `background-switch-actions.test.ts`):
  - A non-admin call throws before any query runs (`requireAdmin` rejects, the fake query is never called).
  - `on=1` and `on=0` call `setMemoryToWritersWithAudit` once with the actor; any other value returns `bad_input` and writes nothing.
  - `MEMORY_NOTICE_TEXT` has an entry for each result code.
  - `memory-data` helper `visibleCards(roster, levels)`: an `out` member yields a "hidden" row without a name-bearing card.
- [ ] **Step 2: Run, expect FAIL:** `cd apps/web && node --test src/app/admin/press-box/memory-box-actions.test.ts`
- [ ] **Step 3: Implement `memory-box-actions.ts`, `memory-actions.ts`, `memory-data.ts`.**
- [ ] **Step 4: Implement the page and `components/press-box/memory.tsx`** with the existing admin classes (`AdminSection`, `ADMIN_FIELD`, `AUTH_BUTTON_*` as in `page.tsx` of the overview). Add the tab.
- [ ] **Step 5: Run unit tests (`pnpm --filter @eanhl/web test:unit`) and `pnpm --filter @eanhl/web typecheck`, expect PASS;** `pnpm format:check`.
- [ ] **Step 6: Screenshot** the page from the dev server on the read-only live tunnel (do not run `pnpm --filter web build` while it is up). With the tables not yet applied the page must show the "not applied yet" notice. Attach the picture to the Report.
- [ ] **Step 7: Commit** `feat(web): press box memory views and master switch`

---

### Task 14: Dry-run harness and backfill acceptance

Task file: `docs/tasks/2026-11-29-discord-memory-s1-dryrun.md`. Slug `memory-s1-dryrun`.

**Lane:** Discord. **Risk:** medium (read-only tool; a Verifier checks the numbers). **Operator gate before merge:** no (operator signs off the output before the switch). **Needs a deploy:** no (a CLI run on the main PC or the host).
**May edit:** `apps/discord/src/memory/dryrun-cli.ts`, `apps/discord/src/memory/dryrun.ts`, `apps/discord/src/memory/dryrun.test.ts`, `apps/discord/package.json` (script `memory:dryrun`).
**Needs:** Tasks 9, 11, 12.

**Interfaces:**

- Consumes: `loadMemoryForWriter`, `memoryBlock` (Task 10); the real prompt builders (`buildGameUserPrompt`, `buildGameArticleUserPrompt`, `buildArticleUserPrompt`, `buildFeatureUserPrompt` from `news/prompts.ts`; `scrumAskContext` and the interview and reply prompt functions from `press/`); `fetchNewsFacts` from `news/web-client.ts`; query reads (Task 8).
- Produces: `pnpm --filter @eanhl/discord memory:dryrun -- --night YYYY-MM-DD | --match N [--facts file.json] [--player ID] [--force-on]`.

Output, per writer (game post, game article, night, week, scrum, interview, reply): the exact `MEMORY` block that writer would receive, its character count and token estimate (chars / 4), the storylines offered and the ones **blocked** with the reason, then a separate section "**Blocked until step 2 (absent members)**" listing the storylines the naming rule held back (Joey's absence appears here until step 2). `--force-on` computes as if the switch were ON without changing it. The tool writes nothing (no events, no offers, no switch change) and never calls a model. Facts come from the web internal route (needs `WEB_INTERNAL_URL` and `DISCORD_INTERNAL_TOKEN`) or from a saved sheet file.

- [ ] **Step 1: Write failing tests** (`dryrun.test.ts`, fakes): output for a fake night lists every writer once; a `blocked` storyline appears only in the "Blocked until step 2" section; nothing was written (fake store throws on writes); with the switch OFF and no `--force-on` the harness says "switch is OFF: writers receive nothing" and still prints what `--force-on` would give.
- [ ] **Step 2: Run, expect FAIL:** `cd apps/discord && node --test src/memory/dryrun.test.ts`
- [ ] **Step 3: Implement `dryrun.ts` (pure formatting) and `dryrun-cli.ts` (I/O).**
- [ ] **Step 4: Run, expect PASS;** typecheck; `pnpm format:check`.
- [ ] **Step 5: Commit** `feat(discord): memory dry-run harness`
- [ ] **Step 6 (Verifier, after the Lead's backfill, see Rollout step 6): acceptance by independent queries.** The Verifier gets its own result first from SQL on the live database (read-only), then compares:
  1. Joey Flopfish: last counted game date and match id in the active title; expected the `absence_started` event (`lastNight` 2026-11-08 per the map) and an open `absence` storyline; days away as of the run date.
  2. Club Finals: `club_finals_games` row with `eliminated` and `match_id = 3431` (round 4, 2026-11-12); expected one `club_finals_eliminated` event with `data.round = 4`, `data.matchId = 3431`, and a `club_finals` storyline `resolved` with `age_out_at` = 2026-11-26 (it is past, so the arc is **not** a live storyline after 11-26; the event stays in the journal and the club card keeps its one outcome line, D14). The Lead tells the operator this in plain words.
  3. Stick Menace: approved non-AI deal with `seasonsLeft = 1` at the current season index; expected one `contract_year` event and an open `contract_year` storyline.
  4. Beev and Gord Pettibone: `listRelationships` level for the pair; expected a `feud_started` event and an open `feud` storyline when the level is `feud` or `war` (if the level is lower now, the result is "no feud today" and the operator decides whether to seed one as a GM storyline).
     Tolerance 0 on counts, dates and ids. A "tried, no gain" result stays in the Report.

---

## Rollout (Lead and operator, not task-agent work)

Order follows spec 9.5: dry run first, operator signs off on real nights, then the switch.

1. Merge Tasks 1 to 14 in wave order (Lead, `git merge --ff-only`, checks repeated). Task 2 is merged only after the operator gate and a Codex second opinion.
2. **Fresh backup, then apply 0091** (operator OK). First a `BEGIN ... ROLLBACK` run of the file against live to see it parse (it takes locks for a moment), then the real run. Check: four tables exist, `news_memory_settings` has one row with `to_writers = false`.
3. **Deploy web** (new admin page; it fails soft without tables), then **news and press services** with `NEWS_MEMORY_PASS=0` (rollback tags first, `docker-redeploy` skill). Nothing changes for writers: switch OFF, runner off.
4. **Backfill, dry:** `pnpm --filter @eanhl/discord memory` against live through the read-only route. The operator reads the printed events and storylines.
5. **Backfill, apply** (live write, operator OK): `memory -- --apply`. Then set `NEWS_MEMORY_PASS=1` on the news service so the runner keeps the journal current. The switch is still OFF.
6. **Verifier** runs Task 14 Step 6. **Dry-run harness** on 3 real nights (one with a Club Finals game, one with Stick Menace on the sheet, one where the Beev line is in the game). The operator signs off the printed blocks: the right history, no invented fact, no "Leave me out" player, no crude text, the block short.
7. **Go-live (operator's OK):** the Lead bumps `NEWS_RULES_VERSION` (D13), deploys, the operator flips "Memory to writers" on `/admin/press-box/memory`. Watch the next game night's posts. Rollback = flip the switch OFF (writers return to today's prompts at once).

## Self-Review

- **Spec coverage:** 5.1 journal and sources (Tasks 2, 3, 4, 8, 9); 5.3 storylines, detectors for absence, Club Finals, contract year, feud and GM storyline, ranking and freshness (Tasks 3, 4, 5); 5.4 cards, structured part only, press levels and trust (Task 6); 5.5 who gets what and the naming rule (Tasks 7, 10, 11, 12); 5.6 admin read views (Task 13); 6.1 step 1 and the backfill of the four named items (Tasks 9, 14); 9.1 old tables stay and de-duplication (Tasks 7, 10 to 12); 9.2 GM notes persist (Task 4, D6); 9.5 switch and no live absent-member naming (Tasks 7, 10, 13; `ABSENT_NAMING_LIVE = false`); 9.6 active member (Task 8, D10). Not in step 1 on purpose: claims (5.2, 9.4, 9.7), prose polish, remaining detectors (position change, streak context, record chase, slump, claim contradicted), `rank-facts.ts` demotion (9.3), admin edit tools, cost switches (steps 2 and 3, outlined below).
- **Gaps found and fixed:** the pinned storyline needs a mirror row (D7); coverage needs a store (`news_memory_storyline_offers`, D3); the audit kind `memory_switch` needs a code change but no SQL (Task 2); DB tests two levels deep are not run by the package script (Global Constraints).
- **Type check across tasks:** `MemoryEventDraft`/`MemoryEvent`/`StorylineDraft`/`MemoryStoryline`/`MemoryWriter` (Task 1) are the only shared shapes; `ReconcilePlan` (Task 5) is consumed by Tasks 8 and 9; `CardInputs`/`ClubCardInputs` (Task 6) by Tasks 7, 8, 10, 13; `AlreadyGiven`/`MemoryForWriter` (Task 7) by Tasks 10 to 12 and 14; `AbsenceInput`, `ContractYearInput`, `FinalsAttemptInput`, `FeudInput`, `GmNoteInput` (Tasks 3, 4) by Task 8's loaders. `loadMemoryForWriter` args match between Tasks 10, 11, 12.
- **Proportion:** the plan is longer than the spec because it names files, signatures, tests and values for 14 tasks; code bodies are not written.

## Outline of steps 2 to 4 (for later planning)

**Step 2: claims and the "he says" rules (about 8 tasks)**

- Migration 0092: `claim` rows use the existing `news_memory_events` (kinds already in the CHECK); add `news_ai_usage.purpose` value `extract`, per-part switch columns (`claims`, `name_absent`) on `news_memory_settings`.
- Claim extraction: one small model call per usable answer in scrum, interview and wire replies; closed JSON schema (0 to 3 claims: subject, statement, checkable kind); cost recorded; kill switch `claims`.
- Checks by code: position claims against `player_match_stats.position` of recent games, availability against games played, simple stats against stored stats; result `claim` stays or becomes `contradicted`; re-check after later games.
- Trust in writers: "he says" phrasing rules in the memory block, review prompt rule that a claim is never stated as fact; injury and health roleplay claims used like any claim (spec 9.7), real-life health still off-limits.
- Flip `ABSENT_NAMING_LIVE`: posts and articles may name an absent member when a storyline or card given to the piece names him; `fact-check.ts` allowed-names extended from the block; the review's trusted material updated. Both land together with the trust rules (9.5).
- Admin: confirm or reject a claim, add an event; claim backfill from `news_interview_answers` and scrum answers (Verifier compares each claim with the stored answer).
- Dry-run on real nights with claims; operator sign-off; per-part switches ON one at a time.

**Step 3: polish, remaining detectors, freshness, edit tools (about 8 tasks)**

- `news_memory_cards` table (migration 0093): prose polish and GM pinned lines; nightly polish job, one small model call per changed card, code check that refuses any number or name not in the structured part; fall back to the structured part; kill switch `polish`; cost target at most $0.05 a night.
- Detectors: position change (3+ games at another position), streak with context ("what ended it"), record chase, slump (not for "easy"), claim contradicted; each a pure function with tests, wired into the runner.
- Freshness ranking on the fact sheet (`rank-facts.ts`, spec 9.3): demote a streak thread that writers covered often lately; ranking only, no stat changes; side-by-side on recent real games before the operator picks (workflow 8).
- Admin edit tools: edit or pin a card line, edit title and angle, add or close a storyline, add an event.
- Wire condemnation and signing items (not in the 5.5 table; D11).
- Review the cost over two weeks against the $100 monthly limit.

**Step 4: full backfill and go-live per writer (about 3 tasks)**

- Run all detectors over stored history (Joey's position change, streaks, record chases) so memory starts full; Verifier compares each memory fact with the journal, tolerance 0 (spec 7).
- Dry runs on real nights for every success check in spec 7: Joey's absence and return in posts and interviews, the round-4 elimination remembered, Stick Menace's contract year used once and not everywhere, the Beev and Gord feud in Gord's posts about Beev, fewer "N straight" lines, no invented facts.
- Per-writer go-live order (game posts last, they are 80% of output), each with the operator's OK and a rollback line; HANDOFF and journal updated.
- Prepare the front office reuse: promises and negotiation history as event kinds, same assembly (separate spec).
