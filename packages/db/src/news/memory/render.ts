// Line and card rendering, numbersOfText. Pure: no I/O.
//
// Digits in a rendered line come only from the stored `data` and from the day count against
// `now` (so "days away" is always fresh and checkable). Trust rules live here:
//   fact / confirmed  -> plain text
//   claim             -> always attributed ("<name> says ...")
//   contradicted      -> never plain; only a storyline may say "he says X, the data says not"
//   rejected          -> never reaches a writer
import { nightKey, nightLabel } from '../keys.js'
import { REPORTERS, type ReporterId } from '../reporters.js'
import type { ClaimEvidenceSummary, ClaimGroup, ClaimStat } from './claim-types.js'
import { nightDaysBetween } from './dates.js'
import { MEMORY_LIMITS, type MemoryEvent, type MemoryStoryline } from './types.js'
import type { MemoryCard } from './card.js'

const STORYLINE_FALLBACK_NAME = 'a club member'

/**
 * Story facts from the #chel chat are the club's made-up story, never real life (spec 5.4).
 * Every lore and conflict line starts with this.
 */
export const IN_STORY_PREFIX = "In the club's story:"

/** "Played while out" words per status. */
const OUT_STATUS_WORDS: Record<string, string> = {
  suspended: 'suspended',
  sent_down: 'sent down',
  injured: 'on IR',
}

/**
 * "Played while out", for the storyline and the card event line alike. The night is a label
 * ("Sunday, November 22"), never the ISO date of the stored summary.
 */
function conflictText(
  ids: number[],
  names: ReadonlyMap<number, string>,
  d: Record<string, unknown>,
): string {
  const who = ids.map((id) => names.get(id)).filter((n): n is string => n !== undefined)
  const subject = who.length > 0 ? who.join(' and ') : STORYLINE_FALLBACK_NAME
  const status = str(d.status)
  const word = (status === null ? undefined : OUT_STATUS_WORDS[status]) ?? 'out'
  const night = str(d.night)
  const when = night === null ? '' : ` on ${nightLabel(night)}`
  return `${IN_STORY_PREFIX} ${subject} ${who.length > 1 ? 'were' : 'was'} ${word} but played${when}`
}

/** A UTC instant that always falls inside the given Edmonton night (13:00 or 14:00 local). */
export function dateOfNight(night: string): Date {
  return new Date(`${night}T20:00:00Z`)
}

function str(v: unknown): string | null {
  return typeof v === 'string' && v.trim().length > 0 ? v.trim() : null
}
function num(v: unknown): number | null {
  return typeof v === 'number' && Number.isFinite(v) ? v : null
}

function nameOf(ids: number[], names: ReadonlyMap<number, string>): string | null {
  const id = ids[0]
  return id === undefined ? null : (names.get(id) ?? null)
}

function reporterName(id: ReporterId | null): string | null {
  return id === null ? null : (REPORTERS[id]?.name ?? null)
}

/**
 * The attempt number of a Club Finals event or storyline: `data.attempt`, else the third part of
 * the dedupe key (`finals_xxx:<titleId>:<attempt>[:<round>]`, `club_finals:<titleId>:<attempt>`).
 */
export function clubFinalsAttempt(e: {
  data: Record<string, unknown>
  dedupeKey: string
}): number | null {
  const fromData = num(e.data.attempt)
  if (fromData !== null) return fromData
  const raw = e.dedupeKey.split(':')[2]
  const n = raw === undefined ? NaN : Number(raw)
  return Number.isInteger(n) ? n : null
}

function absenceText(name: string, lastGame: Date, now: Date): string {
  const days = nightDaysBetween(lastGame, now)
  return `${name} has not played for ${days} days (last game ${nightLabel(nightKey(lastGame))})`
}

/** A Club Finals terminal event whose run was closed by the season end, not lost (`data.outcome`). */
export function isFinalsClosed(e: { data: Record<string, unknown> }): boolean {
  return e.data.outcome === 'closed'
}

function finalsOutcomeText(
  kind: 'club_finals_eliminated' | 'club_finals_won' | 'club_finals_closed',
  round: number | null,
  attempt: number | null,
): string {
  const tail = attempt === null ? '' : ` (attempt ${attempt})`
  if (kind === 'club_finals_closed') {
    return `Club Finals closed with the run${round === null ? '' : ` in round ${round}`}${tail}`
  }
  if (kind === 'club_finals_won') return `The club won the Club Finals title${tail}`
  const where = round === null ? '' : ` in round ${round}`
  return `The club was eliminated${where} of Club Finals${tail}`
}

function feudText(reporter: string, name: string, level: unknown): string {
  return level === 'war'
    ? `${reporter} and ${name} are at open war`
    : `${reporter} and ${name} are not on speaking terms`
}

