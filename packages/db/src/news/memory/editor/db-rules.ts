// Story editor, the database rules (migrations 0091 and 0099) in code. Pure: no DB, no network.
//
// The item gate and the saves check every row with these functions before the insert, so one bad
// item from the model is dropped with the name of the rule it breaks; it never reaches the
// database and never fails the run. A rule the code cannot see (a foreign key) is caught at the
// insert: `isRowRuleError` tells a row's fault (SQLSTATE class 22 or 23) from a database outage.
//
// `describeError` is the text of a log line: the database error's code, constraint, table and
// column, and its message with every quoted value masked. Never the SQL or its parameters (a
// Drizzle error message holds both, and the parameters hold members' chat text).
//
// The lists and limits equal the CHECKs of the migrations; db-rules.test.ts pins them to the SQL.
import { REPORTER_IDS } from '../../reporters.js'
import {
  DRAFT_ORIGINS,
  DRAFT_STATUSES,
  FO_AUTHOR_IDS,
  MEMORY_EVENT_KINDS,
  MEMORY_SOURCES,
  MEMORY_TRUST,
  type MemoryEventDraft,
  type NewStoryDraft,
} from '../types.js'

/** The CHECK limits of the two tables the editor writes rows to. */
export const DB_RULE_LIMITS = {
  eventSummaryChars: 240,
  draftBodyChars: 2000,
  draftWhyChars: 300,
} as const

const INT4_MAX = 2_147_483_647
const NIGHT_RE = /^[0-9]{4}-[0-9]{2}-[0-9]{2}$/

const chars = (s: string): number => Array.from(s).length
const isInt4 = (n: unknown): boolean =>
  typeof n === 'number' && Number.isInteger(n) && n >= -INT4_MAX - 1 && n <= INT4_MAX
const isPositiveInt8 = (n: unknown): boolean =>
  typeof n === 'number' && Number.isSafeInteger(n) && n > 0
const validDate = (d: unknown): boolean => d instanceof Date && Number.isFinite(d.getTime())
/** A `date` column value: YYYY-MM-DD and a real day. */
function validDay(s: string): boolean {
  if (!NIGHT_RE.test(s)) return false
  const d = new Date(`${s}T00:00:00Z`)
  return Number.isFinite(d.getTime()) && d.toISOString().slice(0, 10) === s
}
/** Postgres `text` and `jsonb` cannot hold U+0000 (SQLSTATE 22021 / 22P05). */
const hasNul = (s: string): boolean => s.includes('\u0000')

/** A value `jsonb` takes: plain JSON with no NUL in any string or key, no NaN or Infinity. */
function jsonProblem(v: unknown, depth = 0): string | null {
  if (depth > 32) return 'nested too deep'
  if (v === null || typeof v === 'boolean') return null
  if (typeof v === 'string') return hasNul(v) ? 'a NUL character' : null
  if (typeof v === 'number') return Number.isFinite(v) ? null : 'a number that is not finite'
  if (v instanceof Date) return validDate(v) ? null : 'an invalid date'
  if (Array.isArray(v)) {
    for (const x of v) {
      const p = jsonProblem(x === undefined ? null : x, depth + 1)
      if (p !== null) return p
    }
    return null
  }
  if (typeof v === 'object') {
    for (const [k, x] of Object.entries(v as Record<string, unknown>)) {
      if (hasNul(k)) return 'a NUL character'
      if (x === undefined) continue
      const p = jsonProblem(x, depth + 1)
      if (p !== null) return p
    }
    return null
  }
  return `a ${typeof v} value`
}

/**
 * Why `news_memory_events` would refuse this row, as `<constraint or column>: <reason>`; null
 * when every rule passes. The foreign keys (`match_id`, `game_title_id`) are checked only for
 * shape here; `insertEditorMemoryEvents` catches a missing row at the insert.
 */
