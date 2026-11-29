import type { CareerCoverage, EAGoalieExpandedRow, EASkaterExpandedRow } from '@eanhl/db/queries'

export type { CareerCoverage }

/** Where a table's rows come from. Sources are never merged. */
export type StatsSourceKind =
  | 'ea-season'
  | 'local-tracked'
  | 'archive-club-member'
  | 'archive-player-card'
  | 'career'
  | 'unspecified'

export interface StatsSource {
  kind: StatsSourceKind
  /** Short badge text, e.g. "EA season totals". */
  label: string
  /** One-sentence explanation shown beside the badge. */
  description?: string
  /** Static footnotes for this source. */
  notes?: string[]
}

export type SkaterExpanded = Omit<EASkaterExpandedRow, 'playerId'>
export type GoalieExpanded = Omit<EAGoalieExpandedRow, 'playerId'>

/** Expanded payload where any field may be missing: archive seasons carry only
 * some of these counts (see `career-season-rows.ts`). */
export type PartialExpanded<T> = { [K in keyof T]: T[K] | null }

export interface BaseDisplayRow {
  playerId: number | null
  gamertag: string
  /** Role GP: skater GP for skater rows, goalie GP for goalie rows. */
  gamesPlayed: number | null
}

/**
 * One member's approved pretend deal as the skater table's CONTRACTS tab reads it (task
 * contracts-a). Built from an approved public deal only: no GM note, no proposal text.
 */
export interface TableContract {
  /** The site name (what the player page heading shows); the CONTRACTS tab shows it. Optional. */
  name?: string
  capHit: number
  capText: string
  /** `entry-level` | `two-way` | `one-way`; orders the TYPE column. */
  contractType: 'entry-level' | 'two-way' | 'one-way'
  typeText: string
  lengthYears: number
  termText: string
  yearsLeft: number
  state: 'active' | 'contract-year' | 'free-agent'
}

/** Every numeric field is nullable so an unavailable value can never be mistaken for 0. */
export interface SkaterDisplayRow extends BaseDisplayRow {
  position: string | null
  goals: number | null
  assists: number | null
  points: number | null
  plusMinus: number | null
  pim: number | null
  shots: number | null
  hits: number | null
  takeaways: number | null
  giveaways: number | null
  faceoffPct: string | null
  passPct: string | null
  shotAttempts: number | null
  toiSeconds: number | null
  expanded: PartialExpanded<SkaterExpanded> | null
  /** Set only on career (All Time) rows — the GP from exactly the TOI-covered
   * source rows, the correct TOI/GP denominator. Undefined for every other
   * source (EA, local, archive), which use `gamesPlayed` directly. */
  toiCoverageGp?: number
  toiCoverage?: CareerCoverage
  /** All Time ALL: the games the `expanded` counts cover (the summed position GP). The Per GP
   * toggle divides those columns by this, not by the career `gamesPlayed`. */
  expandedGp?: number
  /** Position views: games seen at the position vs the season's (tracked games). */
  gpCoverage?: CareerCoverage
  /** Position views: LW / RW from 6s screenshots only (3s has no wing split). */
  wingSplit6sOnly?: boolean
  /** CONTRACTS tab: the member's approved deal; absent or null = no approved deal ("—"). */
  contract?: TableContract | null
}

export interface GoalieDisplayRow extends BaseDisplayRow {
  wins: number | null
  losses: number | null
  otl: number | null
  savePct: string | null
  gaa: string | null
  shutouts: number | null
  totalSaves: number | null
  totalShotsAgainst: number | null
  totalGoalsAgainst: number | null
  toiSeconds: number | null
  /** Set only by the local 6s/3s query: W/L/OTL withheld (player-wide, not goalie-only). */
  recordUnavailable: boolean
  expanded: PartialExpanded<GoalieExpanded> | null
  /** Career-only TOI coverage — see `SkaterDisplayRow.toiCoverageGp`. */
  toiCoverageGp?: number
  toiCoverage?: CareerCoverage
  /** Career-only GAA coverage: GA/GP from exactly the rows with BOTH TOI and
   * GA recorded — the correct GAA numerator/denominator pairing. */
  gaaCoveredGoalsAgainst?: number | null
  gaaCoverageGp?: number
  gaaCoverage?: CareerCoverage
}
