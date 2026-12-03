import test from 'node:test'
import assert from 'node:assert/strict'
import { capCheck, type CapCheckInput, type CapDeal } from './cap-check.js'
import { seasonsLeftOf } from '../news/memory/detect-contract-year.js'

function must<T>(x: T | undefined): T {
  assert.ok(x !== undefined)
  return x
}

const CAP = 104_000_000
const M = 1_000_000

function deal(ownerKey: string, capHit: number, lengthYears = 1, signedIndex = 5): CapDeal {
  return { ownerKey, capHit, lengthYears, signedIndex }
}

function input(over: Partial<CapCheckInput>): CapCheckInput {
  return {
    deals: [],
    replaceOwner: 'p1',
    next: { contractType: 'one-way', capHit: 5 * M, seasons: 1 },
    currentIndex: 5,
    cap: CAP,
    ...over,
  }
}

const next = (capHit: number, seasons: number) =>
  ({ contractType: 'one-way', capHit, seasons }) as const

void test('payroll under the cap passes and reports the payroll for each season', () => {
  const r = capCheck(
    input({ deals: [deal('a', 98 * M, 3), deal('b', 0.9 * M, 1)], next: next(5 * M, 2) }),
  )
  assert.deepEqual(r, { ok: true, payrollBySeason: [103.9 * M, 103 * M] })
})

void test('a $103.9M payroll passes', () => {
  const r = capCheck(input({ deals: [deal('a', 98.9 * M)], next: next(5 * M, 1) }))
  assert.deepEqual(r, { ok: true, payrollBySeason: [103.9 * M] })
})

void test('exactly $104M passes; $1 over fails with the season, the payroll and the excess', () => {
  assert.equal(capCheck(input({ deals: [deal('a', 99 * M)], next: next(5 * M, 1) })).ok, true)
  assert.deepEqual(capCheck(input({ deals: [deal('a', 99 * M + 1)], next: next(5 * M, 1) })), {
    ok: false,
    season: 5,
    payroll: CAP + 1,
    over: 1,
  })
})

void test('the failing season is the absolute season index (currentIndex + k)', () => {
  const r = capCheck(
    input({ currentIndex: 9, deals: [deal('a', 100 * M, 2, 9)], next: next(5 * M, 3) }),
  )
  assert.deepEqual(r, { ok: false, season: 9, payroll: 105 * M, over: 1 * M })
})

void test('the replaced deal is freed in every season', () => {
  const deals = [deal('a', 90 * M, 3), deal('p1', 14 * M, 3)]
  const freed = capCheck(input({ deals, replaceOwner: 'p1', next: next(14 * M, 3) }))
  assert.deepEqual(freed, { ok: true, payrollBySeason: [104 * M, 104 * M, 104 * M] })
  const kept = capCheck(input({ deals, replaceOwner: 'nobody', next: next(14 * M, 3) }))
  assert.equal(kept.ok, false)
})

void test('a free agent (no deal of his own) adds only the new cap hit', () => {
  const r = capCheck(
    input({ deals: [deal('a', 90 * M, 2)], replaceOwner: 'fa', next: next(1 * M, 3) }),
  )
  assert.deepEqual(r, { ok: true, payrollBySeason: [91 * M, 91 * M, 1 * M] })
})

void test('a deal that has run out adds nothing; a long deal stays alive in later seasons', () => {
  // old: length 2, signed 3, current 5 => no seasons left. long: length 4, signed 4 => 3 left (offsets 0 to 2).
  const r = capCheck(
    input({
      deals: [deal('old', 80 * M, 2, 3), deal('long', 20 * M, 4, 4)],
      replaceOwner: 'z',
      next: next(1 * M, 4),
    }),
  )
  assert.deepEqual(r, { ok: true, payrollBySeason: [21 * M, 21 * M, 21 * M, 1 * M] })
})

void test('every season is walked: payroll is reported for each season of the new deal', () => {
  const r = capCheck(
    input({ deals: [deal('a', 50 * M, 1)], replaceOwner: 'z', next: next(2 * M, 7) }),
  )
  assert.equal(r.ok, true)
  assert.deepEqual(r.payrollBySeason, [52 * M, 2 * M, 2 * M, 2 * M, 2 * M, 2 * M, 2 * M])
})

void test('the first season that breaks the cap is reported', () => {
  // season 5: 60+30+15 = 105 over; the report names season 5 first even though later seasons also differ
  const r = capCheck(
    input({
      deals: [deal('a', 60 * M, 2), deal('b', 30 * M, 3)],
      replaceOwner: 'z',
      next: next(15 * M, 3),
    }),
  )
  assert.deepEqual(r, { ok: false, season: 5, payroll: 105 * M, over: 1 * M })
})

void test('bad input fails closed: it throws, it never passes', () => {
  assert.throws(() => capCheck(input({ next: next(Number.NaN, 1) })), RangeError)
  assert.throws(() => capCheck(input({ next: next(1 * M, 0) })), RangeError)
  assert.throws(() => capCheck(input({ next: next(1 * M, 1.5) })), RangeError)
  assert.throws(() => capCheck(input({ next: next(-1, 1) })), RangeError)
  assert.throws(() => capCheck(input({ cap: Number.NaN })), RangeError)
  assert.throws(() => capCheck(input({ deals: [deal('a', Number.NaN)] })), RangeError)
})

