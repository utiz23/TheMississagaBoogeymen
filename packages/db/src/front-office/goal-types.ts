// Goal kinds, specs and evidence types (design 10.1, 10.3). Types, small constant lists and
// two small pure helpers (the setter of a goal and its words by press level). No clock, no ORM.
// The store's evidence row is `CountedGame` in ./types.ts: import it, never redefine it.
import type { CountedGame, FoPressLevel, GoalSetter, GoalStatus } from './types.js'

export const FO_GOAL_KINDS = [
  'points_pg',
  'goals_total',
  'assists_total',
  'points_total',
  'save_pct',
  'position',
  'games_played',
  'pim_max',
] as const
/** Plus-minus is never a goal (design 10.1). */
export type GoalKind = (typeof FO_GOAL_KINDS)[number]

/** Kinds Bunk sets, from a fact about the player's role (design 10.1). */
export const FO_ROLE_GOAL_KINDS = ['position', 'games_played', 'pim_max'] as const

export type GoalGroup = 'F' | 'D' | 'G'

/**
 * A goal as stored in `front_office_goals.spec` (jsonb). `target` units by kind:
 * `points_pg` points a game; `*_total` a count; `save_pct` a fraction (0.9 = .900);
 * `position` a share of the window's games (0.75 = 6 of 8), at `group`; `games_played` a count of
 * counted games; `pim_max` a ceiling of penalty minutes (lower is better).
 */
export interface GoalSpec {
  kind: GoalKind
  target: number
  /** Required for `position`. */
  group?: GoalGroup
  /** The window ends at this many counted games... */
  games: number
  /** ...or this many days after `from_at`, whichever comes first (design 10.1). */
  days: number
  /** The numbers the target came from (audit; may be shown in the thread). */
  basis: Record<string, number>
}

/** Counted games of one player from `fromAt` on, ascending (design 10.3). Built by F5. */
export interface GoalEvidence {
  /** ISO time the window starts (`from_at`). */
  fromAt: string
  games: CountedGame[]
}

export type GoalCheckResult = 'met' | 'partly' | 'missed' | 'void' | 'pending'

/** What the check used, stored in `front_office_goals.result`. Plain numbers only. */
export interface GoalEvidenceSummary {
  kind: GoalKind
  target: number
  /** Counted games inside the window that the check measured. */
  games: number
  /** The measured value in the unit of the kind; null when it cannot be measured. */
  actual: number | null
  goals: number
  assists: number
  points: number
  pim: number
  saves: number
  shotsAgainst: number
  /** Games by group inside the window. */
  groupGames: Record<GoalGroup, number>
  /** Why the window is closed: `games` (full), `days` (time ran out), `open` (still running). */
  endedBy: 'games' | 'days' | 'open'
}

/** A goal the service still has to watch (status `proposed` or `active`). Built by F5. */
export interface OpenGoal {
  id: number
  status: GoalStatus
  spec: GoalSpec
  /** Read again every pass (design 10.4). */
  pressLevel: FoPressLevel
}

/**
 * Words a goal result may use, by key. "Go easy" never gets a scolding key (design 10.4);
 * "Leave me out" gets none at all.
 */
export const FO_GOAL_WORD_KEYS = [
  'goal_met',
  'goal_partly',
  'goal_missed',
  'goal_missed_soft',
  'goal_void',
] as const
export type GoalWordKey = (typeof FO_GOAL_WORD_KEYS)[number]

export type ClosedGoalResult = Exclude<GoalCheckResult, 'pending'>

export interface GoalUpdate {
  id: number
  status: ClosedGoalResult
  /** Goes to `front_office_goals.result`; null when no evidence applies (press level void). */
  result: GoalEvidenceSummary | null
  /** ISO time of this pass. */
  checkedAt: string
  /** Good will delta of design 5.6: met +1, partly 0, missed -1, void 0. */
  goodwillDelta: -1 | 0 | 1
  /** Null when the press level allows no post ("Leave me out"). */
  word: GoalWordKey | null
}

/** Good will from one closed goal (design 5.6). F2 sums these and limits the sum. */
export function goalResultGoodwill(result: ClosedGoalResult): -1 | 0 | 1 {
  switch (result) {
    case 'met':
      return 1
    case 'missed':
      return -1
    default:
      return 0
  }
}

/** "Leave me out": no goals at all (design 10.4). */
export function goalsAllowedFor(pressLevel: FoPressLevel): boolean {
  return pressLevel !== 'out'
}

/** The wording key for a closed goal, or null when no post may name the player. */
export function goalWordKey(
  result: ClosedGoalResult,
  pressLevel: FoPressLevel,
): GoalWordKey | null {
  if (pressLevel === 'out') return null
  switch (result) {
    case 'met':
      return 'goal_met'
    case 'partly':
      return 'goal_partly'
    case 'missed':
      return pressLevel === 'easy' ? 'goal_missed_soft' : 'goal_missed'
    case 'void':
      return 'goal_void'
  }
}

/**
 * Who sets the goal (design 10.1): Bunk for role goals, Ray for every stat goal. Hal sets no goal
 * (since 2026-12-03); rows already stored with setter 'hal' stay valid and keep their follow-ups.
 * `_capHit` stays in the signature so the call sites do not change.
 */
export function goalSetterFor(kind: GoalKind, _capHit: number): GoalSetter {
  return (FO_ROLE_GOAL_KINDS as readonly string[]).includes(kind) ? 'bunk' : 'ray'
}

const isObj = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v)

/** Read a stored spec (jsonb). Null for anything that is not a complete, valid spec: fail closed. */
export function parseGoalSpec(raw: unknown): GoalSpec | null {
  if (!isObj(raw)) return null
  const kind = raw.kind
  if (typeof kind !== 'string' || !(FO_GOAL_KINDS as readonly string[]).includes(kind)) return null
  const target = raw.target
  const games = raw.games
  const days = raw.days
  if (typeof target !== 'number' || !Number.isFinite(target) || target < 0) return null
  if (typeof games !== 'number' || !Number.isInteger(games) || games < 1) return null
  if (typeof days !== 'number' || !Number.isFinite(days) || days <= 0) return null
  const group = raw.group
  if (group !== undefined && group !== 'F' && group !== 'D' && group !== 'G') return null
  if (kind === 'position' && group === undefined) return null
  const basisRaw = raw.basis
  const basis: Record<string, number> = {}
  if (basisRaw !== undefined) {
    if (!isObj(basisRaw)) return null
    for (const [k, v] of Object.entries(basisRaw)) {
      if (typeof v !== 'number' || !Number.isFinite(v)) return null
      basis[k] = v
    }
  }
  const spec: GoalSpec = { kind: kind as GoalKind, target, games, days, basis }
  if (group !== undefined) spec.group = group
  return spec
}
