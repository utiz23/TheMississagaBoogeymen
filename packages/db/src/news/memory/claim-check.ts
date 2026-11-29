// Claim checks (pure): decide whether stored data contradicts a "he says" claim.
// No clock (the caller passes `now`) and no database: the DB layer (C7) builds
// the evidence, `planClaimChecks` turns it into trust updates.
import {
  type ClaimCheckSpec,
  type ClaimData,
  type ClaimEvidenceSummary,
  type ClaimGroup,
  type ClaimResult,
  type ClaimTrustUpdate,
} from './claim-types.js'
import { MEMORY_LIMITS } from './types.js'

export interface ClaimGame {
  matchId: number
  playedAt: Date
  position: string | null // player_match_stats.position: goalie|center|defenseMen|leftWing|rightWing
}

export interface ClaimEvidence {
  gamesAfter: ClaimGame[] // speaker's counted games at or after the claim time, oldest first
  gamesBefore: ClaimGame[] // counted games in the 7 days before the claim time
  totals: { goals: number; assists: number; points: number } | null // active-title totals up to the claim time
}

export interface ClaimCheckOutcome {
  result: ClaimResult
  evidence: ClaimEvidenceSummary | null
}

export function groupOfPosition(position: string | null): ClaimGroup | null {
  switch (position) {
    case 'goalie':
      return 'G'
    case 'defenseMen':
      return 'D'
    case 'center':
    case 'leftWing':
    case 'rightWing':
      return 'F'
    default:
      return null
  }
}

const UNCHECKED: ClaimCheckOutcome = { result: 'unchecked', evidence: null }

function checkPosition(claimed: ClaimGroup, ev: ClaimEvidence): ClaimCheckOutcome {
  const window = ev.gamesAfter.slice(-MEMORY_LIMITS.claimPositionWindowGames)
  if (window.length < MEMORY_LIMITS.claimPositionMinGames) return UNCHECKED
  const groups = window.map((g) => groupOfPosition(g.position)) // null = not at the claimed group
  const atClaimed = groups.filter((g) => g === claimed).length
  const known = groups.filter((g): g is ClaimGroup => g !== null)
  // With no known group at all there is nothing to show, so no evidence summary.
  const evidence: ClaimEvidenceSummary | null =
    known.length > 0 ? { kind: 'position', claimed, played: known } : null
  if (atClaimed === 0) return { result: 'contradicted', evidence }
  if (atClaimed * 2 >= window.length) return { result: 'agrees', evidence }
  return { result: 'unchecked', evidence }
}

function checkStat(
  spec: Extract<ClaimCheckSpec, { kind: 'stat' }>,
  ev: ClaimEvidence,
): ClaimCheckOutcome {
  if (ev.totals === null) return UNCHECKED
  const actual = ev.totals[spec.stat]
  // the 1e-9 keeps float noise (0.1 * 30) from rounding the margin up
  const margin = Math.max(
    MEMORY_LIMITS.claimStatMarginAbs,
    Math.ceil(MEMORY_LIMITS.claimStatMarginPct * actual - 1e-9),
  )
  const evidence: ClaimEvidenceSummary = {
    kind: 'stat',
    stat: spec.stat,
    claimed: spec.value,
    actual,
  }
  return { result: Math.abs(spec.value - actual) > margin ? 'contradicted' : 'agrees', evidence }
}

export function checkClaim(spec: ClaimCheckSpec, ev: ClaimEvidence): ClaimCheckOutcome {
  switch (spec.kind) {
    case 'position':
      return checkPosition(spec.group, ev)
    case 'availability':
      return {
        result: ev.gamesBefore.length > 0 ? 'contradicted' : 'agrees',
        evidence: { kind: 'availability', playedBefore: ev.gamesBefore.length },
      }
    case 'stat':
      return checkStat(spec, ev)
    case 'none':
      return UNCHECKED
  }
}

export function planClaimChecks(
  claims: { id: number; trust: 'claim' | 'contradicted'; data: ClaimData }[],
  evidence: ReadonlyMap<number, ClaimEvidence>,
  now: Date,
): ClaimTrustUpdate[] {
  const updates: ClaimTrustUpdate[] = []
  for (const c of claims) {
    // The DB layer only passes these two; anything else (confirmed, rejected) is the GM's call.
    if (c.trust !== 'claim' && c.trust !== 'contradicted') continue
    const ev = evidence.get(c.id)
    if (!ev) continue
    // Position claims are re-checked every pass; availability and stat claims are decided once.
    if (c.data.check.kind !== 'position' && c.data.result !== 'unchecked') continue
    const out = checkClaim(c.data.check, ev)
    const trust: 'claim' | 'contradicted' = out.result === 'contradicted' ? 'contradicted' : 'claim'
    if (trust === c.trust && out.result === c.data.result) continue
    const patch: Partial<ClaimData> = {
      result: out.result,
      evidence: out.evidence,
      checkedAt: now.toISOString(),
    }
    if (trust === 'contradicted' && c.trust !== 'contradicted') {
      patch.contradictedAt = now.toISOString()
    } else if (trust === 'claim' && c.trust === 'contradicted') {
      patch.contradictedAt = null
    }
    updates.push({ id: c.id, trust, patch })
  }
  return updates
}
