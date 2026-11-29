/**
 * The size rule for pretend contracts (task contracts-v2). Pure and fun, not exact. The one hard
 * rule: the "why" is built from the very numbers the rule used.
 *
 * NHL cap 2026-27 (operator answer 1a): league minimum $850,000; maximum single cap hit
 * $20,800,000 (20% of the $104,000,000 cap); entry-level deals up to $1,000,000, always two-way.
 *
 * A VALUE from 0 to 1 comes from the player's whole known history over all titles. Newer titles
 * count more (each title back counts 0.8 of the next one). Then the value sets the cap hit and
 * the length:
 *   skater: points per game (weighted over all titles) and games played
 *   goalie: save percentage, win rate (where known) and games played
 * The cap hit scales to NHL reality: the club's best about $13M to $16M, solid regulars $3M to
 * $9M, depth $850K to $2M.
 */

import { formatCapHit } from './format.ts'
import type { PositionGroup, TitleLine } from './history.ts'

export const CAP_LIMIT = 104_000_000
export const MIN_CAP_HIT = 850_000
export const MAX_CAP_HIT = 20_800_000
export const ELC_MAX_CAP_HIT = 1_000_000
export const CAP_STEP = 25_000
/** The best skater of the club lands near this; the curve stays under MAX_CAP_HIT. */
export const STAR_CAP_HIT = 18_000_000
/** Goalies top out lower, as in the NHL (about $10M). */
export const GOALIE_STAR_CAP_HIT = 10_500_000
export const CURVE_POWER = 2.2

export const ELC_SEASONS = 3
export const MIN_SEASONS = 1
export const MAX_SEASONS = 7

/** Nobody is a perfect 1: the value tops out here, so the club's best land at about $13M to $14.5M. */
export const MAX_VALUE = 0.9

/** Weight of one title back from the newest title in the history. */
export const RECENCY = 0.8

export type Role = 'skater' | 'goalie'

/**
 * Points per game that count as "no value" (lo) and "full value" (hi), per position group. A
 * defenceman scores fewer points than a forward, so he is judged against defencemen: the club's
 * long-career defencemen (about 2 points per game) rate like its star forwards (about 2.4).
 */
export const PPG_SCALE: Readonly<Record<PositionGroup, { lo: number; hi: number }>> = {
  F: { lo: 1.2, hi: 2.5 },
  D: { lo: 0.8, hi: 2.1 },
}

/** AI goalies are not teammates: their deals stay in this band, sized by their goalie stats inside it. */
export const AI_GOALIE_CAP_MIN = 2_000_000
export const AI_GOALIE_CAP_MAX = 3_000_000

const clamp = (n: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, n))

/** Goalie when more of the player's games were in goal than on the skater side. */
export function playerRole(lines: readonly TitleLine[]): Role {
  const sk = lines.reduce((s, l) => s + l.skaterGp, 0)
  const gl = lines.reduce((s, l) => s + l.goalieGp, 0)
  return gl > sk ? 'goalie' : 'skater'
}

/** What the value was made from (also the words of the "why"). */
export interface ValueFacts {
  role: Role
  /** Skaters: the position group the points per game were judged against. */
  group: PositionGroup
  /** Newer titles count more: games after the recency weight. */
  weightedGames: number
  /** Skater: weighted points per game. */
  ppg: number | null
  /** Goalie: weighted save percentage, 0 to 100. */
  savePct: number | null
  /** Goalie: weighted win rate, 0 to 1, or null when no title has wins. */
  winRate: number | null
  /** Raw games of the role over all the titles used. */
  games: number
  titles: number
  /** Skater: points-per-game score (0 to 1) on the group's scale. Goalie: save % and wins score. */
  quality: number
  /** How much the sample counts, 0.35 (no games) to 1 (800 or more weighted skater games, 150 goalie). */
  sample: number
  /** True when the raw value was cut down to MAX_VALUE. */
  capped: boolean
  value: number
}

export const NO_HISTORY: ValueFacts = {
  role: 'skater',
  group: 'F',
  weightedGames: 0,
  ppg: null,
  savePct: null,
  winRate: null,
  games: 0,
  titles: 0,
  quality: 0,
  sample: 0.35,
  capped: false,
  value: 0,
}

