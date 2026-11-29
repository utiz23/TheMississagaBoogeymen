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
  newsMemoryEvents,
  newsMemorySettings,
  newsMemoryStorylineOffers,
  newsMemoryStorylines,
} from '../../schema/index.js'
import { PRESS_BOX_AUDIT_KINDS } from '../../schema/news-press-box.js'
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

void test('SQL kind lists equal the vocabulary constants', () => {
  for (const [col, values] of [
    ['kind', MEMORY_EVENT_KINDS],
    ['source', MEMORY_SOURCES],
    ['trust', MEMORY_TRUST],
    ['kind', STORYLINE_KINDS],
    ['status', STORYLINE_STATUSES],
    ['writer', MEMORY_WRITERS],
  ] as const) {
    assert.ok(
      sqlText.includes(`"${col}" IN (${list(values)})`),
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
