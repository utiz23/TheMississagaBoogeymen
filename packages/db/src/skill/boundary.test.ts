/**
 * The skill rules are pure: no database, no query, no schema. The worker, the web and Discord share
 * them, so a database import here would drag a connection into every consumer.
 */
import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

const DIR = fileURLToPath(new URL('../../src/skill/', import.meta.url))

void test('no file in src/skill imports client, queries or schema', () => {
  const files = readdirSync(DIR).filter((n) => n.endsWith('.ts') && !n.endsWith('.test.ts'))
  assert.ok(files.length >= 4, 'the scan found the skill files')
  for (const name of files) {
    const text = readFileSync(join(DIR, name), 'utf8')
    assert.doesNotMatch(
      text,
      /from ['"][^'"]*(client|queries|schema)(\/|\.js|['"])/,
      `${name} imports the database layer`,
    )
    assert.doesNotMatch(text, /drizzle-orm|postgres/, `${name} names the ORM`)
  }
})
