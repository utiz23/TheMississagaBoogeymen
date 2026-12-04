/**
 * Front office private-state boundary, database side (plan task F14, design 11 / R85).
 *
 * Private: the snapshot (`front_office_negotiations.snapshot`), `override_note`, the do-not-sign
 * `note`, the coach's word, Sully's reasons. They live in the six `front_office_*` tables. This
 * file proves, with no database, that:
 *   - no news, memory, press or public query file touches those tables (a source scan);
 *   - the public contract reads cannot carry a private column (rendered SQL + the row mapper);
 *   - the service reads never select `override_note` or the do-not-sign note, and the admin read
 *     drops the snapshot field by field;
 *   - the cases PRIV-06 (the memory loaders read none of the new tables) and PRIV-03 (the db part:
 *     a sentinel in every private column reaches no public shape).
 *
 *   pnpm --filter @eanhl/db build
 *   node --test packages/db/dist/front-office/boundary.test.js
 */
import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync, readdirSync, statSync } from 'node:fs'
import { join, relative, sep } from 'node:path'
import { fileURLToPath } from 'node:url'
import { PgDialect } from 'drizzle-orm/pg-core'
import type { SQL } from 'drizzle-orm'

process.env.DATABASE_URL = 'postgresql://fo-boundary:unused@127.0.0.1:1/unused'

const SRC = fileURLToPath(new URL('../../src/', import.meta.url))
const dialect = new PgDialect()
const flat = (s: string): string => s.replace(/\s+/g, ' ').trim()
const render = (q: SQL): string => flat(dialect.sqlToQuery(q).sql)

function walk(dir: string): string[] {
  const out: string[] = []
  for (const name of readdirSync(dir)) {
    const p = join(dir, name)
    if (statSync(p).isDirectory()) out.push(...walk(p))
    else if (p.endsWith('.ts')) out.push(p)
  }
  return out
}
const rel = (p: string): string => relative(SRC, p).split(sep).join('/')
const isTest = (p: string): boolean => p.endsWith('.test.ts') || p.includes('/__tests__/')
const files = walk(SRC)
  .filter((p) => !isTest(p))
  .map((p) => ({ path: rel(p), text: readFileSync(p, 'utf8') }))

/** The private tables and columns, by their SQL and Drizzle names. */
const PRIVATE_TABLE = /front_office_(negotiations|no_sign|turns|goals|spend|settings)/
const PRIVATE_TABLE_IDENT =
  /\b(frontOfficeNegotiations|frontOfficeNoSign|frontOfficeTurns|frontOfficeGoals|frontOfficeSpend|frontOfficeSettings)\b/
const PRIVATE_FIELD = /\boverride_note\b|\boverrideNote\b/

/** Files that may name the new tables (everything else must not). */
function mayTouchTables(path: string): boolean {
  return (
    path.startsWith('front-office/') ||
    path.startsWith('queries/front-office') ||
    path === 'schema/front-office.ts' ||
    path === 'schema/index.ts' ||
    path === 'tools/front-office-render.ts' ||
    // The GM-edit override hook: it WRITES the override reason (never reads it).
    path === 'queries/gm-override.ts' ||
    // The admin hub status reads: switch values and talk counts by state, no private column.
    path === 'queries/admin-hub.ts'
  )
}

void test('only the front office files name the new tables (the loaders of news, memory, press and the public reads never do)', () => {
  const offenders = files
    .filter((f) => !mayTouchTables(f.path))
    .filter((f) => PRIVATE_TABLE.test(f.text) || PRIVATE_TABLE_IDENT.test(f.text))
    .map((f) => f.path)
  // queries/contracts.ts takes the execution lock of the front office (`execLockSql`) and nothing
  // else; it must not name a table. The test above already covers it (it is not on the list).
  assert.deepEqual(offenders, [])
  assert.ok(files.length > 150, 'the scan found the source tree')
})

