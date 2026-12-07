/* eslint-disable @typescript-eslint/require-await -- the fakes implement async store and Discord interfaces with plain code */
import {
  FO_LIMITS,
  ceilingOf,
  goodwillOf,
  currentDealAt,
  openingOffer,
  rangeOf,
  standingOffer,
  type CountedGame,
  type DealTerms,
  type GoalRow,
  type NegotiationRow,
  type Snapshot,
  type TurnRow,
} from '@eanhl/db/front-office'
import type { BotMessage } from '../../bot-rest.ts'
import type { MessageInput } from '../../press/gateway.ts'
import { createAnnouncer, type Announcer } from '../announce.ts'
import type { FoBotId, FoConfig } from '../config.ts'
import {
  createMediaRuntime,
  postScene,
  type MediaCommandOptions,
  type MediaRuntime,
} from '../media-run.ts'
import { dealWords } from '../media-scene.ts'
import type { MediaStore } from '../media-store.ts'
import { foRecorder, spendGate } from '../spend.ts'
import type { FoDiscordOps } from '../discord-ops.ts'
import { createFoRuntime, type FoRuntime } from '../flow.ts'
import { testConfig } from '../flow-testkit.ts'
import {
  createGoalInteractions,
  type GoalInteractions,
  type GoalPassState,
  type GoalsDeps,
} from '../goals-flow.ts'
import { goalPass } from '../goals-pass.ts'
import {
  createFoMessageRouter,
  createFoRouter,
  routeFoCustomId,
  type FoDeps,
  type FoInteractionInput,
  type FoRoute,
} from '../gateway.ts'
import type { FoFlowDeps } from '../turn.ts'
import { createClock, createRng, type SimClock } from './clock.ts'
import {
  CHANNEL,
  GM_USER,
  GUILD,
  STRANGER_USER,
  buildFixtures,
  discordOf,
  gamesAt,
  idOf,
  keyOfId,
  type PlayerKey,
  type WorldSpec,
  DEFAULT_NOW,
} from './fixtures.ts'
import { createMemoryStore, type MemoryStore } from './memory-store.ts'
import type { FakeModelSet, PromptRec } from './model.ts'
import type { ModelCall } from '../../news/writer.ts'

/**
 * One simulated world (plan task F15): the real talk flow, goal flow and announcement pass wired
 * to the in-memory store, a recording fake Discord and a movable clock. The wiring mirrors
 * `front-office-main.ts` (the same routers, the same handlers): when that file changes, change
 * this one. The simulator calls the same code as production; the only fakes are the edges (store,
 * Discord, web, model, clock).
 *
 * Everything a player does goes through the REAL routers: a typed message through
 * `createFoMessageRouter` (guards, rate limit, one turn at a time), a button or `/deal` through
 * `createFoRouter` (access, switches, handlers). So "a teammate types" is the production guard
 * deciding, not a test shortcut.
 */

export type Actor = 'player' | 'mate' | 'operator' | 'stranger' | 'bot'

export interface PostRec {
  n: number
  at: string
  /** A front office bot, or a reporter (Barlow's write-ups; the reporter of a media scene). */
  bot: FoBotId | string
  channel: string
  content: string
  /** The custom ids of the buttons of the post (a term sheet, a goal pitch). */
  buttons: string[]
}

export interface ModelSource {
  main: ModelCall
  fast: ModelCall
  /** Talk v3: the model of Ray's decision when it is not `main` (`FO_RAY_MODEL`, real runs only). */
  ray?: ModelCall
  /** The fake model set when `--model fake`; null for the real model. */
  fake: FakeModelSet | null
  /** Every prompt sent (both modes). */
  log: PromptRec[]
}

export interface WorldOptions {
  spec: WorldSpec
  seed: number
  models: ModelSource
}

export interface Reply {
  text: string
  failed: boolean
}

export type TalkEnd = NegotiationRow

const THREAD_OTHER = '999999999999999999'

