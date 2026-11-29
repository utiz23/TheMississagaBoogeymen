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
