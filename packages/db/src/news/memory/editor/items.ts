// Story editor, the item gate (acceptEditorItems): turns the model's items from the #chel chat
// into memory event drafts, with the guards of the design (spec 5.2). Pure: no DB, no network.
// Every item is checked on its own; a bad one is dropped with a reason and the rest are kept.
import { nightKey } from '../../keys.js'
import { REPORTER_IDS, type ReporterId } from '../../reporters.js'
import { addNightDays, edmontonWallToUtc } from '../dates.js'
import {
  FACT_STATUSES,
  MEMORY_LIMITS,
  type FactStatus,
  type MemoryEvent,
  type MemoryEventDraft,
} from '../types.js'
import { memoryEventRuleProblem } from './db-rules.js'
import { dateEndAt, parseFactEnd, STORY_LIMITS, type FactEnd } from './facts.js'

const DAY_MS = 24 * 60 * 60 * 1000

export type AuthorKind = 'member' | 'reporter' | 'fo' | 'other_bot' | 'other'

/** One #chel main-channel message, as the reader (Task 5) gives it. */
export interface ChelMessage {
  id: string
  at: Date
  authorKind: AuthorKind
  playerId: number | null // member authors: the linked player
  reporter: ReporterId | null // reporter bots
  fo: string | null // front-office bots: the character name
  text: string
  replyToId: string | null
  own: boolean // the editor's own post: context only, never an item
}

/** One item as the model returns it (checked again here; the model can return junk). */
export interface EditorItem {
  kind: 'story_fact' | 'he_says' | 'banter'
  subjects: {
    playerIds: number[]
    reporter: ReporterId | null
    characters: string[]
    club: boolean
  }
  summary: string
  status: FactStatus | null
  end: { type: 'games' } | { type: 'date'; date: string } | { type: 'open' } | null
  source: string
  why: string
  confidence: 'high' | 'low'
}

export interface AcceptContext {
  now: Date
  guildId: string // for the jump link
  channelId: string // for the jump link
  messages: ReadonlyMap<string, ChelMessage>
  pressLevels: ReadonlyMap<number, 'full' | 'easy' | 'out'>
  knownPlayerIds: ReadonlySet<number>
  /** Only facts that are still open: Task 6 closes ended facts (sets `expiresAt`) before this. */
  openFacts: MemoryEvent[]
}

export interface AcceptResult {
  drafts: MemoryEventDraft[]
  addSources: { eventId: number; source: string }[]
  dropped: { index: number; why: string }[]
}

/** A "Go easy" player gets no story fact with one of these statuses. */
export const CRITICAL_STATUSES: readonly FactStatus[] = [
  'suspended',
  'sent_down',
  'released',
  'injured',
]

/** Storyline importance of a fact (spec 5.4): 4 for these, else 3. */
const HIGH_STATUSES: readonly FactStatus[] = ['suspended', 'sent_down', 'captain', 'signed']

// ── Reporter rule ────────────────────────────────────────────────────────────
// A reporter post is a story fact only when it REPORTS a state change: the item has a status
// (not `other`), the post's text has a word for that status, and the text has no opinion,
// question, condition or rumour marker. Everything else from a reporter is banter
// ("Stick should sit", "if this goes on you are on the bus", a /media rumour).

const STATUS_WORDS: Record<FactStatus, RegExp | null> = {
  suspended: /\bsuspen/i,
  sent_down: /\bsent (down|to)\b|\bsend[- ]?down\b|\bassigned to\b|\bdemoted\b/i,
  injured: /\binjur|\binjured reserve\b|\bIR\b/i,
  captain: /\bcaptain|\bthe C\b/i,
  signed: /\bsign(ed|s|ing)?\b/i,
  released: /\breleas|\bwaived?\b|\bcut\b/i,
  reinstated: /\breinstat|\blifted\b|\bback in the lineup\b/i,
  other: null,
}

