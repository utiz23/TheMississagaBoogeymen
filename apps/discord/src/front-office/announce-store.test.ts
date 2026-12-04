import test from 'node:test'
import assert from 'node:assert/strict'
import { createAnnounceStore, type AnnounceStore } from './announce-store.ts'
import type { SqlRunner } from './store.ts'

/** A SQL runner that keeps each statement (text with ? for values) and answers from a script. */
function fakeSql(answers: Record<string, unknown>[][]): {
  sql: SqlRunner
  seen: { text: string; values: unknown[] }[]
} {
  const seen: { text: string; values: unknown[] }[] = []
  let i = 0
  const sql: SqlRunner = async (strings, ...values) => {
    seen.push({ text: strings.join('?'), values })
    return answers[i++] ?? []
  }
  return { sql, seen }
}

const base = (): Parameters<typeof createAnnounceStore>[0]['base'] => ({
  claimAnnouncements: async () => [],
  recordSpend: async () => {},
  recordNewsUsage: async () => {},
  getSettings: async () => {
    throw new Error('not used')
  },
  spentOnRef: async () => 0,
  spentSince: async () => 0,
  newsMonthSpend: async () => ({ usd: 0, limitUsd: 1 }),
})

function store(answers: Record<string, unknown>[][]): {
  s: AnnounceStore
  seen: ReturnType<typeof fakeSql>['seen']
} {
  const { sql, seen } = fakeSql(answers)
  return { s: createAnnounceStore({ sql, base: base(), audit: async () => {} }), seen }
}

void test('claimChanges claims only reversed (announced before) and overridden (never announced) talks, one UPDATE ... RETURNING each, skip locked', async () => {
  const { s, seen } = store([[], []])
  await s.claimChanges(5)
  assert.equal(seen.length, 2)
  const [rev, ovr] = seen
  assert.match(
    rev?.text ?? '',
    /update front_office_negotiations as n\s+set undo_announced_at = now\(\), updated_at = now\(\)/,
  )
  assert.match(
    rev?.text ?? '',
    /q\.state = 'reversed' and q\.announced_at is not null\s+and q\.undo_announced_at is null/,
  )
  assert.match(rev?.text ?? '', /for update skip locked/)
  assert.doesNotMatch(rev?.text ?? '', /ended_reason/, 'the undo claim leaves ended_reason alone')
  assert.deepEqual(rev?.values, [5])
  assert.match(ovr?.text ?? '', /set announced_at = now\(\)/)
  assert.match(ovr?.text ?? '', /q\.state = 'overridden' and q\.announced_at is null/)
  assert.match(ovr?.text ?? '', /for update skip locked/)
  for (const q of seen) {
    assert.ok(
      !/snapshot|override_note|gm_note|sheet_json/.test(q.text),
      'no private column is read',
    )
    assert.ok(!/state = 'executed'/.test(q.text), "executed talks are F5's claim")
    assert.ok(
      q.text.includes("coalesce(nullif(btrim(pp.player_name), ''), p.gamertag) as name"),
      'the site display name is read',
    )
  }
})

void test('claimChanges maps rows: an undo carries no terms, an override carries the deal, an unknown press level is out', async () => {
  const { s } = store([
    [
      {
        id: '7',
        player_id: 10,
        thread_id: 'T',
        gamertag: 'Player A',
        name: 'Site A',
        press_level: 'easy',
        contract_type: null,
      },
    ],
    [
      {
        id: 8,
        player_id: 11,
        thread_id: null,
        gamertag: 'Player B',
        press_level: 'weird',
        contract_type: 'two-way',
        cap_hit: '850000',
        length_years: '1',
      },
      {
        id: 9,
        player_id: 12,
        thread_id: null,
        gamertag: 'Player C',
        name: '  ',
        press_level: 'full',
        contract_type: null,
      },
    ],
  ])
  const rows = await s.claimChanges(5)
  // the name is the site display name; a missing or blank one reads as the gamertag
  assert.deepEqual(
    rows.map((r) => r.name),
    ['Site A', 'Player B', 'Player C'],
  )
  assert.deepEqual(rows, [
    {
      id: 7,
      playerId: 10,
      kind: 'reversed',
      threadId: 'T',
      gamertag: 'Player A',
      name: 'Site A',
      pressLevel: 'easy',
      deal: null,
    },
    {
      id: 8,
      playerId: 11,
      kind: 'overridden',
      threadId: null,
      gamertag: 'Player B',
      name: 'Player B',
      pressLevel: 'out',
      deal: { contractType: 'two-way', capHit: 850000, lengthYears: 1 },
    },
    {
      id: 9,
      playerId: 12,
      kind: 'overridden',
      threadId: null,
      gamertag: 'Player C',
      name: 'Player C',
      pressLevel: 'full',
      deal: null,
    },
  ])
})

void test('claimChanges with a bad limit runs nothing', async () => {
  const { s, seen } = store([])
  assert.deepEqual(await s.claimChanges(0), [])
  assert.deepEqual(await s.claimChanges(1.5), [])
  assert.equal(seen.length, 0)
})

void test('the announcement store passes the one-transaction spend call through (spend row and usage row together)', async () => {
  const calls: unknown[] = []
  const { sql } = fakeSql([])
  const s = createAnnounceStore({
    sql,
    base: {
      ...base(),
      recordSpend: () => Promise.reject(new Error('two-statement path used: recordSpend')),
      recordNewsUsage: () => Promise.reject(new Error('two-statement path used: recordNewsUsage')),
      recordSpendAndUsage: (a) => {
        calls.push(a)
        return Promise.resolve()
      },
    },
    audit: () => Promise.resolve(),
  })
  assert.equal(typeof s.recordSpendAndUsage, 'function')
  const usage = {
    purpose: 'write' as const,
    model: 'claude-sonnet-5-5',
    inputTokens: 1,
    outputTokens: 2,
    cacheReadTokens: 0,
    cacheWriteTokens: 0,
    costUsd: 0.01,
  }
  await s.recordSpendAndUsage?.({ kind: 'announce', refId: null, usage })
  assert.deepEqual(calls, [{ kind: 'announce', refId: null, usage }])
})
