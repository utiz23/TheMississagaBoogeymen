import assert from 'node:assert/strict'
import test from 'node:test'
import type { DiscordNightCard } from '@eanhl/db/discord'
import type { NightCallInputs } from '@eanhl/db/news'
import type { LatestGame, NightCandidate, NightCallRow } from '@eanhl/db/queries'
import { nightCallMode, type NightCallMode } from './config.ts'
import { runNightCycle, type NightDeps, type NightOptions } from './cycle-night.ts'
import {
  CallComparison,
  createEndedNightsLister,
  createNightCall,
  onceLogger,
  safeReason,
  type NightCall,
} from './night-call.ts'

const MIN = 60_000
// 05:00 UTC = 22:00 Edmonton (winter): a game that ended from 19:00, clock rule 60 min.
const END = new Date('2026-12-20T05:00:00Z')
const NIGHT = '2026-12-19'
const MATCH = 9001
const at = (min: number, end: Date = END) => new Date(end.getTime() + min * MIN)

const latest = (over: Partial<LatestGame> = {}): LatestGame => ({
  matchId: MATCH,
  night: NIGHT,
  endedAt: END,
  ...over,
})
const row = (
  state: NightCallRow['state'],
  sinceMin: number,
  refreshedMin: number,
  matchId = MATCH,
): NightCallRow => ({ matchId, state, since: at(sinceMin), refreshedAt: at(refreshedMin) })

// ── The comparison log ──────────────────────────────────────────────────────────────────────────────

/** Feed one pass per minute from `from` to `to` (inclusive) and return the lines written. */
function watch(
  cmp: CallComparison,
  from: number,
  to: number,
  timeline: (min: number) => NightCallRow | null,
  game: LatestGame = latest(),
): void {
  for (let m = from; m <= to; m++) {
    const inputs: NightCallInputs = { row: timeline(m), latest: game }
    cmp.observe(inputs, at(m))
  }
}
const fresh = () => {
  const logs: string[] = []
  return { logs, cmp: new CallComparison((m) => logs.push(m)) }
}

void test('comparison: the players left at +12: the call rule says over at 22:30, the clock rule at 23:00', () => {
  const { logs, cmp } = fresh()
  watch(cmp, 0, 59, (m) => row('left', 12, m))
  assert.deepEqual(logs, [], 'one line only when both rules have said over')
  watch(cmp, 60, 90, (m) => row('left', 12, m))
  assert.deepEqual(logs, [
    `night call: night ${NIGHT}, game ${String(MATCH)}, state left: clock rule over at 23:00, call rule over at 22:30`,
  ])
})

void test('comparison: still in the call: the call rule says over at 150 min (00:30), after the clock rule', () => {
  const { logs, cmp } = fresh()
  watch(cmp, 0, 170, (m) => row('in_call', 0, m))
  assert.deepEqual(logs, [
    `night call: night ${NIGHT}, game ${String(MATCH)}, state in_call: clock rule over at 23:00, call rule over at 00:30`,
  ])
})

void test('comparison: unknown (no row, or a stale one) = both rules say over at 23:00', () => {
  const none = fresh()
  watch(none.cmp, 0, 70, () => null)
  assert.equal(none.logs.length, 1)
  assert.match(none.logs[0]!, /state unknown: clock rule over at 23:00, call rule over at 23:00$/)
  const stale = fresh()
  watch(stale.cmp, 0, 70, () => row('in_call', 0, 0))
  assert.match(stale.logs[0]!, /state unknown: clock rule over at 23:00, call rule over at 23:00$/)
})

void test('comparison: a later game starts a new clock before both rules said over: early marks, one line', () => {
  const { logs, cmp } = fresh()
  watch(cmp, 0, 45, (m) => row('left', 12, m))
  assert.deepEqual(logs, [])
  // Game 9002 of the same night ends 48 min after the first: the call rule had said over at 22:30.
  const next = latest({ matchId: MATCH + 1, endedAt: at(48) })
  cmp.observe({ row: null, latest: next }, at(49))
  assert.deepEqual(logs, [
    `night call: night ${NIGHT}, game ${String(MATCH)}, state left: clock rule not yet, call rule over at 22:30 (early); a later game (${String(MATCH + 1)}) started a new clock`,
  ])
})

