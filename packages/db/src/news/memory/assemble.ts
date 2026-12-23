// Per-writer memory assembly (assembleMemory). Pure: no I/O, no clock (the caller passes `now`).
//
// Order: collect candidate storylines -> naming, press-level and duplicate filters -> rank (task 5)
// -> caps -> build cards (task 6) -> render -> char cap -> numbers.
//
// Storylines are listed once, in `storylines`. The card builder prints its own storyline lines;
// those are stripped here so one storyline never appears twice and the per-writer cap holds.
import type { PressLevel } from '../../schema/press-levels.js'
import { nightKey } from '../keys.js'
import type { ReporterId } from '../reporters.js'
import {
  bestFinalsFinish,
  buildClubCard,
  buildPlayerCard,
  type CardInputs,
  type ClubCardInputs,
  type MemoryCard,
} from './card.js'
import { addNightDays } from './dates.js'
import { rankStorylines } from './rank.js'
import {
  clubFinalsAttempt,
  numbersOfText,
  renderCard,
  renderEventLine,
  renderStorylineLine,
} from './render.js'
import {
  MEMORY_LIMITS,
  type MemoryEvent,
  type MemoryStoryline,
  type MemoryWriter,
  type StorylineKind,
} from './types.js'

/**
 * Naming rule (operator, 2026-11-29, replacing spec 9.5's "not live in step 1"): a member who is not
 * in this game or conversation MAY be named when the line about him is TRUSTED: a GM storyline
 * (admin-written) or a data-derived storyline (absence, return, contract year, feud, Club Finals).
 * A `claim` or `contradicted` line about him (claim_contradicted, and the reserved slump,
 * position change, streak and record kinds) stays out of other writers (step 2 keeps this rule:
 * claim_contradicted is not on the list below). His own interview and scrum still get it.
 * "Leave me out" players are never named, whatever the kind.
 */
export const ABSENT_MEMBER_TRUSTED_KINDS: readonly StorylineKind[] = [
  'absence',
  'return',
  'contract_year',
  'feud',
  'club_finals',
  'gm',
  // story editor (spec 5.4, "facts everywhere"): a front-office story fact and the two data rules
  'lore',
  'new_member',
  'fact_conflict',
]

/**
 * Where a writer's text is shown. Site: the website (game articles, nights, weeks; the game
 * posts, which the site's /news page shows on The Wire; the interview questions, which the
 * interview article prints as written). Discord: scrums and replies. Banter and #chel chat
 * claims (crude risk) reach Discord writers only.
 */
export type MemoryDestination = 'site' | 'discord'

const SITE_WRITERS: readonly MemoryWriter[] = [
  'game_post',
  'game_article',
  'night',
  'week',
  'interview',
]

export function destinationOfWriter(writer: MemoryWriter): MemoryDestination {
  return SITE_WRITERS.includes(writer) ? 'site' : 'discord'
}

