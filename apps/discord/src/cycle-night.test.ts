import test from 'node:test'
import assert from 'node:assert/strict'
import type { DiscordNightCard } from '@eanhl/db/discord'
import type { NightCallInputs } from '@eanhl/db/news'
import type { NightCandidate, RequestedNightPost } from '@eanhl/db/queries'
import { runNightCycle, type NightDeps, type NightOptions } from './cycle-night.ts'
import type { WebhookPayload } from './message.ts'
import type { NightCall } from './night-call.ts'
import { WebhookOutcomeUnknownError } from './webhook.ts'

const MIN = 60_000
// 05:00 UTC = 22:00 Edmonton: a late game, so the quiet time is 60 minutes.
const END = new Date('2026-12-19T05:00:00Z')
const NOW = (minutesAfterEnd: number) => new Date(END.getTime() + minutesAfterEnd * MIN)

const card = (over: Partial<DiscordNightCard> = {}): DiscordNightCard => ({
  night: '2026-12-18',
  dayLabel: 'Friday night',
  dateLabel: 'Dec 18',
  record: { wins: 8, losses: 2, otl: 1 },
  recordText: '8-2-1',
  games: 11,
  modeLabel: '6s',
  goals: { for: 44, against: 15 },
  shots: { for: 207, against: 99 },
  shutouts: 3,
  results: [],
  scorers: [],
  milestones: [],
  title: { name: 'NHL 27', record: { wins: 137, losses: 62, otl: 9 } },
  lastGameEndedAt: END.toISOString(),
  coversUntil: END.toISOString(),
  soFar: false,
  ...over,
})
const cand = (over: Partial<NightCandidate> = {}): NightCandidate => ({
  night: '2026-12-18',
  lastGameEndedAt: END.toISOString(),
  coversUntil: END.toISOString(),
  newsStatus: 'done',
  manualCoversLastGame: false,
  ...over,
})
const OPTS: NightOptions = {
  enabled: true,
  dryRun: false,
  siteUrl: 'https://boogeymen.app',
  batchLimit: 3,
}

function harness(
  opts: {
    candidates?: NightCandidate[]
    requested?: RequestedNightPost[]
    slug?: string | null
    minutesAfterEnd?: number
    older?: { id: number; messageId: string }[]
  } = {},
  over: Partial<NightDeps> = {},
) {
  const events: string[] = []
  const sent: { payload: WebhookPayload; image: Uint8Array | null }[] = []
  const rendered: { night: string; soFar: boolean }[] = []
  const claimedAuto = new Set<string>()
  const manualCalls: string[] = []
  const claimedManual = new Set<number>()
  let rowId = 100
  const deps: NightDeps = {
    store: {
      candidates: async () => opts.candidates ?? [],
      claimAuto: async (night, covers) => {
        const key = `${night}|${covers}`
        if (claimedAuto.has(key)) return null
        claimedAuto.add(key)
        rowId += 1
        events.push(`claimAuto:${night}:${String(rowId)}`)
        return rowId
      },
      requested: async () => opts.requested ?? [],
      claimManual: async (id, covers) => {
        if (claimedManual.has(id)) return false
        claimedManual.add(id)
        events.push(`claimManual:${String(id)}`)
        manualCalls.push(covers)
        return true
      },
      olderAutoCards: async (night, covers) => {
        events.push(`older:${night}:${covers}`)
        return opts.older ?? []
      },
      markDeleted: async (id) => void events.push(`deleted:${String(id)}`),
      articleSlug: async () => (opts.slug === undefined ? 'article-slug' : opts.slug),
      markPosted: async (id, m) => void events.push(`posted:${String(id)}:${String(m)}`),
      markFailed: async (id, e) => void events.push(`failed:${String(id)}:${e}`),
      markSkipped: async (id, r) => void events.push(`skipped:${String(id)}:${r}`),
      settleStale: async () => {
        events.push('settle')
        return []
      },
    },
    fetchNightCard: async (night, soFar) => card({ night, soFar }),
    render: async (night, soFar) => {
      rendered.push({ night, soFar })
      return new Uint8Array([1, 2, 3])
    },
    send: async (payload, image) => (sent.push({ payload, image }), 'msg-1'),
    deleteMessage: async (id) => void events.push(`delete:${id}`),
    writeDryRun: async (k) => void events.push(`dry:${k}`),
    log: (m) => void events.push(`log:${m}`),
    now: () => NOW(opts.minutesAfterEnd ?? 100),
    ...over,
  }
  return { deps, events, sent, rendered, manualCalls }
}