const GROUP_WORD: Record<ClaimGroup, string> = { F: 'forward', D: 'defence', G: 'goal' }
const STAT_WORD: Record<ClaimStat, readonly [string, string]> = {
  goals: ['goal', 'goals'],
  assists: ['assist', 'assists'],
  points: ['point', 'points'],
}

const isGroup = (v: unknown): v is ClaimGroup => v === 'F' || v === 'D' || v === 'G'
const isStat = (v: unknown): v is ClaimStat => v === 'goals' || v === 'assists' || v === 'points'

/** Defensive read of `data.evidence` of a claim_contradicted storyline; a bad shape gives null. */
function claimEvidenceOf(v: unknown): ClaimEvidenceSummary | null {
  if (typeof v !== 'object' || v === null || Array.isArray(v)) return null
  const e = v as Record<string, unknown>
  if (e.kind === 'position') {
    if (!isGroup(e.claimed) || !Array.isArray(e.played)) return null
    if (e.played.length === 0 || !e.played.every(isGroup)) return null
    return { kind: 'position', claimed: e.claimed, played: e.played as ClaimGroup[] }
  }
  if (e.kind === 'availability') {
    const n = num(e.playedBefore)
    return n !== null && Number.isInteger(n) && n >= 1
      ? { kind: 'availability', playedBefore: n }
      : null
  }
  if (e.kind === 'stat') {
    const claimed = num(e.claimed)
    const actual = num(e.actual)
    return isStat(e.stat) && claimed !== null && actual !== null
      ? { kind: 'stat', stat: e.stat, claimed, actual }
      : null
  }
  return null
}

/** The ", but ..." tail of a contradicted claim, from the stored evidence only. */
function claimButClause(ev: ClaimEvidenceSummary | null): string {
  if (ev === null) return ', but the data says otherwise'
  switch (ev.kind) {
    case 'position': {
      const n = ev.played.length
      const first = ev.played[0]!
      if (ev.played.every((g) => g === first)) {
        return n === 1
          ? `, but his last game was at ${GROUP_WORD[first]}`
          : `, but his last ${n} games were at ${GROUP_WORD[first]}`
      }
      return `, but none of his last ${n} games was at ${GROUP_WORD[ev.claimed]}`
    }
    case 'availability':
      return `, but he played ${ev.playedBefore} ${ev.playedBefore === 1 ? 'game' : 'games'} in the week before`
    case 'stat': {
      const [one, many] = STAT_WORD[ev.stat]
      return `, but the data shows ${ev.actual} ${ev.actual === 1 ? one : many}`
    }
  }
}

function limit(text: string, max: number): string {
  if (text.length <= max) return text
  const cut = text.slice(0, max - 1)
  const space = cut.lastIndexOf(' ')
  return `${(space > max / 2 ? cut.slice(0, space) : cut).trimEnd()}…`
}

/** The text of one storyline, rendered from kind + data (admin text only for `gm`). */
export function renderStorylineLine(
  s: MemoryStoryline,
  names: ReadonlyMap<number, string>,
  now: Date,
): string {
  const name = nameOf(s.subjectPlayerIds, names) ?? STORYLINE_FALLBACK_NAME
  const d = s.data
  let text: string
  switch (s.kind) {
    case 'absence': {
      const lastNight = str(d.lastNight)
      const last = lastNight ? dateOfNight(lastNight) : s.openedAt
      text = absenceText(name, last, now)
      break
    }
    case 'return': {
      const gap = num(d.gapDays)
      text =
        gap === null
          ? `${name} is back from a long absence`
          : `${name} is back after ${gap} days away`
      break
    }
    case 'contract_year':
      text = `${name} is in the last season of his deal`
      break
    case 'club_finals': {
      const attempt = clubFinalsAttempt(s)
      const round = num(d.round)
      const outcome = str(d.outcome)
      if (outcome === 'eliminated' || outcome === 'won' || outcome === 'closed') {
        text = finalsOutcomeText(
          outcome === 'won'
            ? 'club_finals_won'
            : outcome === 'closed'
              ? 'club_finals_closed'
              : 'club_finals_eliminated',
          round,
          attempt,
        )
      } else if (s.status === 'resolved') {
        text = s.title
      } else {
        const a = attempt === null ? '' : ` attempt ${attempt}`
        const r = round === null ? '' : `, round ${round}`
        text = `The club is on a Club Finals run (${a.trim() || 'current attempt'}${r})`
      }
      break
    }
    case 'feud': {
      const rep = reporterName(s.subjectReporter) ?? 'A reporter'
      text = feudText(rep, name, d.level ?? (s.importance >= 4 ? 'war' : 'feud'))
      break
    }
    case 'claim_contradicted': {
      const statement = str(d.statement)
      if (statement === null) {
        text = `${name} made a claim that the data contradicts`
        break
      }
      // If the line is too long, the statement gives way, never the data clause.
      const clause = claimButClause(claimEvidenceOf(d.evidence))
      const room = MEMORY_LIMITS.storylineChars - `${name} says `.length - clause.length
      text = `${name} says ${room >= 10 ? limit(statement, room) : statement}${clause}`
      break
    }
    case 'lore': {
      const summary = str(d.summary) ?? s.title.trim()
      text = `${IN_STORY_PREFIX} ${summary}`
      break
    }
    case 'fact_conflict':
      text = conflictText(s.subjectPlayerIds, names, d)
      break
    case 'new_member': {
      const night = str(d.night) ?? nightKey(s.openedAt)
      const who = names.get(s.subjectPlayerIds[0] ?? -1) ?? str(d.name) ?? STORYLINE_FALLBACK_NAME
      text = `${who} is new to the club: joined on ${nightLabel(night)}`
      break
    }
    case 'gm': {
      const title = s.title.trim()
      const angle = s.angle.trim()
      text = angle ? `${title}: ${angle}` : title
      break
    }
    default:
      text = s.title
  }
  return limit(text, MEMORY_LIMITS.storylineChars)
}

