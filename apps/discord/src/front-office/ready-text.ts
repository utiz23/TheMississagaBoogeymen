import { startTimeText, weekdayName } from './ready-time.ts'

/**
 * The words of the "who's ready to play tonight?" ping and of the lineup card post (task
 * whos-ready-ping; Bunk's voice: task ready-bunk-voice). Fixed text, no model call. Clean (no
 * swearing); no money, no promise. The lines below are the operator's approved set, word for word.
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
  /** Players in that send the card (kept for the callers; the approved lines say "five"). */
  enough: number
  /** The Edmonton date of the night (`YYYY-MM-DD`): the opener and closer are chosen from it. */
  ymd: string
  /** The live win streak (DNF games skipped); null when the read failed. Opener 4 needs >= 3. */
  streak: number | null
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

/** Bunk's openers. `{Day}`, `{time}` and `{streak}` are filled in by `fill`. */
export const BUNK_OPENERS: readonly string[] = [
  "{Day}. Puck drops around {time}. I need five skaters and I'm not chasing anybody.",
  "Game night. The ice doesn't care how your week went. Who's dressing?",
  "{Day} night. Sticks taped, heads up. Who's in?",
  "{Day}. {streak} straight. Nobody in this room gets comfortable. Who's dressing?",
  '{Day}. Last week is last week. I want to see who shows up tonight.',
]
/** The index in `BUNK_OPENERS` that needs a win streak of `STREAK_OPENER_MIN` or more. */
export const STREAK_OPENER = 3
export const STREAK_OPENER_MIN = 3

export const BUNK_CLOSERS: readonly string[] = [
  `${READY_YES} you're in. ${READY_NO} you're out. No answer is an answer. Five yeses and the lineup goes up.`,
  `${READY_YES} in, ${READY_NO} out. I need five. Don't make me come looking.`,
  `${READY_YES} or ${READY_NO}. Pick one. Five and I post the lineup. That's it.`,
]

/** Lineup card openers for 5 or more in, then the line for 4 in. `{names}` is the name list. */
export const CARD_LINES_FULL: readonly string[] = [
  "Lineup's set. {names}. Be on time.",
  "That's five. {names}. Tape your sticks.",
]
export const CARD_LINE_SHORT = 'Four. We play short. {names}. Nobody takes a lazy shift.'
/** The same lines with the web's lineup: `{starters}` is "LW a, C b, ..."; `{bench}` is " Bench: f, g." or empty. */
export const CARD_LINES_STARTERS: readonly string[] = [
  "Lineup's set. Starting tonight: {starters}.{bench} Be on time.",
  "That's five. Starting tonight: {starters}.{bench} Tape your sticks.",
]
export const CARD_LINE_SHORT_STARTERS =
  'Four. We play short. Starting tonight: {starters}. Nobody takes a lazy shift.'

/** Opener order over a 5-night cycle (a permutation of 0..4): the streak opener is the 2nd slot. */
const OPENER_ORDER: readonly number[] = [0, 3, 1, 4, 2]

/** Days since 1970-01-01 of a `YYYY-MM-DD` date (UTC arithmetic: a date, not an instant). */
export function dayNumber(ymd: string): number {
  const [y, m, d] = ymd.split('-').map(Number)
  return Math.round(Date.UTC(y ?? 1970, (m ?? 1) - 1, d ?? 1) / 86_400_000)
}

/**
 * The ping night's number: Friday and Saturday nights count up by one each (Friday 2026-12-11 and
 * Saturday 2026-12-12 are two neighbours, Saturday and the next Friday are two neighbours). Any
 * other day (an on-demand ping) uses its day number. Pure: the same date always gives the same
 * number, so a restart repeats the text.
 */
export function nightNumber(ymd: string): number {
  const days = dayNumber(ymd)
  const dow = ((days % 7) + 7) % 7 // 1970-01-01 was a Thursday: Friday = 1, Saturday = 2
  const week = Math.floor(days / 7)
  if (dow === 1) return 2 * week
  if (dow === 2) return 2 * week + 1
  return days
}

/**
 * The (opener, closer) pair of a ping night, as indexes into `BUNK_OPENERS` and `BUNK_CLOSERS`.
 * The closer cycles over the night number, so two neighbouring nights never share a closer (and so
 * never a pair), whatever the streak was on either night. The opener cycles over a 5-night order;
 * when the slot is the streak opener and the streak is under 3 (or unknown), the opener of two
 * nights later takes the slot. That one is never the opener of the night before or after.
 */
export function pickBunkPair(
  ymd: string,
  streak: number | null,
): { opener: number; closer: number } {
  const n = nightNumber(ymd)
  const slot = (k: number): number => OPENER_ORDER[((k % 5) + 5) % 5] as number
  let opener = slot(n)
  if (opener === STREAK_OPENER && (streak === null || streak < STREAK_OPENER_MIN)) {
    opener = slot(n + 2)
  }
  return { opener, closer: ((n % 3) + 3) % 3 }
}

const fill = (line: string, vars: Record<string, string>): string =>
  line.replace(/\{(\w+)\}/g, (whole, key: string) => vars[key] ?? whole)