void test('switch off ⇒ no pass: the store is never touched', async () => {
  const h = harness({ candidates: [cand()] })
  const s = await runNightCycle(h.deps, { ...OPTS, enabled: false })
  assert.deepEqual(s, { posted: 0, failed: 0, dryRun: 0, skipped: 0 })
  assert.deepEqual(h.events, [])
  assert.equal(h.sent.length, 0)
})

void test('a due night posts once: claim, render, send, mark posted; the article is linked', async () => {
  const h = harness({ candidates: [cand()] })
  const s = await runNightCycle(h.deps, OPTS)
  assert.equal(s.posted, 1)
  assert.equal(h.sent.length, 1)
  const e = h.sent[0]!.payload.embeds[0]!
  assert.equal(e.title, 'Friday night: 8-2-1')
  assert.equal(e.url, 'https://boogeymen.app/news/article-slug')
  assert.deepEqual(h.sent[0]!.payload.allowed_mentions, { parse: [] })
  assert.deepEqual(h.sent[0]!.payload.attachments, [{ id: 0, filename: 'night.png' }])
  assert.deepEqual(h.rendered, [{ night: '2026-12-18', soFar: false }])
  assert.ok(h.events.indexOf('claimAuto:2026-12-18:101') < h.events.indexOf('posted:101:msg-1'))
})

void test('not due yet (60 min after a late game) ⇒ nothing is claimed or sent', async () => {
  const h = harness({ candidates: [cand()], minutesAfterEnd: 59 })
  const s = await runNightCycle(h.deps, OPTS)
  assert.equal(s.posted, 0)
  assert.ok(!h.events.some((e) => e.startsWith('claimAuto')))
})

void test('waits for the article, then posts without a link 45 minutes after it was due', async () => {
  const pending = cand({ newsStatus: 'pending' })
  const wait = harness({ candidates: [pending], minutesAfterEnd: 80 })
  await runNightCycle(wait.deps, OPTS)
  assert.equal(wait.sent.length, 0)
  assert.ok(!wait.events.some((e) => e.startsWith('claimAuto')))

  const late = harness({ candidates: [pending], minutesAfterEnd: 106 })
  const s = await runNightCycle(late.deps, OPTS)
  assert.equal(s.posted, 1)
  assert.equal(late.sent[0]!.payload.embeds[0]!.url, 'https://boogeymen.app/games')
})

void test('no article found although the job is done ⇒ posts without the link', async () => {
  const h = harness({ candidates: [cand()], slug: null })
  await runNightCycle(h.deps, OPTS)
  assert.equal(h.sent[0]!.payload.embeds[0]!.url, 'https://boogeymen.app/games')
})

void test('an article lookup that throws never stops the post', async () => {
  const h = harness({ candidates: [cand()] })
  h.deps.store.articleSlug = async () => {
    throw new Error('db down')
  }
  const s = await runNightCycle(h.deps, OPTS)
  assert.equal(s.posted, 1)
  assert.equal(h.sent[0]!.payload.embeds[0]!.url, 'https://boogeymen.app/games')
})

void test('a manual card after the last game ⇒ the automatic row is written as skipped, nothing sent', async () => {
  const h = harness({ candidates: [cand({ manualCoversLastGame: true })] })
  const s = await runNightCycle(h.deps, OPTS)
  assert.equal(s.skipped, 1)
  assert.equal(h.sent.length, 0)
  assert.ok(h.events.includes('skipped:101:a manual card already covers the last game'))
})

