import {
  and,
  asc,
  desc,
  eq,
  gt,
  gte,
  inArray,
  isNotNull,
  isNull,
  lte,
  ne,
  or,
  sql,
} from 'drizzle-orm'
import type { PgDatabase, PgQueryResultHKT } from 'drizzle-orm/pg-core'
import { db } from '../client.js'
import { nightKey } from '../news/keys.js'
import { addNightDays, edmontonWallToUtc } from '../news/memory/dates.js'
import {
  dbRuleName,
  isRowRuleError,
  memoryEventRuleProblem,
  storyDraftRuleProblem,
} from '../news/memory/editor/db-rules.js'
import type { GameNight } from '../news/memory/editor/facts.js'
import type {
  DraftAuthor,
  DraftOrigin,
  DraftStatus,
  FoAuthorId,
  LinkProposal,
  MemoryEvent,
  MemoryEventDraft,
  MemoryEventKind,
  NewStoryDraft,
  StoryDraft,
} from '../news/memory/types.js'
import type { ReporterId } from '../news/reporters.js'
import {
  eaMemberSeasonStats,
  gameTitles,
  matches,
  newsMemoryEvents,
  newsStoryDrafts,
  newsStoryEditorState,
  playerMatchStats,
  playerProfiles,
  players,
  type NewsMemoryEventRow,
} from '../schema/index.js'

// Story editor storage (migration 0099): the editor's state row, its drafts and post log, the
// Undo of an item, and the nightly list. Every function takes the connection as its last argument
// (default: the app's `db`), so a test database can run them. Reads use the query builder, not
// `db.execute`: postgres-js and PGlite return different shapes for `execute`. The one `execute`
// (the audit insert) reads no result.

export type { LinkProposal }

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type StoryEditorDb = PgDatabase<PgQueryResultHKT, any, any>

const num = (v: string | number): number => (typeof v === 'number' ? v : Number(v))
const NIGHT_RE = /^\d{4}-\d{2}-\d{2}$/

/** Event kinds that belong to the editor whatever their source. */
const EDITOR_KINDS: readonly MemoryEventKind[] = [
  'story_fact',
  'chat_banter',
  'member_joined',
  'fact_conflict',
]

/** The editor's items: source `chel_chat`, or one of the editor kinds (data rules have no chat source). */
function editorItemWhere() {
  const t = newsMemoryEvents
  return or(eq(t.source, 'chel_chat'), inArray(t.kind, [...EDITOR_KINDS]))
}

// ── State (one row, id = 1) ──────────────────────────────────────────────────

export interface EditorState {
  cursorMessageId: string | null
  knownMemberIds: number[]
  nightKey: string | null
  nightSpendUsd: number
  linkProposals: LinkProposal[]
}

const EMPTY_STATE: EditorState = {
  cursorMessageId: null,
  knownMemberIds: [],
  nightKey: null,
  nightSpendUsd: 0,
  linkProposals: [],
}

/** `numeric(8,4)` holds at most 9999.9999. */
const SPEND_MAX = 9999.9999

export function getEditorStateQuery(conn: StoryEditorDb) {
  const t = newsStoryEditorState
  return conn
    .select({
      cursorMessageId: t.cursorMessageId,
      knownMemberIds: t.knownMemberIds,
      nightKey: t.nightKey,
      nightSpendUsd: t.nightSpendUsd,
      linkProposals: t.linkProposals,
    })
    .from(t)
    .where(eq(t.id, 1))
}

/** The state row; the empty state when the row is not there yet (first run). */
export async function getEditorState(conn: StoryEditorDb = db): Promise<EditorState> {
  const rows = (await getEditorStateQuery(conn)) as {
    cursorMessageId: string | null
    knownMemberIds: (number | string)[] | null
    nightKey: string | null
    nightSpendUsd: string | number | null
    linkProposals: LinkProposal[] | null
  }[]
  const r = rows[0]
  if (r === undefined) return { ...EMPTY_STATE, knownMemberIds: [], linkProposals: [] }
  return {
    cursorMessageId: r.cursorMessageId,
    knownMemberIds: (r.knownMemberIds ?? []).map(num),
    nightKey: r.nightKey,
    nightSpendUsd: r.nightSpendUsd === null ? 0 : num(r.nightSpendUsd),
    linkProposals: Array.isArray(r.linkProposals) ? r.linkProposals : [],
  }
}

