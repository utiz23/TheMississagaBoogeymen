// Story editor, pure rules on saved story facts: when a fact ends, "played while out"
// conflicts, which later fact lifts an open one, new EA members, and proposed Discord links.
// No DB, no network. Times are America/Edmonton; a night is nightKey() (06:00 to 06:00).
import { nightKey } from '../../keys.js'
import { edmontonWallToUtc } from '../dates.js'
import {
  FACT_STATUSES,
  type FactStatus,
  type LinkProposal,
  type MemoryEvent,
  type MemoryEventDraft,
} from '../types.js'

const DAY_MS = 24 * 60 * 60 * 1000

export const STORY_LIMITS = {
  summaryChars: 240,
  whyChars: 300,
  characterChars: 40,
  /** An `open` fact ages out this long after its last source. */
  openFactDays: 30,
  /** Banter lives for the night of its message and the next night. */
  banterNights: 2,
  conflictDays: 7,
  newMemberDays: 7,
} as const

/** How a story fact ends. `games`: after the next club game night after its start. */
export type FactEnd = { type: 'games' } | { type: 'date'; date: string } | { type: 'open' }

/** One club game: when it ended (matches.played_at is the game END) and who played. */
export interface NightGame {
  endedAt: Date
  lineup: ReadonlySet<number>
}

/**
 * A club night: its key, when the night ended, who played (the union of the games' lineups, for
 * callers) and its games. No games = a night without club games.
 */
export interface GameNight {
  night: string
  endedAt: Date
  lineup: ReadonlySet<number>
  games: NightGame[]
}

/** Statuses that take a player out of the lineup: a game of his inside the fact is a conflict. */
export const OUT_STATUSES: readonly FactStatus[] = ['suspended', 'sent_down', 'injured']

const DAY_RE = /^(\d{4})-(\d{2})-(\d{2})$/

/** True for a real calendar day `YYYY-MM-DD`. */
export function isRealDay(s: string): boolean {
  const m = DAY_RE.exec(s)
  if (!m) return false
  const d = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])))
  return d.toISOString().slice(0, 10) === s
}

/** A `date` end is reached at 00:00 America/Edmonton on that day. */
export function dateEndAt(date: string): Date {
  return edmontonWallToUtc(date, 0)
}

/** Parse an end. null = no end given; undefined = a bad shape. */
export function parseFactEnd(v: unknown): FactEnd | null | undefined {
  if (v === null) return null
  if (typeof v !== 'object' || Array.isArray(v)) return undefined
  const o = v as Record<string, unknown>
  if (o['type'] === 'games') return { type: 'games' }
  if (o['type'] === 'open') return { type: 'open' }
  if (o['type'] === 'date' && typeof o['date'] === 'string' && isRealDay(o['date'])) {
    return { type: 'date', date: o['date'] }
  }
  return undefined
}

function statusOf(e: MemoryEvent): FactStatus | null {
  const s = e.data['status']
  return typeof s === 'string' && (FACT_STATUSES as readonly string[]).includes(s)
    ? (s as FactStatus)
    : null
}

function endOf(e: MemoryEvent): FactEnd {
  return parseFactEnd(e.data['end']) ?? { type: 'open' }
}

/** The newest of the first source time and `data.lastSourceAt`. */
function lastSourceAt(e: MemoryEvent): Date {
  const raw = e.data['lastSourceAt']
  const t = typeof raw === 'string' ? Date.parse(raw) : NaN
  return !Number.isNaN(t) && t > e.occurredAt.getTime() ? new Date(t) : e.occurredAt
}

function sortedNights(nights: readonly GameNight[]): GameNight[] {
  return [...nights].sort((a, b) => (a.night < b.night ? -1 : a.night > b.night ? 1 : 0))
}

/** The night's games that ended after the fact was posted: only those count for the fact. */
function gamesAfter(fact: MemoryEvent, n: GameNight): NightGame[] {
  return n.games.filter((g) => g.endedAt.getTime() > fact.occurredAt.getTime())
}

/**
 * The fact's window: the night that decides a `games` end, and the moment the fact ends (null =
 * not known yet). An undo (or a close) sets `expiresAt`; an earlier `expiresAt` wins over the end.
 *
 * Rule for `games` (spec 5.2, "after the next club game night after its start"): the deciding
 * night is the first night with a club game that ended after the fact was posted. That can be
 * the fact's own night: a suspension posted at 18:00 is served by that evening's games. Games that
 * ended before the post do not count. The fact ends at the deciding night's end.
 */
function windowOf(
  fact: MemoryEvent,
  nights: readonly GameNight[],
): { decider: GameNight | null; endAt: Date | null } {
  const end = endOf(fact)
  let decider: GameNight | null = null
  let endAt: Date | null
  if (end.type === 'games') {
    decider = sortedNights(nights).find((n) => gamesAfter(fact, n).length > 0) ?? null
    endAt = decider ? decider.endedAt : null
  } else if (end.type === 'date') {
    endAt = dateEndAt(end.date)
  } else {
    endAt = new Date(lastSourceAt(fact).getTime() + STORY_LIMITS.openFactDays * DAY_MS)
  }
  const undo = fact.expiresAt
  if (undo !== null && (endAt === null || undo.getTime() < endAt.getTime())) endAt = undo
  return { decider, endAt }
}