void test('too old ⇒ no row, no post', async () => {
  const h = harness({ candidates: [cand()], minutesAfterEnd: 400 })
  await runNightCycle(h.deps, OPTS)
  assert.ok(!h.events.some((e) => e.startsWith('claimAuto')))
})

void test('a night with a single game still gets a card', async () => {
  const h = harness(
    { candidates: [cand()] },
    { fetchNightCard: async (n, s) => card({ night: n, soFar: s, games: 1 }) },
  )
  const s = await runNightCycle(h.deps, OPTS)
  assert.equal(s.posted, 1)
})

void test('no double post: a claimed night (a second process or a pending row) sends nothing', async () => {
  const h = harness({ candidates: [cand()] })
  await runNightCycle(h.deps, OPTS)
  const again = await runNightCycle(h.deps, OPTS)
  assert.equal(again.posted, 0)
  assert.equal(h.sent.length, 1)
})

void test('retry cap: a claim that gets no row (out of attempts) sends nothing', async () => {
  const h = harness({ candidates: [cand()] })
  h.deps.store.claimAuto = async () => null
  const s = await runNightCycle(h.deps, OPTS)
  assert.equal(s.posted + s.failed, 0)
  assert.equal(h.sent.length, 0)
  assert.equal(h.rendered.length, 0)
})

void test('web down ⇒ nothing claimed (no attempt burned), retried next cycle', async () => {
  const h = harness(
    { candidates: [cand()] },
    {
      fetchNightCard: async () => {
        throw new Error('night data HTTP 502')
      },
    },
  )
  const s = await runNightCycle(h.deps, OPTS)
  assert.equal(s.failed, 0)
  assert.ok(!h.events.some((e) => e.startsWith('claimAuto')))
  assert.ok(h.events.some((e) => e.includes('night data unavailable, will retry')))
})

void test('render failure ⇒ no post at all, the row is failed (the image is the point)', async () => {
  const h = harness(
    { candidates: [cand()] },
    {
      render: async () => {
        throw new Error('card page HTTP 500')
      },
    },
  )
  const s = await runNightCycle(h.deps, OPTS)
  assert.equal(s.failed, 1)
  assert.equal(h.sent.length, 0)
  assert.ok(h.events.includes('failed:101:card page HTTP 500'))
})

void test('a definite send failure ⇒ failed (retried later); an unknown outcome ⇒ left pending, never failed', async () => {
  const sure = harness(
    { candidates: [cand()] },
    {
      send: async () => {
        throw new Error('Discord webhook HTTP 500')
      },
    },
  )
  const a = await runNightCycle(sure.deps, OPTS)
  assert.equal(a.failed, 1)
  assert.ok(sure.events.includes('failed:101:Discord webhook HTTP 500'))

  const unsure = harness(
    { candidates: [cand()] },
    {
      send: async () => {
        throw new WebhookOutcomeUnknownError(
          'Discord webhook request outcome unknown (TimeoutError)',
        )
      },
    },
  )
  const b = await runNightCycle(unsure.deps, OPTS)
  assert.equal(b.failed, 1)
  assert.ok(!unsure.events.some((e) => e.startsWith('failed:') || e.startsWith('posted:')))
  assert.ok(unsure.events.some((e) => e.includes('left pending, not retried')))
})

void test('posted but not recorded ⇒ stays pending (never failed), so it is never sent twice', async () => {
  const h = harness({ candidates: [cand()] })
  h.deps.store.markPosted = async () => {
    throw new Error('db gone')
  }
  const s = await runNightCycle(h.deps, OPTS)
  assert.equal(s.posted, 1)
  assert.ok(!h.events.some((e) => e.startsWith('failed:')))
  assert.ok(h.events.some((e) => e.includes('posted but not recorded')))
})

void test('dry run ⇒ files written, the row skipped as "dry run", nothing sent', async () => {
  const h = harness({ candidates: [cand()] })
  const s = await runNightCycle(h.deps, { ...OPTS, dryRun: true })
  assert.equal(s.dryRun, 1)
  assert.equal(h.sent.length, 0)
  assert.ok(h.events.includes('dry:night-2026-12-18'))
  assert.ok(h.events.includes('skipped:101:dry run'))
})

