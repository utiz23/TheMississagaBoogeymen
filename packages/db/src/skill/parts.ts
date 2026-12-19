// Part scores (offence, defence, possession) and the new game score. Pure rules.
//
// Each ingredient of a skater's game is turned into "steps above or below the average opponent in
// his position" (capped), the steps are mixed into a part, and the part is put on the same spread
// again, so the three parts have equal size. The comparison group is opponent lines only.
import type { Ingredient, Part, PositionGroup, SkillRecipe } from './recipe.js'
import { todaySkaterScore, type SkaterScoreInput } from './today-score.js'

const POSITIONS: readonly PositionGroup[] = ['C', 'W', 'D']
const PARTS: readonly Part[] = ['offence', 'defence', 'possession']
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

export interface SkaterLine extends SkaterScoreInput {
  position: string | null
  toiSeconds: number | null
  passAttempts: number
  passCompletions: number
  /** Seconds with the puck. */
  possession: number
  ratingOffense: number | null
  ratingDefense: number | null
  won: boolean
}

export interface Spread {
  mean: number
  sd: number
  n: number
}

export interface ReferenceGroup {
  ingredients: Record<PositionGroup, Record<Ingredient, Spread>>
  /** Raw parts, before the second standardising. */
  parts: Record<PositionGroup, Record<Part, Spread>>
  /** Today's score, all counted skaters, both teams. */
  today: Spread
  /** The game score mix of the parts, same lines. */
  partsMix: Spread
  /** The blend, before it is put back on today's size. */
  blend: Spread
}

export interface GameParts {
  position: PositionGroup
  /** Steps above or below the average opponent, already capped. */
  ingredients: Record<Ingredient, number>
  offence: number
  defence: number
  possession: number
}

type Base = Pick<ReferenceGroup, 'ingredients' | 'parts'>

export function positionGroup(position: string | null): PositionGroup | null {
  switch (position) {
    case 'center':
      return 'C'
    case 'leftWing':
    case 'rightWing':
      return 'W'
    case 'defenseMen':
      return 'D'
    default:
      return null
  }
}

function spread(xs: readonly number[]): Spread {
  const n = xs.length
  const mean = xs.reduce((a, b) => a + b, 0) / n
  const sd = Math.sqrt(xs.reduce((a, b) => a + (b - mean) ** 2, 0) / (n - 1))
  return { mean, sd, n }
}

/** The raw ingredient values of one line, or null when the line cannot be scored. */
function rawIngredients(
  line: SkaterLine,
  recipe: SkillRecipe,
): { position: PositionGroup; values: Record<Ingredient, number> } | null {
  const position = positionGroup(line.position)
  const { toiSeconds, ratingOffense, ratingDefense } = line
  if (position === null || toiSeconds === null || toiSeconds < recipe.minToiSeconds) return null
  if (ratingOffense === null || ratingDefense === null) return null
  const per60 = 3600 / toiSeconds
  const values: Record<Ingredient, number> = {
    eaOffence: ratingOffense,
    goals: line.goals * per60,
    assists: line.assists * per60,
    shots: line.shots * per60,
    eaDefence: ratingDefense,
    takeaways: line.takeaways * per60,
    interceptions: line.interceptions * per60,
    blockedShots: line.blockedShots * per60,
    passesCompleted: line.passCompletions * per60,
    passPct:
      (line.passCompletions + recipe.passPct.addCompleted) /
      (line.passAttempts + recipe.passPct.addAttempts),
    giveawaysPerPuckMinute:
      (line.giveaways + recipe.giveaways.add) /
      ((line.possession + recipe.giveaways.addPossessionSeconds) / 60),
  }
  if (!INGREDIENTS.every((i) => Number.isFinite(values[i]))) return null
  return { position, values }
}

/** The ingredients as capped steps from the opponents' average. */
function steps(
  values: Record<Ingredient, number>,
  position: PositionGroup,
  base: Pick<ReferenceGroup, 'ingredients'>,
  recipe: SkillRecipe,
): Record<Ingredient, number> {
  const out = {} as Record<Ingredient, number>
  for (const i of INGREDIENTS) {
    const s = base.ingredients[position][i]
    out[i] = Math.max(-recipe.cap, Math.min(recipe.cap, (values[i] - s.mean) / s.sd))
  }
  return out
}

function rawParts(z: Record<Ingredient, number>, recipe: SkillRecipe): Record<Part, number> {
  const out = {} as Record<Part, number>
  for (const part of PARTS) {
    out[part] = Object.entries(recipe.weights[part]).reduce(
      (sum, [ingredient, weight]) => sum + weight * z[ingredient as Ingredient],
      0,
    )
  }
  return out
}

