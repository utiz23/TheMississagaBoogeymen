import test from 'node:test'
import assert from 'node:assert/strict'
import type { AbsenceInput, DeriveContext, LinkProposal, StoryDraft } from '@eanhl/db/news'
import type Anthropic from '@anthropic-ai/sdk'
import { NewsRetryableError, anthropicModelCall, type ModelCall } from '../../news/writer.ts'
import { runMemoryPass, type MemoryStore } from '../pass.ts'
import {
  STORY_CALL_MAX_OUTPUT_TOKENS,
  STORY_MAX_TOKENS,
  STORY_NIGHT_LIMIT_USD,
  STORY_WRITE_RESERVE_USD,
  callCeilingUsd,
  createEditorRunState,
  parseFoBotIds,
  runStoryEditor,
  storyEditorMode,
  storyEditorModels,
  type EditorStore,
} from './run.ts'
import {
  ANSWER,
  AUTO,
  BEEV,
  BEEV_REPLY,
  BEEV_USER,
  CHEL_ROLE,
  FAFA,
  FakeStore,
  GORD_BOT,
  NIGHT,
  NOW,
  QUIET,
  RAY_BOT,
  RAY_POST,
  STICK,
  beat,
  deps,
  discord,
  item,
  model,
  raw,
  sid,
  type Req,
} from './run-fakes.ts'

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

  // the read could pass the limit: it does not start, the messages wait
  const near = new FakeStore()
  near.state = { ...near.state, nightKey: NIGHT, nightSpendUsd: 0.495 }
  const m2 = model([ANSWER])
  const y = deps({ store: near, call: m2.call })
  const r2 = await runStoryEditor(y, AUTO)
  assert.equal(m2.reqs.length, 0)
  assert.equal(r2.stopped, 'night limit')
  assert.equal(near.drafts.length, 0)
  assert.equal(near.state.cursorMessageId, null, 'the batch is read again next night')
  assert.deepEqual(y.runState, createEditorRunState(), 'a spend stop never counts as a bad answer')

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
    // the second run reads sid(3) only: it is M1 of that batch
    { items: [item({ source: 'M1', why: 'Gord repeats it' })], beats: [] },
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
    source: 'M2',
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

void test('an own post whose message id was not saved is still read as own (its text)', async () => {
  const store = new FakeStore()
  const d = discord()
  const first = model([ANSWER])
  await runStoryEditor(deps({ store, call: first.call }, d), AUTO)
  assert.ok(store.drafts.length > 0)
  // the post went out, but the save of its message id failed (posted, postedMessageId null)
  const posted = store.drafts[0]!
  posted.status = 'posted'
  assert.equal(posted.postedMessageId, null)
  // a failed send may have posted too
  const failed = store.drafts[1]
  if (failed !== undefined) failed.status = 'failed'
  d.messages.push(raw(3, { id: GORD_BOT, bot: true }, `  ${posted.body}\n`))
  if (failed !== undefined) d.messages.push(raw(4, { id: RAY_BOT, bot: true }, failed.body))
  const second = model([ANSWER])
  const r = await runStoryEditor(deps({ store, call: second.call }, d), AUTO)
  assert.equal(second.extractCalls(), 0)
  assert.equal(r.stopped, null)
  assert.equal(store.state.cursorMessageId, sid(failed === undefined ? 3 : 4))
})

void test('no call starts when its highest possible cost could pass the night limit', async () => {
  const store = new FakeStore()
  // the read's ceiling is about $0.07: $0.46 + $0.07 would pass $0.50
  store.state = { ...store.state, nightKey: NIGHT, nightSpendUsd: 0.46 }
  const m = model([ANSWER])
  const x = deps({ store, call: m.call })
  const r = await runStoryEditor(x, AUTO)
  assert.equal(m.reqs.length, 0)
  assert.equal(r.stopped, 'night limit')
  assert.equal(store.spendAdds.length, 0)
  assert.equal(store.state.cursorMessageId, null)
  assert.ok(x.logs.some((l) => /night limit: the next call could cost up to \$0\.\d{4}/.test(l)))
})