void test('comparison: both rules over, then a later game of the same night: one more line says which was early', () => {
  const { logs, cmp } = fresh()
  watch(cmp, 0, 61, (m) => row('left', 12, m))
  assert.equal(logs.length, 1)
  cmp.observe({ row: null, latest: latest({ matchId: MATCH + 1, endedAt: at(95) }) }, at(96))
  assert.equal(logs.length, 2)
  assert.equal(
    logs[1],
    `night call: night ${NIGHT}, game ${String(MATCH)}: a later game (${String(MATCH + 1)}) followed; early: clock rule, call rule`,
  )
  // Only the call rule was early when the clock rule had not said over yet.
  const b = fresh()
  watch(b.cmp, 0, 45, (m) => row('left', 12, m))
  b.cmp.observe({ row: null, latest: latest({ matchId: MATCH + 1, endedAt: at(50) }) }, at(51))
  assert.match(b.logs[0]!, /clock rule not yet, call rule over at 22:30 \(early\)/)
  // A later game that began a new night is not "early".
  const c = fresh()
  watch(c.cmp, 0, 61, (m) => row('left', 12, m))
  c.cmp.observe(
    { row: null, latest: latest({ matchId: MATCH + 1, night: '2026-12-20', endedAt: at(1500) }) },
    at(1501),
  )
  assert.equal(c.logs.length, 1)
})

void test('comparison: a service that started late cannot know when the call rule said over', () => {
  const { logs, cmp } = fresh()
  watch(cmp, 100, 101, (m) => row('left', 12, m))
  assert.equal(logs.length, 1)
  assert.match(
    logs[0]!,
    /clock rule over at 23:00, call rule not tracked \(service started late\)$/,
  )
})

void test('comparison: nothing to compare (no inputs, no game) writes nothing and never throws', () => {
  const { logs, cmp } = fresh()
  cmp.observe(null, at(10))
  cmp.observe({ row: null, latest: null }, at(10))
  assert.deepEqual(logs, [])
})

// ── Reads, failures, the news lister ────────────────────────────────────────────────────────────────

void test('a failed read is logged once, counts as no reading, and recovers', async () => {
  const logs: string[] = []
  let fail = true
  const call = createNightCall({
    port: {
      readRow: async () => {
        if (fail) throw new Error('relation "discord_night_call" does not exist 123456789012345678')
        return null
      },
      latestGame: async () => latest(),
    },
    log: (m) => logs.push(m),
  })
  assert.equal(await call.load(), null)
  assert.equal(await call.load(), null)
  assert.equal(logs.length, 1, 'once')
  assert.ok(!/\d{15,}/.test(logs[0]!), 'no id in the line')
  assert.match(logs[0]!, /using the clock rule/)
  fail = false
  assert.deepEqual(await call.load(), { row: null, latest: latest() })
  fail = true
  await call.load()
  assert.equal(logs.length, 2, 'a new outage is logged again')
})

void test('safeReason cuts long digit runs and shortens', () => {
  assert.equal(safeReason(new Error('user 123456789012345678 failed')), 'user <id> failed')
  assert.ok(safeReason('x'.repeat(500)).length <= 160)
  // The once-logger: the first failure is written, the rest are quiet until a success.
  const lines: string[] = []
  const once = onceLogger((m) => lines.push(m))
  once.fail('a')
  once.fail('b')
  once.ok()
  once.fail('c')
  assert.deepEqual(lines, ['a', 'c'])
})

void test('news: not on = the clock rule list, nothing is read; on = the call rule with the inputs', async () => {
  const seen: unknown[] = []
  const exploding: Pick<NightCall, 'load'> = {
    load: async () => {
      throw new Error('must not read')
    },
  }
  const list = async (a: { now: Date; since: Date; call?: NightCallInputs }) => {
    seen.push(a)
    return ['2026-12-19']
  }
  const args = { now: at(60), since: at(-600) }
  for (const mode of ['off', 'log'] as NightCallMode[]) {
    const lister = createEndedNightsLister({ mode, call: exploding, list })
    assert.deepEqual(await lister(args), ['2026-12-19'])
  }
  assert.deepEqual(seen, [args, args], 'exactly the arguments of today: no call key')
  assert.ok(seen.every((a) => !('call' in (a as object))))
  seen.length = 0
  const loaded: NightCallInputs = { row: row('left', 12, 59), latest: latest() }
  await createEndedNightsLister({ mode: 'on', call: { load: async () => loaded }, list })(args)
  assert.deepEqual(seen, [{ ...args, call: loaded }])
  seen.length = 0
  await createEndedNightsLister({ mode: 'on', call: { load: async () => null }, list })(args)
  assert.deepEqual(
    seen,
    [{ ...args, call: { row: null, latest: null } }],
    'a failed read = no reading',
  )
  assert.equal(nightCallMode({ NIGHT_CALL_CHECK: 'on' }), 'on')
})

// ── Replay: one night per state, a fake clock, through runNightCycle ────────────────────────────────

const CARD = (night: string, soFar: boolean): DiscordNightCard =>
  ({
    night,
    dayLabel: 'Friday night',
    dateLabel: 'Dec 19',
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
    soFar,
  }) as DiscordNightCard

interface Replay {
  /** Minutes after the last game when the card was sent, or null. */
  postedAt: number | null
  lines: string[]
  /** How many times the call state was read. */
  reads: number
}

