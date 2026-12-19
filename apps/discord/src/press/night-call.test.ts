import assert from 'node:assert/strict'
import test from 'node:test'
import type { LatestGame, NightCallRow } from '@eanhl/db/queries'
import { VoiceTracker, createBenchPort, type CallWindow } from './bench.ts'
import {
  CALL_WRITE_GAP_MS,
  NightCallTicker,
  classifyCall,
  type CallPort,
  type CallTick,
} from './night-call.ts'

const MIN = 60_000
// Recognisable ids: none of them may reach a row or a log line.
const P1 = '200000000000000501'
const P2 = '200000000000000502'
const P3 = '200000000000000503'
const CALL = '300000000000000601'
const OTHER = '300000000000000602'
const SECRET_CHANNEL = '300000000000000699'

// 20:00 Edmonton (03:00 UTC on the 20th): a game that ended from 19:00, quiet time 60 min.
const END = new Date('2026-12-20T03:00:00Z')
const at = (min: number, end = END) => new Date(end.getTime() + min * MIN)
const MATCH = 4242

const win = (over: Partial<CallWindow> = {}): CallWindow => ({
  togetherNow: false,
  stretchStart: null,
  lastTogetherEnd: null,
  partial: false,
  ...over,
})

void test('classify: fewer than 2 linked players is unknown, whatever the call looks like', () => {
  const now = at(30)
  const r = classifyCall({
    window: win({ togetherNow: true, stretchStart: at(5) }),
    linked: 1,
    sameGameRow: null,
    now,
  })
  assert.deepEqual(r, { state: 'unknown', since: now })
})

void test('classify: together now = in_call since the stretch began; left = since it ended; none = unknown', () => {
  const now = at(40)
  assert.deepEqual(
    classifyCall({
      window: win({ togetherNow: true, stretchStart: at(3) }),
      linked: 3,
      sameGameRow: null,
      now,
    }),
    { state: 'in_call', since: at(3) },
  )
  assert.deepEqual(
    classifyCall({ window: win({ lastTogetherEnd: at(20) }), linked: 3, sameGameRow: null, now }),
    { state: 'left', since: at(20) },
  )
  assert.deepEqual(classifyCall({ window: win(), linked: 3, sameGameRow: null, now }), {
    state: 'unknown',
    since: now,
  })
  // A complete memory that never saw them together is final: an old row of the same game does not matter.
  assert.equal(
    classifyCall({
      window: win(),
      linked: 3,
      sameGameRow: { state: 'in_call', since: at(1) },
      now,
    }).state,
    'unknown',
  )
})

void test('classify, press restart (partial memory), nobody together now: the stored row of the same game decides', () => {
  const now = at(45)
  const partial = win({ partial: true })
  const go = (sameGameRow: { state: 'in_call' | 'left' | 'unknown'; since: Date } | null) =>
    classifyCall({ window: partial, linked: 3, sameGameRow, now })
  assert.deepEqual(go({ state: 'in_call', since: at(2) }), { state: 'left', since: now })
  assert.deepEqual(go({ state: 'left', since: at(30) }), { state: 'left', since: at(30) })
  assert.deepEqual(go({ state: 'unknown', since: at(2) }), { state: 'unknown', since: now })
  assert.deepEqual(go(null), { state: 'unknown', since: now })
  // Together now after the restart is in_call, whatever the row says.
  assert.equal(
    classifyCall({
      window: win({ partial: true, togetherNow: true, stretchStart: at(44) }),
      linked: 3,
      sameGameRow: { state: 'left', since: at(30) },
      now,
    }).state,
    'in_call',
  )
})

// ── The ticker ──────────────────────────────────────────────────────────────────────────────────────

interface Harness {
  up: boolean
  tracker: VoiceTracker
  clock: { now: Date }
  writes: { matchId: number; state: string; since: Date; at: Date }[]
  logs: string[]
  reads: { row: number }
  ticker: NightCallTicker
  game: { value: LatestGame | null }
  row: { value: NightCallRow | null }
  fail: { write: boolean; users: boolean }
  tick(minAfterEnd: number): Promise<CallTick>
}