void test('no beat text starts when its highest possible cost could pass the write reserve', async () => {
  const store = new FakeStore()
  // under the reserve line ($0.30) before the read; the read ($0.008) leaves too little for a text
  store.state = { ...store.state, nightKey: NIGHT, nightSpendUsd: 0.25 }
  const m = model([ANSWER])
  const x = deps({ store, call: m.call })
  const r = await runStoryEditor(x, AUTO)
  assert.equal(m.extractCalls(), 1, 'the story is still read')
  assert.equal(m.reqs.length, 1, 'no write, no review')
  assert.ok(store.events.some((e) => e.kind === 'story_fact'))
  assert.equal(store.drafts.length, 0)
  assert.equal(r.stopped, 'night reserve')
  assert.ok(store.state.nightSpendUsd <= STORY_NIGHT_LIMIT_USD - STORY_WRITE_RESERVE_USD)
})

void test('no night passes $0.50, even when every call costs its most', async () => {
  const store = new FakeStore()
  const d = discord()
  const inner = model([ANSWER])
  // every call costs exactly its ceiling
  const dear: ModelCall = async (req) => {
    const res = await inner.call(req)
    const chars = req.system.length + req.user.length + JSON.stringify(req.schema).length
    return {
      ...res,
      model: 'claude-opus-5-5',
      usage: {
        input_tokens: 0,
        output_tokens: req.maxTokens ?? 16_000,
        cache_creation_input_tokens: Math.ceil(chars / 2) + 1000,
      },
    }
  }
  const x = deps({ store, call: dear }, d)
  let stops = 0
  for (let i = 0; i < 30; i++) {
    d.messages.push(
      raw(10 + 2 * i, { id: BEEV_USER }, `the suspension talk goes on, part ${String(i)}`),
    )
    d.messages.push(raw(11 + 2 * i, { id: RAY_BOT, bot: true }, `Ray notes it, part ${String(i)}`))
    const r = await runStoryEditor(x, AUTO)
    assert.ok(
      store.state.nightSpendUsd <= STORY_NIGHT_LIMIT_USD + 1e-9,
      String(store.state.nightSpendUsd),
    )
    if (r.stopped === 'night limit') stops++
  }
  assert.ok(inner.reqs.length >= 4, String(inner.reqs.length))
  assert.ok(store.drafts.length > 0, 'beat texts are still written early in the night')
  assert.ok(stops > 0, 'the night limit is reached')
})

void test('the editor sets max_tokens per call kind', async () => {
  const store = new FakeStore()
  const m = model([ANSWER])
  await runStoryEditor(deps({ store, call: m.call }), AUTO)
  const extract = m.reqs.filter((r) => r.user.includes('MESSAGES'))
  const texts = m.reqs.filter((r) => !r.user.includes('MESSAGES') && r.purpose === 'write')
  const reviews = m.reqs.filter((r) => r.purpose === 'review')
  assert.ok(extract.length === 1 && texts.length > 0 && reviews.length > 0)
  assert.ok(extract.every((r) => r.maxTokens === STORY_MAX_TOKENS.extract))
  assert.ok(texts.every((r) => r.maxTokens === STORY_MAX_TOKENS.write))
  assert.ok(reviews.every((r) => r.maxTokens === STORY_MAX_TOKENS.review))
  assert.deepEqual(STORY_MAX_TOKENS, { extract: 2000, write: 1800, review: 900 })
})

