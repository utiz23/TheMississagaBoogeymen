import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { FO_LIMITS } from './constants.js'
import { ceilingOf, rangeOf } from './range.js'
import { validateSheet } from './sheet.js'
import { standingOffer } from './standing.js'
import type { DealTerms, Snapshot } from './types.js'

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

const S = snap(4_000_000, 4)
const deal = (capHit: number, seasons = 4): DealTerms => ({
  contractType: 'one-way',
  capHit,
  seasons,
})

void test('no talk: the standing deal is F with the shift at the fair term', () => {
  assert.deepEqual(standingOffer(S, 0, 0, null), deal(4_000_000, 4))
  assert.deepEqual(standingOffer(S, 3, 1, null), deal(4_325_000, 4)) // +8%
  assert.deepEqual(standingOffer(S, -3, -1, null), deal(3_675_000, 4)) // -8%
})

void test('FO1: the offer on the table wins when it is higher; never below it', () => {
  assert.deepEqual(standingOffer(S, 0, 0, deal(4_100_000, 3)), deal(4_100_000, 3))
  assert.deepEqual(standingOffer(S, 0, 0, deal(3_700_000, 4)), deal(4_000_000, 4))
  // a tie goes to the deal the player was shown
  assert.deepEqual(standingOffer(S, 0, 0, deal(4_000_000, 6)), deal(4_000_000, 6))
})

void test('the returned deal is a copy, not the caller object', () => {
  const t = deal(4_100_000, 3)
  const out = standingOffer(S, 0, 0, t)
  assert.notEqual(out, t)
  t.capHit = 1
  assert.equal(out.capHit, 4_100_000)
})

void test('a two-way player gets a two-way standing deal', () => {
  const low = snap(900_000, 2, 0.1)
  assert.equal(standingOffer(low, 0, 0, null).contractType, 'two-way')
})

void test('a table offer outside the range cannot drag the standing deal out of it', () => {
  const wild = deal(9_000_000, 4)
  assert.deepEqual(standingOffer(S, 0, 0, wild), deal(4_000_000, 4))
})

void test('properties over 10,000 seeded cases: inside the range, never below the table offer or the shifted fair deal', () => {
  const next = rng(77)
  for (let i = 0; i < 10_000; i++) {
    const fair = Math.round((850_000 + next() * 14_000_000) / STEP) * STEP
    const t = 1 + Math.floor(next() * 7)
    const s = snap(fair, t, next())
    const gw = Math.floor(next() * 7) - 3
    const coach = (Math.floor(next() * 3) - 1) as -1 | 0 | 1
    const { lo, hi } = rangeOf(s.fair)
    const table: DealTerms | null =
      next() < 0.3
        ? null
        : {
            contractType: s.fair.contractType,
            capHit: lo + Math.floor((next() * (hi - lo)) / STEP) * STEP,
            seasons: 1 + Math.floor(next() * 7),
          }
    const out = standingOffer(s, gw, coach, table)
    const shifted = ceilingOf(s, gw, coach, t)
    assert.deepEqual(validateSheet(out, s), { ok: true }, `case ${String(i)}`)
    assert.ok(out.capHit >= shifted, `case ${String(i)}: below the shifted fair deal`)
    if (table) assert.ok(out.capHit >= table.capHit, `case ${String(i)}: below the table offer`)
    assert.ok(out.capHit === shifted || out.capHit === table?.capHit)
    // no Sully input: an extra argument changes nothing
    assert.deepEqual(
      (standingOffer as unknown as (...x: unknown[]) => DealTerms)(s, gw, coach, table, 'agent'),
      out,
    )
    // more good will never lowers it
    if (gw < FO_LIMITS.goodwillMax)
      assert.ok(
        standingOffer(s, gw + 1, coach, null).capHit >= standingOffer(s, gw, coach, null).capHit,
      )
  }
})

void test('standing.ts is pure: no clock, no random, no mode', () => {
  const src = readFileSync(new URL('../../src/front-office/standing.ts', import.meta.url), 'utf8')
  const code = src.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '')
  assert.doesNotMatch(code, /\bDate\b|Math\.random|randomUUID|randomBytes|performance|setTimeout/)
  assert.doesNotMatch(code, /\bmode\b/i)
})
