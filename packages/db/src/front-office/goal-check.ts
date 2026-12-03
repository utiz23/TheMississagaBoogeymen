// Goal check and plan (design 10.3): the claims model. Pure: the caller passes `now`, the database
// layer (F5) loads the evidence. A goal is decided once; a closed goal is never looked at again.
import { FO_LIMITS } from './constants.js'
import {
  goalResultGoodwill,
  goalWordKey,
  type ClosedGoalResult,
  type GoalCheckResult,
  type GoalEvidence,
  type GoalEvidenceSummary,
  type GoalGroup,
  type GoalSpec,
  type GoalUpdate,
  type OpenGoal,
} from './goal-types.js'
import type { CountedGame } from './types.js'

const DAY_MS = 86_400_000
const EPS = 1e-9

export interface GoalCheckOutcome {
  result: GoalCheckResult
  evidence: GoalEvidenceSummary | null
}

function summarize(
  spec: GoalSpec,
  window: readonly CountedGame[],
  endedBy: GoalEvidenceSummary['endedBy'],
): { summary: GoalEvidenceSummary; measured: number } {
  const groupGames: Record<GoalGroup, number> = { F: 0, D: 0, G: 0 }
  let goals = 0
  let assists = 0
  let pim = 0
  let saves = 0
  let shotsAgainst = 0
  for (const g of window) {
    goals += g.goals
    assists += g.assists
    pim += g.pim
    saves += g.saves
    shotsAgainst += g.shotsAgainst
    groupGames[g.position] += 1
  }
  // Goalie goals are about goalie games only: a skater game of the same player is not one of them.
  const measured = spec.kind === 'save_pct' ? groupGames.G : window.length
  const points = goals + assists

  let actual: number | null = null
  switch (spec.kind) {
    case 'points_pg':
      actual = measured > 0 ? points / measured : null
      break
    case 'goals_total':
      actual = goals
      break
    case 'assists_total':
      actual = assists
      break
    case 'points_total':
      actual = points
      break
    case 'save_pct':
      actual = shotsAgainst > 0 ? saves / shotsAgainst : null
      break
    case 'position':
      actual = spec.group !== undefined && measured > 0 ? groupGames[spec.group] / measured : null
      break
    case 'games_played':
      actual = window.length
      break
    case 'pim_max':
      actual = pim
      break
  }
  return {
    measured,
    summary: {
      kind: spec.kind,
      target: spec.target,
      games: measured,
      actual,
      goals,
      assists,
      points,
      pim,
      saves,
      shotsAgainst,
      groupGames,
      endedBy,
    },
  }
}

/**
 * Decide one goal from the counted games after `from_at` (design 10.3). The window is the first
 * `spec.games` counted games within `spec.days` days of `from_at`; it is closed once it holds that
 * many games or the days are over, and until then the result is `pending`. At the end:
 * - fewer than `goalMinGames` counted games: `void` (a goalie goal counts goalie games; a
 *   `games_played` goal is the exception, because few games is exactly what it measures);
 * - met at the target; `partly` at 90% of it or better (a `pim_max` ceiling: at most the ceiling
 *   divided by 0.9); else `missed`.
 * Input order does not matter; the evidence is not changed.
 */
export function checkGoal(spec: GoalSpec, ev: GoalEvidence, now: Date): GoalCheckOutcome {
  const fromMs = Date.parse(ev.fromAt)
  const nowMs = now.getTime()
  if (!Number.isFinite(fromMs) || !Number.isFinite(nowMs))
    return { result: 'pending', evidence: null }
  const endMs = fromMs + spec.days * DAY_MS

  const inWindow = ev.games
    .map((g, i) => ({ g, i, t: Date.parse(g.playedAt) }))
    .filter((x) => Number.isFinite(x.t) && x.t >= fromMs && x.t <= endMs)
    .sort((x, y) => x.t - y.t || x.i - y.i)
    .slice(0, spec.games)
    .map((x) => x.g)

  const full = inWindow.length >= spec.games
  const timeUp = nowMs >= endMs
  const endedBy: GoalEvidenceSummary['endedBy'] = full ? 'games' : timeUp ? 'days' : 'open'
  const { summary, measured } = summarize(spec, inWindow, endedBy)
  if (endedBy === 'open') return { result: 'pending', evidence: summary }

  const countsAsMissing = spec.kind !== 'games_played' && measured < FO_LIMITS.goalMinGames
  if (countsAsMissing || summary.actual === null) return { result: 'void', evidence: summary }

  const actual = summary.actual
  const share = FO_LIMITS.goalPartlyShare
  if (spec.kind === 'pim_max') {
    if (actual <= spec.target + EPS) return { result: 'met', evidence: summary }
    if (actual * share <= spec.target + EPS) return { result: 'partly', evidence: summary }
    return { result: 'missed', evidence: summary }
  }
  if (actual >= spec.target - EPS) return { result: 'met', evidence: summary }
  if (actual >= spec.target * share - EPS) return { result: 'partly', evidence: summary }
  return { result: 'missed', evidence: summary }
}

/**
 * One pass over the open goals (same shape as `planClaimChecks`). Decides each goal once:
 * - a goal that is not `proposed` or `active` is closed and never changes (I12);
 * - "Leave me out" (read again every pass, design 10.4) voids an open goal: no words, no good will;
 * - a `proposed` goal has no window yet and is left alone;
 * - an `active` goal with no evidence, or one still `pending`, is left alone.
 */
export function planGoalChecks(
  goals: readonly OpenGoal[],
  evidence: ReadonlyMap<number, GoalEvidence>,
  now: Date,
): GoalUpdate[] {
  const updates: GoalUpdate[] = []
  const checkedAt = now.toISOString()
  for (const g of goals) {
    if (g.status !== 'proposed' && g.status !== 'active') continue
    if (g.pressLevel === 'out') {
      updates.push({
        id: g.id,
        status: 'void',
        result: null,
        checkedAt,
        goodwillDelta: 0,
        word: null,
      })
      continue
    }
    if (g.status !== 'active') continue
    const ev = evidence.get(g.id)
    if (!ev) continue
    const out = checkGoal(g.spec, ev, now)
    if (out.result === 'pending') continue
    const status: ClosedGoalResult = out.result
    updates.push({
      id: g.id,
      status,
      result: out.evidence,
      checkedAt,
      goodwillDelta: goalResultGoodwill(status),
      word: goalWordKey(status, g.pressLevel),
    })
  }
  return updates
}