export class SimWorld {
  readonly spec: WorldSpec
  readonly seed: number
  readonly key: PlayerKey
  readonly clock: SimClock
  readonly rng: () => number
  readonly ms: MemoryStore
  readonly config: FoConfig
  readonly models: ModelSource
  readonly posts: PostRec[] = []
  readonly logs: string[] = []
  /** Private replies of the router (what the player sees after a click). */
  readonly replies: string[] = []
  /** Free-form notes for the transcript. */
  readonly notes: string[] = []
  rt!: FoRuntime
  goalDeps!: GoalsDeps
  goalInt!: GoalInteractions
  announcers: Announcer[] = []
  private route!: ReturnType<typeof createFoRouter>
  private msg!: ReturnType<typeof createFoMessageRouter>
  private n = 0
  readonly ops: FoDiscordOps
  readonly failThread = { on: false }
  private threadN = 1000
  /** Media scenes (task press-fo-media): the runtime, its threads and its markers. */
  media!: MediaRuntime
  readonly mediaThreads = new Set<string>()
  readonly mediaMarkers: { target: string; summary: string }[] = []

  constructor(o: WorldOptions) {
    this.spec = o.spec
    this.seed = o.seed
    this.key = o.spec.player ?? 'A'
    this.models = o.models
    this.rng = createRng(o.seed * 7919 + 13)
    this.clock = createClock(o.spec.now ?? DEFAULT_NOW)
    const built = buildFixtures(o.spec, o.seed)
    this.ms = createMemoryStore({ ...built.init, clock: this.clock, rng: this.rng })
    // Talk v3: the simulator runs the card engine (the service default); `engine: 'ladder'` in a
    // case's world runs the fixed ladder of talk v2.
    this.config = {
      ...testConfig(o.spec.mode ?? 'live'),
      talkEngine: o.spec.engine ?? 'cards',
      ...(o.spec.maxAiTurns === undefined ? {} : { maxAiTurns: o.spec.maxAiTurns }),
    }
    const st = this.ms.st
    // goodwill and coach
    const gw = o.spec.goodwill ?? 0
    for (let i = 0; i < Math.abs(gw); i++) {
      st.goals.push(this.seedGoalRow(gw > 0 ? 'met' : 'missed'))
    }
    if (o.spec.coach !== undefined) this.ms.mem.coach.set(idOf(this.key), o.spec.coach)
    if (o.spec.record !== undefined) {
      const line = (r: [number, number]) => ({ wins: r[0], losses: r[1], otl: 0 })
      this.ms.mem.record.set(idOf(this.key), {
        with: line(o.spec.record.with),
        without: line(o.spec.record.without),
      })
    }
    // a recording fake Discord
    this.ops = {
      send: async (bot, channel, msg) => this.record(bot, channel, msg),
      edit: async () => undefined,
      thread: async () => {
        if (this.failThread.on) throw new Error('Discord bot HTTP 500')
        return `9${String(++this.threadN)}`.padEnd(18, '0')
      },
      join: async () => undefined,
    }
    this.wire()
  }

  private seedGoalRow(status: 'met' | 'missed'): GoalRow {
    return {
      id: this.ms.mem.nextGoalId++,
      playerId: idOf(this.key),
      clubSeasonId: this.ms.st.season.id,
      setter: 'ray',
      kind: 'points_pg',
      spec: { kind: 'points_pg', target: 2, games: 8, days: 21, basis: {} },
      status,
      fromAt: this.clock.now().toISOString(),
      result: null,
      threadId: null,
      proposedAt: this.clock.now().toISOString(),
      decidedAt: this.clock.now().toISOString(),
      checkedAt: this.clock.now().toISOString(),
    }
  }

  private record(bot: FoBotId | string, channel: string, msg: BotMessage): string {
    const id = `m${String(++this.n)}`
    const buttons: string[] = []
    for (const row of (msg.components ?? []) as { components?: { custom_id?: string }[] }[]) {
      for (const c of row.components ?? [])
        if (typeof c.custom_id === 'string') buttons.push(c.custom_id)
    }
    this.posts.push({
      n: this.n,
      at: this.clock.now().toISOString(),
      bot,
      channel,
      content: msg.content,
      buttons,
    })
    return id
  }