/** The prefix of a banter line: chat mood, never a fact. */
export const BANTER_PREFIX = 'Chat mood (banter, not fact):'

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
  /** Where the text is shown: site writers never get banter or a #chel chat claim. */
  destination: MemoryDestination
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
  /** Gamertag and nicknames (news_player_aliases) by player id: more names the GM-text scan knows. */
  nameAliases?: ReadonlyMap<number, readonly string[]>
}
export interface MemoryForWriter {
  cards: { playerId: number | null; name: string; text: string }[] // playerId null = the club card
  storylines: { id: number; text: string }[]
  numbers: number[] // every number of the text above (for the fact check)
  offeredStorylineIds: number[]
  blocked: { storylineId: number; reason: 'absent_member' | 'out' | 'duplicate' | 'cap' }[]
  /**
   * Site names of the players the printed lines name (full name, first name, gamertag or nickname).
   * The fact check accepts exactly these names besides the sheet's, and only for this writer.
   */
  namedPlayers?: string[]
  /**
   * Printed lines that are a "<Name> says ..." claim line or a contradicted-claim storyline.
   * Zero means the claim voicing rules need not be added to the prompt.
   */
  claimLineCount: number
  /**
   * Chat mood lines ("Chat mood (banter, not fact): ..."), Discord writers only, at most 2, from
   * tonight and last night. Printed after the storylines; never fact-check material.
   */
  banter?: string[]
  /**
   * The printed text of every #chel chat line this writer got (a chat claim line, a banter
   * line without its prefix). The crude check may pass a crude word inside a quote of one.
   * Always empty for site writers.
   */
  chatQuotes?: string[]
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

export function storylineCap(writer: MemoryWriter): number {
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
      return MEMORY_LIMITS.replyStorylines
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

/** Story-fact statuses that keep a player out or cut him: never for a "Go easy" player. */
const CRITICAL_FACT_STATUSES: readonly unknown[] = ['suspended', 'sent_down', 'injured', 'released']

/** A claim from the #chel chat (story editor), stored or contradicted. */
const isChatClaim = (e: MemoryEvent): boolean => e.kind === 'claim' && e.source === 'chel_chat'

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

/** Every way a text may name a player: site name, its first word, gamertag and nicknames. */
function nameVariants(name: string, aliases: readonly string[] | undefined): string[] {
  const first = name.trim().split(/\s+/)[0] ?? ''
  return [name, first.length >= 3 ? first : '', ...(aliases ?? [])].filter(
    (v) => v.trim().length >= 2,
  )
}

export function assembleMemory(args: AssembleArgs): MemoryForWriter {
  const { writer, now, reporter, already } = args
  const discord = args.destination === 'discord'
  const isAsk = ASK_WRITERS.includes(writer)
  const conv = args.conversationPlayerId

  // in the game or the conversation: the only people whose OWN lines (cards, claims) reach a writer
  const inScene = (id: number): boolean => args.sheetPlayerIds.has(id) || id === conv
  const pressOf = new Map<number, PressLevel>()
  const nameOf = new Map<number, string>()
  for (const c of args.playerCards) {
    pressOf.set(c.player.playerId, c.player.pressLevel)
    nameOf.set(c.player.playerId, c.player.name)
  }
  // names a writer may print: every known member who is not "out" (a member not in the scene is
  // named only through a trusted line, see ABSENT_MEMBER_TRUSTED_KINDS)
  const printable = new Map<number, string>()
  for (const [id, name] of nameOf) {
    if (pressOf.get(id) !== 'out') printable.set(id, name)
  }
  // "Leave me out" players: every spelling a GM text may use for them
  const outVariants = [...nameOf]
    .filter(([id]) => pressOf.get(id) === 'out')
    .map(([id, name]) => ({ id, variants: nameVariants(name, args.nameAliases?.get(id)) }))
  const outMentioned = (text: string): number | undefined =>
    outVariants.find((o) => o.variants.some((v) => mentions(text, v)))?.id

  const partner = isAsk ? (conv ?? args.focusPlayerIds[0] ?? null) : null

  // ---- 1. candidate storylines (union by id) ----
  const byId = new Map<number, MemoryStoryline>()
  for (const c of args.playerCards) for (const s of c.storylines) byId.set(s.id, s)
  for (const s of args.clubStorylines) byId.set(s.id, s)
  for (const s of args.club.storylines) byId.set(s.id, s)

  const blocked: Blocked[] = []
  const eligible: MemoryStoryline[] = []

  // the best Club Finals finish sits on the club card; its own storyline would repeat it
  const terminal = bestFinalsFinish(args.club.events)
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
    if (
      s.subjectPlayerIds.some((id) => !inScene(id)) &&
      !ABSENT_MEMBER_TRUSTED_KINDS.includes(s.kind)
    ) {
      blocked.push({ storylineId: s.id, reason: 'absent_member' })
      continue
    }
    const easySubject = s.subjectPlayerIds.some((id) => pressOf.get(id) === 'easy')
    if (easySubject && (CRITICAL_KINDS.includes(s.kind) || s.data.critical === true)) {
      blocked.push({ storylineId: s.id, reason: 'out' })
      continue
    }
    if (s.kind === 'gm') {
      // admin-typed text may name anyone: it may name an absent member, never an "out" player
      if (outMentioned(`${s.title} ${s.angle}`) !== undefined) {
        blocked.push({ storylineId: s.id, reason: 'out' })
        continue
      }
    }
    if (s.kind === 'lore' || s.kind === 'fact_conflict') {
      // model-written story text: never an "out" player by name
      const summary = typeof s.data.summary === 'string' ? s.data.summary : ''
      if (outMentioned(`${s.title} ${summary}`) !== undefined) {
        blocked.push({ storylineId: s.id, reason: 'out' })
        continue
      }
    }
    // a contradicted #chel chat claim (its event key is `story:...`): Discord writers only
    if (
      !discord &&
      s.kind === 'claim_contradicted' &&
      typeof s.data.claimKey === 'string' &&
      s.data.claimKey.startsWith('story:')
    ) {
      continue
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
  const eventsById = new Map<number, MemoryEvent>()
  for (const c of args.playerCards) for (const e of c.events) eventsById.set(e.id, e)
  const selectedFor = (id: number): MemoryStoryline[] =>
    selected.filter((s) => s.subjectPlayerIds.includes(id))

  for (const id of focus) {
    if (cards.length >= playerCap(writer)) break
    const input = cardById.get(id)
    if (!input || !printable.has(id)) continue
    const card = buildPlayerCard(
      {
        ...input,
        // a site writer: no #chel chat claim, so it takes no event slot of the card either
        events: discord ? input.events : input.events.filter((e) => !isChatClaim(e)),
        storylines: selectedFor(id),
        relationships: isAsk
          ? []
          : input.relationships.filter(
              (r) => !already.relationshipPairs.has(`${id}:${r.reporter}`),
            ),
      },
      now,
      { reporter },
    )
    if (card === null) continue
    const text = renderCleanCard(card, (line) => {
      if (line.kind === 'storyline') return false
      if (line.kind === 'event') {
        // a claim line about a member who is not in the scene never reaches this writer
        const ev = eventsById.get(Number(line.ref.split(':')[1]))
        if (ev && ev.kind === 'claim' && ev.subjectPlayerIds.some((pid) => !inScene(pid))) {
          return false
        }
        // a #chel chat claim (crude risk) never reaches a site writer
        if (ev && !discord && isChatClaim(ev)) return false
        // a "Go easy" player: no story line that keeps him out
        if (
          ev &&
          (ev.kind === 'story_fact' || ev.kind === 'fact_conflict') &&
          CRITICAL_FACT_STATUSES.includes(ev.data.status) &&
          ev.subjectPlayerIds.some((pid) => pressOf.get(pid) === 'easy')
        ) {
          return false
        }
        // admin-added events may name anyone, never an "out" player
        return outMentioned(line.text) === undefined
      }
      if (line.kind === 'deal') return !already.contractPlayerIds.has(id)
      if (line.kind === 'gm_note') {
        const noteId = Number(line.ref.split(':')[1])
        if (already.gmNoteIds.has(noteId)) return false
        // admin text: it may name an absent member, never an "out" player
        return outMentioned(line.text) === undefined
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

  // ---- 4. banter (Discord writers only): chat mood, never a fact ----
  const banter = discord ? pickBanter(args, now, inScene, pressOf, nameOf, outMentioned) : []

  // ---- 5. render storylines, then the char cap (banter goes first, then the club card) ----
  const lines = selected.map((s) => ({ id: s.id, text: renderStorylineLine(s, printable, now) }))
  const limit = charCap(writer)
  const total = (): number =>
    [...cards.map((c) => c.text), ...lines.map((l) => l.text), ...banter.map((b) => b.text)].join(
      '\n',
    ).length
  while (total() > limit && (banter.length > 0 || cards.length > 0 || lines.length > 0)) {
    const clubIdx = cards.findIndex((c) => c.playerId === null)
    if (banter.length > 0) {
      banter.pop()
    } else if (clubIdx !== -1) {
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
  const joined = all.join('\n')
  // claim lines still printed after the cap: "says" event lines (matched by their rendered text)
  // plus contradicted-claim storylines
  const saysLines = new Set<string>()
  for (const c of args.playerCards) {
    for (const e of c.events) {
      if (e.kind !== 'claim' || e.trust !== 'claim') continue
      const text = renderEventLine(e, new Map([[c.player.playerId, c.player.name]]), now)
      if (text !== null) saysLines.add(text)
    }
  }
  // the #chel chat lines still printed: chat claim lines on the cards, then the banter lines
  const chatClaimLines = new Set<string>()
  for (const c of args.playerCards) {
    for (const e of c.events) {
      if (!isChatClaim(e)) continue
      const text = renderEventLine(e, new Map([[c.player.playerId, c.player.name]]), now)
      if (text !== null) chatClaimLines.add(text)
    }
  }
  const chatQuotes = discord
    ? [
        ...cards.flatMap((c) => c.text.split('\n').filter((l) => chatClaimLines.has(l))),
        ...banter.map((b) => b.quote),
      ]
    : []
  const kindOf = new Map(selected.map((s) => [s.id, s.kind]))
  const claimLineCount =
    cards.reduce((n, c) => n + c.text.split('\n').filter((l) => saysLines.has(l)).length, 0) +
    lines.filter((l) => kindOf.get(l.id) === 'claim_contradicted').length
  const namedPlayers = [...printable]
    .filter(([id, name]) =>
      nameVariants(name, args.nameAliases?.get(id)).some((v) => mentions(joined, v)),
    )
    .map(([, name]) => name)
  return {
    cards,
    storylines: lines,
    numbers: numbersOfText(all.join('\n')),
    offeredStorylineIds: lines.map((l) => l.id),
    blocked,
    namedPlayers,
    claimLineCount,
    banter: banter.map((b) => b.text),
    chatQuotes,
    chars: [joined, ...banter.map((b) => b.text)].filter((t) => t.length > 0).join('\n').length,
  }
}

/**
 * Banter for a Discord writer: `chat_banter` events of tonight and last night (nightKey), newest
 * first, at most 2. Never about, and never naming, a member who is not in the scene, an "out" or
 * a "Go easy" player (mood can sting; the subject ids and the text are both checked).
 */
function pickBanter(
  args: AssembleArgs,
  now: Date,
  inScene: (id: number) => boolean,
  pressOf: ReadonlyMap<number, PressLevel>,
  nameOf: ReadonlyMap<number, string>,
  outMentioned: (text: string) => number | undefined,
): { text: string; quote: string }[] {
  const tonight = nightKey(now)
  const nights = new Set<string>()
  for (let i = 0; i < MEMORY_LIMITS.banterNights; i++) nights.add(addNightDays(tonight, -i))
  const byId = new Map<number, MemoryEvent>()
  for (const e of [...args.playerCards.flatMap((c) => c.events), ...args.club.events]) {
    if (e.kind === 'chat_banter' && e.trust === 'banter') byId.set(e.id, e)
  }
  const ok = (id: number): boolean => nameOf.has(id) && pressOf.get(id) === 'full' && inScene(id)
  const out: { text: string; quote: string }[] = []
  const pool = [...byId.values()].sort(
    (a, b) => b.occurredAt.getTime() - a.occurredAt.getTime() || b.id - a.id,
  )
  for (const e of pool) {
    if (out.length >= MEMORY_LIMITS.banterLines) break
    if (e.expiresAt !== null && e.expiresAt.getTime() <= now.getTime()) continue
    if (e.night === null || !nights.has(e.night)) continue
    if (e.data.offLimits === true) continue
    if (!e.subjectPlayerIds.every(ok)) continue
    const quote = e.summary.trim()
    if (quote.length === 0 || outMentioned(quote) !== undefined) continue
    const namesOther = [...nameOf].some(
      ([id, name]) =>
        !ok(id) && nameVariants(name, args.nameAliases?.get(id)).some((v) => mentions(quote, v)),
    )
    if (namesOther) continue
    out.push({ text: `${BANTER_PREFIX} ${quote}`, quote })
  }
  return out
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
