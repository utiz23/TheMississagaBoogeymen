import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import {
  createAnnounceStore,
  UNDO_ANNOUNCED,
  UNDO_REASON,
  type AnnounceStore,
} from './announce-store.ts'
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

void test('the undo marker is the text F5 writes when it reverses a talk', () => {
  const src = readFileSync(
    new URL('../../../../packages/db/src/queries/front-office-exec.ts', import.meta.url),
    'utf8',
  )
  assert.ok(src.includes(`set state = 'reversed', ended_reason = '${UNDO_REASON}'`))
  assert.equal(UNDO_ANNOUNCED, `${UNDO_REASON} (announced)`)
})

void test('claimChanges claims only reversed (announced before) and overridden (never announced) talks, one UPDATE ... RETURNING each, skip locked', async () => {
  const { s, seen } = store([[], []])
  await s.claimChanges(5)
  assert.equal(seen.length, 2)
  const [rev, ovr] = seen
  assert.match(rev?.text ?? '', /update front_office_negotiations as n\s+set ended_reason = \?/)
  assert.match(rev?.text ?? '', /q\.state = 'reversed' and q\.announced_at is not null/)
  assert.match(rev?.text ?? '', /q\.ended_reason = \?/)
  assert.match(rev?.text ?? '', /for update skip locked/)
  assert.deepEqual(rev?.values, [UNDO_ANNOUNCED, UNDO_REASON, 5])
  assert.match(ovr?.text ?? '', /set announced_at = now\(\)/)
  assert.match(ovr?.text ?? '', /q\.state = 'overridden' and q\.announced_at is null/)
  assert.match(ovr?.text ?? '', /for update skip locked/)
  for (const q of seen) {
    assert.ok(
      !/snapshot|override_note|gm_note|sheet_json/.test(q.text),
      'no private column is read',
    )
    assert.ok(!/state = 'executed'/.test(q.text), "executed talks are F5's claim")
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
        press_level: 'full',
        contract_type: null,
      },
    ],
  ])
  const rows = await s.claimChanges(5)
  assert.deepEqual(rows, [
    {
      id: 7,
      playerId: 10,
      kind: 'reversed',
      threadId: 'T',
      gamertag: 'Player A',
      pressLevel: 'easy',
      deal: null,
    },
    {
      id: 8,
      playerId: 11,
      kind: 'overridden',
      threadId: null,
      gamertag: 'Player B',
      pressLevel: 'out',
      deal: { contractType: 'two-way', capHit: 850000, lengthYears: 1 },
    },
    {
      id: 9,
      playerId: 12,
      kind: 'overridden',
      threadId: null,
      gamertag: 'Player C',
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