/**
 * One journal event as a line, or null when it must never be plain text. A `claim` is always
 * attributed; `contradicted` and `rejected` are null; an event flagged `data.offLimits` is null.
 */
export function renderEventLine(
  e: MemoryEvent,
  names: ReadonlyMap<number, string>,
  now: Date,
): string | null {
  if (e.trust === 'rejected' || e.trust === 'contradicted') return null
  // banter is chat mood, never a fact line: the assembler prints it as mood, Discord writers only
  if (e.trust === 'banter' || e.kind === 'chat_banter') return null
  if (e.data.offLimits === true) return null
  const name = nameOf(e.subjectPlayerIds, names)

  if (e.trust === 'claim') {
    const statement = str(e.data.statement)
    return name && statement ? `${name} says ${statement}` : null
  }

  // a claim the GM confirmed is plain text (his word): "he has ..." becomes "<Name> has ..."
  if (e.kind === 'claim') {
    const statement = str(e.data.statement)
    if (name && statement) {
      if (statement.startsWith('he ')) return `${name} ${statement.slice(3)}`
      if (statement.startsWith('his ')) return `${name}'s ${statement.slice(4)}`
      return `${name}: ${statement}`
    }
    // no statement stored: the one-sentence summary below
  }

  // fact or confirmed: plain text
  switch (e.kind) {
    case 'absence_started':
      return name ? absenceText(name, e.occurredAt, now) : null
    case 'return_game': {
      const gap = num(e.data.gapDays)
      return name && gap !== null ? `${name} is back after ${gap} days away` : null
    }
    case 'contract_year':
      return name ? `${name} is in the last season of his deal` : null
    case 'club_finals_run_started': {
      const a = clubFinalsAttempt(e)
      return `The club started Club Finals${a === null ? '' : ` attempt ${a}`}`
    }
    case 'club_finals_round_won': {
      const a = clubFinalsAttempt(e)
      const r = num(e.data.round)
      const tail = a === null ? '' : ` (attempt ${a})`
      return r === null
        ? `The club won a round of Club Finals${tail}`
        : `The club won round ${r} of Club Finals${tail}`
    }
    case 'club_finals_eliminated':
      return finalsOutcomeText(
        isFinalsClosed(e) ? 'club_finals_closed' : 'club_finals_eliminated',
        num(e.data.round),
        clubFinalsAttempt(e),
      )
    case 'club_finals_won':
      return finalsOutcomeText('club_finals_won', num(e.data.round), clubFinalsAttempt(e))
    case 'feud_started': {
      const rep = reporterName(e.subjectReporter)
      return rep && name ? feudText(rep, name, e.data.level) : null
    }
    case 'feud_healed': {
      const rep = reporterName(e.subjectReporter)
      return rep && name ? `${rep} and ${name} have made peace` : null
    }
    case 'gm_note': {
      const text = e.summary.trim()
      return text.length > 0 ? text : null
    }
    case 'story_fact': {
      const text = e.summary.trim()
      return text.length > 0 ? `${IN_STORY_PREFIX} ${text}` : null
    }
    case 'fact_conflict':
      return conflictText(e.subjectPlayerIds, names, e.data)
    default: {
      // Reserved kinds (steps 2 and 3): the stored one-sentence summary, fact and confirmed only.
      const text = e.summary.trim()
      return text.length > 0 ? text : null
    }
  }
}

/** The card as text: one line per row, whole lines cut from the end until it fits the cap. */
export function renderCard(card: MemoryCard): string {
  const lines = card.lines.map((l) => l.text)
  const cap = MEMORY_LIMITS.cardChars
  while (lines.length > 0 && lines.join('\n').length > cap) lines.pop()
  return lines.join('\n')
}

/** Every integer a text holds, deduplicated, in order of first appearance. */
export function numbersOfText(text: string): number[] {
  const out: number[] = []
  for (const m of text.matchAll(/\d+/g)) {
    const n = Number(m[0])
    if (!out.includes(n)) out.push(n)
  }
  return out
}