/**
 * The nights he played while the fact kept him out: one entry per night, with the subjects who
 * played. A game counts when it ended after the post and not after the fact's end. A `games`
 * fact looks at its deciding night only.
 */
function conflictNightsOf(
  fact: MemoryEvent,
  nights: readonly GameNight[],
): { night: GameNight; players: number[] }[] {
  const status = statusOf(fact)
  if (fact.kind !== 'story_fact' || status === null || !OUT_STATUSES.includes(status)) return []
  const { decider, endAt } = windowOf(fact, nights)
  const candidates =
    endOf(fact).type === 'games' ? (decider ? [decider] : []) : sortedNights(nights)
  const out: { night: GameNight; players: number[] }[] = []
  for (const n of candidates) {
    const counted = gamesAfter(fact, n).filter(
      (g) => endAt === null || g.endedAt.getTime() <= endAt.getTime(),
    )
    const players = fact.subjectPlayerIds.filter((p) => counted.some((g) => g.lineup.has(p)))
    if (players.length > 0) out.push({ night: n, players })
  }
  return out
}

/**
 * Has the fact ended at `now`? `conflictNight`: the first night he played while it kept him out
 * (suspended, sent_down, injured), whether or not the fact has ended yet.
 */
export function factEndsAt(
  fact: MemoryEvent,
  nights: GameNight[],
  now: Date,
): { ended: boolean; endedAt: Date | null; conflictNight: string | null } {
  const { endAt } = windowOf(fact, nights)
  const ended = endAt !== null && now.getTime() >= endAt.getTime()
  const conflict = conflictNightsOf(fact, nights)[0]
  return {
    ended,
    endedAt: ended ? endAt : null,
    conflictNight: conflict ? conflict.night.night : null,
  }
}

const OUT_WORDS: Partial<Record<FactStatus, string>> = {
  suspended: 'suspended',
  sent_down: 'sent down',
  injured: 'on IR',
}

const cut = (s: string, n: number): string => Array.from(s).slice(0, n).join('')

/**
 * One `fact_conflict` per fact per night he played while the fact kept him out. A `games` fact
 * has one deciding night, so at most one conflict. Key `fact_conflict:<factEventId>:<night>`:
 * the same input again gives the same key, and the insert dedupes.
 */
export function detectFactConflicts(
  openFacts: MemoryEvent[],
  nights: GameNight[],
  now: Date,
): MemoryEventDraft[] {
  const out: MemoryEventDraft[] = []
  for (const fact of openFacts) {
    const status = statusOf(fact)
    if (status === null) continue
    for (const { night: n, players } of conflictNightsOf(fact, nights)) {
      const occurredAt = new Date(Math.min(n.endedAt.getTime(), now.getTime()))
      out.push({
        dedupeKey: `fact_conflict:${String(fact.id)}:${n.night}`,
        kind: 'fact_conflict',
        source: 'game_data',
        trust: 'fact',
        occurredAt,
        night: n.night,
        matchId: null,
        gameTitleId: fact.gameTitleId,
        subjectPlayerIds: players,
        subjectClub: false,
        subjectReporter: null,
        summary: cut(
          `Played on ${n.night} while ${OUT_WORDS[status] ?? status} in the club's story: ${fact.summary}`,
          STORY_LIMITS.summaryChars,
        ),
        data: {
          factEventId: fact.id,
          factKey: fact.dedupeKey,
          status,
          night: n.night,
          playerIds: players,
        },
        importance: 4,
        expiresAt: new Date(occurredAt.getTime() + STORY_LIMITS.conflictDays * DAY_MS),
      })
    }
  }
  return out
}

/**
 * The new `data` and `expiresAt` of an open fact when a repeat adds `source` (a message id) at
 * `at`. The end never moves. An `open` fact's age-out restarts: 30 days after the newest source.
 * The same source twice changes nothing.
 */
export function applyAddedSource(
  fact: MemoryEvent,
  source: string,
  at: Date,
): { data: Record<string, unknown>; expiresAt: Date | null } {
  const raw = fact.data['sources']
  const sources = Array.isArray(raw) ? raw.filter((s): s is string => typeof s === 'string') : []
  if (sources.includes(source)) return { data: fact.data, expiresAt: fact.expiresAt }
  const last = Math.max(lastSourceAt(fact).getTime(), at.getTime())
  const data = {
    ...fact.data,
    sources: [...sources, source],
    lastSourceAt: new Date(last).toISOString(),
  }
  if (endOf(fact).type !== 'open') return { data, expiresAt: fact.expiresAt }
  const ageOut = last + STORY_LIMITS.openFactDays * DAY_MS
  const prev = fact.expiresAt === null ? 0 : fact.expiresAt.getTime()
  return { data, expiresAt: new Date(Math.max(prev, ageOut)) }
}