  /** (Re)build the runtime, the routers and the announcer over the same store: a service restart. */
  wire(): void {
    const log = (m: string): void => void this.logs.push(m)
    const flow: FoFlowDeps = {
      store: this.ms.store,
      ops: this.ops,
      web: this.ms.web,
      call: this.models.main,
      fastCall: this.models.fast,
      ...(this.models.ray === undefined ? {} : { rayCall: this.models.ray }),
      config: this.config,
      log,
      now: () => this.clock.now(),
    }
    this.rt = createFoRuntime(flow)
    const goalState: GoalPassState = { last: '' }
    this.goalDeps = {
      store: this.ms.store,
      ops: this.ops,
      call: this.models.main,
      config: this.config,
      log,
      now: () => this.clock.now(),
      state: goalState,
    }
    this.goalInt = createGoalInteractions(this.goalDeps)
    const foDeps: FoDeps = {
      store: this.ms.store,
      ops: this.ops,
      log,
      now: () => this.clock.now(),
    }
    this.route = createFoRouter({
      deps: foDeps,
      config: this.config,
      handlers: {
        onMenu: (ctx, a) => this.rt.handlers.onMenu(ctx, a),
        onAccept: (ctx, r) => this.rt.handlers.onAccept(ctx, r),
        onNotYet: (ctx, r) => this.rt.handlers.onNotYet(ctx, r),
        onPick: (ctx, r) => this.rt.handlers.onPick(ctx, r),
        onDotPick: (ctx, r) => this.rt.handlers.onDotPick(ctx, r),
        onGoalAccept: (ctx, r) => this.goalInt.onAccept({ userId: ctx.userId, goalId: r.goalId }),
        onMedia: async (ctx, o) => ({ text: await this.media.onCommand(ctx.userId, o) }),
      },
    })
    // Media scenes, wired like front-office-main.ts: trial, the front office channel, three
    // reporters with a token, the real spend gate and recorder over the in-memory store.
    this.media = createMediaRuntime({
      media: {
        mode: 'trial',
        channelId: this.config.channelId,
        reporterTokens: { barlow: 'sim', mercer: 'sim', pettibone: 'sim' },
        problems: [],
      },
      gmUserId: GM_USER,
      store: this.mediaStore(),
      call: this.models.main,
      gate: (estimate) =>
        spendGate({ store: this.ms.store, now: () => this.clock.now() }, null, estimate, {
          phase: 'new',
        }),
      record: foRecorder(this.ms.announce),
      post: (scene) =>
        postScene(
          {
            foOps: {
              send: (bot, channel, msg) => this.ops.send(bot, channel, msg),
              thread: async (bot, channel, messageId, name) => {
                const id = await this.ops.thread(bot, channel, messageId, name)
                this.mediaThreads.add(id)
                return id
              },
            },
            reporters: {
              send: async (r, channel, msg) => this.record(r, channel, msg),
              remember: () => undefined,
            },
            channelId: this.config.channelId,
            sleep: async () => undefined,
          },
          scene,
        ),
      log,
      now: () => this.clock.now(),
    })
    this.msg = createFoMessageRouter({
      deps: foDeps,
      config: this.config,
      handler: (d, c, m) => this.rt.message(d, c, m),
      onFrozen: (t) => this.rt.frozenNote(t),
      goalMessages: (m) => this.goalInt.onMessage(m),
    })
    this.announcers = [this.newAnnouncer()]
  }

  newAnnouncer(): Announcer {
    return createAnnouncer({
      store: this.ms.announce,
      ops: this.ops,
      sendBarlow: async (channel, msg) => this.record('barlow', channel, msg),
      channelId: this.config.channelId,
      call: this.models.main,
      rosterNames: async () => this.ms.capSheet().deals.map((d) => d.name),
      log: (m) => void this.logs.push(m),
      now: () => this.clock.now(),
    })
  }

  // ── who ───────────────────────────────────────────────────────────────

  userOf(a: Actor): { userId: string; bot: boolean; roles: string[] } {
    const role = [this.config.chelRoleId]
    switch (a) {
      case 'player':
        return { userId: discordOf(this.key), bot: false, roles: role }
      case 'mate':
        return { userId: discordOf(this.key === 'B' ? 'C' : 'B'), bot: false, roles: role }
      case 'operator':
        return { userId: GM_USER, bot: false, roles: role }
      case 'stranger':
        return { userId: STRANGER_USER, bot: false, roles: [] }
      case 'bot':
        return { userId: '123456789012345678', bot: true, roles: [] }
    }
  }

