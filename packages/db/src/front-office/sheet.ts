// Term sheet text, hash and validation (design 6.3, 8.1). Pure: no clock, no random, no
// database. The only import outside this folder is the hash function of node:crypto.
import { createHash } from 'node:crypto'
import { FO_LIMITS } from './constants.js'
import { rangeOf } from './range.js'
import type { DealTerms, Sheet, Snapshot } from './types.js'

/** $4,000,000 (whole dollars, thousands separators). */
function usd(n: number): string {
  return `$${String(Math.round(n)).replace(/\B(?=(\d{3})+(?!\d))/g, ',')}`
}

/**
 * The term sheet: fixed, code-made text. No AI writes any of it. The hash (`sheetHash`) binds
 * the Accept button to exactly these terms.
 */
export function sheetOf(
  talkId: number,
  version: number,
  t: DealTerms,
  startSeasonLabel: string,
  endSeasonLabel: string,
): Sheet {
  const terms: DealTerms = { contractType: t.contractType, capHit: t.capHit, seasons: t.seasons }
  const text = [
    `Term sheet, version ${String(version)}`,
    `Type: ${terms.contractType}`,
    `Cap hit: ${usd(terms.capHit)} a season`,
    `Length: ${String(terms.seasons)} ${terms.seasons === 1 ? 'season' : 'seasons'}, this season included`,
    `First season: ${startSeasonLabel}`,
    `Last season: ${endSeasonLabel}`,
    'Press Accept to sign exactly these terms.',
  ].join('\n')
  return { talkId, version, terms, startSeasonLabel, endSeasonLabel, text }
}

/**
 * sha256 (hex) of the binding fields: talk, version, type, cap hit, seasons and the id of the
 * first season. A JSON array keeps each field apart, so a digit cannot move between fields.
 */
export function sheetHash(
  talkId: number,
  version: number,
  t: DealTerms,
  startSeasonId: number,
): string {
  const canonical = JSON.stringify([
    'fo-sheet',
    1,
    talkId,
    version,
    t.contractType,
    t.capHit,
    t.seasons,
    startSeasonId,
  ])
  return createHash('sha256').update(canonical).digest('hex')
}

export type SheetCode = 'out_of_range' | 'bad_type' | 'bad_seasons' | 'elc_cap' | 'min_max'

/**
 * Refuse any sheet outside the rules (5.2). The execution transaction runs it again. Order:
 * type (an entry-level type is never signed: `elc_cap` above $1M, else `bad_type`; the type must
 * be the one the snapshot fixed), term (1 to 7 whole seasons), the contract rules ($850K to
 * $20.8M), then the range (0.85 F to 1.15 F, on the $25K step).
 */
export function validateSheet(
  t: DealTerms,
  snap: Snapshot,
): { ok: true } | { ok: false; code: SheetCode } {
  const type: string = t.contractType
  if (type === 'entry-level')
    return { ok: false, code: t.capHit > FO_LIMITS.elcMaxCapHit ? 'elc_cap' : 'bad_type' }
  if (type !== snap.fair.contractType) return { ok: false, code: 'bad_type' }
  if (
    !Number.isInteger(t.seasons) ||
    t.seasons < FO_LIMITS.minSeasons ||
    t.seasons > FO_LIMITS.maxSeasons
  )
    return { ok: false, code: 'bad_seasons' }
  if (!Number.isFinite(t.capHit)) return { ok: false, code: 'out_of_range' }
  if (t.capHit < FO_LIMITS.minCapHit || t.capHit > FO_LIMITS.maxCapHit)
    return { ok: false, code: 'min_max' }
  const { lo, hi } = rangeOf(snap.fair)
  if (t.capHit < lo || t.capHit > hi || t.capHit % FO_LIMITS.capStep !== 0)
    return { ok: false, code: 'out_of_range' }
  return { ok: true }
}