function checkState(s: EditorState): void {
  if (!Number.isFinite(s.nightSpendUsd) || s.nightSpendUsd < 0 || s.nightSpendUsd > SPEND_MAX) {
    throw new Error(`story editor state: bad night spend ${String(s.nightSpendUsd)}`)
  }
  if (s.knownMemberIds.some((id) => !Number.isInteger(id) || id <= 0)) {
    throw new Error('story editor state: known member ids must be positive integers')
  }
  if (s.nightKey !== null && !NIGHT_RE.test(s.nightKey)) {
    throw new Error(`story editor state: bad night key "${s.nightKey}"`)
  }
}

export function saveEditorStateQuery(conn: StoryEditorDb, s: EditorState) {
  const values = {
    id: 1,
    cursorMessageId: s.cursorMessageId,
    knownMemberIds: s.knownMemberIds,
    nightKey: s.nightKey,
    nightSpendUsd: s.nightSpendUsd.toFixed(4),
    linkProposals: s.linkProposals,
    updatedAt: sql`now()`,
  }
  const { id: _id, ...set } = values
  return conn
    .insert(newsStoryEditorState)
    .values(values)
    .onConflictDoUpdate({ target: newsStoryEditorState.id, set })
}

/** Writes the whole state row (insert the first time). A bad value throws before any write. */
export async function saveEditorState(s: EditorState, conn: StoryEditorDb = db): Promise<void> {
  checkState(s)
  await saveEditorStateQuery(conn, s)
}

// ── Drafts and the post log ──────────────────────────────────────────────────

export type { StoryDraft, NewStoryDraft }

/** The CHECK limits of `news_story_drafts`. */
export const STORY_DRAFT_LIMITS = { bodyChars: 2000, whyChars: 300 } as const

/** A memory event draft as JSON: the two dates as ISO text. */
function factToJson(d: MemoryEventDraft | null): Record<string, unknown> | null {
  if (d === null) return null
  return {
    ...d,
    occurredAt: d.occurredAt.toISOString(),
    expiresAt: d.expiresAt === null ? null : d.expiresAt.toISOString(),
  }
}

function factFromJson(v: unknown): MemoryEventDraft | null {
  if (v === null || typeof v !== 'object') return null
  const o = v as Record<string, unknown>
  return {
    ...(o as unknown as MemoryEventDraft),
    occurredAt: new Date(String(o['occurredAt'])),
    expiresAt:
      o['expiresAt'] === null || o['expiresAt'] === undefined
        ? null
        : new Date(String(o['expiresAt'])),
  }
}

function checkDraft(d: NewStoryDraft): void {
  // Code points, as the CHECK's char_length counts them.
  const body = [...d.body].length
  const why = [...d.why].length
  if (!NIGHT_RE.test(d.night)) throw new Error(`story drafts: bad night "${d.night}"`)
  if (body < 1 || body > STORY_DRAFT_LIMITS.bodyChars) {
    throw new Error(
      `story drafts: body must be 1 to ${String(STORY_DRAFT_LIMITS.bodyChars)} characters`,
    )
  }
  if (why > STORY_DRAFT_LIMITS.whyChars) {
    throw new Error(
      `story drafts: why must be at most ${String(STORY_DRAFT_LIMITS.whyChars)} characters`,
    )
  }
}

function insertDraftsQuery(conn: StoryEditorDb, drafts: readonly NewStoryDraft[]) {
  return conn
    .insert(newsStoryDrafts)
    .values(
      drafts.map((d) => ({
        night: d.night,
        origin: d.origin,
        status: d.status,
        authorKind: d.author.kind,
        authorId: d.author.id,
        body: d.body,
        replyToMessageId: d.replyToMessageId,
        groupKey: d.groupKey,
        factToSave: factToJson(d.factToSave),
        why: d.why,
      })),
    )
    .returning({ id: newsStoryDrafts.id })
}

/** Writes the drafts, returns their ids in order. Any bad draft throws before any write. */
export async function insertDrafts(
  drafts: NewStoryDraft[],
  conn: StoryEditorDb = db,
): Promise<number[]> {
  if (drafts.length === 0) return []
  for (const d of drafts) checkDraft(d)
  const rows = (await insertDraftsQuery(conn, drafts)) as { id: number | string }[]
  return rows.map((r) => num(r.id))
}

// ── The editor's saves: one bad row never fails the run ──────────────────────
// (2026-12-23: one banter with no subject failed the insert of its whole batch, so the run failed,
// nothing was saved and the cursor stayed; the next run paid for the same read again.)
// Each row is checked against the table's rules first (db-rules.ts): a bad one is dropped with the
// rule's name and never sent. If the database still refuses the batch for a row's fault (SQLSTATE
// class 22 or 23: a foreign key the code cannot see), each row is tried on its own and only the
// refused one is dropped. Any other error (a lost connection, a timeout) throws as before, so the
// run stops before it moves the cursor. The rows are written outside a transaction: the
// one-by-one inserts need a connection that a failed statement has not aborted.

