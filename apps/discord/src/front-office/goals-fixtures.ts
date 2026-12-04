import type {
  CountedGame,
  FoClubSeason,
  FoContract,
  FoPlayer,
  FoPressLevel,
  GoalPatch,
  GoalRow,
  GoalSpec,
  GoalStatus,
  NewGoal,
  OpenGoalRow,
} from '@eanhl/db/front-office'
import type { BotMessage } from '../bot-rest.ts'
import type { Usage } from '../news/cost.ts'
import type { ModelCall } from '../news/writer.ts'
import type { FoBotId, FoConfig } from './config.ts'
import type { FoDiscordOps } from './discord-ops.ts'
import type { GoalsDeps, GoalsStore } from './goals-flow.ts'

/**
 * Fakes for the goal tests (F10): an in-memory goals store that guards like the real queries
 * (`updateGoal` and `applyGoalChecks` change only a `proposed` or `active` goal), a recording
 * Discord ops, and a scripted model. Placeholder names only; nothing here touches a database,
 * Discord or a model.
 */

export const T0 = Date.parse('2026-12-10T18:00:00Z')
export const iso = (ms: number): string => new Date(ms).toISOString()
export const DAY = 86_400_000
export const HOUR = 3_600_000

export const CHANNEL = '222222222222222222'
export const GM_USER = '444444444444444444'

export const SEASON: FoClubSeason = {
  id: 7,
  label: 'Season 3',
  index: 2,
  startsAt: iso(T0 - 40 * DAY),
  endsAt: iso(T0 + 30 * DAY),
}

export const CONFIG = {
  channelId: CHANNEL,
  mode: 'live',
  gmUserId: GM_USER,
} as const satisfies Pick<FoConfig, 'channelId' | 'mode' | 'gmUserId'>

export const player = (
  id: number,
  pressLevel: FoPressLevel = 'full',
  over: Partial<FoPlayer> = {},
): FoPlayer => ({
  id,
  gamertag: `gt_player_${String.fromCharCode(64 + id)}`,
  name: `Player ${String.fromCharCode(64 + id)}`,
  discordId: `9000000000000000${String(id).padStart(2, '0')}`,
  pressLevel,
  isMember: true,
  ...over,
})

export const contract = (playerId: number, capHit = 4_000_000): FoContract => ({
  id: 100 + playerId,
  playerId,
  contractType: 'one-way',
  capHit,
  lengthYears: 2,
  signedIndex: 1,
})

/** `n` forward games, one every `everyDays` days, the last `lastDaysAgo` days before T0. */
export function games(
  n: number,
  o: {
    goals?: number
    assists?: number
    pim?: number
    position?: 'F' | 'D' | 'G'
    saves?: number
    shotsAgainst?: number
    lastDaysAgo?: number
    everyDays?: number
  } = {},
): CountedGame[] {
  const every = o.everyDays ?? 1
  const last = o.lastDaysAgo ?? 1
  const out: CountedGame[] = []
  for (let i = 0; i < n; i++) {
    out.push({
      playedAt: iso(T0 - (last + (n - 1 - i) * every) * DAY),
      goals: o.goals ?? 1,
      assists: o.assists ?? 1,
      pim: o.pim ?? 0,
      position: o.position ?? 'F',
      saves: o.saves ?? 0,
      shotsAgainst: o.shotsAgainst ?? 0,
    })
  }
  return out
}

export const SPEC: GoalSpec = {
  kind: 'points_pg',
  target: 2.1,
  games: 8,
  days: 21,
  basis: { perGame: 2, games: 20 },
}

export class FakeGoalsStore {
  goalsAll: GoalRow[] = []
  players = new Map<number, FoPlayer>()
  contracts: FoContract[] = []
  gamesOf = new Map<number, CountedGame[]>()
  discord = new Map<string, number>()
  settings = {
    talksOn: true,
    goalsOn: true,
    deadlineOn: false,
    talkCapUsd: 1.25,
    monthCapUsd: 10,
    roundCap: 8,
  }
  season: FoClubSeason | null = SEASON
  spendRows: { kind: string; refId: number | null; usd: number }[] = []
  usageRows: unknown[] = []
  news = { usd: 0, limitUsd: 100 }
  monthSpent = 0
  calls: string[] = []
  /** Methods named here throw (a failed read). */
  failing = new Set<string>()
  private nextId = 1
  clock = { now: T0 }

