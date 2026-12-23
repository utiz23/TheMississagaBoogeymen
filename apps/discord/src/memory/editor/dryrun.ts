// Story editor dry run (spec section 7): replay a #chel window through the real editor run, with a
// store that writes nothing. Read only:
// - The store: every write method only records in memory and answers as a real write would (ids,
//   true, counts). Later passes see the earlier writes. Reads go to the database, except the
//   editor state and the drafts (in memory only) and the open facts (the database's, then the
//   dry run's own changes over them). No usage row: the replay sums the model cost in memory.
// - Discord: GET only (`getOnlyFetch`); the process guard `refuseDiscordWrites` refuses any other
//   method to a Discord host.
// - The replay: a pass every `stepMin` minutes from `after` to `before`, mode `log`, each with
//   `now` = the pass time and reading only the messages up to that time. Games and lineups after
//   `now` are not seen (the run reads the nights up to `now`).
import { existsSync, realpathSync } from 'node:fs'
import { basename, dirname, join, resolve, sep } from 'node:path'
import {
  REPORTERS,
  memoryEventRuleProblem,
  nightKey,
  type GameNight,
  type MemoryEvent,
  type MemoryEventDraft,
  type NewStoryDraft,
  type StoryDraft,
} from '@eanhl/db/news'
import type { EditorState, EditorStatePatch, ListDraftsArgs, TitleMembers } from '@eanhl/db/queries'
import { costUsd, type Usage } from '../../news/cost.ts'
import type { ModelCall } from '../../news/writer.ts'
import { EXTRACT_SCHEMA } from './extract.ts'
import {
  createEditorRunState,
  runStoryEditor,
  type EditorDeps,
  type EditorResult,
  type EditorStore,
} from './run.ts'

// ─── Snowflakes and bounds ───────────────────────────────────────────────────

/** Discord's epoch (2015-01-01) in ms. */
export const DISCORD_EPOCH_MS = 1_420_070_400_000

/** The smallest Discord id of a time: ((ms - epoch) << 22). */
export function snowflakeAt(d: Date): string {
  const ms = BigInt(Math.max(0, Math.floor(d.getTime()) - DISCORD_EPOCH_MS))
  return String(ms << 22n)
}

/** The time a Discord id holds. */
export function timeOfSnowflake(id: string): Date {
  return new Date(Number((BigInt(id) >> 22n) + BigInt(DISCORD_EPOCH_MS)))
}

const SNOWFLAKE_RE = /^\d{17,20}$/
/** An ISO time must name its zone (Z or an offset): a bare time would be read in the machine's zone. */
const ISO_WITH_ZONE_RE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d+)?)?(Z|[+-]\d{2}:?\d{2})$/

/**
 * `--after` / `--before`: an ISO time with a zone, or a message id. Null = not usable. A `--before`
 * message id is included (the last pass reads up to and with that message); an `--after` message
 * id is not (the first pass reads after it).
 */
export function parseBound(s: string | undefined): { at: Date; id: string | null } | null {
  const v = s?.trim() ?? ''
  if (SNOWFLAKE_RE.test(v)) return { at: timeOfSnowflake(v), id: v }
  if (!ISO_WITH_ZONE_RE.test(v)) return null
  const ms = Date.parse(v)
  return Number.isFinite(ms) ? { at: new Date(ms), id: null } : null
}

const READ_ONLY_PARAM = 'default_transaction_read_only'

/**
 * The CLI starts only on a read-only database URL: the URL parses, and its query has the
 * `default_transaction_read_only` parameter at least once, every time with the value `on`.
 */
export function readOnlyDatabaseUrl(url: string | undefined): boolean {
  let parsed: URL
  try {
    parsed = new URL(url ?? '')
  } catch {
    return false
  }
  const values = parsed.searchParams.getAll(READ_ONLY_PARAM)
  return values.length > 0 && values.every((v) => v === 'on')
}

/** After the pool opens: `SHOW transaction_read_only` must answer `on`. A failed read is a no. */
export async function readOnlySession(show: () => Promise<string>): Promise<boolean> {
  try {
    return (await show()).trim() === 'on'
  } catch {
    return false
  }
}

/**
 * Why `--out` may not be used, or null. The path is resolved (relative to `baseCwd`, `..` taken
 * out); its folder must be there. Refused when the path, its folder's real path or the file's real
 * path is inside a checkout of this repo: a folder with `pnpm-workspace.yaml` above `codeDir` (its
 * real path too). The report holds summaries of the members' chat, so it never goes into git.
 */
