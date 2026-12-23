import test from 'node:test'
import assert from 'node:assert/strict'
import type {
  DraftStatus,
  MemoryEventDraft,
  PressLevel,
  ReporterId,
  StoryDraft,
} from '@eanhl/db/news'
import type { ListDraftsArgs } from '@eanhl/db/queries'
import { sendBotMessage } from '../../bot-rest.ts'
import {
  draftMessage,
  postReporterDrafts,
  reporterPostingOff,
  type StoryMessage,
} from './post-reporter.ts'
import type { EditorRosterEntry } from './run.ts'

// 21:00 Edmonton on 2026-12-22: night 2026-12-22, it ends 2026-12-23 06:00 Edmonton (13:00Z).
const NOW = new Date('2026-12-23T04:00:00Z')
const AFTER_NIGHT = new Date('2026-12-23T13:00:01Z')

function draft(p: Partial<StoryDraft> = {}): StoryDraft {
  return {
    id: 1,
    night: '2026-12-22',
    origin: 'auto',
    status: 'queued',
    author: { kind: 'reporter', id: 'barlow' },
    body: 'Stick sits out tonight. Suspended by the front office.',
    replyToMessageId: null,
    groupKey: null,
    factToSave: null,
    why: 'Ray suspended Stick',
    dmMessageId: null,
    postedMessageId: null,
    createdAt: new Date('2026-12-23T03:00:00Z'),
    ...p,
  }
}

/** The roster: Stick (5) plays; Beev (9) is on "Leave me out". */
const ROSTER: EditorRosterEntry[] = [
  { playerId: 5, name: 'Stick', gamertag: 'StickHandler', nicknames: [], pressLevel: 'full' },
  {
    playerId: 9,
    name: 'Beev',
    gamertag: 'BeevTheBear',
    nicknames: ['the bear'],
    pressLevel: 'out',
  },
]
const LEVELS = new Map<number, PressLevel>([
  [5, 'full'],
  [9, 'out'],
])

const FACT: MemoryEventDraft = {
  dedupeKey: 'story_fact:stick:suspended:2026-12-22',
  kind: 'story_fact',
  source: 'chel_chat',
  trust: 'fact',
  occurredAt: new Date('2026-12-23T03:00:00Z'),
  night: '2026-12-22',
  matchId: null,
  gameTitleId: null,
  subjectPlayerIds: [5],
  subjectClub: false,
  subjectReporter: null,
  summary: 'Stick is suspended for one game',
  data: { status: 'suspended' },
  importance: 4,
  expiresAt: null,
}

/** The draft table in memory, with the same compare-and-set as `setDraftStatus`. */
function fakeDrafts(rows: StoryDraft[]) {
  const byId = new Map(rows.map((r) => [r.id, { ...r }]))
  const moves: { id: number; from: DraftStatus[]; to: DraftStatus }[] = []
  /** Writes that throw once each (a lost connection), by the target status of the move. */
  const failNext: DraftStatus[] = []
  return {
    byId,
    moves,
    failNext,
    listDrafts: async (a: ListDraftsArgs): Promise<StoryDraft[]> => {
      await Promise.resolve()
      return [...byId.values()]
        .filter(
          (d) =>
            a.statuses.includes(d.status) &&
            (a.authorKind === undefined || d.author.kind === a.authorKind),
        )
        .map((d) => ({ ...d }))
    },
    setDraftStatus: async (
      id: number,
      from: DraftStatus[],
      to: DraftStatus,
      extra: { dmMessageId?: string; postedMessageId?: string } = {},
    ): Promise<boolean> => {
      await Promise.resolve()
      const fail = failNext.indexOf(to)
      if (fail >= 0 && from.includes(to)) {
        failNext.splice(fail, 1)
        throw new Error('connection lost')
      }
      const d = byId.get(id)
      if (d === undefined || !from.includes(d.status)) return false
      moves.push({ id, from, to })
      d.status = to
      if (extra.dmMessageId !== undefined) d.dmMessageId = extra.dmMessageId
      if (extra.postedMessageId !== undefined) d.postedMessageId = extra.postedMessageId
      return true
    },
  }
}

