/**
 * Bot memory schema (task memory-step1, plan Task 2, migration 0091): the Drizzle tables and the
 * hand-written SQL must agree. DB-free: reads the SQL text and the table config.
 *
 * Run:
 *   pnpm --filter @eanhl/db build && \
 *   node --test packages/db/dist/queries/__tests__/news-memory-schema.test.js
 */

import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { getTableConfig } from 'drizzle-orm/pg-core'
import {
  newsMemoryClaimRuns,
  newsMemoryEvents,
  newsMemorySettings,
  newsMemoryStorylineOffers,
  newsMemoryStorylines,
} from '../../schema/index.js'
import { PRESS_BOX_AUDIT_KINDS } from '../../schema/news-press-box.js'
import { CLAIM_RUN_STATUSES, CLAIM_SOURCE_KINDS } from '../../news/memory/claim-types.js'
import {
  MEMORY_EVENT_KINDS,
  MEMORY_SOURCES,
  MEMORY_TRUST,
  MEMORY_WRITERS,
  STORYLINE_KINDS,
  STORYLINE_STATUSES,
} from '../../news/memory/types.js'

const sqlText = readFileSync(
  new URL('../../../migrations/0091_news_memory.sql', import.meta.url),
  'utf8',
)
const codeOnly = sqlText
  .split('\n')
  .filter((l) => !l.trimStart().startsWith('--'))
  .join('\n')

const TABLES = [
  ['news_memory_events', newsMemoryEvents],
  ['news_memory_storylines', newsMemoryStorylines],
  ['news_memory_storyline_offers', newsMemoryStorylineOffers],
  ['news_memory_settings', newsMemorySettings],
] as const

const list = (values: readonly string[]): string => values.map((v) => `'${v}'`).join(', ')

void test('every Drizzle table, check and index is in the SQL', () => {
  for (const [name, table] of TABLES) {
    const cfg = getTableConfig(table)
    assert.equal(cfg.name, name)
    assert.match(sqlText, new RegExp(`CREATE TABLE IF NOT EXISTS "${name}"`))
    for (const c of cfg.checks) assert.ok(sqlText.includes(c.name), `SQL lacks check ${c.name}`)
    for (const i of cfg.indexes) {
      const n = i.config.name
      assert.ok(n !== undefined && sqlText.includes(n), `SQL lacks index ${String(n)}`)
    }
  }
})

void test('SQL form: transaction, lock timeout, apply and rollback blocks', () => {
  assert.match(sqlText, /^BEGIN;$/m)
  assert.match(sqlText, /^SET LOCAL lock_timeout = '5s';$/m)
  assert.match(sqlText, /^COMMIT;$/m)
  assert.match(sqlText, /ROLLBACK/)
  assert.match(sqlText, /HOW TO APPLY/)
  assert.match(sqlText, /DROP TABLE IF EXISTS "news_memory_settings"/)
})

void test('SQL is idempotent and destroys nothing', () => {
  for (const m of codeOnly.matchAll(/CREATE (UNIQUE )?(TABLE|INDEX) (IF NOT EXISTS )?/g)) {
    assert.ok(m[3] !== undefined, 'create without IF NOT EXISTS')
  }
  for (const m of codeOnly.matchAll(/ADD CONSTRAINT "(\w+)"/g)) {
    assert.ok(
      codeOnly.includes(`DROP CONSTRAINT IF EXISTS "${m[1]}"`),
      `check ${m[1]} is added without a drop first`,
    )
  }
  assert.doesNotMatch(codeOnly, /(?<!ON )\bDELETE\b|\bTRUNCATE\b|DROP TABLE|DROP COLUMN/i)
  assert.deepEqual(
    [...codeOnly.matchAll(/INSERT INTO "(\w+)"/gi)].map((m) => m[1]),
    ['news_memory_settings'],
  )
  assert.match(
    codeOnly,
    /INSERT INTO "news_memory_settings" \("id", "to_writers"\) VALUES \(1, false\)\s+ON CONFLICT \("id"\) DO NOTHING/,
  )
})

// 0099 (story editor) widened four of these CHECKs: the latest list of each is in 0099.
const sql0099 = readFileSync(
  new URL('../../../migrations/0099_story_editor.sql', import.meta.url),
  'utf8',
)

void test('SQL kind lists equal the vocabulary constants', () => {
  for (const [col, values, text] of [
    ['kind', MEMORY_EVENT_KINDS, sql0099],
    ['source', MEMORY_SOURCES, sql0099],
    ['trust', MEMORY_TRUST, sql0099],
    ['kind', STORYLINE_KINDS, sql0099],
    ['status', STORYLINE_STATUSES, sqlText],
    ['writer', MEMORY_WRITERS, sqlText],
  ] as const) {
    assert.ok(
      text.includes(`"${col}" IN (${list(values)})`),
      `SQL lacks "${col}" IN (${list(values)})`,
    )
  }
})

void test('the switch row seeds OFF and the audit kind exists', () => {
  const cols = getTableConfig(newsMemorySettings).columns
  assert.equal(cols.find((c) => c.name === 'to_writers')?.default, false)
  assert.ok((PRESS_BOX_AUDIT_KINDS as readonly string[]).includes('memory_switch'))
})