/** Rows per insert: 15 columns per event, far below the 65535-parameter cap. */
const SAVE_CHUNK = 200

export interface DroppedEvent {
  dedupeKey: string
  kind: string
  /** The rule's name and why (never a value of the row). */
  why: string
}

export interface EditorEventsSaved {
  inserted: number
  /** Keys already stored (left as they are). */
  existing: number
  dropped: DroppedEvent[]
}

export function insertEditorMemoryEventsQuery(
  conn: StoryEditorDb,
  drafts: readonly MemoryEventDraft[],
) {
  return conn
    .insert(newsMemoryEvents)
    .values(
      drafts.map((d) => ({
        dedupeKey: d.dedupeKey,
        kind: d.kind,
        source: d.source,
        trust: d.trust,
        occurredAt: d.occurredAt,
        night: d.night,
        matchId: d.matchId,
        gameTitleId: d.gameTitleId,
        subjectPlayerIds: d.subjectPlayerIds,
        subjectClub: d.subjectClub,
        subjectReporter: d.subjectReporter,
        summary: d.summary,
        data: d.data,
        importance: d.importance,
        expiresAt: d.expiresAt,
      })),
    )
    .onConflictDoNothing({ target: newsMemoryEvents.dedupeKey })
    .returning({ id: newsMemoryEvents.id })
}

/**
 * Inserts `rows` in one statement per chunk; when the database refuses a chunk for a row's fault,
 * one statement per row of it, and `onRefused` gets each refused row with the rule's name. Returns
 * each statement's rows and RETURNING result, in order. Any other error throws.
 */
async function insertKeepingGood<T>(
  rows: readonly T[],
  insert: (part: readonly T[]) => Promise<unknown[]>,
  onRefused: (row: T, rule: string) => void,
): Promise<{ rows: readonly T[]; result: unknown[] }[]> {
  const out: { rows: readonly T[]; result: unknown[] }[] = []
  for (let i = 0; i < rows.length; i += SAVE_CHUNK) {
    const part = rows.slice(i, i + SAVE_CHUNK)
    try {
      // one statement: its RETURNING rows, in the order of `part`
      out.push({ rows: part, result: await insert(part) })
      continue
    } catch (err: unknown) {
      if (!isRowRuleError(err)) throw err
    }
    for (const row of part) {
      try {
        out.push({ rows: [row], result: await insert([row]) })
      } catch (err: unknown) {
        if (!isRowRuleError(err)) throw err
        onRefused(row, dbRuleName(err))
      }
    }
  }
  return out
}

/**
 * The editor's memory events (its items, conflicts and new members). A stored key is left as it
 * is. A row that breaks a rule is dropped (`dropped`: its key, kind and the rule), the others are
 * written. A database outage throws. An empty list does not touch the database.
 */
export async function insertEditorMemoryEvents(
  drafts: MemoryEventDraft[],
  conn: StoryEditorDb = db,
): Promise<EditorEventsSaved> {
  const dropped: DroppedEvent[] = []
  const good: MemoryEventDraft[] = []
  for (const d of drafts) {
    const problem = memoryEventRuleProblem(d)
    if (problem === null) good.push(d)
    else dropped.push({ dedupeKey: d.dedupeKey, kind: d.kind, why: problem })
  }
  if (good.length === 0) return { inserted: 0, existing: 0, dropped }
  const written = await insertKeepingGood(
    good,
    (part) => insertEditorMemoryEventsQuery(conn, part) as Promise<unknown[]>,
    (d, rule) => dropped.push({ dedupeKey: d.dedupeKey, kind: d.kind, why: rule }),
  )
  const inserted = written.reduce((n, w) => n + w.result.length, 0)
  const refused = dropped.length - (drafts.length - good.length)
  return { inserted, existing: good.length - refused - inserted, dropped }
}

/**
 * The editor's drafts. A draft that breaks a rule is dropped (`dropped`: its index in `drafts` and
 * the rule); the others are written, their ids in order. A database outage throws.
 */
