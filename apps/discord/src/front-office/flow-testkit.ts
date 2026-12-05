import {
  FO_LIMITS,
  sheetHash,
  validateSheet,
  type AcceptedBy,
  type CountedGame,
  type ExecResult,
  type FoClubSeason,
  type FoContract,
  type FoPlayer,
  type FoSettings,
  type GoalRow,
  type NegotiationPatch,
  type NegotiationRow,
  type NegotiationState,
  type Snapshot,
  type TurnRow,
} from '@eanhl/db/front-office'
import type { BotMessage } from '../bot-rest.ts'
import type { Usage } from '../news/cost.ts'
import type { ModelCall } from '../news/writer.ts'
import { loadFoConfig, type FoBotId, type FoConfig } from './config.ts'
import type { FoDiscordOps } from './discord-ops.ts'
import type { FoCtx } from './gateway.ts'
import { INTENT_SCHEMA } from './intent.ts'
import { FO_LINE_SCHEMA } from './prompts.ts'
import { createFoRuntime, type FoRuntime } from './flow.ts'
import type { FoTalkStore, TalkPassRow } from './store.ts'
import type { FoFlowDeps } from './turn.ts'
import type { CapSheetRead, CapSheetView, FairDealRead, FoWebClient } from './web.ts'
import { SCREEN_SCHEMA } from '../press/hard-lines.ts'

/**
 * A test kit for the F9 flow (and the simulator of F15 to reuse): an in-memory talk store that
 * keeps the rules of the F5 queries that the flow leans on (one talk per player per season, the
 * guarded update, a sheet needs a real hash and a legal sheet, accept and execute are idempotent),
 * recorded Discord posts, a scripted web client and a scripted model. No database, no Discord, no
 * network, no real model call. Names are placeholders ("Player A").
 */

export const GUILD = '111111111111111111'
export const CHANNEL = '222222222222222222'
export const GM = '444444444444444444'
export const PLAYER_DISCORD = '666666666666666666'
export const MATE_DISCORD = '777777777777777777'
export const PLAYER_ID = 42
export const MATE_ID = 43
export const SEASON_ID = 27
export const BASE_CONTRACT_ID = 100

export const SENTINEL = {
  ceiling: 'SENTINEL-CEILING-93117',
  note: 'SENTINEL-NOTE-52219',
}

/**
 * The test config. `engine`: the older test files run the fixed ladder (talk v2), which is also the
 * fallback of the card engine; the talk v3 tests and the simulator pass `cards`.
 */
export function testConfig(
  mode: 'trial' | 'live' = 'live',
  engine: 'cards' | 'ladder' = 'ladder',
): FoConfig {
  const r = loadFoConfig({
    FO_MODE: mode,
    FO_TALK_ENGINE: engine,
    FO_TOKEN_RAY: 'SECRET-ray',
    FO_TOKEN_DOT: 'SECRET-dot',
    FO_TOKEN_BUNK: 'SECRET-bunk',
    FO_TOKEN_HAL: 'SECRET-hal',
    FO_TOKEN_SULLY: 'SECRET-sully',
    FO_GUILD_ID: GUILD,
    FO_TEST_CHANNEL_ID: CHANNEL,
    FO_LIVE_CHANNEL_ID: CHANNEL,
    FO_GM_USER_ID: GM,
    DISCORD_INTERNAL_TOKEN: 'x'.repeat(32),
    WEB_INTERNAL_URL: 'http://web:3000',
    ANTHROPIC_API_KEY: 'sk-ant-SECRET',
  })
  if (!r.ok) throw new Error(r.problems.join('; '))
  return r.config
}

export const SNAPSHOT: Snapshot = {
  fair: { contractType: 'one-way', capHit: 4_000_000, seasons: 3, value: 0.4 },
  ruleVersion: 'contracts-v2.1',
  inputs: { noHistory: false, ppg: 1.8, savePct: null, games: 40, winRate: 0.55 },
  at: '2026-12-01T00:00:00.000Z',
}

export const SETTINGS_ON: FoSettings = {
  talksOn: true,
  goalsOn: false,
  deadlineOn: false,
  talkCapUsd: FO_LIMITS.talkCapUsd,
  monthCapUsd: FO_LIMITS.monthCapUsd,
  roundCap: FO_LIMITS.roundCap,
}

