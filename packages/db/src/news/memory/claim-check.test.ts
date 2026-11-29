import test from 'node:test'
import assert from 'node:assert/strict'
import {
  checkClaim,
  groupOfPosition,
  planClaimChecks,
  type ClaimEvidence,
  type ClaimGame,
} from './claim-check.js'
import type { ClaimData } from './claim-types.js'

const NOW = new Date('2026-12-01T12:00:00Z')

function games(...positions: (string | null)[]): ClaimGame[] {
  return positions.map((position, i) => ({
    matchId: 100 + i,
    playedAt: new Date(Date.UTC(2026, 11, 1 + i)),
    position,
  }))
}

function ev(over: Partial<ClaimEvidence> = {}): ClaimEvidence {
  return { gamesAfter: [], gamesBefore: [], totals: null, ...over }
}

function claimData(over: Partial<ClaimData> = {}): ClaimData {
  return {
    statement: 'he plays defence now',
    check: { kind: 'position', group: 'D' },
    sourceKind: 'scrum',
    answerId: 1,
    index: 0,
    reporter: null,
    result: 'unchecked',
    checkedAt: null,
    contradictedAt: null,
    evidence: null,
    ...over,
  }
}

test('groupOfPosition maps EA positions to groups', () => {
  assert.equal(groupOfPosition('goalie'), 'G')
  assert.equal(groupOfPosition('defenseMen'), 'D')
  assert.equal(groupOfPosition('center'), 'F')
  assert.equal(groupOfPosition('leftWing'), 'F')
  assert.equal(groupOfPosition('rightWing'), 'F')
  assert.equal(groupOfPosition(null), null)
  assert.equal(groupOfPosition('somethingElse'), null)
})

test('position: three later games at forward contradicts a D claim', () => {
  const out = checkClaim(
    { kind: 'position', group: 'D' },
    ev({ gamesAfter: games('center', 'leftWing', 'rightWing') }),
  )
  assert.equal(out.result, 'contradicted')
  assert.deepEqual(out.evidence, { kind: 'position', claimed: 'D', played: ['F', 'F', 'F'] })
})

test('position: one later game is not enough', () => {
  const out = checkClaim({ kind: 'position', group: 'D' }, ev({ gamesAfter: games('center') }))
  assert.equal(out.result, 'unchecked')
})

test('position: no later games is unchecked', () => {
  assert.equal(checkClaim({ kind: 'position', group: 'D' }, ev()).result, 'unchecked')
})

test('position: two of three at the claimed group agrees', () => {
  const out = checkClaim(
    { kind: 'position', group: 'D' },
    ev({ gamesAfter: games('defenseMen', 'center', 'defenseMen') }),
  )
  assert.equal(out.result, 'agrees')
  assert.deepEqual(out.evidence, { kind: 'position', claimed: 'D', played: ['D', 'F', 'D'] })
})

test('position: half of two games agrees', () => {
  const out = checkClaim(
    { kind: 'position', group: 'D' },
    ev({ gamesAfter: games('center', 'defenseMen') }),
  )
  assert.equal(out.result, 'agrees')
})

test('position: none of three at D is contradicted', () => {
  const out = checkClaim(
    { kind: 'position', group: 'D' },
    ev({ gamesAfter: games('center', 'center', 'leftWing') }),
  )
  assert.equal(out.result, 'contradicted')
})

test('position: one of three (less than half, not none) stays unchecked', () => {
  const out = checkClaim(
    { kind: 'position', group: 'D' },
    ev({ gamesAfter: games('center', 'defenseMen', 'center') }),
  )
  assert.equal(out.result, 'unchecked')
})

test('position: only the last three games count', () => {
  const out = checkClaim(
    { kind: 'position', group: 'D' },
    ev({ gamesAfter: games('defenseMen', 'defenseMen', 'center', 'center', 'center') }),
  )
  assert.equal(out.result, 'contradicted')
  assert.deepEqual(out.evidence, { kind: 'position', claimed: 'D', played: ['F', 'F', 'F'] })
})

