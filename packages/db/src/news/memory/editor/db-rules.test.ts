import test from 'node:test'
import assert from 'node:assert/strict'
import { readdirSync, readFileSync } from 'node:fs'
import { DrizzleQueryError } from 'drizzle-orm'
import {
  DB_RULE_LIMITS,
  dbErrorOf,
  dbRuleName,
  describeError,
  isRowRuleError,
  memoryEventRuleProblem,
  storyDraftRuleProblem,
} from './db-rules.js'
import type { MemoryEventDraft, NewStoryDraft } from '../types.js'

const AT = new Date('2026-12-22T04:00:00Z')

function event(over: Partial<MemoryEventDraft> = {}): MemoryEventDraft {
  return {
    dedupeKey: 'story:1:7:banter',
    kind: 'chat_banter',
    source: 'chel_chat',
    trust: 'banter',
    occurredAt: AT,
    night: '2026-12-21',
    matchId: null,
    gameTitleId: null,
    subjectPlayerIds: [7],
    subjectClub: false,
    subjectReporter: null,
    summary: 'Invented banter',
    data: { item: 'banter', sources: ['1'] },
    importance: 1,
    expiresAt: null,
    ...over,
  }
}

function draft(over: Partial<NewStoryDraft> = {}): NewStoryDraft {
  return {
    night: '2026-12-21',
    origin: 'auto',
    status: 'logged',
    author: { kind: 'reporter', id: 'barlow' },
    body: 'Invented draft.',
    replyToMessageId: null,
    groupKey: null,
    factToSave: null,
    why: 'test',
    ...over,
  }
}

const bad = (over: Record<string, unknown>) => event(over as Partial<MemoryEventDraft>)

void test('memoryEventRuleProblem: a good row of each subject kind passes', () => {
  assert.equal(memoryEventRuleProblem(event()), null)
  assert.equal(memoryEventRuleProblem(event({ subjectPlayerIds: [], subjectClub: true })), null)
  assert.equal(
    memoryEventRuleProblem(event({ subjectPlayerIds: [], subjectReporter: 'voss' })),
    null,
  )
  assert.equal(memoryEventRuleProblem(event({ summary: 'x'.repeat(240) })), null)
  // 240 code points, more UTF-16 units: char_length counts code points
  assert.equal(memoryEventRuleProblem(event({ summary: '🏒'.repeat(240) })), null)
})

void test('memoryEventRuleProblem: each rule of news_memory_events names its constraint or column', () => {
  const cases: [Record<string, unknown>, RegExp][] = [
    [
      { subjectPlayerIds: [], subjectClub: false, subjectReporter: null },
      /^news_memory_events_subject_check/,
    ],
    [{ kind: 'gossip' }, /^news_memory_events_kind_check/],
    [{ source: 'discord' }, /^news_memory_events_source_check/],
    [{ trust: 'rumour' }, /^news_memory_events_trust_check/],
    [{ subjectReporter: 'nobody' }, /^news_memory_events_reporter_check/],
    [{ summary: '' }, /^news_memory_events_summary_check/],
    [{ summary: 'x'.repeat(241) }, /^news_memory_events_summary_check/],
    [{ summary: 'a\u0000b' }, /NUL/],
    [{ importance: 0 }, /^news_memory_events_importance_check/],
    [{ importance: 6 }, /^news_memory_events_importance_check/],
    [{ importance: 2.5 }, /^news_memory_events_importance_check/],
    [{ dedupeKey: '' }, /^dedupe_key/],
    [{ occurredAt: new Date('nope') }, /^occurred_at/],
    [{ night: '2026-13-40' }, /^night/],
    [{ matchId: -1 }, /^match_id/],
    [{ gameTitleId: 2 ** 31 }, /^game_title_id/],
    [{ subjectPlayerIds: [1.5] }, /^subject_player_ids/],
    [{ subjectPlayerIds: [2 ** 31] }, /^subject_player_ids/],
    [{ data: [] }, /^data/],
    [{ data: { why: 'x\u0000' } }, /^data: a NUL/],
    [{ data: { n: Number.NaN } }, /^data/],
    [{ expiresAt: new Date('nope') }, /^expires_at/],
  ]
  for (const [over, re] of cases) {
    const p = memoryEventRuleProblem(bad(over))
    assert.ok(p !== null && re.test(p), `${JSON.stringify(over)} -> ${String(p)}`)
  }
})

