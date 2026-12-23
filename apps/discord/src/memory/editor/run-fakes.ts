// Fakes of the story editor's deps (no database, no Discord, no model, no network): the run
// tests and the /gm cook tests (press/cook.test.ts) share them.
import {
  memoryEventRuleProblem,
  storyDraftRuleProblem,
  type GameNight,
  type MemoryEvent,
  type MemoryEventDraft,
  type MemoryForWriter,
  type NewStoryDraft,
  type PressLevel,
  type StoryDraft,
} from '@eanhl/db/news'
import type { EditorState, EditorStatePatch, ListDraftsArgs, TitleMembers } from '@eanhl/db/queries'
import type { Usage } from '../../news/cost.ts'
import { oct12Response } from '../../news/test-fixtures.ts'
import type { ModelCall } from '../../news/writer.ts'
import { DiscordHttpError } from '../../press/thread-join.ts'
import { EXTRACT_SCHEMA } from './extract.ts'
import {
  createEditorRunState,
  type EditorDeps,
  type EditorRosterEntry,
  type EditorStore,
} from './run.ts'

// 2026-12-22T04:00Z = 21:00 Edmonton on 12-21: night 2026-12-21.
export const NOW = new Date('2026-12-22T04:00:00Z')
export const NIGHT = '2026-12-21'
export const CHANNEL = '900000000000000000'
export const GUILD = '100000000000000000'
export const CHEL_ROLE = '1423500221148696659'

export const STICK = 5
export const BEEV = 7
export const FAFA = 11
export const QUIET = 9 // "Leave me out"

export const sid = (n: number): string => String(1_000_000_000_000_000_000n + BigInt(n))
export const RAY_BOT = '701000000000000000'
export const GORD_BOT = '601000000000000000'
export const BEEV_USER = '502000000000000000'

// ─── Discord fake ────────────────────────────────────────────────────────────

export function raw(n: number, author: { id: string; bot?: boolean }, content: string, extra = {}) {
  return {
    id: sid(n),
    channel_id: CHANNEL,
    type: 0,
    author,
    content,
    timestamp: new Date(Date.UTC(2026, 11, 22, 3, n)).toISOString(),
    ...extra,
  }
}

export const RAY_POST = raw(
  1,
  { id: RAY_BOT, bot: true },
  'Stick Menace is suspended for one game.',
)
export const BEEV_REPLY = raw(2, { id: BEEV_USER }, 'this suspension is stupid', {
  type: 19,
  message_reference: { message_id: sid(1) },
})

export interface Discord {
  messages: Record<string, unknown>[]
  members: unknown[] | 'forbidden'
  paths: string[]
  fetchJson(path: string): Promise<unknown>
}

export function discord(messages: Record<string, unknown>[] = [RAY_POST, BEEV_REPLY]): Discord {
  const d: Discord = {
    messages,
    members: [],
    paths: [],
    fetchJson: (path) => {
      d.paths.push(path)
      if (path.startsWith(`/guilds/${GUILD}/members`)) {
        if (d.members === 'forbidden') return Promise.reject(new DiscordHttpError(403))
        return Promise.resolve(d.members)
      }
      if (path.startsWith(`/channels/${CHANNEL}/messages`)) {
        const after = /after=(\d+)/.exec(path)?.[1]
        const list = d.messages.filter(
          (m) => after === undefined || BigInt(String(m['id'])) > BigInt(after),
        )
        // Discord gives newest first
        return Promise.resolve([...list].reverse().slice(0, 100))
      }
      return Promise.reject(new Error(`unexpected path ${path}`))
    },
  }
  return d
}

// ─── Model fake ──────────────────────────────────────────────────────────────

export const USAGE: Usage = { input_tokens: 1000, output_tokens: 200 } // $0.008 at the fallback price
export type Req = Parameters<ModelCall>[0]

export function model(
  extracts: unknown[],
  text = 'In the club story Stick Menace sits. Gord has notes.',
) {
  const reqs: Req[] = []
  let i = 0
  const call: ModelCall = (req) => {
    reqs.push(req)
    let json: unknown
    if (req.schema === EXTRACT_SCHEMA) json = extracts[Math.min(i++, extracts.length - 1)] ?? null
    else if (req.purpose === 'review') json = { ok: true, problems: [] }
    else json = { text }
    return Promise.resolve({ json, refused: false, model: 'claude-test', usage: USAGE })
  }
  return { call, reqs, extractCalls: () => reqs.filter((r) => r.schema === EXTRACT_SCHEMA).length }
}

