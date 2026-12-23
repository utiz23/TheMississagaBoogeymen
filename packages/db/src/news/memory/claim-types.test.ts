import test from 'node:test'
import assert from 'node:assert/strict'
import { claimDataOf, claimDedupeKey, claimStorylineKey } from './claim-types.js'

function validData(): Record<string, unknown> {
  return {
    statement: 'he is playing defense now',
    check: { kind: 'position', group: 'D' },
    sourceKind: 'interview',
    answerId: 7,
    index: 0,
    reporter: null,
    result: 'unchecked',
    checkedAt: null,
    contradictedAt: null,
    evidence: null,
  }
}

void test('claim keys', () => {
  assert.equal(claimDedupeKey('interview', 7, 0), 'claim:interview:7:0')
  assert.equal(claimStorylineKey('claim:interview:7:0'), 'claim_contradicted:claim:interview:7:0')
})

void test('claimDataOf returns null for the wrong kind or bad shape', () => {
  assert.equal(claimDataOf({ kind: 'gm_note', data: validData() }), null)
  assert.equal(claimDataOf({ kind: 'claim', data: {} }), null)
  assert.equal(claimDataOf({ kind: 'claim', data: { ...validData(), statement: 5 } }), null)
  assert.equal(
    claimDataOf({
      kind: 'claim',
      data: { ...validData(), check: { kind: 'stat', stat: 'goals', value: 1.5 } },
    }),
    null,
  )
})

void test('claimDataOf returns the object for valid data', () => {
  const data = validData()
  const out = claimDataOf({ kind: 'claim', data: { ...data, extra: 'ignored' } })
  assert.ok(out)
  assert.equal(out.statement, 'he is playing defense now')
  assert.deepEqual(out.check, { kind: 'position', group: 'D' })
  assert.equal(out.answerId, 7)
  assert.equal(out.evidence, null)
  const stat = claimDataOf({
    kind: 'claim',
    data: {
      ...data,
      check: { kind: 'stat', stat: 'goals', value: 30 },
      result: 'contradicted',
      checkedAt: '2026-11-30T00:00:00.000Z',
      contradictedAt: '2026-11-30T00:00:00.000Z',
      evidence: { kind: 'stat', stat: 'goals', claimed: 30, actual: 12 },
      reporter: 'voss',
      decision: { by: 'a', at: '2026-11-30T00:00:00.000Z', action: 'confirm' },
    },
  })
  assert.ok(stat)
  assert.deepEqual(stat.evidence, { kind: 'stat', stat: 'goals', claimed: 30, actual: 12 })
})

void test('claimDataOf keeps a #chel chat claim (story editor): no answer id, unchecked', () => {
  // the data the story editor saves for a member's "he says" line (editor/items.ts)
  const chat = {
    item: 'he_says',
    status: null,
    statement: 'he is on IR until the new year',
    check: { kind: 'none' },
    sourceKind: 'chat',
    speaker: 12,
    source: '1452',
    sources: ['1452'],
  }
  const out = claimDataOf({ kind: 'claim', data: chat })
  assert.ok(out)
  assert.equal(out.sourceKind, 'chat')
  assert.equal(out.statement, 'he is on IR until the new year')
  assert.deepEqual(out.check, { kind: 'none' })
  assert.equal(out.answerId, null)
  assert.equal(out.index, null)
  assert.equal(out.result, 'unchecked')
  assert.equal(out.evidence, null)
  // a press claim still needs its answer id and index
  assert.equal(claimDataOf({ kind: 'claim', data: { ...validData(), answerId: null } }), null)
  assert.equal(claimDataOf({ kind: 'claim', data: { ...validData(), index: undefined } }), null)
  // a chat claim never carries an answer id
  assert.equal(claimDataOf({ kind: 'claim', data: { ...chat, answerId: 7 } }), null)
})
