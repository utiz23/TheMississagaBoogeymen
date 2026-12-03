// Goal proposal from a player's own norm (design 10.2). Pure: the proposal is made by code; the AI
// writes the pitch only. Role goals (Bunk) come only when a fact supports them.
import { FO_LIMITS } from './constants.js'
import type { GoalGroup, GoalKind, GoalSpec } from './goal-types.js'

/**
 * The numbers a proposal grows from (built by F5/F10 from the player's season). Per game values
 * are over his counted games of the active title; shares are 0 to 1.
 */
export interface GoalNorm {
  /** Counted games in the sample. */
  games: number
  goalsPerGame: number
  assistsPerGame: number
  pointsPerGame: number
  pimPerGame: number
  /** The club's penalty minutes per game for players of his role, to compare his own with. */
  clubPimPerGame: number
  /** Save percentage as a fraction (0.9 = .900); null for a skater. */
  savePct: number | null
  /** Share of the club's games he played in the sample. */
  playedShare: number
  /** Share of his games at each group (F, D, G). */
  groupShares: Record<GoalGroup, number>
}

const EPS = 1e-9
const GROUPS: readonly GoalGroup[] = ['F', 'D', 'G']

/** Round half up at `digits` decimals; the epsilon keeps 1.995 from landing on 1.99. */
function roundTo(x: number, digits: number): number {
  const f = 10 ** digits
  return Math.round(x * f + EPS) / f
}

const wholeAtLeastOne = (x: number) => Math.max(1, Math.round(x + EPS))

/**
 * A goal from his own norm (design 10.2): his own number for the window plus 5%; a role goal only
 * on a supporting fact. Returns null when no goal of that kind fits (wrong role, too few games,
 * nothing to grow from, no supporting fact). Same input, same output.
 */
export function proposeGoal(a: {
  kind: GoalKind
  norm: GoalNorm
  role: 'skater' | 'goalie'
}): GoalSpec | null {
  const { kind, norm, role } = a
  const window = { games: FO_LIMITS.goalGames, days: FO_LIMITS.goalDays }
  const up = 1 + FO_LIMITS.goalUpliftPct
  const make = (target: number, basis: Record<string, number>, group?: GoalGroup): GoalSpec => {
    const spec: GoalSpec = { kind, target, ...window, basis }
    if (group !== undefined) spec.group = group
    return spec
  }

  if (!(norm.games >= FO_LIMITS.goalMinGames)) return null // nothing to stand on
  const skater = role === 'skater'

  switch (kind) {
    case 'points_pg':
      if (!skater || !(norm.pointsPerGame > 0)) return null
      return make(roundTo(norm.pointsPerGame * up, 2), {
        perGame: norm.pointsPerGame,
        games: norm.games,
      })
    case 'goals_total':
    case 'assists_total':
    case 'points_total': {
      const perGame =
        kind === 'goals_total'
          ? norm.goalsPerGame
          : kind === 'assists_total'
            ? norm.assistsPerGame
            : norm.pointsPerGame
      if (!skater || !(perGame > 0)) return null
      return make(wholeAtLeastOne(perGame * window.games * up), {
        perGame,
        games: norm.games,
      })
    }
    case 'save_pct': {
      const sv = norm.savePct
      if (skater || sv === null || !(sv > 0)) return null
      return make(Math.min(1, roundTo(sv + FO_LIMITS.goalSavePctUplift, 3)), {
        savePct: sv,
        games: norm.games,
      })
    }
    case 'position': {
      if (!skater) return null
      // His main group is the one he plays most; the goal is about his second one.
      let main: GoalGroup = 'F'
      for (const g of GROUPS) if (norm.groupShares[g] > norm.groupShares[main]) main = g
      let second: GoalGroup | null = null
      for (const g of GROUPS) {
        if (g === main) continue
        if (second === null || norm.groupShares[g] > norm.groupShares[second]) second = g
      }
      if (second === null) return null
      const share = norm.groupShares[second]
      if (!(share >= FO_LIMITS.goalRoleShare - EPS)) return null
      const count = Math.min(window.games, wholeAtLeastOne(share * window.games * up))
      return make(count / window.games, { games: norm.games, [`share${second}`]: share }, second)
    }
    case 'games_played': {
      const share = norm.playedShare
      if (!(share > 0) || share > FO_LIMITS.goalAttendanceMax + EPS) return null
      const count = Math.min(
        window.games,
        Math.max(FO_LIMITS.goalMinGames, Math.round(share * window.games * up + EPS)),
      )
      return make(count, { playedShare: share, games: norm.games })
    }
    case 'pim_max': {
      if (!skater) return null
      if (!(norm.pimPerGame > norm.clubPimPerGame) || !(norm.pimPerGame > 0)) return null
      // Reverse of the production goals: 5% under his own pace.
      const target = Math.max(
        1,
        Math.floor(norm.pimPerGame * window.games * (1 - FO_LIMITS.goalUpliftPct) + EPS),
      )
      return make(target, {
        perGame: norm.pimPerGame,
        clubPerGame: norm.clubPimPerGame,
        games: norm.games,
      })
    }
  }
}

/**
 * The player counters with a number (design 10.2): from 0.8x to 1.3x of the proposal in
 * difficulty is accepted. A softer goal than 0.8x is `too_soft` (Ray says no); a harder one than
 * 1.3x is `too_hard`. For `pim_max` a lower ceiling is the harder goal, so the ratio is reversed.
 * A number that is not a finite number of at least 0 is `too_soft`.
 */
export function counterAllowed(
  proposal: GoalSpec,
  counter: number,
): 'ok' | 'too_soft' | 'too_hard' {
  if (!Number.isFinite(counter) || counter < 0) return 'too_soft'
  if (counter === proposal.target) return 'ok'
  const lowerIsHarder = proposal.kind === 'pim_max'
  const harder = lowerIsHarder ? counter < proposal.target : counter > proposal.target
  // Difficulty relative to the proposal (1 = the same). A zero divisor is infinitely hard.
  const ratio = lowerIsHarder
    ? counter === 0
      ? Number.POSITIVE_INFINITY
      : proposal.target / counter
    : proposal.target === 0
      ? Number.POSITIVE_INFINITY
      : counter / proposal.target
  if (harder) return ratio > FO_LIMITS.goalCounterHi + EPS ? 'too_hard' : 'ok'
  // easier: a ratio below the low edge. A zero target with an easier counter cannot exist.
  return ratio < FO_LIMITS.goalCounterLo - EPS ? 'too_soft' : 'ok'
}