/**
 * The ids of open facts that a new fact lifts (the caller ends them). A reinstatement lifts a
 * suspension, send-down or injury of the same player; a new captain lifts every other captain
 * fact; a release lifts a signing of the same player, and a signing lifts a release.
 */
export function factsLiftedBy(
  fact: { status: FactStatus; subjectPlayerIds: number[] },
  openFacts: MemoryEvent[],
): number[] {
  const samePlayer = (e: MemoryEvent): boolean =>
    e.subjectPlayerIds.some((p) => fact.subjectPlayerIds.includes(p))
  const lifts = (e: MemoryEvent): boolean => {
    const s = statusOf(e)
    if (e.kind !== 'story_fact' || s === null) return false
    switch (fact.status) {
      case 'reinstated':
        return OUT_STATUSES.includes(s) && samePlayer(e)
      case 'captain':
        return s === 'captain'
      case 'released':
        return s === 'signed' && samePlayer(e)
      case 'signed':
        return s === 'released' && samePlayer(e)
      default:
        return false
    }
  }
  return openFacts.filter(lifts).map((e) => e.id)
}

export interface NewMemberOptions {
  titleSlug: string
  gameTitleId: number | null
  /** Who has the Chel role (by player id); null = Discord does not let the bot see roles. */
  chelRole: ReadonlyMap<number, boolean> | null
}

/**
 * A player in the active title's EA member list (`current`) who was not in it before (`known`)
 * gives one `member_joined`. Key `member_joined:<titleSlug>:<playerId>`. An empty `known` list
 * is the first run: it only seeds the list (no welcome flood), so it gives nothing.
 * `data.chelRole`: true or false when roles are visible, null when not.
 */
export function detectNewMembers(
  known: readonly number[],
  current: readonly number[],
  now: Date,
  names: ReadonlyMap<number, string>,
  opts: NewMemberOptions,
): MemoryEventDraft[] {
  if (known.length === 0) return []
  const seen = new Set(known)
  const out: MemoryEventDraft[] = []
  for (const id of current) {
    if (seen.has(id)) continue
    seen.add(id)
    const name = names.get(id) ?? `player ${String(id)}`
    out.push({
      dedupeKey: `member_joined:${opts.titleSlug}:${String(id)}`,
      kind: 'member_joined',
      source: 'game_data',
      trust: 'fact',
      occurredAt: now,
      night: nightKey(now),
      matchId: null,
      gameTitleId: opts.gameTitleId,
      subjectPlayerIds: [id],
      subjectClub: false,
      subjectReporter: null,
      summary: cut(`${name} joined the club (${opts.titleSlug})`, STORY_LIMITS.summaryChars),
      data: {
        titleSlug: opts.titleSlug,
        name,
        chelRole: opts.chelRole === null ? null : (opts.chelRole.get(id) ?? false),
      },
      importance: 4,
      expiresAt: new Date(now.getTime() + STORY_LIMITS.newMemberDays * DAY_MS),
    })
  }
  return out
}

/** Lower case, no spaces, `_` or `-`, no digits at the end: "fafafooey99" and "FaFaFooey" match. */
export function linkName(s: string): string {
  return s
    .toLowerCase()
    .replace(/[\s_-]+/g, '')
    .replace(/\d+$/, '')
}

/**
 * Propose a Discord link when a Chel-role member not linked to any player has a username or
 * server nickname equal to exactly one unlinked player's gamertag (after `linkName`), and no
 * other member matches that player. Anything else proposes nothing. Never saves a link.
 */
export function proposeDiscordLinks(
  unlinkedPlayers: { playerId: number; gamertag: string }[],
  chelMembers: { discordUserId: string; names: string[] }[],
  linkedDiscordIds: ReadonlySet<string>,
  now: Date,
): LinkProposal[] {
  const byName = new Map<string, Set<number>>()
  for (const p of unlinkedPlayers) {
    const key = linkName(p.gamertag)
    if (key === '') continue
    const set = byName.get(key) ?? new Set<number>()
    set.add(p.playerId)
    byName.set(key, set)
  }
  const candidates: { playerId: number; discordUserId: string; discordName: string }[] = []
  for (const m of chelMembers) {
    if (linkedDiscordIds.has(m.discordUserId)) continue
    const matched = new Set<number>()
    let firstName: string | null = null
    for (const name of m.names) {
      const hits = byName.get(linkName(name))
      if (!hits) continue // '' is never a key
      for (const id of hits) matched.add(id)
      firstName ??= name
    }
    const [only] = matched
    if (matched.size === 1 && only !== undefined && firstName !== null) {
      candidates.push({ playerId: only, discordUserId: m.discordUserId, discordName: firstName })
    }
  }
  const perPlayer = new Map<number, number>()
  for (const c of candidates) perPlayer.set(c.playerId, (perPlayer.get(c.playerId) ?? 0) + 1)
  return candidates
    .filter((c) => perPlayer.get(c.playerId) === 1)
    .map((c) => ({ ...c, at: now.toISOString() }))
}
