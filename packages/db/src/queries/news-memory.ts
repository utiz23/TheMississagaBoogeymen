import { and, asc, desc, eq, gt, gte, inArray, isNull, or, sql, type SQL } from 'drizzle-orm'
import { db } from '../client.js'
import type {
  MemoryEvent,
  MemoryEventDraft,
  MemoryEventKind,
  MemoryStoryline,
  MemoryTrust,
  MemoryWriter,
  ReconcilePlan,
  StorylineDraft,
} from '../news/memory/index.js'
import {
  newsMemoryEvents,
  newsMemoryStorylineOffers,
  newsMemoryStorylines,
  type NewsMemoryEventRow,
  type NewsMemoryStorylineRow,
} from '../schema/index.js'
import { writeAudit, type PressBoxActor } from './press-box.js'

// Bot memory, rollout step 1 (migration 0091): reads and writes of the journal, the storylines,
// the offers and the master switch. Every write is idempotent: events by `dedupe_key`
// (ON CONFLICT DO NOTHING), storylines by `dedupe_key` (upsert that never touches the GM's
// columns). The detectors' inputs from the existing tables are in `news-memory-sources.ts`.

/** Rows per INSERT: 14 columns per event keeps one statement far below the 65535-parameter cap. */
const CHUNK = 200

function chunked<T>(rows: readonly T[]): T[][] {
  const out: T[][] = []
  for (let i = 0; i < rows.length; i += CHUNK) out.push(rows.slice(i, i + CHUNK))
  return out
}

const importance = (n: number): 1 | 2 | 3 | 4 | 5 =>
  Math.min(5, Math.max(1, Math.round(n))) as 1 | 2 | 3 | 4 | 5

// ── The master switch ────────────────────────────────────────────────────────

/** The single settings row, read as "memory to writers". Anything but a clear ON is OFF. */
export function memorySwitchSql(): SQL {
  return sql`select to_writers from news_memory_settings where id = 1`
}

/** False on a missing table (migration 0091 not applied), a missing row or any read error. */
export async function getMemoryToWriters(): Promise<boolean> {
  try {
    const rows = await db.execute<{ to_writers: boolean }>(memorySwitchSql())
    return rows[0]?.to_writers === true
  } catch {
    return false
  }
}

/** Sets the switch and writes the audit line in ONE transaction. */
export async function setMemoryToWritersWithAudit(args: {
  on: boolean
  actor: PressBoxActor
  now: Date
}): Promise<void> {
  await db.transaction(async (tx) => {
    const before = await tx.execute<{ to_writers: boolean }>(memorySwitchSql())
    await tx.execute(sql`
      insert into news_memory_settings (id, to_writers, updated_at)
      values (1, ${args.on}, ${args.now.toISOString()}::timestamptz)
      on conflict (id) do update set to_writers = excluded.to_writers, updated_at = excluded.updated_at`)
    const was = before[0]?.to_writers === true ? 'on' : 'off'
    await writeAudit(
      tx,
      args.actor,
      {
        kind: 'memory_switch',
        target: 'memory to writers',
        summary: `${was} -> ${args.on ? 'on' : 'off'}`,
      },
      args.now,
    )
  })
}

// ── Journal events ───────────────────────────────────────────────────────────

