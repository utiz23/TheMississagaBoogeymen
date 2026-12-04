import test from 'node:test'
import assert from 'node:assert/strict'
import type { FoUsageRow, NegotiationRow } from '@eanhl/db/front-office'
import {
  SETTINGS_ALL_OFF,
  createFoServiceStore,
  isTalkStore,
  type FoQueryFns,
  type FoServiceStoreDeps,
} from './store.ts'

/** A query set whose every function records its name and arguments, and returns a canned value. */
function fakeQ(over: Partial<FoQueryFns> = {}): { q: FoQueryFns; calls: [string, unknown[]][] } {
  const calls: [string, unknown[]][] = []
  const rec =
    <T>(name: string, value: T) =>
    (...args: unknown[]): Promise<T> => {
      calls.push([name, args])
      return Promise.resolve(value)
    }
  const q: FoQueryFns = {
    readSettings: rec('readSettings', { ...SETTINGS_ALL_OFF, talksOn: true }),
    getNegotiationByThread: rec('getNegotiationByThread', null),
    getNegotiation: rec('getNegotiation', null),
    findLiveNegotiation: rec('findLiveNegotiation', null),
    openTalk: rec('openTalk', { ok: false, code: 'exists' } as const),
    updateNegotiation: rec('updateNegotiation', {} as NegotiationRow),
    cancelUnstartedTalk: rec('cancelUnstartedTalk', true),
    setSheet: rec('setSheet', { ok: true } as const),
    acceptSheet: rec('acceptSheet', { ok: true, already: false } as const),
    recordTurn: rec('recordTurn', undefined),
    listTurns: rec('listTurns', []),
    executeAgreedDeal: rec('executeAgreedDeal', { status: 'executed', contractId: 9 } as const),
    getClubSeason: rec('getClubSeason', null),
    getFoPlayer: rec('getFoPlayer', null),
    getFoApprovedContract: rec('getFoApprovedContract', null),
    getCoachWord: rec('getCoachWord', 0 as const),
    listGoalsFor: rec('listGoalsFor', []),
    listCountedGames: rec('listCountedGames', []),
    recordSpend: rec('recordSpend', undefined),
    recordSpendAndUsage: rec('recordSpendAndUsage', undefined),
    recordFoNewsUsage: rec('recordFoNewsUsage', undefined),
    spentOnRef: rec('spentOnRef', 0.25),
    spentSince: rec('spentSince', 0.5),
    auditFo: rec('auditFo', undefined),
    listNegotiationsAdmin: rec('listNegotiationsAdmin', []),
    ...over,
  }
  return { q, calls }
}

const NOW = new Date('2026-12-04T18:00:00.000Z')

function deps(q: FoQueryFns, over: Partial<FoServiceStoreDeps> = {}): FoServiceStoreDeps {
  return {
    q,
    monthNewsSpendUsd: async () => 12.5,
    playerForDiscordUser: async () => null,
    monthlyLimitUsd: 100,
    now: () => NOW,
    ...over,
  }
}

void test('settings: the F5 read is used as it is', async () => {
  const { q } = fakeQ()
  const s = createFoServiceStore(deps(q))
  assert.equal((await s.getSettings()).talksOn, true)
})

void test('settings: a failed read means every switch OFF, and only the error name is reported', async () => {
  const errors: string[] = []
  const { q } = fakeQ({
    readSettings: async () => {
      throw new TypeError('connection refused: secret-host')
    },
  })
  const s = createFoServiceStore(deps(q, { onSettingsError: (n) => errors.push(n) }))
  assert.deepEqual(await s.getSettings(), SETTINGS_ALL_OFF)
  assert.deepEqual(errors, ['TypeError'])
})

