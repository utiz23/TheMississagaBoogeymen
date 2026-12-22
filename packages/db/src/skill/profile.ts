// The profile behind the Overall section of the player page: per player and title, the Overall and
// its rank, the plain stats against the average opponent, the points behind each score, recent form
// and the arrow. Pure rules: the worker stores the result (`skill_profiles`, migration 0098); the page
// only reads it. Spec: docs/superpowers/specs/2026-12-21-overall-player-section-design.md.
import type { Ingredient, Part, PositionGroup, SkillRecipe } from './recipe.js'
import { gameParts, positionGroup, type ReferenceGroup, type SkaterLine } from './parts.js'
import { computeOveralls, type CountedGame, type OverallNumbers } from './overall.js'

export const FORM_GAMES = 20
export const FORM_MIN_GAMES = 40
export const ARROW_GAMES = 10
export const ARROW_MIN_GAMES = 30

export type FormStat =
  | 'goals'
  | 'assists'
  | 'shots'
  | 'takeaways'
  | 'interceptions'
  | 'passesCompleted'
  | 'passPct'
  | 'giveawaysPerPuckMinute'

const FORM_STATS: readonly FormStat[] = [
  'goals',
  'assists',
  'shots',
  'takeaways',
  'interceptions',
  'passesCompleted',
  'passPct',
  'giveawaysPerPuckMinute',
]

/** The display order of the ingredients (jsonb does not keep the order of the recipe's keys). */
const INGREDIENTS: readonly Ingredient[] = [
  'eaOffence',
  'goals',
  'assists',
  'shots',
  'eaDefence',
  'takeaways',
  'interceptions',
  'blockedShots',
  'passesCompleted',
  'passPct',
  'giveawaysPerPuckMinute',
]
const PARTS: readonly Part[] = ['offence', 'defence', 'possession']
const POSITIONS: readonly PositionGroup[] = ['C', 'W', 'D']

export interface ProfileGame extends CountedGame {
  playedAt: Date
  /** The capped steps stored in skill_game_scores.ingredients. */
  ingredients: Record<Ingredient, number>
}

export interface ProfileLine {
  matchId: number
  side: 'us' | 'opp'
  playerId: number | null
  line: SkaterLine
}

export interface PointsRow {
  /** An ingredient, a part (Overall drop-down), or 'other' (the remainder row). */
  key: Ingredient | Part | 'other'
  /** Recipe weight (0.35) or the player's share of a part (0.42); null for 'other'. */
  weight: number | null
  points: number
}

export interface SkillProfileDetail {
  overall: OverallNumbers | null
  rank: number | null
  /** Players with a main Overall in the title ("of 7"). */
  rankedPlayers: number
  positions: { position: PositionGroup; games: number; overall: number | null }[]
  stats: Record<Ingredient, { mine: number | null; average: number | null }>
  /** null under recipe.minGames.main. */
  points: Record<Part | 'overall', PointsRow[]> | null
  form: {
    /** 'YYYY-MM-DD', America/Edmonton. */
    from: string
    to: string
    before: OverallNumbers
    positions: Record<PositionGroup, number>
    season: Record<FormStat, number | null>
    last: Record<FormStat, number | null>
  } | null
  /** Whole-number Overall 10 counted games ago, or null. */
  arrowFrom: number | null
}

export interface PlayerProfile {
  playerId: number
  games: number
  detail: SkillProfileDetail
}

// ─── Small helpers ──────────────────────────────────────────────────────────────

const EDMONTON = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'America/Edmonton',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
})

/** The date in America/Edmonton, 'YYYY-MM-DD' (the worker container runs UTC). */
export function edmontonDate(d: Date): string {
  return EDMONTON.format(d)
}

const round1 = (x: number): number => {
  const r = Math.round(x * 10) / 10
  return r === 0 ? 0 : r // no -0
}

/** A share, or null when the denominator is 0 (never NaN or infinity). */
const ratio = (top: number, bottom: number): number | null => {
  if (bottom === 0) return null
  const r = top / bottom
  return Number.isFinite(r) ? r : null
}

/**
 * The path of the first number that is NaN or infinite inside `value` ('stats.goals.mine'), or null.
 * `JSON.stringify` turns a NaN into null without a sound, so every stored profile is walked first.
 */
