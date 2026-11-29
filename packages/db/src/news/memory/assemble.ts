// Per-writer memory assembly (assembleMemory). Pure: no I/O, no clock (the caller passes `now`).
//
// Order: collect candidate storylines -> naming, press-level and duplicate filters -> rank (task 5)
// -> caps -> build cards (task 6) -> render -> char cap -> numbers.
//
// Storylines are listed once, in `storylines`. The card builder prints its own storyline lines;
// those are stripped here so one storyline never appears twice and the per-writer cap holds.
import type { PressLevel } from '../../schema/press-levels.js'
import type { ReporterId } from '../reporters.js'
import {
  buildClubCard,
  buildPlayerCard,
  type CardInputs,
  type ClubCardInputs,
  type MemoryCard,
} from './card.js'
import { rankStorylines } from './rank.js'
import { clubFinalsAttempt, numbersOfText, renderCard, renderStorylineLine } from './render.js'
import { MEMORY_LIMITS, type MemoryStoryline, type MemoryWriter } from './types.js'

/** Spec 9.5: "may name an absent member" does not go live in step 1; it flips in step 2 with the claim trust rules. */
export const ABSENT_NAMING_LIVE = false

export interface AlreadyGiven {
  pinnedStorylineKey: string | null // 'gm:pin:<id>' when the writer already gets the pinned block
  relationshipPairs: ReadonlySet<string> // `${playerId}:${reporter}` already told (RelationshipStory or relationshipLine)
  clubFinalsAttempts: ReadonlySet<string> // `${titleId}:${attempt}` already in the writer's finals block or notes
  returnPlayerIds: ReadonlySet<number> // sheet line already has returnAfterDays
  contractPlayerIds: ReadonlySet<number> // sheet line already has a contract object
  gmNoteIds: ReadonlySet<number> // GM notes already in the press room or desk notes
}
export interface AssembleArgs {
  writer: MemoryWriter
  now: Date
  reporter: ReporterId | null // the writing or asking reporter
  sheetPlayerIds: ReadonlySet<number> // people on the fact sheet (never "out")
  focusPlayerIds: number[] // ordered: players in the top facts, or the one conversation partner
  conversationPlayerId: number | null // scrum, interview, reply: always allowed by name
  playerCards: CardInputs[] // one per candidate player
  club: ClubCardInputs
  clubStorylines: MemoryStoryline[] // club-wide and subject-less storylines
  coveredLast7d: ReadonlyMap<number, number>
  already: AlreadyGiven
}
export interface MemoryForWriter {
  cards: { playerId: number | null; name: string; text: string }[] // playerId null = the club card
  storylines: { id: number; text: string }[]
  numbers: number[] // every number of the text above (for the fact check)
  offeredStorylineIds: number[]
  blocked: { storylineId: number; reason: 'absent_member' | 'out' | 'duplicate' | 'cap' }[]
  chars: number
}

type Blocked = MemoryForWriter['blocked'][number]

const ASK_WRITERS: readonly MemoryWriter[] = ['scrum', 'interview', 'reply']
const CLUB_CARD_WRITERS: readonly MemoryWriter[] = ['game_post', 'game_article', 'night', 'week']
/** Storyline kinds that drive criticism: never for a "Go easy" player (same list as the card builder). */
const CRITICAL_KINDS: readonly string[] = ['slump', 'claim_contradicted', 'feud']

function playerCap(writer: MemoryWriter): number {
  switch (writer) {
    case 'game_post':
    case 'game_article':
      return MEMORY_LIMITS.gamePlayers
    case 'night':
    case 'week':
      return 6
    default:
      return 1
  }
}

function storylineCap(writer: MemoryWriter): number {
  switch (writer) {
    case 'game_post':
    case 'game_article':
      return MEMORY_LIMITS.gameStorylines
    case 'night':
    case 'week':
      return MEMORY_LIMITS.nightStorylines
    case 'scrum':
    case 'interview':
      return MEMORY_LIMITS.askStorylines
    case 'reply':
      return 0
  }
}

function charCap(writer: MemoryWriter): number {
  switch (writer) {
    case 'game_post':
    case 'game_article':
      return MEMORY_LIMITS.blockChars.game
    case 'night':
    case 'week':
      return MEMORY_LIMITS.blockChars.article
    case 'scrum':
    case 'interview':
      return MEMORY_LIMITS.blockChars.ask
    case 'reply':
      return MEMORY_LIMITS.blockChars.reply
  }
}

function isLive(s: MemoryStoryline, now: Date): boolean {
  if (s.closedByGm) return false
  if (s.ageOutAt !== null && s.ageOutAt.getTime() <= now.getTime()) return false
  if (s.status === 'resolved' && s.kind !== 'club_finals') return false
  return true
}

