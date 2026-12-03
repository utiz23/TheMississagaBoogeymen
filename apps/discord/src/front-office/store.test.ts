import test from 'node:test'
import assert from 'node:assert/strict'
import {
  SETTINGS_ALL_OFF,
  createFoServiceStore,
  negotiationFromRow,
  settingsFromRow,
  type FoServiceStoreDeps,
  type SqlRunner,
} from './store.ts'

type Call = { text: string; values: unknown[] }

function fakeSql(
  rows: Record<string, unknown>[] = [],
  fail = false,
): { sql: SqlRunner; calls: Call[] } {
  const calls: Call[] = []
  const sql: SqlRunner = async (strings, ...values) => {
    calls.push({ text: strings.join('?').replace(/\s+/g, ' ').trim(), values })
    if (fail) throw new Error('connection refused: secret-host')
    return rows
  }
  return { sql, calls }
}

function deps(over: Partial<FoServiceStoreDeps> & { sql: SqlRunner }): FoServiceStoreDeps {
  return {
    monthNewsSpendUsd: async () => 12.5,
    recordNewsUsage: async () => undefined,
    playerForDiscordUser: async () => null,
    monthlyLimitUsd: 100,
    ...over,
  }
}

void test('settings: a row maps; a switch that is not exactly true is OFF; a bad cap is 0', () => {
  assert.deepEqual(
    settingsFromRow({
      talks_on: true,
      goals_on: 'true',
      deadline_on: null,
      talk_cap_usd: '1.25',
      month_cap_usd: '10.00',
      round_cap: 8,
    }),
    {
      talksOn: true,
      goalsOn: false,
      deadlineOn: false,
      talkCapUsd: 1.25,
      monthCapUsd: 10,
      roundCap: 8,
    },
  )
  assert.equal(settingsFromRow({ talks_on: true, talk_cap_usd: 'abc' }).talkCapUsd, 0)
  assert.equal(settingsFromRow({ talks_on: true, talk_cap_usd: '-1' }).talkCapUsd, 0)
  assert.equal(settingsFromRow({ round_cap: 0 }).roundCap, 8)
  assert.deepEqual(settingsFromRow(undefined), SETTINGS_ALL_OFF)
})

void test('settings: no row, a failed read, and a missing table all mean every switch OFF', async () => {
  const none = createFoServiceStore(deps({ sql: fakeSql([]).sql }))
  assert.deepEqual(await none.getSettings(), SETTINGS_ALL_OFF)
  const errors: string[] = []
  const broken = createFoServiceStore(
    deps({ sql: fakeSql([], true).sql, onSettingsError: (n) => errors.push(n) }),
  )
  assert.deepEqual(await broken.getSettings(), SETTINGS_ALL_OFF)
  // The error is reported by its class name only: no host, no message.
  assert.deepEqual(errors, ['Error'])
})

void test('settings: the read is one SELECT of the one row, nothing else', async () => {
  const f = fakeSql([{ talks_on: true }])
  await createFoServiceStore(deps({ sql: f.sql })).getSettings()
  assert.equal(f.calls.length, 1)
  assert.match(
    f.calls[0]!.text,
    /^select talks_on, goals_on, deadline_on, talk_cap_usd, month_cap_usd, round_cap from front_office_settings where id = 1$/,
  )
})

void test('negotiationFromRow maps columns, dates and nulls, and has no override note', () => {
  const row = {
    id: '7',
    player_id: 42,
    club_season_id: 3,
    origin: 'talks',
    state: 'offered',
    mode: 'self',
    base_contract_id: 100,
    snapshot: { fair: { capHit: 1 } },
    patience: 3,
    rounds_used: 2,
    thread_id: 'T-1',
    opened_at: new Date('2026-12-04T18:00:00Z'),
    last_player_at: null,
    sheet_version: 1,
    sheet_json: { version: 1 },
    sheet_hash: 'abcd1234',
    accepted_at: null,
    accepted_by: null,
    executed_contract_id: null,
    executed_at: null,
    announced_at: null,
    ended_reason: null,
    override_note: 'PRIVATE-NOTE',
  }
  const n = negotiationFromRow(row)
  assert.equal(n.id, 7)
  assert.equal(n.playerId, 42)
  assert.equal(n.openedAt, '2026-12-04T18:00:00.000Z')
  assert.equal(n.lastPlayerAt, null)
  assert.equal(n.executedContractId, null)
  assert.equal(n.sheetHash, 'abcd1234')
  assert.ok(!JSON.stringify(n).includes('PRIVATE-NOTE'))
})

