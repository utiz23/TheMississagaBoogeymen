/**
 * Pretend contracts (task contracts-a, migration 0088): the public read SQL and the row mapper,
 * DB-free. The member-only rule is in the SQL, so these tests read the SQL text.
 *
 * `../contracts.js` reaches the db client, which throws at import time without DATABASE_URL.
 * postgres.js connects lazily and nothing here queries, so a closed-port placeholder is set.
 *
 * Run:
 *   pnpm --filter @eanhl/db build && \
 *   node --test packages/db/dist/queries/__tests__/contracts.test.js
 */

import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { PgDialect, getTableConfig } from 'drizzle-orm/pg-core'

process.env.DATABASE_URL = 'postgresql://contracts-test:unused@127.0.0.1:1/unused'

const { approvedContractsQuery, contractFromRow, publicContractFromRow, contractPlayerQuery } =
  await import('../contracts.js')
const { contractHistoryFromRow, contractHistoryQuery } = await import('../contract-history.js')
const { playerContracts } = await import('../../schema/index.js')

const flat = (s: string) => s.replace(/\s+/g, ' ')

void test('public read: approved deals only, team members only, never an AI goalie', () => {
  const q = new PgDialect().sqlToQuery(approvedContractsQuery())
  const s = flat(q.sql)
  assert.match(s, /where c\.status = 'approved'/)
  // A deal with a players row needs the member rule; an AI skater has none (v2).
  assert.match(s, /\(c\.player_id is null or c\.is_ai or \(/)
  // The shared member rule (pinned, EA member, or archive member).
  assert.match(s, /p\.pinned_to_roster/)
  assert.match(s, /exists \(select 1 from ea_member_season_stats e where e\.player_id = p\.id\)/)
  // No path reads a proposal or a replaced deal.
  assert.doesNotMatch(s, /'proposed'|'replaced'/)
  assert.deepEqual(q.params, [])
})

void test('public read: an AI deal always shows, even when its players row is no member (Jimmy Cap)', () => {
  const s = flat(new PgDialect().sqlToQuery(approvedContractsQuery()).sql)
  // `is_ai` is checked before the member rule, so a non-member AI deal with a player_id stays.
  assert.match(s, /and \(c\.player_id is null or c\.is_ai or /)
  // A non-AI deal still needs the member rule: a guest never shows.
  assert.match(s, /c\.is_ai or \(/)
})

void test('public read: one player adds only a player filter', () => {
  const q = new PgDialect().sqlToQuery(approvedContractsQuery(8))
  const s = flat(q.sql)
  assert.match(s, /c\.status = 'approved'/)
  assert.match(s, /and c\.player_id = \$1/)
  assert.deepEqual(q.params, [8])
})

void test('row mapper: numbers and dates come back typed, jersey may be missing', () => {
  const row = contractFromRow({
    id: '5' as unknown as number,
    player_id: '8' as unknown as number,
    signed_season_id: '30' as unknown as number,
    contract_type: 'two-way',
    cap_hit: '850000' as unknown as number,
    length_years: 1,
    signed_title_id: 3,
    signed_title_name: 'NHL 27',
    signed_title_order: '27' as unknown as number,
    status: 'approved',
    proposed_by: 'gm',
    why: null,
    gm_note: 'New guy.',
    created_at: '2026-11-28T20:00:00Z',
    approved_at: '2026-11-28T20:00:00Z',
    replaced_at: null,
  })
  assert.equal(row.id, 5)
  assert.equal(row.playerId, 8)
  assert.equal(row.signedSeasonId, 30)
  assert.equal(row.isAi, false)
  assert.equal(row.aiName, null)
  assert.equal(row.capHit, 850000)
  assert.equal(row.signedTitleOrder, 27)
  assert.equal(row.approvedAt?.toISOString(), '2026-11-28T20:00:00.000Z')
  assert.equal(row.replacedAt, null)
})

void test('schema: one approved and one open proposal per player, checks match the migration', () => {
  const cfg = getTableConfig(playerContracts)
  const names = cfg.indexes.map((i) => i.config.name)
  assert.ok(names.includes('player_contracts_one_approved'))
  assert.ok(names.includes('player_contracts_one_proposed'))
  const sql =
    readFileSync(
      new URL('../../../migrations/0088_player_contracts.sql', import.meta.url),
      'utf8',
    ) +
    readFileSync(new URL('../../../migrations/0089_contracts_v2.sql', import.meta.url), 'utf8') +
    readFileSync(
      new URL('../../../migrations/0090_contract_explanations.sql', import.meta.url),
      'utf8',
    ) +
    readFileSync(new URL('../../../migrations/0093_front_office.sql', import.meta.url), 'utf8')
  for (const c of cfg.checks) assert.ok(sql.includes(c.name), `migration lacks check ${c.name}`)
  for (const n of names)
    assert.ok(n !== undefined && sql.includes(n), `migration lacks index ${String(n)}`)
  // Idempotent: every create says IF NOT EXISTS; the only inserts seed the season calendar
  // (0089) and the front office settings row with all switches OFF (0093).
  assert.match(sql, /CREATE TABLE IF NOT EXISTS "player_contracts"/)
  assert.deepEqual(
    [...sql.matchAll(/INSERT INTO "(\w+)"/gi)].map((m) => m[1]),
    ['club_seasons', 'front_office_settings'],
  )
  for (const m of sql.matchAll(/CREATE (UNIQUE )?INDEX (IF NOT EXISTS )?/g)) {
    assert.ok(m[2] !== undefined, 'index without IF NOT EXISTS')
  }
})

void test('public read: the SQL selects no private column (no gm_note, no why, no explanation, no replaced_at)', () => {
  for (const q of [approvedContractsQuery(), approvedContractsQuery(8)]) {
    const s = flat(new PgDialect().sqlToQuery(q).sql)
    assert.doesNotMatch(s, /gm_note/)
    assert.doesNotMatch(s, /explanation/)
    assert.doesNotMatch(s, /\bwhy\b/)
    assert.doesNotMatch(s, /replaced_at/)
  }
})

void test('public row: built field by field, even from a raw row that carries private columns', () => {
  const raw = {
    id: 5,
    player_id: 8,
    signed_season_id: 30,
    contract_type: 'two-way' as const,
    cap_hit: 850000,
    length_years: 1,
    signed_title_id: 3,
    signed_title_name: 'NHL 27',
    signed_title_order: 27,
    proposed_by: 'gm' as const,
    approved_at: '2026-11-28T20:00:00Z',
    gamertag: 'Ordinary_Samich',
    jersey_number: null,
    // A careless caller could hand these over; they must not come out.
    gm_note: 'private',
    explanation: 'private long text',
    why: 'private too',
    replaced_at: null,
    status: 'approved',
  }
  const row = publicContractFromRow(raw)
  const keys = Object.keys(row)
  for (const bad of [
    'gmNote',
    'gm_note',
    'why',
    'explanation',
    'replacedAt',
    'replaced_at',
    'status',
  ]) {
    assert.ok(!keys.includes(bad), `public row has ${bad}`)
  }
  assert.ok(!JSON.stringify(row).includes('private'))
  assert.equal(row.capHit, 850000)
  assert.equal(row.gamertag, 'Ordinary_Samich')
})

void test('eligibility: a team member (AI goalies are members since v2)', () => {
  const q = new PgDialect().sqlToQuery(contractPlayerQuery(8))
  const s = flat(q.sql)
  assert.match(s, /p\.id = \$1/)
  assert.doesNotMatch(s, /ai_goalie_side is null/)
  assert.match(s, /p\.pinned_to_roster/)
  assert.deepEqual(q.params, [8])
})

void test('v2 migration: seasons table, AI deals, checks that keep the live deals valid, nothing deleted', () => {
  const sql = readFileSync(
    new URL('../../../migrations/0089_contracts_v2.sql', import.meta.url),
    'utf8',
  )
  const code = sql
    .split('\n')
    .filter((l) => !l.trim().startsWith('--'))
    .join('\n')
  assert.match(code, /CREATE TABLE IF NOT EXISTS "club_seasons"/)
  assert.match(code, /ADD COLUMN IF NOT EXISTS "signed_season_id"/)
  assert.match(code, /ALTER COLUMN "player_id" DROP NOT NULL/)
  // The 9 live rows are 850000 to 10000000, 1 to 5 long, one entry-level at 1000000.
  assert.match(code, /"cap_hit" BETWEEN 850000 AND 20800000/)
  assert.match(code, /"length_years" BETWEEN 1 AND 20/)
  assert.match(code, /"contract_type" <> 'entry-level' OR "cap_hit" <= 1000000/)
  // Nothing is deleted by the migration itself (the rollback note is a comment).
  assert.ok(!/\bDELETE\b|\bTRUNCATE\b|DROP TABLE|DROP COLUMN/i.test(code))
  for (const m of code.matchAll(/CREATE (UNIQUE )?INDEX (IF NOT EXISTS )?/g)) {
    assert.ok(m[2] !== undefined, 'index without IF NOT EXISTS')
  }
  // 27 seeded seasons: NHL 22 to 26 estimated (5 each) and NHL 27 (2).
  assert.equal([...code.matchAll(/^\s+\((2\d), \d, '/gm)].length, 27)
})

void test('stat history: one SQL text with no parameters, rows come back typed', () => {
  const q = new PgDialect().sqlToQuery(contractHistoryQuery())
  assert.deepEqual(q.params, [])
  const s = flat(q.sql)
  assert.match(s, /from ea_member_season_stats e/)
  assert.match(s, /from historical_club_member_season_stats h/)
  assert.match(s, /h\.review_status <> 'rejected'/)
  assert.match(s, /from player_match_stats pms/)
  const row = contractHistoryFromRow({
    player_id: '2',
    title_order: '26',
    source: 'ea',
    sk_gp: '640',
    points: '1402',
    gl_gp: '25',
    gl_wins: null,
    sv_pct: '74.00',
    pos: 'center',
  })
  assert.deepEqual(row, {
    playerId: 2,
    titleOrder: 26,
    source: 'ea',
    skaterGp: 640,
    points: 1402,
    goalieGp: 25,
    goalieWins: null,
    savePct: 74,
    position: 'center',
  })
})

void test('schema: an AI deal has no player_id, the owner check says exactly one owner', () => {
  const cfg = getTableConfig(playerContracts)
  const owner = cfg.checks.find((c) => c.name === 'player_contracts_owner_check')
  assert.ok(owner !== undefined)
  const cols = cfg.columns.map((c) => c.name)
  for (const c of [
    'ai_name',
    'ai_jersey',
    'ai_side',
    'ai_position',
    'is_ai',
    'signed_season_id',
    'batch',
  ]) {
    assert.ok(cols.includes(c), `missing column ${c}`)
  }
  const playerId = cfg.columns.find((c) => c.name === 'player_id')
  assert.equal(playerId?.notNull, false)
})

void test('v2 explanation migration: one nullable text column, at most 4000 characters, idempotent, nothing deleted', () => {
  const sql = readFileSync(
    new URL('../../../migrations/0090_contract_explanations.sql', import.meta.url),
    'utf8',
  )
  const code = sql
    .split('\n')
    .filter((l) => !l.trim().startsWith('--'))
    .join('\n')
  assert.match(code, /ADD COLUMN IF NOT EXISTS "explanation" text;/)
  assert.match(code, /char_length\("explanation"\) <= 4000/)
  assert.ok(!/\bDELETE\b|\bTRUNCATE\b|DROP TABLE|DROP COLUMN|NOT NULL/i.test(code))
  const cfg = getTableConfig(playerContracts)
  const col = cfg.columns.find((c) => c.name === 'explanation')
  assert.equal(col?.notNull, false)
  assert.ok(cfg.checks.some((c) => c.name === 'player_contracts_explanation_check'))
  // The admin read carries it; no public row type has it (see the public-row test above).
  assert.equal(contractFromRow({ ...adminRaw, explanation: 'long' }).explanation, 'long')
  assert.equal(contractFromRow(adminRaw).explanation, null)
})

const adminRaw = {
  id: 1,
  player_id: 8,
  signed_season_id: 30,
  contract_type: 'two-way' as const,
  cap_hit: 850000,
  length_years: 1,
  signed_title_id: 3,
  signed_title_name: 'NHL 27',
  signed_title_order: 27,
  status: 'approved' as const,
  proposed_by: 'gm' as const,
  why: null,
  gm_note: null,
  created_at: '2026-11-28T20:00:00Z',
  approved_at: '2026-11-28T20:00:00Z',
  replaced_at: null,
}
