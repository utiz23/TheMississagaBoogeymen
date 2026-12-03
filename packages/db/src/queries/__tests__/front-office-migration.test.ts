/**
 * Front office schema (plan task F3, migration 0093): the Drizzle tables and the hand-written SQL
 * must agree. DB-free: reads the SQL text and the table config. The rolled-back dry run and the
 * real apply are rollout steps (operator's OK), not part of this test.
 *
 * Run:
 *   pnpm --filter @eanhl/db build && \
 *   node --test packages/db/dist/queries/__tests__/front-office-migration.test.js
 */

import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { getTableConfig, type PgTable } from 'drizzle-orm/pg-core'
import {
  CONTRACT_PROPOSERS,
  frontOfficeGoals,
  frontOfficeNegotiations,
  frontOfficeNoSign,
  frontOfficeSettings,
  frontOfficeSpend,
  frontOfficeTurns,
  playerContracts,
} from '../../schema/index.js'
import { FO_SPEND_KINDS, FO_SPEND_KINDS_COMPLETE } from '../../schema/front-office.js'
import { FO_LIMITS, FO_STATES } from '../../front-office/constants.js'
import {
  FO_ACCEPTED_BY,
  FO_GOAL_SETTERS,
  FO_GOAL_STATUSES,
  FO_INTENT_KINDS,
  FO_MODES,
  FO_ORIGINS,
  FO_STANCES,
} from '../../front-office/types.js'

const sqlText = readFileSync(
  new URL('../../../migrations/0093_front_office.sql', import.meta.url),
  'utf8',
)
const codeOnly = sqlText
  .split('\n')
  .filter((l) => !l.trimStart().startsWith('--'))
  .join('\n')

const TABLES = [
  ['front_office_settings', frontOfficeSettings],
  ['front_office_negotiations', frontOfficeNegotiations],
  ['front_office_turns', frontOfficeTurns],
  ['front_office_goals', frontOfficeGoals],
  ['front_office_spend', frontOfficeSpend],
  ['front_office_no_sign', frontOfficeNoSign],
] as const

const list = (values: readonly string[]): string => values.map((v) => `'${v}'`).join(', ')

/** The text of one CREATE TABLE statement, from its name to the closing `);`. */
function createBlock(name: string): string {
  const m = new RegExp(`CREATE TABLE IF NOT EXISTS "${name}" \\(([\\s\\S]*?)\\n\\);`).exec(codeOnly)
  assert.ok(m !== null, `SQL has no CREATE TABLE for ${name}`)
  return m[1] ?? ''
}

/** The text of one CREATE [UNIQUE] INDEX statement. */
function indexStatement(name: string): string {
  const m = new RegExp(`CREATE (UNIQUE )?INDEX IF NOT EXISTS "${name}"[^;]*;`).exec(codeOnly)
  assert.ok(m !== null, `SQL has no CREATE INDEX for ${name}`)
  return m[0]
}

void test('every Drizzle table, check and index is in the SQL, and the reverse', () => {
  const tableNames = TABLES.map(([n]) => n)
  const sqlTables = [...codeOnly.matchAll(/CREATE TABLE IF NOT EXISTS "(\w+)"/g)].map((m) => m[1])
  assert.deepEqual(sqlTables, tableNames)
  const checkNames = new Set<string>()
  const indexNames = new Set<string>()
  for (const [name, table] of TABLES) {
    const cfg = getTableConfig(table)
    assert.equal(cfg.name, name)
    for (const c of cfg.checks) {
      assert.ok(sqlText.includes(`"${c.name}"`), `SQL lacks check ${c.name}`)
      checkNames.add(c.name)
    }
    for (const i of cfg.indexes) {
      const n = i.config.name
      assert.ok(n !== undefined, 'unnamed index')
      const stmt = indexStatement(n)
      assert.equal(stmt.startsWith('CREATE UNIQUE'), i.config.unique, `unique flag of ${n}`)
      assert.equal(
        /\bWHERE\b/.test(stmt),
        i.config.where !== undefined,
        `partial (WHERE) flag of ${n}`,
      )
      indexNames.add(n)
    }
  }
  // The other way: every constraint and index the SQL creates is in a Drizzle table.
  const contractCfg = getTableConfig(playerContracts)
  for (const m of codeOnly.matchAll(/ADD CONSTRAINT "(\w+)"/g)) {
    const n = m[1] ?? ''
    const known =
      checkNames.has(n) ||
      (n === 'player_contracts_proposed_by_check' && contractCfg.checks.some((c) => c.name === n))
    assert.ok(known, `SQL constraint ${n} is not in the schema`)
  }
  for (const m of codeOnly.matchAll(/CREATE (?:UNIQUE )?INDEX IF NOT EXISTS "(\w+)"/g)) {
    const n = m[1] ?? ''
    const known =
      indexNames.has(n) ||
      (n === 'player_contracts_fo_batch_uniq' &&
        contractCfg.indexes.some((i) => i.config.name === n))
    assert.ok(known, `SQL index ${n} is not in the schema`)
  }
})

