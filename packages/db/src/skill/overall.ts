// The Overall: part scores of many games, per position, slow and careful, with shared ranks.
// Pure rules: the same games in always give the same numbers and the same ranks.
import type { Part, PositionGroup, SkillRecipe } from './recipe.js'

export interface CountedGame {
  playerId: number
  matchId: number
  position: PositionGroup
  offence: number
  defence: number
  possession: number
}

/** On the 40-99 scale, 2 decimals. */
export interface OverallNumbers {
  overall: number
  offence: number
  defence: number
  possession: number
}

export interface PlayerOverall {
  playerId: number
  games: number
  /** null under `minGames.main`. */
  main: OverallNumbers | null
  /** Shared ranks: 1, 1, 3. null when there is no main number. */
  rank: number | null
  positions: { position: PositionGroup; games: number; numbers: OverallNumbers | null }[]
}

type Metric = 'overall' | Part
const METRICS: readonly Metric[] = ['overall', 'offence', 'defence', 'possession']
const POSITIONS: readonly PositionGroup[] = ['C', 'W', 'D']

interface Weighted {
  w: number
  /** The value of each metric in this game. */
  x: Record<Metric, number>
}

/** A small seeded generator (mulberry32). */
function seeded(seed: number): () => number {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

/** Weighted sum over the weights plus the pretend games. */
function average(games: readonly Weighted[], metric: Metric, recipe: SkillRecipe): number {
  let sw = 0
  let swx = 0
  for (const g of games) {
    sw += g.w
    swx += g.w * g.x[metric]
  }
  return swx / (sw + recipe.priorGames)
}

function shown(value: number, recipe: SkillRecipe): number {
  const { centre, perStep, min, max } = recipe.scale
  return Math.round(Math.max(min, Math.min(max, centre + perStep * value)) * 100) / 100
}

function numbers(value: Record<Metric, number>, recipe: SkillRecipe): OverallNumbers {
  return {
    overall: shown(value.overall, recipe),
    offence: shown(value.offence, recipe),
    defence: shown(value.defence, recipe),
    possession: shown(value.possession, recipe),
  }
}

interface Prepared {
  playerId: number
  byPosition: Record<PositionGroup, Weighted[]>
  games: number
}

function prepare(games: readonly CountedGame[], recipe: SkillRecipe): Prepared[] {
  const byPlayer = new Map<number, CountedGame[]>()
  for (const g of games) {
    if (![g.offence, g.defence, g.possession].every(Number.isFinite)) continue
    const list = byPlayer.get(g.playerId) ?? []
    list.push(g)
    byPlayer.set(g.playerId, list)
  }
  return [...byPlayer].map(([playerId, list]) => {
    const byPosition: Record<PositionGroup, Weighted[]> = { C: [], W: [], D: [] }
    list.forEach((g, i) => {
      const ago = list.length - 1 - i
      const w = recipe.halfWeightGames === null ? 1 : 0.5 ** (ago / recipe.halfWeightGames)
      const m = recipe.overallMix[g.position]
      const overall = m.offence * g.offence + m.defence * g.defence + m.possession * g.possession
      byPosition[g.position].push({
        w,
        x: { overall, offence: g.offence, defence: g.defence, possession: g.possession },
      })
    })
    return { playerId, byPosition, games: list.length }
  })
}

/** The main value of one metric: the position values weighted by the plain game counts. */
function mainValue(
  byPosition: Record<PositionGroup, Weighted[]>,
  metric: Metric,
  recipe: SkillRecipe,
) {
  let sum = 0
  let n = 0
  for (const pos of POSITIONS) {
    const g = byPosition[pos]
    sum += g.length * (g.length === 0 ? 0 : average(g, metric, recipe))
    n += g.length
  }
  return sum / n
}

/** Each ranked player's main value, re-drawn `rank.draws` times from his own games. */
function draws(p: Prepared, recipe: SkillRecipe): Float64Array {
  const rand = seeded((recipe.rank.seed ^ Math.imul(p.playerId, 0x9e3779b1)) >>> 0)
  const out = new Float64Array(recipe.rank.draws)
  for (let d = 0; d < out.length; d++) {
    let total = 0
    for (const pos of POSITIONS) {
      const g = p.byPosition[pos]
      if (g.length === 0) continue
      const redrawn = g.map(() => g[Math.floor(rand() * g.length)] as Weighted)
      total += g.length * average(redrawn, 'overall', recipe)
    }
    out[d] = total / p.games
  }
  return out
}

/** `games` is oldest first. Sorted by main Overall; players without one last, by playerId. */
export function computeOveralls(
  games: readonly CountedGame[],
  recipe: SkillRecipe,
): PlayerOverall[] {
  const rows = prepare(games, recipe).map((p) => {
    const ranked = p.games >= recipe.minGames.main
    const value = ranked
      ? ({
          overall: mainValue(p.byPosition, 'overall', recipe),
          offence: mainValue(p.byPosition, 'offence', recipe),
          defence: mainValue(p.byPosition, 'defence', recipe),
          possession: mainValue(p.byPosition, 'possession', recipe),
        } satisfies Record<Metric, number>)
      : null
    const positions = POSITIONS.filter((pos) => p.byPosition[pos].length > 0).map((pos) => {
      const g = p.byPosition[pos]
      const enough = g.length >= recipe.minGames.position
      const v = {} as Record<Metric, number>
      for (const m of METRICS) v[m] = average(g, m, recipe)
      return { position: pos, games: g.length, numbers: enough ? numbers(v, recipe) : null }
    })
    return { p, value, positions }
  })

  const ranked = rows
    .filter((r) => r.value !== null)
    .sort(
      (a, b) => (b.value?.overall ?? 0) - (a.value?.overall ?? 0) || a.p.playerId - b.p.playerId,
    )
  const rankOf = new Map<number, number>()
  let top: Float64Array | null = null
  let topRank = 0
  ranked.forEach((r, i) => {
    const mine = draws(r.p, recipe)
    if (top !== null) {
      let below = 0
      for (let d = 0; d < mine.length; d++) if ((mine[d] as number) < (top[d] as number)) below++
      if (below / mine.length < recipe.rank.sure) {
        rankOf.set(r.p.playerId, topRank)
        return
      }
    }
    top = mine
    topRank = i + 1
    rankOf.set(r.p.playerId, topRank)
  })

  const rest = rows.filter((r) => r.value === null).sort((a, b) => a.p.playerId - b.p.playerId)
  return [...ranked, ...rest].map((r) => ({
    playerId: r.p.playerId,
    games: r.p.games,
    main: r.value === null ? null : numbers(r.value, recipe),
    rank: rankOf.get(r.p.playerId) ?? null,
    positions: r.positions,
  }))
}