export function memoryEventRuleProblem(d: MemoryEventDraft): string | null {
  if (typeof d.dedupeKey !== 'string' || d.dedupeKey === '' || hasNul(d.dedupeKey)) {
    return 'dedupe_key: empty or not text'
  }
  if (!(MEMORY_EVENT_KINDS as readonly unknown[]).includes(d.kind)) {
    return 'news_memory_events_kind_check: unknown kind'
  }
  if (!(MEMORY_SOURCES as readonly unknown[]).includes(d.source)) {
    return 'news_memory_events_source_check: unknown source'
  }
  if (!(MEMORY_TRUST as readonly unknown[]).includes(d.trust)) {
    return 'news_memory_events_trust_check: unknown trust'
  }
  if (!validDate(d.occurredAt)) return 'occurred_at: not a valid time'
  if (d.night !== null && (typeof d.night !== 'string' || !validDay(d.night))) {
    return 'night: not a YYYY-MM-DD day'
  }
  if (d.matchId !== null && !isPositiveInt8(d.matchId)) return 'match_id: not a row id'
  if (d.gameTitleId !== null && !(isInt4(d.gameTitleId) && d.gameTitleId > 0)) {
    return 'game_title_id: not a row id'
  }
  if (!Array.isArray(d.subjectPlayerIds) || !d.subjectPlayerIds.every(isInt4)) {
    return 'subject_player_ids: not a list of integers'
  }
  if (typeof d.subjectClub !== 'boolean') return 'subject_club: not true or false'
  if (
    d.subjectReporter !== null &&
    !(REPORTER_IDS as readonly unknown[]).includes(d.subjectReporter)
  ) {
    return 'news_memory_events_reporter_check: unknown reporter'
  }
  if (d.subjectPlayerIds.length === 0 && !d.subjectClub && d.subjectReporter === null) {
    return 'news_memory_events_subject_check: no player, club or reporter subject'
  }
  if (typeof d.summary !== 'string') return 'news_memory_events_summary_check: not text'
  const n = chars(d.summary)
  if (n < 1 || n > DB_RULE_LIMITS.eventSummaryChars) {
    return `news_memory_events_summary_check: ${String(n)} characters (1 to ${String(DB_RULE_LIMITS.eventSummaryChars)})`
  }
  if (hasNul(d.summary)) return 'summary: a NUL character'
  const data: unknown = d.data // the type says an object; a model answer can say anything
  if (typeof data !== 'object' || data === null || Array.isArray(data)) {
    return 'data: not an object'
  }
  const dp = jsonProblem(data)
  if (dp !== null) return `data: ${dp}`
  if (!Number.isInteger(d.importance) || d.importance < 1 || d.importance > 5) {
    return 'news_memory_events_importance_check: not 1 to 5'
  }
  if (d.expiresAt !== null && !validDate(d.expiresAt)) return 'expires_at: not a valid time'
  return null
}

/** Why `news_story_drafts` would refuse this row; null when every rule passes. */
export function storyDraftRuleProblem(d: NewStoryDraft): string | null {
  if (typeof d.night !== 'string' || !NIGHT_RE.test(d.night)) {
    return 'news_story_drafts_night_check: not YYYY-MM-DD'
  }
  if (!(DRAFT_ORIGINS as readonly unknown[]).includes(d.origin)) {
    return 'news_story_drafts_origin_check: unknown origin'
  }
  if (!(DRAFT_STATUSES as readonly unknown[]).includes(d.status)) {
    return 'news_story_drafts_status_check: unknown status'
  }
  const a = d.author as { kind?: unknown; id?: unknown } | null
  const authorOk =
    (a?.kind === 'reporter' && (REPORTER_IDS as readonly unknown[]).includes(a.id)) ||
    (a?.kind === 'fo' && (FO_AUTHOR_IDS as readonly unknown[]).includes(a.id))
  if (!authorOk) return 'news_story_drafts_author_check: unknown author'
  if (typeof d.body !== 'string') return 'news_story_drafts_body_check: not text'
  const body = chars(d.body)
  if (body < 1 || body > DB_RULE_LIMITS.draftBodyChars) {
    return `news_story_drafts_body_check: ${String(body)} characters (1 to ${String(DB_RULE_LIMITS.draftBodyChars)})`
  }
  if (typeof d.why !== 'string') return 'news_story_drafts_why_check: not text'
  const why = chars(d.why)
  if (why > DB_RULE_LIMITS.draftWhyChars) {
    return `news_story_drafts_why_check: ${String(why)} characters (at most ${String(DB_RULE_LIMITS.draftWhyChars)})`
  }
  for (const [col, v] of [
    ['body', d.body],
    ['why', d.why],
    ['reply_to_message_id', d.replyToMessageId],
    ['group_key', d.groupKey],
  ] as const) {
    if (v !== null && (typeof v !== 'string' || hasNul(v))) return `${col}: not text or a NUL`
  }
  if (d.factToSave !== null) {
    const p = memoryEventRuleProblem(d.factToSave)
    if (p !== null) return `fact_to_save: ${p}`
  }
  return null
}