export const item = (over: Record<string, unknown> = {}) => ({
  kind: 'story_fact',
  playerIds: [STICK],
  reporter: 'none',
  characters: ['Ray'],
  club: false,
  summary: 'Ray suspended Stick Menace for one game',
  status: 'suspended',
  endType: 'games',
  endDate: '',
  source: 'M1', // the prompt's label of sid(1) in the default batch
  why: 'Ray posted it',
  confidence: 'high',
  ...over,
})

export const beat = (over: Record<string, unknown> = {}) => ({
  authorKind: 'reporter',
  authorId: 'pettibone',
  size: 'small',
  aboutKey: '',
  aboutSource: 'M1',
  replyTo: '',
  factToSave: [],
  why: 'Gord on the suspension',
  ...over,
})

export const ANSWER = {
  items: [item()],
  beats: [beat(), beat({ authorId: 'barlow', replyTo: 'M2', why: 'answer Beev' })],
}

// ─── Store fake ──────────────────────────────────────────────────────────────

export const ROSTER: EditorRosterEntry[] = [
  {
    playerId: STICK,
    name: 'Stick Menace',
    gamertag: 'StickMenace',
    nicknames: ['Stick'],
    pressLevel: 'full',
  },
  { playerId: BEEV, name: 'Beev', gamertag: 'Beevster', nicknames: [], pressLevel: 'full' },
  {
    playerId: FAFA,
    name: 'fafafooey99',
    gamertag: 'fafafooey99',
    nicknames: [],
    pressLevel: 'full',
  },
  { playerId: QUIET, name: 'Quiet Quinn', gamertag: 'QQ', nicknames: [], pressLevel: 'out' },
]

export class FakeStore implements EditorStore {
  state: EditorState = {
    cursorMessageId: null,
    knownMemberIds: [],
    nightKey: null,
    nightSpendUsd: 0,
    linkProposals: [],
  }
  events: MemoryEvent[] = []
  drafts: StoryDraft[] = []
  nights: GameNight[] = []
  members: number[] = [STICK, BEEV]
  closed: { id: number; at: Date }[] = []
  spendAdds: number[] = []
  writes = 0
  lockHeld = false
  failCursorOnce = false
  private nextId = 1

