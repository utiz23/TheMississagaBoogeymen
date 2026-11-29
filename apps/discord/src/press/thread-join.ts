import type { ReporterId } from '@eanhl/db/news'
import type { PressDiscordOps } from './pass.ts'

/**
 * Wade Barlow in the press threads (T4, "typed answers did not work live").
 * Barlow's client is the only one with the message intents, but the reporter
 * who asks starts the thread. Barlow joins every press thread: right after a
 * reporter starts it (`withBarlowJoin`), and at start-up every active thread
 * under the press channel (`joinOpenThreads`). A join is idempotent (204 when
 * already a member). A failed join is logged and never stops the thread, the
 * question or the start-up.
 *
 * Discord docs (threads.mdx): an app gets thread events for public threads it
 * can see without joining, but discord.js drops a message whose thread is not
 * in its channel cache. A member always gets the thread (THREAD_CREATE on the
 * join, and in GUILD_CREATE after a restart). The message router also reads
 * the raw gateway event (gateway.ts `attachMessages`), so it never depends on
 * that cache.
 */

const API = 'https://discord.com/api/v10'

const reason = (err: unknown): string => (err instanceof Error ? err.message : String(err))

/** Errors name the HTTP status or error kind only, never the token. */
async function call(
  token: string,
  method: 'GET' | 'PUT',
  path: string,
  fetchImpl: typeof fetch,
): Promise<Response> {
  try {
    return await fetchImpl(`${API}${path}`, {
      method,
      headers: { Authorization: `Bot ${token}` },
      signal: AbortSignal.timeout(15_000),
    })
  } catch (err: unknown) {
    throw new Error(`Discord bot request failed (${err instanceof Error ? err.name : 'Error'})`)
  }
}

/** An HTTP error from Discord. The message names the status only. */
export class DiscordHttpError extends Error {
  readonly status: number
  /** Discord's `retry_after` on a 429, in ms (undefined when absent). */
  readonly retryAfterMs: number | undefined
  constructor(status: number, retryAfterMs?: number) {
    super(`Discord bot HTTP ${String(status)}`)
    this.name = 'DiscordHttpError'
    this.status = status
    this.retryAfterMs = retryAfterMs
  }
}

/** Discord's wait on a 429: the JSON `retry_after` (seconds), else the `Retry-After` header. */
async function retryAfterMs(res: Response): Promise<number | undefined> {
  const body = (await res.json().catch(() => null)) as { retry_after?: unknown } | null
  const header = res.headers.get('retry-after')
  const secs =
    typeof body?.retry_after === 'number'
      ? body.retry_after
      : header === null
        ? Number.NaN
        : Number(header)
  return Number.isFinite(secs) && secs >= 0 ? Math.ceil(secs * 1000) : undefined
}

/** The bot joins one thread (PUT `/channels/{thread}/thread-members/@me`). */
export async function joinThread(
  token: string,
  threadId: string,
  fetchImpl: typeof fetch = fetch,
): Promise<void> {
  const res = await call(
    token,
    'PUT',
    `/channels/${encodeURIComponent(threadId)}/thread-members/@me`,
    fetchImpl,
  )
  if (res.ok) return
  throw new DiscordHttpError(res.status, res.status === 429 ? await retryAfterMs(res) : undefined)
}

/** Retry limits for one join. Bounded: `maxAttempts` tries, each wait capped. */
export const JOIN_RETRY = { maxAttempts: 4, firstBackoffMs: 2_000, maxWaitMs: 30_000 }
/** Pause between two joins at start-up, so a restart does not burst the route. */
export const JOIN_SPACING_MS = 600
/** How often the open threads are re-checked. */
export const RECHECK_MS = 5 * 60_000

const defaultSleep = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms))

/**
 * One join, retried on HTTP 429 only: wait Discord's `retry_after` (capped), or
 * a doubling backoff when Discord sends none. Any other error throws at once.
 * After `maxAttempts` the last 429 throws.
 */
export async function joinThreadWithRetry(args: {
  token: string
  threadId: string
  fetchImpl?: typeof fetch
  sleep?: (ms: number) => Promise<void>
  log?: (m: string) => void
}): Promise<void> {
  const { token, threadId, fetchImpl = fetch, sleep = defaultSleep, log = () => undefined } = args
  const { maxAttempts, firstBackoffMs, maxWaitMs } = JOIN_RETRY
  for (let attempt = 1; ; attempt++) {
    try {
      await joinThread(token, threadId, fetchImpl)
      return
    } catch (err: unknown) {
      if (!(err instanceof DiscordHttpError) || err.status !== 429 || attempt >= maxAttempts) {
        throw err
      }
      const wait = Math.min(err.retryAfterMs ?? firstBackoffMs * 2 ** (attempt - 1), maxWaitMs)
      log(
        `[press] thread join: thread ${threadId}: rate limited (429), retry ${String(attempt)} of ${String(maxAttempts - 1)} in ${String(wait)} ms`,
      )
      await sleep(wait)
    }
  }
}