export async function saveEditorDrafts(
  drafts: NewStoryDraft[],
  conn: StoryEditorDb = db,
): Promise<{ ids: number[]; dropped: { index: number; why: string }[] }> {
  const dropped: { index: number; why: string }[] = []
  const good: { index: number; d: NewStoryDraft }[] = []
  drafts.forEach((d, index) => {
    const problem = storyDraftRuleProblem(d)
    if (problem === null) good.push({ index, d })
    else dropped.push({ index, why: problem })
  })
  if (good.length === 0) return { ids: [], dropped }
  const written = await insertKeepingGood(
    good,
    (part) =>
      insertDraftsQuery(
        conn,
        part.map((g) => g.d),
      ) as Promise<unknown[]>,
    (g, rule) => dropped.push({ index: g.index, why: rule }),
  )
  const ids = written.flatMap((w) => (w.result as { id: number | string }[]).map((r) => num(r.id)))
  dropped.sort((a, b) => a.index - b.index)
  return { ids, dropped }
}

type DraftRow = {
  id: number | string
  night: string
  origin: DraftOrigin
  status: DraftStatus
  authorKind: 'reporter' | 'fo'
  authorId: string
  body: string
  replyToMessageId: string | null
  groupKey: string | null
  factToSave: unknown
  why: string
  dmMessageId: string | null
  postedMessageId: string | null
  createdAt: Date | string
}

function draftFromRow(r: DraftRow): StoryDraft {
  const author: DraftAuthor =
    r.authorKind === 'fo'
      ? { kind: 'fo', id: r.authorId as FoAuthorId }
      : { kind: 'reporter', id: r.authorId as ReporterId }
  return {
    id: num(r.id),
    night: r.night,
    origin: r.origin,
    status: r.status,
    author,
    body: r.body,
    replyToMessageId: r.replyToMessageId,
    groupKey: r.groupKey,
    factToSave: factFromJson(r.factToSave),
    why: r.why,
    dmMessageId: r.dmMessageId,
    postedMessageId: r.postedMessageId,
    createdAt: new Date(r.createdAt),
  }
}

export interface ListDraftsArgs {
  statuses: DraftStatus[]
  authorKind?: 'reporter' | 'fo'
  night?: string
}

function draftColumns() {
  const t = newsStoryDrafts
  return {
    id: t.id,
    night: t.night,
    origin: t.origin,
    status: t.status,
    authorKind: t.authorKind,
    authorId: t.authorId,
    body: t.body,
    replyToMessageId: t.replyToMessageId,
    groupKey: t.groupKey,
    factToSave: t.factToSave,
    why: t.why,
    dmMessageId: t.dmMessageId,
    postedMessageId: t.postedMessageId,
    createdAt: t.createdAt,
  }
}

export function listDraftsQuery(conn: StoryEditorDb, args: ListDraftsArgs) {
  const t = newsStoryDrafts
  return conn
    .select(draftColumns())
    .from(t)
    .where(
      and(
        inArray(t.status, args.statuses),
        args.authorKind === undefined ? undefined : eq(t.authorKind, args.authorKind),
        args.night === undefined ? undefined : eq(t.night, args.night),
      ),
    )
    .orderBy(asc(t.createdAt), asc(t.id))
}

/** Oldest first. An empty status list is an empty answer. */
export async function listDrafts(
  args: ListDraftsArgs,
  conn: StoryEditorDb = db,
): Promise<StoryDraft[]> {
  if (args.statuses.length === 0) return []
  const rows = (await listDraftsQuery(conn, args)) as DraftRow[]
  return rows.map(draftFromRow)
}

export function getDraftQuery(conn: StoryEditorDb, id: number) {
  const t = newsStoryDrafts
  return conn.select(draftColumns()).from(t).where(eq(t.id, id)).limit(1)
}

/** One draft by id, whatever its status (a Post or Skip click); null when there is none. */
export async function getDraft(id: number, conn: StoryEditorDb = db): Promise<StoryDraft | null> {
  const rows = (await getDraftQuery(conn, id)) as DraftRow[]
  const r = rows[0]
  return r === undefined ? null : draftFromRow(r)
}

export function setDraftStatusQuery(
  conn: StoryEditorDb,
  id: number,
  from: DraftStatus[],
  to: DraftStatus,
  extra: { dmMessageId?: string; postedMessageId?: string },
) {
  const t = newsStoryDrafts
  return conn
    .update(t)
    .set({
      status: to,
      ...(extra.dmMessageId === undefined ? {} : { dmMessageId: extra.dmMessageId }),
      ...(extra.postedMessageId === undefined ? {} : { postedMessageId: extra.postedMessageId }),
      updatedAt: sql`now()`,
    })
    .where(and(eq(t.id, id), inArray(t.status, from)))
    .returning({ id: t.id })
}

