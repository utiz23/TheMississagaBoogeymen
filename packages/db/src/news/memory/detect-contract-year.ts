// Contract-year detector (seasonsLeftOf, detectContractYears).
import { nightKey } from '../keys.js'
import type { MemoryEventDraft } from './types.js'

/**
 * Seasons left on a deal. Mirrors `seasonsLeft` in `apps/web/src/lib/contracts/seasons.ts`
 * (kept in step by a parity test); a current season before the signing counts as no time passed.
 */
export function seasonsLeftOf(length: number, signedIndex: number, currentIndex: number): number {
  return Math.max(0, length - Math.max(0, currentIndex - signedIndex))
}

export interface ContractYearInput {
  contractId: number
  playerId: number
  name: string
  lengthYears: number
  signedSeasonIndex: number
  currentSeasonIndex: number
  seasonStartsAt: Date
  seasonEndsAt: Date | null
  contractType: 'entry-level' | 'two-way' | 'one-way'
  capHit: number
}

/** One event per deal that is in its last season. `now` is reserved (events are keyed by season). */
export function detectContractYears(inputs: ContractYearInput[], _now: Date): MemoryEventDraft[] {
  const out: MemoryEventDraft[] = []
  for (const c of inputs) {
    if (seasonsLeftOf(c.lengthYears, c.signedSeasonIndex, c.currentSeasonIndex) !== 1) continue
    out.push({
      dedupeKey: `contract_year:${c.playerId}:${c.contractId}:${c.currentSeasonIndex}`,
      kind: 'contract_year',
      source: 'contract',
      trust: 'fact',
      occurredAt: c.seasonStartsAt,
      night: nightKey(c.seasonStartsAt),
      matchId: null,
      gameTitleId: null,
      subjectPlayerIds: [c.playerId],
      subjectClub: false,
      subjectReporter: null,
      summary: `${c.name} is in the last season of his deal`,
      data: {
        contractId: c.contractId,
        seasonIndex: c.currentSeasonIndex,
        seasonsLeft: 1,
        capHit: c.capHit,
        contractType: c.contractType,
        seasonEndsAt: c.seasonEndsAt ? c.seasonEndsAt.toISOString() : null,
      },
      importance: 2,
      expiresAt: null,
    })
  }
  return out
}