void test('PRIV-06: every memory, news and press loader file is clean of the front office tables and private fields', () => {
  const loaders = files.filter(
    (f) =>
      /^queries\/(news|press)[a-z-]*\.ts$/.test(f.path) ||
      f.path.startsWith('news/') ||
      f.path.startsWith('discord/') ||
      f.path.startsWith('cards/'),
  )
  assert.ok(loaders.length >= 15, `found ${String(loaders.length)} loader files`)
  for (const f of loaders) {
    assert.doesNotMatch(f.text, PRIVATE_TABLE, `${f.path} names a front office table`)
    assert.doesNotMatch(f.text, PRIVATE_TABLE_IDENT, `${f.path} names a front office table object`)
    assert.doesNotMatch(f.text, PRIVATE_FIELD, `${f.path} names the override note`)
    assert.doesNotMatch(
      f.text,
      /from ['"](\.\.\/)+(front-office|schema\/front-office)|queries\/front-office/,
      `${f.path} imports a front office module`,
    )
  }
  // The memory tables' own CHECK allows `contract_signed` (a fact written AFTER the announcement),
  // and the loaders have no kind for an open talk.
  const memory = files.filter((f) => /^queries\/news-memory[a-z-]*\.ts$/.test(f.path))
  assert.ok(memory.length >= 4)
  for (const f of memory) assert.doesNotMatch(f.text, /\bnegotiat|\bopen talk\b/i, f.path)
})

void test('the override note is named only in the schema, the admin read and the override write', () => {
  const readers = files
    .filter((f) => !f.path.startsWith('front-office/') && PRIVATE_FIELD.test(f.text))
    .map((f) => f.path)
    .sort()
  // schema (the column), the queries (admin read, override write), the type of the admin row.
  assert.deepEqual(readers, [
    'queries/front-office-exec.ts',
    'queries/front-office.ts',
    'schema/front-office.ts',
  ])
})

void test('the service reads never select override_note; the do-not-sign id read never selects the note', async () => {
  const q = await import('../queries/front-office.js')
  const goals = await import('../queries/front-office-goals.js')
  assert.doesNotMatch(render(q.NEG_COLUMNS), /override_note/)
  assert.doesNotMatch(render(q.negotiationByIdSql(1, false)), /override_note/)
  assert.doesNotMatch(render(q.negotiationByThreadSql('t')), /override_note/)
  assert.doesNotMatch(render(q.liveNegotiationSql(1, 2, 'talks')), /override_note/)
  assert.doesNotMatch(render(goals.candidateTalksSql(2, [1, 2])), /override_note/)
  assert.doesNotMatch(render(q.claimAnnouncementsSql(5, new Date(0))), /override_note/)
  // ids only
  assert.doesNotMatch(render(q.listNoSignIdsSql(2)), /\bnote\b/)
  // the deadline candidate read asks whether a flag exists; it never reads the note
  assert.doesNotMatch(render(goals.candidatesSql(2)), /\bns\.note\b|\bnote\b/)
  // the admin list is the one place that reads both private fields
  assert.match(render(q.listNegotiationsAdminSql(10)), /n\.override_note/)
  assert.match(render(q.listNoSignSql(2)), /ns\.note/)
})

void test('the admin negotiation list drops the snapshot field by field and keeps the note', async () => {
  const q = await import('../queries/front-office.js')
  const SENTINEL = 'ZZ-DB-SENTINEL-8812'
  const raw = {
    id: 7,
    player_id: 42,
    club_season_id: 2,
    origin: 'talks',
    state: 'open',
    mode: 'self',
    base_contract_id: 100,
    snapshot: {
      fair: { contractType: 'one-way', capHit: 7_654_321, seasons: 3, value: 0.5 },
      ruleVersion: SENTINEL,
      inputs: { note: SENTINEL },
      at: '2026-12-01T00:00:00.000Z',
    },
    patience: 3,
    rounds_used: 0,
    thread_id: 'thread-1',
    opened_at: '2026-12-02T00:00:00.000Z',
    last_player_at: null,
    sheet_version: 0,
    sheet_json: null,
    sheet_hash: null,
    accepted_at: null,
    accepted_by: null,
    executed_contract_id: null,
    executed_at: null,
    announced_at: null,
    ended_reason: null,
    override_note: 'the operator reason',
    gamertag: 'player_a',
  }
  const db = {
    execute: () => Promise.resolve([raw]),
    transaction: <R>(fn: (tx: { execute: () => Promise<unknown[]> }) => Promise<R>) =>
      fn({ execute: () => Promise.resolve([raw]) }),
  }
  const rows = await q.listNegotiationsAdmin(
    10,
    db as unknown as Parameters<typeof q.listNegotiationsAdmin>[1],
  )
  assert.equal(rows.length, 1)
  const row = rows[0] as unknown as Record<string, unknown>
  assert.equal(row.overrideNote, 'the operator reason')
  assert.ok(!('snapshot' in row), 'no snapshot key')
  const text = JSON.stringify(row)
  assert.ok(!text.includes(SENTINEL))
  assert.ok(!text.includes('7654321'))
})

void test('PRIV-03 (db part): the public contract read has no private column, and the row mapper drops one that rides along', async () => {
  const c = await import('../queries/contracts.js')
  const q = render(c.approvedContractsQuery())
  for (const col of ['gm_note', 'c.why', 'explanation', 'override_note', 'front_office_']) {
    assert.ok(!q.includes(col), `the public contract read selects ${col}`)
  }
  const SENTINEL = 'ZZ-CONTRACT-SENTINEL-3301'
  const raw = {
    id: 1,
    player_id: 8,
    is_ai: false,
    ai_side: null,
    ai_position: null,
    signed_season_id: 5,
    ai_goalie_side: null,
    contract_type: 'one-way',
    cap_hit: 4_000_000,
    length_years: 3,
    signed_title_id: 7,
    signed_title_name: 'NHL 27',
    signed_title_order: 27,
    proposed_by: 'office',
    approved_at: new Date('2026-12-10T00:00:00Z'),
    gamertag: 'player_a',
    jersey_number: null,
    // private columns that must never ride along
    gm_note: SENTINEL,
    why: SENTINEL,
    explanation: SENTINEL,
    override_note: SENTINEL,
    snapshot: SENTINEL,
  }
  const out = c.publicContractFromRow(
    raw as unknown as Parameters<typeof c.publicContractFromRow>[0],
  )
  assert.ok(!JSON.stringify(out).includes(SENTINEL))
  assert.equal(out.proposedBy, 'office')
})

void test("the coach's word is one of -1, 0, 1 and has one home in the query layer", async () => {
  const goals = await import('../queries/front-office-goals.js')
  for (const games of [[], [{}], [{}, {}, {}]]) {
    const w = goals.coachWordOf(games as unknown as Parameters<typeof goals.coachWordOf>[0])
    assert.ok([-1, 0, 1].includes(w))
  }
  const readers = files
    .filter((f) => /\b(getCoachWord|coachWordOf)\b/.test(f.text))
    .map((f) => f.path)
    .sort()
  assert.deepEqual(readers, ['front-office/types.ts', 'queries/front-office-goals.ts'])
})
