import type { PressLevel } from '@eanhl/db/schema'
import { MEMORY_EVENT_KINDS, MEMORY_TRUST } from '@eanhl/db/news'
import type { MemoryEventKind, MemoryTrust } from '@eanhl/db/news'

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
