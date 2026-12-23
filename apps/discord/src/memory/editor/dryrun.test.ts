import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { GameNight, MemoryEventDraft, NewStoryDraft } from '@eanhl/db/news'
import {
  EDITOR_STORE_METHODS,
  boundedFetchJson,
  createDryRunStore,
  formatReplay,
  getOnlyFetch,
  membersAtStart,
  outPathProblem,
  parseBound,
  readOnlyDatabaseUrl,
  readOnlySession,
  refuseDiscordWrites,
  replayStoryEditor,
  snowflakeAt,
  timeOfSnowflake,
} from './dryrun.ts'
import { EXTRACT_SCHEMA } from './extract.ts'
import type { EditorStore } from './run.ts'
import {
  BEEV,
  CHANNEL,
  GUILD,
  FakeStore,
  RAY_BOT,
  STICK,
  beat,
  deps as fakeDeps,
  discord,
  item,
  model,
} from './run-fakes.ts'

// ─── Fakes ───────────────────────────────────────────────────────────────────

const WRITE_METHODS = Object.entries(EDITOR_STORE_METHODS)
  .filter(([, k]) => k === 'write')
  .map(([m]) => m as keyof EditorStore)

/** A store whose every write method throws and counts: a dry run must never reach one. */
class WriteTrapStore extends FakeStore {
  trapped: string[] = []
  constructor() {
    super()
    for (const m of WRITE_METHODS) {
      ;(this as unknown as Record<string, unknown>)[m] = () => {
        this.trapped.push(m)
        throw new Error(`database write ${m}`)
      }
    }
  }
}

const T0 = new Date('2026-12-22T01:00:00Z') // 18:00 Edmonton, 12-21

function chel(at: Date, author: { id: string; bot?: boolean }, content: string) {
  return {
    id: snowflakeAt(at),
    channel_id: CHANNEL,
    type: 0,
    author,
    content,
    timestamp: at.toISOString(),
  }
}

const fact = (over: Partial<MemoryEventDraft> = {}): MemoryEventDraft => ({
  dedupeKey: 'story_fact:test:1',
  kind: 'story_fact',
  source: 'chel_chat',
  trust: 'fact',
  occurredAt: T0,
  night: '2026-12-21',
  matchId: null,
  gameTitleId: null,
  subjectPlayerIds: [STICK],
  subjectClub: false,
  subjectReporter: null,
  summary: 'Ray suspended Stick Menace',
  data: { status: 'suspended', source: '1' },
  importance: 4,
  expiresAt: null,
  ...over,
})

const draft = (over: Partial<NewStoryDraft> = {}): NewStoryDraft => ({
  night: '2026-12-21',
  origin: 'auto',
  status: 'logged',
  author: { kind: 'reporter', id: 'barlow' },
  body: 'Stick sits tonight.',
  replyToMessageId: null,
  groupKey: null,
  factToSave: null,
  why: 'the suspension',
  ...over,
})

// ─── The store ───────────────────────────────────────────────────────────────

