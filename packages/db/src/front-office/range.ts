// Range of a fair deal, the term-for-money rule, Ray's ceiling and his opening offer
// (design 5.2, 5.3, 5.4). Pure: no clock, no random, no database. Every number is in FO_LIMITS.
//
// Money maths uses whole basis points (1/10,000), so a result never depends on float noise: a
// share such as 0.15 becomes 1500 and the products stay exact integers (under 2^53).
import { FO_LIMITS } from './constants.js'
import type { DealTerms, Snapshot } from './types.js'

const BP = 10_000
const STEP = FO_LIMITS.capStep

/** A share (0.15) as whole basis points (1500). */
export function basisPoints(share: number): number {
  return Math.round(share * BP)
}

/** Smallest multiple of the cap step at or above `x` (dollars). */
export function roundCapUp(x: number): number {
  return Math.ceil(x / STEP) * STEP
}

/** Largest multiple of the cap step at or below `x` (dollars). */
export function roundCapDown(x: number): number {
  return Math.floor(x / STEP) * STEP
}

/** The multiple of the cap step nearest to `x` (dollars); a tie goes up. */
export function roundCapNearest(x: number): number {
  return Math.round(x / STEP) * STEP
}

function clampInt(n: number, lo: number, hi: number): number {
  return Math.min(hi, Math.max(lo, n))
}

/**
 * The range nobody can pass (5.2): 0.85 F to 1.15 F in $25K steps, rounded inward, inside the
 * contract rules ($850K to $20.8M). Only the fair cap hit counts; the term does not move it.
 */
export function rangeOf(fair: DealTerms): { lo: number; hi: number } {
  const pct = basisPoints(FO_LIMITS.rangePct)
  const loRaw = (fair.capHit * (BP - pct)) / BP
  const hiRaw = (fair.capHit * (BP + pct)) / BP
  return {
    lo: clampInt(roundCapUp(loRaw), FO_LIMITS.minCapHit, FO_LIMITS.maxCapHit),
    hi: clampInt(roundCapDown(hiRaw), FO_LIMITS.minCapHit, FO_LIMITS.maxCapHit),
  }
}

/**
 * Term against money (5.3): each season longer than the fair term lowers the cap hit by
 * `termStepPct` of it; each season shorter raises it. Rounded to the step. Not clamped:
 * `ceilingOf` clamps.
 */
export function termAdjustedCap(fairCap: number, fairSeasons: number, seasons: number): number {
  return roundCapNearest(termAdjustedRaw(fairCap, fairSeasons, seasons) / BP)
}

/** `cap x (BP + term shift)`, an exact integer in basis-point units. */
function termAdjustedRaw(cap: number, fairSeasons: number, seasons: number): number {
  return cap * (BP + basisPoints(FO_LIMITS.termStepPct) * (fairSeasons - seasons))
}

/** The exact ceiling line (no rounding, no range clamp): F x (1 + shift) x (1 + 0.02 x (T - term)). */
function ceilingLine(snap: Snapshot, goodwill: number, coach: -1 | 0 | 1, seasons: number): number {
  const gw = clampInt(Math.trunc(goodwill), FO_LIMITS.goodwillMin, FO_LIMITS.goodwillMax)
  const cw = clampInt(Math.trunc(coach), -1, 1)
  const term = clampInt(Math.trunc(seasons), FO_LIMITS.minSeasons, FO_LIMITS.maxSeasons)
  const shiftBp =
    basisPoints(FO_LIMITS.goodwillStepPct) * gw + basisPoints(FO_LIMITS.coachStepPct) * cw
  const shifted = snap.fair.capHit * (BP + shiftBp) // x BP
  return termAdjustedRaw(shifted, snap.fair.seasons, term) / (BP * BP)
}

/**
 * Ray's ceiling C (5.4): F x (1 + shift) x (1 + 0.02 x (T - term)), clamped to the range.
 * shift = 2% x good will points + 2% x coach's word. The same function for every player.
 */
export function ceilingOf(
  snap: Snapshot,
  goodwill: number,
  coach: -1 | 0 | 1,
  seasons: number,
): number {
  const { lo, hi } = rangeOf(snap.fair)
  return clampInt(roundCapNearest(ceilingLine(snap, goodwill, coach, seasons)), lo, hi)
}

/**
 * Ray's opening offer (5.4): `openingShare` of C, rounded to the step, never below the range
 * floor, never above C. The term is already inside C, so it is not read again here. With the
 * player's current cap hit `currentCap` (on the opening term) it opens at the current deal when
 * Ray can pay it (`openingPlan`).
 */
