import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { FO_LIMITS } from './constants.js'
import {
  ceilingOf,
  convertOffer,
  offerFloorAt,
  currentDealAt,
  openingOffer,
  openingPlan,
  rangeOf,
  roundCapDown,
  roundCapNearest,
  roundCapUp,
  termAdjustedCap,
} from './range.js'
import type { DealTerms, Snapshot } from './types.js'

const STEP = FO_LIMITS.capStep

function snap(capHit: number, seasons: number, value = 0.5): Snapshot {
  const contractType = value < 0.22 ? 'two-way' : 'one-way'
  return {
    fair: { contractType, capHit, seasons, value },
    ruleVersion: 'test-1',
    inputs: null,
    at: '2026-12-03T00:00:00.000Z',
  }
}

// A small seeded generator (mulberry32) so the property runs are the same every time.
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

void test('rounding helpers move to the $25K step', () => {
  assert.equal(roundCapUp(3_400_001), 3_425_000)
  assert.equal(roundCapUp(3_400_000), 3_400_000)
  assert.equal(roundCapDown(3_424_999), 3_400_000)
  assert.equal(roundCapNearest(3_412_500), 3_425_000)
  assert.equal(roundCapNearest(3_412_499), 3_400_000)
})

void test('rangeOf: fair $4M is $3.4M to $4.6M', () => {
  assert.deepEqual(rangeOf(snap(4_000_000, 4).fair), { lo: 3_400_000, hi: 4_600_000 })
})

void test('rangeOf: the contract rules clamp both ends', () => {
  assert.deepEqual(rangeOf(snap(850_000, 2).fair), { lo: 850_000, hi: 975_000 })
  assert.deepEqual(rangeOf(snap(20_800_000, 2).fair), { lo: 17_700_000, hi: 20_800_000 })
})

void test('rangeOf: an off-step fair cap hit rounds inward (never outside 0.85 F to 1.15 F)', () => {
  assert.deepEqual(rangeOf(snap(4_010_000, 3).fair), { lo: 3_425_000, hi: 4_600_000 })
})

void test('termAdjustedCap: 2% per season longer lowers, shorter raises', () => {
  assert.equal(termAdjustedCap(4_000_000, 4, 4), 4_000_000)
  assert.equal(termAdjustedCap(4_000_000, 4, 5), 3_925_000)
  assert.equal(termAdjustedCap(4_000_000, 4, 3), 4_075_000)
  assert.equal(termAdjustedCap(4_000_000, 4, 7), 3_750_000)
  assert.equal(termAdjustedCap(4_000_000, 4, 1), 4_250_000)
})

void test('ceilingOf: fair $4M, T 4', () => {
  const s = snap(4_000_000, 4)
  assert.equal(ceilingOf(s, 0, 0, 4), 4_000_000)
  assert.equal(ceilingOf(s, 3, 1, 4), 4_325_000) // +8%
  assert.equal(ceilingOf(s, -3, -1, 4), 3_675_000) // -8%
  assert.equal(ceilingOf(s, 1, 0, 4), 4_075_000) // +2% = 4.08M, nearest step 4.075M
  assert.equal(ceilingOf(s, 0, 0, 5), 3_925_000) // a longer deal: lower
  assert.equal(ceilingOf(s, 0, 0, 3), 4_075_000) // a shorter deal: higher
})

void test('ceilingOf: clamped to the range at both ends', () => {
  const s = snap(4_000_000, 7)
  assert.equal(ceilingOf(s, 3, 1, 1), 4_600_000) // 1.08 x 1.12 = 1.2096 F, clamped to 1.15 F
  const t = snap(4_000_000, 1)
  assert.equal(ceilingOf(t, -3, -1, 7), 3_400_000) // 0.92 x 0.88 = 0.8096 F, clamped to 0.85 F
})

void test('openingOffer: 92% of the ceiling, never below the range floor', () => {
  const s = snap(4_000_000, 4)
  assert.equal(openingOffer(4_000_000, s, 4), 3_675_000)
  assert.equal(openingOffer(3_400_000, s, 4), 3_400_000) // 0.92 x 3.4M = 3.128M, raised to the floor
  assert.ok(openingOffer(4_600_000, s, 4) <= 4_600_000)
})