const OPINION =
  /\?|\b(should|shouldn't|would|wouldn't|could|might|must|ought|needs? to|if|unless|rumou?rs?|hear|heard|maybe|probably|reportedly)\b/i

export function reporterReportsChange(status: FactStatus | null, text: string): boolean {
  if (status === null) return false
  const words = STATUS_WORDS[status]
  return words !== null && words.test(text) && !OPINION.test(text)
}

// ── Shape checks ─────────────────────────────────────────────────────────────

/**
 * A summary that says nothing: punctuation only, or a placeholder word ("Placeholder removed",
 * "[placeholder]", "N/A", "TBD", "none", "removed"). The whole summary must be the placeholder;
 * a real summary that uses the word is kept.
 */
const PLACEHOLDER_SUMMARY =
  /^(placeholder( (removed|text|item|summary))?|removed|redacted|none|null|nil|n\/?a|tbd|todo|empty|nothing|no summary|lorem ipsum.*)$/i

function isPlaceholderSummary(summary: string): boolean {
  const core = summary
    .trim()
    .replace(/^[\p{P}\p{S}\s]+|[\p{P}\p{S}\s]+$/gu, '')
    .replace(/\s+/g, ' ')
  return core === '' || PLACEHOLDER_SUMMARY.test(core)
}

type Parsed = { ok: true; item: EditorItem } | { ok: false; why: string }

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v)
}

function parseItem(raw: unknown): Parsed {
  if (!isRecord(raw)) return { ok: false, why: 'bad shape: not an object' }
  const kind = raw['kind']
  if (kind !== 'story_fact' && kind !== 'he_says' && kind !== 'banter') {
    return { ok: false, why: 'bad shape: kind' }
  }
  const s = raw['subjects']
  if (!isRecord(s)) return { ok: false, why: 'bad shape: subjects' }
  const ids = s['playerIds']
  if (!Array.isArray(ids) || !ids.every((n) => Number.isInteger(n))) {
    return { ok: false, why: 'bad shape: subjects.playerIds' }
  }
  const reporter = s['reporter']
  if (reporter !== null && !(REPORTER_IDS as readonly unknown[]).includes(reporter)) {
    return { ok: false, why: 'bad shape: subjects.reporter' }
  }
  const chars = s['characters']
  if (
    !Array.isArray(chars) ||
    !chars.every(
      (c) =>
        typeof c === 'string' &&
        c.trim() !== '' &&
        Array.from(c).length <= STORY_LIMITS.characterChars,
    )
  ) {
    return { ok: false, why: 'bad shape: subjects.characters' }
  }
  if (typeof s['club'] !== 'boolean') return { ok: false, why: 'bad shape: subjects.club' }
  const summary = raw['summary']
  if (typeof summary !== 'string' || summary.trim() === '') {
    return { ok: false, why: 'bad shape: summary' }
  }
  if (isPlaceholderSummary(summary)) return { ok: false, why: 'empty summary: a placeholder' }
  if (Array.from(summary.trim()).length > STORY_LIMITS.summaryChars) {
    return { ok: false, why: `summary over ${String(STORY_LIMITS.summaryChars)} chars` }
  }
  // a missing status or end is the same as null
  const status = raw['status'] === undefined ? null : raw['status']
  if (status !== null && !(FACT_STATUSES as readonly unknown[]).includes(status)) {
    const shown = typeof status === 'string' ? status.slice(0, 40) : typeof status
    return { ok: false, why: `unknown status: ${shown}` }
  }
  const end = raw['end'] === undefined ? null : parseFactEnd(raw['end'])
  if (end === undefined) return { ok: false, why: 'bad shape: end' }
  if (typeof raw['source'] !== 'string' || raw['source'] === '') {
    return { ok: false, why: 'bad shape: source' }
  }
  const why = raw['why']
  if (typeof why !== 'string' || why.trim() === '') return { ok: false, why: 'bad shape: why' }
  const confidence = raw['confidence']
  if (confidence !== 'high' && confidence !== 'low') {
    return { ok: false, why: 'bad shape: confidence' }
  }
  return {
    ok: true,
    item: {
      kind,
      subjects: {
        playerIds: [...new Set(ids as number[])],
        reporter: reporter as ReporterId | null,
        characters: (chars as string[]).map((c) => c.trim()),
        club: s['club'],
      },
      summary: summary.trim(),
      status: status as FactStatus | null,
      end,
      source: raw['source'],
      why: Array.from(why.trim()).slice(0, STORY_LIMITS.whyChars).join(''),
      confidence,
    },
  }
}

