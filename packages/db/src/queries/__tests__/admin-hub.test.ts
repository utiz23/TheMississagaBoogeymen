/**
 * Admin hub reads (task admin-hub): SQL is rendered and pinned, and each panel runs against a fake
 * of the seam. No real database.
 *   pnpm --filter @eanhl/db build
 *   node --test packages/db/dist/queries/__tests__/admin-hub.test.js
 */
import test from 'node:test'
import assert from 'node:assert/strict'
import { PgDialect } from 'drizzle-orm/pg-core'
import type { SQL } from 'drizzle-orm'

process.env.DATABASE_URL = 'postgresql://hub-test:unused@127.0.0.1:1/unused'

const q = await import('../admin-hub.js')
const dialect = new PgDialect()
const flat = (s: string) => s.replace(/\s+/g, ' ').trim()
const text = (s: SQL) => flat(dialect.sqlToQuery(s).sql)
const NOW = new Date('2026-12-04T18:00:00Z')

/** A seam answering by the start of the statement text; an Error value rejects. */
function fake(answers: Record<string, unknown[] | Error>) {
  const log: string[] = []
  return {
    log,
    db: {
      execute: <T extends Record<string, unknown>>(s: SQL): Promise<readonly T[]> => {
        const t = text(s)
        log.push(t)
        const hit = Object.entries(answers).find(([k]) => t.includes(k))
        const a = hit === undefined ? [] : hit[1]
        return a instanceof Error ? Promise.reject(a) : Promise.resolve(a as unknown as T[])
      },
    },
  }
}

const pgError = (code: string) => Object.assign(new Error('pg'), { code })

void test('every statement is a plain select with qualified columns and no write or lock', () => {
  const all = q.adminHubStatements(NOW)
  assert.equal(all.length, 11)
  for (const s of all) {
    const t = text(s.query)
    assert.match(t, /^select /, s.name)
    assert.doesNotMatch(t, /\b(insert|update|delete|for update|set local)\b/i, s.name)
  }
})

void test('the claims count is the claim and contradicted trusts, not expired, with a subject, not on Leave me out', () => {
  const t = text(q.claimsWaitingSql(NOW))
  assert.match(t, /e\.kind = 'claim'/)
  assert.match(t, /e\.trust in \('claim', 'contradicted'\)/)
  assert.match(t, /e\.expires_at is null or e\.expires_at > \$1::timestamptz/)
  assert.match(t, /cardinality\(e\.subject_player_ids\) > 0/)
  assert.match(t, /pp\.press_level = 'out'/)
  assert.deepEqual(dialect.sqlToQuery(q.claimsWaitingSql(NOW)).params, [NOW.toISOString()])
})

void test('the contracts count is the proposed rows', () => {
  assert.equal(
    text(q.contractsWaitingSql()),
    "select count(*) as total from player_contracts c where c.status = 'proposed'",
  )
})

void test('the AI spend is the UTC month of now, the same window as the news desk', () => {
  const p = dialect.sqlToQuery(q.aiSpendSql(new Date('2026-12-31T23:30:00Z'))).params
  assert.deepEqual(p, ['2026-12-01T00:00:00.000Z', '2027-01-01T00:00:00.000Z'])
})

void test('isMissingRelation sees 42P01 and 42703, also behind a wrapper, and nothing else', () => {
  assert.equal(q.isMissingRelation(pgError('42P01')), true)
  assert.equal(q.isMissingRelation(pgError('42703')), true)
  assert.equal(q.isMissingRelation({ cause: { cause: pgError('42P01') } }), true)
  assert.equal(q.isMissingRelation(pgError('57014')), false)
  assert.equal(q.isMissingRelation(new Error('x')), false)
  assert.equal(q.isMissingRelation(null), false)
})

void test('talk counts add blocked and blocked_stale; other states do not count', () => {
  assert.deepEqual(
    q.hubTalkCountsFrom([
      { state: 'frozen', total: '2' },
      { state: 'blocked', total: '1' },
      { state: 'blocked_stale', total: 3 },
      { state: 'parked', total: '4' },
      { state: 'open', total: '9' },
    ]),
    { frozen: 2, blocked: 4, parked: 4 },
  )
  assert.deepEqual(q.hubTalkCountsFrom([]), { frozen: 0, blocked: 0, parked: 0 })
})