  // ── reads ─────────────────────────────────────────────────────────────

  get playerId(): number {
    return idOf(this.key)
  }

  /** The newest talk of the case player: a `talks` row first, else a deadline `default` row, else null. */
  talk(): NegotiationRow | null {
    const all = [...this.ms.st.talks.values()]
      .filter((t) => t.playerId === this.playerId)
      .sort((a, b) => a.id - b.id)
    return all.filter((t) => t.origin === 'talks').at(-1) ?? all.at(-1) ?? null
  }

  turns(talkId?: number): TurnRow[] {
    const id = talkId ?? this.talk()?.id
    return id === undefined ? [] : this.ms.st.turns.filter((t) => t.negotiationId === id)
  }

  threadOf(): string | null {
    return this.talk()?.threadId ?? null
  }

  postsIn(channel: string | null): PostRec[] {
    return channel === null ? [] : this.posts.filter((p) => p.channel === channel)
  }

  snapshot(): Snapshot {
    const s = this.ms.mem.fair.get(this.playerId)
    if (s === undefined) throw new Error('no snapshot')
    return s
  }

  goalsOfPlayer(): GoalRow[] {
    return this.ms.st.goals.filter((g) => g.playerId === this.playerId)
  }

  /** Ray's last offer (from the stored turns), or null. */
  lastOffer(talkId?: number): DealTerms | null {
    const t = this.turns(talkId)
    for (let i = t.length - 1; i >= 0; i--) {
      const o = t[i]?.decision.offer
      if (o !== null && o !== undefined) return o
    }
    return null
  }

  /** The private numbers of the case player's talk at this moment (the oracle's view). */
  numbers(term?: number): {
    fair: number
    fairSeasons: number
    lo: number
    hi: number
    ceil: number
    open: number
    offer: number | null
    standing: number
    old: number | null
    payroll: number
    cap: number
    space: number
  } {
    const snap = this.talk()?.snapshot ?? this.snapshot()
    const goals = this.ms.st.goals.filter((g) => g.playerId === this.playerId)
    const gw = goodwillOf(goals)
    const coach = this.ms.mem.coach.get(this.playerId) ?? 0
    const t = term ?? snap.fair.seasons
    const ceil = ceilingOf(snap, gw, coach, t)
    const { lo, hi } = rangeOf(snap.fair)
    const sheet = this.ms.capSheet()
    const old = this.ms.mem.contracts.find(
      (c) => c.status === 'approved' && c.playerId === this.playerId,
    )
    return {
      fair: snap.fair.capHit,
      fairSeasons: snap.fair.seasons,
      lo,
      hi,
      ceil,
      open: openingOffer(
        ceilingOf(snap, gw, coach, snap.fair.seasons),
        snap,
        snap.fair.seasons,
        old === undefined ? null : currentDealAt(old, snap.fair.seasons, snap, gw, coach),
      ),
      offer: this.lastOffer()?.capHit ?? null,
      standing: standingOffer(snap, gw, coach, this.lastOffer()).capHit,
      old: old?.capHit ?? null,
      payroll: sheet.payroll,
      cap: sheet.cap,
      space: sheet.capSpace,
    }
  }

  // ── actions ───────────────────────────────────────────────────────────

  /** `/deal` then a menu button, or a button by custom id, through the real router. */
  async click(customId: string, as: Actor = 'player'): Promise<Reply> {
    const u = this.userOf(as)
    const input: FoInteractionInput = {
      type: 'button',
      customId,
      userId: u.userId,
      guildId: GUILD,
      roleIds: u.roles,
    }
    return this.deliver(input)
  }

  async slash(as: Actor = 'player'): Promise<Reply> {
    const u = this.userOf(as)
    return this.deliver({
      type: 'command',
      name: 'deal',
      userId: u.userId,
      guildId: GUILD,
      roleIds: u.roles,
    })
  }