/**
 * The ping. Live: `<@id>` for each member with an ID (these are the only pings). Trial: the names
 * as plain text, with a TRIAL tag; no `<@`, no `@`. Layout: (trial tag) / opener / names or tags /
 * closer. Bunk rotates the opener and closer by night; Ray (Club Finals nights) has one text.
 */
export function buildPing(f: PingFacts): BuiltMessage {
  const tagged = f.members.filter((m) => m.discordUserId !== null)
  const ids = tagged.map((m) => m.discordUserId as string)
  const tags =
    f.mode === 'live'
      ? tagged.map((m) => `<@${m.discordUserId as string}>`).join(' ')
      : nameList(tagged.map((m) => m.name))
  const day = weekdayName(f.weekday)
  const lines: string[] = []
  if (f.mode === 'trial') lines.push('[TRIAL: nobody is pinged]')
  let closer: string
  if (f.bot === 'ray') {
    const fin = f.finals
    lines.push(
      fin === null
        ? `${day} night. Who's available?`
        : `${day} night. Club Finals are open: attempt ${String(fin.attempt)}, round ${String(fin.roundReached)}, ${String(fin.wins)}-${String(fin.losses)}. Every game counts. Who's available?`,
    )
    closer = `${READY_YES} if you're in, ${READY_NO} if you're not. Coach posts the lineup at five.`
  } else {
    const pick = pickBunkPair(f.ymd, f.streak)
    lines.push(
      fill(BUNK_OPENERS[pick.opener] as string, {
        Day: day,
        time: startTimeText(f.weekday),
        streak: String(f.streak ?? 0),
      }),
    )
    closer = BUNK_CLOSERS[pick.closer] as string
  }
  if (tags !== '') lines.push(tags)
  lines.push(closer)
  const content = lines.join('\n')
  assertNoMention(f.mode, content)
  return {
    content,
    allowedMentions: readyAllowedMentions(f.mode, ids),
    pinged: f.mode === 'live' ? ids : [],
  }
}

/** One slot of the web's pregame lineup (the route `/internal/discord/pregame/lineup`). */
export interface LineupSlot {
  pos: 'LW' | 'C' | 'RW' | 'D' | 'G'
  playerId: number | null
  name: string | null
  open: boolean
}

/** Who starts where, and who is on the bench. Slots in order LW, C, RW, D, D, G. */
export interface PregameLineup {
  slots: readonly LineupSlot[]
  bench: readonly { playerId: number; name: string }[]
}

/**
 * "LW a, C b, RW c, D d and e" from the slots, or null when no skater slot has a name. An open
 * slot is left out; G is never named.
 */
export function startersText(lineup: PregameLineup): string | null {
  const named = (pos: LineupSlot['pos']): string[] =>
    lineup.slots
      .filter((s) => s.pos === pos && !s.open && s.name !== null && plainName(s.name) !== '')
      .map((s) => plainName(s.name as string))
  const parts: string[] = []
  for (const pos of ['LW', 'C', 'RW'] as const) {
    const [n] = named(pos)
    if (n !== undefined) parts.push(`${pos} ${n}`)
  }
  const d = named('D')
  if (d.length > 0) parts.push(`D ${nameList(d)}`)
  return parts.length === 0 ? null : parts.join(', ')
}

/** " Bench: f, g." (with the leading space) or an empty string. */
export function benchText(lineup: PregameLineup): string {
  const names = lineup.bench.map((b) => plainName(b.name)).filter((n) => n !== '')
  return names.length === 0 ? '' : ` Bench: ${names.join(', ')}.`
}

/**
 * The lineup card post. It never pings: the names are plain text in both modes. 5 or more in: one
 * of two lines (by night); 4 in: the short line. With the web's `lineup` the line names who starts
 * where ("Starting tonight: LW a, C b, ..."), and with 6 or more in it adds the bench; without it
 * (or when it names no skater) the names-only line is used.
 */
export function buildCardPost(
  mode: ReadyMode,
  names: readonly string[],
  ymd: string = '1970-01-01',
  lineup: PregameLineup | null = null,
): BuiltMessage {
  const lines: string[] = []
  if (mode === 'trial') lines.push('[TRIAL: nobody is pinged]')
  const full = names.length >= 5
  const starters = lineup === null ? null : startersText(lineup)
  if (starters !== null && lineup !== null) {
    const bench = full ? benchText(lineup) : ''
    const template = full
      ? (CARD_LINES_STARTERS[nightNumber(ymd) % CARD_LINES_STARTERS.length] as string)
      : CARD_LINE_SHORT_STARTERS
    lines.push(fill(template, { starters, bench }))
  } else {
    const template = full
      ? (CARD_LINES_FULL[nightNumber(ymd) % CARD_LINES_FULL.length] as string)
      : CARD_LINE_SHORT
    lines.push(fill(template, { names: nameList(names) }))
  }
  const content = lines.join('\n')
  assertNoMention('trial', content)
  assertNoMention(mode, content)
  return { content, allowedMentions: { parse: [] }, pinged: [] }
}
