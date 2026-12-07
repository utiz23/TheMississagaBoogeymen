import { weekdayName } from './ready-time.ts'

/**
 * The words of the "who's ready to play tonight?" ping and of the lineup card post (task
 * whos-ready-ping). Fixed text, no model call. Clean (no swearing); no money, no promise.
 *
 * NO-PING RULE (operator, 2026-12-07): a trial message pings nobody. A trial message holds the
 * names as plain text and never `<@id>`; every message (trial and live) sends `allowed_mentions`
 * explicitly. `readyAllowedMentions` is the one place that builds the field.
 */

/** What Discord reads as a mention: a user, a role, a channel link is not a ping but is also refused. */
export const MENTION_RE = /<@[!&]?\d+>|@everyone|@here/

export const READY_YES = '✅'
export const READY_NO = '❌'

export type ReadyMode = 'trial' | 'live'

export interface AllowedMentions {
  parse: never[]
  users?: string[]
}

/**
 * The `allowed_mentions` of a message. Trial: always `{ parse: [] }` (nobody, whatever else is
 * passed). Live: no automatic parsing, and only the listed user ids may be pinged.
 */
export function readyAllowedMentions(mode: ReadyMode, userIds: readonly string[]): AllowedMentions {
  if (mode === 'trial' || userIds.length === 0) return { parse: [] }
  return { parse: [], users: [...userIds] }
}

/** Throws when a trial text holds anything Discord could read as a mention. */
export function assertNoMention(mode: ReadyMode, content: string): void {
  if (mode === 'trial' && MENTION_RE.test(content)) {
    throw new Error('ready ping: a trial message must not hold a mention')
  }
}

export interface TagMember {
  name: string
  discordUserId: string | null
}

export interface PingFacts {
  mode: ReadyMode
  /** Who asks: Bunk on a normal night, Ray on a Club Finals night. */
  bot: 'bunk' | 'ray'
  weekday: number
  /** Members to tag (Discord ID known), in order. */
  members: readonly TagMember[]
  finals: { attempt: number; roundReached: number; wins: number; losses: number } | null
  enough: number
}

export interface BuiltMessage {
  content: string
  allowedMentions: AllowedMentions
  /** The user ids that may be pinged (empty in trial). */
  pinged: string[]
}

/** A name as plain text: no `@`, `<` or `>` (a name can never become a mention). */
export const plainName = (name: string): string => name.replace(/[@<>]/g, '').trim()

/** "A, B and C": plain names for the text. */
export function nameList(names: readonly string[]): string {
  const plain = names.map(plainName)
  if (plain.length <= 1) return plain.join('')
  return `${plain.slice(0, -1).join(', ')} and ${plain[plain.length - 1] ?? ''}`
}

/**
 * The ping. Live: `<@id>` for each member with an ID (these are the only pings). Trial: the names
 * as plain text, with a TRIAL tag; no `<@`, no `@`.
 */
export function buildPing(f: PingFacts): BuiltMessage {
  const tagged = f.members.filter((m) => m.discordUserId !== null)
  const ids = tagged.map((m) => m.discordUserId as string)
  const tags =
    f.mode === 'live'
      ? tagged.map((m) => `<@${m.discordUserId as string}>`).join(' ')
      : nameList(tagged.map((m) => m.name))
  const night = `${weekdayName(f.weekday)} night`
  const lines: string[] = []
  if (f.mode === 'trial') lines.push('[TRIAL: nobody is pinged]')
  if (f.bot === 'ray') {
    const fin = f.finals
    lines.push(
      fin === null
        ? `${night}. Who is ready to play tonight?`
        : `${night}. The Club Finals run is still open: attempt ${String(fin.attempt)}, round ${String(fin.roundReached)}, ${String(fin.wins)}-${String(fin.losses)}. Who is ready to play tonight?`,
    )
  } else {
    lines.push(`${night}. Who is ready to play tonight?`)
  }
  if (tags !== '') lines.push(tags)
  lines.push(
    `${READY_YES} if you are playing. ${READY_NO} if you are not. When ${String(f.enough)} of you are in, Bunk posts the lineup.`,
  )
  const content = lines.join('\n')
  assertNoMention(f.mode, content)
  return {
    content,
    allowedMentions: readyAllowedMentions(f.mode, ids),
    pinged: f.mode === 'live' ? ids : [],
  }
}

/** The lineup card post. It never pings: the names are plain text in both modes. */
export function buildCardPost(mode: ReadyMode, names: readonly string[]): BuiltMessage {
  const lines: string[] = []
  if (mode === 'trial') lines.push('[TRIAL: nobody is pinged]')
  lines.push(`Lineup for tonight. ${String(names.length)} in: ${nameList(names)}.`)
  const content = lines.join('\n')
  assertNoMention('trial', content)
  assertNoMention(mode, content)
  return { content, allowedMentions: { parse: [] }, pinged: [] }
}
