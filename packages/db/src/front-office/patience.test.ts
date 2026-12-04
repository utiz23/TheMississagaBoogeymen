import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { FO_LIMITS } from './constants.js'
import { patienceAfter, type Abuse } from './patience.js'

const calm = { wild: false, wildSoFar: 0, repeatNoReason: false, abuse: 'none' as Abuse }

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

void test('a fair ask costs nothing', () => {
  assert.equal(patienceAfter(3, calm), 3)
})

void test('I11: the first wild ask costs 0; later wild asks cost 1', () => {
  assert.equal(patienceAfter(3, { ...calm, wild: true, wildSoFar: 0 }), 3)
  assert.equal(patienceAfter(3, { ...calm, wild: true, wildSoFar: 1 }), 2)
  assert.equal(patienceAfter(3, { ...calm, wild: true, wildSoFar: 5 }), 2)
})

void test('I11: the same ask again with no new reason costs 1, once (not stacked with a later wild ask)', () => {
  assert.equal(patienceAfter(3, { ...calm, repeatNoReason: true }), 2)
  assert.equal(patienceAfter(3, { ...calm, wild: true, wildSoFar: 1, repeatNoReason: true }), 2)
})

void test('I11: abuse grades: mild 1 (plain name-calling, operator 2026-12-03), strong 2, severe ends the talk', () => {
  assert.equal(patienceAfter(3, { ...calm, abuse: 'mild' }), 2)
  // three plain insults end the talk
  assert.equal(
    patienceAfter(
      patienceAfter(patienceAfter(3, { ...calm, abuse: 'mild' }), { ...calm, abuse: 'mild' }),
      { ...calm, abuse: 'mild' },
    ),
    0,
  )
  assert.equal(patienceAfter(3, { ...calm, abuse: 'strong' }), 1)
  assert.equal(patienceAfter(3, { ...calm, abuse: 'severe' }), 0)
  // abuse and a repeated wild ask add up
  assert.equal(
    patienceAfter(3, { wild: true, wildSoFar: 2, repeatNoReason: true, abuse: 'strong' }),
    0,
  )
})

void test('patience never goes below 0 and never rises', () => {
  assert.equal(patienceAfter(1, { ...calm, abuse: 'strong' }), 0)
  assert.equal(patienceAfter(0, { ...calm, abuse: 'mild' }), 0)
  assert.equal(patienceAfter(-2, calm), 0)
})

void test('property: patience is monotone and bounded over 10,000 random events', () => {
  const next = rng(76)
  const abuses: Abuse[] = ['none', 'mild', 'strong', 'severe']
  for (let i = 0; i < 10_000; i++) {
    const p = Math.floor(next() * (FO_LIMITS.patienceStart + 1))
    const ev = {
      wild: next() < 0.4,
      wildSoFar: Math.floor(next() * 4),
      repeatNoReason: next() < 0.3,
      abuse: abuses[Math.floor(next() * 4)] ?? 'none',
    }
    const after = patienceAfter(p, ev)
    assert.ok(after >= 0 && after <= p, `p ${String(p)} -> ${String(after)}`)
    if (ev.abuse === 'none' && !ev.repeatNoReason && (!ev.wild || ev.wildSoFar === 0))
      assert.equal(after, p, 'a free event must not cost patience')
    if (ev.abuse === 'severe') assert.equal(after, 0)
  }
})

void test('patience.ts is pure: no clock, no random, no mode', () => {
  const src = readFileSync(new URL('../../src/front-office/patience.ts', import.meta.url), 'utf8')
  const code = src.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '')
  assert.doesNotMatch(code, /\bDate\b|Math\.random|randomUUID|randomBytes|performance|setTimeout/)
  assert.doesNotMatch(code, /\bmode\b/i)
})
