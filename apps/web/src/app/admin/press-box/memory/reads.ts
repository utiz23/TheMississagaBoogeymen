import {
  getMemoryToWriters,
  listMemoryEvents,
  listMemoryStorylines,
  listPressBoxAudit,
  listPressRoster,
  loadCardInputs,
  loadClubCardInputs,
  loadDisplayNames,
  loadPressLevels,
  storylineCoverage,
} from '@eanhl/db/queries'
import {
  buildClubCard,
  buildPlayerCard,
  renderCard,
  renderEventLine,
  storylineScore,
  type MemoryEvent,
  type MemoryStoryline,
} from '@eanhl/db/news'
import type { PressLevel } from '@eanhl/db/schema'
import { maskedRow, visibleCards, type CardSlot, type JournalFilters } from '../memory-data'

/**
 * The reads of the Press Box memory page (bot memory, step 1). Read only. Every part fails soft:
 * migration 0091 may not be on live yet, and a failed read must show a notice, never an error
 * page. `null` for a part means "could not be read".
 */

export interface JournalRow {
  id: number
  kind: string
  night: string | null
  trust: string
  importance: number
  source: string
  /** Empty and `masked` when a subject is on "Leave me out". */
  subjects: string[]
  summary: string | null
  masked: boolean
}

export interface StorylineRowView {
  id: number
  kind: string
  status: string
  title: string
  subjects: string[]
  club: boolean
  importance: number
  score: number
  offered7d: number
  ageOutAt: Date | null
  closedByGm: boolean
  masked: boolean
}

export type CardView =
  | { kind: 'hidden'; playerId: number }
  | { kind: 'card'; playerId: number; name: string; text: string | null }

export interface MemoryPageData {
  tablesReady: boolean
  switchOn: boolean
  lastChange: { actorName: string; at: Date; summary: string } | null
  roster: { playerId: number; name: string }[]
  journal: JournalRow[] | null
  storylines: StorylineRowView[] | null
  cards: CardView[] | null
  clubCard: string | null
}

const soft = async <T>(p: Promise<T>): Promise<T | null> => {
  try {
    return await p
  } catch {
    return null
  }
}

export async function loadMemoryPage(now: Date, filters: JournalFilters): Promise<MemoryPageData> {
  const [probe, switchOn, audit, roster] = await Promise.all([
    soft(listMemoryEvents({ now, limit: 1 })),
    getMemoryToWriters(),
    soft(listPressBoxAudit(200)),
    soft(listPressRoster()),
  ])
  const tablesReady = probe !== null
  const switchChange = audit?.find((a) => a.kind === 'memory_switch') ?? null
  const base: MemoryPageData = {
    tablesReady,
    switchOn,
    lastChange:
      switchChange === null
        ? null
        : { actorName: switchChange.actorName, at: switchChange.at, summary: switchChange.summary },
    roster: (roster ?? []).map((r) => ({ playerId: r.playerId, name: r.name })),
    journal: null,
    storylines: null,
    cards: null,
    clubCard: null,
  }
  if (!tablesReady) return base

  // Every profile's level (past members too), so a row about anyone on "Leave me out" is masked.
  // Without a level read, the roster's own level (the same column) still hides current members.
  const levels = (await soft(loadPressLevels(null))) ?? new Map<number, PressLevel>()
  const slots: CardSlot[] = visibleCards(roster ?? [], levels)
  const outIds = new Set<number>([
    ...slots.filter((s) => s.kind === 'hidden').map((s) => s.playerId),
    ...[...levels].filter(([, level]) => level === 'out').map(([id]) => id),
  ])

  const [events, storylines, coverage, cardInputs, clubInputs] = await Promise.all([
    soft(
      listMemoryEvents({
        now,
        limit: 100,
        ...(filters.playerId === null ? {} : { playerIds: [filters.playerId] }),
        ...(filters.kind === null ? {} : { kinds: [filters.kind] }),
        ...(filters.trust === null ? {} : { trust: [filters.trust] }),
      }),
    ),
    soft(listMemoryStorylines({ now, activeOnly: true })),
    soft(storylineCoverage(now, 7)),
    soft(
      loadCardInputs(
        slots.filter((s) => s.kind === 'card').map((s) => s.playerId),
        now,
      ),
    ),
    soft(loadClubCardInputs(now)),
  ])

  const subjectIds = [
    ...new Set([
      ...(events ?? []).flatMap((e) => e.subjectPlayerIds),
      ...(storylines ?? []).flatMap((s) => s.subjectPlayerIds),
    ]),
  ]
  const names = (await soft(loadDisplayNames(subjectIds))) ?? new Map<number, string>()

  const journal =
    events === null
      ? null
      : events.map((e: MemoryEvent): JournalRow => {
          const m = maskedRow(e.subjectPlayerIds, names, outIds)
          return {
            id: e.id,
            kind: e.kind,
            night: e.night,
            trust: e.trust,
            importance: e.importance,
            source: e.source,
            subjects: m.masked ? [] : [...m.subjects, ...(e.subjectClub ? ['club'] : [])],
            summary: m.masked ? null : (renderEventLine(e, names, now) ?? e.summary),
            masked: m.masked,
          }
        })

  const covered = coverage ?? new Map<number, number>()
  const storyView =
    storylines === null
      ? null
      : storylines
          .map((s: MemoryStoryline): StorylineRowView => {
            const m = maskedRow(s.subjectPlayerIds, names, outIds)
            return {
              id: s.id,
              kind: s.kind,
              status: s.status,
              title: m.masked ? '' : s.title,
              subjects: m.masked ? [] : [...m.subjects, ...(s.subjectClub ? ['club'] : [])],
              club: s.subjectClub,
              importance: s.importance,
              score: storylineScore(s, {
                now,
                subjectsInScope: new Set<number>(),
                coveredLast7d: covered,
              }),
              offered7d: covered.get(s.id) ?? 0,
              ageOutAt: s.ageOutAt,
              closedByGm: s.closedByGm,
              masked: m.masked,
            }
          })
          .sort((a, b) => b.score - a.score || a.id - b.id)

  let cards: CardView[] | null = null
  if (cardInputs !== null) {
    const byId = new Map(cardInputs.map((c) => [c.player.playerId, c]))
    cards = slots.map((s): CardView => {
      if (s.kind === 'hidden') return { kind: 'hidden', playerId: s.playerId }
      const inputs = byId.get(s.playerId)
      const card = inputs === undefined ? null : buildPlayerCard(inputs, now)
      // A card the builder refuses (Leave me out by the live level) is a hidden row too.
      if (inputs !== undefined && card === null) return { kind: 'hidden', playerId: s.playerId }
      return {
        kind: 'card',
        playerId: s.playerId,
        name: s.name,
        text: card ? renderCard(card) : null,
      }
    })
  }

  return {
    ...base,
    journal,
    storylines: storyView,
    cards,
    clubCard: clubInputs === null ? null : renderCard(buildClubCard(clubInputs, now)),
  }
}