export function capSheet(over: Partial<CapSheetView> = {}): CapSheetView {
  return {
    currentIndex: 5,
    currentLabel: 'Season 2, NHL 27',
    cap: 104_000_000,
    payroll: 84_250_000,
    capSpace: 19_750_000,
    payrollBySeason: Array.from({ length: 8 }, (_, k) => ({
      k,
      label: `Season ${String(2 + k)}, NHL 27`,
      payroll: 84_250_000 - k * 6_000_000,
      space: 19_750_000 + k * 6_000_000,
    })),
    deals: [
      {
        ownerKey: 'p42',
        playerId: PLAYER_ID,
        name: 'Player A',
        isAi: false,
        contractType: 'one-way',
        capHit: 3_500_000,
        lengthYears: 3,
        signedIndex: 4,
        yearsLeft: 2,
      },
      {
        ownerKey: 'p43',
        playerId: MATE_ID,
        name: 'Player B',
        isAi: false,
        contractType: 'one-way',
        capHit: 5_000_000,
        lengthYears: 2,
        signedIndex: 5,
        yearsLeft: 2,
      },
      {
        ownerKey: 'ai:lehmann',
        playerId: null,
        name: 'Lehmann',
        isAi: true,
        contractType: 'two-way',
        capHit: 900_000,
        lengthYears: 1,
        signedIndex: 5,
        yearsLeft: 1,
      },
    ],
    ...over,
  }
}

// ── Discord ───────────────────────────────────────────────────────────────

export interface Post {
  bot: FoBotId
  channel: string
  msg: BotMessage
}

export function fakeOps(): FoDiscordOps & {
  posts: Post[]
  threads: string[]
  joins: [FoBotId, string][]
  /** FIX-G: every typing indicator asked for. */
  typings: [FoBotId, string][]
  /** Make the next `thread` call fail. */
  failThread: { on: boolean }
  /** Make `send` fail. */
  failSend: { on: boolean }
} {
  const posts: Post[] = []
  const threads: string[] = []
  const joins: [FoBotId, string][] = []
  const typings: [FoBotId, string][] = []
  const failThread = { on: false }
  const failSend = { on: false }
  let n = 1000
  return {
    posts,
    threads,
    joins,
    typings,
    failThread,
    failSend,
    send: async (bot, channel, msg) => {
      if (failSend.on) throw new Error('Discord bot HTTP 500')
      posts.push({ bot, channel, msg })
      return String(++n)
    },
    edit: async () => undefined,
    thread: async (_bot, _channel, _messageId, name) => {
      if (failThread.on) throw new Error('Discord bot HTTP 500')
      threads.push(name)
      return `9${String(++n)}`.padEnd(18, '0')
    },
    join: async (bot, thread) => void joins.push([bot, thread]),
    typing: async (bot, channel) => void typings.push([bot, channel]),
  }
}

export const textsOf = (ops: { posts: Post[] }, bot?: FoBotId): string[] =>
  ops.posts.filter((p) => bot === undefined || p.bot === bot).map((p) => p.msg.content)

// ── web ───────────────────────────────────────────────────────────────────

export function fakeWeb(
  state: { fair: FairDealRead; cap: CapSheetRead } = {
    fair: { status: 'ok', snapshot: SNAPSHOT },
    cap: { status: 'ok', sheet: capSheet() },
  },
): FoWebClient & { state: typeof state; calls: string[] } {
  const calls: string[] = []
  return {
    state,
    calls,
    fairDeal: async (id) => (calls.push(`fair:${String(id)}`), state.fair),
    capSheet: async () => (calls.push('cap'), state.cap),
  }
}

// ── the model ─────────────────────────────────────────────────────────────

const USAGE: Usage = { input_tokens: 800, output_tokens: 80 }

export interface ModelScript {
  /** The raw intent JSON for a player text. Default: a plain chat. */
  intent: (text: string) => Record<string, unknown>
  /** The screen verdict for a player text. Default: nothing wrong. */
  insult: (text: string) => 'none' | 'mild' | 'strong' | 'severe'
  offLimits: (text: string) => boolean
  /** A good line for a write call, by the user prompt; null = an empty answer (the writer then uses the template). */
  line: (user: string) => string | null
  /** Every request, for prompt checks. */
  requests: Parameters<ModelCall>[0][]
  failAll: boolean
}

