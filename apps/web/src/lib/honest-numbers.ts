/**
 * Honest numbers: one set of rules for a record made from a small number of games, so a short
 * hot streak does not look like a great line. Spec:
 * `docs/planning/2026-12-05-chemistry-brainstorm.md`, "How to stop small samples from lying".
 *
 * The rules:
 *  1. Always show the games.
 *  2. Counted games = wins + losses + OTL. A DNF game is shown, but it is not in a divisor.
 *  3. Fewer than `HONEST_MIN_RATE_GAMES` counted games: the record only, no rate.
 *     Fewer than `HONEST_MIN_RANK_GAMES`: never in a ranked "best" or "worst" list.
 *  4. A shown rate is pulled toward the team's rate: `HONEST_SHRINK_K` make-believe games at the
 *     team's average are added before the division.
 *  5. When the 95% range of the win rate includes the team's rate, the result is "too close to
 *     call".
 *  6. Lead with the goal difference a game (pulled the same way). The win rate is second.
 *
 * Used by the Lines tab of the chemistry section. The older chemistry tabs do not use it yet.
 * Pure: no imports, no React, no database.
 */

/** Counted games needed before a rate is shown. A guess that fits the club's data. */
export const HONEST_MIN_RATE_GAMES = 10

/** Counted games needed before a row can be in a ranked list. A guess. */
export const HONEST_MIN_RANK_GAMES = 20

/** Make-believe games at the team's average that each rate gets. A guess. */
export const HONEST_SHRINK_K = 25

/** The z value of a 95% range. */
const Z_95 = 1.96

/**
 * A record. The goals are the goals of the counted games only (no DNF game), so they share the
 * divisor of the win rate.
 */
export interface HonestRecord {
  wins: number
  losses: number
  otl: number
  dnf: number
  goalsFor: number
  goalsAgainst: number
}

/** The team's own rates in the same games: what each row is compared with. */
export interface HonestBaseline {
  /** Team counted games. */
  counted: number
  /** Team wins / counted games, 0 to 1. Null when the team has no counted game. */
  winRate: number | null
  /** Team goal difference a counted game. Null when the team has no counted game. */
  goalDiffPerGame: number | null
}

/** How a row compares with the team's win rate. */
export type HonestVerdict = 'above' | 'below' | 'too-close'

export interface HonestNumbers {
  /** All games: counted games + DNF games. Always shown. */
  games: number
  /** wins + losses + otl. The divisor of each rate. */
  counted: number
  dnf: number
  /** Plain goals for a counted game (not pulled). Null with no counted game. */
  goalsForPerGame: number | null
  /** Plain goals against a counted game (not pulled). Null with no counted game. */
  goalsAgainstPerGame: number | null
  /** True at `HONEST_MIN_RATE_GAMES` counted games or more, when the team has a baseline. */
  showRates: boolean
  /** True at `HONEST_MIN_RANK_GAMES` counted games or more, when the team has a baseline. */
  rankable: boolean
  /** Goal difference a game, pulled toward the team's. The lead number. Null: not shown. */
  goalDiffPerGame: number | null
  /** Win rate 0 to 1, pulled toward the team's. Null: not shown. */
  winRate: number | null
  /** The 95% range of the plain win rate, 0 to 1. Null: not shown. */
  winRateRange: [number, number] | null
  /** Null when no rate is shown. */
  verdict: HonestVerdict | null
}

/** Counted games: a DNF game is not one. */
export function countedGames(record: Pick<HonestRecord, 'wins' | 'losses' | 'otl'>): number {
  return record.wins + record.losses + record.otl
}

/** The baseline of a team record. */
export function honestBaseline(team: HonestRecord): HonestBaseline {
  const counted = countedGames(team)
  if (counted <= 0) return { counted: 0, winRate: null, goalDiffPerGame: null }
  return {
    counted,
    winRate: team.wins / counted,
    goalDiffPerGame: (team.goalsFor - team.goalsAgainst) / counted,
  }
}