/**
 * Moves a draft to `to` only when it is in one of the `from` states (two clicks on Post: the
 * second finds it `posted` and does nothing). False when the row was not in `from`.
 */
export async function setDraftStatus(
  id: number,
  from: DraftStatus[],
  to: DraftStatus,
  extra: { dmMessageId?: string; postedMessageId?: string } = {},
  conn: StoryEditorDb = db,
): Promise<boolean> {
  if (from.length === 0) return false
  const rows = (await setDraftStatusQuery(conn, id, from, to, extra)) as unknown[]
  return rows.length > 0
}

export function countAutoPostedQuery(conn: StoryEditorDb, night: string) {
  const t = newsStoryDrafts
  // A column inside `sql` in a select list renders without its table name: name it in full.
  const col = (c: string) => sql`${sql.identifier('news_story_drafts')}.${sql.identifier(c)}`
  return conn
    .select({
      n: sql<string>`count(distinct coalesce(${col('group_key')}, ${col('id')}::text))`,
    })
    .from(t)
    .where(and(eq(t.night, night), eq(t.origin, 'auto'), eq(t.status, 'posted')))
}

/**
 * The posts the editor made by itself on a night (the cap counts these). A group (a welcome =
 * Ray's line + one reporter wire) counts once.
 */
export async function countAutoPosted(night: string, conn: StoryEditorDb = db): Promise<number> {
  const rows = (await countAutoPostedQuery(conn, night)) as { n: string | number }[]
  return rows[0] === undefined ? 0 : num(rows[0].n)
}

export function listPostedMessageIdsQuery(conn: StoryEditorDb, sinceDays: number) {
  const t = newsStoryDrafts
  return conn
    .select({ id: t.postedMessageId })
    .from(t)
    .where(
      and(
        eq(t.status, 'posted'),
        isNotNull(t.postedMessageId),
        sql`${t.updatedAt} >= now() - make_interval(days => ${sinceDays})`,
      ),
    )
}

/** The Discord message ids the editor posted in the last `sinceDays` days (the reader skips them). */
export async function listPostedMessageIds(
  sinceDays: number,
  conn: StoryEditorDb = db,
): Promise<Set<string>> {
  if (!Number.isInteger(sinceDays) || sinceDays < 0) {
    throw new Error(`story editor: sinceDays must be a whole number >= 0, got ${String(sinceDays)}`)
  }
  const rows = (await listPostedMessageIdsQuery(conn, sinceDays)) as { id: string | null }[]
  return new Set(rows.flatMap((r) => (r.id === null ? [] : [r.id])))
}

// ── Undo and the nightly list ────────────────────────────────────────────────

export const STORY_EDITOR_UNDO_AUDIT_KIND = 'memory_event_undo'

/**
 * The Undo of an editor item: `expires_at = now` (the existing expiry path; its storyline resolves
 * on the next pass), with one audit line, in one transaction. Only an editor item that has not
 * expired yet changes; false otherwise (nothing is written). The audit line holds the event id and
 * kind, not its text (the text may name a player on "Leave me out").
 */
export async function expireMemoryEventWithAudit(
  eventId: number,
  actor: string,
  now: Date,
  conn: StoryEditorDb = db,
): Promise<boolean> {
  const t = newsMemoryEvents
  return conn.transaction(async (tx) => {
    const rows = (await tx
      .update(t)
      .set({ expiresAt: now })
      .where(
        and(eq(t.id, eventId), or(isNull(t.expiresAt), gt(t.expiresAt, now)), editorItemWhere()),
      )
      .returning({ id: t.id, kind: t.kind })) as { id: number | string; kind: string }[]
    const row = rows[0]
    if (row === undefined) return false
    const id = String(num(row.id))
    // news_press_box_audit has no CHECK on kind; the insert reads no result.
    await tx.execute(sql`
      insert into news_press_box_audit (at, actor_player_id, actor_name, kind, target, summary)
      values (${now.toISOString()}::timestamptz, null, ${actor}, ${STORY_EDITOR_UNDO_AUDIT_KIND},
        ${`event ${id}`}, ${`undid ${row.kind} event ${id}`})`)
    return true
  })
}

/** The most items the nightly list reads (a guard; a normal week has far fewer). */
const EDITOR_ITEMS_MAX = 500

export function listEditorItemsQuery(conn: StoryEditorDb, sinceNights: number, now: Date) {
  const t = newsMemoryEvents
  // Same night rule as nightKey(): Edmonton wall clock minus 6 hours.
  const night = sql`coalesce(${t.night}, ((${t.occurredAt} at time zone 'America/Edmonton') - interval '6 hours')::date)`
  return conn
    .select()
    .from(t)
    .where(and(editorItemWhere(), sql`${night} >= ${nightKey(now)}::date - ${sinceNights}::int`))
    .orderBy(desc(t.occurredAt), desc(t.id))
    .limit(EDITOR_ITEMS_MAX)
}