/** The value of a history (a line per title). No lines: value 0 (a rookie). */
export function valueOf(lines: readonly TitleLine[], group: PositionGroup = 'F'): ValueFacts {
  if (lines.length === 0) return NO_HISTORY
  const role = playerRole(lines)
  const newest = Math.max(...lines.map((l) => l.titleOrder))
  const weight = (l: TitleLine) => RECENCY ** (newest - l.titleOrder)
  if (role === 'skater') {
    const used = lines.filter((l) => l.skaterGp > 0)
    const wGames = used.reduce((s, l) => s + weight(l) * l.skaterGp, 0)
    const wPoints = used.reduce((s, l) => s + weight(l) * l.points, 0)
    const ppg = wGames > 0 ? wPoints / wGames : 0
    const { lo, hi } = PPG_SCALE[group]
    const q = clamp((ppg - lo) / (hi - lo), 0, 1)
    // A small sample counts for less: 6 games weigh about 0.4, 800 or more games weigh 1.
    const c = Math.sqrt(clamp(wGames / 800, 0, 1))
    return {
      role,
      group,
      weightedGames: wGames,
      ppg,
      savePct: null,
      winRate: null,
      games: used.reduce((s, l) => s + l.skaterGp, 0),
      titles: used.length,
      quality: q,
      sample: 0.35 + 0.65 * c,
      capped: q * (0.35 + 0.65 * c) > MAX_VALUE,
      value: Math.min(MAX_VALUE, q * (0.35 + 0.65 * c)),
    }
  }
  const used = lines.filter((l) => l.goalieGp > 0)
  const wGames = used.reduce((s, l) => s + weight(l) * l.goalieGp, 0)
  const withSv = used.filter((l) => l.savePct !== null)
  const wSv = withSv.reduce((s, l) => s + weight(l) * l.goalieGp, 0)
  const savePct =
    wSv > 0 ? withSv.reduce((s, l) => s + weight(l) * l.goalieGp * (l.savePct ?? 0), 0) / wSv : null
  const withWins = used.filter((l) => l.goalieWins !== null)
  const wWin = withWins.reduce((s, l) => s + weight(l) * l.goalieGp, 0)
  const winRate =
    wWin > 0 ? withWins.reduce((s, l) => s + weight(l) * (l.goalieWins ?? 0), 0) / wWin : null
  const qSv = savePct === null ? 0 : clamp((savePct - 65) / 16, 0, 1)
  const qWin = winRate === null ? qSv : clamp((winRate - 0.3) / 0.4, 0, 1)
  const c = Math.sqrt(clamp(wGames / 150, 0, 1))
  const quality = 0.7 * qSv + 0.3 * qWin
  return {
    role,
    group,
    weightedGames: wGames,
    ppg: null,
    savePct,
    winRate,
    games: used.reduce((s, l) => s + l.goalieGp, 0),
    titles: used.length,
    quality,
    sample: 0.35 + 0.65 * c,
    capped: quality * (0.35 + 0.65 * c) > MAX_VALUE,
    value: Math.min(MAX_VALUE, quality * (0.35 + 0.65 * c)),
  }
}

/** Cap hit for a value, in $25K steps, never below the minimum or above the maximum. */
export function capForValue(value: number, role: Role = 'skater', aiGoalie = false): number {
  const v = clamp(value, 0, 1)
  if (aiGoalie) {
    const raw = AI_GOALIE_CAP_MIN + (AI_GOALIE_CAP_MAX - AI_GOALIE_CAP_MIN) * v ** CURVE_POWER
    return clamp(Math.round(raw / CAP_STEP) * CAP_STEP, AI_GOALIE_CAP_MIN, AI_GOALIE_CAP_MAX)
  }
  const star = role === 'goalie' ? GOALIE_STAR_CAP_HIT : STAR_CAP_HIT
  const raw = MIN_CAP_HIT + (star - MIN_CAP_HIT) * v ** CURVE_POWER
  const stepped = Math.round(raw / CAP_STEP) * CAP_STEP
  return clamp(stepped, MIN_CAP_HIT, MAX_CAP_HIT)
}

/** Length in seasons for a value: 1 for depth, up to 7 for a star. */
export function seasonsForValue(value: number): number {
  return clamp(Math.round(1 + 6 * clamp(value, 0, 1)), MIN_SEASONS, MAX_SEASONS)
}

/** Depth players (low value) sign two-way deals; the rest sign one-way deals. */
export const TWO_WAY_BELOW = 0.22

export function standardType(value: number): 'two-way' | 'one-way' {
  return value < TWO_WAY_BELOW ? 'two-way' : 'one-way'
}

/** Entry-level cap hit: $850K plus $25K per sixth of the player's first-title value (at most $1M). */
export function entryCap(firstTitleValue: number): number {
  const steps = Math.floor(clamp(firstTitleValue, 0, 1) * 6)
  return Math.min(ELC_MAX_CAP_HIT, MIN_CAP_HIT + steps * CAP_STEP)
}

const n1 = (x: number) => x.toFixed(2)

/** The reason, in words, for a standard deal. Every number in it is a number the rule used. */
export function whyStandard(f: ValueFacts, capHit: number, seasons: number, scope: string): string {
  const base =
    f.role === 'skater'
      ? `${n1(f.ppg ?? 0)} points per game over ${String(f.games)} skater games (judged as a ${f.group === 'D' ? 'defenceman' : 'forward'})`
      : `${f.savePct === null ? 'no save %' : `${n1(f.savePct)}% saves`}${
          f.winRate === null ? '' : `, ${String(Math.round(f.winRate * 100))}% wins`
        } over ${String(f.games)} goalie games`
  return (
    `${scope}: ${base} in ${String(f.titles)} ${f.titles === 1 ? 'title' : 'titles'} ` +
    `(newer titles count more), value ${n1(f.value)} of 1, so ${formatCapHit(capHit)} for ` +
    `${String(seasons)} ${seasons === 1 ? 'season' : 'seasons'}.`
  )
}

export function whyEntry(
  firstTitleValue: number,
  capHit: number,
  seasons: number,
  extra: string,
): string {
  return (
    `Entry-level deal (two-way): value ${n1(firstTitleValue)} of 1 in his first title, so ` +
    `${formatCapHit(capHit)} (the range is ${formatCapHit(MIN_CAP_HIT)} to ` +
    `${formatCapHit(ELC_MAX_CAP_HIT)}) for ${String(seasons)} ${seasons === 1 ? 'season' : 'seasons'}` +
    `${extra === '' ? '' : `; ${extra}`}.`
  )
}