void test('every panel reads on a healthy database', async () => {
  const { db } = fake({
    'from news_memory_events': [{ total: '3' }],
    'from player_contracts': [{ total: '2' }],
    'from front_office_negotiations': [
      { state: 'frozen', total: '1' },
      { state: 'blocked_stale', total: '1' },
    ],
    'from front_office_settings': [
      {
        talks_on: true,
        goals_on: false,
        deadline_on: true,
        talk_cap_usd: '1.25',
        month_cap_usd: '10',
        round_cap: 8,
      },
    ],
    'from club_seasons': [
      {
        id: 1,
        game_title_id: 9,
        title_name: 'NHL 26',
        number: 1,
        starts_at: '2026-09-01T00:00:00Z',
        ends_at: '2026-10-01T00:00:00Z',
      },
      {
        id: 2,
        game_title_id: 10,
        title_name: 'NHL 27',
        number: 2,
        starts_at: '2026-10-02T00:00:00Z',
        ends_at: '2027-01-05T07:00:00Z',
      },
    ],
    'from news_settings': [{ enabled: true }],
    'select s.to_writers': [{ to_writers: true }],
    's.claims_extract': [{ claims_extract: true, claims_to_writers: false }],
    'from news_background_settings': [{ enabled: false }],
    'from news_ai_usage': [{ total: '4.25' }],
    'from matches m': [{ id: '812', played_at: '2026-12-03T05:10:00Z' }],
  })
  const s = await q.loadAdminHubStatus(NOW, db)
  assert.deepEqual(s.claimsWaiting, { state: 'ok', value: 3 })
  assert.deepEqual(s.contractsWaiting, { state: 'ok', value: 2 })
  assert.deepEqual(s.foTalks, { state: 'ok', value: { frozen: 1, blocked: 1, parked: 0 } })
  assert.deepEqual(s.foSwitches, {
    state: 'ok',
    value: { talksOn: true, goalsOn: false, deadlineOn: true },
  })
  assert.deepEqual(s.deadline, {
    state: 'ok',
    value: { label: 'Season 2, NHL 27', endsAt: '2027-01-05T07:00:00.000Z' },
  })
  assert.deepEqual(s.newsDesk, { state: 'ok', value: true })
  assert.deepEqual(s.memoryToWriters, { state: 'ok', value: true })
  assert.deepEqual(s.claimSwitches, { state: 'ok', value: { extract: true, toWriters: false } })
  assert.deepEqual(s.background, { state: 'ok', value: false })
  assert.deepEqual(s.aiSpendUsd, { state: 'ok', value: 4.25 })
  assert.deepEqual(s.lastGame, {
    state: 'ok',
    value: { matchId: 812, playedAt: '2026-12-03T05:10:00.000Z' },
  })
})

void test('a missing table is not_ready and any other failure is error, per panel; the rest still read', async () => {
  const { db } = fake({
    'from front_office_negotiations': pgError('42P01'),
    'from front_office_settings': pgError('42P01'),
    's.claims_extract': pgError('42703'),
    'from news_ai_usage': new Error('connection lost'),
    'from player_contracts': [{ total: '5' }],
  })
  const s = await q.loadAdminHubStatus(NOW, db)
  assert.deepEqual(s.foTalks, { state: 'not_ready' })
  assert.deepEqual(s.foSwitches, { state: 'not_ready' })
  assert.deepEqual(s.claimSwitches, { state: 'not_ready' })
  assert.deepEqual(s.aiSpendUsd, { state: 'error' })
  assert.deepEqual(s.contractsWaiting, { state: 'ok', value: 5 })
})

void test('a switch is ON only for a clear true; a missing row is OFF', async () => {
  const { db } = fake({
    'from news_settings': [{ enabled: 't' }],
    'select s.to_writers': [],
    'from news_background_settings': [{ enabled: 1 }],
    'from front_office_settings': [],
  })
  const s = await q.loadAdminHubStatus(NOW, db)
  assert.deepEqual(s.newsDesk, { state: 'ok', value: false })
  assert.deepEqual(s.memoryToWriters, { state: 'ok', value: false })
  assert.deepEqual(s.background, { state: 'ok', value: false })
  assert.deepEqual(s.foSwitches, {
    state: 'ok',
    value: { talksOn: false, goalsOn: false, deadlineOn: false },
  })
})

void test('no game and no running season are ok with a null value, not an error', async () => {
  const { db } = fake({ 'from matches m': [], 'from club_seasons': [] })
  const s = await q.loadAdminHubStatus(NOW, db)
  assert.deepEqual(s.lastGame, { state: 'ok', value: null })
  assert.deepEqual(s.deadline, { state: 'ok', value: null })
})

void test('a season that has not started yet is not the running one', async () => {
  const { db } = fake({
    'from club_seasons': [
      {
        id: 3,
        game_title_id: 10,
        title_name: 'NHL 27',
        number: 3,
        starts_at: '2027-02-01T00:00:00Z',
        ends_at: null,
      },
    ],
  })
  const s = await q.loadAdminHubStatus(NOW, db)
  assert.deepEqual(s.deadline, { state: 'ok', value: null })
})
