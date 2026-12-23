/**
 * Story editor storage (plan Task 1, migration 0099): the SQL text of the reads and writes, pinned
 * with `.toSQL()`, the flow of the writes against a scripted fake connection, and the agreement of
 * the Drizzle tables and the vocabulary with the hand-written SQL. DB-free: the PGlite script of
 * the task runs the SQL itself. `../news-story-editor.js` reaches the db client, which throws at
 * import time without DATABASE_URL; postgres.js connects lazily, so a closed-port placeholder is set.
 *
 * Run (this file is NOT run by `pnpm --filter @eanhl/db test`: its glob misses `queries/__tests__`):
 *   pnpm --filter @eanhl/db build && \
 *   node --test packages/db/dist/queries/__tests__/news-story-editor.test.js
 */

import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { getTableConfig, PgDialect } from 'drizzle-orm/pg-core'
import type { SQL } from 'drizzle-orm'
import type { StoryEditorDb } from '../news-story-editor.js'

process.env.DATABASE_URL = 'postgresql://story-editor-test:unused@127.0.0.1:1/unused'

const q = await import('../news-story-editor.js')
const { db } = await import('../../client.js')
const schema = await import('../../schema/index.js')
const types = await import('../../news/memory/types.js')

const flat = (s: string) => s.replace(/\s+/g, ' ').trim()
const sqlOf = (b: { toSQL(): { sql: string; params: unknown[] } }) => {
  const r = b.toSQL()
  return { text: flat(r.sql), params: r.params }
}
const dialect = new PgDialect()
const render = (s: SQL) => {
  const r = dialect.sqlToQuery(s)
  return { text: flat(r.sql), params: r.params }
}

// ─── A scripted fake connection ──────────────────────────────────────────────

interface Call {
  method: string
  args: unknown[]
}

/**
 * Every method call is recorded and returns the same chain; each `await` of the chain takes the
 * next scripted result. `transaction(fn)` runs `fn` with the same chain.
 */
function fakeConn(results: unknown[][]): { conn: StoryEditorDb; calls: Call[] } {
  const calls: Call[] = []
  let next = 0
  const chain: unknown = new Proxy(function () {}, {
    get(_t, prop) {
      if (prop === 'then') {
        const r = results[next++] ?? []
        return (ok: (v: unknown) => unknown, bad: (e: unknown) => unknown) =>
          Promise.resolve(r).then(ok, bad)
      }
      if (prop === 'transaction') {
        return async (fn: (tx: unknown) => Promise<unknown>) => {
          calls.push({ method: 'transaction', args: [] })
          return fn(chain)
        }
      }
      return (...args: unknown[]) => {
        calls.push({ method: String(prop), args })
        return chain
      }
    },
  })
  return { conn: chain as StoryEditorDb, calls }
}

/** A connection that fails on any use: a guard that ran after the first write would show here. */
function untouchable(): { conn: StoryEditorDb; calls: string[] } {
  const calls: string[] = []
  const conn = new Proxy({} as StoryEditorDb, {
    get(_t, prop) {
      calls.push(String(prop))
      return () => {
        throw new Error(`used ${String(prop)}`)
      }
    },
  })
  return { conn, calls }
}

// ─── Drafts ──────────────────────────────────────────────────────────────────