void test('the batch limit caps the nights per cycle', async () => {
  const nights = ['2026-12-14', '2026-12-15', '2026-12-16', '2026-12-17'].map((night) =>
    cand({ night }),
  )
  const h = harness({ candidates: nights })
  const s = await runNightCycle(h.deps, { ...OPTS, batchLimit: 2 })
  assert.equal(s.posted, 2)
})

void test('a manual card is claimed with the end of the last counted game it covers', async () => {
  const h = harness({ requested: [req()] })
  await runNightCycle(h.deps, OPTS)
  assert.deepEqual(h.manualCalls, [END.toISOString()])
})

void test('every cycle starts by settling stale manual rows, so /recap never stays locked', async () => {
  const h = harness()
  h.deps.store.settleStale = async (a) => {
    h.events.push(
      `settle:${String(NOW(100).getTime() - a.requestedBefore.getTime())}:${String(NOW(100).getTime() - a.pendingBefore.getTime())}`,
    )
    return [{ id: 9, reason: 'outcome unknown, not retried' }]
  }
  await runNightCycle(h.deps, OPTS)
  assert.ok(h.events.includes(`settle:${String(30 * MIN)}:${String(10 * MIN)}`))
  assert.ok(h.events.some((e) => e.includes('manual card 9') && e.includes('outcome unknown')))
})

// ── /recap requests ──────────────────────────────────────────────────────────────────────────────

const req = (id = 7): RequestedNightPost => ({
  id,
  night: '2026-12-18',
  requestedBy: '1234567890123456789',
})

void test('a manual request posts from Sped Bot (the webhook), claimed first, even with no article yet', async () => {
  const h = harness({ requested: [req()], slug: null })
  const s = await runNightCycle(h.deps, OPTS)
  assert.equal(s.posted, 1)
  assert.equal(h.sent.length, 1)
  assert.equal(h.sent[0]!.payload.embeds[0]!.url, 'https://boogeymen.app/games')
  assert.ok(h.events.indexOf('claimManual:7') < h.events.indexOf('posted:7:msg-1'))
  assert.ok(!h.events.some((e) => e.startsWith('claimAuto')))
})

void test('a manual request runs before the automatic pass (a manual card posted now skips the auto card)', async () => {
  const h = harness({ requested: [req()], candidates: [cand()] })
  await runNightCycle(h.deps, OPTS)
  const firstPosted = h.events.findIndex((e) => e.startsWith('posted:7'))
  const firstAuto = h.events.findIndex((e) => e.startsWith('claimAuto'))
  assert.ok(firstPosted !== -1 && firstAuto !== -1 && firstPosted < firstAuto)
})

void test('manual: the night is not over by the quiet-time rule ⇒ "so far" (title and picture)', async () => {
  const h = harness({ requested: [req()], minutesAfterEnd: 30 })
  await runNightCycle(h.deps, OPTS)
  assert.equal(h.sent[0]!.payload.embeds[0]!.title, 'Friday night so far: 8-2-1')
  assert.deepEqual(h.rendered, [{ night: '2026-12-18', soFar: true }])
})

void test('manual: 60 minutes after a late game ⇒ not so far', async () => {
  const h = harness({ requested: [req()], minutesAfterEnd: 60 })
  await runNightCycle(h.deps, OPTS)
  assert.equal(h.sent[0]!.payload.embeds[0]!.title, 'Friday night: 8-2-1')
  assert.deepEqual(h.rendered, [{ night: '2026-12-18', soFar: false }])
})

void test('manual: a request already claimed by another pass is not sent again', async () => {
  const h = harness({ requested: [req()] })
  h.deps.store.claimManual = async () => false
  const s = await runNightCycle(h.deps, OPTS)
  assert.equal(s.posted, 0)
  assert.equal(h.sent.length, 0)
})