void test('openingPlan: open at the current deal (operator 2026-12-04); the trial case (FIX-G)', () => {
  // Silky: K $13.4M x6, fair $13.375M x6, good will 0, coach 0: C = $13.375M, hi ~ $15.38M
  const s = snap(13_375_000, 6)
  const c = ceilingOf(s, 0, 0, 6)
  assert.equal(c, 13_375_000)
  assert.equal(rangeOf(s.fair).hi, 15_375_000)
  assert.equal(openingOffer(c, s, 6), 12_300_000, 'a free agent keeps 92%')
  // K above C but inside the range: Ray's maximum at once
  assert.deepEqual(openingPlan(c, s, 13_400_000), { capHit: 13_375_000, kind: 'max' })
  assert.equal(openingOffer(c, s, 6, 13_400_000), 13_375_000)
  // K above the top of the range: below the current deal, the 92% number
  assert.deepEqual(openingPlan(c, s, 16_000_000), { capHit: 12_300_000, kind: 'above' })
  // K at or below C: the current deal if it is above 92%, else 92%
  const s2 = snap(14_000_000, 3)
  const c2 = ceilingOf(s2, 0, 0, 3)
  assert.equal(c2, 14_000_000)
  assert.deepEqual(openingPlan(c2, s2, 13_800_000), { capHit: 13_800_000, kind: 'current' })
  assert.deepEqual(openingPlan(c2, s2, 14_000_000), { capHit: 14_000_000, kind: 'current' })
  assert.deepEqual(openingPlan(c2, s2, 10_000_000), { capHit: 12_875_000, kind: 'fair' })
  assert.deepEqual(openingPlan(c2, s2, null), { capHit: 12_875_000, kind: 'fair' })
})

void test("currentDealAt: the current cap hit on the opening term, along Ray's own line", () => {
  const s = snap(4_000_000, 4)
  assert.equal(currentDealAt({ capHit: 3_675_000, lengthYears: 4 }, 4, s, 0, 0), 3_675_000)
  assert.equal(
    currentDealAt({ capHit: 3_675_000, lengthYears: 5 }, 4, s, 0, 0),
    convertOffer(3_675_000, 5, 4, s, 0, 0),
  )
  // a stored term outside 1..7 (an entry-level deal) is clamped, never NaN
  const x = currentDealAt({ capHit: 3_675_000, lengthYears: 0 }, 4, s, 0, 0)
  assert.ok(Number.isFinite(x))
})

void test('property: opening at the current deal (K <= C: opening >= min(K, C) and <= C; C < K <= hi: C; K > hi: below K), always in the range', () => {
  const next = rng(20261204)
  for (let i = 0; i < 20_000; i++) {
    const fair = Math.round((850_000 + next() * 12_000_000) / STEP) * STEP
    const s = snap(fair, 1 + Math.floor(next() * 7), next())
    const gw = Math.floor(next() * 7) - 3
    const coach = (Math.floor(next() * 3) - 1) as -1 | 0 | 1
    const term = 1 + Math.floor(next() * 7)
    const { lo, hi } = rangeOf(s.fair)
    const c = ceilingOf(s, gw, coach, term)
    const k = Math.round((850_000 + next() * 19_950_000) / 1000) * 1000 // any dollar-thousand
    const plan = openingPlan(c, s, k)
    const o = plan.capHit
    const label = `K ${String(k)} C ${String(c)} hi ${String(hi)} -> ${String(o)} (${plan.kind})`
    assert.ok(o >= lo && o <= c, `inside the range and never above C: ${label}`)
    assert.equal(o % STEP, 0, label)
    assert.ok(o >= openingOffer(c, s, term), `never below the 92% number: ${label}`)
    if (k <= c) assert.ok(o >= Math.min(k, c), `K <= C: opening >= K: ${label}`)
    else if (k <= hi) assert.equal(o, c, label)
    else assert.ok(o < k, `K above the range: opening below K: ${label}`)
    // no K: unchanged
    assert.equal(openingPlan(c, s, null).capHit, openingOffer(c, s, term))
  }
})

void test('convertOffer: moves an offer along the ceiling line, rounded down to the step', () => {
  const s = snap(4_000_000, 4)
  assert.equal(convertOffer(3_675_000, 4, 4, s, 0, 0), 3_675_000) // same term: unchanged
  assert.equal(convertOffer(3_675_000, 4, 5, s, 0, 0), 3_575_000) // 3.595M rounded down
  assert.equal(convertOffer(3_675_000, 4, 3, s, 0, 0), 3_750_000) // 3.755M rounded down
  // the shift (good will, coach) scales the slope: F x 1.08 x 2% = 86,400 a season
  assert.equal(convertOffer(3_675_000, 4, 3, s, 3, 1), 3_750_000) // 3.7614M rounded down
})