/**
 * One night, one pass per minute from 0 to 170 minutes after the last game, through the real
 * `runNightCycle`. `timeline(minute)` is the call row that the `press` service would have written
 * that minute (null = none). The store claims the card once, like the database.
 */
async function replay(
  mode: NightCallMode,
  timeline: (min: number) => NightCallRow | null,
): Promise<Replay> {
  let minute = 0
  let claimed = false
  const out: Replay = { postedAt: null, lines: [], reads: 0 }
  const log = (m: string) => {
    if (m.startsWith('night call:')) out.lines.push(m)
  }
  const call: NightCall | undefined =
    mode === 'off'
      ? undefined
      : createNightCall({
          port: {
            readRow: async () => {
              out.reads++
              return timeline(minute)
            },
            latestGame: async () => latest(),
          },
          log,
        })
  const candidate: NightCandidate = {
    night: NIGHT,
    lastGameEndedAt: END.toISOString(),
    coversUntil: END.toISOString(),
    newsStatus: 'done',
    manualCoversLastGame: false,
  }
  const deps: NightDeps = {
    store: {
      candidates: async () => (claimed ? [] : [candidate]),
      claimAuto: async () => {
        if (claimed) return null
        claimed = true
        return 1
      },
      requested: async () => [],
      claimManual: async () => false,
      olderAutoCards: async () => [],
      markDeleted: async () => {},
      articleSlug: async () => 'slug',
      markPosted: async () => {},
      markFailed: async () => {},
      markSkipped: async () => {},
      settleStale: async () => [],
    },
    fetchNightCard: async (night, soFar) => CARD(night, soFar),
    render: async () => new Uint8Array([1]),
    send: async () => {
      out.postedAt ??= minute
      return 'm1'
    },
    deleteMessage: async () => {},
    writeDryRun: async () => {},
    log,
    now: () => at(minute),
    ...(call === undefined ? {} : { call }),
  }
  const opts: NightOptions = {
    enabled: true,
    dryRun: false,
    siteUrl: 'https://boogeymen.app',
    batchLimit: 3,
    callCheck: mode,
  }
  for (minute = 0; minute <= 170; minute++) await runNightCycle(deps, opts)
  return out
}

const NIGHTS: { name: string; timeline: (m: number) => NightCallRow | null }[] = [
  // The players stay in the call all night: the card should wait for them.
  { name: 'in_call', timeline: (m) => row('in_call', 0, m) },
  // They left at +12 min and did not come back.
  { name: 'left', timeline: (m) => row('left', 12, m) },
  // The call was not used (or press is down): no usable row.
  { name: 'unknown', timeline: () => null },
]

void test('replay: when the night card posts in off, log and on, for each state, and the log line', async () => {
  const table: Record<string, Record<NightCallMode, Replay>> = {}
  for (const n of NIGHTS) {
    table[n.name] = {
      off: await replay('off', n.timeline),
      log: await replay('log', n.timeline),
      on: await replay('on', n.timeline),
    }
  }
  const posted = (s: string) => (['off', 'log', 'on'] as const).map((m) => table[s]![m].postedAt)
  // [off, log, on] minutes after the last game (22:00 Edmonton).
  assert.deepEqual(posted('in_call'), [60, 60, 150])
  assert.deepEqual(posted('left'), [60, 60, 30])
  assert.deepEqual(posted('unknown'), [60, 60, 60])

  // off: the call is never read and nothing is logged.
  for (const n of NIGHTS) {
    assert.deepEqual(table[n.name]!.off.lines, [])
    assert.equal(table[n.name]!.off.reads, 0)
  }
  // log and on write the same one line (the comparison), once.
  const line = (s: string) => table[s]!.log.lines
  assert.deepEqual(line('in_call'), [
    `night call: night ${NIGHT}, game ${String(MATCH)}, state in_call: clock rule over at 23:00, call rule over at 00:30`,
  ])
  assert.deepEqual(line('left'), [
    `night call: night ${NIGHT}, game ${String(MATCH)}, state left: clock rule over at 23:00, call rule over at 22:30`,
  ])
  assert.deepEqual(line('unknown'), [
    `night call: night ${NIGHT}, game ${String(MATCH)}, state unknown: clock rule over at 23:00, call rule over at 23:00`,
  ])
  for (const n of NIGHTS) assert.deepEqual(table[n.name]!.on.lines, table[n.name]!.log.lines)

  if (process.env['NIGHT_CALL_REPLAY'] === '1') {
    for (const n of NIGHTS) {
      const t = table[n.name]!
      console.log(
        `replay ${n.name.padEnd(8)} card posted (min after last game): off ${String(t.off.postedAt)}, log ${String(t.log.postedAt)}, on ${String(t.on.postedAt)}`,
      )
      console.log(`  log line: ${t.log.lines.join(' | ')}`)
    }
  }
})