void test('the dry run store writes nothing', async () => {
  const base = new WriteTrapStore()
  let now = T0
  const store = createDryRunStore(base, {
    state: {
      cursorMessageId: '5',
      knownMemberIds: [STICK],
      nightKey: null,
      nightSpendUsd: 0,
      linkProposals: [],
    },
    clock: () => now,
  })

  // every EditorStore method is named read or write, and the store has each one
  const keys = Object.keys(EDITOR_STORE_METHODS).sort()
  assert.deepEqual(keys, [
    'addFactSource',
    'addNightSpend',
    'closeFact',
    'countAutoPosted',
    'getEditorState',
    'insertDrafts',
    'insertMemoryEvents',
    'linkedDiscordUsers',
    'listDrafts',
    'listNights',
    'listOpenFacts',
    'listPostedMessageIds',
    'listTitleMembers',
    'loadPressLevels',
    'memoryFor',
    'monthNewsSpendUsd',
    'roster',
    'setDraftStatus',
    'updateEditorState',
    'withRunLock',
  ])
  for (const k of keys)
    assert.equal(typeof (store as unknown as Record<string, unknown>)[k], 'function')

  // every write method: recorded, answered as a real write would answer
  const lock = await store.withRunLock(() => Promise.resolve(7))
  assert.deepEqual(lock, { ran: true, value: 7 })
  await store.updateEditorState({ cursorMessageId: '9' })
  assert.equal(await store.addNightSpend('2026-12-21', 0.1), 0.1)
  assert.equal(await store.addNightSpend('2026-12-21', 0.05), 0.15000000000000002)
  assert.deepEqual(await store.insertMemoryEvents([fact()]), {
    inserted: 1,
    existing: 0,
    dropped: [],
  })
  assert.deepEqual(await store.insertMemoryEvents([fact()]), {
    inserted: 0,
    existing: 1,
    dropped: [],
  })
  // a row that breaks a database rule is dropped, as the real store drops it
  const bad = await store.insertMemoryEvents([
    {
      ...fact(),
      dedupeKey: 'no-subject',
      subjectPlayerIds: [],
      subjectClub: false,
      subjectReporter: null,
    },
  ])
  assert.equal(bad.inserted, 0)
  assert.match(bad.dropped[0]?.why ?? '', /news_memory_events_subject_check/)
  const [open] = await store.listOpenFacts(now)
  assert.ok(open !== undefined)
  assert.equal(
    await store.addFactSource(open.id, { ...open.data, sources: ['1', '2'] }, null, now),
    true,
  )
  const ids = await store.insertDrafts([draft(), draft({ status: 'waiting', origin: 'tap' })])
  assert.equal(ids.length, 2)
  assert.equal(await store.setDraftStatus(ids[1]!, ['waiting'], 'expired'), true)
  assert.equal(await store.setDraftStatus(ids[1]!, ['waiting'], 'expired'), false)
  now = new Date(T0.getTime() + 60_000)
  assert.equal(await store.closeFact(open.id, now), true)

  // later reads see the earlier writes
  assert.equal((await store.getEditorState()).cursorMessageId, '9')
  assert.equal((await store.getEditorState()).nightSpendUsd, 0.15000000000000002)
  assert.deepEqual(await store.listOpenFacts(new Date(now.getTime() + 1)), [])
  assert.equal((await store.listDrafts({ statuses: ['logged'] })).length, 1)
  assert.equal((await store.listDrafts({ statuses: ['expired'], night: '2026-12-21' })).length, 1)
  // a bad draft throws as the real insert does
  await assert.rejects(store.insertDrafts([draft({ body: '' })]))

  // nothing reached the database; every write is in the record
  assert.deepEqual(base.trapped, [])
  assert.equal(base.writes, 0)
  assert.deepEqual(
    [...new Set(store.writes.map((w) => w.method))].sort(),
    [...WRITE_METHODS].sort(),
  )
})

