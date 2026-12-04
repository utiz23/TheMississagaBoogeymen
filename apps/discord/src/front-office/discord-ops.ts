import {
  editBotMessage,
  sendBotMessage,
  startThread,
  triggerTyping,
  type BotMessage,
} from '../bot-rest.ts'
import { joinThreadWithRetry } from '../press/thread-join.ts'
import type { FoBotId, FoConfig } from './config.ts'

/**
 * The service's Discord side over REST, one token per bot. Messages go out by REST; the clients
 * only receive. Every post, edit and thread start is checked against ONE channel (design: trial
 * posts only in the test channel): the target must be the configured channel, or a thread whose
 * parent is that channel. A target that cannot be proven fails closed with an error that names no
 * token. Nothing here talks to Discord until a method is called.
 */

const API = 'https://discord.com/api/v10'

export interface FoDiscordOps {
  /** Post one message as a bot; returns its id. */
  send(bot: FoBotId, channelId: string, msg: BotMessage): Promise<string>
  /** Edit one of the bot's own messages. */
  edit(bot: FoBotId, channelId: string, messageId: string, msg: Partial<BotMessage>): Promise<void>
  /** Start a thread on a message in the configured channel; returns the thread id. */
  thread(bot: FoBotId, channelId: string, messageId: string, name: string): Promise<string>
  /** The bot joins a thread (a 429 is retried, bounded). */
  join(bot: FoBotId, threadId: string): Promise<void>
  /**
   * FIX-G: show "<bot> is typing…" (about 10 s per call). Same channel lock as a post. Never
   * throws: a refused target or a failed call is a courtesy that is dropped. Absent in a fake.
   */
  typing?(bot: FoBotId, channelId: string): Promise<void>
}

/** Thrown before anything is sent when the target is not the front office channel or a thread in it. */
export class FoTargetError extends Error {
  constructor() {
    super('front office: the target is not the configured channel or a thread in it')
    this.name = 'FoTargetError'
  }
}

/** The parent channel id of a channel (a thread's parent), or null; throws on a read error. */
export type ParentOf = (channelId: string) => Promise<string | null>

/** Reads a channel's `parent_id` over REST with one bot's token. The error names the status only. */
export function restParentOf(token: string, fetchImpl: typeof fetch = fetch): ParentOf {
  return async (channelId) => {
    let res: Response
    try {
      res = await fetchImpl(`${API}/channels/${encodeURIComponent(channelId)}`, {
        headers: { Authorization: `Bot ${token}` },
        signal: AbortSignal.timeout(15_000),
      })
    } catch (err: unknown) {
      throw new Error(`Discord bot request failed (${err instanceof Error ? err.name : 'Error'})`)
    }
    if (!res.ok) throw new Error(`Discord bot HTTP ${String(res.status)}`)
    const json = (await res.json().catch(() => null)) as { parent_id?: unknown } | null
    return typeof json?.parent_id === 'string' ? json.parent_id : null
  }
}

/**
 * The target check: the configured channel passes at once; a thread passes when its parent is the
 * configured channel (read once, then remembered). Anything else, and any read error, throws
 * `FoTargetError`.
 */
export function createTargetCheck(
  channelId: string,
  parentOf: ParentOf,
): { check(target: string): Promise<void>; remember(threadId: string): void } {
  const known = new Set<string>([channelId])
  return {
    async check(target) {
      if (known.has(target)) return
      let parent: string | null
      try {
        parent = await parentOf(target)
      } catch {
        throw new FoTargetError()
      }
      if (parent !== channelId) throw new FoTargetError()
      known.add(target)
    },
    /** A thread this process just started under the configured channel: no read is needed. */
    remember(threadId) {
      known.add(threadId)
    },
  }
}

export interface RestOpsOptions {
  fetchImpl?: typeof fetch
  parentOf?: ParentOf
  sleep?: (ms: number) => Promise<void>
}

/** The real ops. In tests pass `fetchImpl` (and `parentOf`) so nothing reaches Discord. */
export function restFoDiscordOps(
  config: FoConfig,
  log: (m: string) => void,
  opts: RestOpsOptions = {},
): FoDiscordOps {
  const fetchImpl = opts.fetchImpl ?? fetch
  const targets = createTargetCheck(
    config.channelId,
    opts.parentOf ?? restParentOf(config.tokens.ray, fetchImpl),
  )
  return {
    send: async (bot, channelId, msg) => {
      await targets.check(channelId)
      return sendBotMessage(config.tokens[bot], channelId, msg, fetchImpl)
    },
    edit: async (bot, channelId, messageId, msg) => {
      await targets.check(channelId)
      return editBotMessage(config.tokens[bot], channelId, messageId, msg, fetchImpl)
    },
    thread: async (bot, channelId, messageId, name) => {
      // A thread starts only on a message of the configured channel itself.
      if (channelId !== config.channelId) throw new FoTargetError()
      const id = await startThread(config.tokens[bot], channelId, messageId, name, fetchImpl)
      targets.remember(id)
      return id
    },
    typing: async (bot, channelId) => {
      try {
        await targets.check(channelId)
      } catch {
        return
      }
      await triggerTyping(config.tokens[bot], channelId, fetchImpl, (m) => {
        log(m.replace('[typing]', '[frontoffice] typing'))
      })
    },
    join: (bot, threadId) =>
      joinThreadWithRetry({
        token: config.tokens[bot],
        threadId,
        fetchImpl,
        ...(opts.sleep === undefined ? {} : { sleep: opts.sleep }),
        log: (m) => {
          log(m.replace('[press]', '[frontoffice]'))
        },
      }),
  }
}