void test('every Drizzle column is in the SQL with the same type, null rule and default', () => {
  for (const [name, table] of TABLES) {
    const block = createBlock(name)
    const lines = block
      .split('\n')
      .map((l) => l.trim().replace(/,$/, ''))
      .filter((l) => l.length > 0)
    const sqlCols = new Map<string, string>()
    for (const l of lines) {
      const m = /^"(\w+)" (.*)$/.exec(l)
      assert.ok(m !== null, `${name}: cannot read column line "${l}"`)
      sqlCols.set(m[1] ?? '', m[2] ?? '')
    }
    const cols = getTableConfig(table as PgTable).columns
    assert.deepEqual(
      [...sqlCols.keys()],
      cols.map((c) => c.name),
      `${name}: column list or order`,
    )
    for (const c of cols) {
      const def = sqlCols.get(c.name) ?? ''
      assert.ok(
        def.startsWith(c.getSQLType()),
        `${name}.${c.name}: type ${c.getSQLType()} vs "${def}"`,
      )
      const notNullInSql = /\bNOT NULL\b/.test(def)
      assert.equal(notNullInSql, c.notNull, `${name}.${c.name}: NOT NULL`)
      const defaultInSql = /\bDEFAULT\b/.test(def) || /serial/.test(def)
      assert.equal(defaultInSql, c.hasDefault, `${name}.${c.name}: has a default`)
      assert.equal(/PRIMARY KEY/.test(def), c.primary, `${name}.${c.name}: primary key`)
    }
  }
})

void test('column defaults equal between SQL and Drizzle, and match FO_LIMITS', () => {
  const settingsSql = createBlock('front_office_settings')
  const cols = getTableConfig(frontOfficeSettings).columns
  const def = (n: string): unknown => cols.find((c) => c.name === n)?.default
  for (const n of ['talks_on', 'goals_on', 'deadline_on']) {
    assert.equal(def(n), false, `${n} default`)
    assert.match(settingsSql, new RegExp(`"${n}" boolean DEFAULT false NOT NULL`))
  }
  assert.equal(def('talk_cap_usd'), String(FO_LIMITS.talkCapUsd))
  assert.equal(def('month_cap_usd'), String(FO_LIMITS.monthCapUsd))
  assert.equal(def('round_cap'), FO_LIMITS.roundCap)
  assert.match(
    settingsSql,
    new RegExp(`"talk_cap_usd" numeric\\(6, 2\\) DEFAULT ${FO_LIMITS.talkCapUsd} NOT NULL`),
  )
  assert.match(
    settingsSql,
    new RegExp(`"month_cap_usd" numeric\\(7, 2\\) DEFAULT ${FO_LIMITS.monthCapUsd} NOT NULL`),
  )
  assert.match(
    settingsSql,
    new RegExp(`"round_cap" smallint DEFAULT ${FO_LIMITS.roundCap} NOT NULL`),
  )
  const negSql = createBlock('front_office_negotiations')
  assert.match(
    negSql,
    new RegExp(`"patience" smallint DEFAULT ${FO_LIMITS.patienceStart} NOT NULL`),
  )
  const negCols = getTableConfig(frontOfficeNegotiations).columns
  assert.equal(negCols.find((c) => c.name === 'patience')?.default, FO_LIMITS.patienceStart)
  assert.equal(negCols.find((c) => c.name === 'state')?.default, 'open')
  assert.match(negSql, /"state" text DEFAULT 'open' NOT NULL/)
  assert.match(negSql, /"mode" text DEFAULT 'self' NOT NULL/)
})

void test('undo_announced_at: nullable in the schema and the CREATE, and an idempotent ADD COLUMN for a re-run', () => {
  const col = getTableConfig(frontOfficeNegotiations).columns.find(
    (c) => c.name === 'undo_announced_at',
  )
  assert.ok(col !== undefined, 'schema has undo_announced_at')
  assert.equal(col.notNull, false)
  assert.match(
    createBlock('front_office_negotiations'),
    /"undo_announced_at" timestamp with time zone,/,
  )
  assert.match(
    codeOnly,
    /ALTER TABLE "front_office_negotiations" ADD COLUMN IF NOT EXISTS "undo_announced_at" timestamp with time zone;/,
  )
})