test('position: a game with an unknown position counts as not at the claimed group', () => {
  const out = checkClaim({ kind: 'position', group: 'D' }, ev({ gamesAfter: games(null, null) }))
  assert.equal(out.result, 'contradicted')
  assert.equal(out.evidence, null) // no known group to show
  const mixed = checkClaim(
    { kind: 'position', group: 'D' },
    ev({ gamesAfter: games(null, 'center') }),
  )
  assert.equal(mixed.result, 'contradicted')
  assert.deepEqual(mixed.evidence, { kind: 'position', claimed: 'D', played: ['F'] })
})

test('availability: a game in the 7 days before contradicts, none agrees', () => {
  const spec = { kind: 'availability' } as const
  const bad = checkClaim(spec, ev({ gamesBefore: games('center') }))
  assert.equal(bad.result, 'contradicted')
  assert.deepEqual(bad.evidence, { kind: 'availability', playedBefore: 1 })
  const ok = checkClaim(spec, ev())
  assert.equal(ok.result, 'agrees')
  assert.deepEqual(ok.evidence, { kind: 'availability', playedBefore: 0 })
})

test('stat: margin is max(3, 10 percent of actual)', () => {
  const spec = { kind: 'stat', stat: 'goals', value: 30 } as const
  const totals = (goals: number) => ({ goals, assists: 0, points: goals })
  const near = checkClaim(spec, ev({ totals: totals(31) }))
  assert.equal(near.result, 'agrees')
  assert.deepEqual(near.evidence, { kind: 'stat', stat: 'goals', claimed: 30, actual: 31 })
  assert.equal(checkClaim(spec, ev({ totals: totals(40) })).result, 'contradicted')
  assert.equal(checkClaim(spec, ev({ totals: totals(33) })).result, 'agrees') // diff 3 = margin 3
  assert.equal(checkClaim(spec, ev({ totals: totals(34) })).result, 'agrees') // diff 4, margin ceil(3.4)=4
  assert.equal(checkClaim(spec, ev({ totals: totals(35) })).result, 'contradicted') // diff 5, margin 4
  // large totals: 10 percent wins over 3
  const big = { kind: 'stat', stat: 'points', value: 100 } as const
  assert.equal(
    checkClaim(big, ev({ totals: { goals: 0, assists: 0, points: 110 } })).result,
    'agrees',
  )
  assert.equal(
    checkClaim(big, ev({ totals: { goals: 0, assists: 0, points: 113 } })).result,
    'contradicted',
  )
})

test('stat: reads the claimed stat; no totals is unchecked', () => {
  const spec = { kind: 'stat', stat: 'assists', value: 10 } as const
  assert.equal(checkClaim(spec, ev()).result, 'unchecked')
  assert.equal(checkClaim(spec, ev()).evidence, null)
  const out = checkClaim(spec, ev({ totals: { goals: 50, assists: 11, points: 61 } }))
  assert.equal(out.result, 'agrees')
})

test('none is always unchecked', () => {
  const out = checkClaim({ kind: 'none' }, ev({ gamesAfter: games('center', 'center', 'center') }))
  assert.deepEqual(out, { result: 'unchecked', evidence: null })
})

test('plan: a new contradiction flips claim to contradicted and stamps the time', () => {
  const evidence = new Map([[7, ev({ gamesAfter: games('center', 'center', 'center') })]])
  const out = planClaimChecks([{ id: 7, trust: 'claim', data: claimData() }], evidence, NOW)
  assert.equal(out.length, 1)
  assert.equal(out[0]!.id, 7)
  assert.equal(out[0]!.trust, 'contradicted')
  assert.equal(out[0]!.patch.result, 'contradicted')
  assert.equal(out[0]!.patch.contradictedAt, NOW.toISOString())
  assert.equal(out[0]!.patch.checkedAt, NOW.toISOString())
  assert.deepEqual(out[0]!.patch.evidence, {
    kind: 'position',
    claimed: 'D',
    played: ['F', 'F', 'F'],
  })
})

test('plan: a contradicted position claim flips back when later games agree', () => {
  const data = claimData({
    result: 'contradicted',
    contradictedAt: '2026-11-29T00:00:00.000Z',
    evidence: { kind: 'position', claimed: 'D', played: ['F', 'F', 'F'] },
  })
  const evidence = new Map([[7, ev({ gamesAfter: games('defenseMen', 'defenseMen', 'center') })]])
  const out = planClaimChecks([{ id: 7, trust: 'contradicted', data }], evidence, NOW)
  assert.equal(out.length, 1)
  assert.equal(out[0]!.trust, 'claim')
  assert.equal(out[0]!.patch.result, 'agrees')
  assert.equal(out[0]!.patch.contradictedAt, null)
})

