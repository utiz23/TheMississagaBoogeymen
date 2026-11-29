import type { PressLevel } from '@eanhl/db/schema'
import { MEMORY_EVENT_KINDS, MEMORY_TRUST, claimDataOf } from '@eanhl/db/news'
import type { ClaimData, MemoryEvent, MemoryEventKind, MemoryTrust } from '@eanhl/db/news'

/**
 * Pure helpers for the Press Box memory page (bot memory, step 1). No database import, so a test
 * can run them. The real reads are in `memory/reads.ts`.
 */

export interface RosterMember {
  playerId: number
  name: string
  pressLevel: PressLevel
}

/** One row of the Cards section: a card to build, or a hidden row that names nobody. */
export type CardSlot =
  | { kind: 'card'; playerId: number; name: string }
  | { kind: 'hidden'; playerId: number }

/**
 * Which roster members get a card. A member on "Leave me out" (by the live `levels`, else by the
 * roster's own level) is a hidden row with NO name: the page shows "hidden: Leave me out" and
 * nothing else, and the card is never built for him.
 */
export function visibleCards(
  roster: readonly RosterMember[],
  levels: ReadonlyMap<number, PressLevel>,
): CardSlot[] {
  return roster.map((m) => {
    const level = levels.get(m.playerId) ?? m.pressLevel
    return level === 'out'
      ? { kind: 'hidden', playerId: m.playerId }
      : { kind: 'card', playerId: m.playerId, name: m.name }
  })
}

/**
 * The names a journal or storyline row may show. When any subject is on "Leave me out" the whole
 * row is masked (no subjects, no summary), so the admin view never prints more than the writers get.
 */
export function maskedRow(
  subjectPlayerIds: readonly number[],
  names: ReadonlyMap<number, string>,
  outIds: ReadonlySet<number>,
): { masked: boolean; subjects: string[] } {
  if (subjectPlayerIds.some((id) => outIds.has(id))) return { masked: true, subjects: [] }
  return {
    masked: false,
    subjects: subjectPlayerIds.map((id) => names.get(id) ?? `player ${String(id)}`),
  }
}

export interface JournalFilters {
  playerId: number | null
  kind: MemoryEventKind | null
  trust: MemoryTrust | null
}

const one = (v: string | string[] | undefined): string | null =>
  typeof v === 'string' ? v : (v?.[0] ?? null)

/** Filters from `searchParams`: anything that is not a known value is "no filter". */
export function parseJournalFilters(
  q: Record<string, string | string[] | undefined>,
): JournalFilters {
  const player = one(q['player'])
  const kind = one(q['kind'])
  const trust = one(q['trust'])
  const n = player !== null && /^[1-9]\d{0,9}$/.test(player) ? Number(player) : null
  return {
    playerId: n !== null && Number.isSafeInteger(n) ? n : null,
    kind: (MEMORY_EVENT_KINDS as readonly string[]).includes(kind ?? '')
      ? (kind as MemoryEventKind)
      : null,
    trust: (MEMORY_TRUST as readonly string[]).includes(trust ?? '')
      ? (trust as MemoryTrust)
      : null,
  }
}

/** Shown in place of a section when migration 0091 is not applied. */
export const TABLES_MISSING_TEXT = 'Memory tables are not applied yet.'

/**
 * One stored claim on the Claims section (bot memory, step 2). A claim about a player on "Leave
 * me out" is masked: no name, no statement, no evidence and no buttons, as for the journal.
 */
export interface ClaimRow {
  id: number
  subject: string | null
  /** The whole sentence "<Name> says he ...". `null` when masked. */
  statement: string | null
  trust: string
  /** `unchecked`, `agrees` or `contradicted` (what the game data says). */
  result: string
  /** The check in words. `null` when there is none, or when masked. */
  evidence: string | null
  night: string | null
  /** Where he said it: scrum, interview or reply. */
  source: string
  masked: boolean
}

/** The check of a claim in plain words, or `null` when the claim has no evidence yet. */
export function claimEvidenceText(data: ClaimData): string | null {
  const e = data.evidence
  if (e === null) return null
  if (e.kind === 'position') {
    const played = e.played.length === 0 ? 'none yet' : e.played.join(', ')
    return `Said he plays ${e.claimed}. Games after the claim: ${played}.`
  }
  if (e.kind === 'availability') {
    return e.playedBefore === 0
      ? 'No counted game in the 7 days before the claim.'
      : `Played ${String(e.playedBefore)} counted game${e.playedBefore === 1 ? '' : 's'} in the 7 days before the claim.`
  }
  return `Said ${String(e.claimed)} ${e.stat}; the data shows ${String(e.actual)}.`
}

/** Only a claim a button may act on: not masked. */
export const claimCanDecide = (row: Pick<ClaimRow, 'masked'>): boolean => !row.masked

/**
 * The claim rows for the page, newest first as listed. `null` in, `null` out (could not be read).
 * A claim with any subject on "Leave me out" (or with no subject at all) is masked.
 */
export function buildClaimRows(
  events: readonly MemoryEvent[] | null,
  names: ReadonlyMap<number, string>,
  outIds: ReadonlySet<number>,
): ClaimRow[] | null {
  if (events === null) return null
  return events.map((e): ClaimRow => {
    const data = claimDataOf(e)
    const m = maskedRow(e.subjectPlayerIds, names, outIds)
    const masked = m.masked || e.subjectPlayerIds.length === 0
    const subject = masked ? null : m.subjects.join(', ')
    const base = {
      id: e.id,
      trust: e.trust,
      result: data?.result ?? 'unchecked',
      night: e.night,
      source: (data?.sourceKind ?? e.source).replace(/_/g, ' '),
    }
    if (masked) return { ...base, subject: null, statement: null, evidence: null, masked: true }
    return {
      ...base,
      subject,
      statement: data === null ? e.summary : `${subject ?? ''} says ${data.statement}`,
      evidence: data === null ? null : claimEvidenceText(data),
      masked: false,
    }
  })
}