// ── Kind rules ───────────────────────────────────────────────────────────────

type FinalKind = 'story_fact' | 'he_says' | 'banter'

/**
 * Who may say what. A story fact: a front-office post (any status; none given = `other`), or a
 * reporter post that reports the change (reporterReportsChange). Low confidence on a fact =
 * banter. A member's fact or "he says" = he_says (never a fact). Anything else = banter.
 */
function finalKind(item: EditorItem, m: ChelMessage): FinalKind {
  if (item.kind === 'banter') return 'banter'
  const member = m.authorKind === 'member' && m.playerId !== null
  if (item.kind === 'he_says') return member ? 'he_says' : 'banter'
  if (item.confidence === 'low') return 'banter'
  if (member) return 'he_says'
  if (m.authorKind === 'fo') return 'story_fact'
  if (m.authorKind === 'reporter' && reporterReportsChange(item.status, m.text)) return 'story_fact'
  return 'banter'
}

function subjectKey(s: EditorItem['subjects']): string {
  if (s.playerIds.length > 0) return [...s.playerIds].sort((a, b) => a - b).join('+')
  if (s.reporter !== null) return s.reporter
  if (s.characters.length > 0) {
    return s.characters
      .map((c) => c.toLowerCase())
      .sort()
      .join('+')
  }
  return 'club'
}

function endKey(end: FactEnd): string {
  return end.type === 'date' ? `date:${end.date}` : end.type
}

/** Same status, same players and club, same end = the same fact (a repeat). */
function factMatchKey(
  status: FactStatus,
  players: readonly number[],
  club: boolean,
  end: FactEnd,
): string {
  return `${status}|${[...players].sort((a, b) => a - b).join('+')}|${String(club)}|${endKey(end)}`
}

function openFactKey(e: MemoryEvent, now: Date): string | null {
  if (e.kind !== 'story_fact') return null
  if (e.expiresAt !== null && e.expiresAt.getTime() <= now.getTime()) return null
  const status = e.data['status']
  if (typeof status !== 'string' || !(FACT_STATUSES as readonly string[]).includes(status)) {
    return null
  }
  const end = parseFactEnd(e.data['end']) ?? { type: 'open' }
  return factMatchKey(status as FactStatus, e.subjectPlayerIds, e.subjectClub, end)
}

/** "Beev says he is on IR" → "he is on IR" (the renderer prints "<name> says <statement>"). */
function statementOf(summary: string): string {
  const m = /^[^.!?]{0,60}?\bsays\s+(.+)$/i.exec(summary)
  return m?.[1] ?? summary
}

/** The memory pass keeps banter for the message's night and the next one (06:00 Edmonton cut). */
function banterExpiry(at: Date): Date {
  return edmontonWallToUtc(addNightDays(nightKey(at), STORY_LIMITS.banterNights), 6)
}

// ── The gate ─────────────────────────────────────────────────────────────────

/**
 * Check the model's items one by one and build the drafts. Drop reasons, in order: bad shape,
 * unknown source message, own post, unknown player id, no subject (a player, the club or a
 * reporter; characters alone are not one), date end in the past, a "Leave me out" player (a
 * subject or the author), a critical fact about a "Go easy" player, a duplicate, a database rule
 * (`memoryEventRuleProblem`: every draft given passes the CHECKs of news_memory_events). A fact
 * that repeats an open fact gives `addSources` (no new event, end unchanged). Dedupe key
 * `story:<source>:<subject>:<status|kind>`.
 */