void test('setDraftStatus moves only from the given states', async () => {
  const { text, params } = sqlOf(
    q.setDraftStatusQuery(db, 5, ['queued', 'waiting'], 'approved', { dmMessageId: '111' }),
  )
  assert.ok(text.startsWith('update "news_story_drafts" set'))
  assert.ok(text.includes('"status" = $'))
  assert.ok(text.includes('"dm_message_id" = $'))
  assert.ok(!text.includes('"posted_message_id" = $'), 'no extra = no change to that column')
  assert.ok(text.includes('"news_story_drafts"."id" = $'))
  assert.ok(text.includes('"news_story_drafts"."status" in ($'), 'the from states are in the where')
  assert.ok(text.includes('returning "id"'))
  for (const p of ['approved', '111', 5, 'queued', 'waiting'])
    assert.ok(params.includes(p), String(p))

  const none = fakeConn([[]])
  assert.equal(await q.setDraftStatus(5, ['queued'], 'posted', {}, none.conn), false)
  const one = fakeConn([[{ id: 5 }]])
  assert.equal(
    await q.setDraftStatus(5, ['queued'], 'posted', { postedMessageId: '9' }, one.conn),
    true,
  )
  const set = one.calls.find((c) => c.method === 'set')
  assert.ok(set !== undefined)
  const values = set.args[0] as Record<string, unknown>
  assert.equal(values['status'], 'posted')
  assert.equal(values['postedMessageId'], '9')
  assert.ok(!('dmMessageId' in values))

  const empty = untouchable()
  assert.equal(await q.setDraftStatus(5, [], 'posted', {}, empty.conn), false)
  assert.deepEqual(empty.calls, [], 'an empty from list never touches the database')
})

void test('countAutoPosted counts a welcome group once', async () => {
  const { text, params } = sqlOf(q.countAutoPostedQuery(db, '2026-12-22'))
  // A welcome = Ray's line + one reporter wire share a group key: they count as one post.
  assert.ok(
    text.includes(
      'count(distinct coalesce("news_story_drafts"."group_key", "news_story_drafts"."id"::text))',
    ),
    text,
  )
  assert.ok(text.includes('"news_story_drafts"."night" = $'))
  assert.ok(text.includes('"news_story_drafts"."origin" = $'))
  assert.ok(text.includes('"news_story_drafts"."status" = $'))
  assert.deepEqual(params, ['2026-12-22', 'auto', 'posted'])
  const fake = fakeConn([[{ n: '2' }]])
  assert.equal(await q.countAutoPosted('2026-12-22', fake.conn), 2)
  const nothing = fakeConn([[]])
  assert.equal(await q.countAutoPosted('2026-12-22', nothing.conn), 0)
})

void test('insertDrafts maps the author and checks the text before any write', async () => {
  const base = {
    night: '2026-12-22',
    origin: 'auto' as const,
    status: 'queued' as const,
    author: { kind: 'reporter' as const, id: 'barlow' as const },
    body: 'Stick played six games on a one-game ban.',
    replyToMessageId: null,
    groupKey: null,
    factToSave: null,
    why: 'played while suspended',
  }
  const fake = fakeConn([[{ id: 3 }, { id: 4 }]])
  const ids = await q.insertDrafts(
    [base, { ...base, author: { kind: 'fo', id: 'ray' }, groupKey: 'welcome:9' }],
    fake.conn,
  )
  assert.deepEqual(ids, [3, 4])
  const values = fake.calls.find((c) => c.method === 'values')?.args[0] as Record<string, unknown>[]
  assert.equal(values[0]?.['authorKind'], 'reporter')
  assert.equal(values[0]?.['authorId'], 'barlow')
  assert.equal(values[1]?.['authorKind'], 'fo')
  assert.equal(values[1]?.['authorId'], 'ray')
  assert.equal(values[1]?.['groupKey'], 'welcome:9')

  const empty = untouchable()
  assert.deepEqual(await q.insertDrafts([], empty.conn), [])
  for (const bad of [
    { ...base, body: '' },
    { ...base, body: 'x'.repeat(2001) },
    { ...base, why: 'x'.repeat(301) },
    { ...base, night: '12/22/2026' },
  ]) {
    await assert.rejects(q.insertDrafts([base, bad], empty.conn), /story drafts/)
  }
  assert.deepEqual(empty.calls, [], 'nothing touched the connection')
})

