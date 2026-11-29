// Player and club cards, trust and press-level filters. Pure: no I/O.
//
// Press level "out": no card at all. "easy": no criticism-driving line (slump, contradicted claim,
// feud storyline, feud-side relationship, critical GM note). Trust and attribution are applied by
// the render functions, so a card line is never more certain than its source.
import type { PressLevel } from '../../schema/press-levels.js'
import { REL_LABELS, levelForPress, type RelLevel } from '../relationships.js'
import { REPORTERS, type ReporterId } from '../reporters.js'
import { nightKey, nightLabel } from '../keys.js'
import { nightDaysBetween } from './dates.js'
import {
  clubFinalsAttempt,
  isFinalsClosed,
  renderEventLine,
  renderStorylineLine,
} from './render.js'
import type { MemoryEvent, MemoryStoryline } from './types.js'

export interface CardPlayerInput {
  playerId: number
  name: string
  pressLevel: PressLevel
  position: 'F' | 'D' | 'G' | null
  role: string | null // clubRoleLabel
  deal: {
    typeText: string
    capText: string
    seasonsLeft: number
    state: 'active' | 'contract-year' | 'free-agent'
  } | null
  lastGame: { matchId: number; playedAt: Date } | null
}
export interface CardInputs {
  player: CardPlayerInput
  events: MemoryEvent[] // journal events whose subjects include the player
  storylines: MemoryStoryline[] // active storylines whose subjects include the player
  relationships: { reporter: ReporterId; level: RelLevel }[] // levels now, from listRelationships
}
export interface CardLine {
  kind: 'identity' | 'deal' | 'last_game' | 'storyline' | 'event' | 'relationship' | 'gm_note'
  text: string
  ref: string // stable key for de-duplication: 'storyline:12', 'gm_note:7', 'relationship:5:pettibone', 'deal:5'
}
export interface MemoryCard {
  subject: { kind: 'player'; playerId: number; name: string } | { kind: 'club' }
  lines: CardLine[]
  storylineIds: number[]
}

const CARD_STORYLINES = 3
const CARD_EVENTS = 2
const CARD_RECENT_DAYS = 30
const DAY_MS = 24 * 60 * 60 * 1000
const ROLE_MAX = 60

/** Storyline kinds that drive criticism: dropped for "Go easy" players. */
const CRITICAL_STORYLINE_KINDS: readonly string[] = ['slump', 'claim_contradicted', 'feud']
/** Event kinds that drive criticism: dropped for "Go easy" players. */
const CRITICAL_EVENT_KINDS: readonly string[] = [
  'slump',
  'claim_contradicted',
  'feud_started',
  'feud_healed',
]
/** Events with their own line type or a storyline/deal/relationship home: never shown as event lines. */
const NOT_EVENT_LINES: readonly string[] = [
  'absence_started',
  'return_game',
  'contract_year',
  'feud_started',
  'feud_healed',
  'gm_note',
  'club_finals_run_started',
  'club_finals_round_won',
  'club_finals_eliminated',
  'club_finals_won',
]

const POSITION_WORD = { F: 'forward', D: 'defenceman', G: 'goalie' } as const
const DEAL_STATE_WORDS = {
  active: 'running deal',
  'contract-year': 'last season of his deal',
  'free-agent': 'no running deal',
} as const

function isLive(s: MemoryStoryline, now: Date): boolean {
  if (s.closedByGm) return false
  if (s.ageOutAt !== null && s.ageOutAt.getTime() <= now.getTime()) return false
  // A resolved arc is only true to say when it is the recent Club Finals outcome. A resolved
  // absence, feud or contract year would state something that no longer holds.
  if (s.status === 'resolved' && s.kind !== 'club_finals') return false
  return true
}

function byScore(a: MemoryStoryline, b: MemoryStoryline): number {
  return (
    b.gmPriority - a.gmPriority ||
    b.importance - a.importance ||
    b.lastEventAt.getTime() - a.lastEventAt.getTime() ||
    a.id - b.id
  )
}

function eventLive(e: MemoryEvent, now: Date): boolean {
  if (e.expiresAt !== null && e.expiresAt.getTime() <= now.getTime()) return false
  return true
}

