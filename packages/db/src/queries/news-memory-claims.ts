import { sql, type SQL } from 'drizzle-orm'
import { db } from '../client.js'
import {
  MEMORY_LIMITS,
  type ClaimEvidence,
  type ClaimGame,
  type ClaimSourceKind,
  type ClaimTrustUpdate,
  type MemoryEvent,
} from '../news/memory/index.js'
import type { ReporterId } from '../news/reporters.js'
import { activeTitleSql } from './news-memory-sources.js'
import { listMemoryEvents } from './news-memory.js'

// Bot memory, rollout step 2 (migration 0092): the database side of claims. Reads: the two claim
// switches, the open claims, the game evidence that checks them, and the press answers still to
// mine. Writes: the trust update of a check (never a GM decision) and the per-answer run marker.
// A counted game is `result <> 'DNF'`, the same rule as `news-memory-sources.ts`. Every
// correlated reference below is qualified with a table alias.

const iso = (d: Date): string => d.toISOString()
const num = (v: string | number): number => Number(v)

// ── The two claim switches ───────────────────────────────────────────────────

export function claimSwitchesSql(): SQL {
  return sql`select claims_extract, claims_to_writers from news_memory_settings where id = 1`
}

/** Both false on a missing column (migration 0092 not applied), a missing row or any read error. */
export async function getClaimSwitches(): Promise<{ extract: boolean; toWriters: boolean }> {
  try {
    const rows = await db.execute<{ claims_extract: boolean; claims_to_writers: boolean }>(
      claimSwitchesSql(),
    )
    const row = rows[0]
    return { extract: row?.claims_extract === true, toWriters: row?.claims_to_writers === true }
  } catch {
    return { extract: false, toWriters: false }
  }
}

// ── Open claims ──────────────────────────────────────────────────────────────

/**
 * Claims the check may still change: kind `claim`, trust `claim` or `contradicted`, not expired,
 * newest first. A GM `confirmed` or `rejected` claim is not listed, so it is never re-checked.
 */
export async function loadOpenClaims(now: Date, limit = 500): Promise<MemoryEvent[]> {
  return listMemoryEvents({ kinds: ['claim'], trust: ['claim', 'contradicted'], now, limit })
}

// ── Claims a player already has ──────────────────────────────────────────────

export interface ClaimStatementRow {
  playerId: number
  statement: string
}

/**
 * The statement of every claim event (any trust, so a GM `rejected` claim counts too) of the given
 * players that has not expired. The caller compares texts; nothing is normalized here.
 */
export function listClaimStatementsSql(playerIds: readonly number[], now: Date): SQL {
  const ids = sql.join(
    playerIds.map((id) => sql`${id}::int`),
    sql`, `,
  )
  return sql`
    select s.player_id, e.data->>'statement' as statement
    from news_memory_events e
    cross join lateral unnest(e.subject_player_ids) as s(player_id)
    where e.kind = 'claim'
      and s.player_id = any(array[${ids}]::int[])
      and (e.expires_at is null or e.expires_at > ${iso(now)}::timestamptz)
      and e.data->>'statement' is not null
    order by e.id`
}

/** Read only. An empty list does not touch the database. */
export async function listClaimStatements(
  playerIds: readonly number[],
  now: Date,
): Promise<ClaimStatementRow[]> {
  if (playerIds.length === 0) return []
  const rows = await db.execute<{ player_id: number | string; statement: string }>(
    listClaimStatementsSql(playerIds, now),
  )
  return rows.map((r) => ({ playerId: num(r.player_id), statement: r.statement }))
}

// ── Evidence ─────────────────────────────────────────────────────────────────

export interface ClaimEvidenceInput {
  id: number
  playerId: number
  claimAt: Date
}

/** `(values ...) as c(claim_id, player_id, claim_at)`: one row per claim, so one query serves all. */
function claimValuesSql(claims: readonly ClaimEvidenceInput[]): SQL {
  const rows = claims.map(
    (c) => sql`(${c.id}::bigint, ${c.playerId}::int, ${iso(c.claimAt)}::timestamptz)`,
  )
  return sql`(values ${sql.join(rows, sql`, `)}) as c(claim_id, player_id, claim_at)`
}

/**
 * Games of each claim's speaker in the active title, from `availability days` before the claim
 * time to now, oldest first. The pure split into before and after is `buildClaimEvidence`.
 */
export function claimGamesSql(claims: readonly ClaimEvidenceInput[], days: number): SQL {
  return sql`
    select c.claim_id, m.id as match_id, m.played_at, s.position
    from ${claimValuesSql(claims)}
    join player_match_stats s on s.player_id = c.player_id
    join matches m on m.id = s.match_id
    where m.game_title_id = (${activeTitleSql()})
      and m.result <> 'DNF'
      and m.played_at >= c.claim_at - make_interval(days => ${days}::int)
    order by c.claim_id, m.played_at, m.id`
}

