// The numbers on the "How the Overall works" page, read from the recipe so the text cannot drift
// from the code. Pure: no database.
import type { Ingredient, Part, PositionGroup, SkillRecipe } from '@eanhl/db/skill'

/** A weight as a whole percent: 0.35 → "35%", -0.35 → "35%" (the sign is said in words). */
export function percent(weight: number): string {
  return `${String(Math.round(Math.abs(weight) * 100))}%`
}

/** The ingredient names on this page (the same words as the player page). */
export const INGREDIENT_NAMES: Record<Ingredient, string> = {
  eaOffence: 'EA’s offence rating',
  goals: 'Goals',
  assists: 'Assists',
  shots: 'Shots',
  eaDefence: 'EA’s defence rating',
  takeaways: 'Takeaways',
  interceptions: 'Interceptions',
  blockedShots: 'Blocked shots',
  passesCompleted: 'Completed passes',
  passPct: 'Pass %',
  giveawaysPerPuckMinute: 'Giveaways per puck minute',
}

export const PART_NAMES: Record<Part, string> = {
  offence: 'Offence',
  defence: 'Defence',
  possession: 'Possession',
}

/** Players, not places: "Defence" is a part on this page. */
export const POSITION_NAMES: Record<PositionGroup, string> = {
  C: 'Centres',
  W: 'Wingers',
  D: 'Defencemen',
}

const PARTS: readonly Part[] = ['offence', 'defence', 'possession']
const POSITIONS: readonly PositionGroup[] = ['C', 'W', 'D']

export interface WeightRow {
  name: string
  weight: string
  /** True when more of it lowers the part (giveaways). */
  against: boolean
}

/** The ingredients of one part with their weights, in the recipe's order. */
export function partWeights(recipe: SkillRecipe, part: Part): WeightRow[] {
  return Object.entries(recipe.weights[part]).map(([ingredient, weight]) => ({
    name: INGREDIENT_NAMES[ingredient as Ingredient],
    weight: percent(weight),
    against: weight < 0,
  }))
}

/** The Overall mix of each position: Offence, Defence and Possession as percents. */
export function positionMixes(
  recipe: SkillRecipe,
): { position: string; parts: Record<Part, string> }[] {
  return POSITIONS.map((pos) => {
    const parts = {} as Record<Part, string>
    for (const part of PARTS) parts[part] = percent(recipe.overallMix[pos][part])
    return { position: POSITION_NAMES[pos], parts }
  })
}

/** A score on the page's scale: `steps` above (or below) the average opponent. */
export function scaleValue(recipe: SkillRecipe, steps: number): number {
  return recipe.scale.centre + recipe.scale.perStep * steps
}
