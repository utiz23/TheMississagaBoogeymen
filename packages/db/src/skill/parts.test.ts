import test from 'node:test'
import assert from 'node:assert/strict'
import { DRAFT_RECIPE, type SkillRecipe } from './recipe.js'
import { todaySkaterScore } from './today-score.js'
import {
  buildReference,
  gameParts,
  newGameScore,
  positionGroup,
  type ReferenceGroup,
  type SkaterLine,
} from './parts.js'

/** A small seeded generator, so every run builds the same lines. */
function rng(seed: number): () => number {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

const POSITIONS = ['center', 'leftWing', 'rightWing', 'defenseMen'] as const

function makeLine(r: () => number, position: string, over: Partial<SkaterLine> = {}): SkaterLine {
  const attempts = 10 + Math.floor(r() * 30)
  return {
    goals: Math.floor(r() * 3),
    assists: Math.floor(r() * 3),
    plusMinus: Math.floor(r() * 5) - 2,
    shots: Math.floor(r() * 7),
    hits: Math.floor(r() * 8),
    interceptions: Math.floor(r() * 4),
    blockedShots: Math.floor(r() * 4),
    takeaways: Math.floor(r() * 5),
    giveaways: Math.floor(r() * 5),
    faceoffWins: Math.floor(r() * 6),
    faceoffLosses: Math.floor(r() * 6),
    penaltiesDrawn: Math.floor(r() * 2),
    pim: Math.floor(r() * 3) * 2,
    position,
    toiSeconds: 1500 + Math.floor(r() * 2100),
    passAttempts: attempts,
    passCompletions: Math.floor(attempts * (0.5 + r() * 0.4)),
    possession: 60 + Math.floor(r() * 200),
    ratingOffense: 40 + Math.floor(r() * 55),
    ratingDefense: 40 + Math.floor(r() * 55),
    won: r() > 0.5,
    ...over,
  }
}

function lines(r: () => number, perPosition: number): SkaterLine[] {
  return POSITIONS.flatMap((p) =>
    Array.from({ length: p === 'center' ? perPosition : perPosition * 2 }, () => makeLine(r, p)),
  )
}

function fixture(recipe: SkillRecipe = DRAFT_RECIPE): {
  opp: SkaterLine[]
  both: SkaterLine[]
  ref: ReferenceGroup
} {
  const r = rng(7)
  const opp = lines(r, 120)
  const both = [...opp, ...lines(r, 120)]
  return { opp, both, ref: buildReference(opp, both, recipe) }
}

void test('positionGroup', () => {
  assert.equal(positionGroup('center'), 'C')
  assert.equal(positionGroup('leftWing'), 'W')
  assert.equal(positionGroup('rightWing'), 'W')
  assert.equal(positionGroup('defenseMen'), 'D')
  assert.equal(positionGroup('goalie'), null)
  assert.equal(positionGroup(null), null)
  assert.equal(positionGroup(''), null)
})

void test('gameParts is null without enough data', () => {
  const { ref } = fixture()
  const r = rng(99)
  const base = makeLine(r, 'center')
  assert.notEqual(gameParts({ ...base, toiSeconds: 1200 }, ref, DRAFT_RECIPE), null)
  assert.equal(gameParts({ ...base, toiSeconds: null }, ref, DRAFT_RECIPE), null)
  assert.equal(gameParts({ ...base, toiSeconds: 1199 }, ref, DRAFT_RECIPE), null)
  assert.equal(gameParts({ ...base, ratingOffense: null }, ref, DRAFT_RECIPE), null)
  assert.equal(gameParts({ ...base, ratingDefense: null }, ref, DRAFT_RECIPE), null)
  assert.equal(gameParts({ ...base, position: 'goalie' }, ref, DRAFT_RECIPE), null)
  assert.equal(gameParts({ ...base, position: null }, ref, DRAFT_RECIPE), null)
})

void test('the average opponent scores zero', () => {
  const { opp, ref } = fixture()
  for (const group of ['C', 'W', 'D'] as const) {
    const parts = opp
      .filter((l) => positionGroup(l.position) === group)
      .map((l) => gameParts(l, ref, DRAFT_RECIPE))
    for (const part of ['offence', 'defence', 'possession'] as const) {
      const xs = parts.map((p) => p?.[part] ?? Number.NaN)
      const mean = xs.reduce((a, b) => a + b, 0) / xs.length
      const sd = Math.sqrt(xs.reduce((a, b) => a + (b - mean) ** 2, 0) / (xs.length - 1))
      assert.ok(Math.abs(mean) < 1e-9, `${group} ${part} mean ${String(mean)}`)
      assert.ok(Math.abs(sd - 1) < 1e-9, `${group} ${part} sd ${String(sd)}`)
    }
  }
})

void test('an ingredient stops at the cap', () => {
  const { ref } = fixture()
  const line = makeLine(rng(5), 'center', { goals: 40 })
  const parts = gameParts(line, ref, DRAFT_RECIPE)
  assert.equal(parts?.ingredients.goals, 3)
})

void test('giveaways count against', () => {
  const { ref } = fixture()
  const base = makeLine(rng(5), 'defenseMen', { giveaways: 0 })
  const careful = gameParts(base, ref, DRAFT_RECIPE)
  const sloppy = gameParts({ ...base, giveaways: 6 }, ref, DRAFT_RECIPE)
  assert.ok(careful && sloppy)
  assert.ok(sloppy.possession < careful.possession)
  assert.equal(sloppy.offence, careful.offence)
  assert.equal(sloppy.defence, careful.defence)
})

function meanSd(xs: number[]): { mean: number; sd: number } {
  const mean = xs.reduce((a, b) => a + b, 0) / xs.length
  const sd = Math.sqrt(xs.reduce((a, b) => a + (b - mean) ** 2, 0) / (xs.length - 1))
  return { mean, sd }
}

void test("the new score keeps today's size", () => {
  const { both, ref } = fixture()
  const today: number[] = []
  const next: number[] = []
  for (const l of both) {
    const p = gameParts(l, ref, DRAFT_RECIPE)
    if (p === null) continue
    today.push(todaySkaterScore(l, l.won))
    next.push(newGameScore(l, p, ref, DRAFT_RECIPE))
  }
  const a = meanSd(today)
  const b = meanSd(next)
  assert.ok(Math.abs(a.mean - b.mean) < 1e-9)
  assert.ok(Math.abs(a.sd - b.sd) < 1e-9)
})

void test("share 0 is today's score", () => {
  const recipe = { ...DRAFT_RECIPE, gameScorePartsShare: 0 }
  const { both, ref } = fixture(recipe)
  for (const l of both.slice(0, 50)) {
    const p = gameParts(l, ref, recipe)
    assert.ok(p)
    assert.ok(Math.abs(newGameScore(l, p, ref, recipe) - todaySkaterScore(l, l.won)) < 1e-9)
  }
})

void test('buildReference refuses a group that is too small or has no spread', () => {
  const r = rng(11)
  const opp = lines(r, 120)
  // 99 centres
  let n = 0
  const small = opp.filter((l) => l.position !== 'center' || ++n <= 99)
  assert.throws(() => buildReference(small, small, DRAFT_RECIPE), /^Error: reference: /)
  // nobody scores
  const flat = opp.map((l) => ({ ...l, goals: 0 }))
  assert.throws(() => buildReference(flat, flat, DRAFT_RECIPE), /^Error: reference: /)
})
