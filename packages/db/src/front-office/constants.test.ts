import test from 'node:test'
import assert from 'node:assert/strict'
import { FO_LIMITS, FO_STATES } from './constants.js'

// The values of design 5, 6, 9 and 10. A change here is a deliberate change of a number.
const EXPECTED = {
  rangePct: 0.15,
  capStep: 25_000,
  minCapHit: 850_000,
  maxCapHit: 20_800_000,
  elcMaxCapHit: 1_000_000,
  minSeasons: 1,
  maxSeasons: 7,
  openingShare: 0.92,
  termStepPct: 0.02,
  goodwillStepPct: 0.02,
  coachStepPct: 0.02,
  goodwillMin: -3,
  goodwillMax: 3,
  patienceStart: 3,
  patienceAskCost: 1,
  patienceStrongAbuseCost: 2,
  patienceMildAbuseCost: 1,
  patienceFinalAt: 1,
  roundCap: 8,
  finalOfferRound: 4,
  moveShare: 0.5,
  talkCapUsd: 1.25,
  monthCapUsd: 10,
  newTalkLimitShare: 0.8,
  runningTalkLimitShare: 0.95,
  deadlineLeadHours: 24,
  minHoursBeforeDeadline: 12,
  silenceNudgeHours: 24,
  idleHours: 72,
  goalGames: 8,
  goalDays: 21,
  goalMinGames: 3,
  goalIntervalDays: 14,
  goalsPerSeason: 3,
  goalCounterLo: 0.8,
  goalCounterHi: 1.3,
  goalPartlyShare: 0.9,
  halDealCapHit: 10_000_000,
  goalUpliftPct: 0.05,
  goalSavePctUplift: 0.005,
  goalRoleShare: 0.25,
  goalAttendanceMax: 0.875,
}

void test('FO_LIMITS holds exactly the design values', () => {
  assert.deepEqual({ ...FO_LIMITS }, EXPECTED)
})

void test('FO_LIMITS is frozen', () => {
  assert.equal(Object.isFrozen(FO_LIMITS), true)
  assert.throws(() => {
    ;(FO_LIMITS as unknown as Record<string, number>).rangePct = 0.5
  })
  assert.equal(FO_LIMITS.rangePct, 0.15)
})

void test('FO_LIMITS relations that other rules lean on', () => {
  const L: { [K in keyof typeof FO_LIMITS]: number } = FO_LIMITS
  assert.ok(L.goodwillMin < 0 && L.goodwillMax > 0)
  assert.equal(L.goodwillMin + L.goodwillMax, 0)
  assert.ok(L.finalOfferRound < L.roundCap)
  assert.ok(L.newTalkLimitShare < L.runningTalkLimitShare)
  assert.ok(L.runningTalkLimitShare < 1)
  assert.ok(L.goalCounterLo < 1 && L.goalCounterHi > 1)
  assert.ok(L.silenceNudgeHours < L.idleHours)
  assert.ok(L.goalMinGames <= L.goalGames)
  assert.ok(L.talkCapUsd < L.monthCapUsd)
})

void test('FO_STATES is the list the F3 CHECK will use: 13 states, no duplicates', () => {
  assert.equal(new Set(FO_STATES).size, FO_STATES.length)
  assert.deepEqual(
    [...FO_STATES],
    [
      'open',
      'offered',
      'accepted',
      'executed',
      'ended',
      'parked',
      'frozen',
      'cancelled',
      'blocked',
      'blocked_stale',
      'reversed',
      'overridden',
      'idle',
    ],
  )
})
