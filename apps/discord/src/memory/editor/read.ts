// Story editor, the reader (spec 5.1): the #chel main-channel messages after the stored cursor,
// oldest first, with the author's kind, the reply target, readable mentions and the embeds' text.
// Read only: it never posts. The editor's own posts come back with `own: true` (context only).
import type { AuthorKind, ChelMessage, ReporterId } from '@eanhl/db/news'
import { messageFromRaw } from '../../press/replies-raw.ts'

export interface ReadDeps {
  /** GET with Barlow's token, base https://discord.com/api/v10. */
  fetchJson(path: string): Promise<unknown>
  memberByDiscordId: ReadonlyMap<string, number>
  botIds: {
    reporters: ReadonlyMap<string, ReporterId>
    /** Front-office bot user id → character name (ray, bunk, hal, dot, sully). */
    fo: ReadonlyMap<string, string>
    /** Other known bots (Sped Bot). */
    others: ReadonlySet<string>
  }
  /** Discord message ids of the editor's own posts (`news_story_drafts.posted_message_id`). */
  ownMessageIds: ReadonlySet<string>
  /**
   * The texts of the editor's posted drafts (`ownTextKey`). A reporter or front-office bot message
   * with one of these texts is own too: the save of its message id may have failed.
   */
  ownTexts?: ReadonlySet<string>
}

/** A post's text as the own-post check compares it: trimmed, runs of spaces as one. */
export function ownTextKey(text: string): string {
  return text.trim().replace(/\s+/g, ' ')
}

/** Discord gives at most 100 messages a request. */
export const PAGE_SIZE = 100

/** Message types with text a person or a bot wrote: default, reply, slash-command and app-command results. */
const TEXT_TYPES = new Set([0, 19, 20, 23])

/** Discord's epoch (2015-01-01) in ms: a snowflake holds its time in the bits above 22. */
const DISCORD_EPOCH = 1_420_070_400_000n

type Raw = Record<string, unknown>

const obj = (v: unknown): Raw | null =>
  typeof v === 'object' && v !== null && !Array.isArray(v) ? (v as Raw) : null
const str = (v: unknown): string | null => (typeof v === 'string' ? v : null)

function snowflake(id: string): bigint | null {
  return /^\d{1,20}$/.test(id) ? BigInt(id) : null
}

function bySnowflake(a: string, b: string): number {
  const x = BigInt(a)
  const y = BigInt(b)
  return x < y ? -1 : x > y ? 1 : 0
}

function timeOf(raw: Raw, id: string): Date {
  const ts = str(raw['timestamp'])
  const parsed = ts === null ? NaN : Date.parse(ts)
  if (Number.isFinite(parsed)) return new Date(parsed)
  return new Date(Number((BigInt(id) >> 22n) + DISCORD_EPOCH))
}

/** The embeds' titles, descriptions and fields ("name: value"), one per line. */
function embedText(embeds: unknown): string[] {
  if (!Array.isArray(embeds)) return []
  const out: string[] = []
  for (const e of embeds) {
    const o = obj(e)
    if (o === null) continue
    const author = str(obj(o['author'])?.['name'])
    if (author !== null && author.trim() !== '') out.push(author)
    for (const k of ['title', 'description']) {
      const t = str(o[k])
      if (t !== null && t.trim() !== '') out.push(t)
    }
    const fields = o['fields']
    if (Array.isArray(fields)) {
      for (const f of fields) {
        const name = str(obj(f)?.['name'])?.trim() ?? ''
        const value = str(obj(f)?.['value'])?.trim() ?? ''
        if (name !== '' || value !== '') out.push(name === '' ? value : `${name}: ${value}`)
      }
    }
    const footer = str(obj(o['footer'])?.['text'])
    if (footer !== null && footer.trim() !== '') out.push(footer)
  }
  return out
}

/**
 * Raw mentions become readable labels and never a ping form: `<@id>` → `@[player 7]`,
 * `@[reporter gord]`, `@[fo ray]` or `@[someone]`; `<@&id>` → `@[a role]`.
 */
function readableMentions(text: string, deps: ReadDeps): string {
  return text.replace(/<@&\d+>/g, '@[a role]').replace(/<@!?(\d+)>/g, (_m, id: string) => {
    const player = deps.memberByDiscordId.get(id)
    if (player !== undefined) return `@[player ${String(player)}]`
    const reporter = deps.botIds.reporters.get(id)
    if (reporter !== undefined) return `@[reporter ${reporter}]`
    const fo = deps.botIds.fo.get(id)
    if (fo !== undefined) return `@[fo ${fo}]`
    return '@[someone]'
  })
}

