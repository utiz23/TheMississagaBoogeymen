import test from 'node:test'
import assert from 'node:assert/strict'
import {
  FO_ACCEPTED_BY,
  FO_CONTRACT_TYPES,
  FO_GOAL_SETTERS,
  FO_GOAL_STATUSES,
  FO_INTENT_KINDS,
  FO_MODES,
  FO_ORIGINS,
  FO_REASON_KEYS,
  FO_STANCES,
  type Decision,
  type FoStore,
  type Intent,
} from './types.js'

void test('vocabulary lists have no duplicates', () => {
  for (const list of [
    FO_ORIGINS,
    FO_MODES,
    FO_REASON_KEYS,
    FO_INTENT_KINDS,
    FO_STANCES,
    FO_ACCEPTED_BY,
    FO_CONTRACT_TYPES,
    FO_GOAL_STATUSES,
    FO_GOAL_SETTERS,
  ]) {
    assert.equal(new Set(list).size, list.length)
  }
})

void test('vocabulary lists match the plan', () => {
  assert.deepEqual([...FO_ORIGINS], ['talks', 'default'])
  assert.deepEqual([...FO_MODES], ['self', 'agent'])
  assert.deepEqual(
    [...FO_REASON_KEYS],
    ['goal_met', 'contract_year', 'term_trade', 'stat_cited', 'comparable_asked'],
  )
  assert.deepEqual(
    [...FO_INTENT_KINDS],
    [
      'ask',
      'counter',
      'question',
      'accept_attempt',
      'chat',
      'walk',
      'agent_on',
      'agent_off',
      'abuse',
    ],
  )
  assert.deepEqual([...FO_STANCES], ['hold', 'move', 'final', 'agree', 'close', 'reply_only'])
  assert.deepEqual([...FO_CONTRACT_TYPES], ['two-way', 'one-way'])
})

void test('goal statuses match design 10.1', () => {
  assert.deepEqual(
    [...FO_GOAL_STATUSES],
    ['proposed', 'active', 'met', 'partly', 'missed', 'void', 'declined', 'expired'],
  )
  assert.deepEqual([...FO_GOAL_SETTERS], ['ray', 'hal', 'bunk'])
})

void test('the interfaces accept a value of the documented shape (compile-time check)', () => {
  const intent: Intent = {
    kind: 'counter',
    terms: { capHit: 4_000_000 },
    reasons: [{ kind: 'stat_cited', cite: 12 }],
  }
  const decision: Decision = {
    stance: 'hold',
    offer: { contractType: 'one-way', capHit: 3_750_000, seasons: 3 },
    reasonKeys: [],
    patienceDelta: 0,
    allowedNumbers: [3_750_000],
    sullyLine: 'none',
    halLine: false,
  }
  assert.equal(intent.kind, 'counter')
  assert.equal(decision.stance, 'hold')
  // FoStore is an interface only: this line just proves the name is exported.
  const none: FoStore | null = null
  assert.equal(none, null)
})
