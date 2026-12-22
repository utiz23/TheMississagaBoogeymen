import { withTypingVia } from '../typing.ts'
import { REPORTERS, REPORTER_IDS, type ReporterId } from '@eanhl/db/news'
import type { ReactionItem } from '@eanhl/db/queries'
import { containsName } from '../news/fact-check.ts'
import { reactionItemText } from '../news/prompts.ts'
import { escapeMarkdown } from '../message.ts'
import type { PressConfig } from './config.ts'
import { abuseTier, gradeInsult, maybeCondemnationWire } from './abuse.ts'
import { OFFLIMITS_LOG, screenMessage } from './hard-lines.ts'
import { typingTrigger, type PressDeps } from './pass.ts'
import { pressRecorder } from './question.ts'
import { recordMessageSignals, relationshipLevel } from './relationships.ts'
import { replyingTo } from './reply-ref.ts'
import { replyStoreOf } from './replies-store.ts'
import { extrasBudgetLeft } from './rules.ts'
import {
  WIRE_REPLY_NIGHT_LIMIT,
  gate,
  inWireChain,
  offReporters,
  replyFactsRequest,
  replyMemory,
  writeWireReply,
} from './wire-replies.ts'

/**
 * Chat-addressed messages (2026-11-28). In the press channel a member sometimes types AT a
 * reporter instead of using Discord Reply: "Talia ur the goat", "sybau gord", a tag of the
 * reporters' role. Such a plain message is handled like a wire Reply to that reporter's latest
 * post in the channel: the same screen (hard lines, insult and praise points), the same
 * writer (`writeWireReply`), the same store claim, the same send as a Discord reply.
 *
 * Addressed = a reporter's first or last name as a word, an @mention of a reporter bot, or a
 * tag of the reporters' role (`config.reportersRoleIds`). A role tag alone goes to the reporter
 * who posted last. A name that is also a plain word (June, Rico, Wade, Dex, Vale, Rink, Quill)
 * counts only when the screen says the message is spoken to that reporter (`addressedTo`).
 *
 * Not every message gets an answer: code drops links, gifs and one-word noise before any model
 * call, and the writer sets `answer: false` when there is nothing to react to.
 *
 * Limits (in memory; nothing is added to the database): at most 1 answer per member per reporter
 * every 10 minutes, at most 6 answers an hour in the channel, none to a post older than
 * `REACTION_MAX_AGE_MS`, none past the Reply path's night limit. The store's one claim per member
 * and post (`news_wire_replies_item_user_uniq`) also holds: a member gets at most one answer per
 * reporter post, whichever path asked. A restart forgets the counters (a restart can allow a
 * few extra answers; never fewer limits than the database ones).
 *
 * The member's text goes to the AI as fenced untrusted data, is never stored and is never logged.
 */

export const ADDRESSED_MEMBER_COOLDOWN_MS = 10 * 60_000
export const ADDRESSED_HOUR_LIMIT = 6
const HOUR_MS = 3_600_000
/** Bot messages of the channel kept per process (ids only), newest first. */
const RECENT_CAP = 100
/** The newest messages read over REST when memory has no post of the reporter. */
const SEED_LIMIT = 50
const SEED_COOLDOWN_MS = 60_000

/** One message in the press channel, as the router passes it. */
export interface AddressedInput {
  userId: string
  /** The member's message: the answer replies to it. */
  messageId: string
  /** Untrusted: goes to the AI fenced, never stored, never logged. */
  text: string
  mentionUserIds: readonly string[]
  mentionRoleIds: readonly string[]
}

const reason = (err: unknown): string => (err instanceof Error ? err.message : String(err))

// ── Who is addressed (code only, no model call) ─────────────────────────────

/** Names that are also plain words: the screen must agree before they count. */
const WEAK_NAMES: ReadonlySet<string> = new Set([
  'june',
  'rico',
  'wade',
  'dex',
  'vale',
  'rink',
  'quill',
])

/** Words of a reporter's name that never count alone ("Father"). */
const SKIP_WORDS: ReadonlySet<string> = new Set(['father'])

interface NameSet {
  strong: string[]
  weak: string[]
}

function namesOf(id: ReporterId): NameSet {
  const out: NameSet = { strong: [], weak: [] }
  for (const w of REPORTERS[id].name.toLowerCase().split(/\s+/)) {
    if (SKIP_WORDS.has(w)) continue
    ;(WEAK_NAMES.has(w) ? out.weak : out.strong).push(w)
  }
  // "Father Rink" in full is a clear address, "Rink" alone is not.
  if (id === 'rink') out.strong.push('father rink')
  return out
}