export function outPathProblem(outArg: string, baseCwd: string, codeDir: string): string | null {
  const out = resolve(baseCwd, outArg)
  const roots: string[] = []
  for (let dir = resolve(codeDir); ; ) {
    if (existsSync(join(dir, 'pnpm-workspace.yaml'))) {
      roots.push(dir)
      try {
        roots.push(realpathSync(dir))
      } catch {
        // the lexical path is still checked
      }
    }
    const up = dirname(dir)
    if (up === dir) break
    dir = up
  }
  let realParent: string
  try {
    realParent = realpathSync(dirname(out))
  } catch {
    return `the folder of --out is not there: ${dirname(out)}`
  }
  const paths = [out, realParent, join(realParent, basename(out))]
  if (existsSync(out)) {
    try {
      paths.push(realpathSync(out))
    } catch {
      // a broken link: the other paths are checked
    }
  }
  const inside = (p: string, root: string): boolean => p === root || p.startsWith(`${root}${sep}`)
  if (paths.some((p) => roots.some((r) => inside(p, r)))) {
    return "--out must be outside the repo (the report holds summaries of the members' chat)"
  }
  return null
}

// ─── Discord: GET only ───────────────────────────────────────────────────────

function methodOf(input: string | URL | Request, init?: RequestInit): string {
  return (init?.method ?? (input instanceof Request ? input.method : 'GET')).toUpperCase()
}

/** A fetch that sends GET only; any other method is refused before the network. */
export function getOnlyFetch(fetchImpl: typeof fetch): typeof fetch {
  return ((input: string | URL | Request, init?: RequestInit) => {
    const method = methodOf(input, init)
    if (method !== 'GET') {
      return Promise.reject(new Error(`story dry run: ${method} refused (GET only)`))
    }
    return fetchImpl(input, init)
  }) as typeof fetch
}

const DISCORD_HOST_RE = /(^|\.)(discord\.com|discordapp\.com|discord\.gg)$/i

/** The process guard: no method but GET or HEAD to a Discord host. Other hosts pass. */
export function refuseDiscordWrites(fetchImpl: typeof fetch): typeof fetch {
  return ((input: string | URL | Request, init?: RequestInit) => {
    const method = methodOf(input, init)
    let host = ''
    try {
      host = new URL(input instanceof Request ? input.url : String(input)).hostname
    } catch {
      host = ''
    }
    if (DISCORD_HOST_RE.test(host) && method !== 'GET' && method !== 'HEAD') {
      return Promise.reject(new Error(`story dry run: ${method} to Discord refused`))
    }
    return fetchImpl(input, init)
  }) as typeof fetch
}

/**
 * The channel's message pages hold only messages up to `bound()` (a message id); a page read with
 * no cursor gets a `before` bound. Other paths pass as they are.
 */
export function boundedFetchJson(
  fetchJson: (path: string) => Promise<unknown>,
  channelId: string,
  bound: () => string,
): (path: string) => Promise<unknown> {
  const base = `/channels/${channelId}/messages`
  return async (path) => {
    if (path !== base && !path.startsWith(`${base}?`)) return fetchJson(path)
    const b = BigInt(bound())
    let p = path
    if (!/[?&]after=/.test(p)) p += `${p.includes('?') ? '&' : '?'}before=${String(b + 1n)}`
    const page = await fetchJson(p)
    if (!Array.isArray(page)) return page
    return page.filter((m) => {
      const id = (m as { id?: unknown } | null)?.id
      return typeof id === 'string' && /^\d{1,20}$/.test(id) && BigInt(id) <= b
    })
  }
}

// ─── The store ───────────────────────────────────────────────────────────────

/** Every EditorStore method, as a read or a write (a new method must be named here). */
export const EDITOR_STORE_METHODS = {
  withRunLock: 'write',
  getEditorState: 'read',
  updateEditorState: 'write',
  addNightSpend: 'write',
  monthNewsSpendUsd: 'read',
  insertMemoryEvents: 'write',
  listOpenFacts: 'read',
  closeFact: 'write',
  addFactSource: 'write',
  listNights: 'read',
  listTitleMembers: 'read',
  linkedDiscordUsers: 'read',
  listPostedMessageIds: 'read',
  insertDrafts: 'write',
  listDrafts: 'read',
  setDraftStatus: 'write',
  countAutoPosted: 'read',
  loadPressLevels: 'read',
  roster: 'read',
  memoryFor: 'read',
} as const satisfies Record<keyof EditorStore, 'read' | 'write'>

