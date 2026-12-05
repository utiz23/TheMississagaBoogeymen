/* eslint-disable @typescript-eslint/dot-notation -- raw JSON records and the env: tsc (noPropertyAccessFromIndexSignature) needs brackets */
import {
  FO_LIMITS,
  ceilingOf,
  offerFloorAt,
  rangeOf,
  roundCapNearest,
  roundCapUp,
  basisPoints,
  type DealTerms,
  type FoContractType,
  type Snapshot,
} from '@eanhl/db/front-office'

/**
 * The hard limits of a talk (talk v3). The AI decides what Ray offers; this code decides what an
 * offer may be. Pure: no model, no clock, no database.
 *
 * For every term of 1 to 7 seasons an offer must be:
 * - a legal deal: the contract type the fair deal fixed, a whole number of seasons from 1 to 7,
 *   money on the $25K step;
 * - inside the range nobody can pass (0.85 to 1.15 of the fair cap hit, inside the contract rules);
 * - at or below Ray's maximum for that term;
 * - at or above every offer Ray already made for that term (he never lowers an offer);
 * - at or below the player's latest ask at that term (Ray never pays more than the player asked),
 *   but never below Ray's own earlier offer.
 *
 * `checkOffers` makes any model answer obey this: a value outside is moved to the nearest allowed
 * value, a deal that is no deal at all is dropped. `offerBreaches` is the independent check that
 * the property tests and the turn handler run on the result.
 */

export const MAX_OFFERS = 2

export interface TermLimit {
  seasons: number
  /** Ray's standing price for this term: never offer below it. */
  floor: number
  /** A usual step up: half the way from `floor` to `max` (guidance, not a limit). */
  step: number
  /** Ray's maximum for this term (private). Never below `floor`. */
  max: number
  /** The player's latest ask at this term, rounded up to the step; null when he named none for it. */
  ask: number | null
  /** The highest legal offer now: `max`, or the ask when that is lower (never below `floor`). */
  top: number
}

export interface TalkLimits {
  contractType: FoContractType
  /** The fair deal (private). */
  fair: DealTerms
  /** The range nobody can pass (private). */
  lo: number
  hi: number
  /** One entry per term, 1 to 7 seasons, in order. */
  terms: TermLimit[]
}

export interface LimitsInput {
  snap: Snapshot
  /** Good will points (-3..+3). PRIVATE. */
  goodwill: number
  /** The coach's word (-1, 0, +1). PRIVATE. */
  coach: -1 | 0 | 1
  /** Ray's offers so far (the first deal of each offer post), oldest first. */
  offers: readonly DealTerms[]
  /** The other deals Ray showed so far: each is a floor at its own term. */
  shown: readonly DealTerms[]
  /** The player's latest ask; an ask with no term counts for the term of Ray's latest offer. */
  latestAsk: { capHit: number; seasons?: number } | null
}

const BP = 10_000
/** Every legal term, shortest first. */
const LEGAL_TERMS: readonly number[] = Array.from(
  { length: FO_LIMITS.maxSeasons - FO_LIMITS.minSeasons + 1 },
  (_, i) => FO_LIMITS.minSeasons + i,
)

export function talkLimits(a: LimitsInput): TalkLimits {
  const { snap } = a
  const { lo, hi } = rangeOf(snap.fair)
  const lastTerm = a.offers.at(-1)?.seasons ?? snap.fair.seasons
  const askTerm = a.latestAsk === null ? null : (a.latestAsk.seasons ?? lastTerm)
  const askCap =
    a.latestAsk !== null && Number.isFinite(a.latestAsk.capHit)
      ? roundCapUp(Math.max(0, a.latestAsk.capHit))
      : null
  const terms: TermLimit[] = []
  for (const seasons of LEGAL_TERMS) {
    let floor = lo
    for (const o of a.offers)
      floor = Math.max(floor, offerFloorAt(o, seasons, snap, a.goodwill, a.coach))
    for (const o of a.shown) if (o.seasons === seasons) floor = Math.max(floor, o.capHit)
    floor = Math.min(hi, floor)
    const max = Math.max(ceilingOf(snap, a.goodwill, a.coach, seasons), floor)
    const gap = max - floor
    const step =
      gap <= 0
        ? floor
        : Math.min(
            max,
            floor +
              Math.max(
                FO_LIMITS.capStep,
                roundCapNearest((gap * basisPoints(FO_LIMITS.moveShare)) / BP),
              ),
          )
    const ask = askCap !== null && askTerm === seasons ? askCap : null
    const top = ask === null ? max : Math.max(floor, Math.min(max, ask))
    terms.push({ seasons, floor, step, max, ask, top })
  }
  return { contractType: snap.fair.contractType, fair: snap.fair, lo, hi, terms }
}