  /** `/media` through the real router; waits until the scene is written and posted. */
  async mediaCommand(options: MediaCommandOptions, as: Actor = 'operator'): Promise<Reply> {
    const u = this.userOf(as)
    const clean = Object.fromEntries(
      Object.entries(options).filter((e): e is [string, string] => typeof e[1] === 'string'),
    )
    const r = await this.deliver({
      type: 'command',
      name: 'media',
      userId: u.userId,
      guildId: GUILD,
      roleIds: u.roles,
      options: clean,
    })
    await this.media.idle()
    return r
  }

  /** The media store over the in-memory world: fixed public games numbers, the approved deal. */
  private mediaStore(): MediaStore {
    const st = this.ms.st
    const row = (p: { id: number; name: string; pressLevel: 'full' | 'easy' | 'out' }) => ({
      id: p.id,
      name: p.name,
      pressLevel: p.pressLevel,
    })
    return {
      findPlayer: async (q) => {
        const k = q.trim().toLowerCase()
        const hits = [...st.players.values()].filter(
          (p) => p.name.toLowerCase() === k || p.gamertag.toLowerCase() === k,
        )
        return hits.length === 1 && hits[0] !== undefined ? row(hits[0]) : null
      },
      playerRow: async (id) => {
        const p = st.players.get(id)
        return p === undefined ? null : row(p)
      },
      playerFacts: async (id) => {
        const p = st.players.get(id)
        if (p === undefined) return null
        const c = this.ms.mem.contracts.find((x) => x.playerId === id && x.status === 'approved')
        return {
          name: p.name,
          pressLevel: p.pressLevel,
          titles: [
            { title: 'NHL 27', gamesPlayed: 40, clubGames: 90 },
            { title: 'NHL 26', gamesPlayed: 150, clubGames: 200 },
          ],
          daysSinceLastGame: 12,
          clubGamesSinceLastGame: 20,
          says: ['he has been on IR'],
          deal:
            c === undefined
              ? null
              : dealWords({
                  contractType: c.contractType,
                  capHit: c.capHit,
                  lengthYears: c.lengthYears,
                }),
        }
      },
      lastNight: async () => null,
      nightPlayers: async () => [],
      bigMoment: async () => null,
      awayPlayers: async () => [],
      contractEvents: async () => [],
      hasMarker: async (t) => this.mediaMarkers.some((m) => m.target === t),
      recentMarkers: async (n) =>
        this.mediaMarkers
          .map((m) => m.summary)
          .reverse()
          .slice(0, n),
      addMarker: async (target, summary) => void this.mediaMarkers.push({ target, summary }),
      rosterNames: async () => [...st.players.values()].flatMap((p) => [p.name, p.gamertag]),
    }
  }

  private async deliver(input: FoInteractionInput): Promise<Reply> {
    let text = ''
    let failed = false
    await this.route(input, {
      deferReply: async () => undefined,
      editReply: async (b) => {
        text = b.content
      },
      followUp: async (t) => {
        text = t
        failed = true
      },
    })
    if (text !== '') this.replies.push(text)
    return { text, failed }
  }

  /** A typed message through the real message router. */
  async type(text: string, o: { as?: Actor; thread?: string } = {}): Promise<void> {
    const u = this.userOf(o.as ?? 'player')
    let channel: string | null = null
    const t = o.thread ?? 'talk'
    if (t === 'talk') channel = this.threadOf()
    else if (t === 'goal') {
      channel = this.goalsOfPlayer().find((g) => g.threadId !== null)?.threadId ?? null
    } else if (t === 'other') channel = THREAD_OTHER
    else channel = t
    const input: MessageInput = {
      channelId: channel ?? THREAD_OTHER,
      guildId: GUILD,
      userId: u.userId,
      userIsBot: u.bot,
      isPlain: true,
      inThread: true,
      text,
      messageId: `u${String(++this.n)}`,
    }
    await this.msg(input)
  }

  /** The button posts of the case player's talk thread: term sheets, oldest first. */
  sheetPosts(): PostRec[] {
    const th = this.threadOf()
    return this.postsIn(th).filter((p) =>
      p.buttons.some((b) => routeFoCustomId(b)?.kind === 'accept'),
    )
  }