void test('the inputs are not changed', () => {
  const deals = [deal('a', 90 * M, 3), deal('p1', 14 * M, 3)]
  const copy = structuredClone(deals)
  capCheck(input({ deals }))
  assert.deepEqual(deals, copy)
})

// --- seeded property tests ---

function mulberry32(seed: number): () => number {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

/** The check written the slow, plain way: for every season, add up the alive deals. */
function oracle(a: CapCheckInput): { ok: boolean; firstOver: number | null; payroll: number[] } {
  const payroll: number[] = []
  let firstOver: number | null = null
  for (let k = 0; k < a.next.seasons; k++) {
    let sum = a.next.capHit
    for (const d of a.deals) {
      if (d.ownerKey === a.replaceOwner) continue
      if (seasonsLeftOf(d.lengthYears, d.signedIndex, a.currentIndex) > k) sum += d.capHit
    }
    payroll.push(sum)
    if (sum > a.cap && firstOver === null) firstOver = a.currentIndex + k
  }
  return { ok: firstOver === null, firstOver, payroll }
}

function randomInput(rnd: () => number): CapCheckInput {
  const n = Math.floor(rnd() * 25)
  const currentIndex = 3 + Math.floor(rnd() * 8)
  const deals: CapDeal[] = []
  for (let i = 0; i < n; i++) {
    deals.push({
      ownerKey: `p${String(i)}`,
      capHit: 850_000 + Math.floor(rnd() * 800) * 25_000,
      lengthYears: 1 + Math.floor(rnd() * 7),
      signedIndex: currentIndex - 6 + Math.floor(rnd() * 8),
    })
  }
  return {
    deals,
    replaceOwner: rnd() < 0.7 ? `p${String(Math.floor(rnd() * (n + 2)))}` : 'fa',
    next: {
      contractType: 'one-way',
      capHit: 850_000 + Math.floor(rnd() * 800) * 25_000,
      seasons: 1 + Math.floor(rnd() * 7),
    },
    currentIndex,
    cap: CAP,
  }
}

void test('property: the check agrees with the plain oracle and never passes a deal that breaks the cap', () => {
  const rnd = mulberry32(20261203)
  let passed = 0
  let failed = 0
  for (let i = 0; i < 4000; i++) {
    const a = randomInput(rnd)
    const r = capCheck(a)
    const o = oracle(a)
    assert.equal(r.ok, o.ok, `case ${String(i)}`)
    if (r.ok) {
      passed++
      assert.deepEqual(r.payrollBySeason, o.payroll)
      for (const p of r.payrollBySeason) assert.ok(p <= a.cap)
    } else {
      failed++
      assert.equal(r.season, o.firstOver)
      assert.ok(r.payroll > a.cap)
      assert.equal(r.over, r.payroll - a.cap)
    }
  }
  assert.ok(passed > 200 && failed > 200, `mix: ${String(passed)} pass, ${String(failed)} fail`)
})

void test('property: a higher cap hit never turns a fail into a pass; a lower cap never turns a pass into a fail', () => {
  const rnd = mulberry32(77)
  for (let i = 0; i < 2000; i++) {
    const a = randomInput(rnd)
    const bump = 25_000 * (1 + Math.floor(rnd() * 100))
    const higher = capCheck({ ...a, next: { ...a.next, capHit: a.next.capHit + bump } })
    if (!capCheck(a).ok) assert.equal(higher.ok, false)
    if (higher.ok) assert.equal(capCheck(a).ok, true)
    const lowerCap = capCheck({ ...a, cap: a.cap - bump })
    if (!capCheck(a).ok) assert.equal(lowerCap.ok, false)
  }
})

void test('property: the order of the deals does not matter; a deal that has run out changes nothing', () => {
  const rnd = mulberry32(5150)
  for (let i = 0; i < 1000; i++) {
    const a = randomInput(rnd)
    const reversed = capCheck({ ...a, deals: [...a.deals].reverse() })
    assert.deepEqual(reversed, capCheck(a))
    const dead = deal('dead', 30 * M, 2, a.currentIndex - 5)
    assert.equal(seasonsLeftOf(2, a.currentIndex - 5, a.currentIndex), 0)
    assert.deepEqual(capCheck({ ...a, deals: [...a.deals, dead] }), capCheck(a))
  }
})

void test('property: payroll never rises from one season to the next (so the first season binds)', () => {
  // Alive deals only run out and the new deal is flat. This is why a "late-season-only" overflow
  // cannot occur with the built contract rules; the check still walks every season.
  const rnd = mulberry32(31337)
  for (let i = 0; i < 1000; i++) {
    const a = randomInput(rnd)
    const o = oracle(a)
    for (let k = 1; k < o.payroll.length; k++)
      assert.ok(must(o.payroll[k]) <= must(o.payroll[k - 1]))
  }
})
