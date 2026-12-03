import type { FoStore } from '@eanhl/db/front-office'
import type { FoConfig } from './config.ts'
import type { FoDiscordOps } from './discord-ops.ts'
import {
  createGoalInteractions,
  type GoalInteractions,
  type GoalPassState,
  type GoalsDeps,
  type GoalsStore,
} from './goals-flow.ts'
import type { FoServiceStore } from './store.ts'

/**
 * The goals' wiring (F10): the real `GoalsStore` (F5's queries behind the one interface) and the
 * runtime the entry point hands to the router and to the poll step. It is a separate file so the
 * entry point and `store.ts` (shared with the turn handler) change by a few lines only.
 */

/** The queries of `@eanhl/db/queries` the goals use (so a test can pass fakes). */
export interface GoalQueries {
  getClubSeason: (now: Date) => ReturnType<FoStore['getClubSeason']>
  getFoPlayer: FoStore['getPlayer']
  listFoApprovedContracts: FoStore['listApprovedContracts']
  saveGoal: (
    g: Parameters<FoStore['insertGoal']>[0],
    now: Date,
  ) => ReturnType<FoStore['insertGoal']>
  updateGoal: FoStore['updateGoal']
  listOpenGoals: FoStore['listOpenGoals']
  listGoalsFor: FoStore['listGoalsFor']
  listCountedGames: FoStore['listCountedGames']
  listOpenGoalsForCheck: FoStore['listOpenGoalsForCheck']
  loadGoalEvidence: FoStore['loadGoalEvidence']
  applyGoalChecks: FoStore['applyGoalChecks']
}

/** The goals' store: the service store for settings, money and the sender; the queries for the rest. */
export function createGoalsStore(
  base: FoServiceStore,
  q: GoalQueries,
  now: () => Date = () => new Date(),
): GoalsStore {
  return {
    getSettings: () => base.getSettings(),
    recordSpend: (row) => base.recordSpend(row),
    recordNewsUsage: (row) => base.recordNewsUsage(row),
    ...(base.recordSpendAndUsage === undefined
      ? {}
      : { recordSpendAndUsage: base.recordSpendAndUsage.bind(base) }),
    spentOnRef: (kind, refId) => base.spentOnRef(kind, refId),
    spentSince: (sinceIso) => base.spentSince(sinceIso),
    newsMonthSpend: () => base.newsMonthSpend(),
    playerIdOfDiscordUser: (userId) => base.playerIdOfDiscordUser(userId),
    getClubSeason: () => q.getClubSeason(now()),
    getPlayer: (id) => q.getFoPlayer(id),
    listApprovedContracts: () => q.listFoApprovedContracts(),
    insertGoal: (g) => q.saveGoal(g, now()),
    updateGoal: (id, patch) => q.updateGoal(id, patch),
    listOpenGoals: () => q.listOpenGoals(),
    listGoalsFor: (playerId, seasonId) => q.listGoalsFor(playerId, seasonId),
    listCountedGames: (playerId, fromIso) => q.listCountedGames(playerId, fromIso),
    listOpenGoalsForCheck: () => q.listOpenGoalsForCheck(),
    loadGoalEvidence: (goals) => q.loadGoalEvidence(goals),
    applyGoalChecks: (updates) => q.applyGoalChecks(updates),
  }
}

export interface GoalsRuntime {
  deps: GoalsDeps
  interactions: GoalInteractions
}

/**
 * Called once from `startDiscord`, after the config passed: opens the model client and the queries.
 * The Anthropic key is read from the environment by the SDK and never logged.
 */
export async function wireGoals(args: {
  config: FoConfig
  store: FoServiceStore
  ops: FoDiscordOps
  log: (m: string) => void
}): Promise<GoalsRuntime> {
  const { default: Anthropic } = await import('@anthropic-ai/sdk')
  const { anthropicModelCall } = await import('../news/writer.ts')
  const queries = await import('@eanhl/db/queries')
  // Spelled out (not a cast) so the compiler checks every query against the store interface.
  const q: GoalQueries = {
    getClubSeason: (now) => queries.getClubSeason(now),
    getFoPlayer: (id) => queries.getFoPlayer(id),
    listFoApprovedContracts: () => queries.listFoApprovedContracts(),
    saveGoal: (g, now) => queries.saveGoal(g, now),
    updateGoal: (id, patch) => queries.updateGoal(id, patch),
    listOpenGoals: () => queries.listOpenGoals(),
    listGoalsFor: (playerId, seasonId) => queries.listGoalsFor(playerId, seasonId),
    listCountedGames: (playerId, fromIso) => queries.listCountedGames(playerId, fromIso),
    listOpenGoalsForCheck: () => queries.listOpenGoalsForCheck(),
    loadGoalEvidence: (goals) => queries.loadGoalEvidence(goals),
    applyGoalChecks: (updates) => queries.applyGoalChecks(updates),
  }
  const state: GoalPassState = { last: '' }
  const deps: GoalsDeps = {
    store: createGoalsStore(args.store, q),
    ops: args.ops,
    call: anthropicModelCall(new Anthropic(), args.config.model),
    config: args.config,
    log: args.log,
    now: () => new Date(),
    state,
  }
  return { deps, interactions: createGoalInteractions(deps) }
}
