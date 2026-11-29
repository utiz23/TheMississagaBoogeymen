import test from 'node:test'
import assert from 'node:assert/strict'
import {
  detectContractYears,
  seasonsLeftOf,
  type ContractYearInput,
} from './detect-contract-year.js'

const NOW = new Date('2026-11-29T12:00:00-07:00')

function deal(over: Partial<ContractYearInput>): ContractYearInput {
  return {
    contractId: 4,
    playerId: 7,
    name: 'Player A',
    lengthYears: 3,
    signedSeasonIndex: 2,
    currentSeasonIndex: 4,
    seasonStartsAt: new Date('2026-11-01T06:00:00-07:00'),
    seasonEndsAt: new Date('2027-01-10T06:00:00-07:00'),
    contractType: 'one-way',
    capHit: 4,
    ...over,
  }
}

void test('seasonsLeftOf known cases', () => {
  assert.equal(seasonsLeftOf(3, 2, 4), 1)
  assert.equal(seasonsLeftOf(3, 2, 5), 0)
  assert.equal(seasonsLeftOf(3, 2, 2), 3)
  assert.equal(seasonsLeftOf(1, 5, 4), 1)
})

void test('seasonsLeftOf matches the web formula', () => {
  const web = (length: number, signed: number, current: number): number =>
    Math.max(0, length - Math.max(0, current - signed))
  const cases: [number, number, number][] = [
    [1, 0, 0],
    [2, 3, 3],
    [3, 3, 9],
    [4, 10, 2],
    [5, 1, 3],
    [3, 0, 2],
  ]
  for (const [l, s, c] of cases) assert.equal(seasonsLeftOf(l, s, c), web(l, s, c))
})

void test('a deal with 1 season left gives one event', () => {
  const events = detectContractYears([deal({})], NOW)
  assert.equal(events.length, 1)
  const e = events[0]!
  assert.equal(e.kind, 'contract_year')
  assert.equal(e.dedupeKey, 'contract_year:7:4:4')
  assert.equal(e.source, 'contract')
  assert.equal(e.importance, 2)
  assert.equal(e.occurredAt.getTime(), new Date('2026-11-01T06:00:00-07:00').getTime())
  assert.equal(e.data['contractId'], 4)
  assert.equal(e.data['seasonIndex'], 4)
  assert.equal(e.data['seasonsLeft'], 1)
  assert.equal(e.data['capHit'], 4)
  assert.equal(e.data['contractType'], 'one-way')
  assert.ok(e.summary.length >= 1 && e.summary.length <= 240)
})

void test('2 left or 0 left gives none', () => {
  assert.deepEqual(detectContractYears([deal({ currentSeasonIndex: 3 })], NOW), [])
  assert.deepEqual(detectContractYears([deal({ currentSeasonIndex: 5 })], NOW), [])
})

void test('two calls are deep-equal', () => {
  assert.deepEqual(detectContractYears([deal({})], NOW), detectContractYears([deal({})], NOW))
})
