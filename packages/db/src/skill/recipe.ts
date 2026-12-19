// The rules of the part scores, the new game score and the Overall, as data.
// A recipe change is a new `key` and a recalculation, never an edit of old numbers.

export type PositionGroup = 'C' | 'W' | 'D'
export type Part = 'offence' | 'defence' | 'possession'
export type Ingredient =
  | 'eaOffence'
  | 'goals'
  | 'assists'
  | 'shots'
  | 'eaDefence'
  | 'takeaways'
  | 'interceptions'
  | 'blockedShots'
  | 'passesCompleted'
  | 'passPct'
  | 'giveawaysPerPuckMinute'
export type PartMix = Record<Part, number>

export interface SkillRecipe {
  /** Names the recipe. Any change to a value below needs a new key. */
  key: string
  /** A line with less ice time than this gets no part scores. */
  minToiSeconds: number
  /** Each ingredient stops at this many steps above or below the average opponent. */
  cap: number
  weights: Record<Part, Partial<Record<Ingredient, number>>>
  /** Pass % = (completed + addCompleted) / (attempts + addAttempts). */
  passPct: { addCompleted: number; addAttempts: number }
  /** Giveaways per puck minute = (giveaways + add) / ((possession seconds + addPossessionSeconds) / 60). */
  giveaways: { add: number; addPossessionSeconds: number }
  overallMix: Record<PositionGroup, PartMix>
  gameScoreMix: Record<PositionGroup, PartMix>
  /** How much of the new game score comes from the parts (the rest is today's score). */
  gameScorePartsShare: number
  /** Pretend average games added to every position average. */
  priorGames: number
  /** A game this many of the player's own games ago counts half. null = no recency weight. */
  halfWeightGames: number | null
  scale: { centre: number; perStep: number; min: number; max: number }
  minGames: { position: number; main: number }
  /** Shared ranks: `sure` is the chance needed to split a rank, `draws` the number of re-drawn seasons. */
  rank: { sure: number; draws: number; seed: number }
  /** Opponent lines needed per position before the comparison group can be built. */
  minReferenceLines: number
}

/** Approved by the operator on 2026-12-19 (report: `docs/planning/overall/`). */
export const RECIPE_V1: SkillRecipe = {
  key: 'v1',
  minToiSeconds: 1200,
  cap: 3,
  weights: {
    offence: { eaOffence: 0.35, goals: 0.25, assists: 0.25, shots: 0.15 },
    defence: { eaDefence: 0.5, takeaways: 0.2, interceptions: 0.15, blockedShots: 0.15 },
    possession: { passesCompleted: 0.4, passPct: 0.25, giveawaysPerPuckMinute: -0.35 },
  },
  passPct: { addCompleted: 7, addAttempts: 10 },
  giveaways: { add: 1.5, addPossessionSeconds: 50 },
  overallMix: {
    C: { offence: 0.4, defence: 0.3, possession: 0.3 },
    W: { offence: 0.45, defence: 0.25, possession: 0.3 },
    D: { offence: 0.25, defence: 0.45, possession: 0.3 },
  },
  gameScoreMix: {
    C: { offence: 0.5, defence: 0.25, possession: 0.2 },
    W: { offence: 0.5, defence: 0.25, possession: 0.2 },
    D: { offence: 0.35, defence: 0.4, possession: 0.2 },
  },
  gameScorePartsShare: 0.3,
  priorGames: 15,
  halfWeightGames: null,
  scale: { centre: 70, perStep: 25, min: 40, max: 99 },
  minGames: { position: 10, main: 20 },
  rank: { sure: 0.8, draws: 2000, seed: 20261219 },
  minReferenceLines: 100,
}

/** Games a player's skill number must not use (Silky played on Joey's account). The stats stay on Joey. */
export const LEFT_OUT_OF_OVERALL: readonly {
  playerId: number
  fromMatchId: number
  toMatchId: number
}[] = [{ playerId: 5, fromMatchId: 3413, toMatchId: 3420 }]