export function findNonFinite(value: unknown, path = ''): string | null {
  if (typeof value === 'number') return Number.isFinite(value) ? null : path
  if (value === null || typeof value !== 'object') return null
  const entries: [string, unknown][] = Array.isArray(value)
    ? value.map((v, i) => [String(i), v])
    : Object.entries(value)
  for (const [k, v] of entries) {
    const found = findNonFinite(v, path === '' ? k : `${path}.${k}`)
    if (found !== null) return found
  }
  return null
}

// ─── The points behind a score ──────────────────────────────────────────────────

/**
 * Each game's weight in the points, in the player's order, as the Overall weights it: the position's
 * share of his games, times the game's recency weight over the position's weights plus the pretend
 * games (`overall.ts`: `mainValue` and `average`).
 */
export function pointWeights(positions: readonly PositionGroup[], recipe: SkillRecipe): number[] {
  const n = positions.length
  const w = positions.map((_, i) =>
    recipe.halfWeightGames === null ? 1 : 0.5 ** ((n - 1 - i) / recipe.halfWeightGames),
  )
  const sumW: Record<PositionGroup, number> = { C: 0, W: 0, D: 0 }
  const count: Record<PositionGroup, number> = { C: 0, W: 0, D: 0 }
  positions.forEach((p, i) => {
    sumW[p] += w[i] ?? 0
    count[p]++
  })
  return positions.map((p, i) => ((count[p] / n) * (w[i] ?? 0)) / (sumW[p] + recipe.priorGames))
}

/**
 * Fits the plain rows to `target` (the shown number minus 70). Same sign and |sum| of 2 or more:
 * every row is scaled. Otherwise the rows stay and an 'other' row takes the remainder. Then every
 * row is rounded to 1 decimal.
 */
export function fitPoints(plain: PointsRow[], target: number): PointsRow[] {
  const s = plain.reduce((a, r) => a + r.points, 0)
  if (Math.sign(s) === Math.sign(target) && Math.abs(s) >= 2) {
    return plain.map((r) => ({ ...r, points: round1((r.points * target) / s) }))
  }
  const rows = plain.map((r) => ({ ...r, points: round1(r.points) }))
  const rest = target - rows.reduce((a, r) => a + r.points, 0)
  return [...rows, { key: 'other', weight: null, points: round1(rest) }]
}

/**
 * The plain points of one player's counted games (his order), before the fit: per part one row per
 * ingredient (`perStep × Σ weight_g × recipe weight × step / spread of the part`), and for the
 * Overall one row per part (`perStep × Σ weight_g × overall mix × part`). The part rows add up to the
 * unclamped part minus 70 plus the small comparison-group mean term; the Overall rows add up to the
 * unclamped Overall minus 70.
 */
export function plainPoints(
  mine: readonly Pick<ProfileGame, 'position' | 'ingredients' | Part>[],
  recipe: SkillRecipe,
  reference: ReferenceGroup,
): Record<Part | 'overall', PointsRow[]> {
  const c = pointWeights(
    mine.map((g) => g.position),
    recipe,
  )
  const per = recipe.scale.perStep
  const out = {} as Record<Part | 'overall', PointsRow[]>
  for (const part of PARTS) {
    const weights = recipe.weights[part]
    out[part] = INGREDIENTS.filter((i) => weights[i] !== undefined).map((i) => {
      const weight = weights[i] ?? 0
      let points = 0
      mine.forEach((g, j) => {
        points +=
          (per * (c[j] ?? 0) * weight * g.ingredients[i]) / reference.parts[g.position][part].sd
      })
      return { key: i, weight, points }
    })
  }
  const n = mine.length
  out.overall = PARTS.map((q) => {
    let points = 0
    let share = 0
    mine.forEach((g, j) => {
      const mix = recipe.overallMix[g.position][q]
      points += per * (c[j] ?? 0) * mix * g[q]
      share += mix / n
    })
    return { key: q, weight: share, points }
  })
  return out
}