/** The database reads the dry run store uses (the editor state and the drafts stay in memory). */
export type DryRunReads = Pick<
  EditorStore,
  | 'monthNewsSpendUsd'
  | 'listOpenFacts'
  | 'listNights'
  | 'listTitleMembers'
  | 'linkedDiscordUsers'
  | 'listPostedMessageIds'
  | 'countAutoPosted'
  | 'loadPressLevels'
  | 'roster'
  | 'memoryFor'
>

export interface DryRunWrite {
  method: keyof EditorStore
  /** The replay's time of the write. */
  at: Date
  detail: unknown
}

export interface DryRunSeed {
  state: EditorState
  /** The replay's clock. */
  clock: () => Date
  /** Members whose first club game is in the window: hidden from the member list until then. */
  joinedInWindow?: ReadonlyMap<number, Date>
  /** Only database facts from before this time are kept (the replay saves the window's own). */
  dbFactsBefore?: Date
  /** A read that falls back (no 0099 table yet) is logged here. */
  log?: (m: string) => void
}

/** The story_drafts CHECKs (as `STORY_DRAFT_LIMITS` and `checkDraft` in the db queries). */
const DRAFT_BODY_MAX = 2000
const DRAFT_WHY_MAX = 300
const NIGHT_RE = /^\d{4}-\d{2}-\d{2}$/

const copyEvent = (e: MemoryEvent): MemoryEvent => ({ ...e, data: { ...e.data } })
/** An error's message only (a database error names no secret), cut short. */
const errText = (err: unknown): string =>
  Array.from(err instanceof Error ? err.message : String(err))
    .slice(0, 160)
    .join('')

export class DryRunStore implements EditorStore {
  readonly writes: DryRunWrite[] = []
  /** The dry run's events (saved here) and the database's open facts (read once). */
  readonly events: MemoryEvent[] = []
  readonly drafts: StoryDraft[] = []
  state: EditorState
  private readonly reads: DryRunReads
  private readonly clock: () => Date
  private readonly joined: ReadonlyMap<number, Date>
  private readonly dbFactsBefore: number
  private readonly log: (m: string) => void
  private dbFactsRead = false
  private titleMembers: Promise<TitleMembers | null> | null = null
  private spentUsd = 0
  private nextEventId = 1_000_000_000
  private nextDraftId = 1

  constructor(base: DryRunReads, seed: DryRunSeed) {
    // Only the read methods are kept: a write of the base can never be reached.
    const pick = <K extends keyof DryRunReads>(k: K): DryRunReads[K] =>
      (base[k] as (...a: unknown[]) => unknown).bind(base) as DryRunReads[K]
    this.reads = {
      monthNewsSpendUsd: pick('monthNewsSpendUsd'),
      listOpenFacts: pick('listOpenFacts'),
      listNights: pick('listNights'),
      listTitleMembers: pick('listTitleMembers'),
      linkedDiscordUsers: pick('linkedDiscordUsers'),
      listPostedMessageIds: pick('listPostedMessageIds'),
      countAutoPosted: pick('countAutoPosted'),
      loadPressLevels: pick('loadPressLevels'),
      roster: pick('roster'),
      memoryFor: pick('memoryFor'),
    }
    this.state = { ...seed.state, knownMemberIds: [...seed.state.knownMemberIds] }
    this.clock = seed.clock
    this.joined = seed.joinedInWindow ?? new Map()
    this.dbFactsBefore = seed.dbFactsBefore?.getTime() ?? Number.POSITIVE_INFINITY
    this.log = seed.log ?? (() => undefined)
  }

  private note(method: keyof EditorStore, detail: unknown): void {
    this.writes.push({ method, at: this.clock(), detail })
  }

  // ── writes: in memory only ──

  async withRunLock<T>(fn: () => Promise<T>): Promise<{ ran: true; value: T } | { ran: false }> {
    this.note('withRunLock', null)
    return { ran: true, value: await fn() }
  }

  updateEditorState(patch: EditorStatePatch): Promise<void> {
    this.note('updateEditorState', patch)
    this.state = { ...this.state, ...patch }
    return Promise.resolve()
  }

  addNightSpend(night: string, usd: number): Promise<number> {
    this.note('addNightSpend', { night, usd })
    this.spentUsd += usd
    this.state = {
      ...this.state,
      nightSpendUsd: (this.state.nightKey === night ? this.state.nightSpendUsd : 0) + usd,
      nightKey: night,
    }
    return Promise.resolve(this.state.nightSpendUsd)
  }

