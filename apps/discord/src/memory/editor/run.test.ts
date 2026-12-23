import test from 'node:test'
import assert from 'node:assert/strict'
import type {
  AbsenceInput,
  DeriveContext,
  GameNight,
  LinkProposal,
  MemoryEvent,
  MemoryEventDraft,
  MemoryForWriter,
  NewStoryDraft,
  PressLevel,
  StoryDraft,
} from '@eanhl/db/news'
import type { EditorState, EditorStatePatch, ListDraftsArgs, TitleMembers } from '@eanhl/db/queries'
import type { Usage } from '../../news/cost.ts'
import { oct12Response } from '../../news/test-fixtures.ts'
import type { ModelCall } from '../../news/writer.ts'
import { DiscordHttpError } from '../../press/thread-join.ts'
import { runMemoryPass, type MemoryStore } from '../pass.ts'
import { EXTRACT_SCHEMA } from './extract.ts'
import {
  STORY_NIGHT_LIMIT_USD,
  createEditorRunState,
  parseFoBotIds,
  runStoryEditor,
  storyEditorMode,
  type EditorDeps,
  type EditorRosterEntry,
  type EditorStore,
} from './run.ts'

// 2026-12-22T04:00Z = 21:00 Edmonton on 12-21: night 2026-12-21.
const NOW = new Date('2026-12-22T04:00:00Z')
const NIGHT = '2026-12-21'
const CHANNEL = '900000000000000000'
const GUILD = '100000000000000000'
const CHEL_ROLE = '1423500221148696659'

const STICK = 5
const BEEV = 7
const FAFA = 11
const QUIET = 9 // "Leave me out"

const sid = (n: number): string => String(1_000_000_000_000_000_000n + BigInt(n))
const RAY_BOT = '701000000000000000'
const GORD_BOT = '601000000000000000'
const BEEV_USER = '502000000000000000'

// ─── Discord fake ────────────────────────────────────────────────────────────