// ── Database errors ──────────────────────────────────────────────────────────

/** The fields of a Postgres error that hold no row data (never `detail`: it has the row). */
export interface DbErrorInfo {
  code: string
  constraint: string | null
  table: string | null
  column: string | null
  /** The server's message, every quoted value masked (identifiers of this error are kept). */
  message: string
}

const str = (v: unknown): string | null => (typeof v === 'string' && v !== '' ? v : null)

/**
 * The Postgres error in `err` or its `cause` chain (a Drizzle query error wraps it), in the
 * postgres-js shape (`constraint_name`) or the pg / PGlite shape (`constraint`); null when there
 * is none (a network error, a bug).
 */
export function dbErrorOf(err: unknown): DbErrorInfo | null {
  let e: unknown = err
  for (let i = 0; i < 5 && e !== null && typeof e === 'object'; i++) {
    const o = e as Record<string, unknown>
    const code = str(o['code'])
    // a SQLSTATE (class + 3), never a Node code such as EPIPE or ECONNREFUSED
    if (code !== null && /^([0-9][0-9A-Z]|HV|P0|XX|F0)[0-9A-Z]{3}$/.test(code)) {
      const constraint = str(o['constraint_name']) ?? str(o['constraint'])
      const table = str(o['table_name']) ?? str(o['table'])
      const column = str(o['column_name']) ?? str(o['column'])
      const keep = new Set([constraint, table, column].filter((x): x is string => x !== null))
      const raw = typeof o['message'] === 'string' ? o['message'] : ''
      // a quoted part is an identifier of this error, or a value (masked)
      const message = (raw.split('\n')[0] ?? '')
        .replace(/"([^"]*)"/g, (_m, inner: string) => (keep.has(inner) ? `"${inner}"` : '"…"'))
        .replace(/'[^']*'/g, "'…'")
      return {
        code,
        constraint,
        table,
        column,
        message: Array.from(message).slice(0, 200).join(''),
      }
    }
    e = o['cause']
  }
  return null
}

/**
 * The row broke a rule (SQLSTATE class 23: a CHECK, a foreign key, NOT NULL, unique) or held a
 * value the column cannot take (class 22: too long, a NUL, bad JSON, out of range). Anything else
 * (no Postgres error, a lost connection, a timeout) is an outage.
 */
export function isRowRuleError(err: unknown): boolean {
  const info = dbErrorOf(err)
  return info !== null && (info.code.startsWith('23') || info.code.startsWith('22'))
}

/** The rule a refused row broke, short: the constraint, else the column, else the code. */
export function dbRuleName(err: unknown): string {
  const info = dbErrorOf(err)
  if (info === null) return 'database error'
  return (
    info.constraint ?? (info.column === null ? `SQLSTATE ${info.code}` : `column ${info.column}`)
  )
}

/**
 * An error as one safe log text (at most 240 characters): a database error with its code,
 * constraint, table and column and its masked message; a Drizzle query error without one says
 * only that the query failed and its cause's kind; any other error its message. Never SQL text
 * or parameters.
 */
export function describeError(err: unknown): string {
  const info = dbErrorOf(err)
  const cut = (s: string): string =>
    Array.from(s.replace(/\s+/g, ' ').trim()).slice(0, 240).join('')
  if (info !== null) {
    const where = [
      info.constraint === null ? null : `constraint ${info.constraint}`,
      info.table === null ? null : `table ${info.table}`,
      info.column === null ? null : `column ${info.column}`,
    ].filter((x): x is string => x !== null)
    return cut(
      `database error ${info.code}${where.length === 0 ? '' : ` (${where.join(', ')})`}: ${info.message}`,
    )
  }
  const o = (err ?? {}) as Record<string, unknown>
  // a Drizzle query error: its message is "Failed query: <sql> params: <values>"
  const text = typeof o['message'] === 'string' ? o['message'] : ''
  if (typeof o['query'] === 'string' || text.startsWith('Failed query:')) {
    const cause = o['cause'] as Record<string, unknown> | undefined
    const kind = str(cause?.['code']) ?? str(cause?.['name']) ?? 'unknown cause'
    return cut(`database query failed (${kind})`)
  }
  return cut(err instanceof Error ? err.message : String(err))
}