function rig(rows: StoryDraft[], now = NOW) {
  const store = fakeDrafts(rows)
  const sent: { reporter: ReporterId; body: StoryMessage }[] = []
  const facts: MemoryEventDraft[] = []
  const logs: string[] = []
  const sleeps: number[] = []
  let n = 0
  const deps = {
    listDrafts: store.listDrafts,
    setDraftStatus: store.setDraftStatus,
    loadPressLevels: () => Promise.resolve(new Map(LEVELS)),
    roster: () => Promise.resolve(ROSTER),
    sleep: (ms: number) => {
      sleeps.push(ms)
      return Promise.resolve()
    },
    send: async (reporter: ReporterId, body: StoryMessage): Promise<string> => {
      await Promise.resolve()
      sent.push({ reporter, body })
      n++
      return `90000000000000000${String(n)}`
    },
    saveFact: async (e: MemoryEventDraft): Promise<void> => {
      await Promise.resolve()
      facts.push(e)
    },
    now: () => now,
    log: (m: string) => {
      logs.push(m)
    },
  }
  return { store, sent, facts, logs, sleeps, deps }
}

void test('a reply post has no pings', async () => {
  // The body as built.
  assert.deepEqual(draftMessage(draft({ replyToMessageId: '123456789012345678' })), {
    content: 'Stick sits out tonight. Suspended by the front office.',
    allowed_mentions: { parse: [], replied_user: false },
    message_reference: { message_id: '123456789012345678', fail_if_not_exists: false },
  })
  assert.deepEqual(draftMessage(draft()), {
    content: 'Stick sits out tonight. Suspended by the front office.',
    allowed_mentions: { parse: [] },
  })

  // The exact request body that leaves for Discord (sendBotMessage over a fake fetch).
  const bodies: unknown[] = []
  const fakeFetch = (async (_url: string, init: { body: string }) => {
    await Promise.resolve()
    bodies.push(JSON.parse(init.body))
    return new Response(JSON.stringify({ id: '900000000000000001' }), { status: 200 })
  }) as unknown as typeof fetch
  const r = rig([
    draft({ id: 1, replyToMessageId: '123456789012345678', body: '@everyone <@1> hi' }),
    draft({ id: 2, body: 'A wire, no reply.' }),
  ])
  const posted = await postReporterDrafts({
    ...r.deps,
    send: (_reporter, body) => sendBotMessage('TOKEN', '222222222222222222', body, fakeFetch),
  })
  assert.equal(posted, 2)
  assert.deepEqual(bodies, [
    {
      content: '@everyone <@1> hi',
      allowed_mentions: { parse: [], replied_user: false },
      message_reference: { message_id: '123456789012345678', fail_if_not_exists: false },
    },
    { content: 'A wire, no reply.', allowed_mentions: { parse: [] } },
  ])
  assert.equal(r.store.byId.get(1)?.postedMessageId, '900000000000000001')
})

void test('only one service posts a row', async () => {
  // Two posters (two loops, or the news and the front-office service) see the same queued row.
  const r = rig([draft({ id: 7 })])
  const [a, b] = await Promise.all([postReporterDrafts(r.deps), postReporterDrafts(r.deps)])
  assert.equal(a + b, 1)
  assert.equal(r.sent.length, 1)
  assert.equal(r.store.byId.get(7)?.status, 'posted')
  assert.equal(r.store.byId.get(7)?.postedMessageId, '900000000000000001')
  // The claim (queued|approved → posted) came before the send.
  assert.deepEqual(r.store.moves[0], { id: 7, from: ['queued', 'approved'], to: 'posted' })
})

void test('posting saves the fact', async () => {
  const r = rig([draft({ id: 3, status: 'approved', origin: 'tap', factToSave: FACT })])
  assert.equal(await postReporterDrafts(r.deps), 1)
  assert.deepEqual(r.facts, [FACT])
  assert.equal(r.store.byId.get(3)?.status, 'posted')
})

void test('a draft that is not sent saves no fact', async () => {
  const r = rig([draft({ id: 3, status: 'approved', factToSave: FACT })])
  const posted = await postReporterDrafts({
    ...r.deps,
    send: () => Promise.reject(new Error('Discord bot HTTP 500')),
  })
  assert.equal(posted, 0)
  assert.deepEqual(r.facts, [])
  assert.equal(r.store.byId.get(3)?.status, 'failed')
  assert.ok(r.logs.some((l) => l.includes('draft 3') && l.includes('HTTP 500')))
  // A failed draft is never picked again.
  assert.equal(await postReporterDrafts(r.deps), 0)
  assert.equal(r.sent.length, 0)
})