void test('the dry run store: reads go to the database, a member who joins later is hidden', async () => {
  const base = new WriteTrapStore()
  base.members = [STICK, BEEV]
  const logs: string[] = []
  let now = T0
  const store = createDryRunStore(base, {
    state: {
      cursorMessageId: null,
      knownMemberIds: [STICK],
      nightKey: null,
      nightSpendUsd: 0,
      linkProposals: [],
    },
    clock: () => now,
    joinedInWindow: new Map([[BEEV, new Date(T0.getTime() + 3_600_000)]]),
    dbFactsBefore: T0,
    log: (m) => logs.push(m),
  })
  assert.deepEqual(
    (await store.listTitleMembers())?.members.map((m) => m.playerId),
    [STICK],
  )
  // the database's open facts: only those from before the window (the replay saves the rest)
  base.events.push(
    { ...fact({ dedupeKey: 'old', occurredAt: new Date(T0.getTime() - 3_600_000) }), id: 1 },
    { ...fact({ dedupeKey: 'in-window', occurredAt: new Date(T0.getTime() + 60_000) }), id: 2 },
  )
  assert.deepEqual(
    (await store.listOpenFacts(new Date(T0.getTime() + 3_600_000))).map((f) => f.dedupeKey),
    ['old'],
  )
  now = new Date(T0.getTime() + 3_600_000)
  assert.deepEqual(
    (await store.listTitleMembers())?.members.map((m) => m.playerId),
    [STICK, BEEV],
  )
  assert.equal((await store.roster()).length, (await base.roster()).length)
  // a failed read of the posts table (no 0099 yet): logged, then the empty answer
  const noTable = new WriteTrapStore()
  noTable.countAutoPosted = () => Promise.reject(new Error('relation does not exist'))
  noTable.listPostedMessageIds = () => Promise.reject(new Error('relation does not exist'))
  const fallback = createDryRunStore(noTable, {
    state: { ...(await store.getEditorState()) },
    clock: () => now,
    log: (m) => logs.push(m),
  })
  assert.equal(await fallback.countAutoPosted('2026-12-21'), 0)
  assert.deepEqual(await fallback.listPostedMessageIds(14), new Set())
  assert.equal(logs.filter((l) => /relation does not exist/.test(l)).length, 2)
  // the month spend: the database's plus the dry run's own
  await store.addNightSpend('2026-12-21', 0.25)
  assert.equal(await store.monthNewsSpendUsd(now), 1.25)
})

// ─── Discord: GET only, bounded reads ────────────────────────────────────────

void test('the GET-only fetch refuses POST', async () => {
  const seen: string[] = []
  const inner = ((input: string | URL | Request, init?: RequestInit) => {
    seen.push(`${init?.method ?? 'GET'} ${String(input)}`)
    return Promise.resolve(new Response('[]'))
  }) as typeof fetch
  const f = getOnlyFetch(inner)
  for (const method of ['POST', 'PATCH', 'PUT', 'DELETE', 'post']) {
    await assert.rejects(
      f('https://discord.com/api/v10/channels/1/messages', { method }),
      /GET only/,
    )
  }
  await assert.rejects(
    f(new Request('https://discord.com/api/v10/channels/1/messages', { method: 'POST' })),
    /GET only/,
  )
  assert.deepEqual(seen, [])
  await f('https://discord.com/api/v10/users/@me', { method: 'GET' })
  await f('https://discord.com/api/v10/users/@me')
  assert.equal(seen.length, 2)

  // the process-wide guard: no write to Discord; other hosts (the model API) pass
  const g = refuseDiscordWrites(inner)
  await assert.rejects(g('https://discord.com/api/v10/channels/1/messages', { method: 'POST' }))
  await assert.rejects(g('https://discordapp.com/api/webhooks/1/x', { method: 'POST' }))
  await g('https://api.anthropic.com/v1/messages', { method: 'POST' })
  assert.equal(seen.length, 3)
})

void test('the time-to-snowflake helper', () => {
  assert.equal(snowflakeAt(new Date(1_420_070_400_000)), '0')
  // Discord's documented example: 175928847299117063 = 2016-04-30T11:18:25.796Z
  assert.equal(snowflakeAt(new Date(1_462_015_105_796)), String(41_944_705_796n << 22n))
  assert.equal(timeOfSnowflake('175928847299117063').getTime(), 1_462_015_105_796)
  assert.equal(timeOfSnowflake(snowflakeAt(T0)).getTime(), T0.getTime())

  assert.deepEqual(parseBound('2026-12-21T18:00:00-07:00'), {
    at: new Date('2026-12-22T01:00:00Z'),
    id: null,
  })
  assert.deepEqual(parseBound('175928847299117063'), {
    at: new Date(1_462_015_105_796),
    id: '175928847299117063',
  })
  // a time with no zone would be read in the machine's zone: refused
  assert.equal(parseBound('2026-12-21T18:00:00'), null)
  assert.equal(parseBound('soon'), null)

  assert.equal(
    readOnlyDatabaseUrl('postgres://u:p@h:5433/eanhl?default_transaction_read_only=on'),
    true,
  )
  assert.equal(readOnlyDatabaseUrl('postgres://u:p@h:5433/eanhl'), false)
  assert.equal(readOnlyDatabaseUrl(undefined), false)
})