/** `${titleId}:${attempt}` of a Club Finals storyline (key `club_finals:<titleId>:<attempt>`). */
function finalsKeyOf(s: MemoryStoryline): string | null {
  const parts = s.dedupeKey.split(':')
  const attempt = clubFinalsAttempt(s)
  if (parts[1] === undefined || attempt === null) return null
  return `${parts[1]}:${attempt}`
}

function escapeRegExp(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}
function mentions(text: string, name: string): boolean {
  const n = name.trim()
  if (n.length < 2) return false
  return new RegExp(`(?<![\\w])${escapeRegExp(n)}(?![\\w])`, 'i').test(text)
}

export function assembleMemory(args: AssembleArgs): MemoryForWriter {
  const { writer, now, reporter, already } = args
  const isAsk = ASK_WRITERS.includes(writer)
  const conv = args.conversationPlayerId

  const allowed = (id: number): boolean =>
    args.sheetPlayerIds.has(id) || id === conv || ABSENT_NAMING_LIVE
  const pressOf = new Map<number, PressLevel>()
  const nameOf = new Map<number, string>()
  for (const c of args.playerCards) {
    pressOf.set(c.player.playerId, c.player.pressLevel)
    nameOf.set(c.player.playerId, c.player.name)
  }
  // names a writer may print: allowed and not "out"
  const printable = new Map<number, string>()
  for (const [id, name] of nameOf) {
    if (allowed(id) && pressOf.get(id) !== 'out') printable.set(id, name)
  }

  const partner = isAsk ? (conv ?? args.focusPlayerIds[0] ?? null) : null

  // ---- 1. candidate storylines (union by id) ----
  const byId = new Map<number, MemoryStoryline>()
  for (const c of args.playerCards) for (const s of c.storylines) byId.set(s.id, s)
  for (const s of args.clubStorylines) byId.set(s.id, s)
  for (const s of args.club.storylines) byId.set(s.id, s)

  const blocked: Blocked[] = []
  const eligible: MemoryStoryline[] = []

  // the latest Club Finals outcome sits on the club card; its own storyline would repeat it
  const terminal = args.club.events
    .filter(
      (e) =>
        (e.kind === 'club_finals_eliminated' || e.kind === 'club_finals_won') &&
        (e.trust === 'fact' || e.trust === 'confirmed'),
    )
    .sort((a, b) => b.occurredAt.getTime() - a.occurredAt.getTime() || b.id - a.id)[0]
  const terminalAttempt = terminal ? clubFinalsAttempt(terminal) : null

  for (const s of [...byId.values()].sort((a, b) => a.id - b.id)) {
    if (!isLive(s, now)) continue
    if (storylineCap(writer) === 0) continue
    const clubWide = s.subjectPlayerIds.length === 0
    if (isAsk) {
      // askers: the partner's storylines, and the GM storyline (the pinned one is told through memory)
      const touchesPartner = partner !== null && s.subjectPlayerIds.includes(partner)
      if (!touchesPartner && !(clubWide && s.kind === 'gm')) continue
    }
    if (s.kind === 'feud' && (reporter === null || s.subjectReporter !== reporter)) continue

    // press level and naming rule
    const outId = s.subjectPlayerIds.find((id) => pressOf.get(id) === 'out' || !nameOf.has(id))
    if (outId !== undefined) {
      blocked.push({ storylineId: s.id, reason: 'out' })
      continue
    }
    if (s.subjectPlayerIds.some((id) => !allowed(id))) {
      blocked.push({ storylineId: s.id, reason: 'absent_member' })
      continue
    }
    const easySubject = s.subjectPlayerIds.some((id) => pressOf.get(id) === 'easy')
    if (easySubject && (CRITICAL_KINDS.includes(s.kind) || s.data.critical === true)) {
      blocked.push({ storylineId: s.id, reason: 'out' })
      continue
    }
    if (s.kind === 'gm') {
      // admin-typed text may name anyone; scan it for the players we know and must not name
      const text = `${s.title} ${s.angle}`
      const hit = [...nameOf].find(([id, name]) => !printable.has(id) && mentions(text, name))
      if (hit) {
        blocked.push({
          storylineId: s.id,
          reason: pressOf.get(hit[0]) === 'out' ? 'out' : 'absent_member',
        })
        continue
      }
    }

    // duplicates of lines this writer already gets (spec 9.1)
    const finalsKey = s.kind === 'club_finals' ? finalsKeyOf(s) : null
    const duplicate =
      (already.pinnedStorylineKey !== null && s.dedupeKey === already.pinnedStorylineKey) ||
      (finalsKey !== null && already.clubFinalsAttempts.has(finalsKey)) ||
      (s.kind === 'club_finals' &&
        terminalAttempt !== null &&
        clubFinalsAttempt(s) === terminalAttempt &&
        CLUB_CARD_WRITERS.includes(writer)) ||
      (s.kind === 'return' && s.subjectPlayerIds.some((id) => already.returnPlayerIds.has(id))) ||
      (s.kind === 'feud' &&
        s.subjectPlayerIds.some((id) => already.relationshipPairs.has(`${id}:${reporter}`)))
    if (duplicate) {
      blocked.push({ storylineId: s.id, reason: 'duplicate' })
      continue
    }
    eligible.push(s)
  }

  // ---- 2. rank and cap ----
  const scope = new Set<number>(args.focusPlayerIds)
  if (conv !== null) scope.add(conv)
  let ranked = rankStorylines(
    eligible,
    { now, subjectsInScope: scope, coveredLast7d: args.coveredLast7d },
    eligible.length,
  )
  if (writer === 'interview') {
    // absence and return first, then the rest, each group keeping its rank order
    const first = ranked.filter((s) => s.kind === 'absence' || s.kind === 'return')
    ranked = [...first, ...ranked.filter((s) => s.kind !== 'absence' && s.kind !== 'return')]
  }
  const cap = storylineCap(writer)
  const selected = ranked.slice(0, cap)
  for (const s of ranked.slice(cap)) blocked.push({ storylineId: s.id, reason: 'cap' })

  // ---- 3. cards ----
  const cardById = new Map(args.playerCards.map((c) => [c.player.playerId, c]))
  const focus = isAsk ? (partner === null ? [] : [partner]) : [...new Set(args.focusPlayerIds)]
  const cards: MemoryForWriter['cards'] = []
  const selectedFor = (id: number): MemoryStoryline[] =>
    selected.filter((s) => s.subjectPlayerIds.includes(id))

  for (const id of focus) {
    if (cards.length >= playerCap(writer)) break
    const input = cardById.get(id)
    if (!input || !printable.has(id)) continue
    const card = buildPlayerCard(
      {
        ...input,
        storylines: selectedFor(id),
        relationships: isAsk
          ? []
          : input.relationships.filter(
              (r) => !already.relationshipPairs.has(`${id}:${r.reporter}`),
            ),
      },
      now,
    )
    if (card === null) continue
    const text = renderCleanCard(card, (line) => {
      if (line.kind === 'storyline') return false
      if (line.kind === 'deal') return !already.contractPlayerIds.has(id)
      if (line.kind === 'gm_note') {
        const noteId = Number(line.ref.split(':')[1])
        if (already.gmNoteIds.has(noteId)) return false
        // admin text: do not let a note carry a name we must not print
        return ![...nameOf].some(
          ([other, name]) => other !== id && !printable.has(other) && mentions(line.text, name),
        )
      }
      return true
    })
    if (text !== null) {
      cards.push({ playerId: id, name: input.player.name, text })
    }
  }

  if (CLUB_CARD_WRITERS.includes(writer)) {
    const clubWide = selected.filter((s) => s.subjectPlayerIds.length === 0 && s.subjectClub)
    const card = buildClubCard({ ...args.club, storylines: clubWide }, now)
    const text = renderCleanCard(card, (line) => line.kind !== 'storyline')
    if (text !== null) cards.push({ playerId: null, name: 'The club', text })
  }

  // ---- 4. render storylines, then the char cap ----
  const lines = selected.map((s) => ({ id: s.id, text: renderStorylineLine(s, printable, now) }))
  const limit = charCap(writer)
  const total = (): number =>
    [...cards.map((c) => c.text), ...lines.map((l) => l.text)].join('\n').length
  while (total() > limit && (cards.length > 0 || lines.length > 0)) {
    const clubIdx = cards.findIndex((c) => c.playerId === null)
    if (clubIdx !== -1) {
      cards.splice(clubIdx, 1)
    } else if (lines.length > 0) {
      const gone = lines.pop()!
      blocked.push({ storylineId: gone.id, reason: 'cap' })
    } else if (cards.length > 1) {
      cards.pop()
    } else {
      // one card left: cut whole lines from its end; drop it if one line is still too long
      const last = cards[0]!
      const parts = last.text.split('\n')
      parts.pop()
      if (parts.length === 0) cards.pop()
      else last.text = parts.join('\n')
    }
  }

  const all = [...cards.map((c) => c.text), ...lines.map((l) => l.text)]
  return {
    cards,
    storylines: lines,
    numbers: numbersOfText(all.join('\n')),
    offeredStorylineIds: lines.map((l) => l.id),
    blocked,
    chars: all.join('\n').length,
  }
}

/** The card text after a line filter, or null when only the identity line is left (nothing to add). */
function renderCleanCard(
  card: MemoryCard,
  keep: (line: MemoryCard['lines'][number]) => boolean,
): string | null {
  const lines = card.lines.filter(keep)
  if (!lines.some((l) => l.kind !== 'identity')) return null
  const text = renderCard({ ...card, lines })
  return text.length > 0 ? text : null
}