/**
 * The editor's items of tonight and the `sinceNights` nights before, newest first. Expired
 * (undone or ended) items are in the list too: `expiresAt` says which.
 */
export async function listEditorItems(
  sinceNights: number,
  now: Date,
  conn: StoryEditorDb = db,
): Promise<MemoryEvent[]> {
  if (!Number.isInteger(sinceNights) || sinceNights < 0) {
    throw new Error(
      `story editor: sinceNights must be a whole number >= 0, got ${String(sinceNights)}`,
    )
  }
  const rows = (await listEditorItemsQuery(conn, sinceNights, now)) as NewsMemoryEventRow[]
  return rows.map((r) => ({
    id: num(r.id),
    dedupeKey: r.dedupeKey,
    kind: r.kind,
    source: r.source,
    trust: r.trust,
    occurredAt: new Date(r.occurredAt),
    night: r.night,
    matchId: r.matchId === null ? null : num(r.matchId),
    gameTitleId: r.gameTitleId,
    subjectPlayerIds: r.subjectPlayerIds.map(num),
    subjectClub: r.subjectClub,
    subjectReporter: r.subjectReporter,
    summary: r.summary,
    data: r.data,
    importance: Math.min(5, Math.max(1, Math.round(r.importance))) as 1 | 2 | 3 | 4 | 5,
    expiresAt: r.expiresAt === null ? null : new Date(r.expiresAt),
  }))
}

// ── The run (plan Task 6) ────────────────────────────────────────────────────

/** The advisory lock key of an editor run (any fixed int8; "story editor" in a number). */
export const STORY_EDITOR_LOCK_KEY = 7_204_250_099

export function editorRunLockSql() {
  return sql`select pg_try_advisory_xact_lock(${STORY_EDITOR_LOCK_KEY}) as ok`
}

/** The rows of an `execute`: postgres-js gives an array, PGlite `{ rows }`. */
function rowsOf(res: unknown): Record<string, unknown>[] {
  if (Array.isArray(res)) return res as Record<string, unknown>[]
  const rows = (res as { rows?: unknown } | null)?.rows
  return Array.isArray(rows) ? (rows as Record<string, unknown>[]) : []
}

/**
 * Runs `fn` while this connection holds the editor's run lock: one editor run at a time over every
 * service (the 30-minute pass, the after-game pass, `/gm cook` in the press service). The lock is
 * transaction-level and is taken with a try: a second run does not wait, it gets `{ ran: false }`.
 * The lock ends with the transaction (also on a throw or a lost connection). `fn` does its own
 * writes on other connections; the transaction only holds the lock and writes nothing.
 */
export async function withEditorRunLock<T>(
  fn: () => Promise<T>,
  conn: StoryEditorDb = db,
): Promise<{ ran: true; value: T } | { ran: false }> {
  return conn.transaction(async (tx) => {
    const ok = rowsOf(await tx.execute(editorRunLockSql()))[0]?.['ok']
    if (ok !== true && ok !== 't') return { ran: false as const }
    return { ran: true as const, value: await fn() }
  })
}

export function addEditorNightSpendQuery(conn: StoryEditorDb, night: string, usd: number) {
  const t = newsStoryEditorState
  const col = (c: string) => sql`${sql.identifier('news_story_editor_state')}.${sql.identifier(c)}`
  const add = usd.toFixed(4)
  return conn
    .insert(t)
    .values({ id: 1, nightKey: night, nightSpendUsd: add })
    .onConflictDoUpdate({
      target: t.id,
      set: {
        nightSpendUsd: sql`case when ${col('night_key')} = ${night} then least(${col('night_spend_usd')} + ${add}::numeric, ${SPEND_MAX}) else ${add}::numeric end`,
        nightKey: night,
        updatedAt: sql`now()`,
      },
    })
    .returning({ spend: t.nightSpendUsd })
}

/**
 * Adds `usd` to the night's editor spend in one statement and returns the new total. A new night
 * starts again from 0. Two runs that add at the same time both count (no read-then-write).
 */