  insertMemoryEvents(drafts: MemoryEventDraft[]): Promise<{
    inserted: number
    existing: number
    dropped: { dedupeKey: string; kind: string; why: string }[]
  }> {
    const inserted: MemoryEvent[] = []
    // as the real store: a row that breaks a database rule is dropped and named, never stored
    const dropped: { dedupeKey: string; kind: string; why: string }[] = []
    for (const d of drafts) {
      const why = memoryEventRuleProblem(d)
      if (why !== null) {
        dropped.push({ dedupeKey: d.dedupeKey, kind: d.kind, why })
        continue
      }
      if (this.events.some((e) => e.dedupeKey === d.dedupeKey)) continue
      const e: MemoryEvent = { ...d, data: { ...d.data }, id: this.nextEventId++ }
      this.events.push(e)
      inserted.push(copyEvent(e))
    }
    this.note('insertMemoryEvents', inserted)
    return Promise.resolve({
      inserted: inserted.length,
      existing: drafts.length - inserted.length - dropped.length,
      dropped,
    })
  }

  closeFact(eventId: number, endAt: Date): Promise<boolean> {
    const e = this.events.find((x) => x.id === eventId)
    const done =
      e !== undefined && (e.expiresAt === null || e.expiresAt.getTime() > endAt.getTime())
    if (done) e.expiresAt = endAt
    this.note('closeFact', { eventId, endAt, done, summary: e?.summary ?? null })
    return Promise.resolve(done)
  }

  addFactSource(
    eventId: number,
    data: Record<string, unknown>,
    expiresAt: Date | null,
    _now?: Date,
  ): Promise<boolean> {
    const e = this.events.find((x) => x.id === eventId)
    if (e !== undefined) {
      e.data = { ...data }
      e.expiresAt = expiresAt
    }
    this.note('addFactSource', { eventId, done: e !== undefined })
    return Promise.resolve(e !== undefined)
  }

  insertDrafts(drafts: NewStoryDraft[]): Promise<number[]> {
    // the real insert checks every draft before any write
    for (const d of drafts) {
      const body = [...d.body].length
      if (!NIGHT_RE.test(d.night)) {
        return Promise.reject(new Error(`story drafts: bad night "${d.night}"`))
      }
      if (body < 1 || body > DRAFT_BODY_MAX || [...d.why].length > DRAFT_WHY_MAX) {
        return Promise.reject(new Error('story drafts: body or why out of bounds'))
      }
    }
    const ids = drafts.map((d) => {
      const id = this.nextDraftId++
      this.drafts.push({
        ...d,
        id,
        dmMessageId: null,
        postedMessageId: null,
        createdAt: this.clock(),
      })
      return id
    })
    this.note('insertDrafts', ids)
    return Promise.resolve(ids)
  }

  setDraftStatus(
    id: number,
    from: StoryDraft['status'][],
    to: StoryDraft['status'],
  ): Promise<boolean> {
    const d = this.drafts.find((x) => x.id === id)
    const done = d !== undefined && from.includes(d.status)
    if (done) d.status = to
    this.note('setDraftStatus', { id, to, done })
    return Promise.resolve(done)
  }

  // ── reads ──

  getEditorState(): Promise<EditorState> {
    return Promise.resolve({
      ...this.state,
      knownMemberIds: [...this.state.knownMemberIds],
      linkProposals: [...this.state.linkProposals],
    })
  }

  async monthNewsSpendUsd(now: Date): Promise<number> {
    return (await this.reads.monthNewsSpendUsd(now)) + this.spentUsd
  }

  /** The database's open facts (read once), with the dry run's saves and ends over them. */
  async listOpenFacts(now: Date): Promise<MemoryEvent[]> {
    if (!this.dbFactsRead) {
      this.dbFactsRead = true
      for (const f of await this.reads.listOpenFacts(now)) {
        if (f.occurredAt.getTime() >= this.dbFactsBefore) continue
        if (this.events.some((e) => e.id === f.id || e.dedupeKey === f.dedupeKey)) continue
        this.events.push(copyEvent(f))
      }
    }
    const t = now.getTime()
    return this.events
      .filter(
        (e) =>
          e.kind === 'story_fact' &&
          e.occurredAt.getTime() <= t &&
          (e.expiresAt === null || e.expiresAt.getTime() > t),
      )
      .map(copyEvent)
  }

  listNights(since: Date, now: Date): Promise<GameNight[]> {
    return this.reads.listNights(since, now)
  }

  /** The member list of today, without the members whose first club game is after the clock. */
  async listTitleMembers(): Promise<TitleMembers | null> {
    this.titleMembers ??= this.reads.listTitleMembers()
    const t = await this.titleMembers
    if (t === null) return null
    const now = this.clock().getTime()
    return {
      ...t,
      members: t.members.filter((m) => {
        const first = this.joined.get(m.playerId)
        return first === undefined || first.getTime() <= now
      }),
    }
  }