void test('an answer cut off at max_tokens is a bad answer, not a crash', async () => {
  const bodies: Record<string, unknown>[] = []
  const client = {
    beta: {
      messages: {
        create: (body: Record<string, unknown>) => {
          bodies.push(body)
          return Promise.resolve({
            model: 'claude-opus-5-5',
            stop_reason: 'max_tokens',
            content: [{ type: 'text', text: '{"items": [{"kind": "story_fa' }],
            usage: { input_tokens: 1000, output_tokens: Number(body['max_tokens']) },
          })
        },
      },
    },
  } as unknown as Anthropic
  const store = new FakeStore()
  const x = deps({ store, call: anthropicModelCall(client, 'claude-opus-5-5') })
  const r = await runStoryEditor(x, AUTO)
  assert.equal(r.stopped, 'model')
  assert.equal(bodies.length, 1)
  assert.equal(bodies[0]!['max_tokens'], STORY_MAX_TOKENS.extract)
  assert.equal(store.state.cursorMessageId, null, 'the batch is read again')
  assert.equal(x.runState?.failedCount, 1, 'it counts as a bad answer')
  assert.ok(r.spentUsd > 0, 'its usage counts')
})

// ─── Cost (dry run 12-21/12-22) ──────────────────────────────────────────────

void test('storyEditorModels: STORY_EDITOR_MODEL, then STORY_EDITOR_WRITE_MODEL for beat texts', () => {
  assert.deepEqual(storyEditorModels({}), { extract: undefined, write: undefined })
  assert.deepEqual(storyEditorModels({ STORY_EDITOR_MODEL: ' claude-sonnet-5-5 ' }), {
    extract: 'claude-sonnet-5-5',
    write: 'claude-sonnet-5-5',
  })
  assert.deepEqual(storyEditorModels({ STORY_EDITOR_MODEL: 'a', STORY_EDITOR_WRITE_MODEL: 'b' }), {
    extract: 'a',
    write: 'b',
  })
  assert.deepEqual(storyEditorModels({ STORY_EDITOR_WRITE_MODEL: 'b' }), {
    extract: undefined,
    write: 'b',
  })
  assert.deepEqual(storyEditorModels({ STORY_EDITOR_MODEL: ' ', STORY_EDITOR_WRITE_MODEL: '' }), {
    extract: undefined,
    write: undefined,
  })
})

void test('the editor models go with each request: extract one, beat texts the other', async () => {
  const store = new FakeStore()
  const m = model([ANSWER])
  await runStoryEditor(
    deps({ store, call: m.call, models: { extract: 'model-x', write: 'model-w' } }),
    AUTO,
  )
  const extract = m.reqs.filter((r) => r.purpose === 'write' && r.user.includes('MESSAGES'))
  assert.equal(extract.length, 1)
  assert.equal(extract[0]!.model, 'model-x')
  const texts = m.reqs.filter((r) => !r.user.includes('MESSAGES'))
  assert.ok(texts.length >= 2)
  assert.ok(texts.every((r) => r.model === 'model-w'))
  // none set: no model in the request (the call's own)
  const plain = model([ANSWER])
  await runStoryEditor(deps({ store: new FakeStore(), call: plain.call }), AUTO)
  assert.ok(plain.reqs.every((r) => r.model === undefined))
})

void test('near the night limit the reading goes on, but no beat text is written', async () => {
  assert.equal(STORY_WRITE_RESERVE_USD, 0.2)
  const store = new FakeStore()
  store.state = { ...store.state, nightKey: NIGHT, nightSpendUsd: 0.3 }
  const m = model([ANSWER])
  const x = deps({ store, call: m.call })
  const r = await runStoryEditor(x, AUTO)
  assert.equal(m.extractCalls(), 1, 'the story is still read')
  assert.equal(m.reqs.length, 1, 'no write, no review')
  assert.ok(
    store.events.some((e) => e.kind === 'story_fact'),
    'the items are saved',
  )
  assert.equal(store.drafts.length, 0)
  assert.equal(r.stopped, 'night reserve')
  assert.ok(x.logs.some((l) => /reserve/.test(l)))
})