export async function addEditorNightSpend(
  night: string,
  usd: number,
  conn: StoryEditorDb = db,
): Promise<number> {
  if (!NIGHT_RE.test(night)) throw new Error(`story editor: bad night key "${night}"`)
  if (!Number.isFinite(usd) || usd < 0 || usd > SPEND_MAX) {
    throw new Error(`story editor: bad spend ${String(usd)}`)
  }
  const rows = (await addEditorNightSpendQuery(conn, night, usd)) as { spend: string | number }[]
  return rows[0] === undefined ? usd : num(rows[0].spend)
}

export type EditorStatePatch = Partial<
  Pick<EditorState, 'cursorMessageId' | 'knownMemberIds' | 'linkProposals'>
>

export function updateEditorStateQuery(conn: StoryEditorDb, patch: EditorStatePatch) {
  const set = {
    ...(patch.cursorMessageId === undefined ? {} : { cursorMessageId: patch.cursorMessageId }),
    ...(patch.knownMemberIds === undefined ? {} : { knownMemberIds: patch.knownMemberIds }),
    ...(patch.linkProposals === undefined ? {} : { linkProposals: patch.linkProposals }),
    updatedAt: sql`now()`,
  }
  return conn
    .insert(newsStoryEditorState)
    .values({ id: 1, ...set })
    .onConflictDoUpdate({ target: newsStoryEditorState.id, set })
}

/**
 * Writes only the given columns of the state row (the night spend is never touched here; it has
 * its own add). An empty patch writes nothing.
 */
export async function updateEditorState(
  patch: EditorStatePatch,
  conn: StoryEditorDb = db,
): Promise<void> {
  if (
    patch.cursorMessageId === undefined &&
    patch.knownMemberIds === undefined &&
    patch.linkProposals === undefined
  ) {
    return
  }
  if (patch.knownMemberIds?.some((id) => !Number.isInteger(id) || id <= 0)) {
    throw new Error('story editor state: known member ids must be positive integers')
  }
  await updateEditorStateQuery(conn, patch)
}

export function closeStoryFactQuery(conn: StoryEditorDb, eventId: number, endAt: Date) {
  const t = newsMemoryEvents
  return conn
    .update(t)
    .set({ expiresAt: endAt })
    .where(
      and(
        eq(t.id, eventId),
        eq(t.kind, 'story_fact'),
        or(isNull(t.expiresAt), gt(t.expiresAt, endAt)),
      ),
    )
    .returning({ id: t.id })
}

/**
 * A story fact has ended (its end was reached, or a newer fact lifted it): `expires_at = endAt`,
 * so its lore storyline resolves on the pass. An end that is already earlier is kept (never later).
 */
export async function closeStoryFact(
  eventId: number,
  endAt: Date,
  conn: StoryEditorDb = db,
): Promise<boolean> {
  const rows = (await closeStoryFactQuery(conn, eventId, endAt)) as unknown[]
  return rows.length > 0
}

export function addStoryFactSourceQuery(
  conn: StoryEditorDb,
  eventId: number,
  data: Record<string, unknown>,
  expiresAt: Date | null,
  now: Date,
) {
  const t = newsMemoryEvents
  return conn
    .update(t)
    .set({ data, expiresAt })
    .where(
      and(
        eq(t.id, eventId),
        eq(t.kind, 'story_fact'),
        or(isNull(t.expiresAt), gt(t.expiresAt, now)),
      ),
    )
    .returning({ id: t.id })
}

/**
 * A repeat of an open story fact: the new `data` (sources) and `expiresAt` of `applyAddedSource`.
 * Only a story fact that is still open at `now` changes.
 */
export async function addStoryFactSource(
  eventId: number,
  data: Record<string, unknown>,
  expiresAt: Date | null,
  now: Date,
  conn: StoryEditorDb = db,
): Promise<boolean> {
  const rows = (await addStoryFactSourceQuery(conn, eventId, data, expiresAt, now)) as unknown[]
  return rows.length > 0
}

/** The active title: the newest title flagged `is_active` (as `activeTitleSql`). */
const ACTIVE_TITLE = sql`(select g.id from game_titles g where g.is_active order by g.release_order desc nulls last, g.id desc limit 1)`

export function listClubGamesQuery(conn: StoryEditorDb, since: Date, now: Date) {
  return conn
    .select({
      matchId: matches.id,
      playedAt: matches.playedAt,
      playerId: playerMatchStats.playerId,
    })
    .from(matches)
    .leftJoin(playerMatchStats, eq(playerMatchStats.matchId, matches.id))
    .where(
      and(
        eq(matches.gameTitleId, ACTIVE_TITLE),
        ne(matches.result, 'DNF'),
        gte(matches.playedAt, since),
        lte(matches.playedAt, now),
      ),
    )
    .orderBy(asc(matches.playedAt), asc(matches.id))
}

