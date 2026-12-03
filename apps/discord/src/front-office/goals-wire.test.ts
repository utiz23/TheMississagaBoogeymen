import test from 'node:test'
import assert from 'node:assert/strict'
import { createGoalsStore, type GoalQueries } from './goals-wire.ts'
import type { FoServiceStore } from './store.ts'

const NOW = new Date('2026-12-10T18:00:00Z')

function fakes() {
  const calls: string[] = []
  const rec =
    <T>(name: string, value: T) =>
    async (...args: unknown[]): Promise<T> => {
      calls.push(`${name}:${JSON.stringify(args)}`)
      return value
    }
  const base = {
    getSettings: rec('base.getSettings', { goalsOn: true }),
    recordSpend: rec('base.recordSpend', undefined),
    recordNewsUsage: rec('base.recordNewsUsage', undefined),
    spentOnRef: rec('base.spentOnRef', 1),
    spentSince: rec('base.spentSince', 2),
    newsMonthSpend: rec('base.newsMonthSpend', { usd: 3, limitUsd: 100 }),
    playerIdOfDiscordUser: rec('base.playerIdOfDiscordUser', 7),
  } as unknown as FoServiceStore
  const q = {
    getClubSeason: rec('q.getClubSeason', null),
    getFoPlayer: rec('q.getFoPlayer', null),
    listFoApprovedContracts: rec('q.listFoApprovedContracts', []),
    saveGoal: rec('q.saveGoal', { id: 1 }),
    updateGoal: rec('q.updateGoal', { id: 1 }),
    listOpenGoals: rec('q.listOpenGoals', []),
    listGoalsFor: rec('q.listGoalsFor', []),
    listCountedGames: rec('q.listCountedGames', []),
    listOpenGoalsForCheck: rec('q.listOpenGoalsForCheck', []),
    loadGoalEvidence: rec('q.loadGoalEvidence', new Map()),
    applyGoalChecks: rec('q.applyGoalChecks', []),
  } as unknown as GoalQueries
  return { base, q, calls }
}

void test('the goals store sends settings, money and the sender to the service store, the rest to the queries', async () => {
  const { base, q, calls } = fakes()
  const s = createGoalsStore(base, q, () => NOW)
  await s.getSettings()
  await s.recordSpend({ kind: 'goal', refId: 4, usd: 0.01 })
  await s.spentOnRef('goal', 4)
  await s.spentSince('2026-12-01T00:00:00Z')
  await s.newsMonthSpend()
  await s.playerIdOfDiscordUser('9')
  await s.getClubSeason()
  await s.getPlayer(3)
  await s.listApprovedContracts()
  await s.insertGoal({
    playerId: 3,
    clubSeasonId: 1,
    setter: 'ray',
    kind: 'points_pg',
    spec: {},
    threadId: null,
  })
  await s.updateGoal(5, { threadId: 't' })
  await s.listOpenGoals()
  await s.listGoalsFor(3, 1)
  await s.listCountedGames(3, '2026-12-01T00:00:00Z')
  await s.listOpenGoalsForCheck()
  await s.loadGoalEvidence([{ id: 5, playerId: 3, fromAt: '2026-12-01T00:00:00Z' }])
  await s.applyGoalChecks([])
  assert.deepEqual(
    calls.map((c) => c.split(':')[0]),
    [
      'base.getSettings',
      'base.recordSpend',
      'base.spentOnRef',
      'base.spentSince',
      'base.newsMonthSpend',
      'base.playerIdOfDiscordUser',
      'q.getClubSeason',
      'q.getFoPlayer',
      'q.listFoApprovedContracts',
      'q.saveGoal',
      'q.updateGoal',
      'q.listOpenGoals',
      'q.listGoalsFor',
      'q.listCountedGames',
      'q.listOpenGoalsForCheck',
      'q.loadGoalEvidence',
      'q.applyGoalChecks',
    ],
  )
  // the clock is passed to the season lookup and to the claim time
  assert.ok(calls.find((c) => c.startsWith('q.getClubSeason'))?.includes(NOW.toISOString()))
  assert.ok(calls.find((c) => c.startsWith('q.saveGoal'))?.includes(NOW.toISOString()))
})