void test('log mode never sends', async () => {
  // `logged` drafts (log mode) are never picked, nor waiting ones (they wait for the click).
  const r = rig([
    draft({ id: 1, status: 'logged' }),
    draft({ id: 2, status: 'waiting' }),
    draft({ id: 3, status: 'skipped' }),
    draft({ id: 4, status: 'posted' }),
  ])
  assert.equal(await postReporterDrafts(r.deps), 0)
  assert.equal(r.sent.length, 0)
  assert.equal(r.store.moves.length, 0)
  // The switch: only `on`, a desk out of test mode and the reporter bots post.
  assert.equal(reporterPostingOff({ mode: 'on', dryRun: false, hasBots: true }), null)
  assert.match(reporterPostingOff({ mode: 'log', dryRun: false, hasBots: true }) ?? '', /log/)
  assert.match(reporterPostingOff({ mode: 'off', dryRun: false, hasBots: true }) ?? '', /off/)
  assert.match(reporterPostingOff({ mode: 'on', dryRun: true, hasBots: true }) ?? '', /test/)
  assert.match(reporterPostingOff({ mode: 'on', dryRun: false, hasBots: false }) ?? '', /bots/)
})

void test('an expired draft is not sent', async () => {
  const r = rig([draft({ id: 1 }), draft({ id: 2, status: 'approved' })], AFTER_NIGHT)
  assert.equal(await postReporterDrafts(r.deps), 0)
  assert.equal(r.sent.length, 0)
  assert.equal(r.store.byId.get(1)?.status, 'expired')
  assert.equal(r.store.byId.get(2)?.status, 'expired')
})

void test('front-office drafts are left to the front office', async () => {
  const r = rig([
    draft({ id: 1, author: { kind: 'fo', id: 'ray' } }),
    draft({ id: 2, author: { kind: 'reporter', id: 'voss' }, status: 'approved' }),
  ])
  assert.equal(await postReporterDrafts(r.deps), 1)
  assert.deepEqual(
    r.sent.map((s) => s.reporter),
    ['voss'],
  )
  assert.equal(r.store.byId.get(1)?.status, 'queued')
})

void test('a broken store never throws into the news loop', async () => {
  const r = rig([draft()])
  const posted = await postReporterDrafts({
    ...r.deps,
    listDrafts: () => Promise.reject(new Error('db down')),
  })
  assert.equal(posted, 0)
  assert.ok(r.logs.some((l) => l.includes('db down')))
})

void test('the message id write is retried', async () => {
  const r = rig([draft({ id: 4 })])
  // The first posted → posted (the id) write throws; the second works.
  r.store.failNext.push('posted')
  assert.equal(await postReporterDrafts(r.deps), 1)
  assert.equal(r.store.byId.get(4)?.postedMessageId, '900000000000000001')
  assert.equal(r.sleeps.length, 1)
  assert.equal(r.sent.length, 1)
})

void test('a left-out player is never posted', async () => {
  const r = rig([
    // The fact it saves is about Beev.
    draft({ id: 1, factToSave: { ...FACT, subjectPlayerIds: [9] } }),
    // The text names Beev by a nickname, any case.
    draft({ id: 2, body: 'Word is The Bear is back next week.' }),
    // The text names his gamertag.
    draft({ id: 3, status: 'approved', body: 'BeevTheBear again?' }),
    // A word that only contains a name is not that name.
    draft({ id: 4, body: 'Beevers and bears. Stick sits.' }),
  ])
  assert.equal(await postReporterDrafts(r.deps), 1)
  assert.deepEqual(
    r.sent.map((s) => s.body.content),
    ['Beevers and bears. Stick sits.'],
  )
  for (const id of [1, 2, 3]) assert.equal(r.store.byId.get(id)?.status, 'skipped')
  assert.deepEqual(r.facts, [])
  assert.equal(r.logs.filter((l) => l.startsWith('[story] skipped: left out')).length, 3)
})

void test('a failed press-level read sends nothing', async () => {
  const r = rig([draft({ id: 1 })])
  const posted = await postReporterDrafts({
    ...r.deps,
    loadPressLevels: () => Promise.reject(new Error('db down')),
  })
  assert.equal(posted, 0)
  assert.equal(r.sent.length, 0)
  assert.equal(r.store.byId.get(1)?.status, 'queued')
  const roster = await postReporterDrafts({
    ...r.deps,
    roster: () => Promise.reject(new Error('db down')),
  })
  assert.equal(roster, 0)
  assert.equal(r.sent.length, 0)
})

void test('a draft whose why names a left-out player is not sent', async () => {
  const r = rig([draft({ id: 1, why: 'Beev asked for it' })])
  assert.equal(await postReporterDrafts(r.deps), 0)
  assert.equal(r.store.byId.get(1)?.status, 'skipped')
})