void test('the thread lookup and the talk methods go to the F5 functions, with the injected clock', async () => {
  const { q, calls } = fakeQ()
  const s = createFoServiceStore(deps(q))
  assert.equal(await s.getNegotiationByThread('T-9'), null)
  await s.openNegotiation({
    playerId: 1,
    clubSeasonId: 2,
    origin: 'talks',
    mode: 'self',
    baseContractId: null,
    snapshot: {
      fair: { contractType: 'one-way', capHit: 1, seasons: 1, value: 0 },
      ruleVersion: 'x',
      inputs: null,
      at: '',
    },
    threadId: 'T-1',
    patience: 3,
  })
  await s.updateNegotiation(5, { patience: 2 })
  await s.cancelUnstartedTalk(5, 'x')
  await s.executeAgreedDeal(5, 'player')
  await s.getClubSeason()
  await s.audit('fo_test', { target: 'talk 5', summary: 'x' })
  const byName = Object.fromEntries(calls.map(([n, a]) => [n, a]))
  assert.deepEqual(byName['getNegotiationByThread'], ['T-9'])
  assert.equal(byName['openTalk']?.[1], NOW)
  assert.equal(byName['updateNegotiation']?.[2], NOW)
  assert.deepEqual(byName['cancelUnstartedTalk'], [{ talkId: 5, reason: 'x' }, NOW])
  assert.deepEqual(byName['executeAgreedDeal'], [{ talkId: 5, acceptedBy: 'player' }, NOW])
  assert.equal(byName['getClubSeason']?.[0], NOW)
  assert.deepEqual(byName['auditFo'], [{ kind: 'fo_test', target: 'talk 5', summary: 'x' }, NOW])
})

void test('spend: the F5 writes and sums are used; a write error is thrown (the gate and the recorder decide)', async () => {
  const { q, calls } = fakeQ()
  const s = createFoServiceStore(deps(q))
  await s.recordSpend({ kind: 'talk', refId: 7, usd: 0.0123 })
  assert.deepEqual(calls[0], ['recordSpend', [{ kind: 'talk', refId: 7, usd: 0.0123 }, NOW]])
  assert.equal(await s.spentOnRef('talk', 7), 0.25)
  assert.equal(await s.spentSince('2026-12-01T07:00:00.000Z'), 0.5)
  const usage: FoUsageRow = {
    purpose: 'write',
    model: 'm',
    inputTokens: 1,
    outputTokens: 2,
    cacheReadTokens: 0,
    cacheWriteTokens: 0,
    costUsd: 0.01,
  }
  await s.recordSpendAndUsage?.({ kind: 'talk', refId: 7, usage })
  assert.deepEqual(calls.at(-1), ['recordSpendAndUsage', [{ kind: 'talk', refId: 7, usage }, NOW]])
  await s.recordNewsUsage(usage)
  assert.equal(calls.at(-1)?.[0], 'recordFoNewsUsage')
  const bad = createFoServiceStore(
    deps(
      fakeQ({
        recordSpend: async () => {
          throw new Error('db down')
        },
      }).q,
    ),
  )
  await assert.rejects(bad.recordSpend({ kind: 'dot', refId: null, usd: 0.1 }))
})

void test('news month spend: the news desk total and the shared limit', async () => {
  const s = createFoServiceStore(deps(fakeQ().q))
  assert.deepEqual(await s.newsMonthSpend(), { usd: 12.5, limitUsd: 100 })
})

void test('sender lookup goes to the injected query', async () => {
  const s = createFoServiceStore(
    deps(fakeQ().q, {
      playerForDiscordUser: async (id) => (id === '111111111111111111' ? { playerId: 42 } : null),
    }),
  )
  assert.equal(await s.playerIdOfDiscordUser('111111111111111111'), 42)
  assert.equal(await s.playerIdOfDiscordUser('222222222222222222'), null)
})

void test('the pass reads recent talks through the admin list', async () => {
  const { q, calls } = fakeQ()
  await createFoServiceStore(deps(q)).listTalksForPass()
  assert.deepEqual(calls[0], ['listNegotiationsAdmin', [200]])
})

void test('isTalkStore: the real store has the talk methods; a skeleton store does not', () => {
  assert.equal(isTalkStore(createFoServiceStore(deps(fakeQ().q))), true)
  const skeleton = { getSettings: async () => SETTINGS_ALL_OFF } as never
  assert.equal(isTalkStore(skeleton), false)
})

void test('listCountedGames passes the player and the season start through (talk v2: his own numbers)', async () => {
  const { q, calls } = fakeQ()
  const store = createFoServiceStore(deps(q))
  const games = await store.listCountedGames(42, '2026-11-19T07:00:00.000Z')
  assert.deepEqual(games, [])
  assert.deepEqual(calls.at(-1), ['listCountedGames', [42, '2026-11-19T07:00:00.000Z']])
})