  async withRunLock<T>(fn: () => Promise<T>): Promise<{ ran: true; value: T } | { ran: false }> {
    if (this.lockHeld) return { ran: false }
    this.lockHeld = true
    try {
      return { ran: true, value: await fn() }
    } finally {
      this.lockHeld = false
    }
  }
  getEditorState(): Promise<EditorState> {
    return Promise.resolve({ ...this.state })
  }
  updateEditorState(p: EditorStatePatch): Promise<void> {
    this.writes++
    if (p.cursorMessageId !== undefined && this.failCursorOnce) {
      this.failCursorOnce = false
      return Promise.reject(new Error('cursor write failed'))
    }
    this.state = { ...this.state, ...p }
    return Promise.resolve()
  }
  addNightSpend(night: string, usd: number): Promise<number> {
    this.spendAdds.push(usd)
    this.state.nightSpendUsd = (this.state.nightKey === night ? this.state.nightSpendUsd : 0) + usd
    this.state.nightKey = night
    return Promise.resolve(this.state.nightSpendUsd)
  }
  monthNewsSpendUsd(): Promise<number> {
    return Promise.resolve(1)
  }
  /** Keys the "database" refuses (a foreign key the code cannot see). */
  refuseKeys = new Set<string>()
  /** As the real store: a row that breaks a database rule is dropped and named, never stored. */
  insertMemoryEvents(drafts: MemoryEventDraft[]): Promise<{
    inserted: number
    existing: number
    dropped: { dedupeKey: string; kind: string; why: string }[]
  }> {
    this.writes++
    let inserted = 0
    const dropped: { dedupeKey: string; kind: string; why: string }[] = []
    for (const d of drafts) {
      const why = this.refuseKeys.has(d.dedupeKey)
        ? 'news_memory_events_game_title_id_fkey'
        : memoryEventRuleProblem(d)
      if (why !== null) {
        dropped.push({ dedupeKey: d.dedupeKey, kind: d.kind, why })
        continue
      }
      if (this.events.some((e) => e.dedupeKey === d.dedupeKey)) continue
      this.events.push({ ...d, id: this.nextId++ })
      inserted++
    }
    return Promise.resolve({
      inserted,
      existing: drafts.length - inserted - dropped.length,
      dropped,
    })
  }
  listOpenFacts(now: Date): Promise<MemoryEvent[]> {
    return Promise.resolve(
      this.events
        .filter((e) => e.kind === 'story_fact' && (e.expiresAt === null || e.expiresAt > now))
        .map((e) => ({ ...e, data: { ...e.data } })),
    )
  }
  closeFact(id: number, at: Date): Promise<boolean> {
    const e = this.events.find((x) => x.id === id)
    if (!e || (e.expiresAt !== null && e.expiresAt <= at)) return Promise.resolve(false)
    e.expiresAt = at
    this.closed.push({ id, at })
    return Promise.resolve(true)
  }
  addFactSource(
    id: number,
    data: Record<string, unknown>,
    expiresAt: Date | null,
  ): Promise<boolean> {
    const e = this.events.find((x) => x.id === id)
    if (!e) return Promise.resolve(false)
    e.data = data
    e.expiresAt = expiresAt
    return Promise.resolve(true)
  }
  listNights(): Promise<GameNight[]> {
    return Promise.resolve(this.nights)
  }
  listTitleMembers(): Promise<TitleMembers | null> {
    return Promise.resolve({
      gameTitleId: 2,
      titleSlug: 'nhl26',
      members: this.members.map((id) => {
        const r = ROSTER.find((x) => x.playerId === id)!
        return { playerId: id, gamertag: r.gamertag, name: r.name }
      }),
    })
  }
  linkedDiscordUsers(): Promise<{ playerId: number; discordUserId: string }[]> {
    return Promise.resolve([{ playerId: BEEV, discordUserId: BEEV_USER }])
  }
  listPostedMessageIds(): Promise<Set<string>> {
    return Promise.resolve(
      new Set(this.drafts.flatMap((d) => (d.postedMessageId ? [d.postedMessageId] : []))),
    )
  }
  insertDrafts(drafts: NewStoryDraft[]): Promise<number[]> {
    this.writes++
    // as the database: a draft that breaks a rule must never reach the insert
    const bad = drafts.map(storyDraftRuleProblem).find((p) => p !== null)
    if (bad !== undefined) return Promise.reject(new Error(`fake database refused a draft: ${bad}`))
    return Promise.resolve(
      drafts.map((d) => {
        const id = this.nextId++
        this.drafts.push({ ...d, id, dmMessageId: null, postedMessageId: null, createdAt: NOW })
        return id
      }),
    )
  }
  listDrafts(args: ListDraftsArgs): Promise<StoryDraft[]> {
    return Promise.resolve(
      this.drafts.filter(
        (d) =>
          args.statuses.includes(d.status) && (args.night === undefined || d.night === args.night),
      ),
    )
  }
  setDraftStatus(
    id: number,
    from: StoryDraft['status'][],
    to: StoryDraft['status'],
  ): Promise<boolean> {
    const d = this.drafts.find((x) => x.id === id)
    if (!d || !from.includes(d.status)) return Promise.resolve(false)
    d.status = to
    return Promise.resolve(true)
  }
  countAutoPosted(): Promise<number> {
    return Promise.resolve(0)
  }
  loadPressLevels(): Promise<Map<number, PressLevel>> {
    return Promise.resolve(new Map(ROSTER.map((r) => [r.playerId, r.pressLevel])))
  }
  roster(): Promise<EditorRosterEntry[]> {
    return Promise.resolve(ROSTER)
  }
  memoryFor(): Promise<MemoryForWriter | null> {
    return Promise.resolve(null)
  }
}

export function deps(
  over: Partial<EditorDeps> & { store: EditorStore; call: ModelCall },
  d: Discord = discord(),
): EditorDeps & { logs: string[]; records: string[] } {
  const logs: string[] = []
  const records: string[] = []
  return {
    mode: 'on',
    now: () => NOW,
    log: (m) => logs.push(m),
    read: {
      fetchJson: (p) => d.fetchJson(p),
      botIds: {
        reporters: new Map([[GORD_BOT, 'pettibone' as const]]),
        fo: new Map([[RAY_BOT, 'ray']]),
        others: new Set<string>(),
      },
    },
    guildId: GUILD,
    channelId: CHANNEL,
    chelRoleId: CHEL_ROLE,
    record: (p) => {
      records.push(p)
      return Promise.resolve()
    },
    monthlyLimitUsd: 100,
    fetchFacts: () => Promise.resolve(oct12Response('night')),
    runState: createEditorRunState(),
    logs,
    records,
    ...over,
  }
}

export const AUTO = { origin: 'auto' as const, direction: null, maxBeats: 3 }