/**
 * A rate pulled toward the team's rate: `(total + k * teamRate) / (counted + k)`.
 * `total` is the sum over the counted games (wins, or goal difference).
 */
export function shrunkRate(
  total: number,
  counted: number,
  teamRate: number,
  k: number = HONEST_SHRINK_K,
): number {
  return (total + k * teamRate) / (counted + k)
}

/**
 * The 95% range of a win rate (Wilson score range). It stays inside 0 to 1 and does not shrink
 * to nothing for a perfect record, which the plain "rate +/- error" range does.
 */
export function winRateRange(wins: number, counted: number): [number, number] | null {
  if (counted <= 0) return null
  const p = wins / counted
  const z2 = Z_95 * Z_95
  const denom = 1 + z2 / counted
  const centre = (p + z2 / (2 * counted)) / denom
  const half = (Z_95 * Math.sqrt((p * (1 - p)) / counted + z2 / (4 * counted * counted))) / denom
  return [Math.max(0, centre - half), Math.min(1, centre + half)]
}

/** The honest numbers of one record, against the team's baseline. */
export function honestNumbers(record: HonestRecord, team: HonestBaseline): HonestNumbers {
  const counted = countedGames(record)
  const hasBaseline = team.winRate !== null && team.goalDiffPerGame !== null
  const showRates = hasBaseline && counted >= HONEST_MIN_RATE_GAMES
  const base = {
    games: counted + record.dnf,
    counted,
    dnf: record.dnf,
    goalsForPerGame: counted > 0 ? record.goalsFor / counted : null,
    goalsAgainstPerGame: counted > 0 ? record.goalsAgainst / counted : null,
    showRates,
    rankable: hasBaseline && counted >= HONEST_MIN_RANK_GAMES,
  }
  if (!showRates || team.winRate === null || team.goalDiffPerGame === null) {
    return { ...base, goalDiffPerGame: null, winRate: null, winRateRange: null, verdict: null }
  }
  const range = winRateRange(record.wins, counted)
  let verdict: HonestVerdict = 'too-close'
  if (range !== null && range[0] > team.winRate) verdict = 'above'
  else if (range !== null && range[1] < team.winRate) verdict = 'below'
  return {
    ...base,
    goalDiffPerGame: shrunkRate(
      record.goalsFor - record.goalsAgainst,
      counted,
      team.goalDiffPerGame,
    ),
    winRate: shrunkRate(record.wins, counted, team.winRate),
    winRateRange: range,
    verdict,
  }
}

/**
 * A ranked "best" list: only rows with `HONEST_MIN_RANK_GAMES` counted games or more, best goal
 * difference a game first, then the win rate, then the most games.
 */
export function rankBest<T>(rows: readonly { item: T; numbers: HonestNumbers }[]): T[] {
  return rows
    .filter((r) => r.numbers.rankable && r.numbers.goalDiffPerGame !== null)
    .slice()
    .sort(
      (a, b) =>
        (b.numbers.goalDiffPerGame ?? 0) - (a.numbers.goalDiffPerGame ?? 0) ||
        (b.numbers.winRate ?? 0) - (a.numbers.winRate ?? 0) ||
        b.numbers.counted - a.numbers.counted,
    )
    .map((r) => r.item)
}

/** "Too close to call" and its two other states. */
export function honestVerdictLabel(verdict: HonestVerdict): string {
  if (verdict === 'above') return 'Above the team'
  if (verdict === 'below') return 'Below the team'
  return 'Too close to call'
}

/** A rate of 0 to 1 as a percent: 0.627 gives "63%"; with `digits` 1, "62.7%". */
export function formatRatePct(rate: number, digits = 0): string {
  return `${(rate * 100).toFixed(digits)}%`
}

/** A number a game with its sign: 0.412 gives "+0.41", -0.2 gives "-0.20", 0 gives "0.00". */
export function formatSignedPerGame(value: number): string {
  const text = Math.abs(value).toFixed(2)
  if (text === '0.00') return text
  return `${value > 0 ? '+' : '-'}${text}`
}