void test('a beat text gets a slim context: its story fact, the subjects lines only', async () => {
  const store = new FakeStore()
  const m = model([{ items: [item()], beats: [beat()] }])
  await runStoryEditor(deps({ store, call: m.call }), AUTO)
  const write = m.reqs.find((r) => r.purpose === 'write' && !r.user.includes('MESSAGES'))
  assert.ok(write)
  assert.match(write.user, /Story facts[^\n]*\n- Ray suspended Stick Menace for one game/)
  assert.match(write.user, /Club members you may name: [^\n]*Stick Menace/)
  assert.doesNotMatch(write.user, /Club members you may name: [^\n]*Quiet Quinn/)
  // the fixture sheet's players are not the beat's subject: no player line
  assert.match(write.user, /"players":\[\]/)
  const review = m.reqs.find((r) => r.purpose === 'review')
  assert.ok(review)
  assert.match(review.user, /Gord Pettibone/)
  assert.match(review.user, /Ray Dufresne, Bunk McAllister, Hal Brennan, Dot Vasquez, Sully Price/)
  assert.match(review.user, /Notes of the desk[^\n]*\n- Ray suspended Stick Menace for one game/)
})

void test('a beat text that fails is logged with the reason', async () => {
  const store = new FakeStore()
  const m = model([{ items: [item()], beats: [beat()] }], 'Hey <@123>, sit down.')
  const x = deps({ store, call: m.call })
  await runStoryEditor(x, AUTO)
  assert.equal(store.drafts.length, 0)
  assert.ok(
    x.logs.some((l) => /no usable text for a pettibone draft; no draft \(.*mention/.test(l)),
    x.logs.join('\n'),
  )
})

void test('a model beat about a new member is dropped: the welcome pair covers it', async () => {
  const store = new FakeStore()
  store.state = { ...store.state, knownMemberIds: [STICK, BEEV] }
  store.members = [STICK, BEEV, FAFA]
  const m = model(
    [{ items: [], beats: [beat({ aboutSource: '', aboutKey: 'F1', why: 'welcome him' })] }],
    'Welcome to the club, fafafooey99.',
  )
  const x = deps({ store, call: m.call })
  await runStoryEditor(x, AUTO)
  const extract = m.reqs.find((r) => r.user.includes('MESSAGES'))
  assert.match(extract?.user ?? '', /- key F1: fafafooey99 joined/)
  assert.equal(store.drafts.length, 2)
  assert.ok(store.drafts.every((dr) => dr.groupKey === `welcome:${String(FAFA)}`))
  assert.ok(x.logs.includes('[story] beat dropped: the welcome covers the new member'))
})

// ─── Final review ────────────────────────────────────────────────────────────

void test('a kept link proposal is dropped when its player is now left out', async () => {
  const store = new FakeStore()
  store.state = {
    ...store.state,
    knownMemberIds: [STICK, BEEV],
    linkProposals: [
      {
        playerId: QUIET,
        discordUserId: '503000000000000009',
        discordName: 'qq',
        at: NOW.toISOString(),
      },
    ],
  }
  await runStoryEditor(deps({ store, call: model([ANSWER]).call }), AUTO)
  assert.deepEqual(store.state.linkProposals, [])
})

/** A model that answers, but with nothing usable (refusal, cut at max_tokens). */
const nullModel: ModelCall = () =>
  Promise.resolve({
    json: null,
    refused: true,
    model: 'claude-test',
    usage: { input_tokens: 10, output_tokens: 1 },
  })

void test('a batch with no usable answer 3 times is skipped', async () => {
  const store = new FakeStore()
  const runState = createEditorRunState()
  const x = deps({ store, call: nullModel, runState })
  for (let i = 0; i < 2; i++) {
    assert.equal((await runStoryEditor(x, AUTO)).stopped, 'model')
    assert.equal(store.state.cursorMessageId, null)
  }
  assert.equal((await runStoryEditor(x, AUTO)).stopped, null)
  assert.equal(store.state.cursorMessageId, sid(2))
  const skipped = x.logs.filter((l) => l.startsWith('[story] batch skipped'))
  assert.equal(skipped.length, 1)
  assert.ok(!skipped[0]!.includes('suspen'), 'no message text in the log')
  assert.equal(runState.failedCount, 0)
})

void test('a usable answer resets the failure count', async () => {
  const store = new FakeStore()
  const runState = createEditorRunState()
  const bad = deps({ store, call: nullModel, runState })
  await runStoryEditor(bad, AUTO)
  await runStoryEditor(bad, AUTO)
  await runStoryEditor(deps({ store, call: model([ANSWER]).call, runState }), AUTO)
  assert.equal(runState.failedCount, 0)
  store.state.cursorMessageId = null
  assert.equal((await runStoryEditor(bad, AUTO)).stopped, 'model')
  assert.equal(store.state.cursorMessageId, null)
})

void test('an API or database error never skips a batch', async () => {
  const store = new FakeStore()
  const runState = createEditorRunState()
  const down: ModelCall = () => Promise.reject(new NewsRetryableError('HTTP 529'))
  const x = deps({ store, call: down, runState })
  const noDb = deps({
    store,
    call: model([ANSWER]).call,
    runState,
    record: () => Promise.reject(new Error('db down')),
  })
  for (let i = 0; i < 4; i++) {
    assert.equal((await runStoryEditor(x, AUTO)).stopped, 'model')
    assert.equal((await runStoryEditor(noDb, AUTO)).stopped, 'model')
  }
  assert.equal(store.state.cursorMessageId, null)
})

void test('a timed-out call adds its highest possible cost to the night spend', async () => {
  const store = new FakeStore()
  const seen: Req[] = []
  const hung: ModelCall = (req) => {
    seen.push(req)
    return new Promise(() => undefined)
  }
  const x = deps({ store, call: hung, callTimeoutMs: 10 })
  const r = await runStoryEditor(x, AUTO)
  assert.equal(r.stopped, 'model')
  // the read's own ceiling: max_tokens 2000 at the dearest price (no model named: Opus 5.5)
  assert.equal(seen.length, 1)
  assert.equal(seen[0]!.maxTokens, STORY_MAX_TOKENS.extract)
  const ceiling = callCeilingUsd(seen[0]!)
  assert.ok(ceiling > 0.04 && ceiling < 0.2, String(ceiling))
  assert.deepEqual(store.spendAdds, [ceiling])
  assert.equal(store.state.nightSpendUsd, ceiling)
  assert.equal(r.spentUsd, ceiling)
  assert.ok(x.logs.some((l) => /timed-out call counts as \$0\.\d{4}/.test(l)))
})

void test('the highest possible cost uses the max_tokens of the real model call', async () => {
  const { readFileSync } = await import('node:fs')
  const writer = readFileSync(new URL('../../news/writer.ts', import.meta.url), 'utf8')
  assert.equal(
    Number(/const MAX_TOKENS = ([\d_]+)/.exec(writer)?.[1]),
    STORY_CALL_MAX_OUTPUT_TOKENS,
  )
  const req = {
    purpose: 'write' as const,
    system: 's'.repeat(400),
    user: 'u'.repeat(600),
    schema: {},
    effort: 'low' as const,
  }
  // Haiku 5.5: output $0.50 per 1M, input at the cache-write price $0.125 per 1M
  const haiku = callCeilingUsd({ ...req, model: 'claude-haiku-5-5' })
  assert.ok(
    Math.abs(haiku - (16_000 * 0.5 + (Math.ceil(1002 / 2) + 1000) * 0.125) / 1e6) < 1e-9,
    String(haiku),
  )
  // an unknown or absent model: the dearest row (Opus 5.5)
  assert.equal(callCeilingUsd(req), callCeilingUsd({ ...req, model: 'claude-opus-5-5' }))
  assert.ok(callCeilingUsd(req) > 0.32)
  // the request's own maxTokens: 2000 at $20 per 1M = $0.04 of output
  const own = callCeilingUsd({ ...req, model: 'claude-opus-5-5', maxTokens: 2000 })
  assert.ok(
    Math.abs(own - (2000 * 20 + (Math.ceil(1002 / 2) + 1000) * 5) / 1e6) < 1e-9,
    String(own),
  )
  // a maxTokens the call ignores (not a whole number above 0) is priced as the default
  assert.equal(callCeilingUsd({ ...req, maxTokens: 0 }), callCeilingUsd(req))
})

void test('a call that times out every time counts too', async () => {
  const store = new FakeStore()
  const hung: ModelCall = () => new Promise(() => undefined)
  // three time-outs at the read's ceiling stay under the night limit (Opus)
  const x = deps({ store, call: hung, callTimeoutMs: 10 })
  for (let i = 0; i < 3; i++) await runStoryEditor(x, AUTO)
  assert.equal(store.state.cursorMessageId, sid(2))
})

void test('a run state without the failure fields still works', async () => {
  const store = new FakeStore()
  const x = deps({ store, call: nullModel, runState: { roleWarnNight: null } })
  for (let i = 0; i < 3; i++) await runStoryEditor(x, AUTO)
  assert.equal(store.state.cursorMessageId, sid(2))
})

// ─── Database rules (2026-12-23: one item with no subject failed the first live run) ──

/** A postgres-js error inside Drizzle's query error; its message holds SQL and parameters. */
function wrappedDbError(code: string, constraint: string | null, causeCode = code): Error {
  const cause = Object.assign(
    new Error(
      constraint === null
        ? 'write CONNECTION_CLOSED'
        : `new row for relation "news_memory_events" violates check constraint "${constraint}"`,
    ),
    constraint === null
      ? { code: causeCode }
      : {
          name: 'PostgresError',
          code,
          table_name: 'news_memory_events',
          constraint_name: constraint,
          detail: 'Failing row contains (secret chat words)',
        },
  )
  return Object.assign(
    new Error(
      'Failed query: insert into "news_memory_events" ("id", "dedupe_key") values (default, $1)\nparams: secret chat words',
    ),
    { query: 'insert into "news_memory_events"', params: ['secret chat words'], cause },
  )
}

const ONLY_RAY_BANTER = item({
  kind: 'banter',
  playerIds: [],
  characters: ['Ray'],
  club: false,
  summary: 'Ray jokes about a far-away seat',
  status: 'none',
  endType: 'none',
  source: 'M2',
  why: 'joke',
})

void test('the live case: a banter about a character only is dropped, the rest is saved, the cursor moves', async () => {
  const store = new FakeStore()
  const answer = { ...ANSWER, items: [...ANSWER.items, ONLY_RAY_BANTER] }
  const x = deps({ store, call: model([answer]).call })
  const r = await runStoryEditor(x, AUTO)
  assert.equal(r.stopped, null)
  assert.ok(store.events.some((e) => e.kind === 'story_fact'))
  assert.ok(!store.events.some((e) => e.kind === 'chat_banter'))
  assert.equal(store.state.cursorMessageId, sid(2))
  assert.equal(store.drafts.length, 2)
  assert.ok(x.logs.some((l) => /item 1 dropped: no subject/.test(l)))
})

void test('the fake store keeps the database rules: a row that breaks one is not stored', async () => {
  const store = new FakeStore()
  const res = await store.insertMemoryEvents([
    {
      dedupeKey: 'k',
      kind: 'chat_banter',
      source: 'chel_chat',
      trust: 'banter',
      occurredAt: NOW,
      night: NIGHT,
      matchId: null,
      gameTitleId: null,
      subjectPlayerIds: [],
      subjectClub: false,
      subjectReporter: null,
      summary: 'x',
      data: {},
      importance: 1,
      expiresAt: null,
    },
  ])
  assert.equal(res.inserted, 0)
  assert.match(res.dropped?.[0]?.why ?? '', /news_memory_events_subject_check/)
  assert.equal(store.events.length, 0)
})

void test('one item the database refuses is dropped and logged; the others are saved and the cursor moves', async () => {
  const store = new FakeStore()
  store.refuseKeys.add('story:1000000000000000001:5:suspended') // a rule the code cannot see
  const banter = item({
    kind: 'banter',
    playerIds: [BEEV],
    characters: [],
    summary: 'Beev grumbles about the ruling',
    status: 'none',
    endType: 'none',
    source: 'M2',
    why: 'mood',
  })
  const x = deps({ store, call: model([{ ...ANSWER, items: [...ANSWER.items, banter] }]).call })
  const r = await runStoryEditor(x, AUTO)
  assert.equal(r.stopped, null)
  assert.deepEqual(
    store.events.map((e) => e.kind),
    ['chat_banter'],
  )
  assert.equal(store.state.cursorMessageId, sid(2))
  assert.ok(
    x.logs.some((l) =>
      /item not saved \(story_fact\): news_memory_events_game_title_id_fkey/.test(l),
    ),
  )
  // its beats lost their anchor: no draft about an item that is not stored
  assert.equal(store.drafts.length, 0)
})

void test('a new member whose event is refused gets no welcome', async () => {
  const store = new FakeStore()
  store.state = { ...store.state, knownMemberIds: [STICK, BEEV], cursorMessageId: sid(9) }
  store.members = [STICK, BEEV, FAFA]
  store.refuseKeys.add(`member_joined:nhl26:${String(FAFA)}`)
  const x = deps({ store, call: model([ANSWER], 'Welcome.').call }, discord([]))
  const r = await runStoryEditor(x, AUTO)
  assert.notEqual(r.stopped, 'error')
  assert.equal(store.events.filter((e) => e.kind === 'member_joined').length, 0)
  assert.equal(store.drafts.length, 0)
  assert.deepEqual(
    store.state.knownMemberIds.sort((a, b) => a - b),
    [STICK, BEEV, FAFA].sort((a, b) => a - b),
  )
  assert.ok(x.logs.some((l) => /item not saved \(member_joined\)/.test(l)))
})

void test('a database outage at the save stops the run, the cursor stays, the log names the cause only', async () => {
  const store = new FakeStore()
  store.insertMemoryEvents = () =>
    Promise.reject(wrappedDbError('08006', null, 'CONNECTION_CLOSED'))
  const x = deps({ store, call: model([ANSWER]).call })
  const r = await runStoryEditor(x, AUTO)
  assert.equal(r.stopped, 'error')
  assert.equal(store.state.cursorMessageId, null)
  assert.equal(store.drafts.length, 0)
  const line = x.logs.find((l) => l.startsWith('[story] run failed'))
  assert.equal(line, '[story] run failed: database query failed (CONNECTION_CLOSED)')
})

void test('"run failed" names the database error and its constraint, never SQL or values', async () => {
  const store = new FakeStore()
  store.insertMemoryEvents = () =>
    Promise.reject(wrappedDbError('23514', 'news_memory_events_subject_check'))
  const x = deps({ store, call: model([ANSWER]).call })
  const r = await runStoryEditor(x, AUTO)
  assert.equal(r.stopped, 'error')
  const line = x.logs.find((l) => l.startsWith('[story] run failed')) ?? ''
  assert.match(
    line,
    /database error 23514 \(constraint news_memory_events_subject_check, table news_memory_events\)/,
  )
  assert.doesNotMatch(line, /secret|insert into|Failed query|params/)
})

void test('a draft that breaks a rule is dropped and logged before the insert; the run goes on', async () => {
  const store = new FakeStore()
  // a NUL in the text: no Postgres text column can hold it (the fake store refuses such a draft)
  const m = model([ANSWER], 'In the club story Stick Menace sits.\u0000')
  const x = deps({ store, call: m.call })
  const r = await runStoryEditor(x, AUTO)
  assert.equal(r.stopped, null)
  assert.equal(store.drafts.length, 0)
  assert.ok(store.events.some((e) => e.kind === 'story_fact'))
  assert.equal(store.state.cursorMessageId, sid(2))
  assert.ok(
    x.logs.some((l) => l === '[story] draft not saved (pettibone): body: not text or a NUL'),
  )
})
