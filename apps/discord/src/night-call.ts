import {
  isNightOver,
  nightCallReadingFor,
  nightQuietMs,
  NIGHT_CALL_MIN_AFTER_GAME_MS,
  type NightCallInputs,
  type NightCallState,
} from '@eanhl/db/news'
import type { LatestGame, NightCallRow } from '@eanhl/db/queries'
import type { NightCallMode } from './config.ts'

/**
 * The night call check, the `discord` and `news` side (task night-call-check). Three small parts:
 *  - `createNightCall`: reads the stored call state and the latest game, once per pass, and never
 *    throws (a failed read is logged once and counts as `unknown` = the clock rule);
 *  - `CallComparison`: in `log` and `on`, writes ONE log line per last game with the time the clock
 *    rule and the call rule said "the night is over", so the operator can compare them before the
 *    switch goes to `on`. It lives in memory: a restart may lose one line;
 *  - `createEndedNightsLister`: the news desk's ended-nights list, with the call rule only while the
 *    switch is `on` (the recap article gives the same answer as the card).
 * With the switch `off` none of this reads or writes anything. No name, user id or channel id passes
 * through here: the stored state holds none.
 */

/** An error text that is safe to log: long digit runs (ids) are cut out, and it is short. */
export function safeReason(err: unknown): string {
  const text = err instanceof Error ? err.message : String(err)
  return text.replace(/\d{15,}/g, '<id>').slice(0, 160)
}

/** Logs a failure once, then stays quiet until a success (a long outage is one line, not one per pass). */
export function onceLogger(log: (m: string) => void): {
  fail(message: string): void
  ok(): void
} {
  let failing = false
  return {
    fail(message) {
      if (failing) return
      failing = true
      log(message)
    },
    ok() {
      failing = false
    },
  }
}

/** What the readers need from the database (one DB-backed implementation: store.ts). */
export interface NightCallReadPort {
  readRow(): Promise<NightCallRow | null>
  latestGame(): Promise<LatestGame | null>
}

export interface NightCall {
  /** The stored call state and the latest game; null when a read failed (logged once). Never throws. */
  load(): Promise<NightCallInputs | null>
  /** Feed the comparison log. Never throws. */
  observe(inputs: NightCallInputs | null, now: Date): void
}

export function createNightCall(args: {
  port: NightCallReadPort
  log: (m: string) => void
  /** `false` = only read (the `news` service has no comparison log). */
  compare?: boolean
}): NightCall {
  const failure = onceLogger(args.log)
  const comparison = new CallComparison(args.log)
  return {
    async load() {
      try {
        const [row, latest] = await Promise.all([args.port.readRow(), args.port.latestGame()])
        failure.ok()
        return { row, latest }
      } catch (err: unknown) {
        failure.fail(
          `night call: could not read the call state (${safeReason(err)}); using the clock rule`,
        )
        return null
      }
    },
    observe(inputs, now) {
      if (args.compare === false) return
      try {
        comparison.observe(inputs, now)
      } catch (err: unknown) {
        failure.fail(`night call: comparison failed (${safeReason(err)})`)
      }
    },
  }
}

/**
 * The news desk's list of ended nights. Not `on`: exactly the clock rule, nothing is read. `on`: the
 * call rule decides (`isNightOver`, the card's rule), with a 30-minute cut-off in the query.
 */
export function createEndedNightsLister(args: {
  mode: NightCallMode
  call: Pick<NightCall, 'load'>
  list: (a: { now: Date; since: Date; call?: NightCallInputs }) => Promise<string[]>
}): (a: { now: Date; since: Date }) => Promise<string[]> {
  return async ({ now, since }) => {
    if (args.mode !== 'on') return args.list({ now, since })
    const inputs = (await args.call.load()) ?? { row: null, latest: null }
    return args.list({ now, since, call: inputs })
  }
}

// ── The comparison log ──────────────────────────────────────────────────────────────────────────

const CLOCK_TIME = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'America/Edmonton',
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23',
})

