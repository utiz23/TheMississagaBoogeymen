# Story Editor Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or
> superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** An AI step in the memory pass reads #chel, saves story facts, "he says" lines and banter, catches "played while
out" and new club members, and posts or drafts the next beats (at most 3 automatic posts a night), plus `/gm cook`.

**Architecture:** Pure rules in `packages/db/src/news/memory/editor/` turn model output, lineups and the member list into
memory events and planned actions. The `news` service runs the editor inside its memory pass (and right after a game
post) and posts reporter drafts; the `frontoffice` service posts Ray's drafts and sends the operator Post/Skip buttons; the
`press` service owns `/gm cook`. All three share one outbox table (`news_story_drafts`), so each service posts only with
its own tokens.

**Tech Stack:** TypeScript strict, Node, Drizzle + PostgreSQL 16 (hand-written idempotent migration 0099), Anthropic
model calls through the existing `ModelCall`/`writeChecked`, Discord REST (`bot-rest.ts`), `node --test`, Next.js 15
server actions for the Press Box.

**Spec:** `docs/superpowers/specs/2026-12-22-story-editor-design.md` (approved 2026-12-22). Read it first; section
numbers below refer to it.

## Global Constraints

- Migration **0099**, hand-written, idempotent (`DROP CONSTRAINT IF EXISTS` then `ADD CONSTRAINT`, as in
  `0092_news_memory_claims.sql`); the Drizzle journal stays frozen at 0045; no GRANT (0094 default privileges).
- A story fact never changes a table outside `news_memory_*` and the two new `news_story_*` tables.
- Kinds: `story_fact`, `he_says` (stored as kind `claim`, trust `claim`, source `chel_chat`), `banter` (kind `chat_banter`,
  trust `banter`). Event summary ≤ 240 chars. Low confidence on a fact → saved as banter.