void test('the settings row is seeded with every switch OFF', () => {
  assert.match(
    codeOnly,
    /INSERT INTO "front_office_settings" \("id", "talks_on", "goals_on", "deadline_on"\) VALUES \(1, false, false, false\)\s+ON CONFLICT \("id"\) DO NOTHING/,
  )
})

void test('SQL CHECK lists equal the FO_* vocabulary constants', () => {
  for (const [col, values] of [
    ['state', FO_STATES],
    ['origin', FO_ORIGINS],
    ['mode', FO_MODES],
    ['accepted_by', FO_ACCEPTED_BY],
    ['intent', FO_INTENT_KINDS],
    ['stance', FO_STANCES],
    ['setter', FO_GOAL_SETTERS],
    ['status', FO_GOAL_STATUSES],
    ['kind', FO_SPEND_KINDS],
  ] as const) {
    assert.ok(
      sqlText.includes(`"${col}" IN (${list(values)})`),
      `SQL lacks "${col}" IN (${list(values)})`,
    )
    // The list appears once per column: a second, different list would be a drift.
    const found = [...codeOnly.matchAll(new RegExp(`"${col}" IN \\(([^)]*)\\)`, 'g'))].map(
      (m) => m[1],
    )
    for (const f of found) {
      if (col === 'status' && f !== list(values)) continue // the open-goals index uses a subset
      assert.equal(f, list(values), `"${col}" list drifts`)
    }
  }
  assert.equal(FO_STATES.length, 13)
  assert.equal(FO_SPEND_KINDS_COMPLETE, true)
})

void test('the Drizzle CHECK text carries the same lists', () => {
  const cfgs = new Map(
    TABLES.map(([n, t]) => [n, new Map(getTableConfig(t).checks.map((c) => [c.name, c]))]),
  )
  assert.ok(cfgs.get('front_office_negotiations')?.has('front_office_negotiations_state_check'))
  // Drizzle's `sql.raw` chunks carry the text; flatten and look for the list.
  const flat = (v: unknown): string => JSON.stringify(v)
  const stateCheck = cfgs
    .get('front_office_negotiations')
    ?.get('front_office_negotiations_state_check')
  assert.ok(flat(stateCheck?.value).includes(list(FO_STATES)))
})

void test('negotiations: the unique partial indexes and the executed-deal lock', () => {
  const stmtTalk = indexStatement('front_office_negotiations_talk_uniq')
  assert.match(stmtTalk, /\("player_id", "club_season_id"\)/)
  assert.match(stmtTalk, /WHERE "origin" = 'talks' AND "state" <> 'cancelled'/)
  const stmtDefault = indexStatement('front_office_negotiations_default_uniq')
  assert.match(stmtDefault, /\("player_id", "club_season_id"\)/)
  assert.match(stmtDefault, /WHERE "origin" = 'default' AND "state" <> 'cancelled'/)
  assert.match(
    indexStatement('front_office_negotiations_executed_contract_uniq'),
    /\("executed_contract_id"\)\s+WHERE "executed_contract_id" IS NOT NULL/,
  )
  assert.match(
    indexStatement('front_office_negotiations_unannounced_idx'),
    /WHERE "state" = 'executed' AND "announced_at" IS NULL/,
  )
  assert.match(
    codeOnly,
    /CHECK \("state" <> 'executed' OR \("executed_contract_id" IS NOT NULL AND "executed_at" IS NOT NULL\)\)/,
  )
})

void test('turns store no player text; the no-sign flag is one row per player per season', () => {
  const turnCols = getTableConfig(frontOfficeTurns).columns.map((c) => c.name)
  for (const c of turnCols) assert.doesNotMatch(c, /text|message|content|body/)
  assert.deepEqual(turnCols, [
    'id',
    'negotiation_id',
    'round',
    'intent',
    'stance',
    'decision',
    'created_at',
  ])
  assert.match(
    indexStatement('front_office_no_sign_player_season_uniq'),
    /CREATE UNIQUE INDEX[\s\S]*\("player_id", "club_season_id"\)/,
  )
})

void test('player_contracts: the office proposer, the old values, and the fo: batch index', () => {
  assert.ok(codeOnly.includes(`"proposed_by" IN ('site', 'gm', 'office')`))
  assert.deepEqual([...CONTRACT_PROPOSERS], ['site', 'gm', 'office'])
  const cfg = getTableConfig(playerContracts)
  assert.ok(cfg.checks.some((c) => c.name === 'player_contracts_proposed_by_check'))
  const idx = cfg.indexes.find((i) => i.config.name === 'player_contracts_fo_batch_uniq')
  assert.ok(idx !== undefined && idx.config.unique, 'fo batch index is unique')
  assert.match(
    indexStatement('player_contracts_fo_batch_uniq'),
    /ON "player_contracts" \("batch"\)\s+WHERE "batch" LIKE 'fo:%'/,
  )
  // The other 0088 to 0090 checks stay untouched by this migration.
  const touched = [
    ...codeOnly.matchAll(
      /ALTER TABLE "player_contracts" (?:DROP|ADD) CONSTRAINT (?:IF EXISTS )?"(\w+)"/g,
    ),
  ].map((m) => m[1])
  assert.deepEqual([...new Set(touched)], ['player_contracts_proposed_by_check'])
})