export function acceptEditorItems(items: unknown[], ctx: AcceptContext): AcceptResult {
  const drafts: MemoryEventDraft[] = []
  const addSources: { eventId: number; source: string }[] = []
  const dropped: { index: number; why: string }[] = []

  const openByKey = new Map<string, MemoryEvent>()
  for (const e of ctx.openFacts) {
    const key = openFactKey(e, ctx.now)
    if (key !== null && !openByKey.has(key)) openByKey.set(key, e)
  }
  const batchFacts = new Map<string, MemoryEventDraft>()
  const usedKeys = new Set<string>()
  const pendingSources = new Set<string>() // `${eventId}:${source}` already in addSources

  // one item; `drop` records why it is left out
  const acceptOne = (raw: unknown, drop: (why: string) => void): void => {
    const parsed = parseItem(raw)
    if (!parsed.ok) return drop(parsed.why)
    const item = parsed.item
    const m = ctx.messages.get(item.source)
    if (!m) return drop('unknown source message')
    if (m.own) return drop("the editor's own post: context only")
    const unknown = item.subjects.playerIds.find((id) => !ctx.knownPlayerIds.has(id))
    if (unknown !== undefined) return drop(`unknown player id ${String(unknown)}`)
    const s = item.subjects
    const kind = finalKind(item, m)
    // he_says: the speaker first (the renderer names the first subject)
    const players =
      kind === 'he_says' && m.playerId !== null
        ? [m.playerId, ...s.playerIds.filter((p) => p !== m.playerId)]
        : s.playerIds
    // news_memory_events_subject_check: a player, the club or a reporter. A front-office
    // character is no database subject, and the gate never guesses a player from the text: an
    // item about characters only is dropped (2026-12-23: one such banter failed the whole run).
    if (players.length === 0 && s.reporter === null && !s.club) {
      return drop(
        s.characters.length > 0
          ? 'no subject: characters only (the database needs a player, the club or a reporter)'
          : 'no subject',
      )
    }
    if (item.end?.type === 'date' && dateEndAt(item.end.date).getTime() <= ctx.now.getTime()) {
      return drop(`date end ${item.end.date} is in the past`)
    }

    // "Leave me out": dropped by subject id here. A name in the summary is kept out by the
    // prompt (Task 5: out players are not in the roster text); this gate only has ids.
    const level = (id: number): 'full' | 'easy' | 'out' => ctx.pressLevels.get(id) ?? 'full'
    if (players.some((p) => level(p) === 'out')) return drop('a "Leave me out" player')
    if (m.playerId !== null && level(m.playerId) === 'out') {
      return drop('message by a "Leave me out" player')
    }
    const status: FactStatus | null = kind === 'story_fact' ? (item.status ?? 'other') : item.status
    if (
      kind === 'story_fact' &&
      status !== null &&
      CRITICAL_STATUSES.includes(status) &&
      players.some((p) => level(p) === 'easy')
    ) {
      return drop(`a ${status} fact about a "Go easy" player`)
    }

    const dedupeKey = `story:${item.source}:${subjectKey(s)}:${status ?? kind}`
    if (usedKeys.has(dedupeKey)) return drop('duplicate item in this batch')

    if (kind === 'story_fact' && status !== null) {
      const end = item.end ?? { type: 'open' }
      const matchKey = factMatchKey(status, players, s.club, end)
      const open = openByKey.get(matchKey)
      if (open) {
        const known = open.data['sources']
        const has = Array.isArray(known) && known.includes(item.source)
        const pair = `${String(open.id)}:${item.source}`
        if (!has && !pendingSources.has(pair)) {
          pendingSources.add(pair)
          addSources.push({ eventId: open.id, source: item.source })
        }
        usedKeys.add(dedupeKey)
        return
      }
      const sameBatch = batchFacts.get(matchKey)
      if (sameBatch) {
        const list = sameBatch.data['sources'] as string[]
        if (!list.includes(item.source)) {
          list.push(item.source)
          const last = Date.parse(String(sameBatch.data['lastSourceAt']))
          if (m.at.getTime() > last) sameBatch.data['lastSourceAt'] = m.at.toISOString()
        }
        usedKeys.add(dedupeKey)
        return
      }
    }

    const draft = buildDraft(item, kind, status, players, m, dedupeKey, ctx)
    // the last guard: every rule of news_memory_events (db-rules.ts), so no item can fail the insert
    const problem = memoryEventRuleProblem(draft)
    if (problem !== null) return drop(`database rule: ${problem}`)
    usedKeys.add(dedupeKey)
    drafts.push(draft)
    if (kind === 'story_fact' && status !== null) {
      batchFacts.set(factMatchKey(status, players, s.club, item.end ?? { type: 'open' }), draft)
    }
  }

  items.forEach((raw, index) => {
    const drop = (why: string): void => {
      dropped.push({ index, why })
    }
    // junk must never lose the batch: any throw drops this item only
    try {
      acceptOne(raw, drop)
    } catch (e) {
      drop(`internal: ${e instanceof Error ? e.message.slice(0, 120) : 'error'}`)
    }
  })

  return { drafts, addSources, dropped }
}

