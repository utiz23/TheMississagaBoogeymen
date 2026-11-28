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
const { playerContracts } = await import('../../schema/index.js')

const flat = (s: string) => s.replace(/\s+/g, ' ')

void test('public read: approved deals only, team members only, never an AI goalie', () => {
  const q = new PgDialect().sqlToQuery(approvedContractsQuery())
  const s = flat(q.sql)
  assert.match(s, /where c\.status = 'approved'/)
  assert.match(s, /p\.ai_goalie_side is null/)
  // The shared member rule (pinned, EA member, or archive member).
  assert.match(s, /p\.pinned_to_roster/)
  assert.match(s, /exists \(select 1 from ea_member_season_stats e where e\.player_id = p\.id\)/)
  // No path reads a proposal or a replaced deal.
  assert.doesNotMatch(s, /'proposed'|'replaced'/)
  assert.deepEqual(q.params, [])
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
  const sql = readFileSync(
    new URL('../../../migrations/0088_player_contracts.sql', import.meta.url),
    'utf8',
  )
  for (const c of cfg.checks) assert.ok(sql.includes(c.name), `migration lacks check ${c.name}`)
  for (const n of names)
    assert.ok(n !== undefined && sql.includes(n), `migration lacks index ${String(n)}`)
  // Idempotent: every create says IF NOT EXISTS and nothing seeds a deal.
  assert.match(sql, /CREATE TABLE IF NOT EXISTS "player_contracts"/)
  assert.ok(!/INSERT INTO/i.test(sql))
  for (const m of sql.matchAll(/CREATE (UNIQUE )?INDEX (IF NOT EXISTS )?/g)) {
    assert.ok(m[2] !== undefined, 'index without IF NOT EXISTS')
  }
})

void test('public read: the SQL selects no private column (no gm_note, no why, no replaced_at)', () => {
  for (const q of [approvedContractsQuery(), approvedContractsQuery(8)]) {
    const s = flat(new PgDialect().sqlToQuery(q).sql)
    assert.doesNotMatch(s, /gm_note/)
    assert.doesNotMatch(s, /\bwhy\b/)
    assert.doesNotMatch(s, /replaced_at/)
  }
})

void test('public row: built field by field, even from a raw row that carries private columns', () => {
  const raw = {
    id: 5,
    player_id: 8,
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
    why: 'private too',
    replaced_at: null,
    status: 'approved',
  }
  const row = publicContractFromRow(raw)
  const keys = Object.keys(row)
  for (const bad of ['gmNote', 'gm_note', 'why', 'replacedAt', 'replaced_at', 'status']) {
    assert.ok(!keys.includes(bad), `public row has ${bad}`)
  }
  assert.ok(!JSON.stringify(row).includes('private'))
  assert.equal(row.capHit, 850000)
  assert.equal(row.gamertag, 'Ordinary_Samich')
})

void test('eligibility: a team member who is not an AI goalie', () => {
  const q = new PgDialect().sqlToQuery(contractPlayerQuery(8))
  const s = flat(q.sql)
  assert.match(s, /p\.id = \$1/)
  assert.match(s, /p\.ai_goalie_side is null/)
  assert.match(s, /p\.pinned_to_roster/)
  assert.deepEqual(q.params, [8])
})