function raw(n: number, author: { id: string; bot?: boolean }, content: string, extra = {}) {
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

const RAY_POST = raw(1, { id: RAY_BOT, bot: true }, 'Stick Menace is suspended for one game.')
const BEEV_REPLY = raw(2, { id: BEEV_USER }, 'this suspension is stupid', {
  type: 19,
  message_reference: { message_id: sid(1) },
})

interface Discord {
  messages: Record<string, unknown>[]
  members: unknown[] | 'forbidden'
  paths: string[]
  fetchJson(path: string): Promise<unknown>
}

function discord(messages: Record<string, unknown>[] = [RAY_POST, BEEV_REPLY]): Discord {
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

const USAGE: Usage = { input_tokens: 1000, output_tokens: 200 } // $0.008 at the fallback price
type Req = Parameters<ModelCall>[0]

function model(extracts: unknown[], text = 'In the club story Stick Menace sits. Gord has notes.') {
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

const item = (over: Record<string, unknown> = {}) => ({
  kind: 'story_fact',
  playerIds: [STICK],
  reporter: 'none',
  characters: ['Ray'],
  club: false,
  summary: 'Ray suspended Stick Menace for one game',
  status: 'suspended',
  endType: 'games',
  endDate: '',
  source: sid(1),
  why: 'Ray posted it',
  confidence: 'high',
  ...over,
})

const beat = (over: Record<string, unknown> = {}) => ({
  authorKind: 'reporter',
  authorId: 'pettibone',
  size: 'small',
  aboutKey: '',
  aboutSource: sid(1),
  replyTo: '',
  factToSave: [],
  why: 'Gord on the suspension',
  ...over,
})

const ANSWER = {
  items: [item()],
  beats: [beat(), beat({ authorId: 'barlow', replyTo: sid(2), why: 'answer Beev' })],
}

// ─── Store fake ──────────────────────────────────────────────────────────────

const ROSTER: EditorRosterEntry[] = [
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

class FakeStore implements EditorStore {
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
  insertMemoryEvents(drafts: MemoryEventDraft[]): Promise<{ inserted: number; existing: number }> {
    this.writes++
    let inserted = 0
    for (const d of drafts) {
      if (this.events.some((e) => e.dedupeKey === d.dedupeKey)) continue
      this.events.push({ ...d, id: this.nextId++ })
      inserted++
    }
    return Promise.resolve({ inserted, existing: drafts.length - inserted })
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

function deps(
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

const AUTO = { origin: 'auto' as const, direction: null, maxBeats: 3 }

// ─── Tests ───────────────────────────────────────────────────────────────────

void test('storyEditorMode: off unless log or on', () => {
  assert.equal(storyEditorMode({}), 'off')
  assert.equal(storyEditorMode({ STORY_EDITOR: 'log' }), 'log')
  assert.equal(storyEditorMode({ STORY_EDITOR: ' on ' }), 'on')
  assert.equal(storyEditorMode({ STORY_EDITOR: 'yes' }), 'off')
  assert.equal(storyEditorMode({ STORY_EDITOR: '1' }), 'off')
})

void test('parseFoBotIds reads id=name pairs and drops bad ones', () => {
  const m = parseFoBotIds('ray=701000000000000000, bunk=702000000000000000,nobody=1,hal=abc')
  assert.deepEqual(
    [...m.entries()],
    [
      ['701000000000000000', 'ray'],
      ['702000000000000000', 'bunk'],
    ],
  )
  assert.equal(parseFoBotIds(undefined).size, 0)
})

void test('off mode does nothing', async () => {
  const store = new FakeStore()
  const d = discord()
  const m = model([ANSWER])
  const x = deps({ mode: 'off', store, call: m.call }, d)
  const r = await runStoryEditor(x, AUTO)
  assert.deepEqual(r, { saved: 0, drafts: [], spentUsd: 0, stopped: 'off' })
  assert.equal(m.reqs.length, 0)
  assert.deepEqual(d.paths, [])
  assert.equal(store.writes, 0)
})

void test('a run saves the items, moves the cursor after them and drafts the beats', async () => {
  const store = new FakeStore()
  const m = model([ANSWER])
  const x = deps({ store, call: m.call })
  const r = await runStoryEditor(x, AUTO)
  assert.equal(r.stopped, null)
  const fact = store.events.find((e) => e.kind === 'story_fact')
  assert.ok(fact !== undefined)
  assert.deepEqual(fact.subjectPlayerIds, [STICK])
  assert.equal(store.state.cursorMessageId, sid(2))
  // both beats are about the new fact (aboutSource → its key): two queued drafts with text
  assert.equal(store.drafts.length, 2)
  assert.deepEqual(
    r.drafts,
    store.drafts.map((d) => d.id),
  )
  assert.ok(store.drafts.every((d) => d.status === 'queued' && d.origin === 'auto'))
  assert.ok(store.drafts.every((d) => d.body.startsWith('In the club story')))
  assert.equal(store.drafts[1]?.replyToMessageId, sid(2))
  // the first run seeds the member list: no welcome
  assert.deepEqual(store.state.knownMemberIds, [STICK, BEEV])
  // every call recorded and counted in the night's spend
  assert.equal(x.records.length, m.reqs.length)
  assert.equal(store.spendAdds.length, m.reqs.length)
  assert.ok(Math.abs(r.spentUsd - 0.008 * m.reqs.length) < 1e-9)
})

void test('two runs over the same messages save once', async () => {
  // a) one after the other: the second run starts at the saved cursor and calls no model
  const store = new FakeStore()
  const m = model([ANSWER])
  await runStoryEditor(deps({ store, call: m.call }), AUTO)
  const events = store.events.length
  const drafts = store.drafts.length
  const calls = m.extractCalls()
  await runStoryEditor(deps({ store, call: m.call }), AUTO)
  assert.equal(store.events.length, events)
  assert.equal(store.drafts.length, drafts)
  assert.equal(m.extractCalls(), calls)

  // b) at the same time (the after-game pass, /gm cook): the second run finds the lock taken
  const busy = new FakeStore()
  const m2 = model([ANSWER])
  const slow = model([ANSWER])
  let inner: Awaited<ReturnType<typeof runStoryEditor>> | null = null
  const first = runStoryEditor(
    deps({
      store: busy,
      call: async (req) => {
        // while run 1 waits for the model, run 2 starts
        inner ??= await runStoryEditor(deps({ store: busy, call: m2.call }), AUTO)
        return slow.call(req)
      },
    }),
    AUTO,
  )
  await first
  assert.equal(inner!.stopped, 'busy')
  assert.equal(m2.reqs.length, 0)
  assert.equal(busy.events.filter((e) => e.kind === 'story_fact').length, 1)
  assert.equal(busy.drafts.length, 2)

  // c) the cursor write fails after the items are stored: the run stops before any draft; the
  //    next run reads the same messages again, the items dedupe and the beats are drafted once
  const flaky = new FakeStore()
  flaky.failCursorOnce = true
  const m3 = model([ANSWER])
  const x = deps({ store: flaky, call: m3.call })
  const r1 = await runStoryEditor(x, AUTO)
  assert.equal(r1.stopped, 'error')
  assert.ok(x.logs.some((l) => l.startsWith('[story]') && l.includes('cursor write failed')))
  assert.equal(flaky.state.cursorMessageId, null)
  assert.equal(flaky.events.filter((e) => e.kind === 'story_fact').length, 1)
  assert.equal(flaky.drafts.length, 0)
  await runStoryEditor(deps({ store: flaky, call: m3.call }), AUTO)
  assert.equal(flaky.events.filter((e) => e.kind === 'story_fact').length, 1)
  assert.equal(flaky.drafts.length, 2)
  assert.equal(flaky.state.cursorMessageId, sid(2))
})

void test('night limit stops the model call', async () => {
  const store = new FakeStore()
  store.state = { ...store.state, nightKey: NIGHT, nightSpendUsd: STORY_NIGHT_LIMIT_USD }
  const m = model([ANSWER])
  const x = deps({ store, call: m.call })
  const r = await runStoryEditor(x, AUTO)
  assert.equal(r.stopped, 'night limit')
  assert.equal(m.reqs.length, 0)
  assert.ok(x.logs.includes('[story] night limit reached'))
  assert.equal(store.state.cursorMessageId, null, 'unread messages wait for the next night')
  assert.equal(STORY_NIGHT_LIMIT_USD, 0.5)

  // the limit is reached by the read itself: no beat is written
  const near = new FakeStore()
  near.state = { ...near.state, nightKey: NIGHT, nightSpendUsd: 0.495 }
  const m2 = model([ANSWER])
  const y = deps({ store: near, call: m2.call })
  const r2 = await runStoryEditor(y, AUTO)
  assert.equal(m2.extractCalls(), 1)
  assert.equal(m2.reqs.length, 1)
  assert.equal(r2.stopped, 'night limit')
  assert.equal(near.drafts.length, 0)
  assert.equal(near.state.cursorMessageId, sid(2), 'the items were stored, so the cursor moves')

  // a new night starts again from 0
  const fresh = new FakeStore()
  fresh.state = { ...fresh.state, nightKey: '2026-12-20', nightSpendUsd: 0.9 }
  const m3 = model([ANSWER])
  const r3 = await runStoryEditor(deps({ store: fresh, call: m3.call }), AUTO)
  assert.equal(r3.stopped, null)
  assert.ok(m3.reqs.length > 0)
})

void test('the monthly cap stops the model call too', async () => {
  const store = new FakeStore()
  store.monthNewsSpendUsd = () => Promise.resolve(99.9)
  const m = model([ANSWER])
  const r = await runStoryEditor(deps({ store, call: m.call }), AUTO)
  assert.equal(r.stopped, 'month budget')
  assert.equal(m.reqs.length, 0)
})

void test('log mode saves the items and logs every draft', async () => {
  const store = new FakeStore()
  const m = model([ANSWER])
  const x = deps({ mode: 'log', store, call: m.call })
  await runStoryEditor(x, AUTO)
  assert.ok(store.events.some((e) => e.kind === 'story_fact'))
  assert.equal(store.drafts.length, 2)
  assert.ok(store.drafts.every((d) => d.status === 'logged'))
  assert.ok(x.logs.some((l) => l.startsWith('[story] log mode: would post')))
})

void test('an editor failure never fails the memory pass', async () => {
  const broken = new Proxy({} as EditorStore, {
    get: () => () => Promise.reject(new Error('db down')),
  })
  const passLogs: string[] = []
  let detectorsRan = false
  const memory: MemoryStore = {
    finalsSince: () => Promise.resolve(NOW),
    loadAbsenceInput: () => {
      detectorsRan = true
      return Promise.resolve(null as AbsenceInput | null)
    },
    loadClubFinalsInputs: () => Promise.resolve([]),
    loadContractYearInputs: () => Promise.resolve([]),
    loadFeudInputs: () => Promise.resolve({ rows: [], openFeuds: [] }),
    loadGmNoteInputs: () => Promise.resolve([]),
    loadDeriveContext: () =>
      Promise.resolve({
        now: NOW,
        currentSeasonIndex: 1,
        currentSeasonEndsAt: null,
        approvedContractIds: new Set(),
        clubGameTimes: [],
        gmPin: null,
      } as DeriveContext),
    loadOpenClaims: () => Promise.resolve([]),
    loadClaimEvidence: () => Promise.resolve(new Map()),
    applyClaimChecks: () => Promise.resolve(0),
    loadPressLevels: () => Promise.resolve(new Map()),
    insertMemoryEvents: () => Promise.resolve({ inserted: 0, existing: 0 }),
    listMemoryEvents: () => Promise.resolve([]),
    listMemoryStorylines: () => Promise.resolve([]),
    applyStorylinePlan: () => Promise.resolve({ upserted: 0, resolved: 0 }),
  }
  const m = model([ANSWER])
  const x = deps({ store: broken, call: m.call, log: (l) => passLogs.push(l) })
  const report = await runMemoryPass({
    now: () => NOW,
    log: (l) => passLogs.push(l),
    store: memory,
    dryRun: false,
    editor: () => runStoryEditor(x, AUTO),
  })
  assert.ok(detectorsRan, 'the detectors still ran')
  assert.ok(passLogs.some((l) => l.startsWith('[story]')))
  assert.ok(!report.failures.some((f) => f.startsWith('pass failed')))

  // a hook that throws by itself is caught by the pass too
  const logs2: string[] = []
  const report2 = await runMemoryPass({
    now: () => NOW,
    log: (l) => logs2.push(l),
    store: memory,
    dryRun: false,
    editor: () => Promise.reject(new Error('boom')),
  })
  assert.ok(logs2.some((l) => l.startsWith('[story]') && l.includes('boom')))
  assert.ok(report2.failures.some((f) => f.includes('story editor')))
  // a dry run never runs the editor
  let ran = false
  await runMemoryPass({
    now: () => NOW,
    log: () => undefined,
    store: memory,
    dryRun: true,
    editor: () => {
      ran = true
      return Promise.resolve()
    },
  })
  assert.equal(ran, false)
})

void test('ended facts get their end; a newer fact lifts an older one; a conflict when he played', async () => {
  const store = new FakeStore()
  store.state = { ...store.state, cursorMessageId: sid(9), knownMemberIds: [STICK, BEEV] }
  const base = {
    source: 'chel_chat' as const,
    trust: 'fact' as const,
    night: NIGHT,
    matchId: null,
    gameTitleId: null,
    subjectClub: false,
    subjectReporter: null,
    importance: 4 as const,
    expiresAt: null,
  }
  await store.insertMemoryEvents([
    {
      ...base,
      dedupeKey: 'story:a:5:suspended',
      kind: 'story_fact',
      occurredAt: new Date('2026-12-22T01:00:00Z'),
      subjectPlayerIds: [STICK],
      summary: 'Stick is suspended for one game',
      data: { status: 'suspended', end: { type: 'games' } },
    },
    {
      ...base,
      dedupeKey: 'story:b:7:suspended',
      kind: 'story_fact',
      occurredAt: new Date('2026-12-21T20:00:00Z'),
      subjectPlayerIds: [BEEV],
      summary: 'Beev is suspended',
      data: { status: 'suspended', end: { type: 'open' } },
    },
    {
      ...base,
      dedupeKey: 'story:c:7:reinstated',
      kind: 'story_fact',
      occurredAt: new Date('2026-12-21T22:00:00Z'),
      subjectPlayerIds: [BEEV],
      summary: 'Beev is reinstated',
      data: { status: 'reinstated', end: { type: 'open' } },
    },
  ])
  // he played twice on 12-21 after the post; the night ended at 06:00 on 12-22
  store.nights = [
    {
      night: NIGHT,
      endedAt: new Date('2026-12-22T13:00:00Z'),
      lineup: new Set([STICK]),
      games: [{ endedAt: new Date('2026-12-22T02:16:00Z'), lineup: new Set([STICK]) }],
    },
  ]
  const later = new Date('2026-12-22T14:00:00Z')
  const m = model([ANSWER])
  const d = discord([])
  await runStoryEditor({ ...deps({ store, call: m.call }, d), now: () => later }, AUTO)
  assert.deepEqual(
    store.closed.map((c) => [c.id, c.at.toISOString()]),
    [
      [2, '2026-12-21T22:00:00.000Z'], // lifted by the reinstatement
      [1, '2026-12-22T13:00:00.000Z'], // the games end
    ],
  )
  const conflicts = store.events.filter((e) => e.kind === 'fact_conflict')
  assert.equal(conflicts.length, 1)
  assert.deepEqual(conflicts[0]?.subjectPlayerIds, [STICK])
  assert.equal(m.reqs.length, 0, 'no new message: no model call')
})

void test('a repeat adds a source and never moves the end', async () => {
  const store = new FakeStore()
  store.state = { ...store.state, knownMemberIds: [STICK, BEEV] }
  const m = model([
    { items: [item()], beats: [] },
    { items: [item({ source: sid(3), why: 'Gord repeats it' })], beats: [] },
  ])
  await runStoryEditor(deps({ store, call: m.call }), AUTO)
  const before = store.events.find((e) => e.kind === 'story_fact')!
  assert.equal(before.expiresAt, null)
  const d = discord([
    RAY_POST,
    BEEV_REPLY,
    raw(3, { id: RAY_BOT, bot: true }, 'Reminder: Stick Menace is suspended for one game.'),
  ])
  await runStoryEditor(deps({ store, call: m.call }, d), AUTO)
  const facts = store.events.filter((e) => e.kind === 'story_fact')
  assert.equal(facts.length, 1)
  assert.deepEqual(facts[0]?.data['sources'], [sid(1), sid(3)])
  assert.equal(facts[0]?.expiresAt, null, 'a games end stays a games end')
})

void test('new members: the next run welcomes one; a 403 gives no proposals, logged once a night', async () => {
  const store = new FakeStore()
  store.state = { ...store.state, knownMemberIds: [STICK, BEEV], cursorMessageId: sid(9) }
  store.members = [STICK, BEEV, FAFA, QUIET]
  const d = discord([])
  d.members = 'forbidden'
  const m = model([ANSWER], 'Welcome to the club, fafafooey99.')
  const runState = createEditorRunState()
  const x = deps({ store, call: m.call, runState }, d)
  await runStoryEditor(x, AUTO)
  const joined = store.events.filter((e) => e.kind === 'member_joined')
  // the "Leave me out" player gets no event
  assert.deepEqual(
    joined.map((e) => e.subjectPlayerIds),
    [[FAFA]],
  )
  assert.equal(joined[0]?.data['chelRole'], null)
  const welcome = store.drafts.filter((dr) => dr.groupKey === `welcome:${String(FAFA)}`)
  assert.equal(welcome.length, 2)
  assert.deepEqual(
    store.state.knownMemberIds.sort((a, b) => a - b),
    [STICK, BEEV, QUIET, FAFA].sort((a, b) => a - b),
  )
  assert.deepEqual(store.state.linkProposals, [])
  assert.equal(x.logs.filter((l) => l.includes('Server Members Intent')).length, 1)
  // a second run the same night: no second log line, no second welcome
  await runStoryEditor(deps({ store, call: m.call, runState }, d), AUTO)
  assert.equal(x.logs.filter((l) => l.includes('Server Members Intent')).length, 1)
  assert.equal(store.drafts.filter((dr) => dr.groupKey !== null).length, 2)
})

void test("a Chel-role member with the new player's gamertag is proposed, never linked", async () => {
  const store = new FakeStore()
  store.state = { ...store.state, knownMemberIds: [STICK, BEEV], cursorMessageId: sid(9) }
  store.members = [STICK, BEEV, FAFA]
  const d = discord([])
  d.members = [
    { user: { id: '503000000000000000', username: 'FaFaFooey' }, nick: null, roles: [CHEL_ROLE] },
    { user: { id: BEEV_USER, username: 'beev' }, nick: null, roles: [CHEL_ROLE] },
  ]
  const m = model([ANSWER])
  await runStoryEditor(deps({ store, call: m.call }, d), AUTO)
  const props: LinkProposal[] = store.state.linkProposals
  assert.deepEqual(
    props.map((p) => [p.playerId, p.discordUserId]),
    [[FAFA, '503000000000000000']],
  )
  assert.equal(store.events.find((e) => e.kind === 'member_joined')?.data['chelRole'], false)
  // the same proposal is not added twice
  await runStoryEditor(deps({ store, call: m.call }, d), AUTO)
  assert.equal(store.state.linkProposals.length, 1)
})

void test('a big beat saves its fact only through the gate; a dropped fact drops the beat', async () => {
  const store = new FakeStore()
  store.state = { ...store.state, knownMemberIds: [STICK, BEEV] }
  const fine = item({
    summary: 'Ray suspends Stick Menace until the end of the year',
    status: 'suspended',
    endType: 'date',
    endDate: '2026-12-30',
    source: sid(2),
    why: 'he played while out',
  })
  const m = model([
    {
      items: [item()],
      beats: [
        beat({
          authorKind: 'fo',
          authorId: 'ray',
          size: 'big',
          factToSave: [fine],
          why: 'a longer ban',
        }),
        // an unknown player id: the gate drops the fact, so the beat goes too
        beat({
          authorKind: 'fo',
          authorId: 'ray',
          size: 'big',
          factToSave: [item({ playerIds: [999] })],
          why: 'bad',
        }),
        // a consequence by a reporter is not allowed
        beat({ size: 'big', factToSave: [fine], why: 'reporter consequence' }),
      ],
    },
  ])
  const x = deps({ store, call: m.call })
  await runStoryEditor(x, AUTO)
  assert.equal(store.drafts.length, 1)
  const d = store.drafts[0]!
  assert.equal(d.status, 'waiting')
  assert.equal(d.origin, 'tap')
  assert.equal(d.factToSave?.kind, 'story_fact')
  assert.equal(d.factToSave?.trust, 'fact')
  assert.deepEqual(d.factToSave?.subjectPlayerIds, [STICK])
  assert.equal(
    store.events.filter((e) => e.kind === 'story_fact').length,
    1,
    'not saved before the Post',
  )
})

void test('a cook with nothing new reads the last messages again and keeps the cursor', async () => {
  const store = new FakeStore()
  const m = model([ANSWER])
  await runStoryEditor(deps({ store, call: m.call }), AUTO)
  const cursor = store.state.cursorMessageId
  const m2 = model([{ items: [item()], beats: [beat({ aboutSource: '', aboutKey: '' })] }])
  const r = await runStoryEditor(deps({ store, call: m2.call }), {
    origin: 'cook',
    direction: 'make Gord go after Stick',
    maxBeats: 3,
  })
  assert.equal(m2.extractCalls(), 1)
  assert.match(m2.reqs[0]!.user, /make Gord go after Stick/)
  assert.equal(store.state.cursorMessageId, cursor)
  assert.equal(store.events.filter((e) => e.kind === 'story_fact').length, 1)
  const cooked = store.drafts.filter((d) => d.origin === 'cook')
  assert.equal(cooked.length, 1)
  assert.equal(cooked[0]?.status, 'waiting')
  assert.deepEqual(
    r.drafts,
    cooked.map((d) => d.id),
  )
})

void test('no fact sheet: items are saved, no draft is written', async () => {
  const store = new FakeStore()
  const m = model([ANSWER])
  const x = deps({ store, call: m.call, fetchFacts: () => Promise.reject(new Error('HTTP 404')) })
  await runStoryEditor(x, AUTO)
  assert.ok(store.events.some((e) => e.kind === 'story_fact'))
  assert.equal(store.drafts.length, 0)
  assert.ok(x.logs.some((l) => l.startsWith('[story]') && l.includes('fact sheet')))
})

// ─── Fix round 1 ─────────────────────────────────────────────────────────────

void test('the time budget stops further model calls', async () => {
  const store = new FakeStore()
  let t = 0
  const inner = model([ANSWER])
  // every model call takes 60 s of the run's clock
  const call: ModelCall = (req) => {
    t += 60_000
    return inner.call(req)
  }
  const x = deps({ store, call, clock: () => t, timeBudgetMs: 90_000 })
  const r = await runStoryEditor(x, AUTO)
  // the read at 0 s and the first write at 60 s start; the review at 120 s does not
  assert.equal(inner.reqs.length, 2)
  assert.equal(r.stopped, 'time budget')
  assert.ok(x.logs.includes('[story] time budget reached'))
  assert.equal(store.drafts.length, 0)
  assert.equal(
    store.state.cursorMessageId,
    sid(2),
    'the items were stored before the budget ran out',
  )

  // the budget is reached before the read: the cursor stays
  const late = new FakeStore()
  const m2 = model([ANSWER])
  let t2 = 0
  const y = deps({
    store: late,
    call: m2.call,
    clock: () => {
      t2 += 100_000
      return t2
    },
    timeBudgetMs: 90_000,
  })
  const r2 = await runStoryEditor(y, AUTO)
  assert.equal(m2.reqs.length, 0)
  assert.equal(r2.stopped, 'time budget')
  assert.equal(late.state.cursorMessageId, null)
})

void test('a hung model call times out and the run returns', async () => {
  const store = new FakeStore()
  const hung: ModelCall = () => new Promise(() => undefined)
  const x = deps({ store, call: hung, callTimeoutMs: 20 })
  const r = await runStoryEditor(x, AUTO)
  assert.equal(r.stopped, 'model')
  assert.ok(x.logs.some((l) => l.startsWith('[story]') && l.includes('timed out')))
  assert.equal(store.state.cursorMessageId, null, 'the batch is read again next time')
})

void test('ended-night drafts expire on every run', async () => {
  const store = new FakeStore()
  store.state = { ...store.state, cursorMessageId: sid(9), knownMemberIds: [STICK, BEEV] }
  const draft = (id: number, night: string, status: StoryDraft['status']): StoryDraft => ({
    id,
    night,
    origin: status === 'queued' ? 'auto' : 'tap',
    status,
    author: { kind: 'reporter', id: 'barlow' },
    body: 'x',
    replyToMessageId: null,
    groupKey: null,
    factToSave: null,
    why: '',
    dmMessageId: null,
    postedMessageId: null,
    createdAt: NOW,
  })
  store.drafts = [
    draft(901, '2026-12-20', 'waiting'),
    draft(902, '2026-12-20', 'queued'),
    draft(903, NIGHT, 'waiting'),
    draft(904, '2026-12-20', 'logged'),
  ]
  const m = model([ANSWER])
  await runStoryEditor(deps({ store, call: m.call }, discord([])), AUTO)
  assert.deepEqual(
    store.drafts.map((d) => [d.id, d.status]),
    [
      [901, 'expired'],
      [902, 'expired'],
      [903, 'waiting'],
      [904, 'logged'],
    ],
  )
})

void test('the spend counts when the usage row fails', async () => {
  const store = new FakeStore()
  const m = model([ANSWER])
  const x = deps({
    store,
    call: m.call,
    record: () => Promise.reject(new Error('usage insert failed')),
  })
  await runStoryEditor(x, AUTO)
  assert.ok(store.spendAdds.length >= 1)
  assert.ok(store.state.nightSpendUsd > 0)
})

void test('a batch of own posts only makes no model call', async () => {
  const store = new FakeStore()
  store.listPostedMessageIds = () => Promise.resolve(new Set([sid(1), sid(2)]))
  const m = model([ANSWER])
  const r = await runStoryEditor(deps({ store, call: m.call }), AUTO)
  assert.equal(m.reqs.length, 0)
  assert.equal(r.stopped, null)
  assert.equal(store.state.cursorMessageId, sid(2))
})
