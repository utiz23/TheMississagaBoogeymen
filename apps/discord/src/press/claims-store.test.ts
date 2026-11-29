import test from 'node:test'
import assert from 'node:assert/strict'
import type { ClaimAnswer } from '../memory/claims-flow.ts'
import { claimStoreOf, mineAnswerClaims } from './claims-store.ts'
import { FakeStore, config, setup, withClaimStore } from './test-fakes.ts'

const ANSWER: ClaimAnswer = {
  source: 'scrum',
  answerId: 1,
  playerId: 1,
  night: '2026-10-12',
  at: new Date('2026-10-13T03:00:00Z'),
  reporter: 'voss',
  question: 'Why?',
  answer: 'I moved to defence last week.',
  usability: 'usable',
  isTest: false,
  refused: false,
  forbiddenNames: [],
}

void test('claimStoreOf: a store without the claim methods is null (fail closed), with all five it is the store', () => {
  const store = new FakeStore()
  assert.equal(claimStoreOf(store), null)
  withClaimStore(store)
  assert.equal(claimStoreOf(store), store)
  const partial = new FakeStore()
  Object.assign(partial, { claimSwitchOn: () => Promise.resolve(true) })
  assert.equal(claimStoreOf(partial), null)
})

void test('mineAnswerClaims: no claim store means no call at all', async () => {
  const t = setup()
  await mineAnswerClaims(t.deps, config('live'), ANSWER)
  assert.deepEqual(t.modelCalls, [])
  assert.deepEqual(t.logs, [])
})

void test('mineAnswerClaims: never throws, even when the clock, the store and the logger all break', async () => {
  const t = setup()
  withClaimStore(t.store)
  t.deps.now = () => {
    throw new Error('clock broke')
  }
  t.deps.log = () => {
    throw new Error('log broke')
  }
  await assert.doesNotReject(mineAnswerClaims(t.deps, config('live'), ANSWER))
})
