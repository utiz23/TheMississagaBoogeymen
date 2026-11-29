import { sql, type SQL } from 'drizzle-orm'
import { db } from '../client.js'
import {
  REL_FEUD_HALF_LIFE_ANCHORS,
  REL_HALF_LIFE_DAYS,
  REL_MAX_POINTS,
  REL_REPAIR_ANCHORS,
  type RelLevel,
} from '../news/relationships.js'
import { effectiveLevel, shownPoints } from './press-box.js'
import { refreshReporterOverrides } from './reporter-overrides.js'
import type { NewsReporterId } from '../schema/index.js'

// Reporter relationship queries (T9, migration 0078; T5's feud queries, signed). `addRelationshipPointsSql`
// is pinned by `__tests__/news-relationships.test.ts`. The level is never stored: it is read from the
// faded points, the reporter's lean and range (`news/relationships.ts`).

const DISPLAY_NAME = sql.raw(`coalesce(nullif(btrim(pp.player_name), ''), p.gamertag)`)
const num = (v: string | number): number => Number(v)

/**
 * Rows older than this have faded below every level and are not read (open war at the cap needs about
 * 215 days to fall under the first level, 2026-11-29 decay rule).
 */
const REL_READ_DAYS = 240

/** A straight-line table as a SQL `case` on a numeric expression (the SQL twin of `piecewiseLinear`). */
function pwlSql(x: SQL, anchors: readonly (readonly [number, number])[]): SQL {
  const raw = (n: number): SQL => sql.raw(String(n))
  const parts: SQL[] = []
  let prev: readonly [number, number] | undefined
  for (const [x1, y1] of anchors) {
    if (prev === undefined) {
      parts.push(sql`when ${x} <= ${raw(x1)} then ${raw(y1)}`)
    } else {
      const [x0, y0] = prev
      parts.push(
        sql`when ${x} <= ${raw(x1)} then ${raw(y0)} + (${x} - ${raw(x0)}) * ${raw((y1 - y0) / (x1 - x0))}`,
      )
    }
    prev = [x1, y1]
  }
  return sql`(case ${sql.join(parts, sql` `)} else ${raw(prev === undefined ? 0 : prev[1])} end)`
}

const OLD = sql.raw('news_press_relationships.points')
/** The stored total, capped (the SQL twin of the cap in `decayedPoints`). */
const CAPPED = sql`greatest(-${sql.raw(String(REL_MAX_POINTS))}, least(${sql.raw(String(REL_MAX_POINTS))}, ${OLD}))`
/** Half-life in days of the stored total: favour 7, feud 21 to 60 by depth (`decayHalfLifeDays`). */
const HALF_LIFE = sql`(case when ${CAPPED} < 0 then ${pwlSql(sql`(-${CAPPED})`, REL_FEUD_HALF_LIFE_ANCHORS)} else ${sql.raw(String(REL_HALF_LIFE_DAYS))} end)`

/**
 * Adds the SIGNED `points` to the pair, in one statement. The stored total is faded to `at` first
 * (toward zero; a feud fades slower the deeper it is), a favour step on a feud is cut (`repairFactor`),
 * the new total is capped at +-`REL_MAX_POINTS`, and `last_event_at` moves to `at`. The SQL twin of
 * `addedTotal` in `news/relationships.ts`. Table-qualified columns: the existing row is
 * `news_press_relationships`.
 */
export function addRelationshipPointsSql(args: {
  playerId: number
  reporter: NewsReporterId
  points: number
  at: Date
}): SQL {
  const at = args.at.toISOString()
  // The stored total faded to `at` (the bound `at` is repeated where it is used).
  const faded = sql`(${CAPPED} * power(0.5::numeric,
    greatest(0, extract(epoch from (${at}::timestamptz - news_press_relationships.last_event_at)))::numeric
      / (${HALF_LIFE}::numeric * 86400)))`
  // A favour step on a feud counts less; every other step counts in full.
  const share =
    args.points > 0
      ? sql`(case when ${faded} < 0 then ${pwlSql(sql`(-${faded})`, REL_REPAIR_ANCHORS)} else 1 end)`
      : sql`1`
  return sql`
    insert into news_press_relationships (player_id, reporter, points, last_event_at, updated_at)
    values (${args.playerId}, ${args.reporter},
      greatest(-${REL_MAX_POINTS}::numeric, least(${REL_MAX_POINTS}::numeric, ${args.points}::numeric)),
      ${at}::timestamptz, ${at}::timestamptz)
    on conflict (player_id, reporter) do update set
      points = greatest(-${REL_MAX_POINTS}::numeric, least(${REL_MAX_POINTS}::numeric,
        ${faded} + ${args.points}::numeric * ${share})),
      last_event_at = ${at}::timestamptz,
      updated_at = ${at}::timestamptz
    where news_press_relationships.frozen = false`
}