void test('events: a subject is required and indexes cover the reads', () => {
  const cfg = getTableConfig(newsMemoryEvents)
  assert.ok(cfg.checks.some((c) => c.name === 'news_memory_events_subject_check'))
  const names = cfg.indexes.map((i) => i.config.name)
  assert.ok(names.includes('news_memory_events_dedupe_key_uniq'))
  assert.ok(names.includes('news_memory_events_subject_players_gin'))
  assert.match(sqlText, /USING gin \("subject_player_ids"\)/i)
})

// ---- Migration 0092 (memory step 2, plan task C3): claim switches, claim run markers, audit kinds.

const sql0092 = readFileSync(
  new URL('../../../migrations/0092_news_memory_claims.sql', import.meta.url),
  'utf8',
)
const code0092 = sql0092
  .split('\n')
  .filter((l) => !l.trimStart().startsWith('--'))
  .join('\n')

void test('0092: the claim-runs table, checks and indexes are in the SQL', () => {
  const cfg = getTableConfig(newsMemoryClaimRuns)
  assert.equal(cfg.name, 'news_memory_claim_runs')
  assert.match(sql0092, /CREATE TABLE IF NOT EXISTS "news_memory_claim_runs"/)
  for (const c of cfg.checks) assert.ok(sql0092.includes(c.name), `SQL lacks check ${c.name}`)
  for (const i of cfg.indexes) {
    const n = i.config.name
    assert.ok(n !== undefined && sql0092.includes(n), `SQL lacks index ${String(n)}`)
  }
  assert.ok(
    cfg.indexes.some(
      (i) => i.config.unique && i.config.name === 'news_memory_claim_runs_source_answer_uniq',
    ),
  )
})

void test('0092: claim-runs CHECK lists equal the claim vocabulary', () => {
  assert.ok(sql0092.includes(`"source" IN (${list(CLAIM_SOURCE_KINDS)})`))
  assert.ok(sql0092.includes(`"status" IN (${list(CLAIM_RUN_STATUSES)})`))
})

void test('0092: two switch columns default false, in SQL and in Drizzle', () => {
  for (const col of ['claims_extract', 'claims_to_writers']) {
    assert.match(
      sql0092,
      new RegExp(`ADD COLUMN IF NOT EXISTS "${col}" boolean DEFAULT false NOT NULL`),
    )
  }
  const cols = getTableConfig(newsMemorySettings).columns
  for (const [name, field] of [
    ['claims_extract', 'claimsExtract'],
    ['claims_to_writers', 'claimsToWriters'],
  ] as const) {
    const c = cols.find((x) => x.name === name)
    assert.equal(c?.default, false, `${name} default`)
    assert.equal(c?.notNull, true, `${name} not null`)
    assert.ok(field in newsMemorySettings, `Drizzle field ${field}`)
  }
})

void test('0092: SQL form, idempotent, destroys nothing, has a rollback', () => {
  assert.match(sql0092, /^BEGIN;$/m)
  assert.match(sql0092, /^SET LOCAL lock_timeout = '5s';$/m)
  assert.match(sql0092, /^COMMIT;$/m)
  assert.match(sql0092, /HOW TO APPLY/)
  assert.match(sql0092, /ROLLBACK/)
  assert.match(sql0092, /DROP TABLE IF EXISTS "news_memory_claim_runs"/)
  assert.match(sql0092, /DROP COLUMN IF EXISTS "claims_extract"/)
  assert.match(sql0092, /DROP COLUMN IF EXISTS "claims_to_writers"/)
  for (const m of code0092.matchAll(/CREATE (UNIQUE )?(TABLE|INDEX) (IF NOT EXISTS )?/g)) {
    assert.ok(m[3] !== undefined, 'create without IF NOT EXISTS')
  }
  for (const m of code0092.matchAll(/ADD COLUMN (IF NOT EXISTS )?/g)) {
    assert.ok(m[1] !== undefined, 'ADD COLUMN without IF NOT EXISTS')
  }
  for (const m of code0092.matchAll(/ADD CONSTRAINT "(\w+)"/g)) {
    assert.ok(
      code0092.includes(`DROP CONSTRAINT IF EXISTS "${m[1]}"`),
      `check ${m[1]} is added without a drop first`,
    )
  }
  assert.doesNotMatch(
    code0092,
    /\bDELETE\b|\bTRUNCATE\b|DROP TABLE|DROP COLUMN|\bINSERT\b|\bUPDATE\b/i,
  )
})

void test('0092: the four claim audit kinds exist', () => {
  for (const k of [
    'memory_claim_confirm',
    'memory_claim_reject',
    'memory_event_add',
    'memory_claims_switch',
  ]) {
    assert.ok((PRESS_BOX_AUDIT_KINDS as readonly string[]).includes(k), k)
  }
})

void test('story editor: the undo audit kind is a known audit kind', async () => {
  process.env.DATABASE_URL ??= 'postgresql://story-editor-test:unused@127.0.0.1:1/unused'
  const { STORY_EDITOR_UNDO_AUDIT_KIND } = await import('../news-story-editor.js')
  assert.equal(STORY_EDITOR_UNDO_AUDIT_KIND, 'memory_event_undo')
  assert.ok((PRESS_BOX_AUDIT_KINDS as readonly string[]).includes(STORY_EDITOR_UNDO_AUDIT_KIND))
})