void test('the read-only URL rule parses the query', async () => {
  const ok = 'postgres://u:p@h:5433/eanhl?default_transaction_read_only=on'
  assert.equal(readOnlyDatabaseUrl(ok), true)
  assert.equal(readOnlyDatabaseUrl(`${ok}&sslmode=disable`), true)
  // the text in the password, the path or another value is no read-only setting
  assert.equal(
    readOnlyDatabaseUrl('postgres://u:default_transaction_read_only=on@h:5433/eanhl'),
    false,
  )
  assert.equal(
    readOnlyDatabaseUrl('postgres://u:p@h/eanhl?x=default_transaction_read_only=on'),
    false,
  )
  // a second value that is not `on` wins in some clients: refused
  assert.equal(readOnlyDatabaseUrl(`${ok}&default_transaction_read_only=off`), false)
  assert.equal(
    readOnlyDatabaseUrl('postgres://u:p@h/eanhl?default_transaction_read_only=ON'),
    false,
  )
  assert.equal(readOnlyDatabaseUrl('not a url default_transaction_read_only=on'), false)

  // the session check after the pool opens: only `on` passes; a failed read is a refusal
  assert.equal(await readOnlySession(() => Promise.resolve('on')), true)
  assert.equal(await readOnlySession(() => Promise.resolve('off')), false)
  assert.equal(await readOnlySession(() => Promise.reject(new Error('no db'))), false)
})

void test('the bounded read hides messages after the bound', async () => {
  const a = chel(new Date(T0.getTime() + 60_000), { id: RAY_BOT, bot: true }, 'first')
  const b = chel(new Date(T0.getTime() + 3_600_000), { id: RAY_BOT, bot: true }, 'second')
  const d = discord([a, b])
  let bound = snowflakeAt(new Date(T0.getTime() + 1_800_000))
  const f = boundedFetchJson(d.fetchJson, CHANNEL, () => bound)
  const page = (await f(`/channels/${CHANNEL}/messages?after=${snowflakeAt(T0)}&limit=100`)) as {
    content: string
  }[]
  assert.deepEqual(
    page.map((m) => m.content),
    ['first'],
  )
  // no cursor: a `before` bound is added
  await f(`/channels/${CHANNEL}/messages?limit=100`)
  assert.match(d.paths.at(-1)!, /before=\d+/)
  bound = snowflakeAt(new Date(T0.getTime() + 7_200_000))
  const all = (await f(`/channels/${CHANNEL}/messages?after=${snowflakeAt(T0)}&limit=100`)) as {
    content: string
  }[]
  assert.equal(all.length, 2)
  // other paths pass as they are
  d.members = []
  assert.deepEqual(await f('/guilds/100000000000000000/members?limit=1000'), [])
})

// ─── The report file ─────────────────────────────────────────────────────────

void test('the report file must be outside the repo', () => {
  const tmp = mkdtempSync(join(tmpdir(), 'story-dryrun-'))
  try {
    const repo = join(tmp, 'repo')
    const code = join(repo, 'apps', 'discord', 'src')
    const outside = join(tmp, 'outside')
    mkdirSync(code, { recursive: true })
    mkdirSync(outside)
    writeFileSync(join(repo, 'pnpm-workspace.yaml'), '')
    symlinkSync(repo, join(outside, 'link'))

    assert.equal(outPathProblem(join(outside, 'r.txt'), code, code), null)
    assert.equal(outPathProblem('../outside/r.txt', repo, code), null)
    // inside the repo: relative, absolute, absolute with `..`, through a symlink
    assert.match(outPathProblem('r.txt', code, code) ?? '', /outside the repo/)
    assert.match(outPathProblem(join(repo, 'r.txt'), outside, code) ?? '', /outside the repo/)
    assert.match(
      outPathProblem(`${outside}/../repo/apps/r.txt`, outside, code) ?? '',
      /outside the repo/,
    )
    assert.match(
      outPathProblem(join(outside, 'link', 'r.txt'), outside, code) ?? '',
      /outside the repo/,
    )
    // a folder that is not there
    assert.match(outPathProblem(join(outside, 'nope', 'r.txt'), outside, code) ?? '', /folder/)
  } finally {
    rmSync(tmp, { recursive: true, force: true })
  }
})