  add(p: FoPlayer, capHit = 4_000_000, g: CountedGame[] = games(6)): this {
    this.players.set(p.id, p)
    this.contracts.push(contract(p.id, capHit))
    this.gamesOf.set(p.id, g)
    if (p.discordId !== null) this.discord.set(p.discordId, p.id)
    return this
  }

  /** Put a goal row in the store directly. */
  seed(over: Partial<GoalRow> & { playerId: number }): GoalRow {
    const g: GoalRow = {
      id: this.nextId++,
      clubSeasonId: SEASON.id,
      setter: 'ray',
      kind: 'points_pg',
      spec: SPEC,
      status: 'proposed',
      fromAt: null,
      result: null,
      threadId: 'thread-seed',
      proposedAt: iso(T0 - HOUR),
      decidedAt: null,
      checkedAt: null,
      ...over,
    }
    this.goalsAll.push(g)
    return g
  }

  goal(id: number): GoalRow {
    const g = this.goalsAll.find((x) => x.id === id)
    if (g === undefined) throw new Error(`no goal ${String(id)}`)
    return g
  }

  private hit(name: string): void {
    this.calls.push(name)
    if (this.failing.has(name)) throw new Error(`${name} failed`)
  }

  readonly store: GoalsStore = {
    getSettings: async () => {
      this.hit('getSettings')
      return { ...this.settings }
    },
    getClubSeason: async () => {
      this.hit('getClubSeason')
      return this.season
    },
    getPlayer: async (id) => {
      this.hit('getPlayer')
      return this.players.get(id) ?? null
    },
    listApprovedContracts: async () => {
      this.hit('listApprovedContracts')
      return [...this.contracts]
    },
    insertGoal: async (g: NewGoal) => {
      this.hit('insertGoal')
      const row: GoalRow = {
        id: this.nextId++,
        ...g,
        status: 'proposed',
        fromAt: null,
        result: null,
        proposedAt: iso(this.clock.now),
        decidedAt: null,
        checkedAt: null,
      }
      this.goalsAll.push(row)
      return { ...row }
    },
    updateGoal: async (id: number, patch: GoalPatch) => {
      this.hit('updateGoal')
      const g = this.goal(id)
      if (g.status === 'proposed' || g.status === 'active') Object.assign(g, patch)
      return { ...g }
    },
    listOpenGoals: async () => {
      this.hit('listOpenGoals')
      return this.goalsAll.filter(open).map((g) => ({ ...g }))
    },
    listGoalsFor: async (playerId: number, clubSeasonId: number) => {
      this.hit('listGoalsFor')
      return this.goalsAll
        .filter((g) => g.playerId === playerId && g.clubSeasonId === clubSeasonId)
        .map((g) => ({ ...g }))
    },
    listCountedGames: async (playerId: number, fromIso: string) => {
      this.hit('listCountedGames')
      return (this.gamesOf.get(playerId) ?? []).filter((g) => g.playedAt >= fromIso)
    },
    listOpenGoalsForCheck: async (): Promise<OpenGoalRow[]> => {
      this.hit('listOpenGoalsForCheck')
      return this.goalsAll.filter(open).map((g) => ({
        ...g,
        pressLevel: this.players.get(g.playerId)?.pressLevel ?? 'full',
      }))
    },
    loadGoalEvidence: async (goals) => {
      this.hit('loadGoalEvidence')
      const m = new Map<number, { fromAt: string; games: CountedGame[] }>()
      for (const g of goals) {
        m.set(g.id, {
          fromAt: g.fromAt,
          games: (this.gamesOf.get(g.playerId) ?? []).filter((x) => x.playedAt >= g.fromAt),
        })
      }
      return m
    },
    applyGoalChecks: async (updates) => {
      this.hit('applyGoalChecks')
      const changed: number[] = []
      for (const u of updates) {
        const g = this.goal(u.id)
        if (g.status !== 'proposed' && g.status !== 'active') continue
        g.status = u.status
        g.result = u.result
        g.checkedAt = u.checkedAt
        changed.push(u.id)
      }
      return changed
    },
    recordSpend: async (row) => {
      this.hit('recordSpend')
      this.spendRows.push({ kind: row.kind, refId: row.refId, usd: row.usd })
    },
    recordNewsUsage: async (row) => {
      this.hit('recordNewsUsage')
      this.usageRows.push(row)
    },
    spentOnRef: async () => {
      this.hit('spentOnRef')
      return 0
    },
    spentSince: async () => {
      this.hit('spentSince')
      return this.monthSpent
    },
    newsMonthSpend: async () => {
      this.hit('newsMonthSpend')
      return { ...this.news }
    },
    playerIdOfDiscordUser: async (userId: string) => {
      this.hit('playerIdOfDiscordUser')
      return this.discord.get(userId) ?? null
    },
  }
}

