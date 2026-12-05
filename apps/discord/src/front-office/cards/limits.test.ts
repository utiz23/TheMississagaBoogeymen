import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  FO_LIMITS,
  decide,
  dealOptions,
  openingOffer,
  ceilingOf,
  rangeOf,
  type DealTerms,
  type Intent,
  type Snapshot,
} from '@eanhl/db/front-office'
import {
  askForLimits,
  decisionFromAnswer,
  ladderWithinLimits,
  meetsAsk,
  referenceOf,
} from '../card-turn.ts'
import { fuzzOffers } from './fuzz-offers.ts'
import { checkOffers, limitFor, offerBreaches, talkLimits, type TalkLimits } from './limits.ts'

const rngOf = (seed: number): (() => number) => {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

const snapOf = (capHit: number, seasons: number): Snapshot => ({
  fair: { contractType: 'one-way', capHit, seasons, value: 0.5 },
  ruleVersion: 'test',
  inputs: { role: 'skater', ppg: 1.8 },
  at: '2026-12-01T00:00:00.000Z',
})

const SNAP = snapOf(4_000_000, 3)
const deal = (capHit: number, seasons: number): DealTerms => ({
  contractType: 'one-way',
  capHit,
  seasons,
})

function limitsOf(over: Partial<Parameters<typeof talkLimits>[0]> = {}): TalkLimits {
  return talkLimits({
    snap: SNAP,
    goodwill: 0,
    coach: 0,
    offers: [deal(3_675_000, 3)],
    shown: [deal(3_750_000, 2)],
    latestAsk: null,
    ...over,
  })
}

void test('talkLimits: one entry per term, floor <= step <= max, all inside the range and on the step', () => {
  const l = limitsOf()
  assert.equal(l.terms.length, FO_LIMITS.maxSeasons)
  assert.deepEqual([l.lo, l.hi], [3_400_000, 4_600_000])
  for (const t of l.terms) {
    assert.ok(t.floor >= l.lo && t.max <= l.hi, `term ${String(t.seasons)} in range`)
    assert.ok(t.floor <= t.step && t.step <= t.max)
    assert.equal(t.top, t.max)
    for (const n of [t.floor, t.step, t.max]) assert.equal(n % FO_LIMITS.capStep, 0)
  }
  const t3 = limitFor(l, 3)
  assert.deepEqual([t3?.floor, t3?.max], [3_675_000, 4_000_000])
  // A deal Ray showed is a floor at its own term.
  assert.equal(limitFor(l, 2)?.floor, 3_750_000)
})

void test('talkLimits: his ask caps the highest offer at that term only, and never under the floor', () => {
  const l = limitsOf({ latestAsk: { capHit: 3_800_000, seasons: 3 } })
  assert.equal(limitFor(l, 3)?.top, 3_800_000)
  assert.equal(limitFor(l, 2)?.ask, null)
  const low = limitsOf({ latestAsk: { capHit: 3_000_000 } })
  assert.equal(limitFor(low, 3)?.top, 3_675_000)
  // An ask with no term counts for the term of Ray's latest offer.
  assert.equal(limitFor(low, 3)?.ask, 3_000_000)
  assert.deepEqual(askForLimits({ capHit: 5, seasons: 9 }, null), { capHit: 5 })
  assert.deepEqual(askForLimits(null, { capHit: 7, seasons: 2 }), { capHit: 7, seasons: 2 })
})

void test('checkOffers: a legal answer is kept as it is', () => {
  const l = limitsOf()
  const r = checkOffers([deal(3_900_000, 3), deal(4_000_000, 2)], l)
  assert.equal(r.changed, false)
  assert.deepEqual(r.offers, [deal(3_900_000, 3), deal(4_000_000, 2)])
})

void test('checkOffers: above the maximum, below an earlier offer, off the step, a wrong type', () => {
  const l = limitsOf()
  const high = checkOffers([{ capHit: 99_000_000, seasons: 3, contractType: 'one-way' }], l)
  assert.deepEqual(high.offers, [deal(4_000_000, 3)])
  assert.equal(high.changed, true)
  assert.match(high.notes.join(' '), /3 seasons/)
  assert.deepEqual(checkOffers([deal(1, 3)], l).offers, [deal(3_675_000, 3)])
  assert.deepEqual(checkOffers([deal(3_912_345, 3)], l).offers, [deal(3_900_000, 3)])
  const typed = checkOffers([{ capHit: 3_900_000, seasons: 3, contractType: 'entry-level' }], l)
  assert.deepEqual(typed.offers, [deal(3_900_000, 3)])
})

void test('checkOffers: no deal, a broken term, the same term twice, a third deal', () => {
  const l = limitsOf()
  assert.deepEqual(checkOffers(undefined, l), { offers: [], changed: false, notes: [] })
  assert.equal(checkOffers('two deals', l).changed, true)
  assert.deepEqual(checkOffers([{ capHit: 3_900_000, seasons: 9 }], l).offers, [])
  assert.deepEqual(checkOffers([{ capHit: 3_900_000, seasons: 2.5 }], l).offers, [])
  assert.deepEqual(checkOffers([{ capHit: '3900000', seasons: 3 }], l).offers, [])
  assert.deepEqual(checkOffers([deal(3_900_000, 3), deal(3_950_000, 3)], l).offers, [
    deal(3_900_000, 3),
  ])
  const many = checkOffers([deal(3_900_000, 3), deal(4_000_000, 2), deal(3_700_000, 4)], l)
  assert.equal(many.offers.length, 2)
  assert.equal(many.changed, true)
})

void test('offerBreaches names each limit a deal list breaks', () => {
  const l = limitsOf({ latestAsk: { capHit: 3_800_000, seasons: 3 } })
  assert.deepEqual(offerBreaches([deal(3_800_000, 3)], l), [])
  assert.match(offerBreaches([deal(3_900_000, 3)], l).join(';'), /own ask/)
  assert.match(offerBreaches([deal(3_600_000, 3)], l).join(';'), /earlier offer/)
  assert.match(offerBreaches([deal(4_600_000, 3)], l).join(';'), /above the maximum/)
  assert.match(offerBreaches([deal(9_000_000, 3)], l).join(';'), /outside the range/)
  assert.match(offerBreaches([deal(3_800_001, 3)], l).join(';'), /step/)
  assert.match(offerBreaches([deal(3_800_000, 8)], l).join(';'), /legal term/)
  assert.match(
    offerBreaches([{ contractType: 'two-way', capHit: 3_800_000, seasons: 3 }], l).join(';'),
    /contract type/,
  )
})

/** A random talk state: fair deal, good will, coach, offers so far, shown deals, an ask. */
function randomState(rand: () => number): Parameters<typeof talkLimits>[0] {
  const fairCap = Math.round((900_000 + rand() * 19_000_000) / 25_000) * 25_000
  const snap = snapOf(fairCap, 1 + Math.floor(rand() * 7))
  const goodwill = Math.floor(rand() * 7) - 3
  const coach = (Math.floor(rand() * 3) - 1) as -1 | 0 | 1
  const { lo, hi } = rangeOf(snap.fair)
  const offers: DealTerms[] = []
  const shown: DealTerms[] = []
  const first: DealTerms = {
    contractType: 'one-way',
    capHit: openingOffer(
      ceilingOf(snap, goodwill, coach, snap.fair.seasons),
      snap,
      snap.fair.seasons,
    ),
    seasons: snap.fair.seasons,
  }
  shown.push(...dealOptions({ snap, goodwill, coach, offer: first, offers: [] }).slice(1))
  offers.push(first)
  const more = Math.floor(rand() * 4)
  for (let i = 0; i < more; i++) {
    const l = talkLimits({ snap, goodwill, coach, offers, shown, latestAsk: null })
    const t = l.terms[Math.floor(rand() * l.terms.length)]
    if (t === undefined) continue
    const span = Math.max(0, (t.max - t.floor) / 25_000)
    const next = deal(t.floor + Math.floor(rand() * (span + 1)) * 25_000, t.seasons)
    if (rand() < 0.5) offers.push(next)
    else shown.push(next)
  }
  const ask =
    rand() < 0.3
      ? null
      : {
          capHit: Math.round(lo * 0.7 + rand() * (hi * 1.4 - lo * 0.7)),
          ...(rand() < 0.5 ? {} : { seasons: 1 + Math.floor(rand() * 7) }),
        }
  return { snap, goodwill, coach, offers, shown, latestAsk: ask }
}

void test('property: whatever the model returns, the checked offers break no hard limit (20,000 answers)', () => {
  const rand = rngOf(20261205)
  let kept = 0
  for (let i = 0; i < 20_000; i++) {
    const state = randomState(rand)
    const limits = talkLimits(state)
    const raw = fuzzOffers(rand)
    const r = checkOffers(raw, limits)
    const bad = offerBreaches(r.offers, limits)
    assert.deepEqual(bad, [], `answer ${JSON.stringify(raw)} gave ${JSON.stringify(r.offers)}`)
    kept += r.offers.length
    // The decision made from it (the second deal of the term rule included) breaks none either.
    const d = decisionFromAnswer({
      answer: { offers: r.offers, final: rand() < 0.2, bringInHal: rand() < 0.2 },
      limits,
      snap: state.snap,
      goodwill: state.goodwill,
      coach: state.coach,
      hist: {
        offers: [...state.offers],
        shown: [...state.shown],
        latestOptions: null,
        finalGiven: false,
        halSpoke: false,
      },
      ladder: {
        stance: 'hold',
        offer: null,
        reasonKeys: [],
        patienceDelta: 0,
        allowedNumbers: [],
        sullyLine: 'none',
        halLine: false,
      },
      askNow: null,
      carries: false,
    })
    const said = d.stance === 'agree' ? [d.offer] : (d.options ?? [])
    assert.deepEqual(
      offerBreaches(
        said.filter((o): o is DealTerms => o !== null),
        limits,
      ),
      [],
      `decision ${JSON.stringify(said)}`,
    )
  }
  assert.ok(kept > 5000, 'the fuzz makes real deals too')
})

void test('property: the fixed ladder (the reference and the fallback) stays inside the same limits (8,000 turns)', () => {
  const rand = rngOf(4242)
  const kinds: Intent['kind'][] = ['ask', 'counter', 'question', 'chat']
  for (let i = 0; i < 8_000; i++) {
    const state = randomState(rand)
    const { lo, hi } = rangeOf(state.snap.fair)
    const kind = kinds[Math.floor(rand() * kinds.length)] ?? 'chat'
    const carries = kind === 'ask' || kind === 'counter'
    const terms =
      carries && rand() < 0.9
        ? {
            ...(rand() < 0.8
              ? { capHit: Math.round(lo * 0.8 + rand() * (hi * 1.3 - lo * 0.8)) }
              : {}),
            ...(rand() < 0.5 ? { seasons: 1 + Math.floor(rand() * 8) } : {}),
          }
        : undefined
    const intent: Intent = {
      kind,
      ...(terms === undefined ? {} : { terms }),
      reasons:
        rand() < 0.4 ? [{ kind: 'contract_year' }] : rand() < 0.2 ? [{ kind: 'term_trade' }] : [],
      ...(rand() < 0.15 ? { asksAbout: 'final_offer' } : {}),
    }
    const askNow =
      carries && terms?.capHit !== undefined
        ? {
            capHit: terms.capHit,
            ...(terms.seasons === undefined ? {} : { seasons: terms.seasons }),
          }
        : null
    const prior =
      state.latestAsk === null
        ? null
        : {
            ...state.latestAsk,
            seasons: state.latestAsk.seasons ?? state.offers.at(-1)?.seasons ?? 1,
          }
    const limits = talkLimits({ ...state, latestAsk: askForLimits(askNow, prior) })
    const ladder = ladderWithinLimits(
      decide({
        snap: state.snap,
        goodwill: state.goodwill,
        coach: state.coach,
        offers: state.offers,
        round: 1 + Math.floor(rand() * 6),
        patience: Math.floor(rand() * 4),
        intent,
        abuse: 'none',
        wildSoFar: 0,
        verifiedReasons: rand() < 0.5 ? ['contract_year'] : [],
        prevAsk: null,
        latestAsk: prior,
        shown: state.shown,
      }),
      limits,
    )
    const ref = referenceOf(ladder)
    assert.deepEqual(
      offerBreaches(ref.offers, limits),
      [],
      `ladder ${ladder.stance} ${JSON.stringify(ref.offers)} intent ${JSON.stringify(intent)} state ${JSON.stringify({ o: state.offers, s: state.shown, a: prior, f: state.snap.fair, g: state.goodwill, c: state.coach })}`,
    )
    // The checked reference is the reference: the fake model's default answer needs no change.
    assert.deepEqual(checkOffers(ref.offers, limits).offers, ref.offers)
  }
})

void test('meetsAsk: Ray gives the ask, or names his standing offer to a lower ask of this message', () => {
  const l = limitsOf({ latestAsk: { capHit: 3_800_000, seasons: 3 } })
  assert.equal(meetsAsk(deal(3_800_000, 3), l, false), true)
  assert.equal(meetsAsk(deal(3_700_000, 3), l, true), false)
  const low = limitsOf({ latestAsk: { capHit: 3_000_000, seasons: 3 } })
  assert.equal(meetsAsk(deal(3_675_000, 3), low, true), true)
  assert.equal(meetsAsk(deal(3_675_000, 3), low, false), false)
  const wild = limitsOf({ latestAsk: { capHit: 9_000_000, seasons: 3 } })
  assert.equal(meetsAsk(deal(4_000_000, 3), wild, true), false)
})
