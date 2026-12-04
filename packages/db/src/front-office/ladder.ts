// Ray's decision ladder (design 5.4, 6.3, 6.5, 7.1). Pure: no clock, no random, no database.
//
// `decide` turns one player message (already read into an `Intent` by the fast model, which binds
// nothing) into a `Decision`: what Ray offers, why, and what it costs the player in patience.
// The AI writes words from the decision and may not add a number. There is NO input for Sully
// (the player's mode): the same inputs give the same decision for every player (I5).
import { FO_LIMITS } from './constants.js'
import { dealOptions } from './options.js'
import { patienceAfter, type Abuse } from './patience.js'
import {
  basisPoints,
  ceilingOf,
  offerFloorAt,
  openingOffer,
  rangeOf,
  roundCapNearest,
  roundCapUp,
} from './range.js'
import type { DealTerms, Decision, Intent, ReasonKey, Snapshot } from './types.js'

/** `Intent.asksAbout` value the fast model sets when the player asks for Ray's final offer. */
export const FINAL_OFFER_TOPIC = 'final_offer'

export interface DecideInput {
  snap: Snapshot
  /** Good will points (-3..+3). PRIVATE. */
  goodwill: number
  /** The coach's word (-1, 0, +1). PRIVATE. */
  coach: -1 | 0 | 1
  /** Ray's offers so far, oldest first. Empty: he has not posted his opening yet. */
  offers: readonly DealTerms[]
  /** This turn's round, counted from 1 (the player's messages in the talk, this one included). */
  round: number
  /** Patience before this message. */
  patience: number
  intent: Intent
  abuse: Abuse
  /** How many wild asks the talk had before this message. */
  wildSoFar: number
  /**
   * The reasons the CALLER checked against facts (goal records, contract year, a stat the player
   * cited, a comparable Ray was asked for). A reason the player claims that is not listed here
   * moves nothing. `term_trade` is checked here (the ask changes the term) and only reprices.
   */
  verifiedReasons?: readonly ReasonKey[]
  /** The previous turn's ask, to catch the same ask again with no new reason. */
  prevAsk?: { capHit: number; seasons?: number } | null
  /**
   * The player's latest earlier ask in this talk (cap hit, and the term it was made at). Used only
   * when this message names no cap hit: the final offer or a move never passes it (FIX-F).
   */
  latestAsk?: { capHit: number; seasons?: number } | null
  /**
   * The second options Ray showed in earlier offer posts (talk v2). Each is an offer he made, so each
   * counts as a floor at its own term: he never lowers an option he showed.
   */
  shown?: readonly DealTerms[]
}

const BP = 10_000

function legalSeasons(n: number): boolean {
  return Number.isInteger(n) && n >= FO_LIMITS.minSeasons && n <= FO_LIMITS.maxSeasons
}

/**
 * One turn of the ladder.
 *
 * - Ray never offers or accepts below his own last offer (converted to the asked term along his
 *   own ceiling line, rounded down, so a term flip never raises an offer).
 * - Ray never raises without a checked reason; a valid reason closes `moveShare` of the gap to C.
 * - Ray never offers above C (except to hold an offer he already made, if good will dropped).
 * - The final offer is C. It comes at round `finalOfferRound`, on request, or at low patience.
 *   It is never above the player's own ask: when this message (or, if it names no cap hit, his
 *   latest earlier ask at this term) asks for A, the final stage gives min(C, A). An ask at or
 *   below C is AGREED at the ask (a term sheet at the ask), not met with C. An ask below Ray's
 *   standing offer is agreed at that offer (Ray never lowers it). An ask above C hears C.
 * - An ask at or below Ray's offer is answered with the offer. An ask above his offer and at or
 *   below C is agreed only after a checked reason or at the final stage.
 * - The talk ends (`close`) on a walk or on severe abuse.
 */