const NAMES: Readonly<Record<ReporterId, NameSet>> = Object.fromEntries(
  REPORTER_IDS.map((id) => [id, namesOf(id)]),
) as Record<ReporterId, NameSet>

function hasWord(lower: string, word: string): boolean {
  return new RegExp(`(?<![\\p{L}\\p{N}_])${word}(?![\\p{L}\\p{N}_])`, 'u').test(lower)
}

/** The bot user id inside a bot token (its first part is the base64 of the id); null when odd. */
export function botUserIdOfToken(token: string): string | null {
  const first = token.split('.')[0] ?? ''
  if (first === '') return null
  try {
    const id = Buffer.from(first, 'base64').toString('utf8')
    return /^[0-9]{17,20}$/.test(id) ? id : null
  } catch {
    return null
  }
}

/** Who the message may be for. Order of trust: bot mention, strong name, weak name (screen), role tag. */
export interface Candidates {
  /** An @mention of a reporter bot. */
  bot: ReporterId | null
  /** Reporters named by a name that is not an ordinary word, in the order of the desk. */
  strong: ReporterId[]
  /** Reporters named by a name that is also an ordinary word: only with the screen's OK. */
  weak: ReporterId[]
  /** The message tags the reporters' role. */
  roleTag: boolean
  /** The text the model sees: mention ids replaced by names, no links, no custom emoji. */
  text: string
}

const MENTION_RE = /<@[!&]?([0-9]+)>/g
const URL_RE = /https?:\/\/\S+/gi

/** The bot user id of each reporter, read from the tokens (a token without a good head is left out). */
function botIdMap(config: PressConfig): Map<string, ReporterId> {
  const botIds = new Map<string, ReporterId>()
  for (const id of REPORTER_IDS) {
    const bid = botUserIdOfToken(config.tokens[id])
    if (bid !== null) botIds.set(bid, id)
  }
  return botIds
}

/**
 * Finds who a message may be addressed to. Pure. `botRoles` maps a managed bot role (Discord gives
 * each bot its own role; members tag it like the bot) to its reporter: such a tag counts exactly
 * like an @mention of that reporter's bot.
 */
export function findCandidates(
  input: AddressedInput,
  config: PressConfig,
  botRoles: ReadonlyMap<string, ReporterId> = new Map(),
): Candidates {
  const roleIds = new Set(config.reportersRoleIds ?? [])
  const botIds = botIdMap(config)
  let bot: ReporterId | null = null
  for (const uid of input.mentionUserIds) {
    const r = botIds.get(uid)
    if (r !== undefined) {
      bot = r
      break
    }
  }
  if (bot === null) {
    for (const rid of input.mentionRoleIds) {
      const r = botRoles.get(rid)
      if (r !== undefined) {
        bot = r
        break
      }
    }
  }
  const roleTag = input.mentionRoleIds.some((r) => roleIds.has(r))

  // The text for the model: a reporter's mention becomes the first name, a reporters' role tag
  // "the reporters", anything else "someone"; no ids, links or custom emoji.
  const text = input.text
    .replace(MENTION_RE, (whole, id: string) => {
      if (whole.startsWith('<@&')) {
        const owner = botRoles.get(id)
        if (owner !== undefined) return REPORTERS[owner].name.split(' ')[0] ?? 'someone'
        return roleIds.has(id) ? 'the reporters' : 'someone'
      }
      const r = botIds.get(id)
      return r === undefined ? 'someone' : (REPORTERS[r].name.split(' ')[0] ?? 'someone')
    })
    .replace(/<a?:\w+:[0-9]+>/g, '')
    .replace(URL_RE, '')
    .replace(/\s+/g, ' ')
    .trim()

  const lower = text.toLowerCase()
  const strong: ReporterId[] = []
  const weak: ReporterId[] = []
  for (const id of REPORTER_IDS) {
    const n = NAMES[id]
    if (n.strong.some((w) => hasWord(lower, w))) strong.push(id)
    else if (n.weak.some((w) => hasWord(lower, w))) weak.push(id)
  }
  return { bot, strong, weak, roleTag, text }
}