void test('offerFloorAt: same term is the offer; another term never passes C of that term', () => {
  const s = snap(11_400_000, 1)
  const o = (capHit: number, seasons: number): DealTerms => ({
    contractType: 'one-way',
    capHit,
    seasons,
  })
  assert.equal(offerFloorAt(o(9_700_000, 2), 2, s, -3, 0), 9_700_000)
  // regression (seeded talk 218): $9.7M for 7 seasons was held up by the range floor ($9.43M on
  // the line), so it must not carry the extra $270K over to a 1-season floor
  assert.ok(offerFloorAt(o(9_700_000, 7), 1, s, -3, 0) <= ceilingOf(s, -3, 0, 1))
})

void test('property: converting there and back never raises an offer (no ratchet by term flips)', () => {
  const next = rng(53)
  for (let i = 0; i < 10_000; i++) {
    const fair = Math.round((850_000 + next() * 12_000_000) / STEP) * STEP
    const s = snap(fair, 1 + Math.floor(next() * 7))
    const gw = Math.floor(next() * 7) - 3
    const coach = (Math.floor(next() * 3) - 1) as -1 | 0 | 1
    const a = 1 + Math.floor(next() * 7)
    const b = 1 + Math.floor(next() * 7)
    const cap = Math.round((fair * (0.85 + next() * 0.3)) / STEP) * STEP
    const there = convertOffer(cap, a, b, s, gw, coach)
    const back = convertOffer(there, b, a, s, gw, coach)
    assert.ok(back <= cap, `${String(cap)} -> ${String(there)} -> ${String(back)}`)
  }
})

void test('property: ceiling and opening offer stay inside the range, on the step, in order', () => {
  const next = rng(20261203)
  for (let i = 0; i < 10_000; i++) {
    const fair = Math.round((850_000 + next() * 12_000_000) / STEP) * STEP
    const t = 1 + Math.floor(next() * 7)
    const s = snap(fair, t, next())
    const gw = Math.floor(next() * 7) - 3
    const coach = (Math.floor(next() * 3) - 1) as -1 | 0 | 1
    const term = 1 + Math.floor(next() * 7)
    const { lo, hi } = rangeOf(s.fair)
    const c = ceilingOf(s, gw, coach, term)
    const o = openingOffer(c, s, term)
    assert.ok(lo <= c && c <= hi, `ceiling ${String(c)} outside ${String(lo)}..${String(hi)}`)
    assert.ok(lo <= o && o <= c, `opening ${String(o)} outside ${String(lo)}..${String(c)}`)
    assert.equal(c % STEP, 0)
    assert.equal(o % STEP, 0)
    assert.ok(lo >= FO_LIMITS.minCapHit && hi <= FO_LIMITS.maxCapHit)
    assert.ok(lo >= 0.85 * fair - 1e-6 || lo === FO_LIMITS.minCapHit)
    assert.ok(hi <= 1.15 * fair + 1e-6)
  }
})

void test('property: the same inputs give the same ceiling for every player (no Sully input exists)', () => {
  const s = snap(5_000_000, 3)
  const a = ceilingOf(s, 2, 1, 3)
  const b = (ceilingOf as unknown as (...x: unknown[]) => number)(s, 2, 1, 3, 'agent')
  assert.equal(a, b)
})

void test('range.ts is pure: no clock, no random, no imports but the limits and types', () => {
  const src = readFileSync(new URL('../../src/front-office/range.ts', import.meta.url), 'utf8')
  const code = src.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '')
  assert.doesNotMatch(code, /\bDate\b|Math\.random|randomUUID|randomBytes|performance|setTimeout/)
  assert.doesNotMatch(code, /\bmode\b/i)
  const froms = [...code.matchAll(/from\s+['"]([^'"]+)['"]/g)].map((m) => m[1])
  for (const f of froms) assert.ok(f === './constants.js' || f === './types.js', f)
})

void test('termAdjustedCap result type is a number on the step', () => {
  const t: DealTerms = { contractType: 'one-way', capHit: 4_000_000, seasons: 4 }
  assert.equal(termAdjustedCap(t.capHit, t.seasons, 6) % STEP, 0)
})