void test('listDrafts: the statuses, and the author kind and night when given', async () => {
  const { text, params } = sqlOf(
    q.listDraftsQuery(db, { statuses: ['waiting'], authorKind: 'fo', night: '2026-12-22' }),
  )
  assert.ok(text.includes('"news_story_drafts"."status" in ($'))
  assert.ok(text.includes('"news_story_drafts"."author_kind" = $'))
  assert.ok(text.includes('"news_story_drafts"."night" = $'))
  assert.ok(
    text.endsWith('order by "news_story_drafts"."created_at" asc, "news_story_drafts"."id" asc'),
  )
  assert.deepEqual(params, ['waiting', 'fo', '2026-12-22'])
  const plain = sqlOf(q.listDraftsQuery(db, { statuses: ['queued', 'waiting'] })).text
  assert.ok(!plain.includes('author_kind" = $') && !plain.includes('"night" = $'))

  const at = new Date('2026-12-23T03:00:00Z')
  const fake = fakeConn([
    [
      {
        id: '7',
        night: '2026-12-22',
        origin: 'cook',
        status: 'waiting',
        authorKind: 'fo',
        authorId: 'ray',
        body: 'b',
        replyToMessageId: null,
        groupKey: null,
        factToSave: null,
        why: 'w',
        dmMessageId: '5',
        postedMessageId: null,
        createdAt: at,
      },
    ],
  ])
  const [d] = await q.listDrafts({ statuses: ['waiting'] }, fake.conn)
  assert.deepEqual(d, {
    id: 7,
    night: '2026-12-22',
    origin: 'cook',
    status: 'waiting',
    author: { kind: 'fo', id: 'ray' },
    body: 'b',
    replyToMessageId: null,
    groupKey: null,
    factToSave: null,
    why: 'w',
    dmMessageId: '5',
    postedMessageId: null,
    createdAt: at,
  })
  const none = untouchable()
  assert.deepEqual(await q.listDrafts({ statuses: [] }, none.conn), [])
  assert.deepEqual(none.calls, [])
})

void test('listPostedMessageIds: posted rows with a message id in the last N days', async () => {
  const { text, params } = sqlOf(q.listPostedMessageIdsQuery(db, 7))
  assert.ok(text.includes('"news_story_drafts"."status" = $'))
  assert.ok(text.includes('"news_story_drafts"."posted_message_id" is not null'))
  assert.ok(text.includes('"news_story_drafts"."updated_at" >= now() - make_interval(days => $'))
  assert.deepEqual(params, ['posted', 7])
  const fake = fakeConn([[{ id: '1' }, { id: '2' }, { id: '1' }]])
  assert.deepEqual(await q.listPostedMessageIds(7, fake.conn), new Set(['1', '2']))
  await assert.rejects(q.listPostedMessageIds(-1, untouchable().conn), /sinceDays/)
})

// ─── Undo and the nightly list ───────────────────────────────────────────────

void test('expireMemoryEventWithAudit sets expires_at to now and writes an audit row', async () => {
  const now = new Date('2026-12-23T04:00:00Z')
  const fake = fakeConn([[{ id: 42, kind: 'story_fact' }], []])
  assert.equal(await q.expireMemoryEventWithAudit(42, 'Silky', now, fake.conn), true)
  assert.equal(fake.calls[0]?.method, 'transaction', 'one transaction')
  const update = fake.calls.find((c) => c.method === 'update')
  assert.equal(update?.args[0], schema.newsMemoryEvents)
  const set = fake.calls.find((c) => c.method === 'set')?.args[0] as Record<string, unknown>
  assert.deepEqual(set, { expiresAt: now })
  const where = render(fake.calls.find((c) => c.method === 'where')?.args[0] as SQL)
  assert.ok(where.text.includes('"news_memory_events"."id" = $'))
  assert.ok(where.text.includes('"news_memory_events"."expires_at" is null or'), 'not expired yet')
  assert.ok(where.text.includes('"news_memory_events"."source" = $'), 'editor items only')
  assert.ok(where.params.includes('chel_chat') && where.params.includes('member_joined'))
  const audit = fake.calls.find((c) => c.method === 'execute')
  assert.ok(audit !== undefined, 'an audit row is written')
  const a = render(audit.args[0] as SQL)
  assert.ok(a.text.startsWith('insert into news_press_box_audit'))
  for (const p of ['Silky', 'memory_event_undo', 'event 42', now.toISOString()]) {
    assert.ok(a.params.includes(p), String(p))
  }

  const missing = fakeConn([[]])
  assert.equal(await q.expireMemoryEventWithAudit(42, 'Silky', now, missing.conn), false)
  assert.equal(
    missing.calls.some((c) => c.method === 'execute'),
    false,
    'no audit row when nothing changed',
  )
})