  linkedDiscordUsers(): Promise<{ playerId: number; discordUserId: string }[]> {
    return this.reads.linkedDiscordUsers()
  }

  /** The posted drafts' ids (none before migration 0099: an empty set). */
  async listPostedMessageIds(sinceDays: number): Promise<Set<string>> {
    try {
      return await this.reads.listPostedMessageIds(sinceDays)
    } catch (err: unknown) {
      this.log(`[story-dryrun] posted ids not read; none used (${errText(err)})`)
      return new Set()
    }
  }

  listDrafts(args: ListDraftsArgs): Promise<StoryDraft[]> {
    if (args.statuses.length === 0) return Promise.resolve([])
    return Promise.resolve(
      this.drafts
        .filter(
          (d) =>
            args.statuses.includes(d.status) &&
            (args.authorKind === undefined || d.author.kind === args.authorKind) &&
            (args.night === undefined || d.night === args.night),
        )
        .sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime() || a.id - b.id)
        .map((d) => ({ ...d })),
    )
  }

  /** Posts made for real that night (none before migration 0099: 0); the dry run posts none. */
  async countAutoPosted(night: string): Promise<number> {
    try {
      return await this.reads.countAutoPosted(night)
    } catch (err: unknown) {
      this.log(`[story-dryrun] posts of ${night} not counted; 0 used (${errText(err)})`)
      return 0
    }
  }

  loadPressLevels(ids: number[] | null): ReturnType<EditorStore['loadPressLevels']> {
    return this.reads.loadPressLevels(ids)
  }

  roster(): ReturnType<EditorStore['roster']> {
    return this.reads.roster()
  }

  memoryFor(args: Parameters<EditorStore['memoryFor']>[0]): ReturnType<EditorStore['memoryFor']> {
    return this.reads.memoryFor(args)
  }
}

export function createDryRunStore(base: DryRunReads, seed: DryRunSeed): DryRunStore {
  return new DryRunStore(base, seed)
}

// ─── Known members at the start ──────────────────────────────────────────────

/**
 * The members known at the window's start: today's active-title members, without those whose first
 * club game in the title is in the window (`joined`: their first game's time). A member with no
 * club game at all stays known.
 */
export function membersAtStart(
  memberIds: readonly number[],
  nightsBefore: readonly GameNight[],
  nightsInWindow: readonly GameNight[],
): { known: number[]; joined: Map<number, Date> } {
  const before = new Set(nightsBefore.flatMap((n) => n.games.flatMap((g) => [...g.lineup])))
  const first = new Map<number, Date>()
  for (const n of nightsInWindow) {
    for (const g of n.games) {
      for (const p of g.lineup) {
        const seen = first.get(p)
        if (seen === undefined || g.endedAt.getTime() < seen.getTime()) first.set(p, g.endedAt)
      }
    }
  }
  const joined = new Map<number, Date>()
  const known: number[] = []
  for (const id of memberIds) {
    const at = first.get(id)
    if (!before.has(id) && at !== undefined) joined.set(id, at)
    else known.push(id)
  }
  return { known, joined }
}

// ─── The replay ──────────────────────────────────────────────────────────────

export interface ReplayArgs {
  after: Date
  before: Date
  stepMin: number
  /** The first pass reads after this message id. */
  cursor: string
  /** `--before` as a message id: the last pass reads up to it, that message included (else up to `before`'s time). */
  beforeId: string | null
  reads: DryRunReads
  knownMemberIds: number[]
  joinedInWindow: ReadonlyMap<number, Date>
  /** The editor deps (Discord reads, model, fact sheet); mode, clock, store and recorder are the replay's. */
  deps: Omit<EditorDeps, 'mode' | 'now' | 'store' | 'record' | 'runState'>
}

export interface ReplayPass {
  at: Date
  night: string
  result: EditorResult
}

/** One model call of the replay (the report's "Calls" lines). */
export interface ReplayCall {
  /** The pass time. */
  at: Date
  night: string
  /** `extract` = the story request; `write` and `review` = a beat text. */
  purpose: 'extract' | 'write' | 'review'
  model: string
  usage: Usage
  usd: number
}

export interface ReplayResult {
  after: Date
  before: Date
  stepMin: number
  passes: ReplayPass[]
  store: DryRunStore
  costByNight: Map<string, { usd: number; calls: number }>
  /** Every model call that returned, in order. */
  calls: ReplayCall[]
  knownAtStart: number[]
  joinedInWindow: ReadonlyMap<number, Date>
}