/** The points behind each shown number: the plain points fitted to the shown number minus 70. */
function pointsOf(
  mine: readonly ProfileGame[],
  shown: OverallNumbers,
  recipe: SkillRecipe,
  reference: ReferenceGroup,
): Record<Part | 'overall', PointsRow[]> {
  const plain = plainPoints(mine, recipe, reference)
  const out = {} as Record<Part | 'overall', PointsRow[]>
  for (const key of [...PARTS, 'overall'] as const) {
    out[key] = fitPoints(plain[key], shown[key] - recipe.scale.centre)
  }
  return out
}

// ─── Plain stats ────────────────────────────────────────────────────────────────

interface Totals {
  lines: number
  toi: number
  goals: number
  assists: number
  shots: number
  takeaways: number
  interceptions: number
  blockedShots: number
  giveaways: number
  passAttempts: number
  passCompletions: number
  possession: number
  ratingOffense: number
  ratingDefense: number
}

function totals(lines: readonly SkaterLine[]): Totals {
  const t: Totals = {
    lines: 0,
    toi: 0,
    goals: 0,
    assists: 0,
    shots: 0,
    takeaways: 0,
    interceptions: 0,
    blockedShots: 0,
    giveaways: 0,
    passAttempts: 0,
    passCompletions: 0,
    possession: 0,
    ratingOffense: 0,
    ratingDefense: 0,
  }
  for (const l of lines) {
    t.lines++
    t.toi += l.toiSeconds ?? 0
    t.goals += l.goals
    t.assists += l.assists
    t.shots += l.shots
    t.takeaways += l.takeaways
    t.interceptions += l.interceptions
    t.blockedShots += l.blockedShots
    t.giveaways += l.giveaways
    t.passAttempts += l.passAttempts
    t.passCompletions += l.passCompletions
    t.possession += l.possession
    t.ratingOffense += l.ratingOffense ?? 0
    t.ratingDefense += l.ratingDefense ?? 0
  }
  return t
}

/**
 * Plain values: counts per 60 = totals over total minutes; pass % = completed / attempts; giveaways
 * per puck minute = giveaways / (possession seconds / 60); EA ratings = average per game. No added
 * passes or seconds. A zero denominator gives null.
 */
function plain(lines: readonly SkaterLine[]): Record<Ingredient, number | null> {
  const t = totals(lines)
  const per60 = (x: number) => ratio(x * 3600, t.toi)
  return {
    eaOffence: ratio(t.ratingOffense, t.lines),
    goals: per60(t.goals),
    assists: per60(t.assists),
    shots: per60(t.shots),
    eaDefence: ratio(t.ratingDefense, t.lines),
    takeaways: per60(t.takeaways),
    interceptions: per60(t.interceptions),
    blockedShots: per60(t.blockedShots),
    passesCompleted: per60(t.passCompletions),
    passPct: ratio(t.passCompletions, t.passAttempts),
    giveawaysPerPuckMinute: ratio(t.giveaways * 60, t.possession),
  }
}

function formStats(lines: readonly SkaterLine[]): Record<FormStat, number | null> {
  const p = plain(lines)
  const out = {} as Record<FormStat, number | null>
  for (const s of FORM_STATS) out[s] = p[s]
  return out
}

/**
 * The average opponent for this player: each position group's plain value, mixed by his share of
 * counted games per position. A position with no value (no opponent lines) is left out and the
 * shares of the others are renormalised; no position at all gives null.
 */
function mixedAverage(
  byPosition: Record<PositionGroup, Record<Ingredient, number | null>>,
  games: Record<PositionGroup, number>,
  i: Ingredient,
): number | null {
  let sum = 0
  let weight = 0
  for (const pos of POSITIONS) {
    const v = byPosition[pos][i]
    const n = games[pos]
    if (v === null || n === 0) continue
    sum += n * v
    weight += n
  }
  return ratio(sum, weight)
}

// ─── The profiles ───────────────────────────────────────────────────────────────

/** His main numbers from his own games (main numbers depend only on his games, not on the draws). */
function mainOf(games: readonly CountedGame[], recipe: SkillRecipe): OverallNumbers | null {
  if (games.length === 0) return null
  const fast = { ...recipe, rank: { ...recipe.rank, draws: 1 } }
  return computeOveralls(games, fast)[0]?.main ?? null
}