const open = (g: GoalRow): boolean => g.status === 'proposed' || g.status === 'active'

export interface Sent {
  bot: FoBotId
  channelId: string
  msg: BotMessage
  id: string
}

export class FakeOps {
  sent: Sent[] = []
  threads: { bot: FoBotId; channelId: string; messageId: string; name: string; id: string }[] = []
  joins: { bot: FoBotId; threadId: string }[] = []
  /** FIX-G: every typing indicator asked for. */
  typings: { bot: FoBotId; channelId: string }[] = []
  /** Calls named here throw. */
  failing = new Set<'send' | 'thread' | 'join'>()
  failSendAfter = Number.POSITIVE_INFINITY
  private n = 0

  readonly ops: FoDiscordOps = {
    send: async (bot, channelId, msg) => {
      if (this.failing.has('send') || this.sent.length >= this.failSendAfter) {
        throw new Error('send failed')
      }
      const id = `msg-${String(++this.n)}`
      this.sent.push({ bot, channelId, msg, id })
      return id
    },
    edit: async () => undefined,
    thread: async (bot, channelId, messageId, name) => {
      if (this.failing.has('thread')) throw new Error('thread failed')
      const id = `thread-${String(++this.n)}`
      this.threads.push({ bot, channelId, messageId, name, id })
      return id
    },
    join: async (bot, threadId) => {
      if (this.failing.has('join')) throw new Error('join failed')
      this.joins.push({ bot, threadId })
    },
    typing: async (bot, channelId) => {
      this.typings.push({ bot, channelId })
    },
  }

  inThread(threadId: string): Sent[] {
    return this.sent.filter((s) => s.channelId === threadId)
  }
}

const USAGE: Usage = { input_tokens: 1000, output_tokens: 100 }

/** A scripted model: the replies in order; it throws when the script runs out. Counts every call. */
export function scriptedModel(...replies: unknown[]): { call: ModelCall; count: () => number } {
  let i = 0
  return {
    call: async () => {
      if (i >= replies.length) throw new Error('the script ran out')
      const json = replies[i++]
      return { json, refused: false, model: 'claude-sonnet-5-5', usage: USAGE }
    },
    count: () => i,
  }
}

/** A model that fails every call: every line becomes a fixed template. */
export const failingModel = (): { call: ModelCall; count: () => number } => {
  let n = 0
  return {
    call: async () => {
      n++
      throw new Error('model down')
    },
    count: () => n,
  }
}

export interface Rig {
  fake: FakeGoalsStore
  fops: FakeOps
  model: { call: ModelCall; count: () => number }
  deps: GoalsDeps
  logs: string[]
  clock: { now: number }
}

export function rig(model: { call: ModelCall; count: () => number } = failingModel()): Rig {
  const fake = new FakeGoalsStore()
  const fops = new FakeOps()
  const logs: string[] = []
  const clock = fake.clock
  const deps: GoalsDeps = {
    store: fake.store,
    ops: fops.ops,
    call: model.call,
    config: CONFIG,
    log: (m) => logs.push(m),
    now: () => new Date(clock.now),
  }
  return { fake, fops, model, deps, logs, clock }
}