export function scriptedModel(over: Partial<ModelScript> = {}): ModelScript & {
  fast: ModelCall
  main: ModelCall
} {
  const s: ModelScript = {
    intent: () => ({ kind: 'chat', capHit: 0, seasons: 0, reasons: [], asksAbout: 'none' }),
    insult: () => 'none',
    offLimits: () => false,
    line: () => null,
    requests: [],
    failAll: false,
    ...over,
  }
  const textOf = (user: string): string => {
    const m = /"""\n([\s\S]*?)\n"""/.exec(user)
    return m?.[1] ?? ''
  }
  const make =
    (model: string): ModelCall =>
    async (req) => {
      s.requests.push(req)
      if (s.failAll) throw new Error('model down')
      if (req.schema === INTENT_SCHEMA) {
        return { json: s.intent(textOf(req.user)), refused: false, model, usage: USAGE }
      }
      if (req.schema === SCREEN_SCHEMA) {
        const t = textOf(req.user)
        return {
          json: {
            offLimits: s.offLimits(t),
            insult: s.insult(t),
            praise: 'none',
            target: 'none',
            addressedTo: 'none',
          },
          refused: false,
          model,
          usage: USAGE,
        }
      }
      if (req.schema === FO_LINE_SCHEMA) {
        const line = s.line(req.user)
        return { json: line === null ? null : { line }, refused: false, model, usage: USAGE }
      }
      // the review of a line
      return { json: { ok: true, problems: [] }, refused: false, model, usage: USAGE }
    }
  return Object.assign(s, { fast: make('claude-haiku-5-5'), main: make('claude-sonnet-5-5') })
}

// ── the store ─────────────────────────────────────────────────────────────

const FINAL = new Set<NegotiationState>(['executed', 'reversed', 'overridden', 'cancelled'])
const FORBIDDEN_TARGET = new Set<NegotiationState>([
  'executed',
  'accepted',
  'reversed',
  'overridden',
  'cancelled',
])

export interface FakeStoreState {
  settings: FoSettings
  season: FoClubSeason
  players: Map<number, FoPlayer>
  discord: Map<string, number>
  contract: FoContract | null
  coach: -1 | 0 | 1
  goals: GoalRow[]
  /** Counted games of the case player this season (his own numbers for the "why" lines). */
  games: CountedGame[]
  talks: Map<number, NegotiationRow>
  turns: TurnRow[]
  spend: { kind: string; refId: number | null; usd: number; at: string }[]
  usage: { purpose: string; model: string; costUsd: number }[]
  audits: { kind: string; target: string; summary: string }[]
  /** Deals written by an execution (the real store writes `player_contracts`). */
  dealsWritten: { talkId: number; terms: unknown; contractId: number }[]
  newsSpendUsd: number
  limitUsd: number
  /** Force an execution result (a stale base deal, a cap failure). */
  execForce: ExecResult | null
  /** Count of every call of `executeAgreedDeal`. */
  execCalls: number
  nextId: number
}