void test('storyDraftRuleProblem: good drafts of every origin and author kind pass; each rule is named', () => {
  assert.equal(storyDraftRuleProblem(draft()), null)
  assert.equal(
    storyDraftRuleProblem(
      draft({ origin: 'tap', status: 'waiting', author: { kind: 'fo', id: 'ray' } }),
    ),
    null,
  )
  assert.equal(storyDraftRuleProblem(draft({ origin: 'cook', factToSave: event() })), null)
  const cases: [Record<string, unknown>, RegExp][] = [
    [{ night: '2026-12-2' }, /^news_story_drafts_night_check/],
    [{ origin: 'push' }, /^news_story_drafts_origin_check/],
    [{ status: 'sent' }, /^news_story_drafts_status_check/],
    [{ author: { kind: 'fo', id: 'barlow' } }, /^news_story_drafts_author_check/],
    [{ author: { kind: 'reporter', id: 'ray' } }, /^news_story_drafts_author_check/],
    [{ body: '' }, /^news_story_drafts_body_check/],
    [{ body: 'x'.repeat(2001) }, /^news_story_drafts_body_check/],
    [{ why: 'x'.repeat(301) }, /^news_story_drafts_why_check/],
    [{ body: 'a\u0000' }, /^body/],
    [{ groupKey: 'g\u0000' }, /^group_key/],
    [
      { factToSave: event({ subjectPlayerIds: [] }) },
      /^fact_to_save: news_memory_events_subject_check/,
    ],
  ]
  for (const [over, re] of cases) {
    const p = storyDraftRuleProblem(draft(over as Partial<NewStoryDraft>))
    assert.ok(p !== null && re.test(p), `${JSON.stringify(over)} -> ${String(p)}`)
  }
})

// The code above mirrors the SQL. If a migration changes a rule, this test fails first.
void test('the mirrored rules are the ones in migrations 0091 and 0099', () => {
  const dir = new URL('../../../../migrations/', import.meta.url)
  const m91 = readFileSync(new URL('0091_news_memory.sql', dir), 'utf8')
  const m99 = readFileSync(new URL('0099_story_editor.sql', dir), 'utf8')
  const has = (sql: string, text: string) => assert.ok(sql.includes(text), text)
  has(
    m91,
    'CHECK (cardinality("subject_player_ids") > 0 OR "subject_club" OR "subject_reporter" IS NOT NULL)',
  )
  has(
    m91,
    `CHECK (char_length("summary") BETWEEN 1 AND ${String(DB_RULE_LIMITS.eventSummaryChars)})`,
  )
  has(m91, 'CHECK ("importance" BETWEEN 1 AND 5)')
  has(m91, '"game_title_id" integer REFERENCES "game_titles"("id")')
  has(m91, '"match_id" bigint REFERENCES "matches"("id") ON DELETE SET NULL')
  has(m99, `CHECK ("night" ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$')`)
  has(m99, `CHECK (char_length("body") BETWEEN 1 AND ${String(DB_RULE_LIMITS.draftBodyChars)})`)
  has(m99, `CHECK (char_length("why") <= ${String(DB_RULE_LIMITS.draftWhyChars)})`)
  has(m99, `"author_kind" = 'fo' AND "author_id" IN ('ray', 'bunk', 'hal', 'dot', 'sully')`)
  for (const name of [
    'news_memory_events_subject_check',
    'news_memory_events_kind_check',
    'news_memory_events_source_check',
    'news_memory_events_trust_check',
    'news_memory_events_reporter_check',
    'news_memory_events_summary_check',
    'news_memory_events_importance_check',
  ]) {
    has(m91, `ADD CONSTRAINT "${name}"`)
  }
  for (const name of [
    'news_story_drafts_night_check',
    'news_story_drafts_origin_check',
    'news_story_drafts_status_check',
    'news_story_drafts_author_check',
    'news_story_drafts_body_check',
    'news_story_drafts_why_check',
  ]) {
    has(m99, `ADD CONSTRAINT "${name}"`)
  }
  // no later migration touches these tables (a new one must update db-rules.ts and this test)
  const later = readdirSync(dir).filter(
    (f) => /^\d{4}_.*\.sql$/.test(f) && Number(f.slice(0, 4)) > 99,
  )
  for (const f of later) {
    const sql = readFileSync(new URL(f, dir), 'utf8')
    assert.doesNotMatch(sql, /news_memory_events|news_story_drafts|news_story_editor_state/, f)
  }
})