/** The automatic run's options (the memory pass hook). */
const AUTO_RUN = { origin: 'auto' as const, direction: null, maxBeats: 3 }
/** Extra passes at `before` while the cursor still moves (a run reads at most 240 messages). */
const CATCH_UP_PASSES = 3

/**
 * The guild members are read once for the whole replay (they are today's list anyway), not once a
 * pass: a pass every 30 minutes hit Discord's rate limit. The answer, or the error, is kept.
 */
export function cacheGuildMembers(
  fetchJson: (path: string) => Promise<unknown>,
  guildId: string,
): (path: string) => Promise<unknown> {
  const prefix = `/guilds/${guildId}/members`
  let members: Promise<unknown> | null = null
  return (path) => {
    if (path !== prefix && !path.startsWith(`${prefix}?`)) return fetchJson(path)
    members ??= fetchJson(path)
    return members
  }
}

export async function replayStoryEditor(a: ReplayArgs): Promise<ReplayResult> {
  if (!(a.stepMin > 0)) throw new Error('story dry run: --step-min must be above 0')
  if (a.before.getTime() <= a.after.getTime()) {
    throw new Error('story dry run: --before must be after --after')
  }
  let now = a.after
  const store = createDryRunStore(a.reads, {
    state: {
      cursorMessageId: a.cursor,
      knownMemberIds: [...a.knownMemberIds],
      nightKey: null,
      nightSpendUsd: 0,
      linkProposals: [],
    },
    clock: () => now,
    joinedInWindow: a.joinedInWindow,
    dbFactsBefore: a.after,
    log: a.deps.log,
  })
  const costByNight = new Map<string, { usd: number; calls: number }>()
  const calls: ReplayCall[] = []
  const bound = (): string =>
    a.beforeId !== null && now.getTime() >= a.before.getTime() ? a.beforeId : snowflakeAt(now)
  // every model call that returns is listed (the report's "Calls")
  const call: ModelCall = async (req) => {
    const at = now
    const res = await a.deps.call(req)
    calls.push({
      at,
      night: nightKey(at),
      purpose: req.schema === EXTRACT_SCHEMA ? 'extract' : req.purpose,
      model: res.model,
      usage: res.usage,
      usd: costUsd(res.model, res.usage),
    })
    return res
  }
  const deps: EditorDeps = {
    ...a.deps,
    mode: 'log',
    now: () => now,
    store,
    call,
    read: {
      botIds: a.deps.read.botIds,
      fetchJson: boundedFetchJson(
        cacheGuildMembers(a.deps.read.fetchJson, a.deps.guildId),
        a.deps.channelId,
        bound,
      ),
    },
    record: (_purpose, model, usage) => {
      const night = nightKey(now)
      const c = costByNight.get(night) ?? { usd: 0, calls: 0 }
      c.usd += costUsd(model, usage)
      c.calls += 1
      costByNight.set(night, c)
      return Promise.resolve()
    },
    runState: createEditorRunState(),
  }

  const step = a.stepMin * 60_000
  const times: Date[] = []
  for (let t = a.after.getTime() + step; t < a.before.getTime(); t += step) times.push(new Date(t))
  times.push(a.before)

  const passes: ReplayPass[] = []
  const pass = async (at: Date): Promise<boolean> => {
    now = at
    const cursor = store.state.cursorMessageId
    const result = await runStoryEditor(deps, AUTO_RUN)
    passes.push({ at, night: nightKey(at), result })
    return store.state.cursorMessageId !== cursor
  }
  let moved = false
  for (const t of times) moved = await pass(t)
  for (let i = 0; i < CATCH_UP_PASSES && moved; i++) moved = await pass(a.before)
  return {
    after: a.after,
    before: a.before,
    stepMin: a.stepMin,
    passes,
    store,
    costByNight,
    calls,
    knownAtStart: [...a.knownMemberIds],
    joinedInWindow: a.joinedInWindow,
  }
}

// ─── The report ──────────────────────────────────────────────────────────────

const EDMONTON = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'America/Edmonton',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  hour12: false,
})

/** "2026-12-21 18:00 Edmonton (2026-12-22T01:00Z)". */
function when(d: Date): string {
  const parts = Object.fromEntries(EDMONTON.formatToParts(d).map((p) => [p.type, p.value]))
  const hour = parts['hour'] === '24' ? '00' : parts['hour']
  return `${parts['year']}-${parts['month']}-${parts['day']} ${hour}:${parts['minute']} Edmonton (${d.toISOString().slice(0, 16)}Z)`
}

const usd = (n: number): string => `$${n.toFixed(4)}`