void test('manual: render failure marks the request failed, nothing is posted', async () => {
  const h = harness(
    { requested: [req()] },
    {
      render: async () => {
        throw new Error('card page HTTP 404')
      },
    },
  )
  const s = await runNightCycle(h.deps, OPTS)
  assert.equal(s.failed, 1)
  assert.equal(h.sent.length, 0)
  assert.ok(h.events.includes('failed:7:card page HTTP 404'))
})

void test('manual: dry run writes files and skips the row', async () => {
  const h = harness({ requested: [req()] })
  const s = await runNightCycle(h.deps, { ...OPTS, dryRun: true })
  assert.equal(s.dryRun, 1)
  assert.ok(h.events.includes('dry:night-2026-12-18-manual-7'))
  assert.ok(h.events.includes('skipped:7:dry run'))
})

void test('no payload of any kind can mention anybody', async () => {
  const h = harness({ requested: [req()], candidates: [cand()] })
  await runNightCycle(h.deps, OPTS)
  assert.ok(h.sent.length >= 1)
  for (const m of h.sent) assert.deepEqual(m.payload.allowed_mentions, { parse: [] })
})

// ── Two cards in one night: an early card, then more games ──────────────────────────────────────────

const T2 = new Date(END.getTime() + 3 * 60 * MIN) // the second half of the night ended 3 h later
const second = (over: Partial<NightCandidate> = {}) =>
  cand({
    lastGameEndedAt: T2.toISOString(),
    coversUntil: T2.toISOString(),
    ...over,
  })
const secondCard = (night: string, soFar: boolean) =>
  card({ night, soFar, lastGameEndedAt: T2.toISOString(), coversUntil: T2.toISOString() })

void test('second half of a night: the new card posts first, then the older auto card is deleted', async () => {
  const h = harness(
    { candidates: [second()], minutesAfterEnd: 240, older: [{ id: 101, messageId: 'old-msg' }] },
    { fetchNightCard: async (n, s) => secondCard(n, s) },
  )
  const s = await runNightCycle(h.deps, OPTS)
  assert.equal(s.posted, 1)
  assert.equal(h.sent.length, 1)
  const posted = h.events.findIndex((e) => e.startsWith('posted:'))
  const del = h.events.indexOf('delete:old-msg')
  assert.ok(posted !== -1 && del !== -1 && posted < del, 'post first, delete second')
  assert.ok(h.events.includes('older:2026-12-18:' + T2.toISOString()))
  assert.ok(h.events.indexOf('delete:old-msg') < h.events.indexOf('deleted:101'))
})

void test('delete failure: logged, the new card stays, nothing is sent twice, no retry in the cycle', async () => {
  let calls = 0
  const h = harness(
    { candidates: [second()], minutesAfterEnd: 240, older: [{ id: 101, messageId: 'old-msg' }] },
    {
      fetchNightCard: async (n, s) => secondCard(n, s),
      deleteMessage: async () => {
        calls++
        throw new Error('Discord webhook delete HTTP 500')
      },
    },
  )
  const s = await runNightCycle(h.deps, OPTS)
  assert.equal(s.posted, 1)
  assert.equal(s.failed, 0)
  assert.equal(h.sent.length, 1)
  assert.equal(calls, 1)
  assert.ok(h.events.some((e) => e.startsWith('posted:')))
  assert.ok(!h.events.some((e) => e.startsWith('failed:') || e.startsWith('deleted:')))
  assert.ok(h.events.some((e) => e.includes('not deleted, left in the channel')))
})

void test('no repeat when nothing new was played: the same covered game claims nothing, deletes nothing', async () => {
  const h = harness({ candidates: [cand()], older: [{ id: 101, messageId: 'old-msg' }] })
  await runNightCycle(h.deps, OPTS)
  h.events.length = 0
  const again = await runNightCycle(h.deps, OPTS)
  assert.equal(again.posted, 0)
  assert.equal(h.sent.length, 1)
  assert.ok(!h.events.some((e) => e.startsWith('delete:') || e.startsWith('older:')))
})