test('plan: a contradicted claim that stays contradicted gives no update', () => {
  const data = claimData({ result: 'contradicted', contradictedAt: '2026-11-29T00:00:00.000Z' })
  const evidence = new Map([[7, ev({ gamesAfter: games('center', 'center', 'center', 'center') })]])
  assert.deepEqual(planClaimChecks([{ id: 7, trust: 'contradicted', data }], evidence, NOW), [])
})

test('plan: position claims are re-checked on every call', () => {
  const data = claimData({ result: 'agrees' })
  const evidence = new Map([[7, ev({ gamesAfter: games('center', 'center', 'center') })]])
  const out = planClaimChecks([{ id: 7, trust: 'claim', data }], evidence, NOW)
  assert.equal(out.length, 1)
  assert.equal(out[0]!.trust, 'contradicted')
})

test('plan: availability is decided once', () => {
  const first = claimData({ check: { kind: 'availability' } })
  const evidence = new Map([[3, ev({ gamesBefore: games('center') })]])
  const out = planClaimChecks([{ id: 3, trust: 'claim', data: first }], evidence, NOW)
  assert.equal(out.length, 1)
  assert.equal(out[0]!.trust, 'contradicted')
  assert.deepEqual(out[0]!.patch.evidence, { kind: 'availability', playedBefore: 1 })
  // second call over the decided row: no update, even if the evidence changed
  const decided = claimData({
    check: { kind: 'availability' },
    result: 'contradicted',
    contradictedAt: NOW.toISOString(),
  })
  assert.deepEqual(
    planClaimChecks([{ id: 3, trust: 'contradicted', data: decided }], evidence, NOW),
    [],
  )
  const decidedAgrees = claimData({ check: { kind: 'availability' }, result: 'agrees' })
  assert.deepEqual(
    planClaimChecks([{ id: 3, trust: 'claim', data: decidedAgrees }], evidence, NOW),
    [],
  )
})

test('plan: a stat claim is decided once and sets agrees without a trust change', () => {
  const data = claimData({ check: { kind: 'stat', stat: 'goals', value: 30 } })
  const evidence = new Map([[4, ev({ totals: { goals: 31, assists: 5, points: 36 } })]])
  const out = planClaimChecks([{ id: 4, trust: 'claim', data }], evidence, NOW)
  assert.equal(out.length, 1)
  assert.equal(out[0]!.trust, 'claim')
  assert.equal(out[0]!.patch.result, 'agrees')
  assert.equal(out[0]!.patch.contradictedAt, undefined)
  const again = planClaimChecks(
    [{ id: 4, trust: 'claim', data: { ...data, result: 'agrees' } }],
    evidence,
    NOW,
  )
  assert.deepEqual(again, [])
})

test('plan: no update when nothing changes; no evidence leaves the claim alone', () => {
  const unchecked = claimData()
  const evidence = new Map([[1, ev({ gamesAfter: games('center') })]])
  assert.deepEqual(planClaimChecks([{ id: 1, trust: 'claim', data: unchecked }], evidence, NOW), [])
  const missing = planClaimChecks(
    [{ id: 2, trust: 'claim', data: claimData() }],
    new Map<number, ClaimEvidence>(),
    NOW,
  )
  assert.deepEqual(missing, [])
  const none = claimData({ check: { kind: 'none' } })
  assert.deepEqual(
    planClaimChecks([{ id: 5, trust: 'claim', data: none }], new Map([[5, ev()]]), NOW),
    [],
  )
})

test('plan: ignores any trust other than claim and contradicted', () => {
  const evidence = new Map([[9, ev({ gamesAfter: games('center', 'center', 'center') })]])
  const rows = [
    { id: 9, trust: 'confirmed', data: claimData() },
    { id: 9, trust: 'rejected', data: claimData() },
  ] as unknown as Parameters<typeof planClaimChecks>[0]
  assert.deepEqual(planClaimChecks(rows, evidence, NOW), [])
})