/** "2026-12-21 18:30 Edmonton" (the report's call lines). */
function shortWhen(d: Date): string {
  const parts = Object.fromEntries(EDMONTON.formatToParts(d).map((p) => [p.type, p.value]))
  const hour = parts['hour'] === '24' ? '00' : parts['hour']
  return `${parts['year']}-${parts['month']}-${parts['day']} ${hour}:${parts['minute']} Edmonton`
}

/** One call line: pass time, purpose, model, tokens, cost. */
export function callLine(c: ReplayCall): string {
  const u = c.usage
  return `- ${shortWhen(c.at)} ${c.purpose} ${c.model}: in ${String(u.input_tokens)}, cache read ${String(u.cache_read_input_tokens ?? 0)}, cache write ${String(u.cache_creation_input_tokens ?? 0)}, out ${String(u.output_tokens)}, ${usd(c.usd)}`
}

function subjectsOf(e: MemoryEventDraft, names: ReadonlyMap<number, string>): string {
  const out = e.subjectPlayerIds.map((id) => names.get(id) ?? `player ${String(id)}`)
  if (e.subjectClub) out.push('the club')
  if (e.subjectReporter !== null) out.push(REPORTERS[e.subjectReporter].name)
  return out.length === 0 ? '(none)' : out.join(', ')
}

function str(v: unknown): string | null {
  return typeof v === 'string' && v.trim() !== '' ? v : null
}

function itemLine(e: MemoryEvent, names: ReadonlyMap<number, string>): string[] {
  const status = str(e.data['status'])
  const head = `- ${e.kind}${status === null ? '' : ` [${status}]`} ${subjectsOf(e, names)}: ${e.summary}`
  const lines = [head]
  const why = str(e.data['why'])
  if (why !== null) lines.push(`    why: ${why}`)
  const source = str(e.data['source'])
  lines.push(
    `    ${source === null ? 'no source message' : `source ${source}`}, at ${when(e.occurredAt)}${e.expiresAt === null ? '' : `, ends ${when(e.expiresAt)}`}`,
  )
  return lines
}

/** The automatic posts of a night: origin auto, status logged; a welcome group counts once. */
export function autoPostsOf(drafts: readonly StoryDraft[], night: string): number {
  return new Set(
    drafts
      .filter((d) => d.night === night && d.origin === 'auto' && d.status === 'logged')
      .map((d) => d.groupKey ?? `id:${String(d.id)}`),
  ).size
}