interface Tracked {
  matchId: number
  night: string
  endedAt: Date
  /** The clock rule says "over" at this time (fixed: the end of the game plus the quiet time). */
  clockOverAt: Date
  /** The call rule first said "over" at this time (seen by a pass); null until then. */
  callOverAt: Date | null
  /** First seen long after the game ended (a restart): the call rule's time is unknown. */
  blind: boolean
  /** The state of the call reading at the last pass, and at the moment the call rule said over. */
  state: NightCallState
  overState: NightCallState | null
  written: boolean
}

/**
 * Follows the latest game. One line per last game, written when both rules have said "over", or when
 * a later game starts a new clock (then each rule that said "over" before that game ended is marked
 * "early"). When the first line was already written and a later game of the same night then follows,
 * one more line says which rule was early. The call rule's time is the pass that first saw it say
 * "over" (a pass runs about once a minute); the clock rule's time is exact.
 */
export class CallComparison {
  private cur: Tracked | null = null
  private readonly log: (message: string) => void

  constructor(log: (message: string) => void) {
    this.log = log
  }

  observe(inputs: NightCallInputs | null, now: Date): void {
    const latest = inputs?.latest ?? null
    if (latest === null) return
    if (this.cur !== null && this.cur.matchId !== latest.matchId) {
      this.close(this.cur, latest)
      this.cur = null
    }
    const end = latest.endedAt
    this.cur ??= {
      matchId: latest.matchId,
      night: latest.night,
      endedAt: end,
      clockOverAt: new Date(end.getTime() + nightQuietMs(end)),
      callOverAt: null,
      blind: now.getTime() - end.getTime() >= NIGHT_CALL_MIN_AFTER_GAME_MS,
      state: 'unknown',
      overState: null,
      written: false,
    }
    const t = this.cur
    const reading = nightCallReadingFor(inputs, latest.night, end, now)
    t.state = reading?.state ?? 'unknown'
    if (t.callOverAt === null && !t.blind && isNightOver(end, now, reading)) {
      t.callOverAt = now
      t.overState = t.state
    }
    if (
      !t.written &&
      now.getTime() >= t.clockOverAt.getTime() &&
      (t.callOverAt !== null || t.blind)
    ) {
      t.written = true
      this.log(
        `night call: night ${t.night}, game ${String(t.matchId)}, state ${t.overState ?? t.state}: ` +
          `clock rule ${rule(t.clockOverAt, false)}, call rule ${t.blind ? 'not tracked (service started late)' : rule(t.callOverAt, false)}`,
      )
    }
  }

  /** A later game started a new clock. */
  private close(t: Tracked, next: LatestGame): void {
    const sameNight = t.night === next.night
    const before = (d: Date | null): boolean =>
      sameNight && d !== null && d.getTime() < next.endedAt.getTime()
    const clockEarly = before(t.clockOverAt)
    const callEarly = !t.blind && before(t.callOverAt)
    const head = `night call: night ${t.night}, game ${String(t.matchId)}`
    if (!t.written) {
      const clockOver =
        clockEarly || (!sameNight && t.clockOverAt.getTime() <= next.endedAt.getTime())
      const callOver = !t.blind && (callEarly || (!sameNight && t.callOverAt !== null))
      this.log(
        `${head}, state ${t.overState ?? t.state}: ` +
          `clock rule ${rule(clockOver ? t.clockOverAt : null, clockEarly)}, ` +
          `call rule ${t.blind ? 'not tracked (service started late)' : rule(callOver ? t.callOverAt : null, callEarly)}; ` +
          `a later game (${String(next.matchId)}) started a new clock`,
      )
      return
    }
    if (clockEarly || callEarly) {
      const who = [clockEarly ? 'clock rule' : null, callEarly ? 'call rule' : null].filter(
        (w) => w !== null,
      )
      this.log(`${head}: a later game (${String(next.matchId)}) followed; early: ${who.join(', ')}`)
    }
  }
}

function rule(overAt: Date | null, early: boolean): string {
  if (overAt === null) return 'not yet'
  return `over at ${CLOCK_TIME.format(overAt)}${early ? ' (early)' : ''}`
}