/** Goals and assists of each claim's speaker over counted active-title games up to the claim time. */
export function claimTotalsSql(claims: readonly ClaimEvidenceInput[]): SQL {
  return sql`
    select c.claim_id, count(*) as games,
      coalesce(sum(s.goals), 0) as goals, coalesce(sum(s.assists), 0) as assists
    from ${claimValuesSql(claims)}
    join player_match_stats s on s.player_id = c.player_id
    join matches m on m.id = s.match_id
    where m.game_title_id = (${activeTitleSql()})
      and m.result <> 'DNF'
      and m.played_at <= c.claim_at
    group by c.claim_id`
}

export type ClaimGameRow = {
  claim_id: number | string
  match_id: number | string
  played_at: Date | string
  position: string | null
}

export type ClaimTotalsRow = {
  claim_id: number | string
  games: number | string
  goals: number | string
  assists: number | string
}

const DAY_MS = 24 * 60 * 60 * 1000

/**
 * Pure: raw rows to one `ClaimEvidence` per claim. A game at or after the claim time is "after"
 * (a game exactly at `claimAt` is after); a game in the `windowDays` before it is "before";
 * anything older is ignored. Both lists are oldest first. A claim with no games gets empty lists,
 * and `totals` is null when the speaker had no counted game up to the claim time.
 */
export function buildClaimEvidence(
  claims: readonly ClaimEvidenceInput[],
  gameRows: readonly ClaimGameRow[],
  totalRows: readonly ClaimTotalsRow[],
  windowDays: number = MEMORY_LIMITS.claimAvailabilityDays,
): Map<number, ClaimEvidence> {
  const out = new Map<number, ClaimEvidence>()
  for (const c of claims) out.set(c.id, { gamesAfter: [], gamesBefore: [], totals: null })
  const claimAt = new Map(claims.map((c) => [c.id, c.claimAt.getTime()]))

  for (const r of gameRows) {
    const id = num(r.claim_id)
    const ev = out.get(id)
    const at = claimAt.get(id)
    if (ev === undefined || at === undefined) continue
    const game: ClaimGame = {
      matchId: num(r.match_id),
      playedAt: new Date(r.played_at),
      position: r.position,
    }
    const t = game.playedAt.getTime()
    if (t >= at) ev.gamesAfter.push(game)
    else if (t >= at - windowDays * DAY_MS) ev.gamesBefore.push(game)
  }
  const byTime = (a: ClaimGame, b: ClaimGame): number =>
    a.playedAt.getTime() - b.playedAt.getTime() || a.matchId - b.matchId
  for (const ev of out.values()) {
    ev.gamesAfter.sort(byTime)
    ev.gamesBefore.sort(byTime)
  }

  for (const r of totalRows) {
    const ev = out.get(num(r.claim_id))
    if (ev === undefined || num(r.games) === 0) continue
    const goals = num(r.goals)
    const assists = num(r.assists)
    ev.totals = { goals, assists, points: goals + assists }
  }
  return out
}

/**
 * Evidence for a batch of claims: two queries in all (games, totals), not one per claim. Active
 * title only; counted games only. An empty list does not touch the database.
 */
export async function loadClaimEvidence(
  claims: ReadonlyArray<ClaimEvidenceInput>,
): Promise<Map<number, ClaimEvidence>> {
  if (claims.length === 0) return new Map()
  const days = MEMORY_LIMITS.claimAvailabilityDays
  const games = await db.execute<ClaimGameRow>(claimGamesSql(claims, days))
  const totals = await db.execute<ClaimTotalsRow>(claimTotalsSql(claims))
  return buildClaimEvidence(claims, [...games], [...totals], days)
}

// ── Check writes ─────────────────────────────────────────────────────────────

/**
 * One check result. The guard `kind = 'claim' and trust in ('claim', 'contradicted')` means a GM
 * `confirmed` or `rejected` row is never touched, even if it was decided after the pass read it.
 */
export function applyClaimChecksSql(u: ClaimTrustUpdate): SQL {
  return sql`
    update news_memory_events
    set trust = ${u.trust}, data = data || ${JSON.stringify(u.patch)}::jsonb
    where id = ${u.id} and kind = 'claim' and trust in ('claim', 'contradicted')
    returning id`
}