/** Relationship lines on one card: only the notable ones, the strongest first. */
const CARD_RELATIONSHIPS = 2
/** How far a notable level is from neutral. Warm and simmering are not notable. */
const RELATIONSHIP_STRENGTH: Partial<Record<RelLevel, number>> = {
  war: 3,
  glazing: 3,
  feud: 2,
  fan: 2,
}

export interface PlayerCardOptions {
  /** The writing or asking reporter: his own notable relationship with the player always stays. */
  reporter?: ReporterId | null
}

export function buildPlayerCard(
  inputs: CardInputs,
  now: Date,
  options: PlayerCardOptions = {},
): MemoryCard | null {
  const { player } = inputs
  if (player.pressLevel === 'out') return null
  const easy = player.pressLevel === 'easy'
  const names = new Map<number, string>([[player.playerId, player.name]])
  const lines: CardLine[] = []

  // identity
  const pos = player.position ? POSITION_WORD[player.position] : null
  const role = player.role ? player.role.trim().slice(0, ROLE_MAX) : null
  const detail = [pos, role].filter((x): x is string => !!x && x.length > 0).join(', ')
  lines.push({
    kind: 'identity',
    text: detail ? `${player.name} (${detail})` : player.name,
    ref: `identity:${player.playerId}`,
  })

  // storylines: top 3. A storyline that names anyone we have no name for (another player) is
  // dropped whole: a card never prints a name it was not given, so a "Leave me out" player stays out.
  const storylines = inputs.storylines
    .filter((s) => isLive(s, now))
    .filter((s) => s.subjectPlayerIds.every((id) => names.has(id)))
    .filter((s) => !easy || !CRITICAL_STORYLINE_KINDS.includes(s.kind))
    .sort(byScore)
    .slice(0, CARD_STORYLINES)
  for (const s of storylines) {
    lines.push({
      kind: 'storyline',
      text: renderStorylineLine(s, names, now),
      ref: `storyline:${s.id}`,
    })
  }

  // last game (the absence line already says it)
  const hasAbsence = storylines.some((s) => s.kind === 'absence')
  if (player.lastGame && !hasAbsence) {
    const days = nightDaysBetween(player.lastGame.playedAt, now)
    const ago = days <= 0 ? 'today' : days === 1 ? '1 day ago' : `${days} days ago`
    lines.push({
      kind: 'last_game',
      text: `Last game: ${nightLabel(nightKey(player.lastGame.playedAt))} (${ago})`,
      ref: `last_game:${player.playerId}`,
    })
  }

  // deal: state words and cap text only
  if (player.deal) {
    lines.push({
      kind: 'deal',
      text: `Deal: ${player.deal.typeText}, ${player.deal.capText} (${DEAL_STATE_WORDS[player.deal.state]})`,
      ref: `deal:${player.playerId}`,
    })
  }

  // relationships of note: feud or war, fan or glazing; at most two, the strongest first, and the
  // writer's own always kept. Easy players see the feud side as neutral, and neutral says nothing.
  const notable = inputs.relationships.flatMap((r) => {
    const level = easy ? levelForPress(r.level, 'easy') : r.level
    const strength = RELATIONSHIP_STRENGTH[level]
    const reporter = REPORTERS[r.reporter]?.name
    return strength === undefined || !reporter ? [] : [{ r, level, strength, reporter }]
  })
  const own = notable.filter((n) => n.r.reporter === options.reporter)
  const others = notable
    .filter((n) => n.r.reporter !== options.reporter)
    .sort((a, b) => b.strength - a.strength || a.r.reporter.localeCompare(b.r.reporter))
  for (const n of [...own, ...others].slice(0, Math.max(CARD_RELATIONSHIPS, own.length))) {
    lines.push({
      kind: 'relationship',
      text: `${n.reporter} and ${player.name}: ${REL_LABELS[n.level]}`,
      ref: `relationship:${player.playerId}:${n.r.reporter}`,
    })
  }

  // GM notes (persist until they expire); a critical note is dropped for "Go easy"
  const linked = new Set(inputs.storylines.flatMap((s) => s.eventIds))
  const usable = inputs.events
    .filter((e) => eventLive(e, now))
    .filter((e) => e.subjectPlayerIds.every((id) => names.has(id)))
  for (const e of usable.filter((x) => x.kind === 'gm_note')) {
    if (easy && e.data.critical === true) continue
    const text = renderEventLine(e, names, now)
    if (text === null) continue
    const noteId = typeof e.data.noteId === 'number' ? e.data.noteId : e.id
    lines.push({ kind: 'gm_note', text: `GM note: ${text}`, ref: `gm_note:${noteId}` })
  }

  // recent other events (claims and the reserved kinds), only when no storyline already tells them
  const recentSince = now.getTime() - CARD_RECENT_DAYS * DAY_MS
  const eventLines: CardLine[] = []
  const events = usable
    .filter((e) => !NOT_EVENT_LINES.includes(e.kind) && !linked.has(e.id))
    .filter((e) => e.occurredAt.getTime() >= recentSince)
    .filter((e) => !easy || !CRITICAL_EVENT_KINDS.includes(e.kind))
    .sort((a, b) => b.importance - a.importance || b.occurredAt.getTime() - a.occurredAt.getTime())
  for (const e of events) {
    if (eventLines.length >= CARD_EVENTS) break
    const text = renderEventLine(e, names, now)
    if (text !== null) eventLines.push({ kind: 'event', text, ref: `event:${e.id}` })
  }
  // events sit before the relationship and GM-note lines so they are not the first thing cut
  const firstTail = lines.findIndex((l) => l.kind === 'relationship' || l.kind === 'gm_note')
  if (firstTail === -1) lines.push(...eventLines)
  else lines.splice(firstTail, 0, ...eventLines)

  return {
    subject: { kind: 'player', playerId: player.playerId, name: player.name },
    lines,
    storylineIds: storylines.map((s) => s.id),
  }
}

