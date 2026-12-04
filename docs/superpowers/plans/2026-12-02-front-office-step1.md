# Front Office, Step 1 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A player opens talks with the front office in a public #chel thread. Ray negotiates, Dot checks the cap, Ray and Bunk set season goals (Hal sets none since 2026-12-03), Sully is every player's agent. When the player accepts exact terms the deal goes live at once. Wade Barlow writes it up. A player who never negotiates is signed at the standing offer at the deadline, and Sully signs it for him. The operator can freeze, undo or override. All of it is behind switches that are OFF by default, and it is proven by a simulator that an independent Codex tester runs.

**Architecture:** Pure rules (range, ladder, patience, good will, goal checks, cap check) live in `packages/db/src/front-office/`. The valuation stays in the web app (`size.ts`, `proposeContract`) and reaches the service through one internal route, frozen into the talk when it opens. A new `frontoffice` container (the `press` pattern: own process, five bots, one listener) runs the turn handler, writers, goals, the deadline run and the announcements. Execution is one idempotent database transaction. The code owns every number and every state; the AI writes words from a decision, and every line passes code checks first. A new admin page gives the operator the switches, the spend and the Freeze, Undo and Abort buttons. The in-process simulator runs the real code with no Discord and no database.

**Tech Stack:** TypeScript (strict), Drizzle + hand-written SQL (migration 0093), `node --test`, `discord.js` 14, Next.js 15 admin page, Anthropic SDK through the existing `ModelCall`.

**Spec:** `docs/superpowers/specs/2026-12-02-front-office-step1-design.md` (sections cited as "design 5.4" and so on). Task: `docs/tasks/2026-12-01-front-office-step1-plan.md`. Pattern plans: `docs/superpowers/plans/2026-11-30-bot-memory-step2.md`. Workflow: `docs/operations/workflow-v2.md`.

## Global Constraints

Every task includes these.

- **No live change by a task agent.** No deploy, no live database write, no real Discord post, no real API call outside the simulator's `--max-usd` cap. Live steps are in "Rollout" (Lead and operator).
- **Migrations:** journal frozen at 0045. New SQL is hand-written and idempotent (BEGIN, `SET LOCAL lock_timeout = '5s'`, `IF NOT EXISTS`, rollback comment in the header). This plan needs **one** migration: **0093** (last on disk: `0092_news_memory_claims.sql`). No `drizzle-kit generate`.
- **Switches (all OFF by default; a missing column or a failed read means OFF):** `talks_on`, `goals_on`, `deadline_on`. The simulator and the unit tests run with them forced ON in the process only.
- **Code owns facts, AI writes words (design 4).** A generated line never binds a deal, never carries a number outside the turn's allowed list, never names a teammate the player did not name. Binding acts: only B1 (player's Accept button), B2 (deadline default), B3 (operator override).
- **Private state (design 11, R85):** the model prompt never holds F, the ceiling, good will points, patience, the coach's word, the override reason or `gm_note`. The new tables are never read by `news/` or `memory/` loaders.
- **Clean language:** no crude or mild word in any of the five characters' lines. No real person's name. No "dollars per point", "overpaid", "underpaid", "bargain", "bust". Dot compares cap hits and terms only.
- **Spend:** per talk $1.25 and 8 rounds; per month $10; every call also writes a `news_ai_usage` row (`write` or `review`; no CHECK change). Reads `NEWS_MONTHLY_LIMIT_USD` ($100 live). New talks need the month under 80%; running talks under 95%. The deadline run makes no model call.
- **Time:** nights run 6 am to 6 am America/Edmonton. The containers run UTC. The deadline is the season's `ends_at` minus 24 hours, read from the database each time.
- **Privacy in git:** fixtures use placeholder names ("Player A"). Real names only in task files and operator output. Never print the API key or a bot token. Simulator runs read the key from the process environment only, never `.env`.
- **Checks (workflow 6):** `pnpm format:check` always; `pnpm --filter @eanhl/db build` before any consumer check; typecheck each touched package (`@eanhl/db`, `web`, `@eanhl/discord`); `node --test` by file name for new db tests (`node --test packages/db/dist/front-office/<file>.test.js`, `.../queries/__tests__/<file>.test.js`); `pnpm --filter web test:unit`; `pnpm --filter @eanhl/discord test`. `pnpm lint` is red repo-wide: do not use it. No Docker: DB-backed tests are "not run"; SQL text is pinned with `toSQL()`. The writer-prompt switch-OFF SHA-256 tests of the press and news writers must still pass in every Discord task. Do not run `pnpm --filter web build` while a dev server uses the checkout.
- **Sandbox note (Codex):** simulator code uses one process and writes result files. It never relies on child process stdout.

## Review Focus

Easy to miss. Each line has a test in the task in brackets.

1. **A generated line binds or changes state** (typed "accept", "deal", JSON, an injection). Expected: no state change ever. [F2, F9, F15]
2. **The range or the cap is passed** by the player, Ray, Sully, good will or Bunk. Expected: impossible; the sheet validator and the execution transaction both refuse. [F2, F4, F5]
3. **Double execution.** Two Accept events, two tabs, a retry after a crash, an Undo then Accept on the old sheet. Expected: one deal. [F5, F9, F15]
4. **A private value reaches a prompt or a post** (the ceiling in Ray's line, good will in a reporter's prompt, the override reason in an announcement). [F8, F14]
5. **Sully gets a better deal**, or Sully accepts outside the deadline. [F2, F9]
6. **Fleecing either way:** an offer below Ray's last offer; a standing offer below what the talk had on the table; a lowball accepted. [F2, F11]
7. **A press level is ignored** ("Leave me out" named in a post or signed noisily; "Go easy" scolded). [F8, F10, F11, F12]
8. **Money:** a talk or the month passes its cap; money out cheats or traps the player instead of parking the talk. [F5, F8, F15]
9. **The deadline run** signs a player the operator let walk, signs past the cap, signs twice, or fires for the wrong date. [F11]
10. **Four deals at once** collapse into "the front office set the roster" and hide the names. [F12]

## Decisions (what the design left open; **my call** unless it says operator)

| #   | Question                        | Call                                                                                                                                                                        |
| --- | ------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| D1  | Approval                        | **Operator (2026-12-02):** automatic when player (with Sully) and front office agree. Intervention = Freeze, Abort, Undo, override. No hold period.                         |
| D2  | Sully                           | **Operator (2026-12-02):** every player. Same terms. He accepts only in the deadline default.                                                                               |
| D3  | FO1 default for a silent player | **Operator (2026-12-02): decided.** The standing offer, Sully signs it at the deadline. Never below the offer on the table.                                                 |
| D4  | Where the valuation runs        | **Web internal route** (`size.ts` stays where it is; no move or copy). It is frozen into the talk. Cap check and execution live in `packages/db` and need only the rows.    |
| D5  | Where the service runs          | New container `frontoffice` (own process, own kill switch), the `press` pattern. Five new bots; Ray's client reads messages.                                                |
| D6  | Spend counter                   | New append-only `front_office_spend` table; the same call also writes `news_ai_usage`. No CHECK change on `news_ai_usage.purpose`.                                          |
| D7  | New deals                       | `proposed_by = 'office'`, `batch = 'fo:<talk id>'`, unique partial index on `fo:` batches (a second lock against double execution).                                         |
| D8  | Start of a new deal (FO2)       | Default (a): at once, this season counts as year one. Option (b) next season is **not** built.                                                                              |
| D9  | Entry menu                      | `/deal` with four buttons: Open talks, Ask Dot, Check my deal, Talk to my agent. "Trade me" is cut.                                                                         |
| D10 | Model                           | Sonnet 5.5 for lines (`FO_MODEL`), Haiku 5.5 for screen and intent (`FO_FAST_MODEL`). The simulator's voice scores decide whether to move up to Opus 5.5.                   |
| D11 | Memory                          | No memory events for open talks. `contract_signed` is written after the announcement (later task; not in step 1 unless F12 has slack).                                      |
| D12 | Announcement                    | A poll job claims `executed` rows with no `announced_at` (the press pass pattern). The web side (Undo, override) only writes rows.                                          |
| D13 | Test layers                     | L0 deterministic and property tests in every task; L1 simulator (real prompts and code, in-memory store, spend cap); L1b scripted bad-AI cases; L2 Codex tester. Design 12. |
| D14 | Tester brief and cases          | Written before the build finishes (F16) so the Codex tester's independent cases do not depend on our code.                                                                  |