function partsOf(line: SkaterLine, base: Base, recipe: SkillRecipe): GameParts | null {
  const raw = rawIngredients(line, recipe)
  if (raw === null) return null
  const z = steps(raw.values, raw.position, base, recipe)
  const r = rawParts(z, recipe)
  const s = base.parts[raw.position]
  const result: GameParts = {
    position: raw.position,
    ingredients: z,
    offence: (r.offence - s.offence.mean) / s.offence.sd,
    defence: (r.defence - s.defence.mean) / s.defence.sd,
    possession: (r.possession - s.possession.mean) / s.possession.sd,
  }
  return PARTS.every((p) => Number.isFinite(result[p])) ? result : null
}

function mustSpread(xs: readonly number[], what: string): Spread {
  const s = spread(xs)
  if (!Number.isFinite(s.mean) || !Number.isFinite(s.sd) || s.sd <= 0) {
    throw new Error(`reference: no spread in ${what}`)
  }
  return s
}

/**
 * The comparison group of one title. `opponents` are the other team's lines, `both` the lines of
 * both teams (used only to keep today's size). Throws when a position has too few opponent lines
 * or any spread is 0 or not finite.
 */
export function buildReference(
  opponents: readonly SkaterLine[],
  both: readonly SkaterLine[],
  recipe: SkillRecipe,
): ReferenceGroup {
  const counted = opponents.flatMap((l) => {
    const raw = rawIngredients(l, recipe)
    return raw === null ? [] : [raw]
  })
  const ingredients = {} as Base['ingredients']
  for (const pos of POSITIONS) {
    const mine = counted.filter((c) => c.position === pos)
    if (mine.length < recipe.minReferenceLines) {
      throw new Error(
        `reference: ${String(mine.length)} ${pos} lines, need ${String(recipe.minReferenceLines)}`,
      )
    }
    ingredients[pos] = {} as Record<Ingredient, Spread>
    for (const i of INGREDIENTS) {
      ingredients[pos][i] = mustSpread(
        mine.map((c) => c.values[i]),
        `${i} for ${pos}`,
      )
    }
  }
  const parts = {} as Base['parts']
  for (const pos of POSITIONS) {
    const mine = counted
      .filter((c) => c.position === pos)
      .map((c) => rawParts(steps(c.values, pos, { ingredients }, recipe), recipe))
    parts[pos] = {} as Record<Part, Spread>
    for (const part of PARTS) {
      parts[pos][part] = mustSpread(
        mine.map((m) => m[part]),
        `${part} for ${pos}`,
      )
    }
  }
  const base: Base = { ingredients, parts }

  const scored = both.flatMap((l) => {
    const p = partsOf(l, base, recipe)
    return p === null ? [] : [{ today: todaySkaterScore(l, l.won), mix: mixOf(p, recipe) }]
  })
  const today = mustSpread(
    scored.map((s) => s.today),
    'the game score',
  )
  const partsMix = mustSpread(
    scored.map((s) => s.mix),
    'the parts mix',
  )
  const blend = mustSpread(
    scored.map((s) => blendOf(s.today, s.mix, today, partsMix, recipe)),
    'the blend',
  )
  return { ingredients, parts, today, partsMix, blend }
}

function mixOf(p: GameParts, recipe: SkillRecipe): number {
  const m = recipe.gameScoreMix[p.position]
  return m.offence * p.offence + m.defence * p.defence + m.possession * p.possession
}

function blendOf(
  today: number,
  mix: number,
  todaySpread: Spread,
  partsMix: Spread,
  recipe: SkillRecipe,
): number {
  const t = (today - todaySpread.mean) / todaySpread.sd
  const p = mix / partsMix.sd
  return recipe.gameScorePartsShare * p + (1 - recipe.gameScorePartsShare) * t
}

/** The three part scores of one line, or null when the line cannot be scored. */
export function gameParts(
  line: SkaterLine,
  ref: ReferenceGroup,
  recipe: SkillRecipe,
): GameParts | null {
  return partsOf(line, ref, recipe)
}

/** Today's formula for the night's production, corrected by the parts, on today's size. */
export function newGameScore(
  line: SkaterLine,
  parts: GameParts,
  ref: ReferenceGroup,
  recipe: SkillRecipe,
): number {
  const b = blendOf(
    todaySkaterScore(line, line.won),
    mixOf(parts, recipe),
    ref.today,
    ref.partsMix,
    recipe,
  )
  return ref.today.mean + (ref.today.sd * (b - ref.blend.mean)) / ref.blend.sd
}