/** Adds signed points (a step toward favour is positive, toward feud negative). Nothing for 0. */
export async function addRelationshipPoints(args: {
  playerId: number
  reporter: NewsReporterId
  points: number
  at: Date
}): Promise<void> {
  if (!Number.isFinite(args.points) || args.points === 0) return
  await db.execute(addRelationshipPointsSql(args))
}

/** One pair with its faded signed points and its level now (the reporter's lean and range applied). */
export interface RelationshipRow {
  playerId: number
  name: string
  reporter: NewsReporterId
  /** Faded, signed. */
  points: number
  level: RelLevel
  lastEventAt: Date
}

export function listRelationshipRowsSql(now: Date, playerIds: readonly number[] | null): SQL {
  const only =
    playerIds === null
      ? sql``
      : sql`and f.player_id in (${sql.join(
          playerIds.map((id) => sql`${id}`),
          sql`, `,
        )})`
  return sql`
    select f.player_id, ${DISPLAY_NAME} as name, f.reporter, f.points, f.last_event_at,
      f.frozen, f.override_level, f.override_reason
    from news_press_relationships f
    join players p on p.id = f.player_id
    left join player_profiles pp on pp.player_id = f.player_id
    where (f.last_event_at > ${now.toISOString()}::timestamptz - make_interval(days => ${REL_READ_DAYS})
      or f.frozen or f.override_level is not null)
      ${only}
    order by f.player_id, f.reporter`
}

/**
 * Relationships off neutral right now (for these players, or all when `playerIds` is null), the
 * strongest (largest magnitude) first. An empty `playerIds` is an empty answer.
 */
export async function listRelationships(args: {
  now: Date
  playerIds?: readonly number[] | null
}): Promise<RelationshipRow[]> {
  const ids = args.playerIds ?? null
  if (ids !== null && ids.length === 0) return []
  // The levels use each reporter's disposition, which the admin may have changed (Press Box L4).
  await refreshReporterOverrides()
  const rows = await db.execute<{
    player_id: string | number
    name: string
    reporter: NewsReporterId
    points: string | number
    last_event_at: Date | string
    frozen: boolean
    override_level: RelLevel | null
    override_reason: string | null
  }>(listRelationshipRowsSql(args.now, ids))
  return rows
    .map((r): RelationshipRow => {
      const lastEventAt = new Date(r.last_event_at)
      // Press Box (0080): a frozen pair does not fade; a pinned level is the level the writers see.
      const state = {
        points: num(r.points),
        lastEventAt,
        frozen: r.frozen,
        overrideLevel: r.override_level,
        overrideReason: r.override_reason,
      }
      return {
        playerId: num(r.player_id),
        name: r.name,
        reporter: r.reporter,
        points: shownPoints(state, args.now),
        level: effectiveLevel(state, r.reporter, args.now),
        lastEventAt,
      }
    })
    .filter((r) => r.level !== 'neutral')
    .sort((a, b) => Math.abs(b.points) - Math.abs(a.points))
}

/**
 * True when `threadId` is a press thread: a scrum thread (stored, or the scrum
 * message the thread was started from) or an interview thread. A message in any
 * other thread of the guild is none of the press's business (relationship points from a
 * non-answer message count only here).
 */
export function isPressThreadSql(threadId: string): SQL {
  return sql`
    select (
      exists (select 1 from news_scrums s where s.thread_id = ${threadId} or s.message_id = ${threadId})
      or exists (select 1 from news_interviews i
        where i.thread_id = ${threadId} or i.offer_message_id = ${threadId})
    ) as yes`
}

export async function isPressThread(threadId: string): Promise<boolean> {
  const rows = await db.execute<{ yes: boolean }>(isPressThreadSql(threadId))
  return rows[0]?.yes === true
}