export interface ClubCardInputs {
  seasonLabel: string | null
  storylines: MemoryStoryline[]
  events: MemoryEvent[]
}

const CLUB_STORYLINES = 3

/** A title beats every elimination; a deeper round beats a shallower one. */
function finishRank(e: MemoryEvent): number {
  if (e.kind === 'club_finals_won') return 1000
  return typeof e.data.round === 'number' ? e.data.round : 0
}

/** The club's best Club Finals finish (D14); a run closed by the season end is never a finish. */
export function bestFinalsFinish(events: readonly MemoryEvent[]): MemoryEvent | undefined {
  return events
    .filter(
      (e) =>
        (e.kind === 'club_finals_eliminated' || e.kind === 'club_finals_won') &&
        !isFinalsClosed(e) &&
        (e.trust === 'fact' || e.trust === 'confirmed'),
    )
    .sort(
      (a, b) =>
        finishRank(b) - finishRank(a) ||
        b.occurredAt.getTime() - a.occurredAt.getTime() ||
        b.id - a.id,
    )[0]
}

export function buildClubCard(inputs: ClubCardInputs, now: Date): MemoryCard {
  const lines: CardLine[] = []
  const names: ReadonlyMap<number, string> = new Map()

  if (inputs.seasonLabel) {
    lines.push({
      kind: 'identity',
      text: `The club, ${inputs.seasonLabel}`,
      ref: 'identity:club',
    })
  }

  // D14: the best Club Finals finish of the club season, with no age limit. A run closed by the
  // season end is not a finish: it never takes this line.
  const terminal = bestFinalsFinish(inputs.events)
  let terminalAttempt: number | null = null
  if (terminal) {
    const text = renderEventLine(terminal, names, now)
    if (text !== null) {
      terminalAttempt = clubFinalsAttempt(terminal)
      lines.push({ kind: 'event', text, ref: `event:${terminal.id}` })
    }
  }

  // Club storylines never carry a player name: a storyline with a player subject is not club-wide.
  const storylines = inputs.storylines
    .filter((s) => isLive(s, now))
    .filter((s) => s.subjectClub && s.subjectPlayerIds.length === 0)
    .filter(
      (s) =>
        !(
          s.kind === 'club_finals' &&
          terminalAttempt !== null &&
          clubFinalsAttempt(s) === terminalAttempt
        ),
    )
    .sort(byScore)
    .slice(0, CLUB_STORYLINES)
  for (const s of storylines) {
    lines.push({
      kind: 'storyline',
      text: renderStorylineLine(s, names, now),
      ref: `storyline:${s.id}`,
    })
  }
  return { subject: { kind: 'club' }, lines, storylineIds: storylines.map((s) => s.id) }
}