void test('listEditorItems: chat items and the editor kinds of the last N nights', () => {
  const now = new Date('2026-12-23T04:00:00Z') // night 2026-12-22 in Edmonton
  const { text, params } = sqlOf(q.listEditorItemsQuery(db, 7, now))
  assert.ok(text.includes('"news_memory_events"."source" = $'))
  assert.ok(text.includes('"news_memory_events"."kind" in ($'))
  assert.ok(text.includes(`at time zone 'America/Edmonton') - interval '6 hours')::date`))
  assert.ok(text.includes('::date - $'))
  assert.ok(text.includes('order by "news_memory_events"."occurred_at" desc'))
  assert.ok(params.includes('chel_chat'))
  assert.ok(params.includes('member_joined') && params.includes('fact_conflict'))
  assert.ok(params.includes('2026-12-22') && params.includes(7))
})

// ─── Editor state ────────────────────────────────────────────────────────────

void test('getEditorState: defaults without a row, numbers from numeric', async () => {
  assert.deepEqual(await q.getEditorState(fakeConn([[]]).conn), {
    cursorMessageId: null,
    knownMemberIds: [],
    nightKey: null,
    nightSpendUsd: 0,
    linkProposals: [],
  })
  const p = { playerId: 9, discordUserId: '123', discordName: 'faf', at: '2026-12-22T05:00:00Z' }
  const s = await q.getEditorState(
    fakeConn([
      [
        {
          cursorMessageId: '555',
          knownMemberIds: [1, 2],
          nightKey: '2026-12-22',
          nightSpendUsd: '0.1234',
          linkProposals: [p],
        },
      ],
    ]).conn,
  )
  assert.deepEqual(s, {
    cursorMessageId: '555',
    knownMemberIds: [1, 2],
    nightKey: '2026-12-22',
    nightSpendUsd: 0.1234,
    linkProposals: [p],
  })
})

void test('saveEditorState upserts the one row and refuses a bad spend before any write', async () => {
  const state = {
    cursorMessageId: '555',
    knownMemberIds: [1, 2],
    nightKey: '2026-12-22',
    nightSpendUsd: 0.25,
    linkProposals: [],
  }
  const { text } = sqlOf(q.saveEditorStateQuery(db, state))
  assert.ok(text.startsWith('insert into "news_story_editor_state"'))
  assert.ok(text.includes('on conflict ("id") do update set'))
  const fake = fakeConn([[]])
  await q.saveEditorState(state, fake.conn)
  const values = fake.calls.find((c) => c.method === 'values')?.args[0] as Record<string, unknown>
  assert.equal(values['id'], 1)
  assert.equal(values['nightSpendUsd'], '0.2500')
  const none = untouchable()
  for (const bad of [Number.NaN, -1, Number.POSITIVE_INFINITY, 10_000]) {
    await assert.rejects(q.saveEditorState({ ...state, nightSpendUsd: bad }, none.conn), /spend/)
  }
  await assert.rejects(
    q.saveEditorState({ ...state, knownMemberIds: [1.5] }, none.conn),
    /member ids/,
  )
  assert.deepEqual(none.calls, [])
})

// ─── The migration agrees with the code ──────────────────────────────────────

const sqlText = readFileSync(
  new URL('../../../migrations/0099_story_editor.sql', import.meta.url),
  'utf8',
)
const codeOnly = sqlText
  .split('\n')
  .filter((l) => !l.trimStart().startsWith('--'))
  .join('\n')
const list = (values: readonly string[]): string => values.map((v) => `'${v}'`).join(', ')