/**
 * One profile per player with counted games. `games` are all counted games of the title, all
 * players, oldest first (as `listSkillCountedGames` orders them); `lines` all skater lines of the
 * title, both sides.
 */
export function buildProfiles(input: {
  recipe: SkillRecipe
  reference: ReferenceGroup
  games: readonly ProfileGame[]
  lines: readonly ProfileLine[]
}): PlayerProfile[] {
  const { recipe, reference } = input
  // The same games the Overall uses (computeOveralls leaves out a game whose part is not a number).
  const games = input.games.filter((g) =>
    [g.offence, g.defence, g.possession].every(Number.isFinite),
  )
  const overalls = computeOveralls(games, recipe)
  const rankedPlayers = overalls.filter((o) => o.main !== null).length

  // The opponents' plain values per position group: the lines the rules can score.
  const oppByPosition: Record<PositionGroup, SkaterLine[]> = { C: [], W: [], D: [] }
  const ours = new Map<string, SkaterLine>()
  for (const l of input.lines) {
    if (l.side === 'opp') {
      const pos = positionGroup(l.line.position)
      if (pos !== null && gameParts(l.line, reference, recipe) !== null) {
        oppByPosition[pos].push(l.line)
      }
    } else if (l.playerId !== null) {
      ours.set(`${String(l.matchId)}:${String(l.playerId)}`, l.line)
    }
  }
  const oppPlain: Record<PositionGroup, Record<Ingredient, number | null>> = {
    C: plain(oppByPosition.C),
    W: plain(oppByPosition.W),
    D: plain(oppByPosition.D),
  }

  const byPlayer = new Map<number, ProfileGame[]>()
  for (const g of games) {
    const list = byPlayer.get(g.playerId) ?? []
    list.push(g)
    byPlayer.set(g.playerId, list)
  }
  return overalls.map((o) => {
    const mine = byPlayer.get(o.playerId) ?? []
    const lineOf = (g: ProfileGame) => ours.get(`${String(g.matchId)}:${String(g.playerId)}`)
    const linesOf = (gs: readonly ProfileGame[]) =>
      gs.flatMap((g) => {
        const l = lineOf(g)
        return l === undefined ? [] : [l]
      })

    const count: Record<PositionGroup, number> = { C: 0, W: 0, D: 0 }
    for (const g of mine) count[g.position]++
    const minePlain = plain(linesOf(mine))
    const stats = {} as SkillProfileDetail['stats']
    for (const i of INGREDIENTS) {
      stats[i] = { mine: minePlain[i], average: mixedAverage(oppPlain, count, i) }
    }

    let form: SkillProfileDetail['form'] = null
    const last = mine.slice(-FORM_GAMES)
    const first = last.at(0)
    const end = last.at(-1)
    if (mine.length >= FORM_MIN_GAMES && first !== undefined && end !== undefined) {
      // His Overall saved after the game just before the first of the 20: his earlier games.
      const before = mainOf(mine.slice(0, mine.length - FORM_GAMES), recipe)
      if (before !== null) {
        const positions: Record<PositionGroup, number> = { C: 0, W: 0, D: 0 }
        for (const g of last) positions[g.position]++
        form = {
          from: edmontonDate(first.playedAt),
          to: edmontonDate(end.playedAt),
          before,
          positions,
          season: formStats(linesOf(mine)),
          last: formStats(linesOf(last)),
        }
      }
    }

    let arrowFrom: number | null = null
    if (mine.length >= ARROW_MIN_GAMES) {
      const then = mainOf(mine.slice(0, mine.length - ARROW_GAMES), recipe)
      arrowFrom = then === null ? null : Math.round(then.overall)
    }

    const detail: SkillProfileDetail = {
      overall: o.main,
      rank: o.rank,
      rankedPlayers,
      positions: o.positions.map((p) => ({
        position: p.position,
        games: p.games,
        overall: p.numbers?.overall ?? null,
      })),
      stats,
      points: o.main === null ? null : pointsOf(mine, o.main, recipe, reference),
      form,
      arrowFrom,
    }
    return { playerId: o.playerId, games: o.games, detail }
  })
}