// ─── Known members ───────────────────────────────────────────────────────────

void test('membersAtStart: a member whose first club game is in the window is new', () => {
  const night = (endedAt: Date, lineup: number[]): GameNight => ({
    night: '2026-12-21',
    endedAt,
    lineup: new Set(lineup),
    games: [{ endedAt, lineup: new Set(lineup) }],
  })
  const later = new Date(T0.getTime() + 7_200_000)
  const r = membersAtStart(
    [1, 2, 3, 4],
    [night(new Date(T0.getTime() - 86_400_000), [1, 2])],
    [night(new Date(T0.getTime() + 3_600_000), [1, 3]), night(later, [3, 9])],
  )
  // 4 has no club game: known (not new); 3 first played in the window
  assert.deepEqual(r.known, [1, 2, 4])
  assert.deepEqual([...r.joined.entries()], [[3, new Date(T0.getTime() + 3_600_000)]])
})

// ─── The replay ──────────────────────────────────────────────────────────────

void test('the replay hides messages after now and writes nothing', async () => {
  const first = chel(
    new Date(T0.getTime() + 10 * 60_000),
    { id: RAY_BOT, bot: true },
    'Stick Menace is suspended for one game.',
  )
  const second = chel(
    new Date(T0.getTime() + 50 * 60_000),
    { id: RAY_BOT, bot: true },
    'LATER POST about the lineup.',
  )
  const d = discord([first, second])
  const m = model([
    {
      items: [item({ source: 'M1' })], // the prompt's label of the first message
      beats: [beat({ aboutSource: 'M1' })],
    },
    { items: [], beats: [] },
  ])
  const base = new WriteTrapStore()
  const template = fakeDeps({ store: base, call: m.call }, d)
  const result = await replayStoryEditor({
    after: T0,
    before: new Date(T0.getTime() + 60 * 60_000),
    stepMin: 30,
    cursor: snowflakeAt(T0),
    beforeId: null,
    reads: base,
    knownMemberIds: [STICK, BEEV],
    joinedInWindow: new Map(),
    deps: template,
  })

  // pass 1 (18:30) saw only the first message; pass 2 (19:00) the second
  const extracts = m.reqs.filter((r) => r.schema === EXTRACT_SCHEMA)
  assert.ok(extracts.length >= 2)
  assert.match(extracts[0]!.user, /suspended for one game/)
  assert.doesNotMatch(extracts[0]!.user, /LATER POST/)
  assert.match(extracts[1]!.user, /LATER POST/)
  // 18:30, 19:00, then one more at 19:00 because the cursor moved in the last pass
  assert.deepEqual(
    result.passes.map((p) => (p.at.getTime() - T0.getTime()) / 60_000),
    [30, 60, 60],
  )

  // saved and drafted in memory only; mode log; cost by night
  assert.deepEqual(base.trapped, [])
  assert.equal(base.writes, 0)
  assert.ok(result.store.events.some((e) => e.kind === 'story_fact'))
  assert.ok(result.store.drafts.every((x) => x.status === 'logged'))
  assert.ok((result.costByNight.get('2026-12-21')?.usd ?? 0) > 0)

  const text = formatReplay(result, new Map([[STICK, 'Stick Menace']]))
  assert.match(text, /Night 2026-12-21/)
  assert.match(text, /Stick Menace/)
  assert.match(text, /Automatic posts it would make: \d/)
  assert.match(text, /Model cost: \$\d/)
  assert.match(text, /Totals/)
})