void test('an unknown send outcome never deletes the older card', async () => {
  const h = harness(
    { candidates: [second()], minutesAfterEnd: 240, older: [{ id: 101, messageId: 'old-msg' }] },
    {
      fetchNightCard: async (n, s) => secondCard(n, s),
      send: async () => {
        throw new WebhookOutcomeUnknownError(
          'Discord webhook request outcome unknown (TimeoutError)',
        )
      },
    },
  )
  await runNightCycle(h.deps, OPTS)
  assert.ok(!h.events.some((e) => e.startsWith('delete:') || e.startsWith('older:')))
})

void test('a failed render or a dry run never deletes the older card', async () => {
  const bad = harness(
    { candidates: [second()], minutesAfterEnd: 240, older: [{ id: 101, messageId: 'old-msg' }] },
    {
      fetchNightCard: async (n, s) => secondCard(n, s),
      render: async () => {
        throw new Error('card page HTTP 500')
      },
    },
  )
  await runNightCycle(bad.deps, OPTS)
  assert.ok(!bad.events.some((e) => e.startsWith('delete:')))
  const dry = harness(
    { candidates: [second()], minutesAfterEnd: 240, older: [{ id: 101, messageId: 'old-msg' }] },
    { fetchNightCard: async (n, s) => secondCard(n, s) },
  )
  await runNightCycle(dry.deps, { ...OPTS, dryRun: true })
  assert.ok(!dry.events.some((e) => e.startsWith('delete:')))
})

void test('a manual card never deletes anything', async () => {
  const h = harness({ requested: [req()], older: [{ id: 101, messageId: 'old-msg' }] })
  await runNightCycle(h.deps, OPTS)
  assert.equal(h.sent.length, 1)
  assert.ok(!h.events.some((e) => e.startsWith('delete:') || e.startsWith('older:')))
})

void test('older cards are listed from the store, which returns auto cards only (never manual)', async () => {
  // The cycle asks only through olderAutoCards; its SQL (pinned in the db test) lists kind = auto.
  const h = harness(
    { candidates: [second()], minutesAfterEnd: 240, older: [] },
    {
      fetchNightCard: async (n, s) => secondCard(n, s),
    },
  )
  await runNightCycle(h.deps, OPTS)
  assert.ok(!h.events.some((e) => e.startsWith('delete:')))
})

// ── The call check ──────────────────────────────────────────────────────────────────────────────────

const MATCH = 9001
/** The stored call state of the night's last game (`END`), as `news` and `discord` read it. */
const inputs = (
  state: 'in_call' | 'left' | 'unknown',
  sinceMin: number,
  refreshedMin: number,
  over: { matchId?: number } = {},
): NightCallInputs => ({
  row: {
    matchId: over.matchId ?? MATCH,
    state,
    since: NOW(sinceMin),
    refreshedAt: NOW(refreshedMin),
  },
  latest: { matchId: MATCH, night: '2026-12-18', endedAt: END },
})
const fakeCall = (loaded: NightCallInputs | null) => {
  const calls = { load: 0, observe: 0 }
  const call: NightCall = {
    load: async () => {
      calls.load++
      return loaded
    },
    observe: () => void calls.observe++,
  }
  return { call, calls }
}
const exploding: NightCall = {
  load: async () => {
    throw new Error('the call check must not run')
  },
  observe: () => {
    throw new Error('the call check must not run')
  },
}

void test('call check off (absent, or off): the call is never read, the card posts at 60 min as before', async () => {
  for (const callCheck of [undefined, 'off' as const]) {
    const h = harness({ candidates: [cand()], minutesAfterEnd: 60 }, { call: exploding })
    const s = await runNightCycle(h.deps, {
      ...OPTS,
      ...(callCheck === undefined ? {} : { callCheck }),
    })
    assert.equal(s.posted, 1)
  }
  const wait = harness({ candidates: [cand()], minutesAfterEnd: 59 }, { call: exploding })
  assert.equal((await runNightCycle(wait.deps, { ...OPTS, callCheck: 'off' })).posted, 0)
})