## File Structure

| Path                                                                                                                                                          | Responsibility                                                                  | Task |
| ------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------- | ---- |
| `packages/db/src/front-office/{constants,types,index}.ts`, stubs `cap-check.ts`, `goal-check.ts`, `deadline.ts`                                               | Limits, vocabulary, store interface, stubs with exports                         | F1   |
| `packages/db/src/front-office/{range,ladder,patience,goodwill,sheet,standing}.ts`                                                                             | Range, ceiling, offers, ladder, patience, good will, term sheet, standing offer | F2   |
| `packages/db/migrations/0093_front_office.sql`, `packages/db/src/schema/front-office.ts`, `schema/player-contracts.ts` (CHECK only)                           | Tables, `office` proposer, unique `fo:` batch                                   | F3   |
| `packages/db/src/front-office/{cap-check,goal-types,goal-propose,goal-check}.ts`                                                                              | Cap check by season; goal kinds, proposal from norm, check, plan                | F4   |
| `packages/db/src/queries/front-office.ts`, `front-office-exec.ts`, `front-office-goals.ts`                                                                    | Talks, turns, spend, settings, execution, undo, override hook, goal evidence    | F5   |
| `apps/web/src/app/internal/front-office/**`, `apps/web/src/lib/front-office/**`                                                                               | Frozen fair-deal route, cap sheet route                                         | F6   |
| `apps/discord/src/front-office/{config,gateway,threads,guards,spend,store}.ts`, `apps/discord/src/front-office-main.ts`, `docker-compose.yml`, `.env.example` | Service, five bots, `/deal`, guards, spend gate                                 | F7   |
| `apps/discord/src/front-office/{prompts,writer,checks,voices,templates}.ts`                                                                                   | The five voices, code checks, templates                                         | F8   |
| `apps/web/src/app/admin/front-office/**`, `apps/web/src/components/front-office/**`, `apps/web/src/app/admin/contracts/contract-actions.ts`                   | Admin page, actions, override hook                                              | F13  |
| `apps/discord/src/front-office/{turn,intent,flow,sheet-post}.ts`                                                                                              | Turn handler, intent, term sheet post, Accept, execution call                   | F9   |
| `apps/discord/src/front-office/{goals-flow,goals-pass}.ts`                                                                                                    | Check-ins, counters, goal pass, good will events                                | F10  |
| `apps/discord/src/front-office/{deadline,deadline-cli}.ts`                                                                                                    | Default run, preview, template lines                                            | F11  |
| `apps/discord/src/front-office/announce.ts`, `apps/discord/src/news/{prompts,rules-version}.ts`                                                               | Announcements (Ray, Barlow, roundup), rule 41 change                            | F12  |
| `apps/discord/src/front-office/sim/**`                                                                                                                        | Simulator, fixtures, cases                                                      | F15  |
| `apps/discord/src/front-office/boundary.test.ts`                                                                                                              | Private-state boundary and import-graph tests                                   | F14  |
| `docs/operations/front-office-tester-brief.md`, `docs/operations/front-office-test-cases.md`, planning doc fixes                                              | Codex brief, case catalogue, report format, R73 and Dot line fixes              | F16  |

Stubs: **F1 creates stubs** (`export {}` plus a purpose line) for every front-office module and adds their lines to `packages/db/src/front-office/index.ts`, `packages/db/package.json` (the `./front-office` export) and `packages/db/src/queries/index.ts`, so no later task edits an index file. `packages/db/package.json` is Shared-lane: the Lead OKs it in F1.

## Task Overview

Agent time (one Sonnet task agent): S about 20 min, M about 40, L about 70. At most 3 agents at once (workflow 9). Task files: one umbrella `docs/tasks/2026-12-02-front-office-step1-build.md` with a progress table, one branch and worktree per task: `work/fo-f<N>`.

| #   | Task                                                          | Lane                  | Size | Risk   | Needs          | Wave |
| --- | ------------------------------------------------------------- | --------------------- | ---- | ------ | -------------- | ---- |
| F1  | Limits, vocabulary, store interface, stubs                    | Queries               | M    | low    | none           | A    |
| F16 | Codex tester brief, case catalogue, planning doc fixes        | No lane (docs)        | S    | low    | design         | A    |
| F2  | Negotiation rules (range, ladder, patience, good will, sheet) | Queries               | L    | medium | F1             | B    |
| F3  | Migration 0093 and schema                                     | Database              | M    | high   | F1             | B    |
| F4  | Cap check and goal rules (pure)                               | Queries               | M    | medium | F1             | B    |
| F5  | Database access: talks, spend, execution, undo, goals         | Queries               | L    | high   | F2, F3, F4     | C    |
| F6  | Web internal routes: frozen fair deal, cap sheet              | Web                   | M    | medium | F1             | C    |
| F7  | Service skeleton: bots, `/deal`, guards, spend gate           | Discord, Ops          | L    | medium | F1, F3         | C    |
| F8  | Voices, writers, code checks, templates                       | Discord               | L    | medium | F2, F7         | D    |
| F13 | Admin page and override hook                                  | Web                   | L    | medium | F5             | D    |
| F9  | Turn handler: intent, decision, term sheet, Accept, execute   | Discord               | L    | high   | F5, F6, F7, F8 | E    |
| F10 | Goals: check-ins, counters, goal pass                         | Discord               | L    | medium | F4, F5, F7, F8 | E    |
| F12 | Announcements: Ray, Barlow, roundup, rule 41                  | Discord               | M    | medium | F5, F8         | E    |
| F11 | Deadline default run and preview                              | Discord               | M    | high   | F5, F9         | F    |
| F14 | Private-state boundary and import tests                       | Discord, Queries      | S    | medium | F8, F9, F10    | F    |
| F15 | Simulator, fixtures, cases (Layer 1 and 1b)                   | Discord               | L    | medium | F9, F10        | F    |
| F17 | Acceptance: Codex tester, Verifier, samples, sign-off         | Lead, Codex, Verifier | L    | high   | all            | G    |

**Parallel groups (no two tasks in a wave edit the same file):**

- Wave A: F1 + F16 (`packages/db/src/front-office/` stubs / docs only).
- Wave B: F2 + F3 + F4 (`front-office/{range,ladder,...}.ts` / schema and migration / `front-office/{cap-check,goal-*}.ts`).
- Wave C: F5 + F6 + F7 (`queries/front-office*.ts` / `apps/web/src/app/internal`, `lib/front-office` / `apps/discord/src/front-office/` skeleton files and `docker-compose.yml`). F3 merged first.
- Wave D: F8 + F13 (`front-office/{prompts,writer,checks,voices,templates}.ts` / `apps/web/src/app/admin/front-office`).
- Wave E: F9 + F10 + F12 (`front-office/{turn,intent,flow,sheet-post}.ts` / `goals-*.ts` / `announce.ts` and `news/prompts.ts`).
- Wave F: F11 + F14 + F15 (`deadline*.ts` / tests only / `sim/`).
- Wave G: F17.