void test('the CLI uses the dry run replay and the GET-only fetch', () => {
  const src = readFileSync(new URL('./dryrun-cli.ts', import.meta.url), 'utf8')
  assert.match(src, /replayStoryEditor\(/)
  assert.match(src, /getOnlyFetch\(/)
  assert.match(src, /refuseDiscordWrites\(/)
  assert.match(src, /readOnlyDatabaseUrl\(/)
  assert.match(src, /readOnlySession\(/)
  assert.match(src, /SHOW transaction_read_only/)
  assert.match(src, /outPathProblem\(/)
  assert.match(src, /storyEditorModels\(env\)/)
  // never the real editor run, the writing deps builder or a send
  assert.doesNotMatch(src, /runStoryEditor\(/)
  assert.doesNotMatch(src, /createStoryEditorDeps\(/)
  assert.doesNotMatch(src, /sendBotMessage|sendWebhook|insertDrafts\(|recordNewsUsage/)
})

void test('the replay reads the guild members once, not once a pass', async () => {
  for (const members of [[], 'forbidden'] as const) {
    const d = discord([])
    d.members = members === 'forbidden' ? 'forbidden' : []
    const base = new WriteTrapStore()
    const logs: string[] = []
    const template = {
      ...fakeDeps({ store: base, call: model([]).call }, d),
      log: (m: string) => void logs.push(m),
    }
    const result = await replayStoryEditor({
      after: T0,
      before: new Date(T0.getTime() + 120 * 60_000),
      stepMin: 30,
      cursor: snowflakeAt(T0),
      beforeId: null,
      reads: base,
      knownMemberIds: [STICK, BEEV],
      joinedInWindow: new Map(),
      deps: template,
    })
    assert.ok(result.passes.length >= 4)
    assert.equal(
      d.paths.filter((p) => p.startsWith(`/guilds/${GUILD}/members`)).length,
      1,
      String(members),
    )
  }
})

void test('the report lists every model call per night: time, purpose, model, tokens, cost', async () => {
  const first = chel(
    new Date(T0.getTime() + 10 * 60_000),
    { id: RAY_BOT, bot: true },
    'Stick Menace is suspended for one game.',
  )
  const d = discord([first])
  const m = model([{ items: [item({ source: 'M1' })], beats: [beat({ aboutSource: 'M1' })] }])
  const base = new WriteTrapStore()
  const result = await replayStoryEditor({
    after: T0,
    before: new Date(T0.getTime() + 60 * 60_000),
    stepMin: 30,
    cursor: snowflakeAt(T0),
    beforeId: null,
    reads: base,
    knownMemberIds: [STICK, BEEV],
    joinedInWindow: new Map(),
    deps: fakeDeps({ store: base, call: m.call }, d),
  })
  assert.equal(result.calls.length, m.reqs.length)
  assert.deepEqual([...new Set(result.calls.map((c) => c.purpose))].sort(), [
    'extract',
    'review',
    'write',
  ])
  assert.ok(result.calls.every((c) => c.night === '2026-12-21' && c.usd > 0))
  const total = result.calls.reduce((n, c) => n + c.usd, 0)
  assert.ok(Math.abs(total - (result.costByNight.get('2026-12-21')?.usd ?? 0)) < 1e-9)
  const text = formatReplay(result, new Map([[STICK, 'Stick Menace']]))
  assert.match(text, new RegExp(`Calls \\(${String(m.reqs.length)}\\):`))
  assert.match(
    text,
    /- 2026-12-21 \d\d:\d\d Edmonton extract claude-test: in 1000, cache read 0, cache write 0, out 200, \$0\.0080/,
  )
  assert.match(text, /- 2026-12-21 \d\d:\d\d Edmonton write claude-test/)
  assert.match(text, /- 2026-12-21 \d\d:\d\d Edmonton review claude-test/)
})