function harness(
  opts: { linked?: string[]; end?: Date; up?: boolean; ready?: boolean; memoryFrom?: number } = {},
): Harness {
  const end = opts.end ?? END
  const tracker = new VoiceTracker()
  if (opts.up !== false) tracker.setLink(() => h.up)
  if (opts.ready !== false) tracker.snapshot([], at(opts.memoryFrom ?? -60, end), 'voice-afk')
  const h = {
    up: true,
    tracker,
    clock: { now: end },
    writes: [] as Harness['writes'],
    logs: [] as string[],
    reads: { row: 0 },
    game: { value: { matchId: MATCH, night: '2026-12-19', endedAt: end } as LatestGame | null },
    row: { value: null as NightCallRow | null },
    fail: { write: false, users: false },
  } as unknown as Harness
  const port: CallPort = {
    latestGame: async () => h.game.value,
    userIds: async () => {
      if (h.fail.users) throw new Error(`select failed for ${P1}`)
      return opts.linked ?? [P1, P2, P3]
    },
    readRow: async () => {
      h.reads.row++
      return h.row.value
    },
    write: async (a) => {
      if (h.fail.write) throw new Error(`connection refused (${P2} in ${SECRET_CHANNEL})`)
      h.writes.push(a)
    },
  }
  h.ticker = new NightCallTicker({
    port,
    bench: () => createBenchPort(tracker, async () => null),
    log: (m) => h.logs.push(m),
    now: () => h.clock.now,
  })
  h.tick = async (min: number) => {
    h.clock.now = at(min, end)
    return h.ticker.tick()
  }
  return h
}
void test('ticker: in_call, left and unknown nights each write one state (and no more than once a minute)', async () => {
  // in_call: two linked players together.
  const a = harness()
  a.tracker.update(P1, CALL, at(-30))
  a.tracker.update(P2, CALL, at(-30))
  assert.equal(await a.tick(10), 'wrote')
  assert.deepEqual(
    a.writes.map((w) => [w.matchId, w.state]),
    [[MATCH, 'in_call']],
  )
  assert.equal(await a.tick(10.5), 'wait', 'a second look within the minute writes nothing')
  assert.equal(a.writes.length, 1)
  assert.equal(await a.tick(11), 'wrote')
  assert.equal(a.writes.length, 2)

  // left: one leaves 20 min after the game; the state is left since then.
  const b = harness()
  b.tracker.update(P1, CALL, at(-30))
  b.tracker.update(P2, CALL, at(-30))
  assert.equal(await b.tick(15), 'wrote')
  b.tracker.update(P2, null, at(20))
  assert.equal(await b.tick(25), 'wrote')
  assert.deepEqual(
    b.writes.map((w) => [w.state, w.since.getTime()]),
    [
      ['in_call', END.getTime()],
      ['left', at(20).getTime()],
    ],
  )

  // unknown: the call was never used.
  const c = harness()
  c.tracker.update(P1, CALL, at(-30))
  assert.equal(await c.tick(20), 'wrote')
  assert.equal(c.writes[0]!.state, 'unknown')
  assert.ok(CALL_WRITE_GAP_MS < MIN, 'the gap is shorter than the loop, so every loop writes')
})

void test('ticker: fewer than 2 linked players is unknown even with a busy call', async () => {
  const h = harness({ linked: [P1] })
  h.tracker.update(P1, CALL, at(-30))
  h.tracker.update(P3, CALL, at(-30))
  assert.equal(await h.tick(20), 'wrote')
  assert.equal(h.writes[0]!.state, 'unknown')
})

void test('ticker: 18:59 writes nothing (clock rule only), 19:00 writes; 150 min after the game it stops', async () => {
  const end1859 = new Date('2026-12-20T01:59:00Z')
  const early = harness({ end: end1859 })
  early.game.value = { matchId: MATCH, night: '2026-12-19', endedAt: end1859 }
  early.tracker.update(P1, CALL, at(-30, end1859))
  early.tracker.update(P2, CALL, at(-30, end1859))
  assert.equal(await early.tick(20), 'idle')
  assert.equal(early.writes.length, 0)

  const end1900 = new Date('2026-12-20T02:00:00Z')
  const late = harness({ end: end1900 })
  late.game.value = { matchId: MATCH, night: '2026-12-19', endedAt: end1900 }
  late.tracker.update(P1, CALL, at(-30, end1900))
  late.tracker.update(P2, CALL, at(-30, end1900))
  assert.equal(await late.tick(20), 'wrote')
  assert.equal(await late.tick(149), 'wrote')
  assert.equal(
    await late.tick(150),
    'idle',
    '150 min after the game the night is over whatever the state',
  )
  assert.equal(late.writes.length, 2)

  const none = harness()
  none.game.value = null
  assert.equal(await none.tick(10), 'idle')
})

void test('ticker: a connection that is down, or voice data that is not ready, writes nothing', async () => {
  const down = harness()
  down.tracker.update(P1, CALL, at(-30))
  down.tracker.update(P2, CALL, at(-30))
  down.up = false
  assert.equal(await down.tick(10), 'down')
  assert.equal(down.writes.length, 0)
  down.up = true
  assert.equal(await down.tick(11), 'wrote', 'back up: writes again')

  const notReady = harness({ ready: false })
  assert.equal(await notReady.tick(10), 'down')
  const noLink = harness({ up: false })
  assert.equal(await noLink.tick(10), 'down', 'a tracker that was never linked to a client')
  assert.equal(notReady.writes.length + noLink.writes.length, 0)
})

