import {
  DiscordHttpError,
  JOIN_RETRY,
  JOIN_SPACING_MS,
  RECHECK_MS,
  joinThreadWithRetry,
  listActiveThreads,
} from '../press/thread-join.ts'

/**
 * Talk threads. Ray starts the public thread "Contract talks: <gamertag>" under the front office
 * channel, so Ray is a member and his client receives its messages. After a restart, and every
 * five minutes, Ray joins any active thread of the channel he is not in (a failed join, a thread
 * that was opened while the service was down). Joins are spaced and a 429 is retried with a bound
 * (the press pattern). Nothing here reads message text.
 */

export { DiscordHttpError, JOIN_RETRY, JOIN_SPACING_MS, RECHECK_MS }

/** The thread name of a talk (Discord allows 100 characters). */
export function foThreadName(gamertag: string): string {
  return `Contract talks: ${gamertag.trim()}`.slice(0, 100)
}

const reason = (err: unknown): string => (err instanceof Error ? err.message : String(err))
const defaultSleep = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms))

export interface WatchArgs {
  /** Ray's token. */
  token: string
  guildId: string
  channelId: string
  log: (m: string) => void
  fetchImpl?: typeof fetch
  sleep?: (ms: number) => Promise<void>
  spacingMs?: number
  /** Thread ids Ray is known to be in. Shared between passes so a join is not repeated. */
  joined?: Set<string>
  /** The log prefix of the count line ("" at start-up, "recheck: " later). */
  tag?: string
}

/**
 * Ray joins every active thread under the front office channel that he is not known to be in.
 * Never throws; ends with one count line (silent on a re-check with nothing to join). Returns how
 * many open threads Ray is in.
 */
export async function joinOpenFoThreads(args: WatchArgs): Promise<number> {
  const { token, guildId, channelId, log, fetchImpl = fetch } = args
  const { sleep = defaultSleep, spacingMs = JOIN_SPACING_MS, joined = new Set<string>() } = args
  const tag = args.tag ?? ''
  let ids: string[]
  try {
    ids = await listActiveThreads(token, guildId, channelId, fetchImpl)
  } catch (err: unknown) {
    log(`[frontoffice] thread join: ${tag}open threads not listed (${reason(err)})`)
    return 0
  }
  for (const id of [...joined]) if (!ids.includes(id)) joined.delete(id)
  const todo = ids.filter((id) => !joined.has(id))
  if (tag !== '' && todo.length === 0) return joined.size
  let failed = 0
  for (const [n, id] of todo.entries()) {
    if (n > 0) await sleep(spacingMs)
    try {
      await joinThreadWithRetry({
        token,
        threadId: id,
        fetchImpl,
        sleep,
        log: (m) => {
          log(m.replace('[press]', '[frontoffice]'))
        },
      })
      joined.add(id)
    } catch (err: unknown) {
      failed++
      log(`[frontoffice] thread join: thread ${id}: failed (${reason(err)})`)
    }
  }
  log(
    `[frontoffice] thread join: ${tag}Ray is in ${String(joined.size)} of ${String(ids.length)} open threads` +
      (failed > 0
        ? ` (${String(failed)} failed after retries, next check in ${String(RECHECK_MS / 60_000)} min)`
        : ''),
  )
  return joined.size
}

/**
 * Start-up join, then a re-check every `intervalMs` (default 5 min). A non-overlapping loop (await,
 * not setInterval). Returns a stop function. A pass never throws.
 */
export function watchFoThreads(args: WatchArgs & { intervalMs?: number }): () => void {
  const { intervalMs = RECHECK_MS, sleep = defaultSleep, ...rest } = args
  const joined = args.joined ?? new Set<string>()
  const state = { stopped: false }
  void (async () => {
    await joinOpenFoThreads({ ...rest, sleep, joined })
    for (;;) {
      await sleep(intervalMs)
      if (state.stopped) return
      await joinOpenFoThreads({ ...rest, sleep, joined, tag: 'recheck: ' })
    }
  })()
  return () => {
    state.stopped = true
  }
}