/** Words that never earn an answer alone. */
const NOISE: ReadonlySet<string> = new Set([
  'gg',
  'ggs',
  'wp',
  'lol',
  'lmao',
  'lmfao',
  'haha',
  'hahaha',
  'ok',
  'okay',
  'k',
  'kk',
  'rip',
  'oof',
  'bruh',
  'f',
  'w',
  'l',
  'nice',
])

/**
 * True when nothing is left to react to once the reporter's names, links and noise are dropped
 * (a gif link, "gg", "lol"). Code only: no model call, no cost. `text` is `Candidates.text`.
 */
export function isNoise(text: string, c: Pick<Candidates, 'strong' | 'weak'>): boolean {
  const names = new Set<string>(['the', 'reporters'])
  for (const id of [...c.strong, ...c.weak]) {
    for (const w of NAMES[id].strong.concat(NAMES[id].weak))
      for (const p of w.split(' ')) names.add(p)
  }
  const words = (text.toLowerCase().match(/\p{L}[\p{L}\p{N}']*/gu) ?? []).filter(
    (w) => !names.has(w) && !NOISE.has(w),
  )
  return words.length === 0
}

// ── The channel's latest reporter posts ─────────────────────────────────────

interface ChannelState {
  /** Ids of bot and webhook messages seen in the press channel. */
  seen: Set<string>
  /** Message id -> the reporter whose post it is, or null (not a post of the desk). */
  resolved: Map<string, ReporterId | null>
  /** Member, reporter -> time of the last answer. */
  answers: { at: number; userId: string; reporter: ReporterId }[]
  lastSeedAt: number
  /** Managed bot role id -> its reporter (read once at start). */
  botRoles: Map<string, ReporterId>
}

const states = new WeakMap<PressDeps, ChannelState>()

function stateOf(deps: PressDeps): ChannelState {
  let s = states.get(deps)
  if (s === undefined) {
    s = { seen: new Set(), resolved: new Map(), answers: [], lastSeedAt: 0, botRoles: new Map() }
    states.set(deps, s)
  }
  return s
}

const newestFirst = (a: string, b: string): number => {
  try {
    const x = BigInt(a)
    const y = BigInt(b)
    return x < y ? 1 : x > y ? -1 : 0
  } catch {
    return 0
  }
}

function remember(s: ChannelState, id: string): void {
  s.seen.add(id)
  if (s.seen.size <= RECENT_CAP) return
  const oldest = [...s.seen].sort(newestFirst).slice(RECENT_CAP)
  for (const o of oldest) {
    s.seen.delete(o)
    s.resolved.delete(o)
  }
}

/**
 * The router calls this for every bot or webhook message in the press channel (the reporters'
 * posts among them). Only the id is kept, in memory.
 */
export function noteChannelBotMessage(deps: PressDeps, messageId: string): void {
  remember(stateOf(deps), messageId)
}

/** The newest messages of the channel over REST (bot or webhook authors only); may throw. */
export type FetchRecent = () => Promise<string[]>

const API = 'https://discord.com/api/v10'

/** The default `FetchRecent`: Barlow's token reads the channel. Errors name a status only. */
export function restFetchRecent(config: PressConfig, fetchImpl: typeof fetch = fetch): FetchRecent {
  return async () => {
    const token = config.tokens.barlow
    if (token === '') return []
    const res = await fetchImpl(
      `${API}/channels/${encodeURIComponent(config.channelId)}/messages?limit=${String(SEED_LIMIT)}`,
      { headers: { Authorization: `Bot ${token}` }, signal: AbortSignal.timeout(15_000) },
    )
    if (!res.ok) throw new Error(`Discord HTTP ${String(res.status)}`)
    const rows = (await res.json()) as unknown
    if (!Array.isArray(rows)) return []
    const ids: string[] = []
    for (const r of rows as Record<string, unknown>[]) {
      const author = r['author'] as Record<string, unknown> | undefined
      const isBot = author?.['bot'] === true || typeof r['webhook_id'] === 'string'
      if (isBot && typeof r['id'] === 'string') ids.push(r['id'])
    }
    return ids
  }
}

type Store = NonNullable<ReturnType<typeof replyStoreOf>>

/** The newest post of `reporter` (any reporter when null) among the channel's recent bot messages. */
async function findLatestIn(
  deps: PressDeps,
  config: PressConfig,
  st: Store,
  s: ChannelState,
  reporter: ReporterId | null,
): Promise<ReactionItem | null> {
  for (const id of [...s.seen].sort(newestFirst)) {
    let who = s.resolved.get(id)
    if (who === undefined) {
      const item = await st.findReactionItem(id, config.mode)
      who = item === null ? null : item.reporter
      s.resolved.set(id, who)
    }
    if (who !== null && (reporter === null || who === reporter)) {
      return st.findReactionItem(id, config.mode)
    }
  }
  return null
}

/**
 * The latest post of `reporter` (or of whoever posted last when null). Memory first; when it has
 * none, the channel's newest messages are read over REST once a minute (a restart forgets).
 */
export async function latestPost(
  deps: PressDeps,
  config: PressConfig,
  st: Store,
  reporter: ReporterId | null,
  fetchRecent: FetchRecent,
): Promise<ReactionItem | null> {
  const s = stateOf(deps)
  const found = await findLatestIn(deps, config, st, s, reporter)
  if (found !== null) return found
  const now = deps.now().getTime()
  if (now - s.lastSeedAt < SEED_COOLDOWN_MS) return null
  s.lastSeedAt = now
  try {
    for (const id of await fetchRecent()) remember(s, id)
  } catch (err: unknown) {
    deps.log(`[press] addressed: channel read failed (${reason(err).slice(0, 100)})`)
    return null
  }
  return findLatestIn(deps, config, st, s, reporter)
}

// ── The reporters' managed bot roles ────────────────────────────────────────

/**
 * The reporters' roles from a guild roles list: a role whose `tags.bot_id` is a reporter bot's
 * user id belongs to that reporter. Pure; anything odd in the list is skipped.
 */
export function mapBotRoles(roles: unknown, config: PressConfig): Map<string, ReporterId> {
  const out = new Map<string, ReporterId>()
  if (!Array.isArray(roles)) return out
  const botIds = botIdMap(config)
  for (const r of roles as unknown[]) {
    if (typeof r !== 'object' || r === null) continue
    const o = r as Record<string, unknown>
    const tags = o['tags']
    const botId =
      typeof tags === 'object' && tags !== null
        ? (tags as Record<string, unknown>)['bot_id']
        : undefined
    const id = o['id']
    if (typeof id !== 'string' || typeof botId !== 'string') continue
    const reporter = botIds.get(botId)
    if (reporter !== undefined) out.set(id, reporter)
  }
  return out
}

/** The guild's roles over REST (Barlow's token; one read-only GET); may throw with a status only. */
export type FetchRoles = () => Promise<unknown>

export function restFetchRoles(config: PressConfig, fetchImpl: typeof fetch = fetch): FetchRoles {
  return async () => {
    const token = config.tokens.barlow
    if (!token) return []
    const res = await fetchImpl(`${API}/guilds/${encodeURIComponent(config.guildId)}/roles`, {
      headers: { Authorization: `Bot ${token}` },
      signal: AbortSignal.timeout(15_000),
    })
    if (!res.ok) throw new Error(`Discord HTTP ${String(res.status)}`)
    return (await res.json()) as unknown
  }
}

/**
 * At press start: maps each reporter's managed bot role to that reporter and logs one line with the
 * count. A failed read is logged and the chat path carries on (names and @mentions still work).
 * Never throws. Returns the number of mapped roles.
 */
export async function loadBotRoles(
  deps: PressDeps,
  config: PressConfig,
  log: (m: string) => void,
  fetchRoles: FetchRoles = restFetchRoles(config),
): Promise<number> {
  try {
    const map = mapBotRoles(await fetchRoles(), config)
    stateOf(deps).botRoles = map
    log(`[press] addressed: mapped ${String(map.size)} reporter bot roles`)
    return map.size
  } catch (err: unknown) {
    log(
      `[press] addressed: bot roles read failed (${reason(err).slice(0, 100)}); names and @mentions still work`,
    )
    return 0
  }
}

// ── The handler ─────────────────────────────────────────────────────────────

/** Why the in-memory limits say no right now; null = go on. */
function limited(
  deps: PressDeps,
  userId: string,
  reporter: ReporterId,
  skipMemberCooldown = false,
): string | null {
  const s = stateOf(deps)
  const now = deps.now().getTime()
  s.answers = s.answers.filter((a) => now - a.at < HOUR_MS)
  if (s.answers.length >= ADDRESSED_HOUR_LIMIT) {
    return `the hour limit of ${String(ADDRESSED_HOUR_LIMIT)}`
  }
  if (
    !skipMemberCooldown &&
    s.answers.some(
      (a) =>
        a.userId === userId && a.reporter === reporter && now - a.at < ADDRESSED_MEMBER_COOLDOWN_MS,
    )
  ) {
    return 'this member had an answer from this reporter in the last 10 minutes'
  }
  return null
}

/**
 * A plain message in the press channel (not a Reply). Serialised with the Reply path; never
 * throws (an error is logged as `[press] wire reply: <reason>`). A message that addresses nobody
 * costs nothing and logs nothing; the member's text is never logged.
 */
export function onAddressedMessage(
  deps: PressDeps,
  config: PressConfig,
  input: AddressedInput,
  fetchRecent: FetchRecent = restFetchRecent(config),
): Promise<void> {
  const c = findCandidates(input, config, stateOf(deps).botRoles)
  const named = c.bot !== null || c.strong.length > 0 || c.weak.length > 0 || c.roleTag
  if (!named) return Promise.resolve()
  return inWireChain(deps, () => handleAddressed(deps, config, input, c, fetchRecent))
}

async function handleAddressed(
  deps: PressDeps,
  config: PressConfig,
  input: AddressedInput,
  found: Candidates,
  fetchRecent: FetchRecent,
): Promise<void> {
  let c = found
  const st = replyStoreOf(deps.store)
  if (st === null) return
  const tag = `[press] addressed: message ${input.messageId} user ${input.userId}`
  const skip = (why: string): void => deps.log(`${tag}: no answer (${why})`)

  const me = await st.getPlayerForDiscordUser(input.userId)
  if (me === null) return skip('not a linked team member')
  const member = (await st.listPressRoster()).find((p) => p.playerId === me.playerId)
  if (member === undefined) return skip('not a team member')
  if (member.pressLevel === 'out') return skip('Leave me out')

  if (isNoise(c.text, c)) return skip('nothing to react to')
  if (!extrasBudgetLeft(await st.monthNewsSpendUsd(deps.now()), config.monthlyLimitUsd)) {
    return skip('the extras budget is spent')
  }

  // A switched-off or retired reporter is never addressed. A message that names only such reporters
  // gets no answer, and no other reporter answers in her place; a message that also names a live
  // reporter goes to the live one (she was named too), as if the off name were not there.
  const off = await offReporters(deps)
  const live: Candidates = {
    ...c,
    bot: c.bot !== null && off.includes(c.bot) ? null : c.bot,
    strong: c.strong.filter((r) => !off.includes(r)),
    weak: c.weak.filter((r) => !off.includes(r)),
  }
  const namedAny = c.bot !== null || c.strong.length > 0 || c.weak.length > 0
  const namedLive = live.bot !== null || live.strong.length > 0 || live.weak.length > 0
  if (namedAny && !namedLive) return skip('this reporter is switched off')
  c = live
  // The reporter the screen is told about: the clearest name, else whoever posted last (a role tag).
  const named: ReporterId | null = c.bot ?? c.strong[0] ?? c.weak[0] ?? null
  let asker: ReporterId | null = named
  if (asker === null) {
    asker = (await latestPost(deps, config, st, null, fetchRecent))?.reporter ?? null
    if (asker === null) return skip('no reporter post to answer in the channel')
  }

  // Hard lines, insult and praise points: the same check as a Reply, before any answer. The
  // message goes to the model with mention ids already replaced.
  const screened = await screenMessage(
    deps,
    config,
    c.text,
    asker,
    c.weak.length > 0 && c.bot === null && c.strong.length === 0
      ? { candidates: c.weak }
      : { candidates: [] },
    // Abuse reactions: abuse aimed at a reporter character is graded, never silenced.
    { gradeAbuse: true },
  )
  if (screened.offLimits) return deps.log(`${tag}: ${OFFLIMITS_LOG} (${screened.why})`)

  // Who is addressed: a bot mention, a clear name, a weak name the screen confirms, a role tag.
  let reporter: ReporterId | null = c.bot ?? c.strong[0] ?? null
  if (reporter === null) {
    const said = screened.addressedTo ?? null
    if (said !== null && c.weak.includes(said)) reporter = said
  }
  if (reporter === null && c.roleTag) reporter = asker
  if (reporter === null) return skip('not spoken to a reporter')
  // A role tag whose latest post is a switched-off reporter's: no answer.
  if (off.includes(reporter)) return skip('this reporter is switched off')

  const insult = gradeInsult(deps, member.playerId, screened.insult)
  if (screened.reporter !== null) {
    await recordMessageSignals(deps, {
      playerId: member.playerId,
      reporter: screened.reporter,
      insult,
      praise: screened.praise,
      pressLevel: member.pressLevel,
      where: `addressed message ${input.messageId}`,
    })
  }

  // Only the reporter who was abused answers the abuse (see the Reply path).
  const abuse = screened.reporter === reporter ? abuseTier(insult) : undefined
  if (insult === 'severe' && abuse === undefined)
    return skip('over the line, aimed at another reporter')

  // Over the line is answered even inside the member's 10-minute cooldown with this reporter; the
  // hour and night limits and the one claim per post still hold.
  const limit = limited(deps, input.userId, reporter, abuse === 'severe')
  if (limit !== null) return skip(limit)

  const item = await latestPost(deps, config, st, reporter, fetchRecent)
  if (item === null) return skip('no post of this reporter in the channel')
  const gated = gate(deps, item)
  if (gated !== null) return skip(gated)
  const night = item.night!
  if ((await st.countWireRepliesTonight(night)) >= WIRE_REPLY_NIGHT_LIMIT) {
    return skip(`the night limit of ${String(WIRE_REPLY_NIGHT_LIMIT)}`)
  }

  // The member speaks now, about the night so far: the night sheet, whatever the latest post was about.
  const ask = replyFactsRequest('addressed', item, night)
  const res = await deps.fetchFacts(ask.kind, ask.key)
  if (res.forbiddenNames.some((n) => containsName(member.name, n))) return skip('Leave me out')
  if (res.forbiddenNames.some((n) => containsName(c.text, n))) {
    return skip('the message names a person the desk may not name')
  }

  const pressLevel = member.pressLevel === 'easy' ? 'easy' : 'full'
  const memory = await replyMemory(deps, {
    abuse,
    res,
    reporter,
    playerId: member.playerId,
    tag,
  })
  // FIX-G: "<reporter> is typing…" while the reply is written.
  const text = await withTypingVia(
    async () =>
      writeWireReply(
        deps.call,
        {
          facts: res.facts,
          forbiddenNames: res.forbiddenNames,
          reporter,
          post: reactionItemText(item),
          member: { name: member.name, pressLevel },
          reply: c.text,
          kind: 'addressed',
          relationship: await relationshipLevel(deps, member.playerId, reporter, member.pressLevel),
          ...(abuse === undefined ? {} : { abuse }),
          ...(memory === null ? {} : { memory }),
        },
        pressRecorder(st),
        (why) => deps.log(`${tag}: write failed (${why.slice(0, 200)})`),
      ),
    typingTrigger(deps.discord, reporter, config.channelId),
  )
  // The reporter passed (nothing to react to) or the write failed: no claim, so the member's one
  // answer on this post is still free.
  if (text === null) return skip('the reporter passed, or the write failed')

  const claimId = await st.claimWireReply({
    itemId: item.id,
    discordUserId: input.userId,
    playerId: member.playerId,
    reporter,
    night,
    replyMessageId: input.messageId,
    isTest: config.mode === 'trial' || item.isTest,
  })
  if (claimId === null) return skip('already answered on this post')

  let answerMessageId: string
  try {
    answerMessageId = await deps.discord.send(
      reporter,
      config.channelId,
      replyingTo(
        { content: escapeMarkdown(text), allowed_mentions: { parse: [] } },
        input.messageId,
      ),
    )
  } catch (err: unknown) {
    await st.finishWireReply(claimId, { status: 'failed', answer: text })
    deps.log(`${tag}: send failed (${reason(err)})`)
    return
  }
  await st.finishWireReply(claimId, { status: 'answered', answer: text, answerMessageId })
  stateOf(deps).answers.push({ at: deps.now().getTime(), userId: input.userId, reporter })
  deps.log(`${tag}: answered by ${reporter}`)
  // Over the line: the desk may run one condemnation article (once a night, press level "full").
  if (abuse === 'severe') {
    await maybeCondemnationWire(deps, config, {
      store: st,
      playerId: member.playerId,
      player: member.name,
      pressLevel,
      target: reporter,
      night,
      facts: res,
      source: c.text,
      isTest: config.mode === 'trial' || item.isTest,
      log: deps.log,
    })
  }
}
