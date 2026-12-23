import test from 'node:test'
import assert from 'node:assert/strict'
import {
  MEMORY_EVENT_KINDS,
  MEMORY_LIMITS,
  MEMORY_SOURCES,
  MEMORY_TRUST,
  MEMORY_WRITERS,
  STORYLINE_KINDS,
  STORYLINE_STATUSES,
} from './types.js'

void test('vocabulary lists have no duplicates', () => {
  for (const list of [
    MEMORY_EVENT_KINDS,
    MEMORY_SOURCES,
    MEMORY_TRUST,
    STORYLINE_KINDS,
    STORYLINE_STATUSES,
    MEMORY_WRITERS,
  ]) {
    assert.equal(new Set(list).size, list.length)
  }
})

void test('every storyline kind the detectors use is declared', () => {
  for (const kind of ['absence', 'return', 'contract_year', 'club_finals', 'feud', 'gm']) {
    assert.ok((STORYLINE_KINDS as readonly string[]).includes(kind), kind)
  }
})

void test('MEMORY_LIMITS holds the spec values', () => {
  assert.equal(MEMORY_LIMITS.absenceMinDays, 10)
  assert.equal(MEMORY_LIMITS.returnArcGames, 5)
  assert.equal(MEMORY_LIMITS.finalsRecentDays, 14)
  assert.equal(MEMORY_LIMITS.absenceAfterSeasonDays, 30)
  assert.equal(MEMORY_LIMITS.gmNoteDays, 30)
  assert.equal(MEMORY_LIMITS.offersWindowDays, 7)
})

void test('MEMORY_TRUST order is fixed', () => {
  assert.deepEqual(
    [...MEMORY_TRUST],
    ['fact', 'claim', 'contradicted', 'confirmed', 'rejected', 'banter'],
  )
})

void test('MEMORY_LIMITS holds the step 2 claim values', () => {
  assert.equal(MEMORY_LIMITS.claimDays, 30)
  assert.equal(MEMORY_LIMITS.claimContradictedDays, 14)
  assert.equal(MEMORY_LIMITS.claimsPerAnswer, 3)
  assert.equal(MEMORY_LIMITS.claimStatementChars, 160)
  assert.equal(MEMORY_LIMITS.claimPositionMinGames, 2)
  assert.equal(MEMORY_LIMITS.claimPositionWindowGames, 3)
  assert.equal(MEMORY_LIMITS.claimAvailabilityDays, 7)
  assert.equal(MEMORY_LIMITS.claimStatMarginAbs, 3)
  assert.equal(MEMORY_LIMITS.claimStatMarginPct, 0.1)
  assert.equal(MEMORY_LIMITS.claimRunMaxAttempts, 3)
})