export function fakeStore(over: Partial<FakeStoreState> = {}, now: () => Date = () => new Date()) {
  const st: FakeStoreState = {
    settings: SETTINGS_ON,
    season: {
      id: SEASON_ID,
      label: 'Season 2, NHL 27',
      index: 5,
      startsAt: '2026-11-19T07:00:00.000Z',
      endsAt: '2027-01-14T07:00:00.000Z',
    },
    players: new Map([
      [
        PLAYER_ID,
        {
          id: PLAYER_ID,
          gamertag: 'gt_player_a',
          name: 'player_a',
          discordId: PLAYER_DISCORD,
          pressLevel: 'full',
          isMember: true,
        },
      ],
      [
        MATE_ID,
        {
          id: MATE_ID,
          gamertag: 'gt_player_b',
          name: 'player_b',
          discordId: MATE_DISCORD,
          pressLevel: 'full',
          isMember: true,
        },
      ],
    ]),
    discord: new Map([
      [PLAYER_DISCORD, PLAYER_ID],
      [MATE_DISCORD, MATE_ID],
    ]),
    contract: {
      id: BASE_CONTRACT_ID,
      playerId: PLAYER_ID,
      contractType: 'one-way',
      capHit: 3_500_000,
      lengthYears: 3,
      signedIndex: 4,
    },
    coach: 0,
    goals: [],
    games: [],
    talks: new Map(),
    turns: [],
    spend: [],
    usage: [],
    audits: [],
    dealsWritten: [],
    newsSpendUsd: 1,
    limitUsd: 100,
    execForce: null,
    execCalls: 0,
    nextId: 1,
    ...over,
  }

  const row = (id: number): NegotiationRow => {
    const t = st.talks.get(id)
    if (t === undefined) throw new Error(`no talk ${String(id)}`)
    return t
  }
  const put = (t: NegotiationRow): NegotiationRow => (st.talks.set(t.id, t), t)

  const store: FoTalkStore = {
    getSettings: async () => st.settings,
    getNegotiationByThread: async (thread) =>
      [...st.talks.values()].filter((t) => t.threadId === thread).at(-1) ?? null,
    getNegotiation: async (id) => st.talks.get(id) ?? null,
    findLiveNegotiation: async (playerId, seasonId, origin) =>
      [...st.talks.values()]
        .filter(
          (t) =>
            t.playerId === playerId &&
            t.clubSeasonId === seasonId &&
            t.origin === origin &&
            ['open', 'offered', 'accepted', 'parked', 'frozen', 'idle'].includes(t.state),
        )
        .at(-1) ?? null,
    openNegotiation: async (n) => {
      const clash = [...st.talks.values()].some(
        (t) =>
          t.playerId === n.playerId &&
          t.clubSeasonId === n.clubSeasonId &&
          t.origin === n.origin &&
          t.state !== 'cancelled',
      )
      if (clash) return { ok: false, code: 'exists' }
      const t: NegotiationRow = {
        id: st.nextId++,
        playerId: n.playerId,
        clubSeasonId: n.clubSeasonId,
        origin: n.origin,
        state: 'open',
        mode: n.mode,
        baseContractId: n.baseContractId,
        snapshot: n.snapshot,
        patience: n.patience,
        roundsUsed: 0,
        threadId: n.threadId,
        openedAt: now().toISOString(),
        lastPlayerAt: null,
        sheetVersion: 0,
        sheet: null,
        sheetHash: null,
        acceptedAt: null,
        acceptedBy: null,
        executedContractId: null,
        executedAt: null,
        announcedAt: null,
        endedReason: null,
      }
      return { ok: true, row: put(t) }
    },
    updateNegotiation: async (id, patch: NegotiationPatch) => {
      const cur = row(id)
      if (FINAL.has(cur.state)) return cur
      for (const k of Object.keys(patch)) {
        if (
          ![
            'state',
            'mode',
            'baseContractId',
            'patience',
            'roundsUsed',
            'threadId',
            'lastPlayerAt',
            'endedReason',
          ].includes(k)
        )
          throw new RangeError(`updateNegotiation may not write ${k}`)
      }
      if (patch.state !== undefined && FORBIDDEN_TARGET.has(patch.state))
        throw new RangeError(`updateNegotiation may not set state ${patch.state}`)
      return put({ ...cur, ...patch })
    },
    cancelUnstartedTalk: async (id, reason) => {
      const cur = st.talks.get(id)
      const fresh =
        cur?.state === 'open' &&
        cur.threadId === null &&
        cur.roundsUsed === 0 &&
        cur.sheetVersion === 0 &&
        cur.acceptedAt === null
      if (!fresh) return false
      put({ ...cur, state: 'cancelled', endedReason: reason })
      st.audits.push({
        kind: 'fo_open_cancelled',
        target: `talk ${String(id)}`,
        summary: `Talk ${String(id)} cancelled: the thread did not start`,
      })
      return true
    },
    setSheet: async ({ talkId, version, sheet, hash }) => {
      const cur = st.talks.get(talkId)
      if (cur === undefined) return { ok: false, code: 'not_found' }
      if (cur.state !== 'open' && cur.state !== 'offered') return { ok: false, code: 'not_open' }
      if (version <= cur.sheetVersion) return { ok: false, code: 'stale_version' }
      if (sheet.talkId !== talkId || sheet.version !== version)
        return { ok: false, code: 'bad_sheet' }
      if (sheetHash(talkId, version, sheet.terms, cur.clubSeasonId) !== hash)
        return { ok: false, code: 'bad_hash' }
      if (!validateSheet(sheet.terms, cur.snapshot).ok) return { ok: false, code: 'bad_sheet' }
      put({ ...cur, sheet, sheetHash: hash, sheetVersion: version, state: 'offered' })
      return { ok: true }
    },
    acceptSheet: async ({ talkId, userId, version, hash }) => {
      const cur = st.talks.get(talkId)
      if (cur === undefined) return { ok: false, code: 'not_found' }
      if (cur.origin !== 'talks') return { ok: false, code: 'wrong_origin' }
      const owner = st.players.get(cur.playerId)?.discordId
      if (owner == null || owner !== userId) return { ok: false, code: 'wrong_user' }
      const same = cur.sheetHash !== null && cur.sheetVersion === version && cur.sheetHash === hash
      if (
        same &&
        (cur.state === 'accepted' || cur.state === 'executed') &&
        cur.acceptedBy === 'player'
      )
        return { ok: true, already: true }
      if (cur.state !== 'offered') return { ok: false, code: 'wrong_state' }
      if (!same) return { ok: false, code: 'stale_sheet' }
      put({ ...cur, state: 'accepted', acceptedAt: now().toISOString(), acceptedBy: 'player' })
      return { ok: true, already: false }
    },
    appendTurn: async (t) => void st.turns.push({ ...t, createdAt: now().toISOString() }),
    listTurns: async (id) => st.turns.filter((t) => t.negotiationId === id),
    executeAgreedDeal: async (id, acceptedBy: AcceptedBy): Promise<ExecResult> => {
      st.execCalls++
      const cur = row(id)
      if (cur.state === 'executed')
        return { status: 'already_done', contractId: cur.executedContractId }
      if (cur.state !== 'accepted' || cur.acceptedBy !== acceptedBy)
        return { status: 'not_accepted' }
      if (st.execForce !== null) {
        const forced = st.execForce
        put({ ...cur, state: forced.status === 'blocked_stale' ? 'blocked_stale' : 'blocked' })
        return forced
      }
      const contractId = 500 + st.dealsWritten.length
      st.dealsWritten.push({ talkId: id, terms: cur.sheet?.terms, contractId })
      put({
        ...cur,
        state: 'executed',
        executedContractId: contractId,
        executedAt: now().toISOString(),
      })
      return { status: 'executed', contractId }
    },
    getClubSeason: async () => st.season,
    getPlayer: async (id) => st.players.get(id) ?? null,
    getApprovedContract: async () => st.contract,
    getCoachWord: async () => st.coach,
    listGoalsFor: async () => st.goals,
    listCountedGames: async () => st.games,
    audit: async (kind, detail) => {
      const d = detail as { target: string; summary: string }
      st.audits.push({ kind, target: d.target, summary: d.summary })
    },
    listTalksForPass: async (): Promise<TalkPassRow[]> =>
      [...st.talks.values()].map(({ snapshot: _s, ...rest }) => rest),
    recordSpend: async (r) => void st.spend.push({ ...r, at: now().toISOString() }),
    recordNewsUsage: async (r) =>
      void st.usage.push({ purpose: r.purpose, model: r.model, costUsd: r.costUsd }),
    recordSpendAndUsage: async (a) => {
      st.spend.push({ kind: a.kind, refId: a.refId, usd: a.usage.costUsd, at: now().toISOString() })
      st.usage.push({ purpose: a.usage.purpose, model: a.usage.model, costUsd: a.usage.costUsd })
    },
    spentOnRef: async (kind, refId) =>
      st.spend.filter((s) => s.kind === kind && s.refId === refId).reduce((a, s) => a + s.usd, 0),
    spentSince: async () => st.spend.reduce((a, s) => a + s.usd, 0),
    newsMonthSpend: async () => ({ usd: st.newsSpendUsd, limitUsd: st.limitUsd }),
    playerIdOfDiscordUser: async (u) => st.discord.get(u) ?? null,
  }
  return { store, st }
}

