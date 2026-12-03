import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { FO_LIMITS } from './constants.js'
import { decide, FINAL_OFFER_TOPIC, type DecideInput } from './ladder.js'
import { ceilingOf, rangeOf } from './range.js'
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
    [4, 3_675_000],
  )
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

void test('abuse: strong costs 2, severe closes the talk, a walk closes it', () => {
  assert.equal(decide(input({ abuse: 'strong' })).patienceDelta, -2)
  assert.equal(decide(input({ abuse: 'mild' })).patienceDelta, 0)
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
    let patience = FO_LIMITS.patienceStart
    let wildSoFar = 0
    let prevAsk: { capHit: number; seasons?: number } | null = null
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
      if (abuse !== 'strong' && abuse !== 'severe' && !wild && prevAsk === null)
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
      // I4: never below an earlier offer for the same term
      for (const p of offers)
        if (p.seasons === o.seasons) assert.ok(o.capHit >= p.capHit, `${where}: offer went down`)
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
    assert.ok(['./constants.js', './types.js', './range.js', './patience.js'].includes(f ?? ''), f)
})