export function insertMemoryEventsQuery(drafts: readonly MemoryEventDraft[]) {
  return db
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
 * Writes drafts that are not stored yet. A key already stored is left as it is (no update), so a
 * second pass, or a backfill that overlaps a normal pass, adds nothing. An empty list does not
 * touch the database.
 */
export async function insertMemoryEvents(
  drafts: MemoryEventDraft[],
): Promise<{ inserted: number; existing: number }> {
  if (drafts.length === 0) return { inserted: 0, existing: 0 }
  let inserted = 0
  for (const part of chunked(drafts)) {
    const rows = await insertMemoryEventsQuery(part)
    inserted += rows.length
  }
  return { inserted, existing: drafts.length - inserted }
}

function eventFromRow(r: NewsMemoryEventRow): MemoryEvent {
  return {
    id: Number(r.id),
    dedupeKey: r.dedupeKey,
    kind: r.kind,
    source: r.source,
    trust: r.trust,
    occurredAt: new Date(r.occurredAt),
    night: r.night,
    matchId: r.matchId === null ? null : Number(r.matchId),
    gameTitleId: r.gameTitleId,
    subjectPlayerIds: r.subjectPlayerIds.map(Number),
    subjectClub: r.subjectClub,
    subjectReporter: r.subjectReporter,
    summary: r.summary,
    data: r.data,
    importance: importance(r.importance),
    expiresAt: r.expiresAt === null ? null : new Date(r.expiresAt),
  }
}

/** `subject_player_ids && ARRAY[...]::int[]` (any of the players is a subject). */
function overlapsPlayers(column: unknown, playerIds: readonly number[]): SQL {
  return sql`${column} && array[${sql.join(
    playerIds.map((id) => sql`${id}`),
    sql`, `,
  )}]::int[]`
}

export interface ListMemoryEventsArgs {
  playerIds?: number[]
  /** Club-wide events only (true) or none of them (false). Added for the club card. */
  subjectClub?: boolean
  kinds?: MemoryEventKind[]
  trust?: MemoryTrust[]
  /** Events of one game title (the club card's best Club Finals finish spans all its seasons). */
  gameTitleId?: number
  since?: Date
  includeExpired?: boolean
  now: Date
  limit: number
}

export function listMemoryEventsQuery(args: ListMemoryEventsArgs) {
  const t = newsMemoryEvents
  const where = [
    args.playerIds === undefined ? undefined : overlapsPlayers(t.subjectPlayerIds, args.playerIds),
    args.subjectClub === undefined ? undefined : eq(t.subjectClub, args.subjectClub),
    args.kinds === undefined ? undefined : inArray(t.kind, args.kinds),
    args.trust === undefined ? undefined : inArray(t.trust, args.trust),
    args.gameTitleId === undefined ? undefined : eq(t.gameTitleId, args.gameTitleId),
    args.since === undefined ? undefined : gte(t.occurredAt, args.since),
    args.includeExpired === true ? undefined : or(isNull(t.expiresAt), gt(t.expiresAt, args.now)),
  ]
  return db
    .select()
    .from(t)
    .where(and(...where))
    .orderBy(desc(t.occurredAt), desc(t.id))
    .limit(args.limit)
}

/**
 * Newest first. Expired rows (a GM note past its 30 days) are left out unless `includeExpired`.
 * An empty `playerIds` or `kinds` list is an empty answer.
 */
export async function listMemoryEvents(args: ListMemoryEventsArgs): Promise<MemoryEvent[]> {
  if (args.playerIds?.length === 0 || args.kinds?.length === 0 || args.trust?.length === 0) {
    return []
  }
  const rows = await listMemoryEventsQuery(args)
  return rows.map(eventFromRow)
}

// ── Storylines ───────────────────────────────────────────────────────────────

/** Anything that can start an INSERT: `db` or a transaction. */
type Inserter = Pick<typeof db, 'insert'>

const target = (column: string): SQL =>
  sql`${sql.identifier('news_memory_storylines')}.${sql.identifier(column)}`

export function storylineUpsertQuery(
  exec: Inserter,
  drafts: readonly StorylineDraft[],
  eventIdsByKey: ReadonlyMap<string, number>,
  now: Date,
) {
  const t = newsMemoryStorylines
  return exec
    .insert(t)
    .values(
      drafts.map((d) => ({
        dedupeKey: d.dedupeKey,
        kind: d.kind,
        status: d.status,
        title: d.title,
        angle: d.angle,
        subjectPlayerIds: d.subjectPlayerIds,
        subjectClub: d.subjectClub,
        subjectReporter: d.subjectReporter,
        openedAt: d.openedAt,
        lastEventAt: d.lastEventAt,
        ageOutAt: d.ageOutAt,
        resolvedAt: d.status === 'resolved' ? now : null,
        // The mirrored GM pin starts at priority 2. Only on insert: the update never writes it.
        gmPriority: d.kind === 'gm' ? 2 : 0,
        importance: d.importance,
        data: d.data,
        eventIds: d.eventKeys.flatMap((k) => {
          const id = eventIdsByKey.get(k)
          return id === undefined ? [] : [id]
        }),
        updatedAt: now,
      })),
    )
    .onConflictDoUpdate({
      target: t.dedupeKey,
      // Never `closed_by_gm`, `gm_priority`, `opened_at` or `created_at`: those belong to the GM
      // or to the first write. A GM-closed row is not updated at all (setWhere). Columns on the
      // right are qualified: inside DO UPDATE a bare name can be ambiguous with `excluded`.
      set: {
        status: sql`excluded.status`,
        title: sql`excluded.title`,
        angle: sql`excluded.angle`,
        importance: sql`excluded.importance`,
        lastEventAt: sql`excluded.last_event_at`,
        ageOutAt: sql`excluded.age_out_at`,
        data: sql`excluded.data`,
        eventIds: sql`excluded.event_ids`,
        resolvedAt: sql`case when excluded.status = 'resolved'
          then coalesce(${target('resolved_at')}, excluded.resolved_at) else null end`,
        updatedAt: sql`excluded.updated_at`,
      },
      setWhere: sql`not ${target('closed_by_gm')}`,
    })
    .returning({ id: t.id })
}

export function storylineResolveSql(r: {
  dedupeKey: string
  resolvedAt: Date
  ageOutAt: Date | null
}): SQL {
  const at = r.resolvedAt.toISOString()
  const ageOut = r.ageOutAt === null ? null : r.ageOutAt.toISOString()
  return sql`
    update news_memory_storylines
    set status = 'resolved', resolved_at = ${at}::timestamptz,
      age_out_at = ${ageOut}::timestamptz, updated_at = ${at}::timestamptz
    where dedupe_key = ${r.dedupeKey} and not closed_by_gm and status <> 'resolved'
    returning id`
}

/**
 * Applies a reconcile plan in one transaction. `eventIdsByKey` turns the drafts' event keys into
 * row ids (an unknown key is skipped). Re-applying the same plan changes nothing a reader sees:
 * a resolved row is not touched again, and the upsert rewrites only the values it was given.
 */
export async function applyStorylinePlan(
  plan: ReconcilePlan,
  eventIdsByKey: ReadonlyMap<string, number>,
  now: Date,
): Promise<{ upserted: number; resolved: number }> {
  if (plan.upserts.length === 0 && plan.resolve.length === 0) return { upserted: 0, resolved: 0 }
  // One row per key in a statement (ON CONFLICT DO UPDATE refuses two); the last draft wins.
  const drafts = [...new Map(plan.upserts.map((d) => [d.dedupeKey, d] as const)).values()]
  return db.transaction(async (tx) => {
    let upserted = 0
    for (const part of chunked(drafts)) {
      const rows = await storylineUpsertQuery(tx, part, eventIdsByKey, now)
      upserted += rows.length
    }
    let resolved = 0
    for (const r of plan.resolve) {
      const rows = await tx.execute(storylineResolveSql(r))
      resolved += rows.length
    }
    return { upserted, resolved }
  })
}

function storylineFromRow(r: NewsMemoryStorylineRow): MemoryStoryline {
  return {
    id: Number(r.id),
    dedupeKey: r.dedupeKey,
    kind: r.kind,
    status: r.status,
    title: r.title,
    angle: r.angle,
    subjectPlayerIds: r.subjectPlayerIds.map(Number),
    subjectClub: r.subjectClub,
    subjectReporter: r.subjectReporter,
    openedAt: new Date(r.openedAt),
    lastEventAt: new Date(r.lastEventAt),
    ageOutAt: r.ageOutAt === null ? null : new Date(r.ageOutAt),
    importance: importance(r.importance),
    data: r.data,
    eventIds: r.eventIds.map(Number),
    resolvedAt: r.resolvedAt === null ? null : new Date(r.resolvedAt),
    closedByGm: r.closedByGm,
    gmPriority: Number(r.gmPriority),
  }
}

export interface ListMemoryStorylinesArgs {
  now: Date
  activeOnly: boolean
  playerIds?: number[]
  /** Club-wide storylines only (true) or none of them (false). Added for the club card. */
  subjectClub?: boolean
}

export function listMemoryStorylinesQuery(args: ListMemoryStorylinesArgs) {
  const t = newsMemoryStorylines
  const where = [
    args.activeOnly
      ? and(eq(t.closedByGm, false), or(isNull(t.ageOutAt), gt(t.ageOutAt, args.now)))
      : undefined,
    args.playerIds === undefined ? undefined : overlapsPlayers(t.subjectPlayerIds, args.playerIds),
    args.subjectClub === undefined ? undefined : eq(t.subjectClub, args.subjectClub),
  ]
  return db
    .select()
    .from(t)
    .where(and(...where))
    .orderBy(asc(t.id))
}

/**
 * Active = not closed by the GM, and not aged out (`age_out_at` null or in the future). A
 * resolved storyline stays active until it ages out: it is the recent past a writer may mention.
 */
export async function listMemoryStorylines(
  args: ListMemoryStorylinesArgs,
): Promise<MemoryStoryline[]> {
  if (args.playerIds?.length === 0) return []
  const rows = await listMemoryStorylinesQuery(args)
  return rows.map(storylineFromRow)
}

// ── Offers (the freshness penalty reads these) ───────────────────────────────

export async function recordStorylineOffers(
  rows: { storylineId: number; writer: MemoryWriter; isTest: boolean; at: Date }[],
): Promise<void> {
  if (rows.length === 0) return
  for (const part of chunked(rows)) {
    await db.insert(newsMemoryStorylineOffers).values(
      part.map((r) => ({
        storylineId: r.storylineId,
        writer: r.writer,
        isTest: r.isTest,
        offeredAt: r.at,
      })),
    )
  }
}

/** Offers per storyline in the window, test rows left out. */
export function storylineCoverageSql(now: Date, days: number): SQL {
  return sql`
    select storyline_id, count(*) as offers
    from news_memory_storyline_offers
    where not is_test
      and offered_at > ${now.toISOString()}::timestamptz - make_interval(days => ${days})
      and offered_at <= ${now.toISOString()}::timestamptz
    group by storyline_id`
}

/** How often each storyline was offered to a writer in the last `days` days (default 7). */
export async function storylineCoverage(now: Date, days = 7): Promise<Map<number, number>> {
  const rows = await db.execute<{ storyline_id: string | number; offers: string | number }>(
    storylineCoverageSql(now, days),
  )
  return new Map(rows.map((r) => [Number(r.storyline_id), Number(r.offers)]))
}