// ── a whole rig ───────────────────────────────────────────────────────────

export interface Rig {
  rt: FoRuntime
  deps: FoFlowDeps
  store: FoTalkStore
  st: FakeStoreState
  ops: ReturnType<typeof fakeOps>
  web: ReturnType<typeof fakeWeb>
  model: ReturnType<typeof scriptedModel>
  logs: string[]
  clock: { now: Date }
  ctx: (userId?: string) => FoCtx
}

export function makeRig(
  opts: {
    mode?: 'trial' | 'live'
    store?: Partial<FakeStoreState>
    model?: Partial<ModelScript>
    web?: Parameters<typeof fakeWeb>[0]
    now?: string
  } = {},
): Rig {
  const clock = { now: new Date(opts.now ?? '2026-12-10T18:00:00.000Z') }
  const { store, st } = fakeStore(opts.store, () => clock.now)
  const ops = fakeOps()
  const web = fakeWeb(opts.web)
  const model = scriptedModel(opts.model)
  const logs: string[] = []
  const config = testConfig(opts.mode ?? 'live')
  const deps: FoFlowDeps = {
    store,
    ops,
    web,
    call: model.main,
    fastCall: model.fast,
    config,
    log: (m) => logs.push(m),
    now: () => clock.now,
  }
  const rt = createFoRuntime(deps)
  return {
    rt,
    deps,
    store,
    st,
    ops,
    web,
    model,
    logs,
    clock,
    ctx: (userId = PLAYER_DISCORD) => ({
      deps: { store, ops, log: deps.log, now: deps.now },
      config,
      userId,
      settings: st.settings,
    }),
  }
}
