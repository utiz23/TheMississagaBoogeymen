import type { ClaimData, MemoryEventDraft } from '@eanhl/db/news'
import type { ClaimStatementRow } from '@eanhl/db/queries'
import { normalizeClaimText } from './claims-extract.ts'

/**
 * One claim text per player (memory step 2, C17). The dedupe key of a claim names the answer it came
 * from, so two answers that give the same claim would be stored twice and shown twice. These
 * pure helpers drop the later copy. Nothing here touches the database or changes a stored row.
 */

/** The texts a player already has, by player id, in the comparison form. Mutated as drafts are kept. */
export type KnownClaims = Map<number, Set<string>>

export function knownClaimsOf(rows: readonly ClaimStatementRow[]): KnownClaims {
  const known: KnownClaims = new Map()
  for (const r of rows) rememberClaim(known, r.playerId, r.statement)
  return known
}

export function hasClaim(known: KnownClaims, playerId: number, statement: string): boolean {
  return known.get(playerId)?.has(normalizeClaimText(statement)) === true
}

export function rememberClaim(known: KnownClaims, playerId: number, statement: string): void {
  const set = known.get(playerId) ?? new Set<string>()
  set.add(normalizeClaimText(statement))
  known.set(playerId, set)
}

/**
 * Splits drafts into the ones to store and the duplicates. A draft is a duplicate when its
 * speaker already has the same normalized text in `known`, or an earlier kept draft has it. The
 * kept drafts are added to `known`, so a later call (the next answer of a run) sees them. Dropped
 * drafts keep no trace: the caller still marks the answer as done.
 */
export function dropDuplicateClaims(
  drafts: readonly MemoryEventDraft[],
  known: KnownClaims,
): { keep: MemoryEventDraft[]; dropped: MemoryEventDraft[] } {
  const keep: MemoryEventDraft[] = []
  const dropped: MemoryEventDraft[] = []
  for (const d of drafts) {
    const playerId = d.subjectPlayerIds[0]
    const statement = (d.data as unknown as Partial<ClaimData>).statement
    if (playerId === undefined || typeof statement !== 'string') {
      keep.push(d)
      continue
    }
    if (hasClaim(known, playerId, statement)) {
      dropped.push(d)
      continue
    }
    rememberClaim(known, playerId, statement)
    keep.push(d)
  }
  return { keep, dropped }
}