void test('ticker, press restart in the middle of a call: together now is in_call; the stored row decides when apart', async () => {
  // Restart 40 min after the game; the memory begins then.
  const together = harness({ memoryFrom: 40 })
  together.tracker.snapshot(
    [
      { userId: P1, channelId: CALL },
      { userId: P2, channelId: CALL },
    ],
    at(40),
  )
  assert.equal(await together.tick(41), 'wrote')
  assert.equal(together.writes[0]!.state, 'in_call')

  const rowOf = (
    state: 'in_call' | 'left' | 'unknown',
    matchId = MATCH,
    sinceMin = 30,
  ): NightCallRow => ({
    matchId,
    state,
    since: at(sinceMin),
    refreshedAt: at(39),
  })
  const apart = async (row: NightCallRow | null) => {
    const h = harness({ memoryFrom: 40 })
    h.tracker.snapshot([{ userId: P1, channelId: CALL }], at(40))
    h.row.value = row
    await h.tick(45)
    return h.writes[0]!
  }
  const fromInCall = await apart(rowOf('in_call'))
  assert.deepEqual([fromInCall.state, fromInCall.since.getTime()], ['left', at(45).getTime()])
  const fromLeft = await apart(rowOf('left'))
  assert.deepEqual([fromLeft.state, fromLeft.since.getTime()], ['left', at(30).getTime()])
  assert.equal((await apart(rowOf('unknown'))).state, 'unknown')
  assert.equal(
    (await apart(rowOf('in_call', MATCH + 1))).state,
    'unknown',
    'a row for another game',
  )
  assert.equal((await apart(null)).state, 'unknown', 'no row for this game')
  // The row is read only when it is needed.
  assert.equal(together.reads.row, 0)
})

void test('ticker: a failed read or write is logged once (no detail about people), counts as unknown, and never throws', async () => {
  const h = harness()
  h.tracker.update(P1, CALL, at(-30))
  h.tracker.update(P2, CALL, at(-30))
  h.fail.write = true
  assert.deepEqual(
    [await h.tick(10), await h.tick(11), await h.tick(12)],
    ['failed', 'failed', 'failed'],
  )
  assert.equal(h.logs.length, 1, 'one line for the whole outage')
  assert.match(h.logs[0]!, /^\[press\] night call: not updated \(.*\); counts as unknown$/)
  h.fail.write = false
  assert.equal(await h.tick(13), 'wrote')
  h.fail.users = true
  const g = harness()
  g.fail.users = true
  assert.equal(await g.tick(10), 'failed')
  assert.equal(g.logs.length, 1)
})

void test('PRIVACY: no user id, channel id, name or head count in the row written or in any log line', async () => {
  const h = harness()
  // A busy call in a channel with a recognisable id, a move, an AFK stay, a leave.
  h.tracker.update(P1, CALL, at(-30))
  h.tracker.update(P2, CALL, at(-30))
  h.tracker.update(P3, CALL, at(-30))
  h.tracker.update(P1, OTHER, at(5))
  h.tracker.update(P2, OTHER, at(5))
  await h.tick(6)
  h.tracker.update(P2, null, at(20))
  h.tracker.update(P1, null, at(21))
  await h.tick(25)
  h.fail.write = true
  await h.tick(26)
  h.fail.users = true
  const g = harness()
  g.fail.users = true
  await g.tick(10)

  assert.ok(h.writes.length >= 2)
  for (const w of h.writes) {
    // The row holds exactly: the match id, the state, two times. Nothing else.
    assert.deepEqual(Object.keys(w).sort(), ['at', 'matchId', 'since', 'state'])
    assert.equal(typeof w.matchId, 'number')
    assert.ok(['in_call', 'left', 'unknown'].includes(w.state))
    assert.ok(w.since instanceof Date && w.at instanceof Date)
  }
  const seen = JSON.stringify([h.writes, h.logs, g.logs])
  for (const secret of [P1, P2, P3, CALL, OTHER, SECRET_CHANNEL, 'voice-afk']) {
    assert.ok(!seen.includes(secret), `${secret} must not appear`)
  }
  // The long digit runs of an error text are cut out of the log.
  assert.ok(h.logs.concat(g.logs).every((l) => !/\d{15,}/.test(l)))
  assert.ok(h.logs.length >= 1 && g.logs.length >= 1)
})