void test('thread lookup: one parameterised SELECT, the newest row; no row is null; the query never selects override_note', async () => {
  const f = fakeSql([])
  const s = createFoServiceStore(deps({ sql: f.sql }))
  assert.equal(await s.getNegotiationByThread('T-9'), null)
  assert.deepEqual(f.calls[0]!.values, ['T-9'])
  assert.match(
    f.calls[0]!.text,
    /from front_office_negotiations where thread_id = \? order by id desc limit 1$/,
  )
  assert.ok(!f.calls[0]!.text.includes('override_note'))
  assert.ok(!f.calls[0]!.text.includes('select *'))
})

void test('spend: an insert of kind, ref and USD to six places; the sums read the same table', async () => {
  const f = fakeSql([{ total: '0.25' }])
  const s = createFoServiceStore(deps({ sql: f.sql }))
  await s.recordSpend({ kind: 'talk', refId: 7, usd: 0.0123456789 })
  assert.match(
    f.calls[0]!.text,
    /^insert into front_office_spend \(kind, ref_id, usd\) values \(\?, \?, \?\)$/,
  )
  assert.deepEqual(f.calls[0]!.values, ['talk', 7, '0.012346'])
  assert.equal(await s.spentOnRef('talk', 7), 0.25)
  assert.match(f.calls[1]!.text, /from front_office_spend where kind = \? and ref_id = \?$/)
  assert.deepEqual(f.calls[1]!.values, ['talk', 7])
  assert.equal(await s.spentSince('2026-12-01T07:00:00.000Z'), 0.25)
  assert.match(f.calls[2]!.text, /where at >= \?::timestamptz$/)
  assert.deepEqual(f.calls[2]!.values, ['2026-12-01T07:00:00.000Z'])
})

void test('spend sums: no rows is 0; a spend write error is thrown (the gate and the recorder decide)', async () => {
  const s = createFoServiceStore(deps({ sql: fakeSql([{ total: null }]).sql }))
  assert.equal(await s.spentSince('2026-12-01T07:00:00.000Z'), 0)
  const bad = createFoServiceStore(deps({ sql: fakeSql([], true).sql }))
  await assert.rejects(bad.recordSpend({ kind: 'dot', refId: null, usd: 0.1 }))
  await assert.rejects(bad.spentOnRef('talk', 1))
})

void test('news month spend: the news desk total and the shared limit', async () => {
  const s = createFoServiceStore(deps({ sql: fakeSql().sql }))
  assert.deepEqual(await s.newsMonthSpend(), { usd: 12.5, limitUsd: 100 })
})

void test('usage rows and sender lookup go to the injected queries', async () => {
  const seen: unknown[] = []
  const s = createFoServiceStore(
    deps({
      sql: fakeSql().sql,
      recordNewsUsage: async (r) => void seen.push(r),
      playerForDiscordUser: async (id) => (id === '111111111111111111' ? { playerId: 42 } : null),
    }),
  )
  await s.recordNewsUsage({
    purpose: 'write',
    model: 'm',
    inputTokens: 1,
    outputTokens: 2,
    cacheReadTokens: 0,
    cacheWriteTokens: 0,
    costUsd: 0.01,
  })
  assert.equal(seen.length, 1)
  assert.equal(await s.playerIdOfDiscordUser('111111111111111111'), 42)
  assert.equal(await s.playerIdOfDiscordUser('222222222222222222'), null)
})