- A story fact comes only from a front-office bot post (Ray, Bunk, Hal, Dot, Sully) that changes a state, or a reporter
  post that reports such a change. Reporter opinion, teasers, `/media` rumours, threats → banter. Every member message
  (Silky's included) → `he_says` or `banter`.
- Fact statuses: `suspended | sent_down | injured | captain | signed | released | reinstated | other`. Ends: `games` (after
  the next club game night after its start), `date` (America/Edmonton), `open` (until lifted or undone; ages out after 30
  days without a new source). A repeat adds a source and never moves the end.
- Storylines: kind `lore` (age-out 14 days by default; importance 4 for suspended, sent_down, captain, signed; else 3),
  `fact_conflict` and `new_member` (importance 4, 7 days).
- Writers: wire replies get 1 storyline slot (was 0). Story facts are "in the club's story", never real life. Banter: last 2
  nights, at most 2 lines per writer, Discord writers only. Crude quotes from #chel: Discord writers only; slurs, hate and
  threats at real people stay out. Site writers (`game_article`, `night`, `week`) get facts, conflicts and new members,
  never banter or crude quotes. Family, home and health details stay out.
- "He says" lines from chat and scrum reach writers; the `claims_extract` and `claims_to_writers` switches stay as they are
  (ON).
- Actions: auto posts (reporter wire or reply on a fact or conflict; a new-member welcome = Ray line + one wire, counted
  as one) ≤ **3 a night**; consequences (fine, longer suspension, send-down, captaincy, reinstatement) are drafts that wait
  for the operator's click; banter never starts a post. Clicked posts (tap drafts, cook drafts) do not count toward the 3.
  Drafts expire at the end of their night; at most 3 wait at a time (a fourth replaces the oldest); one DM per draft, no
  reminders. No welcome when an open `signed` fact for that player exists.
- No post pings anyone (`allowed_mentions: { parse: [] }`), except a reply to a member, which keeps the existing reply
  rule (`replied_user: false`).
- Switch `STORY_EDITOR=off|log|on` (default `off`); in `log` it saves events and drafts but posts and DMs nothing.
- Spend: at most **$0.50 a night** for the editor, inside the existing monthly cap (`monthNewsSpendUsd`, `budgetLeft`);
  every call recorded with `recordNewsUsage`, purpose `story_editor`.
- The editor never saves a `discord_user_id`; a proposed link waits for the admin's Confirm.
- Night = `nightKey()` (06:00 to 06:00 America/Edmonton). The containers run UTC.
- After changing `packages/db/src/`, run `pnpm --filter @eanhl/db build` before any consumer typecheck; the db test script
  misses `dist/**/__tests__/*`, run those files by name.

## Review Focus

1. **Its own posts read back as new facts** (a loop). Expected: a message whose id is in `news_story_drafts.posted_message_id`
   is context only. Test in Task 5 `own posts give no items`.
2. **One message, two passes** (the 30-min pass and the after-game run overlap, or `/gm cook` runs during a pass). Expected:
   the cursor and the dedupe keys keep every item single. Test in Task 6 `two runs over the same messages save once`.
3. **A "one-game" suspension when the next night has no games for 3 days.** Expected: the fact stays open until the next
   night with a club game, then ends; one conflict only if he played. Test in Task 2 `games end waits for the next game
night`.
4. **A "Leave me out" player is named in chat by others.** Expected: no item names him, no draft names him. Test in Task 2
   `out player never in an item`.
5. **The model returns junk** (bad JSON, unknown player id, a status not in the list, a 500-char summary, an end date in
   the past). Expected: that item is dropped and logged; the rest are saved. Test in Task 2 `bad items are dropped one by
one`.

---

## File map

| File                                                                             | Responsibility                                                          |
| -------------------------------------------------------------------------------- | ----------------------------------------------------------------------- |
| `packages/db/migrations/0099_story_editor.sql`                                   | new CHECK values; tables `news_story_editor_state`, `news_story_drafts` |
| `packages/db/src/schema/news-memory.ts`                                          | new values in the kind/source/trust lists; Drizzle tables               |
| `packages/db/src/schema/news-story-editor.ts` (new)                              | `newsStoryEditorState`, `newsStoryDrafts`                               |
| `packages/db/src/news/memory/types.ts`                                           | new kinds, sources, trust, storyline kinds                              |
| `packages/db/src/news/memory/editor/items.ts` (new)                              | accept model items → event drafts (the guards)                          |
| `packages/db/src/news/memory/editor/facts.ts` (new)                              | fact ends, played-while-out, new members                                |
| `packages/db/src/news/memory/editor/actions.ts` (new)                            | plan auto posts and drafts (cap, welcome, expiry)                       |
| `packages/db/src/news/memory/storylines.ts`, `assemble.ts`, `render.ts`          | lore/conflict/new-member storylines; destination; banter; reply slot    |
| `packages/db/src/news/memory/detect-feud.ts` or `queries/news-memory-sources.ts` | no feuds for retired reporters                                          |
| `packages/db/src/queries/news-story-editor.ts` (new)                             | state, drafts, events, undo, link proposals                             |
| `apps/discord/src/memory/editor/read.ts` (new)                                   | fetch #chel since the cursor; classify authors                          |
| `apps/discord/src/memory/editor/extract.ts` (new)                                | the model call (items + beats)                                          |
| `apps/discord/src/memory/editor/write-beat.ts` (new)                             | turn a beat into checked post text                                      |
| `apps/discord/src/memory/editor/run.ts` (new)                                    | `runStoryEditor`: read → extract → save → detect → plan                 |
| `apps/discord/src/memory/pass.ts`, `apps/discord/src/news-main.ts`               | call the editor; run after a game post; post reporter drafts            |
| `apps/discord/src/news/crude.ts`, `news/prompts.ts`, `press/wire-replies.ts`     | crude quotes from #chel for Discord writers                             |
| `apps/discord/src/front-office/story-drafts.ts` (new) + `gateway.ts`             | Ray's posts, Post/Skip DMs, `fo:story:*` buttons                        |
| `apps/discord/src/press/cook.ts` (new) + `gateway.ts`                            | `/gm cook`                                                              |
| `apps/discord/src/memory/editor/dryrun-cli.ts` (new)                             | read-only dry run on real history                                       |
| `apps/web/src/app/admin/press-box/memory/` (+ `story-editor-actions.ts` new)     | the Story editor section: items, Undo, posts, drafts, link Confirm      |
| `docker-compose.yml`, `.env.example`                                             | `STORY_EDITOR` for news, press, frontoffice                             |

---

### Task 1: Migration 0099, schema and queries

**Files:**

- Create: `packages/db/migrations/0099_story_editor.sql`, `packages/db/src/schema/news-story-editor.ts`,
  `packages/db/src/queries/news-story-editor.ts`, `packages/db/src/queries/__tests__/news-story-editor.test.ts`
- Modify: `packages/db/src/schema/news-memory.ts` (CHECK lists, lines ~100-102), `packages/db/src/schema/index.ts`,
  `packages/db/src/queries/index.ts` (one export line each), `packages/db/src/news/memory/types.ts`
  (`MEMORY_EVENT_KINDS`, `MEMORY_SOURCES`, `MEMORY_TRUST`, `STORYLINE_KINDS`)

**Interfaces:**

- Produces:

```ts
// types.ts additions
MEMORY_EVENT_KINDS += 'story_fact' | 'chat_banter' | 'member_joined' | 'fact_conflict'
MEMORY_SOURCES += 'chel_chat'
MEMORY_TRUST += 'banter'
STORYLINE_KINDS += 'lore' | 'new_member' | 'fact_conflict'
export type FactStatus =
  | 'suspended'
  | 'sent_down'
  | 'injured'
  | 'captain'
  | 'signed'
  | 'released'
  | 'reinstated'
  | 'other'
export type DraftOrigin = 'auto' | 'tap' | 'cook'
export type DraftStatus =
  | 'queued'
  | 'waiting'
  | 'approved'
  | 'posted'
  | 'skipped'
  | 'expired'
  | 'logged'
  | 'failed'
export type DraftAuthor =
  | { kind: 'reporter'; id: ReporterId }
  | { kind: 'fo'; id: 'ray' | 'bunk' | 'hal' | 'dot' | 'sully' }

// queries/news-story-editor.ts
// LinkProposal lives in packages/db/src/news/memory/types.ts (Task 2 uses it too)
export interface LinkProposal {
  playerId: number
  discordUserId: string
  discordName: string
  at: string
}
export interface EditorState {
  cursorMessageId: string | null
  knownMemberIds: number[]
  nightKey: string | null
  nightSpendUsd: number
  linkProposals: LinkProposal[]
}
export async function getEditorState(conn?: Db): Promise<EditorState>
export async function saveEditorState(s: EditorState, conn?: Db): Promise<void>
export interface StoryDraft {
  id: number
  night: string
  origin: DraftOrigin
  status: DraftStatus
  author: DraftAuthor
  body: string
  replyToMessageId: string | null
  groupKey: string | null
  factToSave: MemoryEventDraft | null
  why: string
  dmMessageId: string | null
  postedMessageId: string | null
  createdAt: Date
}
export async function insertDrafts(
  drafts: Omit<StoryDraft, 'id' | 'createdAt' | 'dmMessageId' | 'postedMessageId'>[],
  conn?: Db,
): Promise<number[]>
export async function listDrafts(
  args: { statuses: DraftStatus[]; authorKind?: 'reporter' | 'fo'; night?: string },
  conn?: Db,
): Promise<StoryDraft[]>
export async function setDraftStatus(
  id: number,
  from: DraftStatus[],
  to: DraftStatus,
  extra?: { dmMessageId?: string; postedMessageId?: string },
  conn?: Db,
): Promise<boolean> // false when the row was not in `from`
export async function countAutoPosted(night: string, conn?: Db): Promise<number> // distinct groupKey ?? id, origin 'auto', status 'posted'
export async function listPostedMessageIds(sinceDays: number, conn?: Db): Promise<Set<string>>
export async function expireMemoryEventWithAudit(
  eventId: number,
  actor: string,
  now: Date,
  conn?: Db,
): Promise<boolean> // the Undo
export async function listEditorItems(
  sinceNights: number,
  now: Date,
  conn?: Db,
): Promise<MemoryEvent[]> // source 'chel_chat' or kinds member_joined/fact_conflict
```

Tables: `news_story_editor_state` (singleton, `id = 1` CHECK; `cursor_message_id text`, `known_member_ids integer[]`,
`night_key text`, `night_spend_usd numeric(8,4)`, `link_proposals jsonb` (default `[]`; items `{ playerId, discordUserId,
discordName, at }`), `updated_at`). `news_story_drafts` (`id bigserial`, `night text`,
`origin`, `status`, `author_kind`, `author_id`, `body text` ≤ 2000, `reply_to_message_id`, `group_key`, `fact_to_save
jsonb`, `why text` ≤ 300, `dm_message_id`, `posted_message_id`, `created_at`, `updated_at`; CHECKs on every enum; index on
`(status, night)`). Header, apply and rollback text in the form of 0097.

- [ ] **Step 1: Write the failing tests** (`toSQL()` and fake-connection tests, as `queries/__tests__/skill.test.ts` does):
      `setDraftStatus moves only from the given states` (an update with `status in (...)` in its `where`; returns false on 0
      rows); `countAutoPosted counts a welcome group once`; `expireMemoryEventWithAudit sets expires_at to now and writes an
audit row`; `the kind lists match the migration` (every new value of `types.ts` appears in `0099_story_editor.sql`).
- [ ] **Step 2: Run them to see them fail.** Run: `pnpm --filter @eanhl/db build; node --test packages/db/dist/queries/__tests__/news-story-editor.test.js`. Expected: FAIL.
- [ ] **Step 3: Write the migration, the Drizzle tables, the type additions and the queries.** Apply 0099 twice in PGlite
      (the method of the skill-store task) and record the table list in the task Log.
- [ ] **Step 4: Run the tests and the db checks.** Run: `pnpm --filter @eanhl/db build && node --test packages/db/dist/queries/__tests__/news-story-editor.test.js && pnpm --filter @eanhl/db typecheck && pnpm --filter @eanhl/db test`. Expected: PASS.
- [ ] **Step 5: Commit** `feat(db): story editor tables and kinds (0099)`

### Task 2: Pure rules: items, fact ends, conflicts, new members, retired reporters

**Files:**

- Create: `packages/db/src/news/memory/editor/items.ts`, `facts.ts`, `index.ts`, and `items.test.ts`, `facts.test.ts`
- Modify: `packages/db/src/news/memory/index.ts` (export the editor), the feud input (`queries/news-memory-sources.ts`
  `loadFeudInputs` ~line 296, or `detect-feud.ts`), `packages/db/src/news/reporters.ts` (export
  `RETIRED_REPORTER_IDS: readonly ReporterId[] = ['halberd']` if no such list exists; reuse it in
  `front-office/media-run.ts` `isRetired` only if that is a one-line change)

**Interfaces:**

- Produces:

```ts
export type AuthorKind = 'member' | 'reporter' | 'fo' | 'other_bot' | 'other'
export interface ChelMessage {
  id: string
  at: Date
  authorKind: AuthorKind
  playerId: number | null
  reporter: ReporterId | null
  fo: string | null
  text: string
  replyToId: string | null
  own: boolean
}
export interface EditorItem {
  kind: 'story_fact' | 'he_says' | 'banter'
  subjects: {
    playerIds: number[]
    reporter: ReporterId | null
    characters: string[]
    club: boolean
  }
  summary: string
  status: FactStatus | null
  end: { type: 'games' } | { type: 'date'; date: string } | { type: 'open' } | null
  source: string
  why: string
  confidence: 'high' | 'low'
}
export interface AcceptContext {
  now: Date
  messages: ReadonlyMap<string, ChelMessage>
  pressLevels: ReadonlyMap<number, 'full' | 'easy' | 'out'>
  knownPlayerIds: ReadonlySet<number>
  openFacts: MemoryEvent[]
}
export function acceptEditorItems(
  items: unknown[],
  ctx: AcceptContext,
): {
  drafts: MemoryEventDraft[]
  addSources: { eventId: number; source: string }[]
  dropped: { index: number; why: string }[]
}
export function factEndsAt(
  fact: MemoryEvent,
  nights: { night: string; endedAt: Date; lineup: ReadonlySet<number> }[],
  now: Date,
): { ended: boolean; endedAt: Date | null; conflictNight: string | null }
export function detectFactConflicts(
  openFacts: MemoryEvent[],
  nights: { night: string; endedAt: Date; lineup: ReadonlySet<number> }[],
  now: Date,
): MemoryEventDraft[]
export function detectNewMembers(
  known: readonly number[],
  current: readonly number[],
  now: Date,
  names: ReadonlyMap<number, string>,
): MemoryEventDraft[]
export function proposeDiscordLinks(
  unlinkedPlayers: { playerId: number; gamertag: string }[],
  chelMembers: { discordUserId: string; names: string[] }[],
  linkedDiscordIds: ReadonlySet<string>,
  now: Date,
): LinkProposal[]
```

`proposeDiscordLinks`: a Chel-role member whose id is not linked to any player, and whose username or server nickname
equals a player's gamertag after lower case and dropping spaces, `_`, `-` and digits at the end; exactly one match, else no
proposal. `member_joined` `data.chelRole` is `true`, `false` or `null` (roles not visible).

Rules for `acceptEditorItems` (spec 5.2, Global Constraints): a fact from a non-official author becomes `he_says` (a
member) or `banter` (a reporter opinion); low confidence → banter; a fact whose status/subject/end already exists as an
open fact → `addSources`, no new event; dedupe key `story:<source>:<subject>:<status|kind>`; `data` keeps `status`, `end`,
`why`, `confidence`, `source`, `characters`, and the jump link `https://discord.com/channels/<guild>/<channel>/<id>`
(guild and channel passed in `ctx`, add them to `AcceptContext`). `member_joined` dedupe key
`member_joined:<titleSlug>:<playerId>`; `fact_conflict` key `fact_conflict:<factEventId>:<night>`.

- [ ] **Step 1: Write the failing tests:**
  - `a front-office suspension is a story fact` (Ray: "Stick is suspended one game" → `story_fact`, status `suspended`,
    end `games`, trust `fact`, source `chel_chat`);
  - `a member's message is never a fact` (Beev "I'm on IR til the new year" as `story_fact` → stored as kind `claim`,
    trust `claim`, end `date` 2027-01-01);
  - `a reporter opinion is banter` ("Stick should sit" by Gord, `story_fact` → `chat_banter`);
  - `low confidence fact is banter`;
  - `a repeat adds a source and keeps the end`;
  - `out player never in an item` (Review Focus 4) and `go-easy player gets no critical fact` (suspension about a
    "Go easy" player → dropped);
  - `bad items are dropped one by one` (Review Focus 5: bad shape, unknown id, unknown status, summary 241 chars, date end
    in the past);
  - `games end waits for the next game night` (Review Focus 3: no games for 3 nights → not ended; the 4th night has games
    → ended at that night's end);
  - `played while suspended gives one conflict` (Stick in the next night's lineup → one draft; same input again → same
    dedupe key);
  - `sat out gives no conflict`; `date end ends on the date in Edmonton` (end 2027-01-01 → ends 2027-01-01 00:00
    America/Edmonton);
  - `open fact ages out after 30 days without a new source`;
  - `one clear name match proposes a link` (`fafafooey99` ↔ Discord name `FaFaFooey`); `two matches propose nothing`;
    `a linked id is never proposed`;
  - `new member once` (`detectNewMembers([1,2],[1,2,300])` → one draft for 300; again with known `[1,2,300]` → none);
  - `no feud for a retired reporter` (a relationship row for `halberd` gives no `feud_started`).
- [ ] **Step 2: Run them to see them fail.** Run: `pnpm --filter @eanhl/db build; node --test packages/db/dist/news/memory/editor/*.test.js`. Expected: FAIL.
- [ ] **Step 3: Implement** the three functions and the retired filter.
- [ ] **Step 4: Run the tests.** Same command, then `pnpm --filter @eanhl/db typecheck && pnpm --filter @eanhl/db test`. Expected: PASS.
- [ ] **Step 5: Commit** `feat(db): story editor rules: items, fact ends, conflicts, new members`

### Task 3: Storylines and writer assembly

**Files:**

- Modify: `packages/db/src/news/memory/storylines.ts` (`deriveStorylines` ~line 335, `RESOLVABLE_KINDS` ~348),
  `assemble.ts` (`AssembleArgs` ~line 60, `storylineCap` ~114, the loop ~322), `render.ts` (`renderStorylineLine` ~150,
  `renderEventLine` ~232), `apps/discord/src/memory/load.ts` (pass the destination; every caller of the loader)
- Test: `packages/db/src/news/memory/storylines.test.ts`, `assemble.test.ts`, `render.test.ts`

**Interfaces:**

- Consumes: the new kinds (Task 1).
- Produces: `AssembleArgs.destination: 'site' | 'discord'` (required). Site = `game_article`, `night`, `week`;
  Discord = `game_post`, `scrum`, `interview`, `reply`. _Builder check:_ if a game post is also shown on the site, mark it
  `site` and say so in the Log. `deriveLore(events, ctx)`, `deriveNewMembers(events, ctx)`, `deriveFactConflicts(events, ctx)`
  inside `deriveStorylines`; the three kinds join `RESOLVABLE_KINDS`.

- [ ] **Step 1: Write the failing tests:**
  - `an open fact is a lore storyline until its end` (importance 4 for `suspended`, age-out 14 days when end is `open`);
  - `an ended fact resolves` (the 12-22 Joey path: expired event → storyline resolved on the next reconcile);
  - `member_joined and fact_conflict make 7-day storylines`;
  - `reply gets one storyline` (`storylineCap('reply') === 1`);
  - `site writers get no banter and no chat quote` (a `chat_banter` event and a `claim` from `chel_chat` with crude words:
    `destination: 'site'` → neither printed; `'discord'` → both, banter at most 2 lines and only from the last 2 nights);
  - `a lore line says it is the club's story` (`renderStorylineLine` of a lore storyline starts with "In the club's
    story:").
- [ ] **Step 2: Run them to see them fail.** Run: `pnpm --filter @eanhl/db build; node --test packages/db/dist/news/memory/storylines.test.js packages/db/dist/news/memory/assemble.test.js packages/db/dist/news/memory/render.test.js`. Expected: FAIL.
- [ ] **Step 3: Implement.** Thread `destination` through `load.ts` and its callers (typecheck finds them).
- [ ] **Step 4: Run the tests,** then `pnpm --filter @eanhl/db typecheck`, `pnpm --filter @eanhl/discord typecheck`,
      `pnpm --filter @eanhl/discord test`. Expected: PASS (existing golden prompt hashes in `memory-wiring.test.ts` change only
      where a reply now gets a storyline line: re-pin with a reason in the Log).
- [ ] **Step 5: Commit** `feat(db): lore, new-member and conflict storylines; destination-aware memory`

### Task 4: Crude quotes from #chel for Discord writers

**Files:**

- Modify: `apps/discord/src/news/crude.ts`, `apps/discord/src/news/writer.ts` (~line 188), `apps/discord/src/news/prompts.ts`
  (rules 6, 38, 39 and review rule 12), `apps/discord/src/press/wire-replies.ts` (rules 8, 10; check ~line 647)
- Test: `apps/discord/src/news/crude.test.ts`, `apps/discord/src/press/wire-replies.test.ts`

**Interfaces:**

- Consumes: `destination` and the printed chat lines from `assembleMemory` (Task 3).
- Produces: `export function crudeOutsideChatQuotes(text: string, chatQuotes: readonly string[]): boolean` (true = a crude
  word that is not inside a quote of a stored #chel line); `writeChecked` gets an optional `chatQuotes?: readonly string[]`;
  when set, the crude gate uses `crudeOutsideChatQuotes` and `slurHit` stays absolute.

- [ ] **Step 1: Write the failing tests:** `a quoted chat line may be crude` (`"Yo mommas seat is on my face"` quoted, chat
      line stored → false); `the reporter's own crude words still fail`; `a slur fails even inside a quote`; `site writers get
no chatQuotes` (a game article call passes none); `the Discord prompt has the chat-quote exception and the site prompt
does not` (a sentence in the Discord-only rule text, checked by string).
- [ ] **Step 2: Run them to see them fail.** Run: `pnpm --filter @eanhl/discord test`. Expected: the new tests FAIL.
- [ ] **Step 3: Implement.** Rule text (copy exactly): "A member's own words from #chel may be quoted as written, crude words
      included. Never a slur, never hate, never a threat at a real person."
- [ ] **Step 4: Run** `pnpm --filter @eanhl/discord typecheck && pnpm --filter @eanhl/discord test`. Expected: PASS; re-pinned
      golden hashes explained in the Log.
- [ ] **Step 5: Commit** `feat(discord): Discord writers may quote crude chat lines`

### Task 5: Read #chel and the model call

**Files:**

- Create: `apps/discord/src/memory/editor/read.ts`, `extract.ts`, `write-beat.ts`, and `read.test.ts`, `extract.test.ts`,
  `write-beat.test.ts`

**Interfaces:**

- Consumes: `ChelMessage`, `EditorItem` (Task 2); `ModelCall` and `writeChecked` (`news/writer.ts:129`); `messageFromRaw`
  (`press/replies-raw.ts:71`); `listPostedMessageIds` (Task 1).
- Produces:

```ts
export interface ReadDeps {
  fetchJson(path: string): Promise<unknown> // GET with Barlow's token, base https://discord.com/api/v10
  memberByDiscordId: ReadonlyMap<string, number>
  botIds: {
    reporters: ReadonlyMap<string, ReporterId>
    fo: ReadonlyMap<string, string>
    others: ReadonlySet<string>
  }
  ownMessageIds: ReadonlySet<string>
}
export async function readChelSince(
  deps: ReadDeps,
  channelId: string,
  afterId: string | null,
  max: number,
): Promise<{ messages: ChelMessage[]; lastId: string | null }>
export interface Beat {
  author: DraftAuthor
  size: 'small' | 'big'
  aboutKey:
    | string
    | null /* dedupe key of the story_fact, fact_conflict or member_joined event it is about */
  replyTo: string | null
  factToSave: EditorItem | null
  why: string
}
export interface ExtractContext {
  messages: ChelMessage[]
  openFacts: MemoryEvent[]
  roster: {
    playerId: number
    name: string
    nicknames: string[]
    pressLevel: 'full' | 'easy' | 'out'
  }[]
  cast: string[]
  recentNights: string[]
  events: MemoryEventDraft[] /* conflicts and new members of this run */
  direction: string | null
  maxBeats: number
}
export async function extractStory(
  call: ModelCall,
  ctx: ExtractContext,
  record: Recorder,
): Promise<{ items: unknown[]; beats: Beat[] } | null>
export async function writeBeatText(
  call: ModelCall,
  beat: Beat,
  ctx: {
    voice: string
    memory: MemoryForWriter
    chatQuotes: string[]
    allowedNumbers: number[]
    maxChars: number
  },
  record: Recorder,
): Promise<string | null>
export function beatProblems(
  text: string,
  allowedNumbers: readonly number[],
  maxChars: number,
): string[] // numbers outside the list, slurs, mentions, too long
```

`writeBeatText` uses `writeChecked` (with `chatQuotes`, Task 4) and `beatProblems`; `maxChars` 280 for a reply, 600 for
a wire, 900 for Ray. Allowed numbers: the source messages', the night sheet's, and the printed memory's.

`readChelSince`: pages with `?after=<id>&limit=100`, oldest first, stops at `max`; first run with no cursor reads the
last 100 only. Bot ids come from `GET /users/@me` per token at start (builder's call where). One structured call per batch
of at most 60 messages, `effort: 'low'`, model `NEWS_MODEL`; the system text states the Global Constraints rules in plain
words; output schema `{ items: EditorItem[], beats: Beat[] }`.

- [ ] **Step 1: Write the failing tests:** `a number not in the list fails`; `a mention fails`; `a beat over maxChars
fails`; `pages until max`; `own posts give no items` (Review Focus 1: own messages arrive
      with `own: true`, and `extractStory` puts them in a separate "context only" fenced block); `authors are classified`
      (member via `memberByDiscordId`, reporter bot, FO bot, Sped Bot as `other_bot`); `a bad model answer returns null and
records the cost`; `the prompt names no Leave-me-out player` (roster entries with `out` are left out of the roster text).
- [ ] **Step 2: Run them to see them fail.** Run: `pnpm --filter @eanhl/discord test`. Expected: FAIL.
- [ ] **Step 3: Implement** both files.
- [ ] **Step 4: Run** `pnpm --filter @eanhl/discord typecheck && pnpm --filter @eanhl/discord test`. Expected: PASS.
- [ ] **Step 5: Commit** `feat(discord): story editor reads #chel and asks the model`

### Task 6: Run the editor in the memory pass and plan the actions

**Files:**

- Create: `packages/db/src/news/memory/editor/actions.ts` (+ `actions.test.ts`), `apps/discord/src/memory/editor/run.ts`
  (+ `run.test.ts`)
- Modify: `apps/discord/src/memory/pass.ts` (call before the detectors, ~line 220, so new events derive storylines in the
  same pass; add store members), `apps/discord/src/news-main.ts` (`STORY_EDITOR` switch; run the pass once right after a
  game job wrote posts: set `lastMemoryPass = 0` after `runNewsCycle` reports a new game post)

**Interfaces:**

- Consumes: Tasks 1, 2, 5 (`writeBeatText` writes each draft's body).
- Produces:

```ts
// actions.ts (pure)
export interface PlanInput {
  night: string
  now: Date
  beats: Beat[]
  newMembers: MemoryEventDraft[]
  openFacts: MemoryEvent[]
  autoPostedTonight: number
  waitingDrafts: StoryDraft[]
  mode: 'log' | 'on'
  origin: DraftOrigin
}
export function planEditorActions(p: PlanInput): {
  insert: Omit<StoryDraft, 'id' | 'createdAt' | 'dmMessageId' | 'postedMessageId'>[]
  expire: number[]
  skipped: { why: string }[]
}
export function draftExpired(d: StoryDraft, now: Date): boolean // end of its night (06:00 Edmonton after `night`)
// run.ts
export type EditorMode = 'off' | 'log' | 'on'
export function storyEditorMode(env: Record<string, string | undefined>): EditorMode
export interface EditorDeps {
  mode: EditorMode
  now(): Date
  log(m: string): void
  read: ReadDeps
  channelId: string
  call: ModelCall
  record: Recorder
  store: {
    /* getEditorState, saveEditorState, insertMemoryEvents, listOpenFacts, listNights(since), listTitleMemberIds, insertDrafts, listDrafts, setDraftStatus, countAutoPosted, loadPressLevels, roster */
  }
}
export async function runStoryEditor(
  deps: EditorDeps,
  opts: { origin: DraftOrigin; direction: string | null; maxBeats: number },
): Promise<{ saved: number; drafts: number[]; spentUsd: number; stopped: string | null }>
```

`planEditorActions` rules: a beat outside a cook needs an `aboutKey` of an open `story_fact`, a `fact_conflict` or a
`member_joined` event (banter never starts a post), else skipped "banter"; small beats become `queued` (mode `on`) or `logged` (mode `log`) while
`autoPostedTonight + queued < 3`, else skipped "cap"; big beats become `waiting` (or `logged`); a fourth waiting draft
expires the oldest; a welcome = two drafts with one `groupKey` `welcome:<playerId>`, skipped when an open `signed` fact
for that player exists; with `origin: 'cook'` every beat is `waiting` and none counts toward the cap. Each run with mode ≠ `off` also lists the guild members with the Chel role (`GET /guilds/{guild}/members?limit=1000`,
Barlow's token, `CHEL_ROLE_ID`); a 403 (no Server Members Intent) gives no proposals and `chelRole: null`, logged once a
day. New proposals are added to `link_proposals`. `runStoryEditor`
stops before the model call when the night's spend reaches $0.50 and logs `[story] night limit reached`; it saves the
cursor only after the items are stored; it never throws into the pass.

- [ ] **Step 1: Write the failing tests:** `a beat about banter only is skipped`; `cap of 3 a night` (5 small beats, 1 already posted → 2 queued, 3 skipped);
      `welcome counts once`; `no welcome after a signing`; `a fourth waiting draft expires the oldest`; `cook beats all wait and
do not count`; `log mode posts nothing` (every draft `logged`); `draft expires at 06:00 Edmonton after its night`; `two
runs over the same messages save once` (Review Focus 2); `night limit stops the model call`; `an editor failure never
fails the memory pass` (the fake store throws → `runMemoryPass` still resolves and logs `[story]`); `off mode does
nothing`.
- [ ] **Step 2: Run them to see them fail.** Run: `pnpm --filter @eanhl/db build && node --test packages/db/dist/news/memory/editor/actions.test.js; pnpm --filter @eanhl/discord test`. Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** the Step 2 commands, then both typechecks. Expected: PASS.
- [ ] **Step 5: Commit** `feat(discord): run the story editor in the memory pass`

### Task 7: Write and post the beats

**Files:**

- Create: `apps/discord/src/memory/editor/post-reporter.ts` (+ test), `apps/discord/src/front-office/story-drafts.ts` (+
  test)
- Modify: `apps/discord/src/news-main.ts` (post `queued`/`approved` reporter drafts each loop),
  `apps/discord/src/front-office-main.ts` and `front-office/gateway.ts` (`routeFoCustomId` ~line 73: new kinds
  `fo:story:post:<draftId>` and `fo:story:skip:<draftId>`; post `queued`/`approved` FO drafts; DM `waiting` drafts)

**Interfaces:**

- Consumes: `StoryDraft`, `setDraftStatus`, `listDrafts` (Task 1); `sendBotMessage` (`bot-rest.ts:69`), `sendDirectMessage` (`bot-rest.ts:150`), `restFoDiscordOps` (`discord-ops.ts:102`).
- Produces:

```ts
export async function postReporterDrafts(deps: {
  listDrafts
  setDraftStatus
  send(reporter: ReporterId, body: unknown): Promise<string>
  saveFact(e: MemoryEventDraft): Promise<void>
  now(): Date
}): Promise<number>
export async function foStoryDraftPass(deps: {
  listDrafts
  setDraftStatus
  postAs(bot: string, body: unknown): Promise<string>
  dmOperator(content: string, components: unknown[]): Promise<string>
  saveFact
  now(): Date
}): Promise<number>
export async function onFoStoryButton(
  deps: { setDraftStatus; reply(text: string): Promise<void> },
  action: 'post' | 'skip',
  draftId: number,
  userId: string,
  gmUserId: string,
  now: Date,
): Promise<void>
```

Draft text is written when the draft is made (Task 6 calls `writeBeatText` from Task 5; a beat with no usable text gets
no draft). Posting moves `queued|approved → posted` with `setDraftStatus` (only one service wins a row); a posted draft
with `factToSave` saves that event. Message bodies always `allowed_mentions: { parse: [] }`, a reply
adds `message_reference` and `replied_user: false`. The DM text: the draft body, its why, and "Expires at 06:00".

- [ ] **Step 1: Write the failing tests:** `a reply post has no pings`;
      `only one service posts a row` (two posters race on one `queued` row → one send); `posting saves the fact`; `a waiting
draft gets one DM, never two`; `Post by someone else is refused` (userId ≠ GM → "GM only", status unchanged); `Post after
expiry says expired`; `Skip marks skipped`; `log mode never sends` (status `logged` is never picked).
- [ ] **Step 2: Run them to see them fail.** Run: `pnpm --filter @eanhl/discord test`. Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** `pnpm --filter @eanhl/discord typecheck && pnpm --filter @eanhl/discord test`. Expected: PASS.
- [ ] **Step 5: Commit** `feat(discord): post story editor beats; Ray's Post/Skip DMs`

### Task 8: `/gm cook`

**Files:**

- Create: `apps/discord/src/press/cook.ts` (+ `cook.test.ts`)
- Modify: `apps/discord/src/press/gateway.ts` (`commandDefinitions` ~line 133: subcommand `cook` with optional string
  `direction`, max 300 chars; router ~line 399; `routeCustomId` ~line 93: `press:cook:post:<id>`, `press:cook:skip:<id>`)

**Interfaces:**

- Consumes: `runStoryEditor` (Task 6, `origin: 'cook'`, `maxBeats: 3`), `setDraftStatus` (Task 1).
- Produces: `export async function onGmCook(deps, config: PressConfig, userId: string, direction: string | null): Promise<{ content: string; components: unknown[] }>`
  and `export async function onCookButton(deps, action: 'post' | 'skip', draftId: number, userId: string, config: PressConfig): Promise<string>`.

GM check: `userId !== config.gmUserId` → `TEXT.gmOnly` (as `onGmTestScrum`). The reply is ephemeral: one line per draft
(author, text, why) with Post and Skip. Post → `waiting → approved` (the news or frontoffice service posts it within one
loop). In `log` mode the reply says "log mode: nothing will post". With `STORY_EDITOR=off` the reply says the editor is off.

- [ ] **Step 1: Write the failing tests:** `not the GM`; `three drafts with buttons`; `direction reaches the model` (fake
      model sees the text); `Post approves, Skip skips`; `off mode answers off`.
- [ ] **Step 2: Run them to see them fail.** Run: `pnpm --filter @eanhl/discord test`. Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** `pnpm --filter @eanhl/discord typecheck && pnpm --filter @eanhl/discord test`. Expected: PASS.
- [ ] **Step 5: Commit** `feat(discord): /gm cook runs the story editor on demand`

### Task 9: Press Box: the Story editor section

**Files:**

- Create: `apps/web/src/app/admin/press-box/memory/story-editor-section.tsx`, `apps/web/src/app/admin/press-box/story-editor-actions.ts`
  (+ `story-editor-actions.test.ts`)
- Modify: `apps/web/src/app/admin/press-box/memory/page.tsx`, `memory/reads.ts` (`loadMemoryPage` ~line 98)

**Interfaces:**

- Consumes: `listEditorItems`, `expireMemoryEventWithAudit`, `listDrafts` (Task 1); `setPlayerDiscordUserId`
  (`queries/discord-ids.ts:97`).
- Produces: server actions `undoEditorItemAction(formData)` and `confirmDiscordLinkAction(formData)`, both calling
  `deps.requireAdmin()` first (pattern `box-actions.ts:61`).

The section lists the last 7 nights: items (kind, summary, why, source link, Undo), posts made, drafts waiting or logged,
and the proposed Discord links from `EditorState.linkProposals` with Confirm (Confirm saves the link and removes the
proposal).

- [ ] **Step 1: Write the failing tests:** `undo calls requireAdmin first`; `undo expires the event`; `confirm saves the
link after requireAdmin`; `a non-admin cannot confirm`.
- [ ] **Step 2: Run them to see them fail.** Run: `pnpm --filter web test:unit`. Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** `pnpm --filter web typecheck && pnpm --filter web test:unit`; take one dev-server screenshot of the
      section (live database through the read-only tunnel; no Undo click). Expected: PASS and the screenshot in the Log.
- [ ] **Step 5: Commit** `feat(web): Press Box story editor section`

### Task 10: Compose, switches and the dry run on real history

**Files:**

- Create: `apps/discord/src/memory/editor/dryrun-cli.ts` (+ a `story-dryrun` script in `apps/discord/package.json`)
- Modify: `docker-compose.yml` (news, press, frontoffice: `STORY_EDITOR: ${STORY_EDITOR:-off}`), `.env.example`

**Interfaces:**

- Consumes: Tasks 5 and 6 with a store that writes nothing (every write method records and returns).
- Produces: `pnpm --filter @eanhl/discord story-dryrun --after <messageId> --before <messageId>`: prints the items, the
  conflicts and new members, the drafts it would make (author, size, text, why) and the cost.

- [ ] **Step 1: Write the failing test:** `the dry run store writes nothing` (every write method of the dry-run store is a
      recorder; the CLI's store is that store).
- [ ] **Step 2: Run it to see it fail.** Run: `pnpm --filter @eanhl/discord test`. Expected: FAIL.
- [ ] **Step 3: Implement** the CLI and the compose lines.
- [ ] **Step 4: Run** the checks, then the dry run on HE (read-only) over #chel 12-21 18:00 to 12-23 00:00 with the Barlow
      token. Expected (spec section 7): Stick suspended (12-21); Erb suspended then reinstated; Joey given the C;
      fafafooey99 signed; Beev sent down; Beev says he is on IR until the new year; Stick played 6 games on 12-22 while
      suspended; fafafooey99 joined the club. Paste the output and the cost in the task Report.
- [ ] **Step 5: Commit** `feat(discord): story editor switch and dry run`

---

## Rollout (Lead, after the merge; each step the operator's OK)

1. Backup; 0099 practice run in BEGIN … ROLLBACK, then for real.
2. Deploy `news`, `press`, `frontoffice` (and `web`) with `STORY_EDITOR=log` (rollback tags first; with `frontoffice` in
   the profile list on the CLI).
3. One game night in `log`; the operator reads the Press Box list; then `STORY_EDITOR=on`.
4. Operator: turn on Server Members Intent for Barlow (spec section 6) at any time.