/** The active threads of the guild whose parent is `channelId`. */
export async function listActiveThreads(
  token: string,
  guildId: string,
  channelId: string,
  fetchImpl: typeof fetch = fetch,
): Promise<string[]> {
  const res = await call(
    token,
    'GET',
    `/guilds/${encodeURIComponent(guildId)}/threads/active`,
    fetchImpl,
  )
  if (!res.ok) throw new Error(`Discord bot HTTP ${String(res.status)}`)
  const json = (await res.json().catch(() => null)) as {
    threads?: { id?: unknown; parent_id?: unknown }[]
  } | null
  return (json?.threads ?? [])
    .filter((t) => t.parent_id === channelId && typeof t.id === 'string')
    .map((t) => t.id as string)
}

interface OpenArgs {
  token: string
  guildId: string
  channelId: string
  log: (m: string) => void
  fetchImpl?: typeof fetch
  sleep?: (ms: number) => Promise<void>
  spacingMs?: number
  /** Thread ids Barlow is known to be in. Shared between passes so a join is not repeated. */
  joined?: Set<string>
  /** The log prefix of the count line ("" at start-up, "recheck: " later). */
  tag?: string
}

/**
 * Barlow joins every active thread under the press channel that he is not
 * known to be in. Joins are spaced and a 429 is retried (`joinThreadWithRetry`).
 * Never throws; ends with one count line. Returns how many open threads
 * Barlow is in.
 */
export async function joinOpenThreads(args: OpenArgs): Promise<number> {
  const { token, guildId, channelId, log, fetchImpl = fetch } = args
  const { sleep = defaultSleep, spacingMs = JOIN_SPACING_MS, joined = new Set<string>() } = args
  const tag = args.tag ?? ''
  let ids: string[]
  try {
    ids = await listActiveThreads(token, guildId, channelId, fetchImpl)
  } catch (err: unknown) {
    log(`[press] thread join: ${tag}open threads not listed (${reason(err)})`)
    return 0
  }
  for (const id of [...joined]) if (!ids.includes(id)) joined.delete(id)
  const todo = ids.filter((id) => !joined.has(id))
  // A later pass with nothing to join stays silent.
  if (tag !== '' && todo.length === 0) return joined.size
  let failed = 0
  for (const [n, id] of todo.entries()) {
    if (n > 0) await sleep(spacingMs)
    try {
      await joinThreadWithRetry({ token, threadId: id, fetchImpl, sleep, log })
      joined.add(id)
    } catch (err: unknown) {
      failed++
      log(`[press] thread join: thread ${id}: failed (${reason(err)})`)
    }
  }
  log(
    `[press] thread join: ${tag}Barlow is in ${String(joined.size)} of ${String(ids.length)} open threads` +
      (failed > 0
        ? ` (${String(failed)} failed after retries, next check in ${String(RECHECK_MS / 60_000)} min)`
        : ''),
  )
  return joined.size
}

/**
 * Start-up join, then a re-check every `intervalMs` (default 5 min) that joins
 * any open thread Barlow is not in (a failed join, a thread whose join failed
 * at creation). A non-overlapping loop (await, not setInterval). Returns a
 * stop function. A pass never throws.
 */
export function watchOpenThreads(args: OpenArgs & { intervalMs?: number }): () => void {
  const { intervalMs = RECHECK_MS, sleep = defaultSleep, ...rest } = args
  const joined = args.joined ?? new Set<string>()
  const state = { stopped: false }
  void (async () => {
    await joinOpenThreads({ ...rest, sleep, joined })
    for (;;) {
      await sleep(intervalMs)
      if (state.stopped) return
      await joinOpenThreads({ ...rest, sleep, joined, tag: 'recheck: ' })
    }
  })()
  return () => {
    state.stopped = true
  }
}

/**
 * The Discord ops with Barlow joining each thread a reporter starts. Barlow's
 * own thread needs no join (the starter is a member). A failed join is logged;
 * the thread id is still returned.
 */
export function withBarlowJoin(
  ops: PressDiscordOps,
  join: (threadId: string) => Promise<void>,
  log: (m: string) => void,
): PressDiscordOps {
  return {
    ...ops,
    thread: async (r: ReporterId, channelId: string, messageId: string, name: string) => {
      const threadId = await ops.thread(r, channelId, messageId, name)
      if (r !== 'barlow') {
        try {
          await join(threadId)
        } catch (err: unknown) {
          log(`[press] thread join: thread ${threadId}: failed (${reason(err)})`)
        }
      }
      return threadId
    },
  }
}