/** A postgres-js server error, as the live log had it (the detail holds the row: never logged). */
function pgError(over: Record<string, unknown> = {}) {
  return Object.assign(
    new Error(
      'new row for relation "news_memory_events" violates check constraint "news_memory_events_subject_check"',
    ),
    {
      name: 'PostgresError',
      code: '23514',
      severity: 'ERROR',
      detail: 'Failing row contains (secret chat words)',
      schema_name: 'public',
      table_name: 'news_memory_events',
      constraint_name: 'news_memory_events_subject_check',
      ...over,
    },
  )
}

void test('dbErrorOf and describeError: a wrapped Postgres error gives its code and constraint, never SQL or values', () => {
  const wrapped = new DrizzleQueryError(
    'insert into "news_memory_events" ("id", "dedupe_key") values (default, $1)',
    ['secret chat words'],
    pgError(),
  )
  const info = dbErrorOf(wrapped)
  assert.equal(info?.code, '23514')
  assert.equal(info?.constraint, 'news_memory_events_subject_check')
  assert.equal(info?.table, 'news_memory_events')
  assert.equal(isRowRuleError(wrapped), true)
  assert.equal(dbRuleName(wrapped), 'news_memory_events_subject_check')
  const text = describeError(wrapped)
  assert.match(
    text,
    /^database error 23514 \(constraint news_memory_events_subject_check, table news_memory_events\): new row for relation "news_memory_events" violates check constraint "news_memory_events_subject_check"$/,
  )
  assert.doesNotMatch(text, /secret|insert into|Failed query|params/)
})

void test('describeError masks quoted values in a server message (a value error)', () => {
  const e = pgError({
    message: 'invalid input syntax for type integer: "beev says hi"',
    code: '22P02',
    constraint_name: undefined,
    table_name: undefined,
  })
  const text = describeError(new DrizzleQueryError('select 1', ['beev says hi'], e))
  assert.equal(text, 'database error 22P02: invalid input syntax for type integer: "…"')
  // the pg / PGlite shape (`constraint`, `table`)
  const pglite = Object.assign(
    new Error(
      'insert or update on table "news_memory_events" violates foreign key constraint "news_memory_events_game_title_id_fkey"',
    ),
    {
      code: '23503',
      table: 'news_memory_events',
      constraint: 'news_memory_events_game_title_id_fkey',
      detail: 'Key (game_title_id)=(424242) is not present in table "game_titles".',
    },
  )
  assert.equal(dbRuleName(pglite), 'news_memory_events_game_title_id_fkey')
  assert.match(
    describeError(pglite),
    /violates foreign key constraint "news_memory_events_game_title_id_fkey"/,
  )
  assert.doesNotMatch(describeError(pglite), /424242/)
})

void test('an outage is not a row rule: no Postgres error, a lost connection, a timeout', () => {
  const refused = Object.assign(new Error('connect ECONNREFUSED 127.0.0.1:5433'), {
    code: 'ECONNREFUSED',
  })
  const wrapped = new DrizzleQueryError(
    'insert into "x" values ($1)',
    ['secret chat words'],
    refused,
  )
  assert.equal(isRowRuleError(wrapped), false)
  assert.equal(describeError(wrapped), 'database query failed (ECONNREFUSED)')
  assert.equal(isRowRuleError(Object.assign(new Error('write EPIPE'), { code: 'EPIPE' })), false)
  assert.equal(isRowRuleError(pgError({ code: '57P01' })), false) // admin shutdown
  assert.equal(isRowRuleError(pgError({ code: '57014' })), false) // statement timeout
  assert.equal(isRowRuleError(pgError({ code: '40001' })), false) // serialization
  assert.equal(isRowRuleError(pgError({ code: '22001' })), true) // value too long
  assert.equal(isRowRuleError(pgError({ code: '23505' })), true) // unique
  assert.equal(describeError(new Error('plain')), 'plain')
  assert.ok(describeError(new Error('x'.repeat(500))).length <= 240)
})