/** The plain-text report: per night, then the totals. */
export function formatReplay(r: ReplayResult, names: ReadonlyMap<number, string>): string {
  const writes = r.store.writes
  const nightOf = (w: DryRunWrite): string => nightKey(w.at)
  const saved = writes.flatMap((w) =>
    w.method === 'insertMemoryEvents'
      ? (w.detail as MemoryEvent[]).map((e) => ({ night: nightOf(w), e }))
      : [],
  )
  const closed = writes.flatMap((w) => {
    if (w.method !== 'closeFact') return []
    const d = w.detail as { eventId: number; endAt: Date; done: boolean; summary: string | null }
    return d.done ? [{ night: nightOf(w), ...d }] : []
  })
  const proposals: { night: string; playerId: number; discordName: string }[] = []
  const seenProposal = new Set<string>()
  for (const w of writes) {
    if (w.method !== 'updateEditorState') continue
    for (const p of (w.detail as EditorStatePatch).linkProposals ?? []) {
      const k = `${String(p.playerId)}:${p.discordUserId}`
      if (seenProposal.has(k)) continue
      seenProposal.add(k)
      proposals.push({ night: nightOf(w), playerId: p.playerId, discordName: p.discordName })
    }
  }
  const drafts = r.store.drafts
  const nights = [
    ...new Set([
      ...r.passes.map((p) => p.night),
      ...saved.map((s) => s.night),
      ...drafts.map((d) => d.night),
    ]),
  ].sort()

  const joinedNames = [...r.joinedInWindow.entries()].map(
    ([id, at]) => `${names.get(id) ?? `player ${String(id)}`} (first club game ${when(at)})`,
  )
  const out: string[] = [
    'STORY EDITOR DRY RUN (read only: nothing was written, posted or sent)',
    `Window: ${when(r.after)} to ${when(r.before)}`,
    `Passes: ${String(r.passes.length)}, one every ${String(r.stepMin)} min (and up to 3 more at the end while the cursor moves), mode log. Each pass reads only the messages, games and lineups up to its time.`,
    `Known members at the start: ${String(r.knownAtStart.length)} = the active title's EA members today, minus the ${String(r.joinedInWindow.size)} whose first club game in the title is after the window start${joinedNames.length === 0 ? '' : `: ${joinedNames.join('; ')}`}. Such a member is on the member list from that first game on.`,
    "Read as of today, not as of each pass: the guild members (Chel role, link proposals) and each night's fact sheet.",
    '',
  ]

  let totalCost = 0
  let totalCalls = 0
  let maxAuto = 0
  let maxNightCost = 0
  for (const night of nights) {
    const items = saved.filter(
      (s) => s.night === night && s.e.kind !== 'fact_conflict' && s.e.kind !== 'member_joined',
    )
    const conflicts = saved.filter((s) => s.night === night && s.e.kind === 'fact_conflict')
    const joined = saved.filter((s) => s.night === night && s.e.kind === 'member_joined')
    const ends = closed.filter((c) => c.night === night)
    const props = proposals.filter((p) => p.night === night)
    const nd = drafts.filter((d) => d.night === night)
    const auto = autoPostsOf(drafts, night)
    const cost = r.costByNight.get(night) ?? { usd: 0, calls: 0 }
    totalCost += cost.usd
    totalCalls += cost.calls
    maxAuto = Math.max(maxAuto, auto)
    maxNightCost = Math.max(maxNightCost, cost.usd)

    out.push(`== Night ${night} ==`)
    out.push(`Items saved (${String(items.length)}):`)
    for (const s of items) out.push(...itemLine(s.e, names))
    out.push(`Facts ended (${String(ends.length)}):`)
    for (const c of ends)
      out.push(`- event ${String(c.eventId)}: ${c.summary ?? '?'} (ends ${when(c.endAt)})`)
    out.push(`Conflicts (${String(conflicts.length)}):`)
    for (const s of conflicts) out.push(...itemLine(s.e, names))
    out.push(`New members (${String(joined.length)}):`)
    for (const s of joined) out.push(...itemLine(s.e, names))
    out.push(`Link proposals (${String(props.length)}):`)
    for (const p of props) {
      out.push(
        `- ${names.get(p.playerId) ?? `player ${String(p.playerId)}`} ↔ Discord "${p.discordName}"`,
      )
    }
    out.push(`Drafts it would make (${String(nd.length)}):`)
    for (const d of nd) {
      out.push(
        `- ${d.author.kind === 'fo' ? 'front office' : 'reporter'} ${d.author.id}, origin ${d.origin}, status ${d.status}, ${String([...d.body].length)} chars${d.replyToMessageId === null ? '' : `, reply to ${d.replyToMessageId}`}${d.groupKey === null ? '' : `, group ${d.groupKey}`}, at ${when(d.createdAt)}`,
      )
      out.push(`    text: ${d.body.replace(/\n/g, '\n          ')}`)
      out.push(`    why: ${d.why}`)
    }
    out.push(`Automatic posts it would make: ${String(auto)} (cap 3 a night)`)
    out.push(`Model cost: ${usd(cost.usd)} (${String(cost.calls)} calls; limit $0.50 a night)`)
    const nc = r.calls.filter((c) => c.night === night)
    const by = (p: ReplayCall['purpose']): string => {
      const xs = nc.filter((c) => c.purpose === p)
      return `${p} ${String(xs.length)} (${usd(xs.reduce((n, c) => n + c.usd, 0))})`
    }
    out.push(`Calls (${String(nc.length)}): ${by('extract')}, ${by('write')}, ${by('review')}`)
    for (const c of nc) out.push(callLine(c))
    out.push('')
  }

  const stops = r.passes.filter((p) => p.result.stopped !== null)
  out.push('== Totals ==')
  out.push(
    `Items saved: ${String(saved.filter((s) => s.e.kind !== 'fact_conflict' && s.e.kind !== 'member_joined').length)}; facts ended: ${String(closed.length)}; conflicts: ${String(saved.filter((s) => s.e.kind === 'fact_conflict').length)}; new members: ${String(saved.filter((s) => s.e.kind === 'member_joined').length)}; link proposals: ${String(proposals.length)}`,
  )
  out.push(
    `Drafts: ${String(drafts.length)}; automatic posts: ${String(nights.reduce((n, night) => n + autoPostsOf(drafts, night), 0))} (most in one night: ${String(maxAuto)})`,
  )
  out.push(
    `Model cost: ${usd(totalCost)} (${String(totalCalls)} calls; most in one night: ${usd(maxNightCost)})`,
  )
  out.push(
    `Passes stopped early: ${stops.length === 0 ? 'none' : stops.map((p) => `${when(p.at)} ${p.result.stopped ?? ''}`).join('; ')}`,
  )
  return out.join('\n')
}
