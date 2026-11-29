// GM-note import (importGmNotes): active, non-test, clean GM notes become
// journal events that expire after MEMORY_LIMITS.gmNoteDays. Pure.
import { MEMORY_LIMITS, type MemoryEventDraft } from './types.js'
import { nightKey } from '../keys.js'

export interface GmNoteInput {
  id: number
  playerId: number | null
  matchId: number | null
  night: string
  note: string
  critical: boolean
  status: 'active' | 'refused' | 'cancelled'
  isTest: boolean
  createdAt: Date
}

const DAY_MS = 24 * 60 * 60 * 1000

export function importGmNotes(
  notes: GmNoteInput[],
  now: Date,
  isCrude: (text: string) => boolean,
): MemoryEventDraft[] {
  const out: MemoryEventDraft[] = []
  for (const n of notes) {
    if (n.status !== 'active' || n.isTest) continue
    const text = n.note.trim()
    if (text.length === 0 || isCrude(n.note)) continue
    const expiresAt = new Date(n.createdAt.getTime() + MEMORY_LIMITS.gmNoteDays * DAY_MS)
    if (expiresAt.getTime() <= now.getTime()) continue // already expired: nothing to remember
    out.push({
      dedupeKey: `gm_note:${n.id}`,
      kind: 'gm_note',
      source: 'gm_note',
      trust: 'fact',
      occurredAt: n.createdAt,
      night: n.night || nightKey(n.createdAt),
      matchId: n.matchId,
      gameTitleId: null,
      subjectPlayerIds: n.playerId === null ? [] : [n.playerId],
      subjectClub: n.playerId === null,
      subjectReporter: null,
      summary: text.slice(0, 240),
      data: { critical: n.critical, matchId: n.matchId, noteId: n.id },
      importance: 3,
      expiresAt,
    })
  }
  return out
}
