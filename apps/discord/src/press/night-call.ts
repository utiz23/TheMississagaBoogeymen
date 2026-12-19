import {
  NIGHT_QUIET_DAY_MS,
  NIGHT_QUIET_LATE_MS,
  nightQuietMs,
  type NightCallState,
} from '@eanhl/db/news'
import type { LatestGame, NightCallRow } from '@eanhl/db/queries'
import { onceLogger, safeReason } from '../night-call.ts'
import type { BenchPort, CallWindow } from './bench.ts'

/**
 * The call check, the `press` side (task night-call-check). `press` already follows the voice calls in
 * memory (`VoiceTracker`). About once a minute, while the night may still end, it works out ONE state
 * for the latest game and writes it to the single row of `discord_night_call`:
 *   in_call  2 or more of the game's linked players are in one channel now
 *   left     they were together at the game's end or later, and now at most 1 is
 *   unknown  the call was not used, fewer than 2 linked players, or the voice state is not available
 * Privacy: the row holds the match id, the state, since when and when it was refreshed. No name, user
 * id, channel id or head count reaches the database or a log line; the voice history stays in memory.
 * Runs only while NIGHT_CALL_CHECK is `log` or `on` (press-main); with `off` this file is not loaded.
 */

/** `press` writes at most once a minute. */
export const CALL_WRITE_GAP_MS = 55_000
/** How often the loop looks. */
export const CALL_LOOP_MS = 60_000
/** The linked players of a game are read again after this long (an admin may link a Discord id). */
export const CALL_USERS_KEEP_MS = 10 * 60_000

export interface CallPort {
  /** The latest game of the active title (any result). */
  latestGame(): Promise<LatestGame | null>
  /** The Discord user ids of the game's linked human players. Used in memory only. */
  userIds(matchId: number): Promise<string[]>
  readRow(): Promise<NightCallRow | null>
  write(args: { matchId: number; state: NightCallState; since: Date; at: Date }): Promise<void>
}

export interface CallState {
  state: NightCallState
  since: Date
}

/**
 * Pure: the state from what the voice memory says.
 *  - fewer than 2 linked players: unknown;
 *  - together now: in_call;
 *  - together at the game's end or later, and not now: left, since that stretch ended;
 *  - never together, and the memory is complete from the game's end: unknown (the call was not used);
 *  - a press restart (the memory began after the game's end) with nobody together now: the stored row
 *    for the SAME game decides: in_call = left since now; left = keep its since; else unknown.
 */
export function classifyCall(args: {
  window: CallWindow
  linked: number
  /** The stored row, only when it is for this game (the caller checks the match id). */
  sameGameRow: { state: NightCallState; since: Date } | null
  now: Date
}): CallState {
  const { window, now } = args
  if (args.linked < 2) return { state: 'unknown', since: now }
  if (window.togetherNow) return { state: 'in_call', since: window.stretchStart ?? now }
  if (window.lastTogetherEnd !== null) return { state: 'left', since: window.lastTogetherEnd }
  if (window.partial && args.sameGameRow !== null) {
    if (args.sameGameRow.state === 'in_call') return { state: 'left', since: now }
    if (args.sameGameRow.state === 'left') return { state: 'left', since: args.sameGameRow.since }
  }
  return { state: 'unknown', since: now }
}

export type CallTick = 'idle' | 'down' | 'wait' | 'wrote' | 'failed'

export interface CallTickerDeps {
  port: CallPort
  /** The bench port of the process (the voice memory); undefined = no voice data at all. */
  bench: () => BenchPort | undefined
  log: (message: string) => void
  now: () => Date
}

export class NightCallTicker {
  private lastWriteAt = 0
  private users: { matchId: number; ids: ReadonlySet<string>; at: number } | null = null
  private readonly deps: CallTickerDeps
  private readonly failure: ReturnType<typeof onceLogger>

  constructor(deps: CallTickerDeps) {
    this.deps = deps
    this.failure = onceLogger(deps.log)
  }

  /** One look. Never throws. */
  async tick(): Promise<CallTick> {
    const now = this.deps.now()
    try {
      const game = await this.deps.port.latestGame()
      if (game === null) return 'idle'
      // Only from the 19:00 rule on (the clock rule says 60 min), and only while a night may still end.
      const elapsed = now.getTime() - game.endedAt.getTime()
      if (nightQuietMs(game.endedAt) !== NIGHT_QUIET_LATE_MS || elapsed >= NIGHT_QUIET_DAY_MS) {
        return 'idle'
      }
      if (now.getTime() - this.lastWriteAt < CALL_WRITE_GAP_MS) return 'wait'
      const users = await this.linked(game.matchId, now)
      // No voice data, or the gateway connection is down: write nothing. The row goes stale and
      // counts as unknown, never a state that may be wrong.
      const window = this.deps.bench()?.callWindow?.(users, game.endedAt, now) ?? null
      if (window === null) return 'down'
      let sameGameRow: CallTickerRow | null = null
      const needsRow =
        users.size >= 2 && window.partial && !window.togetherNow && window.lastTogetherEnd === null
      if (needsRow) {
        const row = await this.deps.port.readRow()
        if (row !== null && row.matchId === game.matchId) sameGameRow = row
      }
      const result = classifyCall({ window, linked: users.size, sameGameRow, now })
      await this.deps.port.write({
        matchId: game.matchId,
        state: result.state,
        since: result.since,
        at: now,
      })
      this.lastWriteAt = now.getTime()
      this.failure.ok()
      return 'wrote'
    } catch (err: unknown) {
      this.failure.fail(`[press] night call: not updated (${safeReason(err)}); counts as unknown`)
      return 'failed'
    }
  }

  private async linked(matchId: number, now: Date): Promise<ReadonlySet<string>> {
    const kept = this.users
    if (kept !== null && kept.matchId === matchId && now.getTime() - kept.at < CALL_USERS_KEEP_MS) {
      return kept.ids
    }
    const ids = new Set(await this.deps.port.userIds(matchId))
    this.users = { matchId, ids, at: now.getTime() }
    return ids
  }
}

type CallTickerRow = { state: NightCallState; since: Date }

/**
 * The loop of the press process: a non-overlapping async wait, like the pass. Started by press-main
 * only while the switch is `log` or `on`. The database port and the voice memory are loaded here, so
 * with `off` nothing of this is imported.
 */
export async function startNightCallLoop(log: (message: string) => void): Promise<void> {
  const { dbCallPort } = await import('./night-call-db.ts')
  const { processBenchPort } = await import('./bench.ts')
  const ticker = new NightCallTicker({
    port: dbCallPort,
    bench: processBenchPort,
    log,
    now: () => new Date(),
  })
  const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms))
  void (async () => {
    for (;;) {
      await ticker.tick()
      await sleep(CALL_LOOP_MS)
    }
  })()
}
