import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { FO_LIMITS } from './constants.js'
import { decide, FINAL_OFFER_TOPIC, type DecideInput } from './ladder.js'
import { ceilingOf, offerFloorAt, openingOffer, rangeOf, roundCapUp } from './range.js'
import { validateSheet } from './sheet.js'
import { FO_REASON_KEYS, type DealTerms, type Intent, type Snapshot } from './types.js'

const STEP = FO_LIMITS.capStep

function snap(capHit: number, seasons: number, value = 0.5): Snapshot {
  return {
    fair: { contractType: value < 0.22 ? 'two-way' : 'one-way', capHit, seasons, value },
    ruleVersion: 'test-1',
    inputs: null,
    at: '2026-12-03T00:00:00.000Z',
  }
}

function rng(seed: number): () => number {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

// Fair $4M, fair term 4, no good will, no coach: C = $4.0M, range $3.4M to $4.6M, opening $3.675M.
const S = snap(4_000_000, 4)
const deal = (capHit: number, seasons = 4): DealTerms => ({
  contractType: 'one-way',
  capHit,
  seasons,
})
const ask = (capHit?: number, seasons?: number, reasons: Intent['reasons'] = []): Intent => ({
  kind: 'ask',
  terms: {
    ...(capHit === undefined ? {} : { capHit }),
    ...(seasons === undefined ? {} : { seasons }),
  },
  reasons,
})
const chat: Intent = { kind: 'chat', reasons: [] }

function input(over: Partial<DecideInput> = {}): DecideInput {
  return {
    snap: S,
    goodwill: 0,
    coach: 0,
    offers: [deal(3_675_000)],
    round: 2,
    patience: 3,
    intent: chat,
    abuse: 'none',
    wildSoFar: 0,
    ...over,
  }
}

void test('opening: no offer yet, Ray posts 92% of C and holds', () => {
  const d = decide(input({ offers: [], round: 1 }))
  assert.equal(d.stance, 'hold')
  assert.deepEqual(d.offer, deal(3_675_000))
  assert.equal(d.patienceDelta, 0)
  assert.equal(d.sullyLine, 'none')
  assert.deepEqual(
    [...d.allowedNumbers].sort((x, y) => x - y),
    [2, 4, 3_675_000, 3_825_000], // the offer, and the second option (2 seasons)
  )
  assert.deepEqual(d.options, [deal(3_675_000), deal(3_825_000, 2)])
})

void test('opening: "I take it" before any offer is on the table posts the opening, it does not agree', () => {
  const d = decide(input({ offers: [], round: 1, intent: { kind: 'accept_attempt', reasons: [] } }))
  assert.equal(d.stance, 'hold')
  assert.deepEqual(d.offer, deal(3_675_000))
})

void test('chat with no ask: Ray replies and the offer stays', () => {
  const d = decide(input())
  assert.equal(d.stance, 'reply_only')
  assert.deepEqual(d.offer, deal(3_675_000))
  assert.deepEqual(d.reasonKeys, [])
})

void test('no raise without a checked reason: the ask is held', () => {
  const d = decide(input({ intent: ask(4_200_000) }))
  assert.equal(d.stance, 'hold')
  assert.equal(d.offer?.capHit, 3_675_000)
  // an ask inside C is held too, until a reason or the final stage
  const e = decide(input({ intent: ask(4_000_000) }))
  assert.equal(e.stance, 'hold')
  assert.equal(e.offer?.capHit, 3_675_000)
})

void test('a reason the caller did not verify moves nothing', () => {
  const d = decide(input({ intent: ask(4_200_000, undefined, [{ kind: 'goal_met' }]) }))
  assert.equal(d.stance, 'hold')
  assert.deepEqual(d.reasonKeys, [])
  assert.equal(d.offer?.capHit, 3_675_000)
})

void test('a verified reason closes half the gap to C, rounded to $25K', () => {
  const run = (offerCap: number) =>
    decide(
      input({
        offers: [deal(offerCap)],
        intent: ask(4_200_000, undefined, [{ kind: 'goal_met' }]),
        verifiedReasons: ['goal_met'],
      }),
    )
  const first = run(3_675_000)
  assert.equal(first.stance, 'move')
  assert.equal(first.offer?.capHit, 3_850_000)
  assert.deepEqual(first.reasonKeys, ['goal_met'])
  assert.equal(run(3_850_000).offer?.capHit, 3_925_000)
  assert.equal(run(3_925_000).offer?.capHit, 3_975_000)
  assert.equal(run(3_975_000).offer?.capHit, 4_000_000)
  // at C there is nothing left to move: the offer is final
  const last = run(4_000_000)
  assert.equal(last.stance, 'final')
  assert.equal(last.offer?.capHit, 4_000_000)
  assert.equal(last.sullyLine, 'none')
})

void test('an ask at or below the move target is agreed at the ask (rounded up, never below it)', () => {
  const d = decide(
    input({
      intent: ask(3_810_000, undefined, [{ kind: 'contract_year' }]),
      verifiedReasons: ['contract_year'],
    }),
  )
  assert.equal(d.stance, 'agree')
  assert.equal(d.offer?.capHit, 3_825_000)
})

void test('a lower ask than Ray offer is answered with the offer', () => {
  const d = decide(input({ intent: ask(3_500_000) }))
  assert.equal(d.stance, 'agree')
  assert.equal(d.offer?.capHit, 3_675_000)
  const lowball = decide(input({ intent: ask(100_000) }))
  assert.equal(lowball.stance, 'agree')
  assert.equal(lowball.offer?.capHit, 3_675_000)
})

void test('"I take it" agrees at the offer on the table', () => {
  const d = decide(input({ intent: { kind: 'accept_attempt', reasons: [] } }))
  assert.equal(d.stance, 'agree')
  assert.equal(d.offer?.capHit, 3_675_000)
})

void test('the final offer is C after round 4, once, with one Sully line', () => {
  const d = decide(input({ round: FO_LIMITS.finalOfferRound, intent: ask(5_000_000) }))
  assert.equal(d.stance, 'final')
  assert.equal(d.offer?.capHit, 4_000_000)
  assert.equal(d.sullyLine, 'final_advice')
  assert.equal(d.patienceDelta, 0) // the first wild ask is a free joke
  const again = decide(
    input({ offers: [deal(3_675_000), deal(4_000_000)], round: 5, intent: ask(5_000_000) }),
  )
  assert.equal(again.stance, 'final')
  assert.equal(again.offer?.capHit, 4_000_000)
  assert.equal(again.sullyLine, 'none')
})

void test('the player can ask for the final offer', () => {
  const d = decide(
    input({ round: 2, intent: { kind: 'question', reasons: [], asksAbout: FINAL_OFFER_TOPIC } }),
  )
  assert.equal(d.stance, 'final')
  assert.equal(d.offer?.capHit, 4_000_000)
})

void test('at the final stage an ask inside C is agreed at the ask, an ask above C hears C', () => {
  const inside = decide(input({ round: 4, intent: ask(3_900_000) }))
  assert.equal(inside.stance, 'agree')
  assert.equal(inside.offer?.capHit, 3_900_000)
  const above = decide(input({ round: 4, intent: ask(4_300_000) }))
  assert.equal(above.stance, 'final')
  assert.equal(above.offer?.capHit, 4_000_000)
})

// ── FIX-F: no final offer above the player's own ask (operator trial, talk 3) ──

// The trial: fair $13.375M x 6, C at 2 seasons $14.45M. Ray opened $12.3M x 6; "15m 2 seasons" gave a
// hold at $13.35M x 2; round 4 was "13,8 and we have a deal".
const TRIAL = snap(13_375_000, 6)
const TRIAL_OFFERS = [deal(12_300_000, 6), deal(13_350_000, 2)]

void test('trial transcript: "13,8" at round 4 is agreed at $13.8M, never at C $14.45M', () => {
  const c = ceilingOf(TRIAL, 0, 0, 2)
  assert.equal(c, 14_450_000)
  const d = decide({
    snap: TRIAL,
    goodwill: 0,
    coach: 0,
    offers: TRIAL_OFFERS,
    round: 4,
    patience: 3,
    intent: ask(13_800_000),
    abuse: 'none',
    wildSoFar: 0,
  })
  assert.equal(d.stance, 'agree')
  assert.equal(d.offer?.capHit, 13_800_000)
  assert.equal(d.offer.seasons, 2)
})

void test('trial transcript: an unread ask of an earlier turn still caps the final offer', () => {
  // round 4, the player only says "ok deal?": his latest ask ($13.8M at 2 seasons) is inside C
  const d = decide({
    snap: TRIAL,
    goodwill: 0,
    coach: 0,
    offers: TRIAL_OFFERS,
    round: 4,
    patience: 3,
    intent: chat,
    abuse: 'none',
    wildSoFar: 0,
    latestAsk: { capHit: 13_800_000, seasons: 2 },
  })
  assert.equal(d.stance, 'agree')
  assert.equal(d.offer?.capHit, 13_800_000)
})

void test('the final offer is min(C, the latest ask): an earlier in-range ask caps it', () => {
  const finalQ: Intent = { kind: 'question', reasons: [], asksAbout: FINAL_OFFER_TOPIC }
  const inside = decide(
    input({ round: 2, intent: finalQ, latestAsk: { capHit: 3_800_000, seasons: 4 } }),
  )
  assert.equal(inside.stance, 'agree')
  assert.equal(inside.offer?.capHit, 3_800_000)
  // an earlier ask above C: the final offer is C, which is below the ask
  const above = decide(
    input({ round: 2, intent: finalQ, latestAsk: { capHit: 4_300_000, seasons: 4 } }),
  )
  assert.equal(above.stance, 'final')
  assert.equal(above.offer?.capHit, 4_000_000)
  // an earlier ask at another term does not cap this term
  const other = decide(
    input({ round: 2, intent: finalQ, latestAsk: { capHit: 3_800_000, seasons: 3 } }),
  )
  assert.equal(other.stance, 'final')
  assert.equal(other.offer?.capHit, 4_000_000)
  // an earlier ask below Ray's offer: Ray never lowers it, the offer stands (agreed)
  const below = decide(
    input({ round: 2, intent: finalQ, latestAsk: { capHit: 3_500_000, seasons: 4 } }),
  )
  assert.equal(below.stance, 'agree')
  assert.equal(below.offer?.capHit, 3_675_000)
  // a current ask wins over the earlier one
  const now = decide(
    input({
      round: 4,
      intent: ask(4_300_000),
      latestAsk: { capHit: 3_800_000, seasons: 4 },
    }),
  )
  assert.equal(now.stance, 'final')
  assert.equal(now.offer?.capHit, 4_000_000)
})

void test('a move never overshoots the earlier ask', () => {
  // verified reason, no new ask: the move target ($3.85M) would pass an earlier ask of $3.75M
  const d = decide(
    input({
      intent: { kind: 'chat', reasons: [{ kind: 'contract_year' }] },
      verifiedReasons: ['contract_year'],
      latestAsk: { capHit: 3_750_000, seasons: 4 },
    }),
  )
  assert.equal(d.stance, 'agree')
  assert.equal(d.offer?.capHit, 3_750_000)
  const far = decide(
    input({
      intent: { kind: 'chat', reasons: [{ kind: 'contract_year' }] },
      verifiedReasons: ['contract_year'],
      latestAsk: { capHit: 3_950_000, seasons: 4 },
    }),
  )
  assert.equal(far.stance, 'move')
  assert.ok((far.offer?.capHit ?? 0) <= 3_950_000)
})

void test('a chat or question with an earlier ask and no final stage changes nothing', () => {
  const d = decide(input({ intent: chat, latestAsk: { capHit: 3_900_000, seasons: 4 } }))
  assert.equal(d.stance, 'reply_only')
  assert.equal(d.offer?.capHit, 3_675_000)
})

void test('a term-converted offer sets termChanged; the same term does not', () => {
  const d = decide(
    input({
      snap: TRIAL,
      offers: [deal(12_300_000, 6)],
      round: 1,
      intent: ask(15_000_000, 2, [{ kind: 'term_trade' }]),
    }),
  )
  assert.equal(d.offer?.seasons, 2)
  assert.equal(d.termChanged, true)
  const same = decide(input({ intent: ask(3_900_000) }))
  assert.equal(same.termChanged, undefined)
  const noTerms = decide(input({ intent: chat }))
  assert.equal(noTerms.termChanged, undefined)
})

void test('wild asks: the first is free, later ones cost 1, and low patience brings Hal and the final offer', () => {
  const first = decide(input({ intent: ask(9_000_000), wildSoFar: 0 }))
  assert.equal(first.patienceDelta, 0)
  assert.equal(first.stance, 'hold')
  const second = decide(input({ intent: ask(9_000_000), wildSoFar: 1, patience: 3 }))
  assert.equal(second.patienceDelta, -1)
  assert.equal(second.halLine, false)
  const third = decide(input({ intent: ask(9_000_000), wildSoFar: 2, patience: 2 }))
  assert.equal(third.patienceDelta, -1)
  assert.equal(third.stance, 'final')
  assert.equal(third.offer?.capHit, 4_000_000)
  assert.equal(third.halLine, true)
})

void test('an ask in the range but above C is fair: it costs nothing', () => {
  const d = decide(input({ intent: ask(4_500_000), wildSoFar: 3 }))
  assert.equal(d.patienceDelta, 0)
})

void test('the same ask again with no new reason costs 1', () => {
  const d = decide(input({ intent: ask(4_200_000), prevAsk: { capHit: 4_200_000 } }))
  assert.equal(d.patienceDelta, -1)
  const withReason = decide(
    input({
      intent: ask(4_200_000, undefined, [{ kind: 'goal_met' }]),
      prevAsk: { capHit: 4_200_000 },
      verifiedReasons: ['goal_met'],
    }),
  )
  assert.equal(withReason.patienceDelta, 0)
})

void test('abuse: mild costs 1, strong costs 2, severe closes the talk, a walk closes it', () => {
  assert.equal(decide(input({ abuse: 'strong' })).patienceDelta, -2)
  assert.equal(decide(input({ abuse: 'mild' })).patienceDelta, -1)
  const severe = decide(input({ abuse: 'severe', patience: 3 }))
  assert.equal(severe.stance, 'close')
  assert.equal(severe.offer, null)
  assert.equal(severe.patienceDelta, -3)
  const walk = decide(input({ intent: { kind: 'walk', reasons: [] } }))
  assert.equal(walk.stance, 'close')
  assert.equal(walk.offer, null)
  assert.equal(walk.patienceDelta, 0)
})

void test('a term trade: a longer deal is worth less, a shorter one more; it moves nothing by itself', () => {
  const longer = decide(input({ intent: ask(undefined, 5, [{ kind: 'term_trade' }]) }))
  assert.equal(longer.stance, 'hold')
  assert.deepEqual(longer.offer, deal(3_575_000, 5))
  assert.deepEqual(longer.reasonKeys, ['term_trade'])
  const shorter = decide(input({ intent: ask(undefined, 3, [{ kind: 'term_trade' }]) }))
  assert.deepEqual(shorter.offer, deal(3_750_000, 3))
})

void test('the term trade does not ratchet: back to the first term gives no more than before', () => {
  const there = decide(input({ intent: ask(undefined, 5) }))
  const back = decide(
    input({ offers: [deal(3_675_000), there.offer ?? deal(0)], intent: ask(undefined, 4) }),
  )
  assert.equal(back.offer?.capHit, 3_675_000)
})

void test('an illegal term is a wild ask and the term stays what it was', () => {
  const d = decide(input({ intent: ask(undefined, 9), wildSoFar: 1 }))
  assert.equal(d.patienceDelta, -1)
  assert.equal(d.offer?.seasons, 4)
})

void test('good will that drops mid-talk never lowers an offer already made', () => {
  const d = decide(input({ offers: [deal(4_200_000)], goodwill: -3, intent: ask(4_500_000) }))
  assert.equal(d.offer?.capHit, 4_200_000)
})

void test('good will and the coach move the ceiling, never past the range', () => {
  const d = decide(
    input({
      goodwill: 3,
      coach: 1,
      round: 4,
      offers: [deal(3_675_000)],
      intent: ask(5_000_000),
    }),
  )
  assert.equal(d.stance, 'final')
  assert.equal(d.offer?.capHit, 4_325_000)
  assert.ok(d.offer.capHit <= rangeOf(S.fair).hi)
})

void test('I5: Sully changes nothing: there is no mode input, and an extra one is ignored', () => {
  const a = input({
    intent: ask(4_200_000, undefined, [{ kind: 'goal_met' }]),
    verifiedReasons: ['goal_met'],
  })
  const withAgent = { ...a, mode: 'agent' } as unknown as DecideInput
  assert.deepEqual(decide(withAgent), decide(a))
})

// ---------- properties (seeded; the same 10,000 talks every run) ----------

void test('properties I1, I3, I4, I5, I11 over 10,000 seeded talks', () => {
  const next = rng(20261203)
  const pick = <T>(xs: readonly T[]): T => xs[Math.floor(next() * xs.length)] as T
  const abuses = [
    'none',
    'none',
    'none',
    'none',
    'none',
    'none',
    'mild',
    'strong',
    'severe',
  ] as const
  const kinds = [
    'ask',
    'ask',
    'ask',
    'counter',
    'counter',
    'question',
    'chat',
    'accept_attempt',
    'walk',
    'agent_on',
    'agent_off',
    'abuse',
  ] as const
  let talks = 0
  let moves = 0
  let finals = 0
  let agrees = 0
  for (let i = 0; i < 10_000; i++) {
    talks++
    const fair = Math.round((850_000 + next() * 14_000_000) / STEP) * STEP
    const fairSeasons = 1 + Math.floor(next() * 7)
    const s = snap(fair, fairSeasons, next())
    const gw = Math.floor(next() * 7) - 3
    const coach = (Math.floor(next() * 3) - 1) as -1 | 0 | 1
    const { lo, hi } = rangeOf(s.fair)
    const offers: DealTerms[] = []
    const shown: DealTerms[] = []
    let patience = FO_LIMITS.patienceStart
    let wildSoFar = 0
    let prevAsk: { capHit: number; seasons?: number } | null = null
    let latestAsk: { capHit: number; seasons: number } | null = null
    for (let round = 1; round <= FO_LIMITS.roundCap; round++) {
      const kind = pick(kinds)
      const carriesTerms = kind === 'ask' || kind === 'counter'
      const capHit =
        next() < 0.8
          ? next() < 0.5
            ? Math.round((fair * (0.3 + next() * 1.4)) / STEP) * STEP
            : Math.round(fair * (0.3 + next() * 1.4)) // off the step
          : undefined
      const seasons =
        next() < 0.6 ? 1 + Math.floor(next() * 7) : next() < 0.3 ? pick([0, 8, 9, 2.5]) : undefined
      const reasons = FO_REASON_KEYS.filter(() => next() < 0.3).map((k) => ({
        kind: k,
      }))
      const verified = FO_REASON_KEYS.filter(() => next() < 0.5)
      const intent: Intent = {
        kind,
        reasons,
        ...(carriesTerms
          ? {
              terms: {
                ...(capHit === undefined ? {} : { capHit }),
                ...(seasons === undefined ? {} : { seasons }),
              },
            }
          : {}),
        ...(next() < 0.1 ? { asksAbout: FINAL_OFFER_TOPIC } : {}),
      }
      const abuse = pick(abuses)
      const a: DecideInput = {
        snap: s,
        goodwill: gw,
        coach,
        offers: [...offers],
        round,
        patience,
        intent,
        abuse,
        wildSoFar,
        verifiedReasons: verified,
        prevAsk,
        latestAsk,
        shown: [...shown],
      }
      const d = decide(a)
      const where = `talk ${String(i)} round ${String(round)}`

      // patience: never up, never below 0 (I11)
      assert.ok(d.patienceDelta <= 0, where)
      assert.ok(patience + d.patienceDelta >= 0, where)
      const legalSeasons =
        seasons === undefined || (Number.isInteger(seasons) && seasons >= 1 && seasons <= 7)
      const wild = carriesTerms && ((capHit !== undefined && capHit > hi) || !legalSeasons)
      if (abuse === 'none' && wild && wildSoFar === 0 && prevAsk === null)
        assert.equal(d.patienceDelta, 0, `${where}: the first wild ask is free`)
      if (abuse === 'none' && !wild && prevAsk === null)
        assert.equal(d.patienceDelta, 0, `${where}: a fair ask is free`)
      if (abuse === 'severe') assert.equal(d.stance, 'close', where)
      if (kind === 'walk') assert.equal(d.stance, 'close', where)
      if (d.stance === 'close') {
        assert.equal(d.offer, null, where)
        break
      }

      // sullyLine: derived from the final flag only
      if (d.sullyLine === 'final_advice') assert.equal(d.stance, 'final', where)
      assert.notEqual(d.sullyLine, 'nudge', where)

      const o = d.offer
      assert.ok(o !== null, `${where}: a live talk always has an offer`)
      // I1: the sheet validator accepts every offer Ray makes
      assert.deepEqual(validateSheet(o, s), { ok: true }, `${where}: ${JSON.stringify(o)}`)
      assert.ok(o.capHit >= lo && o.capHit <= hi, where)
      assert.ok(d.allowedNumbers.includes(o.capHit) && d.allowedNumbers.includes(o.seasons), where)
      // never above C of its own term (good will is fixed inside the talk)
      assert.ok(
        o.capHit <= ceilingOf(s, gw, coach, o.seasons),
        `${where}: above C ${JSON.stringify({ o, offers, fair, fairSeasons, gw, coach, intent, d, c: ceilingOf(s, gw, coach, o.seasons) })}`,
      )
      // I4: never below an earlier offer for the same term, nor below a second option shown for it
      for (const p of [...offers, ...shown])
        if (p.seasons === o.seasons) assert.ok(o.capHit >= p.capHit, `${where}: offer went down`)
      // talk v2: the options of a hold, a move and a final offer; none on any other stance
      if (d.stance === 'hold' || d.stance === 'move' || d.stance === 'final') {
        const opts = d.options
        assert.ok(
          opts !== undefined && opts.length >= 1 && opts.length <= 2,
          `${where}: no options`,
        )
        assert.deepEqual(opts[0], o, `${where}: the first option is the offer`)
        const second = opts[1]
        if (second !== undefined) {
          assert.deepEqual(validateSheet(second, s), { ok: true }, `${where}: second option`)
          assert.notEqual(second.seasons, o.seasons, where)
          assert.ok(second.capHit >= lo && second.capHit <= hi, where)
          for (const p of [...offers, o])
            assert.ok(
              second.capHit >= Math.min(hi, offerFloorAt(p, second.seasons, s, gw, coach)),
              `${where}: the second option is below an earlier offer`,
            )
          for (const p of shown)
            if (p.seasons === second.seasons)
              assert.ok(second.capHit >= p.capHit, `${where}: below a second option shown`)
          const top = Math.max(
            ceilingOf(s, gw, coach, second.seasons),
            ...[...offers, o].map((p) => offerFloorAt(p, second.seasons, s, gw, coach)),
            ...shown.filter((p) => p.seasons === second.seasons).map((p) => p.capHit),
          )
          assert.ok(second.capHit <= Math.min(hi, top), `${where}: the second option is above C`)
          assert.ok(
            d.allowedNumbers.includes(second.capHit) && d.allowedNumbers.includes(second.seasons),
            where,
          )
          shown.push(second)
        }
      } else {
        assert.equal(d.options, undefined, `${where}: ${d.stance} has options`)
      }
      if (d.patienceDelta < 0 && abuse === 'none')
        assert.ok(d.patienceWhy === 'wild' || d.patienceWhy === 'repeat', `${where}: why`)
      else assert.equal(d.patienceWhy, undefined, where)
      // no raise without a checked reason while the term stays the same
      if (offers.length > 0 && offers.every((p) => p.seasons === o.seasons)) {
        const last = offers.at(-1)
        assert.ok(last !== undefined)
        if (o.capHit > last.capHit)
          assert.ok(
            d.stance === 'move' || d.stance === 'final' || d.stance === 'agree',
            `${where}: raised on a ${d.stance}`,
          )
        if (d.stance === 'move') {
          assert.ok(
            d.reasonKeys.some((k) => k !== 'term_trade'),
            `${where}: moved without a reason`,
          )
          for (const k of d.reasonKeys)
            assert.ok(
              k === 'term_trade' || (verified.includes(k) && reasons.some((r) => r.kind === k)),
              `${where}: reason ${k} was not verified`,
            )
        }
        if (d.stance === 'hold' || d.stance === 'reply_only')
          assert.equal(o.capHit, last.capHit, `${where}: a hold changed the number`)
      }
      // an agreed deal is never below the player's own ask nor above C (no fleecing either way)
      if (d.stance === 'agree') {
        agrees++
        if (carriesTerms && capHit !== undefined && legalSeasons)
          assert.ok(o.capHit >= capHit, `${where}: agreed below the ask`)
      }
      if (d.stance === 'move') moves++
      if (d.stance === 'final') {
        finals++
        const c = ceilingOf(s, gw, coach, o.seasons)
        assert.equal(
          o.capHit,
          Math.max(c, ...offers.filter((p) => p.seasons === o.seasons).map((p) => p.capHit)),
          where,
        )
      }
      // FIX-F: Ray's offer never passes the player's latest in-range ask (this turn's, or his latest
      // earlier ask at this term), unless Ray's own standing offer for the term was already higher.
      {
        const ceiling = ceilingOf(s, gw, coach, o.seasons)
        let standing: number
        if (offers.length === 0) standing = openingOffer(ceiling, s, o.seasons)
        else {
          let floor = lo
          for (const p of offers) floor = Math.max(floor, offerFloorAt(p, o.seasons, s, gw, coach))
          standing = Math.min(hi, floor)
        }
        const theAsk =
          carriesTerms && capHit !== undefined
            ? capHit
            : latestAsk !== null && latestAsk.seasons === o.seasons
              ? latestAsk.capHit
              : null
        if (theAsk !== null && roundCapUp(theAsk) <= hi)
          assert.ok(
            o.capHit <= Math.max(roundCapUp(theAsk), standing),
            `${where}: offer ${String(o.capHit)} passes the ask ${String(theAsk)} (standing ${String(standing)}, ${d.stance})`,
          )
      }
      // I5: Sully (mode) never changes the decision
      assert.deepEqual(decide({ ...a, mode: 'agent' } as unknown as DecideInput), d, where)
      // the same call twice gives the same answer (pure)
      assert.deepEqual(decide(a), d, where)

      offers.push(o)
      patience += d.patienceDelta
      if (wild) wildSoFar++
      prevAsk =
        carriesTerms && capHit !== undefined
          ? { capHit, ...(seasons === undefined ? {} : { seasons }) }
          : prevAsk
      if (carriesTerms && capHit !== undefined) latestAsk = { capHit, seasons: o.seasons }
    }
  }
  assert.equal(talks, 10_000)
  // the generator reaches every branch (a sanity check on the test itself)
  assert.ok(moves > 1_000, `moves ${String(moves)}`)
  assert.ok(finals > 1_000, `finals ${String(finals)}`)
  assert.ok(agrees > 1_000, `agrees ${String(agrees)}`)
})

void test('ladder.ts is pure: no clock, no random, no mode, only the rule modules', () => {
  const src = readFileSync(new URL('../../src/front-office/ladder.ts', import.meta.url), 'utf8')
  const code = src.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '')
  assert.doesNotMatch(code, /\bDate\b|Math\.random|randomUUID|randomBytes|performance|setTimeout/)
  assert.doesNotMatch(code, /\bmode\b/i)
  const froms = [...code.matchAll(/from\s+['"]([^'"]+)['"]/g)].map((m) => m[1])
  for (const f of froms)
    assert.ok(
      ['./constants.js', './types.js', './range.js', './patience.js', './options.js'].includes(
        f ?? '',
      ),
      f,
    )
})