function buildDraft(
  item: EditorItem,
  kind: FinalKind,
  status: FactStatus | null,
  players: number[],
  m: ChelMessage,
  dedupeKey: string,
  ctx: AcceptContext,
): MemoryEventDraft {
  const end: FactEnd | null = kind === 'story_fact' ? (item.end ?? { type: 'open' }) : item.end
  const data: Record<string, unknown> = {
    item: kind,
    status,
    start: m.at.toISOString(),
    end,
    why: item.why,
    confidence: item.confidence,
    source: item.source,
    sources: [item.source],
    lastSourceAt: m.at.toISOString(),
    characters: item.subjects.characters,
    authorKind: m.authorKind,
    link: `https://discord.com/channels/${ctx.guildId}/${ctx.channelId}/${item.source}`,
  }
  const base = {
    dedupeKey,
    source: 'chel_chat' as const,
    occurredAt: m.at,
    night: nightKey(m.at),
    matchId: null,
    gameTitleId: null,
    subjectPlayerIds: players,
    subjectClub: item.subjects.club,
    subjectReporter: item.subjects.reporter,
    summary: item.summary,
  }

  if (kind === 'story_fact') {
    // games end: null (factEndsAt decides at run time); date: 00:00 Edmonton; open: 30-day age-out
    const expiresAt =
      end?.type === 'date'
        ? dateEndAt(end.date)
        : end?.type === 'games'
          ? null
          : new Date(m.at.getTime() + STORY_LIMITS.openFactDays * DAY_MS)
    return {
      ...base,
      kind: 'story_fact',
      trust: 'fact',
      data,
      importance: status !== null && HIGH_STATUSES.includes(status) ? 4 : 3,
      expiresAt,
    }
  }
  if (kind === 'he_says') {
    // like the scrum claims: 30 days, or the date end when one is given
    const expiresAt =
      end?.type === 'date'
        ? dateEndAt(end.date)
        : new Date(m.at.getTime() + MEMORY_LIMITS.claimDays * DAY_MS)
    return {
      ...base,
      kind: 'claim',
      trust: 'claim',
      data: {
        ...data,
        statement: statementOf(item.summary),
        check: { kind: 'none' },
        sourceKind: 'chat',
        speaker: m.playerId,
      },
      importance: 2,
      expiresAt,
    }
  }
  return {
    ...base,
    kind: 'chat_banter',
    trust: 'banter',
    data,
    importance: 1,
    expiresAt: banterExpiry(m.at),
  }
}
