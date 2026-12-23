/**
 * Run: node --test apps/web/src/app/overall/numbers.test.ts
 *
 * Pins the numbers the "How the Overall works" page prints for recipe version 1. A failure here means
 * the page text must be read again before it ships.
 */
import test from 'node:test'
import assert from 'node:assert/strict'
import { RECIPE_V1 } from '@eanhl/db/skill'
import { partWeights, percent, positionMixes, scaleValue } from './numbers.ts'

void test('percent: whole percent, no sign', () => {
  assert.equal(percent(0.35), '35%')
  assert.equal(percent(-0.35), '35%')
  assert.equal(percent(0.8), '80%')
})

void test('part weights as the page prints them', () => {
  assert.deepEqual(partWeights(RECIPE_V1, 'offence'), [
    { name: 'EA’s offence rating', weight: '35%', against: false },
    { name: 'Goals', weight: '25%', against: false },
    { name: 'Assists', weight: '25%', against: false },
    { name: 'Shots', weight: '15%', against: false },
  ])
  assert.deepEqual(partWeights(RECIPE_V1, 'defence'), [
    { name: 'EA’s defence rating', weight: '50%', against: false },
    { name: 'Takeaways', weight: '20%', against: false },
    { name: 'Interceptions', weight: '15%', against: false },
    { name: 'Blocked shots', weight: '15%', against: false },
  ])
  assert.deepEqual(partWeights(RECIPE_V1, 'possession'), [
    { name: 'Completed passes', weight: '40%', against: false },
    { name: 'Pass %', weight: '25%', against: false },
    { name: 'Giveaways per puck minute', weight: '35%', against: true },
  ])
})

void test('position mixes as the page prints them', () => {
  assert.deepEqual(positionMixes(RECIPE_V1), [
    { position: 'Centres', parts: { offence: '40%', defence: '30%', possession: '30%' } },
    { position: 'Wingers', parts: { offence: '45%', defence: '25%', possession: '30%' } },
    { position: 'Defencemen', parts: { offence: '25%', defence: '45%', possession: '30%' } },
  ])
})

void test('the scale example: one step is 25 points from 70', () => {
  assert.equal(scaleValue(RECIPE_V1, 1), 95)
  assert.equal(scaleValue(RECIPE_V1, -1), 45)
})

void test('the other recipe numbers the page prints', () => {
  assert.equal(RECIPE_V1.minToiSeconds / 60, 20)
  assert.equal(RECIPE_V1.cap, 3)
  assert.equal(RECIPE_V1.priorGames, 15)
  assert.deepEqual(RECIPE_V1.minGames, { position: 10, main: 20 })
  assert.deepEqual(
    { centre: RECIPE_V1.scale.centre, min: RECIPE_V1.scale.min, max: RECIPE_V1.scale.max },
    { centre: 70, min: 40, max: 99 },
  )
  assert.equal(RECIPE_V1.rank.draws, 2000)
  assert.equal(RECIPE_V1.halfWeightGames, null)
})