/**
 * Club games as nights (pure). A game's night is `nightKey(played_at)` (played_at = the game's
 * END). A night ends at 06:00 Edmonton after it. Nights come oldest first; only nights with games.
 */
export function gameNightsOf(
  rows: readonly { matchId: number; playedAt: Date; playerId: number | null }[],
): GameNight[] {
  const byNight = new Map<string, Map<number, { endedAt: Date; lineup: Set<number> }>>()
  for (const r of rows) {
    const night = nightKey(r.playedAt)
    const games = byNight.get(night) ?? new Map<number, { endedAt: Date; lineup: Set<number> }>()
    const g = games.get(r.matchId) ?? { endedAt: r.playedAt, lineup: new Set<number>() }
    if (r.playerId !== null) g.lineup.add(r.playerId)
    games.set(r.matchId, g)
    byNight.set(night, games)
  }
  return [...byNight.entries()]
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
    .map(([night, games]) => {
      const list = [...games.values()].sort((a, b) => a.endedAt.getTime() - b.endedAt.getTime())
      return {
        night,
        endedAt: edmontonWallToUtc(addNightDays(night, 1), 6),
        lineup: new Set(list.flatMap((g) => [...g.lineup])),
        games: list,
      }
    })
}

/** The active title's counted club games from `since` to `now`, as nights with each game's lineup. */
export async function listClubNights(
  since: Date,
  now: Date,
  conn: StoryEditorDb = db,
): Promise<GameNight[]> {
  const rows = (await listClubGamesQuery(conn, since, now)) as {
    matchId: number | string
    playedAt: Date | string
    playerId: number | string | null
  }[]
  return gameNightsOf(
    rows.map((r) => ({
      matchId: num(r.matchId),
      playedAt: new Date(r.playedAt),
      playerId: r.playerId === null ? null : num(r.playerId),
    })),
  )
}

export function listTitleMembersQuery(conn: StoryEditorDb) {
  return conn
    .selectDistinct({
      gameTitleId: gameTitles.id,
      titleSlug: gameTitles.slug,
      playerId: eaMemberSeasonStats.playerId,
      gamertag: players.gamertag,
      name: sql<string>`coalesce(nullif(btrim(${playerProfiles.playerName}), ''), ${players.gamertag})`,
    })
    .from(eaMemberSeasonStats)
    .innerJoin(gameTitles, eq(gameTitles.id, eaMemberSeasonStats.gameTitleId))
    .innerJoin(players, eq(players.id, eaMemberSeasonStats.playerId))
    .leftJoin(playerProfiles, eq(playerProfiles.playerId, players.id))
    .where(
      and(
        eq(gameTitles.isActive, true),
        eq(gameTitles.id, ACTIVE_TITLE),
        isNull(players.aiGoalieSide),
      ),
    )
}

export interface TitleMembers {
  gameTitleId: number
  titleSlug: string
  members: { playerId: number; gamertag: string; name: string }[]
}

/** The active title's EA member list (`ea_member_season_stats`); null with no active title or no member. */
export async function listTitleMembers(conn: StoryEditorDb = db): Promise<TitleMembers | null> {
  const rows = (await listTitleMembersQuery(conn)) as {
    gameTitleId: number | string
    titleSlug: string
    playerId: number | string
    gamertag: string
    name: string
  }[]
  const first = rows[0]
  if (first === undefined) return null
  const seen = new Set<number>()
  const members: TitleMembers['members'] = []
  for (const r of rows) {
    const id = num(r.playerId)
    if (seen.has(id)) continue
    seen.add(id)
    members.push({ playerId: id, gamertag: r.gamertag, name: r.name })
  }
  members.sort((a, b) => a.playerId - b.playerId)
  return { gameTitleId: num(first.gameTitleId), titleSlug: first.titleSlug, members }
}

export function listLinkedDiscordUsersQuery(conn: StoryEditorDb) {
  return conn
    .select({ playerId: players.id, discordUserId: players.discordUserId })
    .from(players)
    .where(isNotNull(players.discordUserId))
}

/** Every player linked to a Discord user (read only; the editor never writes a link). */
export async function listLinkedDiscordUsers(
  conn: StoryEditorDb = db,
): Promise<{ playerId: number; discordUserId: string }[]> {
  const rows = (await listLinkedDiscordUsersQuery(conn)) as {
    playerId: number | string
    discordUserId: string | null
  }[]
  return rows.flatMap((r) =>
    r.discordUserId === null ? [] : [{ playerId: num(r.playerId), discordUserId: r.discordUserId }],
  )
}
