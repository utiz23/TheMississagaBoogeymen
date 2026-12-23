import { and, asc, desc, eq, gt, inArray, isNotNull, isNull, or, sql } from 'drizzle-orm'
import type { PgDatabase, PgQueryResultHKT } from 'drizzle-orm/pg-core'
import { db } from '../client.js'
import { nightKey } from '../news/keys.js'
import type {
  DraftAuthor,
  DraftOrigin,
  DraftStatus,
  FoAuthorId,
  LinkProposal,
  MemoryEvent,
  MemoryEventDraft,
  MemoryEventKind,
} from '../news/memory/types.js'
import type { ReporterId } from '../news/reporters.js'
import {
  newsMemoryEvents,
  newsStoryDrafts,
  newsStoryEditorState,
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

export type NewStoryDraft = Omit<StoryDraft, 'id' | 'createdAt' | 'dmMessageId' | 'postedMessageId'>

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

/** Writes the drafts, returns their ids in order. Any bad draft throws before any write. */
export async function insertDrafts(
  drafts: NewStoryDraft[],
  conn: StoryEditorDb = db,
): Promise<number[]> {
  if (drafts.length === 0) return []
  for (const d of drafts) checkDraft(d)
  const rows = (await conn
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
    .returning({ id: newsStoryDrafts.id })) as { id: number | string }[]
  return rows.map((r) => num(r.id))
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

export function listDraftsQuery(conn: StoryEditorDb, args: ListDraftsArgs) {
  const t = newsStoryDrafts
  return conn
    .select({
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
    })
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