/** Applies the updates in one transaction. Returns the rows changed. Empty list: no database call. */
export async function applyClaimChecks(updates: ClaimTrustUpdate[]): Promise<number> {
  if (updates.length === 0) return 0
  return db.transaction(async (tx) => {
    let changed = 0
    for (const u of updates) {
      const rows = await tx.execute<{ id: number | string }>(applyClaimChecksSql(u))
      changed += rows.length
    }
    return changed
  })
}

// ── Answers to mine ──────────────────────────────────────────────────────────

export interface ClaimAnswerRow {
  source: 'scrum' | 'interview'
  answerId: number
  playerId: number
  night: string
  at: Date
  reporter: ReporterId | null
  question: string
  answer: string
}

/** A marker that ends the retries: done, skipped, or failed too often. */
function minedSql(source: 'scrum' | 'interview', answerIdColumn: SQL): SQL {
  return sql`exists (
    select 1 from news_memory_claim_runs r
    where r.source = ${source} and r.answer_id = ${answerIdColumn}
      and (r.status in ('done', 'skipped')
        or (r.status = 'failed' and r.attempts >= ${MEMORY_LIMITS.claimRunMaxAttempts}::int))
  )`
}

/**
 * Usable, non-test scrum and interview answers of a known player that have no final run marker,
 * oldest first. `since` (when set) keeps only answers created at or after it.
 */
export function listAnswersToMineSql(args: { since: Date | null; limit: number }): SQL {
  const since = (col: string): SQL =>
    args.since === null ? sql`` : sql`and ${sql.raw(col)} >= ${iso(args.since)}::timestamptz`
  return sql`
    select * from (
      select 'scrum'::text as source, a.id as answer_id, a.player_id, a.night::text as night,
        a.created_at as at, a.reporter, a.question, a.answer
      from news_scrum_answers a
      where a.usability = 'usable' and a.is_test = false and a.player_id is not null
        ${since('a.created_at')}
        and not ${minedSql('scrum', sql`a.id`)}
      union all
      select 'interview'::text as source, a.id as answer_id, a.player_id, i.night::text as night,
        a.created_at as at, a.reporter, a.question, a.answer
      from news_interview_answers a
      join news_interviews i on i.id = a.interview_id
      where a.usability = 'usable' and a.is_test = false and a.player_id is not null
        ${since('a.created_at')}
        and not ${minedSql('interview', sql`a.id`)}
    ) mined
    order by mined.at, mined.source, mined.answer_id
    limit ${args.limit}`
}

type ClaimAnswerSqlRow = {
  source: 'scrum' | 'interview'
  answer_id: number | string
  player_id: number | string
  night: string
  at: Date | string
  reporter: ReporterId | null
  question: string
  answer: string
}

export async function listAnswersToMine(args: {
  since: Date | null
  limit: number
}): Promise<ClaimAnswerRow[]> {
  if (args.limit <= 0) return []
  const rows = await db.execute<ClaimAnswerSqlRow>(listAnswersToMineSql(args))
  return rows.map((r) => ({
    source: r.source,
    answerId: num(r.answer_id),
    playerId: num(r.player_id),
    night: r.night,
    at: new Date(r.at),
    reporter: r.reporter,
    question: r.question,
    answer: r.answer,
  }))
}

// ── Run markers ──────────────────────────────────────────────────────────────

const runCol = (column: string): SQL =>
  sql`${sql.identifier('news_memory_claim_runs')}.${sql.identifier(column)}`

/**
 * Upsert on (source, answer_id). A `done` or `skipped` row is final: the CASE keeps every column
 * as it is, so a late `failed` can never undo it. Otherwise the new status wins, and `failed`
 * adds 1 to `attempts` (the first insert starts at 1).
 */
export function markClaimRunSql(a: {
  source: ClaimSourceKind
  answerId: number
  status: 'done' | 'skipped' | 'failed'
  claims: number
}): SQL {
  const final = sql`${runCol('status')} in ('done', 'skipped')`
  return sql`
    insert into news_memory_claim_runs (source, answer_id, status, attempts, claims)
    values (${a.source}, ${a.answerId}, ${a.status}, 1, ${a.claims})
    on conflict (source, answer_id) do update set
      status = case when ${final} then ${runCol('status')} else excluded.status end,
      attempts = case when ${final} then ${runCol('attempts')}
        when excluded.status = 'failed' then ${runCol('attempts')} + 1
        else ${runCol('attempts')} end,
      claims = case when ${final} then ${runCol('claims')} else excluded.claims end,
      updated_at = case when ${final} then ${runCol('updated_at')} else now() end`
}

export async function markClaimRun(a: {
  source: ClaimSourceKind
  answerId: number
  status: 'done' | 'skipped' | 'failed'
  claims: number
}): Promise<void> {
  await db.execute(markClaimRunSql(a))
}