export function openingOffer(
  ceiling: number,
  snap: Snapshot,
  _seasons: number,
  currentCap: number | null = null,
): number {
  return openingPlan(ceiling, snap, currentCap).capHit
}

/** How the opening offer was found (it picks Ray's opening line). */
export type OpeningKind =
  /** No current deal, or it is below 92% of C: the 92% number. */
  | 'fair'
  /** Ray can pay the current deal: he opens at it. */
  | 'current'
  /** The current deal is above C but inside the range: Ray opens at C, as close as he can go. */
  | 'max'
  /** The current deal is above the top of the range (his numbers do not support it): the 92% number. */
  | 'above'

/**
 * Open at the current deal (operator, 2026-12-04). K = `currentCap`, already on the opening term
 * (`currentDealAt`). K <= C: max(92% of C, K), never above C. C < K <= top of range: C. K above the
 * top of the range: the 92% number, below K. No K (a free agent): the 92% number. Never outside the
 * range. A later offer is never lowered: the opening is the first one.
 */
export function openingPlan(
  ceiling: number,
  snap: Snapshot,
  currentCap: number | null,
): { capHit: number; kind: OpeningKind } {
  const { lo, hi } = rangeOf(snap.fair)
  const raw = roundCapNearest((ceiling * basisPoints(FO_LIMITS.openingShare)) / BP)
  const standard = Math.max(lo, Math.min(ceiling, raw))
  if (currentCap === null) return { capHit: standard, kind: 'fair' }
  if (currentCap <= ceiling) {
    const atCurrent = Math.min(ceiling, roundCapUp(currentCap))
    return atCurrent > standard
      ? { capHit: Math.max(lo, atCurrent), kind: 'current' }
      : { capHit: standard, kind: 'fair' }
  }
  if (currentCap <= hi) return { capHit: ceiling, kind: 'max' }
  return { capHit: standard, kind: 'above' }
}

/**
 * The player's current cap hit on the opening term, along Ray's own line (`convertOffer`, rounded
 * down). A stored term outside 1..7 (an entry-level deal) is clamped first.
 */
export function currentDealAt(
  current: { capHit: number; lengthYears: number },
  toSeasons: number,
  snap: Snapshot,
  goodwill: number,
  coach: -1 | 0 | 1,
): number {
  const from = clampInt(Math.trunc(current.lengthYears), FO_LIMITS.minSeasons, FO_LIMITS.maxSeasons)
  return convertOffer(current.capHit, from, toSeasons, snap, goodwill, coach)
}

/**
 * What an offer made for `fromSeasons` is worth for `toSeasons` on Ray's own line (5.3): the
 * ceiling moves F x (1 + shift) x 2% per season, so an offer moves by the same amount. Rounded
 * DOWN to the step, so converting there and back never raises it (no ratchet by flipping the
 * term). Because the line is straight, an offer at or below C for one term converts to at or
 * below C for another. Not clamped: the caller clamps to the range.
 */
export function convertOffer(
  cap: number,
  fromSeasons: number,
  toSeasons: number,
  snap: Snapshot,
  goodwill: number,
  coach: -1 | 0 | 1,
): number {
  if (fromSeasons === toSeasons) return cap
  const gw = clampInt(Math.trunc(goodwill), FO_LIMITS.goodwillMin, FO_LIMITS.goodwillMax)
  const cw = clampInt(Math.trunc(coach), -1, 1)
  const shiftBp =
    basisPoints(FO_LIMITS.goodwillStepPct) * gw + basisPoints(FO_LIMITS.coachStepPct) * cw
  const shifted = snap.fair.capHit * (BP + shiftBp) // x BP
  const delta =
    (shifted * basisPoints(FO_LIMITS.termStepPct) * (fromSeasons - toSeasons)) / (BP * BP)
  return roundCapDown(cap + delta)
}

/**
 * What an earlier offer is worth as a floor for `toSeasons`. For the same term it is the offer
 * itself. For another term the offer is first limited to the exact ceiling line of its own term
 * (an offer the range floor held up is worth what the line says, not what the floor gave),
 * then moved along the line (`convertOffer`). So the result never passes C of the new term.
 */
export function offerFloorAt(
  offer: DealTerms,
  toSeasons: number,
  snap: Snapshot,
  goodwill: number,
  coach: -1 | 0 | 1,
): number {
  if (offer.seasons === toSeasons) return offer.capHit
  const worth = Math.min(offer.capHit, ceilingLine(snap, goodwill, coach, offer.seasons))
  return convertOffer(worth, offer.seasons, toSeasons, snap, goodwill, coach)
}