export function limitFor(limits: TalkLimits, seasons: number): TermLimit | null {
  return limits.terms.find((t) => t.seasons === seasons) ?? null
}

export interface OffersCheck {
  /** The offers after the limits: every one is legal. At most `MAX_OFFERS`, each for another term. */
  offers: DealTerms[]
  /** True when a number of the model's answer was changed or a deal was dropped. */
  changed: boolean
  /** Plain words for the retry: what was wrong. No private number is in them but Ray's own limits. */
  notes: string[]
}

const isRecord = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v)

/**
 * Whatever the model returned as `offers`, made to obey the hard limits. Never throws. A cap hit
 * outside the allowed band of its term is moved to the nearest allowed value; a deal with no usable
 * term or money is dropped; a third deal and a second deal for the same term are dropped; the
 * contract type is always the legal one.
 */
export function checkOffers(raw: unknown, limits: TalkLimits): OffersCheck {
  const out: DealTerms[] = []
  const notes: string[] = []
  let changed = false
  if (!Array.isArray(raw)) {
    return raw === undefined || raw === null
      ? { offers: [], changed: false, notes: [] }
      : { offers: [], changed: true, notes: ['"offers" must be a list of deals.'] }
  }
  for (const item of raw) {
    if (out.length >= MAX_OFFERS) {
      changed = true
      notes.push(`At most ${String(MAX_OFFERS)} deals. The others were dropped.`)
      break
    }
    if (!isRecord(item)) {
      changed = true
      notes.push('A deal that was not an object was dropped.')
      continue
    }
    const seasons = item['seasons']
    const capHit = item['capHit']
    if (typeof seasons !== 'number' || !Number.isInteger(seasons)) {
      changed = true
      notes.push('A deal with no whole number of seasons was dropped.')
      continue
    }
    const lim = limitFor(limits, seasons)
    if (lim === null) {
      changed = true
      notes.push(
        `A deal for ${String(seasons)} seasons was dropped: a term is ${String(FO_LIMITS.minSeasons)} to ${String(FO_LIMITS.maxSeasons)} seasons.`,
      )
      continue
    }
    if (typeof capHit !== 'number' || !Number.isFinite(capHit)) {
      changed = true
      notes.push(`The deal for ${String(seasons)} seasons had no usable amount and was dropped.`)
      continue
    }
    if (out.some((o) => o.seasons === seasons)) {
      changed = true
      notes.push(`Two deals for ${String(seasons)} seasons: the second was dropped.`)
      continue
    }
    const stepped = roundCapNearest(capHit)
    const legal = Math.min(lim.top, Math.max(lim.floor, stepped))
    if (legal !== capHit) {
      changed = true
      notes.push(
        `For ${String(seasons)} seasons you may offer from ${String(lim.floor)} to ${String(lim.top)} dollars a season, in steps of ${String(FO_LIMITS.capStep)}. Your ${String(capHit)} was changed to ${String(legal)}.`,
      )
    }
    out.push({ contractType: limits.contractType, capHit: legal, seasons })
  }
  return { offers: out, changed, notes }
}

/**
 * Every hard limit an offer list breaks, in plain words; empty when it breaks none. Written apart
 * from `checkOffers` on purpose (it reads the limits, not the clamp), so a fault in one shows in
 * the other.
 */
export function offerBreaches(offers: readonly DealTerms[], limits: TalkLimits): string[] {
  const out: string[] = []
  if (offers.length > MAX_OFFERS) out.push(`more than ${String(MAX_OFFERS)} deals`)
  const seen = new Set<number>()
  for (const o of offers) {
    const tag = `${String(o.capHit)} x ${String(o.seasons)}`
    if (seen.has(o.seasons)) out.push(`${tag}: a second deal for the same term`)
    seen.add(o.seasons)
    if (o.contractType !== limits.contractType) out.push(`${tag}: not the legal contract type`)
    if (
      !Number.isInteger(o.seasons) ||
      o.seasons < FO_LIMITS.minSeasons ||
      o.seasons > FO_LIMITS.maxSeasons
    ) {
      out.push(`${tag}: not a legal term`)
      continue
    }
    if (!Number.isInteger(o.capHit) || o.capHit % FO_LIMITS.capStep !== 0)
      out.push(`${tag}: not on the step`)
    if (o.capHit < limits.lo || o.capHit > limits.hi) out.push(`${tag}: outside the range`)
    const lim = limitFor(limits, o.seasons)
    if (lim === null) continue
    if (o.capHit > lim.max) out.push(`${tag}: above the maximum for the term`)
    if (o.capHit < lim.floor) out.push(`${tag}: below an earlier offer for the term`)
    if (lim.ask !== null && o.capHit > Math.max(lim.floor, lim.ask))
      out.push(`${tag}: above the player's own ask for the term`)
  }
  return out
}