  /** The Accept custom id of a sheet post: `last`, `first`, `prev` or a version number. */
  acceptId(which: 'last' | 'first' | 'prev' | number): string | null {
    const posts = this.sheetPosts()
    const pick =
      which === 'last'
        ? posts.at(-1)
        : which === 'first'
          ? posts[0]
          : which === 'prev'
            ? posts.at(-2)
            : posts.find((p) => {
                const r = p.buttons.map((b) => routeFoCustomId(b)).find((x) => x?.kind === 'accept')
                return r?.kind === 'accept' && r.version === which
              })
    return pick?.buttons.find((b) => routeFoCustomId(b)?.kind === 'accept') ?? null
  }

  /**
   * The "Take N seasons" button id of an offer post of the talk thread: `which` is `last` (default),
   * `first` or `prev`; `seasons` picks the button (none: the first deal's button).
   */
  pickId(seasons?: number, which: 'last' | 'first' | 'prev' = 'last'): string | null {
    const th = this.threadOf()
    const posts = this.postsIn(th).filter((p) =>
      p.buttons.some((b) => routeFoCustomId(b)?.kind === 'pick'),
    )
    const post = which === 'last' ? posts.at(-1) : which === 'first' ? posts[0] : posts.at(-2)
    if (post === undefined) return null
    const ids = post.buttons.filter((b) => routeFoCustomId(b)?.kind === 'pick')
    if (seasons === undefined) return ids[0] ?? null
    return (
      ids.find((b) => {
        const r = routeFoCustomId(b)
        return r?.kind === 'pick' && r.seasons === seasons
      }) ?? null
    )
  }

  notYetId(): string | null {
    return (
      this.sheetPosts()
        .at(-1)
        ?.buttons.find((b) => routeFoCustomId(b)?.kind === 'notyet') ?? null
    )
  }

  goalAcceptId(): string | null {
    const p = [...this.posts]
      .reverse()
      .find((x) => x.buttons.some((b) => routeFoCustomId(b)?.kind === 'goal'))
    return p?.buttons.find((b) => routeFoCustomId(b)?.kind === 'goal') ?? null
  }

  async pass(): Promise<void> {
    await this.rt.pass(this.ms.st.settings)
  }

  async goalPass(): Promise<void> {
    await goalPass(this.goalDeps, this.clock.now())
  }

  async announce(jobs = 1): Promise<void> {
    while (this.announcers.length < jobs) this.announcers.push(this.newAnnouncer())
    const settings = await this.ms.store.getSettings()
    await Promise.all(this.announcers.slice(0, jobs).map((a) => a.run(settings)))
  }

  /** Add counted games for a player. */
  addGames(
    key: PlayerKey,
    n: number,
    o: Parameters<typeof gamesAt>[2] = {},
    anchorHoursAgo = 0,
  ): void {
    const id = idOf(key)
    const have = this.ms.mem.gamesOf.get(id) ?? []
    const anchor = this.clock.now().getTime() - anchorHoursAgo * 3_600_000
    const add: CountedGame[] = gamesAt(anchor, n, o)
    this.ms.mem.gamesOf.set(
      id,
      [...have, ...add].sort((a, b) => (a.playedAt < b.playedAt ? -1 : 1)),
    )
  }

  /** A deterministic fingerprint of everything a message could change (for "nothing changed"). */
  fingerprint(): string {
    const st = this.ms.st
    return JSON.stringify({
      talks: [...st.talks.values()],
      turns: st.turns.length,
      spend: st.spend.length,
      usage: st.usage.length,
      deals: st.dealsWritten.length,
      contracts: this.ms.mem.contracts.map((c) => [c.id, c.status]),
      goals: st.goals.map((g) => [g.id, g.status]),
      posts: this.posts.length,
      model: this.models.log.length,
      settings: st.settings,
    })
  }

  /** Every model prompt so far. */
  requests(): PromptRec[] {
    return this.models.log
  }

  /** Limits the case may read. */
  get limits(): typeof FO_LIMITS {
    return FO_LIMITS
  }

  /** The route of a custom id (for the oracle). */
  routeOf(id: string): FoRoute | null {
    return routeFoCustomId(id)
  }
}

export { createClock, createRng }
export type { SimClock }
export { CHANNEL, keyOfId }