export function decide(a: DecideInput): Decision {
  const { snap, intent } = a
  const { lo, hi } = rangeOf(snap.fair)
  const fairSeasons = snap.fair.seasons
  const last = a.offers.at(-1) ?? null
  const carriesTerms = intent.kind === 'ask' || intent.kind === 'counter'

  // --- what the player asked for ---
  const askedSeasons = carriesTerms ? intent.terms?.seasons : undefined
  const seasonsOk = askedSeasons === undefined || legalSeasons(askedSeasons)
  const term =
    askedSeasons !== undefined && seasonsOk ? askedSeasons : (last?.seasons ?? fairSeasons)
  const rawCap = carriesTerms ? intent.terms?.capHit : undefined
  const askCap = typeof rawCap === 'number' && Number.isFinite(rawCap) ? rawCap : null
  const wild = carriesTerms && ((askCap !== null && askCap > hi) || !seasonsOk)

  // --- the reasons that count ---
  const claimed = new Set(intent.reasons.map((r) => r.kind))
  const verified = new Set(a.verifiedReasons ?? [])
  const termTrade =
    claimed.has('term_trade') &&
    askedSeasons !== undefined &&
    seasonsOk &&
    askedSeasons !== (last?.seasons ?? fairSeasons)
  const reasonKeys: ReasonKey[] = []
  for (const k of [
    'goal_met',
    'contract_year',
    'term_trade',
    'stat_cited',
    'comparable_asked',
  ] as const) {
    if (k === 'term_trade' ? termTrade : claimed.has(k) && verified.has(k)) reasonKeys.push(k)
  }
  const movable = reasonKeys.some((k) => k !== 'term_trade')

  // --- patience ---
  const repeatNoReason =
    a.prevAsk != null &&
    askCap !== null &&
    a.prevAsk.capHit === askCap &&
    (a.prevAsk.seasons ?? null) === (askedSeasons ?? null) &&
    reasonKeys.length === 0
  const patience = Math.max(0, a.patience)
  const after = patienceAfter(patience, {
    wild,
    wildSoFar: a.wildSoFar,
    repeatNoReason,
    abuse: a.abuse,
  })
  const patienceDelta = after - patience

  // --- the talk ends ---
  if (a.abuse === 'severe' || intent.kind === 'walk') {
    return {
      stance: 'close',
      offer: null,
      reasonKeys: [],
      patienceDelta,
      allowedNumbers: [],
      sullyLine: 'none',
      halLine: false,
    }
  }

  // --- Ray's number for this term ---
  const ceiling = ceilingOf(snap, a.goodwill, a.coach, term)
  let cur: number
  if (a.offers.length === 0) {
    cur = openingOffer(ceiling, snap, term)
  } else {
    let floor = lo
    for (const o of a.offers)
      floor = Math.max(floor, offerFloorAt(o, term, snap, a.goodwill, a.coach))
    // A second option Ray showed is a floor at ITS OWN term only: converted to another term it could
    // carry a range-floor lift back into the offer it came from (a raise with no reason).
    for (const o of a.shown ?? []) if (o.seasons === term) floor = Math.max(floor, o.capHit)
    cur = Math.min(hi, floor)
  }
  // Ray never lowers an offer: if good will fell since, his own last offer still stands.
  const top = Math.max(ceiling, cur)
  const finalStage =
    intent.asksAbout === FINAL_OFFER_TOPIC ||
    a.round >= FO_LIMITS.finalOfferRound ||
    after <= FO_LIMITS.patienceFinalAt
  const askUp = askCap === null ? null : roundCapUp(Math.max(0, askCap))
  // The player's latest earlier ask, when this message names no cap hit and the term is the same.
  const priorUp =
    askCap === null &&
    a.latestAsk != null &&
    Number.isFinite(a.latestAsk.capHit) &&
    (a.latestAsk.seasons === undefined || a.latestAsk.seasons === term)
      ? roundCapUp(Math.max(0, a.latestAsk.capHit))
      : null
  const termChanged = last !== null && term !== last.seasons
  const gap = top - cur
  const moveTo = (): number =>
    Math.min(
      top,
      cur +
        Math.max(FO_LIMITS.capStep, roundCapNearest((gap * basisPoints(FO_LIMITS.moveShare)) / BP)),
    )

  const make = (stance: Decision['stance'], capHit: number): Decision => {
    const offer: DealTerms = {
      contractType: snap.fair.contractType,
      capHit,
      seasons: term,
    }
    const numbers = new Set<number>([offer.capHit, offer.seasons])
    if (askCap !== null) numbers.add(askCap)
    if (askedSeasons !== undefined && seasonsOk) numbers.add(askedSeasons)
    // Talk v2: a hold, a move and a final offer come as two options (the offer and the same offer
    // at a second term). An agreement has a term sheet instead.
    const options =
      stance === 'hold' || stance === 'move' || stance === 'final'
        ? dealOptions({
            snap,
            goodwill: a.goodwill,
            coach: a.coach,
            offer,
            offers: a.offers,
            shown: a.shown ?? [],
          })
        : null
    for (const o of options ?? []) {
      numbers.add(o.capHit)
      numbers.add(o.seasons)
    }
    return {
      stance,
      offer,
      reasonKeys,
      patienceDelta,
      allowedNumbers: [...numbers],
      // one candid Sully line when the final offer is first posted; derived from that flag only
      sullyLine: stance === 'final' && cur < top ? 'final_advice' : 'none',
      halLine: after <= FO_LIMITS.patienceFinalAt && patience > FO_LIMITS.patienceFinalAt,
      ...(termChanged ? { termChanged: true } : {}),
      ...(options === null ? {} : { options }),
      ...(patienceDelta < 0 && a.abuse === 'none'
        ? { patienceWhy: repeatNoReason ? ('repeat' as const) : ('wild' as const) }
        : {}),
    }
  }

  // --- the ladder ---
  if (a.offers.length === 0 && intent.kind === 'accept_attempt') return make('hold', cur) // nothing posted yet
  if (intent.kind === 'accept_attempt') return make('agree', cur)
  if (askUp !== null && askUp <= cur) return make('agree', cur) // a lower ask: the offer stands
  if (askUp !== null && askUp <= top) {
    // an ask above Ray's offer and within C
    if (finalStage) return make('agree', askUp)
    if (movable) {
      const target = moveTo()
      return askUp <= target ? make('agree', askUp) : make('move', target)
    }
    return make('hold', cur)
  }
  // no ask, or an ask above C
  if (priorUp !== null && priorUp <= top && (finalStage || movable)) {
    // the player's own earlier ask is inside C: Ray never offers more than it
    if (priorUp <= cur) return make('agree', cur)
    if (finalStage) return make('agree', priorUp)
    const target = moveTo()
    return priorUp <= target ? make('agree', priorUp) : make('move', target)
  }
  if (finalStage) return make('final', top)
  if (movable) {
    const target = moveTo()
    return target > cur ? make('move', target) : make('final', top)
  }
  if (a.offers.length === 0 || carriesTerms) return make('hold', cur)
  return make('reply_only', cur)
}
