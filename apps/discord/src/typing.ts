import { triggerTyping } from './bot-rest.ts'

/**
 * The "<bot> is typing…" indicator while a bot works on a reply. Discord shows one typing call for
 * about 10 seconds, so a slow model call needs a new call every 8 seconds. Typing is a courtesy:
 * a failure never reaches the caller and never delays the reply (the first call is not awaited).
 */

export const TYPING_EVERY_MS = 8000

export interface TypingSession {
  stop(): void
}

/** Sends typing at once, then every `everyMs`, until `stop()`. Never throws. */
export function startTyping(
  trigger: () => Promise<void>,
  everyMs: number = TYPING_EVERY_MS,
): TypingSession {
  let stopped = false
  const fire = (): void => {
    if (stopped) return
    try {
      trigger().catch(() => undefined)
    } catch {
      // a courtesy: ignored
    }
  }
  fire()
  const timer = setInterval(fire, everyMs)
  timer.unref()
  return {
    stop() {
      stopped = true
      clearInterval(timer)
    },
  }
}

/** A session that starts later, when the handler knows a reply will follow. `stop` is final. */
export function createTypingGate(
  trigger: () => Promise<void>,
  everyMs: number = TYPING_EVERY_MS,
): { start(): void; stop(): void } {
  let session: TypingSession | null = null
  let done = false
  return {
    start() {
      if (session !== null || done) return
      session = startTyping(trigger, everyMs)
    },
    stop() {
      done = true
      session?.stop()
    },
  }
}

/** Runs `fn` with typing on `trigger` until it settles (result or error). */
export async function withTypingVia<T>(
  fn: () => Promise<T>,
  trigger: () => Promise<void>,
  everyMs: number = TYPING_EVERY_MS,
): Promise<T> {
  const session = startTyping(trigger, everyMs)
  try {
    return await fn()
  } finally {
    session.stop()
  }
}

export interface WithTypingOptions {
  token: string
  channelId: string
  everyMs?: number
  fetchImpl?: typeof fetch
  log?: (m: string) => void
}

/** Runs `fn` while one bot shows "typing…" in one channel. */
export function withTyping<T>(fn: () => Promise<T>, opts: WithTypingOptions): Promise<T> {
  return withTypingVia(
    fn,
    () => triggerTyping(opts.token, opts.channelId, opts.fetchImpl, opts.log),
    opts.everyMs ?? TYPING_EVERY_MS,
  )
}

/**
 * A typing scope for a handler that learns only midway which bot and channel will speak: `begin`
 * opens typing (once), `end` stops it for good. `end` is meant for a `finally` block.
 */
export function createTypingScope(everyMs: number = TYPING_EVERY_MS): {
  begin(trigger: () => Promise<void>): void
  end(): void
} {
  let gate: { start(): void; stop(): void } | null = null
  let ended = false
  return {
    begin(trigger) {
      if (gate !== null || ended) return
      gate = createTypingGate(trigger, everyMs)
      gate.start()
    },
    end() {
      ended = true
      gate?.stop()
    },
  }
}