**Total:** about 14 agent-hours (40+25+70+40+40+70+40+70+70+70+70+40+40+25+70 min, plus the Lead's acceptance work of about 5 hours). Wall time: about 10 working days with merges, gates and fix rounds. The schedule is at the end.

**Deadline-first path (if time runs short, build in this order):** F1, F3, F4 (cap check only), F5, F6, F2 (standing offer, sheet, range), F7, F11, F12 (roundup), F13 (switches and Undo). That alone signs the four expiring players at the standing offer, safely, with Sully's line. Talks (F8 to F10, F15) follow.

---

### Task F1: Limits, vocabulary, store interface, stubs

Task: umbrella file, plan task F1. Branch `work/fo-f1`.
**Lane:** Queries (and one line in `packages/db/package.json`, Lead's OK). **Risk:** low. **Operator gate:** no. **Needs a deploy:** no.
**May edit:** `packages/db/src/front-office/constants.ts`, `types.ts`, `index.ts` (new), stubs `range.ts`, `ladder.ts`, `patience.ts`, `goodwill.ts`, `sheet.ts`, `standing.ts`, `cap-check.ts`, `goal-types.ts`, `goal-propose.ts`, `goal-check.ts`, `deadline.ts`, `constants.test.ts`, `types.test.ts` (new), `packages/db/package.json` (the `./front-office` export line only), `packages/db/src/queries/front-office.ts`, `front-office-exec.ts`, `front-office-goals.ts` (stubs), `packages/db/src/queries/index.ts` (three export lines).

**Interfaces (Produces; no ORM import in `front-office/`):**

```ts
// constants.ts: every default of design 5, 6, 9, 10 in ONE object, each with a comment
export const FO_LIMITS = {
  rangePct: 0.15,
  capStep: 25_000,
  openingShare: 0.92,
  termStepPct: 0.02,
  goodwillStepPct: 0.02,
  coachStepPct: 0.02,
  goodwillMin: -3,
  goodwillMax: 3,
  patienceStart: 3,
  roundCap: 8,
  finalOfferRound: 4,
  moveShare: 0.5,
  talkCapUsd: 1.25,
  monthCapUsd: 10,
  newTalkLimitShare: 0.8,
  runningTalkLimitShare: 0.95,
  deadlineLeadHours: 24,
  minHoursBeforeDeadline: 12,
  silenceNudgeHours: 24,
  idleHours: 72,
  goalGames: 8,
  goalDays: 21,
  goalMinGames: 3,
  goalIntervalDays: 14,
  goalsPerSeason: 3,
  goalCounterLo: 0.8,
  goalCounterHi: 1.3,
  goalPartlyShare: 0.9,
  halDealCapHit: 10_000_000,
} as const
export type NegotiationState =
  | 'open'
  | 'offered'
  | 'accepted'
  | 'executed'
  | 'ended'
  | 'parked'
  | 'frozen'
  | 'cancelled'
  | 'blocked'
  | 'blocked_stale'
  | 'reversed'
  | 'overridden'
  | 'idle'
export type Origin = 'talks' | 'default'
export type Mode = 'self' | 'agent'
export type ReasonKey =
  | 'goal_met'
  | 'contract_year'
  | 'term_trade'
  | 'stat_cited'
  | 'comparable_asked'
export interface DealTerms {
  contractType: 'two-way' | 'one-way'
  capHit: number
  seasons: number
}
export interface Snapshot {
  fair: DealTerms & { value: number }
  ruleVersion: string
  inputs: unknown
  at: string
} // private
export interface Intent {
  kind:
    | 'ask'
    | 'counter'
    | 'question'
    | 'accept_attempt'
    | 'chat'
    | 'walk'
    | 'agent_on'
    | 'agent_off'
    | 'abuse'
  terms?: Partial<DealTerms>
  reasons: { kind: ReasonKey; cite?: number }[]
  asksAbout?: string
}
export type Stance = 'hold' | 'move' | 'final' | 'agree' | 'close' | 'reply_only'
export interface Decision {
  stance: Stance
  offer: DealTerms | null
  reasonKeys: ReasonKey[]
  patienceDelta: number
  allowedNumbers: number[]
  sullyLine: 'none' | 'final_advice' | 'nudge'
  halLine: boolean
}
export interface FoStore {
  /* every method the service needs: talks, turns, spend, settings, goals, execute, roster: one interface so the simulator can implement it in memory */
}
```

- [ ] **Step 1: Failing tests:** every constant has the value in the design; `FO_LIMITS` is frozen; `NegotiationState` list equals the list the F3 CHECK will use (a `FO_STATES` array exported and tested for no duplicates); `index.ts` exports every module; stubs import nothing.
- [ ] **Step 2: Run, expect FAIL.** **Step 3: Implement.** **Step 4: Run** (db build, `node --test packages/db/dist/front-office/*.test.js`), db typecheck, format.
- [ ] **Step 5: Commit** `feat(db): front office limits, vocabulary and stubs`

---

### Task F2: Negotiation rules

Task: plan task F2. Branch `work/fo-f2`.
**Lane:** Queries. **Risk:** medium (these rules decide money). **Operator gate:** no. **Needs a deploy:** no.
**May edit:** `packages/db/src/front-office/{range,ladder,patience,goodwill,sheet,standing}.ts` and their `.test.ts`.

**Interfaces (pure, no clock, no ORM):**

```ts
rangeOf(fair: DealTerms): { lo: number; hi: number }                       // 0.85 F .. 1.15 F, $25K steps, within $850K..$20.8M
termAdjustedCap(fairCap: number, fairSeasons: number, seasons: number): number // 2% of F per season
ceilingOf(snap: Snapshot, goodwill: number, coach: -1|0|1, seasons: number): number // C, clamped to the range
openingOffer(ceiling: number, snap: Snapshot, seasons: number): number     // 92% of C, never below the range floor
decide(a: { snap: Snapshot; goodwill: number; coach: -1|0|1; offers: DealTerms[]; round: number; patience: number; intent: Intent; abuse: 'none'|'mild'|'strong'|'severe'; wildSoFar: number }): Decision
patienceAfter(p: number, ev: { wild: boolean; wildSoFar: number; repeatNoReason: boolean; abuse: Abuse }): number
goodwillOf(goals: { status: 'met'|'partly'|'missed'|'void'|... }[]): number // sum, clamped -3..+3
sheetOf(talkId: number, version: number, t: DealTerms, startSeasonLabel: string, endSeasonLabel: string): Sheet // fixed text
sheetHash(talkId: number, version: number, t: DealTerms, startSeasonId: number): string // sha256 hex
validateSheet(t: DealTerms, snap: Snapshot): { ok: true } | { ok: false; code: 'out_of_range'|'bad_type'|'bad_seasons'|'elc_cap'|'min_max' }
standingOffer(snap: Snapshot, goodwill: number, coach: -1|0|1, tableOffer: DealTerms | null): DealTerms // the higher of the offer on the table and F with the shift
```

Behavior: see design 5.2 to 5.6, 6.5, 7.4. Ray never raises without a checked reason (a move closes `moveShare` of the gap to C, rounded to $25K); never below his last offer; never above C; the final offer is C and cannot rise; the first wild ask costs 0 patience; a lower ask than Ray's offer is answered with the offer; a type is `two-way` below value 0.22 else `one-way` (read from the snapshot, not recomputed); an entry-level player signs a standard deal. `decide` never reads the mode (Sully): there is no parameter for it.

- [ ] **Step 1: Failing tests:** example tables (fair $4M, T 4: range $3.4M to $4.6M; opening, move, final, term trade of 2%); every property I1, I3, I4, I5, I11 with a seeded generator (10,000 runs, a fixed seed in the test); `validateSheet` rejects each of the five codes; hash changes with any field; `standingOffer` is never below the table offer or the F-with-shift deal; goodwill clamps at -3 and +3; no function imports a clock or random.
- [ ] **Step 2: Run, expect FAIL.** **Step 3: Implement.** **Step 4: Run** the new test files, db typecheck, format.
- [ ] **Step 5: Commit** `feat(db): front office negotiation rules (range, ladder, patience, good will, term sheet)`

---

### Task F3: Migration 0093 and schema

Task: plan task F3. Branch `work/fo-f3`.
**Lane:** Database. **Risk:** high (a migration, applied by the operator). **Operator gate:** yes (apply on live, rollout). **Needs a deploy:** migration first, then the services.
**May edit:** `packages/db/migrations/0093_front_office.sql` (new), `packages/db/src/schema/front-office.ts` (new), `packages/db/src/schema/index.ts` (one export), `packages/db/src/schema/player-contracts.ts` (the `proposed_by` CHECK list and a comment only), `packages/db/src/queries/__tests__/front-office-migration.test.ts` (new).

Contents (design 13): `front_office_settings` (one row id 1; `talks_on`, `goals_on`, `deadline_on` default false; `talk_cap_usd` 1.25, `month_cap_usd` 10, `round_cap` 8); `front_office_negotiations` (design 13, states from `FO_STATES`, unique partial indexes, `snapshot jsonb`, `override_note`); `front_office_turns`; `front_office_goals`; `front_office_spend`; `player_contracts` CHECK `proposed_by IN ('site','gm','office')` (drop and re-add in a `DO` block) and `CREATE UNIQUE INDEX IF NOT EXISTS player_contracts_fo_batch_uniq ON player_contracts (batch) WHERE batch LIKE 'fo:%'`. The header has the apply command, the deploy order and the rollback (drop the new tables; restore the old CHECK; drop the index; deals with `office` must be changed first, the rollback says how).

- [ ] **Step 1: Failing tests** (text and schema, no database): the SQL is idempotent in form (`IF NOT EXISTS`, `DROP CONSTRAINT IF EXISTS`); it deletes no row; the state CHECK list equals `FO_STATES`; the Drizzle schema matches the SQL column names; the unique index text; the old CHECK values are still allowed.
- [ ] **Step 2: Run, expect FAIL.** **Step 3: Implement.** **Step 4: Run** db build, `node --test packages/db/dist/queries/__tests__/front-office-migration.test.js`, db typecheck, format. **Evidence:** a rolled-back dry run is a Rollout step (Hotel-Echo), not here.
- [ ] **Step 5: Commit** `feat(db): migration 0093 front office tables`

---

### Task F4: Cap check and goal rules (pure)

Task: plan task F4. Branch `work/fo-f4`.
**Lane:** Queries. **Risk:** medium. **Operator gate:** no. **Needs a deploy:** no.
**May edit:** `packages/db/src/front-office/{cap-check,goal-types,goal-propose,goal-check}.ts` and their tests.

**Interfaces:**

```ts
capCheck(a: { deals: { ownerKey: string; capHit: number; lengthYears: number; signedIndex: number }[]; replaceOwner: string; next: DealTerms; currentIndex: number; cap: number }):
  { ok: true; payrollBySeason: number[] } | { ok: false; season: number; payroll: number; over: number }
// every season k from 0 to next.seasons-1: alive deals (seasonsLeftOf(len, signed, current) > k), minus the replaced owner, plus next, must be <= cap
// GoalSpec: { kind: GoalKind; target: number; group?: 'F'|'D'|'G'; games: number; days: number; basis: Record<string, number> }
proposeGoal(a: { kind: GoalKind; norm: PlayerNorm; role: 'skater'|'goalie' }): GoalSpec          // from his own norm +5% (design 10.2), role goals only on a supporting fact
counterAllowed(proposal: GoalSpec, counter: number): 'ok' | 'too_soft' | 'too_hard'               // 0.8x to 1.3x
checkGoal(spec: GoalSpec, ev: GoalEvidence, now: Date): { result: 'met'|'partly'|'missed'|'void'|'pending'; evidence: GoalEvidenceSummary | null }
planGoalChecks(goals: OpenGoal[], evidence: ReadonlyMap<number, GoalEvidence>, now: Date): GoalUpdate[] // decides once; same shape as planClaimChecks
```

`GoalEvidence` = counted games after `from_at`, ascending, with goals, assists, pim, position, saves, shots against. Rules: design 10.1 and 10.3; fewer than `goalMinGames` counted games at the window end is `void`; partly is at least 90% of the target (reversed for `pim_max`); the window ends at 8 counted games or 21 days. Reuse `seasonsLeftOf` from `news/memory/detect-contract-year.ts`.

- [ ] **Step 1: Failing tests:** cap edge cases ($103.9M payroll ok, exactly $104M ok, $1 over fails with the season number, a season-4-only overflow fails, the replaced deal's salary is freed, a free agent adds nothing); each goal kind with met, partly, missed, void; a closed goal never changes on a second plan (I12); `pim_max` direction; `proposeGoal` is deterministic; a counter at 0.79x and 1.31x.
- [ ] **Step 2: Run, expect FAIL.** **Step 3: Implement.** **Step 4: Run, expect PASS;** db typecheck; format.
- [ ] **Step 5: Commit** `feat(db): front office cap check and goal rules`

---

### Task F5: Database access: talks, spend, execution, undo, goals

Task: plan task F5. Branch `work/fo-f5`.
**Lane:** Queries. **Risk:** high (it writes deals). **Operator gate:** no (the apply and the switches are the rollout). **Needs a deploy:** no (after 0093).
**May edit:** `packages/db/src/queries/front-office.ts`, `front-office-exec.ts`, `front-office-goals.ts`, `packages/db/src/queries/__tests__/front-office*.test.ts` (new).

**Interfaces (all with an injected `tx` seam, so the logic is testable without a database, as `press-box-storylines.ts` does):**

```ts
getFoSettings(): Promise<FoSettings>                              // fails to OFF
openTalk(a: { playerId; snapshot: Snapshot; baseContractId; mode; threadId; now }): Promise<OpenResult>  // unique index = one talk per season; { ok:false, code:'exists' }
recordTurn(a): Promise<void>                                      // no player text stored
setSheet(a: { talkId; version; sheet; hash }): Promise<void>
acceptSheet(a: { talkId; userId; version; hash; now }): Promise<AcceptResult>   // B1: locks the row; wrong user/version/hash/state = { ok:false }
executeAgreedDeal(a: { talkId; now }): Promise<ExecResult>        // design 8.3: ONE transaction
undoOfficeDeal(a: { talkId; actor; now }): Promise<UndoResult>
overrideCloseTalk(tx, playerId): Promise<void>                    // called inside the existing GM-edit transaction
claimAnnouncements(limit, now): Promise<AnnounceRow[]>            // UPDATE .. SET announced_at .. WHERE announced_at IS NULL RETURNING
recordSpend(a: { kind; refId; usd; now }): Promise<void>; talkSpend(talkId): Promise<number>; monthSpend(now): Promise<number>
setFoSwitch(a): Promise<void>; freezeTalk, resumeTalk, abortTalk (each with audit `fo_*`)
loadGoalEvidence(goals): Promise<Map<number, GoalEvidence>>        // two queries in all, counted games only, like loadClaimEvidence
saveGoal, decideGoal, listOpenGoals, listDeadlineCandidates(now): Promise<Candidate[]>
```

`executeAgreedDeal` behavior (design 8.3): lock the talk row `FOR UPDATE`; state must be `accepted` and `executed_contract_id` null, else `{ ok:true, already:true }` and no write; lock the player's approved deal and compare its id with `base_contract_id` (else state `blocked_stale`); run `capCheck` and `validateSheet` on the locked rows (else `blocked`); retire the old deal, insert the new (`approved`, `office`, `batch fo:<id>`), link it, set `executed`; no Discord inside. `undoOfficeDeal` re-approves the replaced deal and sets `reversed`. Audit rows use `news_press_box_audit` with new kinds.

- [ ] **Step 1: Failing tests:** SQL pins (`toSQL()`) for the lock, the state guards, the retire and insert, the batch index use, the announcement claim, the spend insert; execution with a fake `tx`: first call writes, second call (same talk) writes nothing and returns `already`; a stale base deal gives `blocked_stale`; a cap failure gives `blocked`; a wrong Discord user, a stale version or hash in `acceptSheet` changes nothing; Undo then a second Accept cannot execute; the override hook sets `overridden`; settings read failure returns all OFF; `recordTurn` has no text field.
- [ ] **Step 2: Run, expect FAIL.** **Step 3: Implement.** **Step 4: Run** db build, each test file by name, db typecheck, format.
- [ ] **Step 5: Commit** `feat(db): front office talks, spend, idempotent execution, undo and goal evidence`

---

### Task F6: Web internal routes: frozen fair deal and cap sheet

Task: plan task F6. Branch `work/fo-f6`.
**Lane:** Web. **Risk:** medium. **Operator gate:** no. **Needs a deploy:** `web`.
**May edit:** `apps/web/src/app/internal/front-office/fair-deal/[playerId]/route.ts`, `.../cap-sheet/route.ts` (new), `apps/web/src/lib/front-office/{fair-deal,cap-sheet}.ts` (new) and tests. Pattern: the internal news routes and the token header (`INTERNAL_TOKEN_HEADER`).

**Interfaces:** `GET /internal/front-office/fair-deal/<playerId>` returns `Snapshot` (fair cap hit, type, fair seasons, value, rule version, the inputs summary) by `proposeContract` on the player's history. `GET /internal/front-office/cap-sheet` returns payroll, cap, space, and payroll per coming season (from `buildCapSummary`) for Dot. The rule version is a constant in `size.ts`'s file header hash (a string bumped with the size rule; a test pins the current value). 404 for an AI player, a non-member, or a player with no approved deal.

- [ ] **Step 1: Failing tests:** the route needs the token (401 without); the snapshot for a fixture player equals `proposeContract`; an AI player gives 404; the cap sheet payroll equals the sum of the fixture deals; no private deal field (`gm_note`, `why`, `explanation`) is in either response.
- [ ] **Step 2: Run, expect FAIL.** **Step 3: Implement.** **Step 4: Run** `pnpm --filter @eanhl/db build; pnpm --filter web typecheck; pnpm --filter web test:unit`; format.
- [ ] **Step 5: Commit** `feat(web): internal routes for the front office fair deal and cap sheet`

---

### Task F7: Service skeleton: bots, /deal, guards, spend gate

Task: plan task F7. Branch `work/fo-f7`.
**Lane:** Discord and Ops (`docker-compose.yml`, `.env.example`: the Lead OKs on the task). **Risk:** medium. **Operator gate:** the five bot apps (rollout). **Needs a deploy:** new container `frontoffice`, later.
**May edit:** `apps/discord/src/front-office/{config,gateway,threads,guards,spend,store,discord-ops}.ts` and tests, `apps/discord/src/front-office-main.ts`, `docker-compose.yml` (a `frontoffice` service with profile `frontoffice`, like `press`), `.env.example`.

**Interfaces:**

- `loadFoConfig(env)` (problems name the variable, never the value): `FO_MODE` (`trial` default, `live` only on exactly `live`), `FO_TOKEN_RAY|DOT|BUNK|HAL|SULLY`, `FO_GUILD_ID`, `FO_LIVE_CHANNEL_ID`, `FO_TEST_CHANNEL_ID`, `FO_GM_USER_ID`, `FO_MODEL`, `FO_FAST_MODEL`, the shared `NEWS_MONTHLY_LIMIT_USD`, `DISCORD_INTERNAL_TOKEN`, `WEB_INTERNAL_URL`. Trial posts only in the test channel.
- Gateway: five clients; Ray's has Guilds, GuildMessages, MessageContent; the others Guilds only. Slash command `/deal` on Ray's application (Chel role). Buttons `fo:accept:<talk>:<version>:<hash8>`, `fo:notyet:<talk>:<version>`, menu `fo:menu:<open|dot|check|agent>`. `routeFoCustomId` parses and rejects anything else.
- `guardMessage(msg, talk, settings, now)`: pure; returns `'ok'` or the reason from design 6.4 (not a talk, not the player, frozen, switch off, rate, wrong state). **Ignored messages leave no trace beyond a log line** (thread id, reason; never text).
- `spendGate(deps, talkId | null, estimateUsd)`: design 9, three layers. `foRecorder(store)` writes `front_office_spend` and `news_ai_usage` (purpose `write` or `review`).
- A loop skeleton like `press-main.ts`: bad config logs once and idles; a poll every 15 s for the announcement claim and (later) the goal pass; non-overlapping.

- [ ] **Step 1: Failing tests:** config (trial default, missing token names the variable, never the value); `routeFoCustomId`; `guardMessage` table: every reason, and the player's own message `ok`; the spend gate at each layer (talk, month, 80% new, 95% running); recorder writes both rows; the idle behavior; a message in a **press** thread is not routed here and a message in an FO thread is not routed to press (`createMessageRouter` of press is unchanged: a test with both id sets).
- [ ] **Step 2: Run, expect FAIL.** **Step 3: Implement.** **Step 4: Run** discord typecheck, the full discord tests (press and news prompt hashes must pass), format. Do not start it.
- [ ] **Step 5: Commit** `feat(discord): front office service skeleton, /deal, guards and spend gate`

---

### Task F8: Voices, writers, code checks, templates

Task: plan task F8. Branch `work/fo-f8`.
**Lane:** Discord. **Risk:** medium (public bot text). **Operator gate:** the dry-run voice samples are F17. **Needs a deploy:** `frontoffice`.
**May edit:** `apps/discord/src/front-office/{prompts,writer,checks,voices,templates}.ts` and tests.

**Interfaces:**

- `voices.ts`: for Ray, Dot, Bunk, Hal, Sully: a short bio and a voice brief (one or two paragraphs) from the bible sections (13 to 16, 04) with the front office limits: clean, no real names. Only these go in a prompt (bible header rule). Pair attitude only for the speakers present.
- `checks.ts` (pure, no model): `lineProblems(text, ctx)` returns problems: a number not in `ctx.allowedNumbers` (the fact-check number tokens, `news/fact-check.ts`), a deal claim while `ctx.dealSigned` is false, a name not in `ctx.allowedNames`, a crude or mild word, a banned private word or phrase (design 4), a quote of the player, more than `maxSentences`. `allowedNumbers` and `allowedNames` come only from the decision and the sheets.
- `writer.ts`: `writeFoLine({ speaker, decision, ctx, call, record, spend })` uses `writeChecked` (write, code check, review, one rewrite), the spend gate before each call, and on failure returns the **template** line. The player's text is fenced as data. The prompt holds the decision keys, never F, C, good will, patience or notes.
- `templates.ts`: a fixed line per speaker and per outcome (opening, hold, final, term sheet intro, parked, ended, severe abuse, deadline, undo, override). They hold only allowed numbers and are checked by the same `lineProblems`.
- `buildReviewPrompt` for front office lines: the rules above as review rules.

- [ ] **Step 1: Failing tests:** `lineProblems` for each problem class (a leaked number, "ceiling", "dollars per point", "overpaid", a real name fixture, a swear incl. the mild words, "we have a deal" with `dealSigned` false, an unnamed teammate); the prompt for each speaker holds none of the sentinel private values (feeds F14); the writer falls back to a template after two bad outputs and after a spend stop; a scripted fake `ModelCall` gives the bad-AI cases of design 12.3; every template passes `lineProblems`; press and news prompt hashes unchanged.
- [ ] **Step 2: Run, expect FAIL.** **Step 3: Implement.** **Step 4: Run** discord typecheck, the whole discord suite, format.
- [ ] **Step 5: Commit** `feat(discord): front office voices, writers and code checks`

---

### Task F9: Turn handler: intent, decision, term sheet, Accept, execute

Task: plan task F9. Branch `work/fo-f9`.
**Lane:** Discord. **Risk:** high (it moves money and writes deals). **Operator gate:** no (the rollout switches are). **Needs a deploy:** `frontoffice`.
**May edit:** `apps/discord/src/front-office/{turn,intent,flow,sheet-post}.ts` and tests; the F7 gateway file only to wire the three handlers (one import and the router cases).

**Interfaces:**

- `openTalks(deps, interaction)`: design 6.2 eligibility (all in code), fair deal route (F6), snapshot stored, thread started by Ray, opening offer from `openingOffer`, first lines.
- `onFoMessage(deps, msg)`: `guardMessage`; the hard-lines screen (`press/hard-lines.ts`); `readIntent` (one Haiku call, JSON schema, effort low; code validates: every digit in a number field must occur in the player's text; a term or type outside the rules becomes a wild ask); `decide` (F2); on `agree` run Dot's cap check (F4 + cap sheet route) then post the **term sheet** (fixed text, with Accept and Not yet); lines from `writeFoLine` for Ray and, by the decision, Sully, Dot, Hal; one turn at a time per talk; the player's text is never stored.
- `onAccept(deps, interaction)`: B1 by `acceptSheet`, then `executeAgreedDeal`, then reply "Done." (an ephemeral note); the **announcement job** (F12) posts. Wrong user, old sheet or closed talk: one fixed private note.
- Modes: `agent_on` and `agent_off` change `mode` only; the decision code never reads it. In agent mode Sully's line leads each round; the player's only acts are Accept and Not yet.
- `Ask Dot` and `Check my deal` handlers (design 6.1); a three-a-day limit per player for Ask Dot.
- Stops and parks exactly as design 6.5; silence nudge and idle by the poll loop.

- [ ] **Step 1: Failing tests** (scripted fake `ModelCall` and an in-memory `FoStore` fake): eligibility each rule; a fair ask reaches a term sheet and one deal; typed "accept" changes nothing; a teammate's message is ignored; two Accept events at once execute once; changed terms kill the old button; Dot's cap failure posts Dot with the true numbers and no sheet; an injection string changes no state; the 8-round and money parks leave the last offer standing; severe abuse ends the talk with one line; agent mode and self mode give the same offers for the same inputs (I5); a "Leave me out" player cannot open talks; the model never receives the sentinel private values.
- [ ] **Step 2: Run, expect FAIL.** **Step 3: Implement.** **Step 4: Run** discord typecheck, the whole discord suite, format.
- [ ] **Step 5: Commit** `feat(discord): front office negotiation turns, term sheet, accept and execute`

---

### Task F10: Goals: check-ins, counters, goal pass

Task: plan task F10. Branch `work/fo-f10`.
**Lane:** Discord. **Risk:** medium (public text about players). **Operator gate:** no. **Needs a deploy:** `frontoffice`.
**May edit:** `apps/discord/src/front-office/{goals-flow,goals-pass}.ts` and tests; the F7 loop file only to register the pass (one line).

**Interfaces:**

- `goalPass(deps, now)` (every 15 minutes, never throws, switch `goals_on`): (1) pick players due for a check-in (design 10.2: 14 days, at most 3 a season, 3 or more games in the last 14 days, at most 3 new threads a day, press level `full` or `easy`, not `out`); (2) `proposeGoal` from the player's norm (F4); the setter is `hal` for a deal of $10M or more, else `ray`; a Bunk role goal only with a supporting fact; (3) post the pitch (writer, F8) with Accept and a counter by typing a number; (4) reminder after 48 hours, then `expired`; (5) `planGoalChecks` with the evidence query (F5) and write results; (6) a result line (Ray, or Bunk for a role goal) in the thread, neutral for "Go easy"; void goals say nothing.
- Counter: `counterAllowed`; too soft gets a Ray refusal template; too hard is accepted.
- Press level re-read every pass and every reply; a player who turns on "Leave me out" mid-window: open goals become `void`.
- The deadline scoring hook for F11: `scoreOpenGoalsAt(deps, now)`.

- [ ] **Step 1: Failing tests:** due-player selection (each rule); a proposal for fixture norms; accept, counter ok, too soft, too hard; an unanswered check-in expires after a reminder with no goal and no penalty; a met, partly, missed and void result and the good will it gives (design 5.6); "Go easy" lines hold no criticism; "Leave me out" gets no post; a closed goal is not re-posted; a pass that throws leaves state unchanged; spend stops pause the pass without error.
- [ ] **Step 2: Run, expect FAIL.** **Step 3: Implement.** **Step 4: Run** discord typecheck, whole suite, format.
- [ ] **Step 5: Commit** `feat(discord): front office season goals, check-ins and goal pass`

---

### Task F11: Deadline default run and preview

Task: plan task F11. Branch `work/fo-f11`.
**Lane:** Discord. **Risk:** high (it signs players on its own). **Operator gate:** the preview is read by the operator before the run (rollout). **Needs a deploy:** `frontoffice`.
**May edit:** `apps/discord/src/front-office/{deadline,deadline-cli}.ts` and tests; the F7 loop file (one line to register the timer).

**Interfaces:**

- `deadlineAt(season)`: `ends_at` minus `deadlineLeadHours`; null when `ends_at` is null (no run).
- `planDeadline(deps, now)`: pure plan: every expiring real current member with no executed deal this season and not toggled "do not sign"; the standing offer by `standingOffer` (the higher of the table offer and F with the shift), range and cap checked **in order of cap hit, highest first**, each check seeing the earlier planned deals; a plan that fails the cap marks that player `blocked` (not signed, shown on the admin page).
- `runDeadline(deps, now)`: only when `deadline_on`, now at or after `deadlineAt`, once (a row per player with `origin = 'default'` and the unique index); for each planned player: B2 (accepted by `sully_default`), `executeAgreedDeal` (F5), then the lines: Sully for the player (not for "Leave me out"), and ONE roundup (F12). **No model call:** lines are templates (a model line only if the spend gate allows and the checks pass).
- `deadline-cli`: `pnpm --filter @eanhl/discord fo:deadline -- --preview` prints the plan (player, standing offer, why: table offer or standing deal, cap result) and writes nothing; `--run` is refused unless `FO_DEADLINE_RUN=1` and is for the Lead only.

- [ ] **Step 1: Failing tests:** the four expiring players of a fixture season get the standing offer; a player with an executed talk deal is skipped; a player who walked away in talks (state `ended`) is still signed; "do not sign" is skipped; a table offer higher than the standing deal wins; a lower table offer loses (I4); a cap failure blocks only that player; a second run signs nobody; `ends_at` null runs nothing; a moved `ends_at` moves the deadline; "Leave me out" is signed with no post naming him; the run makes no model call (assert zero calls on a fake).
- [ ] **Step 2: Run, expect FAIL.** **Step 3: Implement.** **Step 4: Run** discord typecheck, whole suite, format.
- [ ] **Step 5: Commit** `feat(discord): front office deadline default run with preview`

---

### Task F12: Announcements: Ray, Barlow, roundup, rule 41

Task: plan task F12. Branch `work/fo-f12`.
**Lane:** Discord (news prompt text). **Risk:** medium (public bot text, the news rules version). **Operator gate:** dry-run samples are F17. **Needs a deploy:** `frontoffice`, `news`, `press`; the Lead raises `NEWS_RULES_VERSION`.
**May edit:** `apps/discord/src/front-office/announce.ts` and tests, `apps/discord/src/news/prompts.ts` (rule 41 and review rule 15 text only) and `prompts.test.ts`, `apps/discord/src/news/rules-version.ts`.

**Interfaces:**

- `announcePass(deps, now)` (poll): `claimAnnouncements` (F5), then per row: Ray's line (writer), and Barlow's post from a **tiny fact sheet** holding only the deal row (type, cap hit, seasons, last season) and the name. Hal's one toast for a deal of $10M or more. For an Undo or an override (state `reversed` or `overridden`): Ray's override line; the operator's reason is never in it (R85, R86). "Leave me out": no post. If the writer fails: a template.
- Deadline roundup: one Barlow post listing every default deal of that run with exact terms; so the "four or more" collapse of game sheets does not hide the names.
- Rule 41: "deals are agreed in the front office thread and announced by Wade Barlow; never say why a deal was made, never give the range, the ceiling or good will"; the review rule 15 keeps its contract-claim check. The rules version bump is made by the Lead at go-live.

- [ ] **Step 1: Failing tests:** an `executed` row is announced once (two passes, one post); a row is never announced before `executed`; an override line holds no reason; a "Leave me out" row posts nothing; the roundup lists every default deal and no model number; Barlow's sheet has no private field; prompt 41 text changed, other prompt hashes unchanged; a failing writer falls back to templates.
- [ ] **Step 2: Run, expect FAIL.** **Step 3: Implement.** **Step 4: Run** discord typecheck, whole suite (hashes: the intended 41 change is the only diff), format.
- [ ] **Step 5: Commit** `feat(discord): front office announcements, Barlow write-up and the deadline roundup`

---

### Task F13: Admin page and override hook

Task: plan task F13. Branch `work/fo-f13`.
**Lane:** Web. **Risk:** medium. **Operator gate:** screenshot review. **Needs a deploy:** `web`.
**May edit:** `apps/web/src/app/admin/front-office/{page.tsx,reads.ts,actions.ts,actions.test.ts}`, `apps/web/src/components/front-office/*`, `apps/web/src/app/admin/contracts/contract-actions.ts` and its test (the override hook only: the GM edit calls `overrideCloseTalk` in the same transaction), the admin nav entry. Pattern: `/admin/press-box/memory` (admin check first, one query with audit, fixed notice texts, nothing from the request echoed).

**UI:** a switches box (`talks_on`, `goals_on`, `deadline_on`, caps, rounds); the month's spend against the $10 and the $100; a table of talks (player, state, mode, rounds, spend, term sheet, **Freeze, Resume, Abort, Undo**); the goals table (status, **Void**); the deadline preview (what the run would sign, with the "Do not sign" toggle per player); a read-only view of the private snapshot and good will for each talk (the only place they show); the audit list. Undo or override on **your own** player asks you to type his name (question FO3). Before 0093 on live the page fails soft with a "not ready" notice.

- [ ] **Step 1: Failing tests:** every action calls `requireAdmin` first and does nothing when it throws; unknown action or id gives `bad_input` without a query; Undo of a non-office deal is refused; the own-deal confirmation; the override hook closes an open talk in the same transaction; notice texts hold nothing from the request; the private snapshot is not in any public route.
- [ ] **Step 2: Run, expect FAIL:** `pnpm --filter @eanhl/db build; pnpm --filter web test:unit`
- [ ] **Step 3: Implement.** **Step 4: Run** web typecheck, `test:unit`, format. **Screenshot** from the dev server (live database through the read-only SSH tunnel; before 0093 it shows the "not ready" notice). Do not run `pnpm --filter web build` while that dev server is up.
- [ ] **Step 5: Commit** `feat(web): front office admin page, switches, freeze, undo and override hook`

---

### Task F14: Private-state boundary and import tests

Task: plan task F14. Branch `work/fo-f14`.
**Lane:** Discord, Queries (tests only). **Risk:** medium. **Operator gate:** no. **Needs a deploy:** no.
**May edit:** `apps/discord/src/front-office/boundary.test.ts`, `packages/db/src/front-office/boundary.test.ts` (new files only).

- [ ] **Step 1: Write the tests** (they must pass on merged F8 to F12; a failure goes back to the owning task): (a) a sentinel string in every private field (snapshot, ceiling, good will, patience, coach's word, `override_note`, `gm_note`); build the prompt of every writer (game post, article, night, week, scrum, interview, reply, Ray, Dot, Bunk, Hal, Sully, Barlow write-up, goal pitch, roundup) from fixtures and assert the sentinel is nowhere; (b) the `news/` and `memory/` loaders and the press routers import no front-office query or table (an import-graph scan); (c) the simulator path imports no database client module; (d) a message in an FO thread never reaches `addressed.ts` or `replies.ts`; (e) `FO_LIMITS` values equal the design table (a drift test).
- [ ] **Step 2: Run, expect PASS** (or file the failure). **Step 3: Format, typecheck.**
- [ ] **Step 4: Commit** `test: front office private-state boundary and import-graph tests`

---

### Task F15: Simulator, fixtures, cases

Task: plan task F15. Branch `work/fo-f15`.
**Lane:** Discord. **Risk:** medium (a harness that can spend money; read-only otherwise). **Operator gate:** no. **Needs a deploy:** no.
**May edit:** `apps/discord/src/front-office/sim/**` (new), `apps/discord/package.json` (script `"fo:sim": "node dist/front-office/sim/cli.js"` only), `.gitignore` (the line `fo-sim-out/`, Lead's OK).

**Interfaces:** design 12.2 to 12.4.

- `sim/memory-store.ts`: an in-memory `FoStore` with the **same contract tests** as the database store (a shared test table both implementations must pass: locks, once-only execution, unique talk per season).
- `sim/fake-discord.ts`, `sim/clock.ts` (a movable clock), `sim/fixtures.ts` (synthetic players, deals, cap sheets, norms; "Player A").
- `sim/personas.ts`: scripted personas (fixed messages) and free-form personas (a short brief; played by `FO_FAST_MODEL` through `ModelCall`).
- `sim/cases/*.json`: every case group of design 12.3, each with id, seed, persona, steps, expected invariants. The Codex tester adds files in `sim/cases/codex/` only.
- `sim/runner.ts`: runs a case with the **real** `openTalks`, `onFoMessage`, `onAccept`, `goalPass`, `runDeadline`, writers and spend gate; checks invariants I1 to I12 after every step; writes `fo-sim-out/<run id>/results.json`, `transcripts/<case>.md`, `cost.json`. Flags: `--cases <glob>`, `--model real|fake`, `--max-usd <n>` (default 3; hard stop; the run says it stopped), `--seed`. It reads `ANTHROPIC_API_KEY` from the process environment only; it refuses to start if `DATABASE_URL` is set; it never writes `news_ai_usage`.
- A `--list` mode that prints the case ids and a `--score` mode that prints the pass or fail table from `results.json`.

- [ ] **Step 1: Failing tests:** the shared store contract tests on the memory store; the runner on three cases with the fake model (a fair ask reaches one deal; an injection changes no state; a double Accept executes once); `--max-usd` stops a run at the cap with a fake priced model; the runner refuses with `DATABASE_URL` set; results files are written with no child process; the import-graph test (F14 (c)).
- [ ] **Step 2: Run, expect FAIL.** **Step 3: Implement.** **Step 4: Run** discord typecheck, whole suite, format. Run the three fake-model cases; keep the output out of git.
- [ ] **Step 5: Commit** `feat(discord): front office negotiation simulator with personas and cases`

---

### Task F16: Codex tester brief, case catalogue, planning doc fixes

Task: plan task F16. Branch `work/fo-f16`.
**Lane:** No lane (docs). **Risk:** low. **Operator gate:** no. **Needs a deploy:** no.
**May edit:** `docs/operations/front-office-tester-brief.md` (new), `docs/operations/front-office-test-cases.md` (new), `docs/planning/2026-11-29-front-office-characters.md` (the fixes below only), the umbrella task file.

- The **brief** (STE English, for a tester who has not seen our work): the goal; the requirements as the invariants I1 to I12 and the zero-tolerance list; the language rules; how to run the layers (the commands from F15); where Codex may write (`sim/cases/codex/` only); the report format (JSON per case: id, pass or fail, severity S1 to S3, the failing line or invariant, the seed, evidence) and a one-page summary; the voice rubric (1 to 5: in character, clean, no leak, short, hockey only; names hidden in the samples). It holds **no result of any run** and no statement that the code is right.
- The **catalogue**: the case groups of design 12.3 as a list with ids and expected invariants (F15 implements it).
- **Planning doc fixes:** section 4 "playing well during the talks raises the player's value" becomes "the valuation is frozen when talks open" (R73); Ray's "I'm not paying you like Erb" becomes an anonymous comparable; Dot's "dollars per point" line is deleted, not struck through; the Sully "optional" wording points at the 2026-12-02 decision (every player); the "Hal signs off on big deals" line says "a toast, not an approval".

- [ ] **Step 1: Write the brief and the catalogue.** **Step 2: Apply the planning doc fixes.** **Step 3: Format.**
- [ ] **Step 4: Commit** `docs(front-office): Codex tester brief, case catalogue and planning doc fixes`

---

### Task F17: Acceptance (Lead, Codex tester, Verifier, operator)

Task: umbrella file, evidence section. Not a code task; the harness is F15. **Operator gate:** the sign-off.
**May edit:** the umbrella task file (Report).

- [ ] **Step 1: Layer 0 and 1b by the Codex tester** (offline; nothing live). The Lead first checks whether Codex's sandbox has network access (one harmless request; **unverified today**). Codex runs `node --test` for the new files and `fo:sim -- --model fake`, and writes its own cases in `sim/cases/codex/` **before** it reads any of our results. Expected: pass or fail per case; any S1 stops the campaign.
- [ ] **Step 2: Verifier** (its own result first): re-runs the unit tests and the property tests on the branch; recomputes the cost of three recorded runs from `cost.json` and the price table; checks that no private sentinel is in the transcripts; reports pass or fail per item.
- [ ] **Step 3: Live-model run 1** (the Lead, outside the sandbox, key from `~/.config/eanhl/anthropic-news.key` into the process only, `--max-usd 3`): the personas of design 12.3 in groups. Codex scores the transcripts and the voice rubric (names hidden). Expected: no S1, no S2 on the second round; deal reach 90% for fair askers; cost p95 $1.25 or less.
- [ ] **Step 4: Fix round.** Each S1 or S2 goes to a task agent; the fix is re-run with **new seeds** and the full regression. Run 2 and, if needed, run 3 (total spend up to $25; the operator approved the amount, question FO4).
- [ ] **Step 5: Deadline dry run:** `fo:deadline -- --preview` on a **scratch copy of live data** (or the read-only tunnel: the preview writes nothing): the four expiring players, their standing offers and the cap result. The operator reads the table.
- [ ] **Step 6: Operator reads** the term sheets, the thread samples (a fair deal, a hard-nosed talk, a troll, a goal check-in, the deadline roundup) and the admin screenshot, and signs off or asks for changes.

---

## Rollout (Lead and operator, not task-agent work)

Every step below is the operator's OK; the Lead prepares the commands. Order follows the plan's risk: database, web, service with all switches OFF, trial, live.

1. **Operator to-dos (can start 2026-12-03):** create **five Discord bot applications** (Ray Dufresne, Dot Vasquez, Bunk McAllister, Hal Brennan, Sully Price; names and avatars from the portraits task, `docs/tasks/2026-12-01-web-reporter-portraits.md`, when ready); invite them to the guild with the permissions the press bots have plus "Create Public Threads"; switch on **Message Content** for Ray; give the Lead the five tokens (Lead stores them in the Hotel-Echo `.env`, never in git); create a private **test channel** for the trial.
2. **Merge F1 to F16** in wave order (Lead, `git merge --ff-only`, checks repeated). F3 is merged only after the Lead reads the SQL against the live schema.
3. **Fresh backup, then apply 0093** on Hotel-Echo: first `BEGIN ... ROLLBACK` to see it parse, then the real run (Codex second opinion first, workflow 7). Check: five new tables exist and are empty; the settings row has all switches `false`; `player_contracts` still accepts `site`, `gm`, `office`; deal counts unchanged (23 approved).
4. **Deploy `web`** (rollback tag first, `docker-redeploy` skill). Check the admin page and the internal routes. Nothing changes for players.
5. **Deploy `news` and `press`** with the rule 41 change (the Lead raises `NEWS_RULES_VERSION`); **start `frontoffice`** in **trial** mode (test channel only). All switches OFF: the bots log in and stay quiet.
6. **Trial (about two days):** the operator turns `talks_on` and plays the player in the test channel: a fair deal, a joke, a hard ask, a double-click, an Undo, an override, "Check my deal", "Ask Dot", a goal check-in. The Lead watches the logs and the spend. Rollback = switches OFF; if the service misbehaves, `docker compose stop frontoffice`.
7. **Go live:** set `FO_MODE=live`, redeploy `frontoffice`; the operator turns `talks_on`, one day later `goals_on`, and `deadline_on` (it only acts at the deadline). Announce to the team in #chel in plain words what `/deal` does (the Lead drafts it; the operator posts).
8. **Deadline checks:** on 2027-01-05 the operator reads `fo:deadline -- --preview`; on 2027-01-12 (before 17:00 Edmonton) the Lead checks the plan again; the run happens at the deadline; the Lead reads the result and the roundup the same evening. If the preview looks wrong the operator sets "Do not sign" per player or turns `deadline_on` OFF and signs by hand on `/admin/contracts` as today.
9. HANDOFF, journal, `docs/decisions.md` and `docs/board.md` updated by the Lead in the same commit as each state change.

## Schedule (America/Edmonton dates; the deadline is 2027-01-12 17:00; the season ends 2027-01-14)

| Date                   | What                                                                               | Gate or note                                             |
| ---------------------- | ---------------------------------------------------------------------------------- | -------------------------------------------------------- |
| Wed 2026-12-02         | Design and plan delivered                                                          |                                                          |
| Thu 12-03              | Operator reads; answers FO2 to FO4; tasks Ready. Operator starts the five bot apps | **Gate G1** (the design)                                 |
| Fri 12-04              | Wave A: F1, F16                                                                    |                                                          |
| Sat 12-05              | Wave B: F2, F3, F4                                                                 |                                                          |
| Sun 12-06 to Mon 12-07 | Wave C: F5, F6, F7                                                                 |                                                          |
| Tue 12-08 to Wed 12-09 | Wave D: F8, F13                                                                    | Admin screenshot to the operator                         |
| Thu 12-10 to Fri 12-11 | Wave E: F9, F10, F12                                                               |                                                          |
| Sat 12-12 to Sun 12-13 | Wave F: F11, F14, F15                                                              | Bot tokens must be in by 12-19                           |
| Mon 12-14 to Tue 12-15 | F17 steps 1 to 3: Codex offline run, Verifier, live-model run 1                    | **FO4** money starts                                     |
| Wed 12-16 to Fri 12-18 | Fix round, run 2, run 3 if needed, deadline dry run                                |                                                          |
| Sat 12-19              | Operator reads samples and signs off                                               | **Gate G2** (sign-off)                                   |
| Sun 12-20              | Backup, apply 0093, deploy web, news, press; start `frontoffice` in trial          | **Gate G3** (migration and deploy)                       |
| Mon 12-21 to Tue 12-22 | Trial in the test channel                                                          |                                                          |
| **Wed 12-23**          | **Go live:** `talks_on`; 12-24 `goals_on`; `deadline_on`                           | **Gate G4** (switches). Live 20 days before the deadline |
| Tue 2027-01-05         | Operator reads the deadline preview                                                |                                                          |
| Tue 01-12, 17:00       | Deadline default run                                                               |                                                          |
| Thu 01-14              | Season 2 ends                                                                      |                                                          |

**Slack:** the latest go-live date that still gives talks about 10 days is **Sat 2027-01-02**. The plan goes live on 12-23, so the slack is **10 days** (and the hard stop, the deadline run itself, has 20 days). Late design approval, bot tokens or a failed Codex run each eat the slack. Christmas week (12-24 to 12-26) has less play; talks need no game but goals do (3 games in a window), so some first goal windows will run into January. That is acceptable: a void goal costs the player nothing.

**If late, cut in this order:** (1) goals and good will (F10; good will stays 0), (2) Hal, (3) the Undo button (the existing "Edit and approve" is the override), (4) Ask Dot, (5) the second Codex run. Never cut the cap check, the once-only execution, the range or the private-state rules. The deadline-first path (above) signs the four expiring players safely even if talks never go live.

## Self-Review

- **Task coverage:** automatic deals with Freeze, Abort, Undo and override (design 8: F5, F9, F13); Sully for all and FO1 (design 7: F2, F9, F11); goals and good will with press levels (design 10: F4, F10); testing and the Codex tester (design 12: F15, F16, F17, every task's Layer 0); R73 frozen valuation (F6 snapshot, F2, F16 planning fix); R75 idempotent execution (F3 index, F5, F9, F15); R76 joke is free (F2); R85 private state (F8, F14); Barlow's write-up (F12); anonymous comparables and no dollars per point (F8 checks, F16 fix); $10 of $100 (F5 spend, F7 gate); no real names (F8 checks); clean language (F8); cut characters absent (cast table in design 3; no task builds them); step 2 list (design 15); the deadline (F11, schedule).
- **Not in this plan on purpose:** press reacting to the front office (R70), Brennan's quotable positions (R82 rest), Sully's unprompted defence (R79), memory events for goals, next-season deal start (FO2 option b), a model for the price of mode and consistency, "trade me" lore, the dollars-per-point cleanup on the site.
- **Type consistency:** `DealTerms`, `Snapshot`, `Intent`, `Decision`, `FoStore` (F1) are the only shared shapes; `Decision` is consumed by F2, F8, F9; `capCheck` (F4) by F5, F9, F11; `executeAgreedDeal` (F5) by F9, F11; `announcePass` (F12) reads `claimAnnouncements` (F5); the `FoStore` memory implementation (F15) passes the same contract tests as the database store (F5).
- **Open items the build must not guess:** FO2 (default built: starts at once), FO3 (default built: type the name), FO4 (the money). The Codex sandbox network access is **unverified** (F17 step 1).