void test('call check log: the clock rule decides (a call in progress changes nothing); the call is read and observed', async () => {
  const { call, calls } = fakeCall(inputs('in_call', 0, 59))
  const h = harness({ candidates: [cand()], minutesAfterEnd: 60 }, { call })
  const s = await runNightCycle(h.deps, { ...OPTS, callCheck: 'log' })
  assert.equal(s.posted, 1, 'still posts at 60 min although the players are in the call')
  assert.deepEqual(calls, { load: 1, observe: 1 })
  assert.deepEqual(h.rendered, [{ night: '2026-12-18', soFar: false }])
  // And a night the call rule would end sooner is NOT posted sooner in log.
  const { call: leftCall } = fakeCall(inputs('left', 5, 39))
  const early = harness({ candidates: [cand()], minutesAfterEnd: 40 }, { call: leftCall })
  assert.equal((await runNightCycle(early.deps, { ...OPTS, callCheck: 'log' })).posted, 0)
})

void test('call check on: in_call waits to 150 min, left posts at 30 min, unknown / stale / another game = the clock rule', async () => {
  const run = async (minutes: number, loaded: NightCallInputs | null) => {
    const { call } = fakeCall(loaded)
    const h = harness({ candidates: [cand()], minutesAfterEnd: minutes }, { call })
    return (await runNightCycle(h.deps, { ...OPTS, callCheck: 'on' })).posted
  }
  assert.deepEqual(
    [await run(100, inputs('in_call', 0, 99)), await run(149, inputs('in_call', 0, 148))],
    [0, 0],
  )
  assert.equal(await run(150, inputs('in_call', 0, 149)), 1)
  assert.deepEqual(
    [await run(29, inputs('left', 5, 28)), await run(30, inputs('left', 5, 29))],
    [0, 1],
  )
  // left for 9 min is not over, even at 61 min; 10 min is.
  assert.deepEqual(
    [await run(61, inputs('left', 52, 60)), await run(62, inputs('left', 52, 61))],
    [0, 1],
  )
  assert.equal(await run(60, inputs('unknown', 0, 59)), 1)
  // A row older than 5 minutes: unknown = 60 min rule (posts at 60, not at 30; waits at 59).
  assert.deepEqual(
    [await run(59, inputs('in_call', 0, 50)), await run(60, inputs('in_call', 0, 50))],
    [0, 1],
  )
  assert.equal(
    await run(30, inputs('left', 5, 20)),
    0,
    'a stale left row does not end the night early',
  )
  // A row for another game, and a failed read (null): the clock rule.
  assert.equal(await run(60, inputs('in_call', 0, 59, { matchId: MATCH + 1 })), 1)
  assert.equal(await run(30, inputs('left', 5, 29, { matchId: MATCH + 1 })), 0)
  assert.equal(await run(60, null), 1)
})

void test('call check on: the card of a night still in the call is labelled "so far" when /recap asks', async () => {
  const request = [{ id: 7, night: '2026-12-18', requestedBy: 'u' }]
  const on = fakeCall(inputs('in_call', 0, 99))
  const h = harness({ requested: request, minutesAfterEnd: 100 }, { call: on.call })
  await runNightCycle(h.deps, { ...OPTS, callCheck: 'on' })
  assert.deepEqual(h.rendered, [{ night: '2026-12-18', soFar: true }])
  // Off: 100 min after a late game the night is over by the clock.
  const off = harness({ requested: request, minutesAfterEnd: 100 }, { call: exploding })
  await runNightCycle(off.deps, OPTS)
  assert.deepEqual(off.rendered, [{ night: '2026-12-18', soFar: false }])
})

void test('call check log or on with the night card off: nothing is posted, the comparison still runs', async () => {
  const { call, calls } = fakeCall(inputs('left', 5, 39))
  const h = harness({ candidates: [cand()], minutesAfterEnd: 40 }, { call })
  const s = await runNightCycle(h.deps, { ...OPTS, enabled: false, callCheck: 'on' })
  assert.deepEqual(s, { posted: 0, failed: 0, dryRun: 0, skipped: 0 })
  assert.deepEqual(calls, { load: 1, observe: 1 })
  assert.deepEqual(h.events, [])
})