void test('the kind lists match the migration', () => {
  const added = [
    'story_fact',
    'chat_banter',
    'member_joined',
    'fact_conflict',
    'chel_chat',
    'banter',
    'lore',
    'new_member',
  ]
  for (const v of added) assert.ok(codeOnly.includes(`'${v}'`), `0099 lacks '${v}'`)
  for (const [col, values] of [
    ['kind', types.MEMORY_EVENT_KINDS],
    ['source', types.MEMORY_SOURCES],
    ['trust', types.MEMORY_TRUST],
    ['kind', types.STORYLINE_KINDS],
    ['origin', types.DRAFT_ORIGINS],
    ['status', types.DRAFT_STATUSES],
  ] as const) {
    assert.ok(
      codeOnly.includes(`"${col}" IN (${list(values)})`),
      `0099 lacks "${col}" IN (${list(values)})`,
    )
  }
  for (const v of ['story_fact', 'chat_banter', 'member_joined', 'fact_conflict']) {
    assert.ok((types.MEMORY_EVENT_KINDS as readonly string[]).includes(v), v)
  }
  for (const v of ['lore', 'new_member', 'fact_conflict']) {
    assert.ok((types.STORYLINE_KINDS as readonly string[]).includes(v), v)
  }
  assert.ok((types.MEMORY_SOURCES as readonly string[]).includes('chel_chat'))
  assert.ok((types.MEMORY_TRUST as readonly string[]).includes('banter'))
  assert.ok(codeOnly.includes(list(types.FO_AUTHOR_IDS)), 'front-office author ids')
})

void test('every Drizzle table, check and index of 0099 is in the SQL', () => {
  for (const [name, table] of [
    ['news_story_editor_state', schema.newsStoryEditorState],
    ['news_story_drafts', schema.newsStoryDrafts],
  ] as const) {
    const cfg = getTableConfig(table)
    assert.equal(cfg.name, name)
    assert.match(sqlText, new RegExp(`CREATE TABLE IF NOT EXISTS "${name}"`))
    for (const c of cfg.checks)
      assert.ok(codeOnly.includes(`"${c.name}"`), `SQL lacks check ${c.name}`)
    for (const i of cfg.indexes) {
      const n = i.config.name
      assert.ok(n !== undefined && codeOnly.includes(n), `SQL lacks index ${String(n)}`)
    }
  }
  const idx = getTableConfig(schema.newsStoryDrafts).indexes.map((i) =>
    i.config.columns.map((c) => ('name' in c ? c.name : '')),
  )
  assert.ok(
    idx.some((cols) => cols.join(',') === 'status,night'),
    'index on (status, night)',
  )
  // The widened checks of 0091 keep their names, so the Drizzle names still match.
  for (const name of [
    'news_memory_events_kind_check',
    'news_memory_events_source_check',
    'news_memory_events_trust_check',
    'news_memory_storylines_kind_check',
  ]) {
    assert.ok(codeOnly.includes(`DROP CONSTRAINT IF EXISTS "${name}"`), name)
    assert.ok(codeOnly.includes(`ADD CONSTRAINT "${name}"`), name)
  }
})

void test('0099 form: transaction, lock timeout, apply and rollback; idempotent; destroys nothing', () => {
  assert.match(sqlText, /^BEGIN;$/m)
  assert.match(sqlText, /^SET LOCAL lock_timeout = '5s';$/m)
  assert.match(sqlText, /^COMMIT;$/m)
  assert.match(sqlText, /HOW TO APPLY/)
  assert.match(sqlText, /ROLLBACK/)
  assert.match(sqlText, /DROP TABLE IF EXISTS "news_story_drafts"/)
  assert.match(sqlText, /DROP TABLE IF EXISTS "news_story_editor_state"/)
  for (const m of codeOnly.matchAll(/CREATE (UNIQUE )?(TABLE|INDEX) (IF NOT EXISTS )?/g)) {
    assert.ok(m[3] !== undefined, 'create without IF NOT EXISTS')
  }
  for (const m of codeOnly.matchAll(/ADD CONSTRAINT "(\w+)"/g)) {
    assert.ok(
      codeOnly.includes(`DROP CONSTRAINT IF EXISTS "${m[1]}"`),
      `check ${m[1]} is added without a drop first`,
    )
  }
  assert.doesNotMatch(codeOnly, /\bDELETE\b|\bTRUNCATE\b|DROP TABLE|DROP COLUMN|\bUPDATE\b/i)
  assert.doesNotMatch(codeOnly, /\bGRANT\b/, 'the 0094 default privileges cover new tables')
})