/** One raw message as a ChelMessage, or null when it has no usable text (system message, image only). */
function toChel(data: unknown, deps: ReadDeps): ChelMessage | null {
  const raw = obj(data)
  if (raw === null) return null
  const type = raw['type']
  if (typeof type !== 'number' || !TEXT_TYPES.has(type)) return null
  const input = messageFromRaw(raw, () => false)
  const id = input?.messageId
  if (input === null || id === undefined || snowflake(id) === null) return null
  const text = readableMentions(
    [input.text, ...embedText(raw['embeds'])].filter((t) => t.trim() !== '').join('\n'),
    deps,
  ).trim()
  if (text === '') return null

  const uid = input.userId
  let authorKind: AuthorKind = 'other'
  let playerId: number | null = null
  let reporter: ReporterId | null = null
  let fo: string | null = null
  const rep = deps.botIds.reporters.get(uid)
  const foName = deps.botIds.fo.get(uid)
  const member = deps.memberByDiscordId.get(uid)
  if (rep !== undefined) {
    authorKind = 'reporter'
    reporter = rep
  } else if (foName !== undefined) {
    authorKind = 'fo'
    fo = foName
  } else if (member !== undefined && !input.userIsBot) {
    authorKind = 'member'
    playerId = member
  } else if (input.userIsBot || deps.botIds.others.has(uid)) {
    authorKind = 'other_bot'
  }

  // the reply target: from the reference, also for slash-command results that carry one
  const replyToId =
    input.reference?.messageId ?? str(obj(raw['message_reference'])?.['message_id']) ?? null
  return {
    id,
    at: timeOf(raw, id),
    authorKind,
    playerId,
    reporter,
    fo,
    text,
    replyToId: type === 19 || type === 20 || type === 23 ? replyToId : null,
    own:
      deps.ownMessageIds.has(id) ||
      ((authorKind === 'reporter' || authorKind === 'fo') &&
        (deps.ownTexts?.has(ownTextKey(input.text)) ?? false)),
  }
}

/** A page's ids (all of them, also of skipped messages) and its usable messages. */
function readPage(page: unknown, deps: ReadDeps): { ids: string[]; messages: ChelMessage[] } {
  if (!Array.isArray(page)) return { ids: [], messages: [] }
  const ids: string[] = []
  const messages: ChelMessage[] = []
  for (const m of page) {
    const id = str(obj(m)?.['id'])
    if (id === null || snowflake(id) === null) continue
    ids.push(id)
    const chel = toChel(m, deps)
    if (chel !== null) messages.push(chel)
  }
  ids.sort(bySnowflake)
  messages.sort((a, b) => bySnowflake(a.id, b.id))
  return { ids, messages }
}

/**
 * The messages after `afterId`, oldest first, at most `max`. Pages of 100 (`?after=<id>&limit=100`)
 * until a short page or `max`. No cursor (first run): the last 100 only (`?limit=100`), the newest
 * `max` of them when `max` is smaller. `lastId` is the new cursor: the last message read (skipped
 * system messages included), or `afterId` when nothing is new. A failed request throws: the caller
 * keeps the old cursor and tries again on the next pass.
 */
export async function readChelSince(
  deps: ReadDeps,
  channelId: string,
  afterId: string | null,
  max: number,
): Promise<{ messages: ChelMessage[]; lastId: string | null }> {
  const base = `/channels/${channelId}/messages`
  if (max <= 0) return { messages: [], lastId: afterId }

  // a cursor that is no snowflake is read as no cursor
  if (afterId === null || snowflake(afterId) === null) {
    const { ids, messages } = readPage(
      await deps.fetchJson(`${base}?limit=${String(PAGE_SIZE)}`),
      deps,
    )
    return { messages: messages.slice(-max), lastId: ids.at(-1) ?? null }
  }

  const out: ChelMessage[] = []
  let cursor = afterId
  // a hard stop on pages, in case Discord ever gives the same page again
  const maxPages = Math.ceil(max / PAGE_SIZE) + 50
  for (let p = 0; p < maxPages; p++) {
    const { ids, messages } = readPage(
      await deps.fetchJson(`${base}?after=${cursor}&limit=${String(PAGE_SIZE)}`),
      deps,
    )
    const fresh = messages.filter((m) => bySnowflake(m.id, cursor) > 0)
    for (const m of fresh) {
      out.push(m)
      if (out.length >= max) return { messages: out, lastId: m.id }
    }
    const last = ids.at(-1)
    if (last === undefined || bySnowflake(last, cursor) <= 0) break
    cursor = last
    if (ids.length < PAGE_SIZE) break
  }
  return { messages: out, lastId: cursor }
}
