import { sendBotMessage } from '../bot-rest.ts'
import { WebhookOutcomeUnknownError } from '../webhook.ts'
import { assertNoMention, type AllowedMentions, type ReadyMode } from './ready-text.ts'

/**
 * The Discord side of the ready ping, over REST (one token per bot). It is locked to ONE channel
 * chosen when it is built (the test channel in trial, #chel in live): every call names that channel
 * and nothing else. Every message sends `allowed_mentions`, and in trial a message with a mention in
 * its text is refused before it leaves (a second guard under the text builders).
 *
 * Reactions are read by polling the REST endpoint, not by gateway events: see ready.ts.
 */

const API = 'https://discord.com/api/v10'

export type ReadyBot = 'bunk' | 'ray'

export interface ReadyRest {
  /** Post one message as a bot; returns its id. */
  send(bot: ReadyBot, content: string, allowed: AllowedMentions): Promise<string>
  /** Reply to a message with a PNG attached; returns the id. */
  sendImage(
    bot: ReadyBot,
    content: string,
    allowed: AllowedMentions,
    png: Uint8Array,
    replyTo: string,
  ): Promise<string>
  /** Add the bot's own reaction (a courtesy so players tap, not search). */
  react(bot: ReadyBot, messageId: string, emoji: string): Promise<void>
  /** The user ids that reacted with `emoji` (the bot itself is in the list when it reacted). */
  reactors(bot: ReadyBot, messageId: string, emoji: string): Promise<string[]>
}

const NEVER_SENT = new Set(['ECONNREFUSED', 'ENOTFOUND', 'EAI_AGAIN'])

/** An error that names the status or error kind only (never a token). */
function failed(err: unknown): Error {
  return new Error(`Discord bot request failed (${err instanceof Error ? err.name : 'Error'})`)
}

export function createReadyRest(opts: {
  tokens: Record<ReadyBot, string>
  channelId: string
  mode: ReadyMode
  fetchImpl?: typeof fetch
}): ReadyRest {
  const fetchImpl = opts.fetchImpl ?? fetch
  const channel = encodeURIComponent(opts.channelId)
  const headers = (bot: ReadyBot): Record<string, string> => ({
    Authorization: `Bot ${opts.tokens[bot]}`,
  })
  return {
    async send(bot, content, allowed) {
      assertNoMention(opts.mode, content)
      return sendBotMessage(
        opts.tokens[bot],
        opts.channelId,
        {
          content,
          allowed_mentions: opts.mode === 'trial' ? { parse: [] } : allowed,
        },
        fetchImpl,
      )
    },
    async sendImage(bot, content, allowed, png, replyTo) {
      assertNoMention(opts.mode, content)
      const form = new FormData()
      form.append(
        'payload_json',
        JSON.stringify({
          content,
          allowed_mentions: opts.mode === 'trial' ? { parse: [] } : allowed,
          message_reference: { message_id: replyTo, fail_if_not_exists: false },
          attachments: [{ id: 0, filename: 'lineup.png' }],
        }),
      )
      form.append('files[0]', new Blob([new Uint8Array(png)], { type: 'image/png' }), 'lineup.png')
      let res: Response
      try {
        res = await fetchImpl(`${API}/channels/${channel}/messages`, {
          method: 'POST',
          headers: headers(bot),
          body: form,
          signal: AbortSignal.timeout(30_000),
        })
      } catch (err: unknown) {
        const cause =
          err instanceof Error ? (err.cause as { code?: unknown } | undefined) : undefined
        const code = typeof cause?.code === 'string' ? cause.code : null
        if (code !== null && NEVER_SENT.has(code)) {
          throw new Error(`Discord bot request failed before sending (${code})`)
        }
        throw new WebhookOutcomeUnknownError(
          `Discord bot request outcome unknown (${err instanceof Error ? err.name : 'Error'})`,
        )
      }
      if (!res.ok) throw new Error(`Discord bot HTTP ${String(res.status)}`)
      const json = (await res.json().catch(() => null)) as { id?: unknown } | null
      if (typeof json?.id !== 'string') throw new Error('Discord bot response had no message id')
      return json.id
    },
    async react(bot, messageId, emoji) {
      let res: Response
      try {
        res = await fetchImpl(
          `${API}/channels/${channel}/messages/${encodeURIComponent(messageId)}/reactions/${encodeURIComponent(emoji)}/@me`,
          { method: 'PUT', headers: headers(bot), signal: AbortSignal.timeout(15_000) },
        )
      } catch (err: unknown) {
        throw failed(err)
      }
      if (!res.ok) throw new Error(`Discord bot HTTP ${String(res.status)}`)
    },
    async reactors(bot, messageId, emoji) {
      let res: Response
      try {
        res = await fetchImpl(
          `${API}/channels/${channel}/messages/${encodeURIComponent(messageId)}/reactions/${encodeURIComponent(emoji)}?limit=100`,
          { headers: headers(bot), signal: AbortSignal.timeout(15_000) },
        )
      } catch (err: unknown) {
        throw failed(err)
      }
      // The message was deleted: nobody is in.
      if (res.status === 404) return []
      if (!res.ok) throw new Error(`Discord bot HTTP ${String(res.status)}`)
      const json = (await res.json().catch(() => null)) as unknown
      if (!Array.isArray(json)) return []
      return json.flatMap((u) => {
        const id = (u as { id?: unknown } | null)?.id
        return typeof id === 'string' ? [id] : []
      })
    },
  }
}
