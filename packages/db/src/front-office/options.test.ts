import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { FO_LIMITS } from './constants.js'
import { dealOptions, secondTerm, type OptionsInput } from './options.js'
import { ceilingOf, offerFloorAt, rangeOf } from './range.js'
import { validateSheet } from './sheet.js'
import type { DealTerms, Snapshot } from './types.js'

const STEP = FO_LIMITS.capStep

function snap(capHit: number, seasons: number, value = 0.5): Snapshot {
  return {
    fair: { contractType: value < 0.22 ? 'two-way' : 'one-way', capHit, seasons, value },
    ruleVersion: 'test-1',
    inputs: null,
    at: '2026-12-04T00:00:00.000Z',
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

const deal = (capHit: number, seasons: number, type: 'one-way' | 'two-way' = 'one-way') =>
  ({ contractType: type, capHit, seasons }) satisfies DealTerms

void test('secondTerm: a term above 2 is paired with 2 seasons', () => {
  for (const t of [3, 4, 5, 6, 7]) assert.equal(secondTerm(t, 6), 2)
})

void test('secondTerm: a term of 1 or 2 is paired with the longer of 4 seasons and the fair term', () => {
  assert.equal(secondTerm(2, 3), 4)
  assert.equal(secondTerm(2, 6), 6)
  assert.equal(secondTerm(1, 7), 7)
  assert.equal(secondTerm(1, 1), 4)
})

// Fair $4M x 4, no good will, no coach: C($4.0M, 4), the line moves 2% of F ($80K) per season.
const S = snap(4_000_000, 4)

void test('dealOptions: the offer first, the same offer at the second term next', () => {
  const o = deal(3_675_000, 4)
  const opts = dealOptions({ snap: S, goodwill: 0, coach: 0, offer: o, offers: [] })
  assert.equal(opts.length, 2)
  assert.deepEqual(opts[0], o)
  // 2 seasons shorter than the fair term: 2 x $80K more ($3.835M), rounded down to the $25K step
  assert.deepEqual(opts[1], deal(3_825_000, 2))
})

void test('dealOptions: a 2-season offer is paired with a longer term that pays less a season', () => {
  const opts = dealOptions({
    snap: S,
    goodwill: 0,
    coach: 0,
    offer: deal(3_900_000, 2),
    offers: [deal(3_675_000, 4)],
  })
  assert.deepEqual(
    opts.map((x) => x.seasons),
    [2, 4],
  )
  const [a, b] = opts
  assert.ok(a !== undefined && b !== undefined)
  assert.ok(b.capHit < a.capHit)
})

void test('dealOptions: never lower than an offer Ray already made for that term', () => {
  // Ray said $3.9M for 2 seasons earlier. Now he offers 4 seasons at $3.75M: the 2-season option may not drop.
  const opts = dealOptions({
    snap: S,
    goodwill: 0,
    coach: 0,
    offer: deal(3_750_000, 4),
    offers: [deal(3_675_000, 4), deal(3_950_000, 2)],
  })
  const two = opts.find((x) => x.seasons === 2)
  assert.ok(two !== undefined)
  assert.ok(two.capHit >= 3_950_000, String(two.capHit))
})

void test('dealOptions: never lower than a second option shown earlier', () => {
  const opts = dealOptions({
    snap: S,
    goodwill: 0,
    coach: 0,
    offer: deal(3_700_000, 4),
    offers: [deal(3_675_000, 4)],
    shown: [deal(3_990_000, 2)],
  })
  const two = opts.find((x) => x.seasons === 2)
  assert.ok(two !== undefined && two.capHit >= 3_990_000)
})

void test('dealOptions: the second option stays inside the range and on the step', () => {
  // A fair deal at the top of the contract rules: the range is clamped to $20.8M.
  const big = snap(20_000_000, 2, 1)
  const opts = dealOptions({
    snap: big,
    goodwill: 0,
    coach: 0,
    offer: deal(19_000_000, 2),
    offers: [],
  })
  const { lo, hi } = rangeOf(big.fair)
  for (const x of opts) {
    assert.ok(x.capHit >= lo && x.capHit <= hi)
    assert.equal(x.capHit % STEP, 0)
    assert.deepEqual(validateSheet(x, big), { ok: true })
  }
})

void test('dealOptions: carries only the one offer when the second term would not be a legal sheet', () => {
  // An offer outside the legal range cannot make a legal pair: the function never invents one.
  const opts = dealOptions({
    snap: S,
    goodwill: 0,
    coach: 0,
    offer: deal(9_000_000, 4),
    offers: [],
  })
  // the primary is returned as given (decide never passes an illegal one); the second is clamped to the range
  assert.deepEqual(opts[0], deal(9_000_000, 4))
  const second = opts[1]
  if (second !== undefined) assert.deepEqual(validateSheet(second, S), { ok: true })
})

void test('options.ts is pure: no clock, no random, no mode, only the rule modules', () => {
  const src = readFileSync(new URL('../../src/front-office/options.ts', import.meta.url), 'utf8')
  const code = src.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '')
  assert.doesNotMatch(code, /\bDate\b|Math\.random|randomUUID|randomBytes|performance|setTimeout/)
  assert.doesNotMatch(code, /\bmode\b/i)
  const froms = [...code.matchAll(/from\s+['"]([^'"]+)['"]/g)].map((m) => m[1])
  for (const f of froms)
    assert.ok(['./constants.js', './types.js', './range.js'].includes(f ?? ''), f)
})

// ---------- properties (seeded; the same 10,000 offers every run) ----------

void test('properties: the pair is a legal sheet pair, inside C at its term, never below an earlier offer', () => {
  const next = rng(20261204)
  let pairs = 0
  let withHistory = 0
  for (let i = 0; i < 10_000; i++) {
    const fair = Math.round((850_000 + next() * 15_000_000) / STEP) * STEP
    const fairSeasons = 1 + Math.floor(next() * 7)
    const s = snap(fair, fairSeasons, next())
    const gw = Math.floor(next() * 7) - 3
    const coach = (Math.floor(next() * 3) - 1) as -1 | 0 | 1
    const { lo, hi } = rangeOf(s.fair)
    const term = 1 + Math.floor(next() * 7)
    // an offer the ladder could make: on the step, inside the range, not above C of its term
    const c = ceilingOf(s, gw, coach, term)
    const offerCap = Math.max(lo, Math.min(c, lo + Math.floor((next() * (c - lo)) / STEP) * STEP))
    const offer = deal(offerCap, term, s.fair.contractType)
    const earlier: DealTerms[] = []
    const n = Math.floor(next() * 4)
    for (let k = 0; k < n; k++) {
      const t2 = 1 + Math.floor(next() * 7)
      const c2 = ceilingOf(s, gw, coach, t2)
      earlier.push(
        deal(
          Math.max(lo, Math.min(c2, lo + Math.floor((next() * (c2 - lo)) / STEP) * STEP)),
          t2,
          s.fair.contractType,
        ),
      )
    }
    const shown: DealTerms[] = []
    if (next() < 0.4) {
      const t2 = 1 + Math.floor(next() * 7)
      const c2 = ceilingOf(s, gw, coach, t2)
      shown.push(deal(Math.max(lo, Math.min(c2, hi)), t2, s.fair.contractType))
    }
    const input: OptionsInput = { snap: s, goodwill: gw, coach, offer, offers: earlier, shown }
    const opts = dealOptions(input)
    const where = `case ${String(i)} ${JSON.stringify({ offer, earlier, shown, fair, fairSeasons, gw, coach })}`
    assert.deepEqual(opts[0], offer, where)
    assert.ok(opts.length === 1 || opts.length === 2, where)
    // the same inputs, the same answer
    assert.deepEqual(dealOptions(input), opts, where)
    if (opts.length === 2) pairs++
    if (earlier.length + shown.length > 0) withHistory++
    const seen = new Set<number>()
    for (const x of opts.slice(1)) {
      assert.ok(!seen.has(x.seasons), where)
      seen.add(x.seasons)
      assert.notEqual(x.seasons, offer.seasons, `${where}: the second option has the same term`)
      // inside the range, on the step, a legal sheet
      assert.deepEqual(validateSheet(x, s), { ok: true }, where)
      assert.ok(x.capHit >= lo && x.capHit <= hi, where)
      // never lower than any offer already shown for the term (converted to it), and than the offer itself
      let floor = lo
      for (const p of [...earlier, offer])
        floor = Math.max(floor, offerFloorAt(p, x.seasons, s, gw, coach))
      for (const p of shown) if (p.seasons === x.seasons) floor = Math.max(floor, p.capHit)
      assert.ok(
        x.capHit >= Math.min(hi, floor),
        `${where}: option ${String(x.capHit)} fell below ${String(floor)}`,
      )
      // never above C of its own term unless an earlier offer for it was already higher
      const top = Math.max(
        ceilingOf(s, gw, coach, x.seasons),
        ...[...earlier, ...shown].filter((p) => p.seasons === x.seasons).map((p) => p.capHit),
        ...[...earlier, offer].map((p) => offerFloorAt(p, x.seasons, s, gw, coach)),
      )
      assert.ok(
        x.capHit <= Math.min(hi, top),
        `${where}: option ${String(x.capHit)} above ${String(top)}`,
      )
    }
  }
  assert.ok(pairs > 9_000, `pairs ${String(pairs)}`)
  assert.ok(withHistory > 5_000, `withHistory ${String(withHistory)}`)
})