void test('SQL form: transaction, lock timeout, apply and rollback blocks', () => {
  assert.match(sqlText, /^BEGIN;$/m)
  assert.match(sqlText, /^SET LOCAL lock_timeout = '5s';$/m)
  assert.match(sqlText, /^COMMIT;$/m)
  assert.match(sqlText, /HOW TO APPLY/)
  assert.match(sqlText, /ON_ERROR_STOP=1/)
  assert.match(sqlText, /lock_timeout=5s/)
  assert.match(sqlText, /DEPLOY ORDER/)
  assert.match(sqlText, /ROLLBACK/)
  // Begin before commit, one transaction.
  assert.equal([...codeOnly.matchAll(/^BEGIN;$/gm)].length, 1)
  assert.equal([...codeOnly.matchAll(/^COMMIT;$/gm)].length, 1)
})

void test('SQL is idempotent, additive and has a full rollback', () => {
  for (const m of codeOnly.matchAll(/CREATE (UNIQUE )?(TABLE|INDEX) (IF NOT EXISTS )?/g)) {
    assert.ok(m[3] !== undefined, 'create without IF NOT EXISTS')
  }
  for (const m of codeOnly.matchAll(/ADD COLUMN (IF NOT EXISTS )?/g)) {
    assert.ok(m[1] !== undefined, 'ADD COLUMN without IF NOT EXISTS')
  }
  for (const m of codeOnly.matchAll(/ADD CONSTRAINT "(\w+)"/g)) {
    assert.ok(
      codeOnly.includes(`DROP CONSTRAINT IF EXISTS "${m[1]}"`),
      `check ${m[1]} is added without a drop first`,
    )
  }
  // Each ADD CONSTRAINT sits inside a DO block.
  const doBlocks = [...codeOnly.matchAll(/DO \$\$ BEGIN([\s\S]*?)END \$\$;/g)].map(
    (m) => m[1] ?? '',
  )
  const addsInDo = doBlocks.reduce((n, b) => n + [...b.matchAll(/ADD CONSTRAINT/g)].length, 0)
  assert.equal(addsInDo, [...codeOnly.matchAll(/ADD CONSTRAINT/g)].length)
  // Nothing is deleted or changed in an existing row.
  assert.doesNotMatch(
    codeOnly,
    /(?<!ON )\bDELETE\b|\bTRUNCATE\b|DROP TABLE|DROP COLUMN|\bUPDATE\b|\bRENAME\b/i,
  )
  assert.deepEqual(
    [...codeOnly.matchAll(/INSERT INTO "(\w+)"/gi)].map((m) => m[1]),
    ['front_office_settings'],
  )
  // Only player_contracts is altered, and news_ai_usage is not touched.
  assert.deepEqual(
    [...new Set([...codeOnly.matchAll(/ALTER TABLE "(\w+)"/g)].map((m) => m[1]))].sort(),
    [
      'front_office_goals',
      'front_office_negotiations',
      'front_office_no_sign',
      'front_office_settings',
      'front_office_spend',
      'front_office_turns',
      'player_contracts',
    ].sort(),
  )
  assert.doesNotMatch(codeOnly, /news_ai_usage/)
  // The rollback drops every new table (children before parents), the index, and restores the old CHECK.
  const rollback = sqlText
    .split('\n')
    .filter((l) => l.startsWith('--   ') || l.startsWith('--     '))
    .join('\n')
  const drops = [...rollback.matchAll(/DROP TABLE IF EXISTS "(\w+)"/g)].map((m) => m[1])
  assert.deepEqual(drops.slice().sort(), TABLES.map(([n]) => n).sort())
  assert.ok(
    drops.indexOf('front_office_turns') < drops.indexOf('front_office_negotiations'),
    'rollback drops turns before negotiations',
  )
  assert.match(rollback, /DROP INDEX IF EXISTS "player_contracts_fo_batch_uniq"/)
  assert.match(rollback, /CHECK \("proposed_by" IN \('site', 'gm'\)\)/)
  assert.match(rollback, /proposed_by = 'office'/)
})
