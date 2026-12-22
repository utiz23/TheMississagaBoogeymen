import test from 'node:test'
import assert from 'node:assert/strict'
import { RECIPE_V1, type Ingredient, type Part, type PositionGroup } from './recipe.js'
import { buildReference, gameParts, positionGroup, type SkaterLine } from './parts.js'
import { computeOveralls } from './overall.js'
import {
  buildProfiles,
  edmontonDate,
  findNonFinite,
  fitPoints,
  plainPoints,
  pointWeights,
  type PlayerProfile,
  type ProfileGame,
  type ProfileLine,
} from './profile.js'

// ─── Invented data (built like parts.test.ts) ───────────────────────────────────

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

const EA_POSITION: Record<PositionGroup, string> = { C: 'center', W: 'leftWing', D: 'defenseMen' }

/** The opponents: 120 centres, 240 wingers, 240 defencemen. */
const OPP: SkaterLine[] = (() => {
  const r = rng(7)
  return (['center', 'leftWing', 'rightWing', 'defenseMen', 'defenseMen'] as const).flatMap((p) =>
    Array.from({ length: 120 }, () => makeLine(r, p)),
  )
})()
const REF = buildReference(OPP, OPP, RECIPE_V1)

/** Match k (1-based) is played at 03:00 UTC on day k: the evening before in Edmonton. */
const BASE = Date.UTC(2026, 10, 1, 3, 0, 0) // 2026-11-01T03:00Z
const playedAt = (k: number) => new Date(BASE + (k - 1) * 86_400_000)

interface PlayerSpec {
  id: number
  /** One entry per match, from match 1; null = he did not play that match. */
  positions: (PositionGroup | null)[]
  /** Changes to his line in match k. */
  over?: (k: number) => Partial<SkaterLine>
}

interface Title {
  games: ProfileGame[]
  lines: ProfileLine[]
}

function title(players: readonly PlayerSpec[], opp: readonly SkaterLine[] = OPP, seed = 3): Title {
  const r = rng(seed)
  const matches = Math.max(...players.map((p) => p.positions.length))
  const games: ProfileGame[] = []
  const lines: ProfileLine[] = []
  for (let k = 1; k <= matches; k++) {
    for (const p of players) {
      const pos = p.positions[k - 1]
      if (pos === null || pos === undefined) continue
      const line = makeLine(r, EA_POSITION[pos], p.over?.(k) ?? {})
      lines.push({ matchId: k, side: 'us', playerId: p.id, line })
      const parts = gameParts(line, REF, RECIPE_V1)
      if (parts === null) throw new Error(`fixture: line of ${String(p.id)} in ${String(k)}`)
      games.push({
        playerId: p.id,
        matchId: k,
        position: parts.position,
        offence: parts.offence,
        defence: parts.defence,
        possession: parts.possession,
        playedAt: playedAt(k),
        ingredients: parts.ingredients,
      })
    }
  }
  opp.forEach((line, i) => {
    lines.push({ matchId: (i % matches) + 1, side: 'opp', playerId: null, line })
  })
  return { games, lines }
}

const times = (pos: PositionGroup, n: number): PositionGroup[] =>
  Array.from({ length: n }, () => pos)

/** The main title: six players. */
const MIXED_45: PositionGroup[] = Array.from({ length: 45 }, (_, i) =>
  i % 5 === 1 ? 'C' : i % 5 === 3 ? 'D' : 'W',
)
const MAIN_SPECS: PlayerSpec[] = [
  { id: 1, positions: MIXED_45 },
  { id: 2, positions: [...times('W', 14), 'D', ...times('W', 16)] }, // 30 W + 1 D
  { id: 3, positions: times('C', 30) },
  { id: 4, positions: times('W', 29) },
  { id: 5, positions: times('D', 39) },
  { id: 6, positions: times('W', 12) },
]
const MAIN = title(MAIN_SPECS)
const PROFILES = buildProfiles({ recipe: RECIPE_V1, reference: REF, ...MAIN })
const byId = (list: readonly PlayerProfile[], id: number): PlayerProfile => {
  const p = list.find((x) => x.playerId === id)
  if (p === undefined) throw new Error(`no profile for ${String(id)}`)
  return p
}

const PARTS: readonly Part[] = ['offence', 'defence', 'possession']
const sum = (xs: readonly number[]) => xs.reduce((a, b) => a + b, 0)

function assertAddsUp(p: PlayerProfile): void {
  const { overall, points } = p.detail
  assert.ok(overall !== null && points !== null, `player ${String(p.playerId)} is ranked`)
  for (const key of [...PARTS, 'overall'] as const) {
    const rows = points[key]
    const shown = overall[key]
    const total = sum(rows.map((r) => r.points))
    assert.ok(
      Math.abs(total - (shown - 70)) < 0.05 + rows.length * 0.05,
      `player ${String(p.playerId)} ${key}: rows ${total.toFixed(3)}, shown ${String(shown)}`,
    )
  }
}

// ─── Tests ──────────────────────────────────────────────────────────────────────

void test('points add up', () => {
  const ranked = PROFILES.filter((p) => p.detail.overall !== null)
  assert.equal(ranked.length, 5)
  for (const p of ranked) assertAddsUp(p)
  // Before the fit, the rows follow the Overall's own weighting: they add up to the unclamped number
  // minus 70, plus the comparison-group mean term (parts), or exactly (the Overall).
  for (const p of ranked) {
    const mine = MAIN.games.filter((g) => g.playerId === p.playerId)
    const c = pointWeights(
      mine.map((g) => g.position),
      RECIPE_V1,
    )
    const plain = plainPoints(mine, RECIPE_V1, REF)
    const shown = p.detail.overall
    assert.ok(shown)
    for (const key of [...PARTS, 'overall'] as const) {
      const meanTerm =
        key === 'overall'
          ? 0
          : 25 *
            sum(
              mine.map(
                (g, j) =>
                  ((c[j] ?? 0) * REF.parts[g.position][key].mean) / REF.parts[g.position][key].sd,
              ),
            )
      const got = sum(plain[key].map((r) => r.points)) - meanTerm
      assert.ok(shown[key] > 40 && shown[key] < 99, 'not clamped')
      assert.ok(
        Math.abs(got - (shown[key] - 70)) < 0.006,
        `player ${String(p.playerId)} ${key}: plain ${got.toFixed(4)}, shown ${String(shown[key])}`,
      )
    }
  }
  // The rows name every ingredient of the part, in a fixed order; the Overall rows name the parts.
  const one = byId(PROFILES, 1).detail.points
  assert.ok(one)
  assert.deepEqual(
    one.offence.filter((r) => r.key !== 'other').map((r) => r.key),
    ['eaOffence', 'goals', 'assists', 'shots'],
  )
  assert.deepEqual(
    one.overall.filter((r) => r.key !== 'other').map((r) => r.key),
    ['offence', 'defence', 'possession'],
  )
  assert.equal(one.offence.find((r) => r.key === 'goals')?.weight, 0.25)
  // The Overall weights: the player's position mix of the part weights (25 W, 9 C, 9 D... of 45).
  const n = { W: 0, C: 0, D: 0 }
  for (const pos of MIXED_45) n[pos]++
  const share = (q: Part) =>
    (n.W * RECIPE_V1.overallMix.W[q] +
      n.C * RECIPE_V1.overallMix.C[q] +
      n.D * RECIPE_V1.overallMix.D[q]) /
    45
  for (const q of PARTS) {
    const w = one.overall.find((r) => r.key === q)?.weight ?? Number.NaN
    assert.ok(Math.abs(w - share(q)) < 1e-9, `${q} share ${String(w)}`)
  }
})

void test('points add up for a one-game position', () => {
  const p = byId(PROFILES, 2)
  assertAddsUp(p)
  const mine = MAIN.games.filter((g) => g.playerId === 2)
  assert.equal(mine.length, 31)
  const c = pointWeights(
    mine.map((g) => g.position),
    RECIPE_V1,
  )
  const d = mine.findIndex((g) => g.position === 'D')
  assert.equal(mine[d]?.matchId, 15)
  // The game's weight in the points, and its share of every ingredient row: below twice 1/31.
  assert.ok((c[d] ?? 1) / sum(c) < 2 / 31, `D weight ${String((c[d] ?? 1) / sum(c))}`)
  for (const part of PARTS) {
    for (const [i, w] of Object.entries(RECIPE_V1.weights[part])) {
      const contrib = mine.map(
        (g, j) =>
          ((c[j] ?? 0) * w * g.ingredients[i as Ingredient]) / REF.parts[g.position][part].sd,
      )
      const all = sum(contrib.map(Math.abs))
      if (all === 0) continue
      const share = Math.abs(contrib[d] ?? 0) / all
      assert.ok(share < 2 / 31, `${part} ${i}: D share ${share.toFixed(4)}`)
    }
  }
})

void test('clamped part adds up', () => {
  // Every possession step at the cap on the good side: passes and pass % +3, giveaways -3 (fewer is better).
  const cap = RECIPE_V1.cap
  const games: ProfileGame[] = Array.from({ length: 25 }, (_, i) => {
    const z = Object.fromEntries(Object.keys(REF.ingredients.W).map((k) => [k, 0])) as Record<
      Ingredient,
      number
    >
    z.passesCompleted = cap
    z.passPct = cap
    z.giveawaysPerPuckMinute = -cap
    z.goals = i % 2 === 0 ? 1 : -1
    const raw = (part: Part) =>
      sum(Object.entries(RECIPE_V1.weights[part]).map(([k, w]) => w * z[k as Ingredient]))
    const s = REF.parts.W
    return {
      playerId: 9,
      matchId: i + 1,
      position: 'W' as const,
      offence: (raw('offence') - s.offence.mean) / s.offence.sd,
      defence: (raw('defence') - s.defence.mean) / s.defence.sd,
      possession: (raw('possession') - s.possession.mean) / s.possession.sd,
      playedAt: playedAt(i + 1),
      ingredients: z,
    }
  })
  const [p] = buildProfiles({ recipe: RECIPE_V1, reference: REF, games, lines: [] })
  assert.ok(p)
  assert.equal(p.detail.overall?.possession, 99)
  const rows = p.detail.points?.possession ?? []
  assert.ok(Math.abs(sum(rows.map((r) => r.points)) - 29) < 0.05 + rows.length * 0.05)
  assertAddsUp(p)
  // No lines: the plain stats are null, not NaN.
  assert.equal(p.detail.stats.goals.mine, null)
  assert.equal(p.detail.stats.goals.average, null)
  assert.equal(findNonFinite(p.detail), null)
})

void test('fitPoints scales or adds other', () => {
  const two = [
    { key: 'goals' as const, weight: 0.25, points: 4 },
    { key: 'shots' as const, weight: 0.15, points: 6 },
  ]
  assert.deepEqual(
    fitPoints(two, 12).map((r) => r.points),
    [4.8, 7.2],
  )
  const opposite = fitPoints(two, -3)
  assert.deepEqual(
    opposite.map((r) => [r.key, r.weight, r.points]),
    [
      ['goals', 0.25, 4],
      ['shots', 0.15, 6],
      ['other', null, -13],
    ],
  )
  const small = fitPoints([{ key: 'goals', weight: 0.25, points: 1 }], 5)
  assert.deepEqual(
    small.map((r) => [r.key, r.points]),
    [
      ['goals', 1],
      ['other', 4],
    ],
  )
  // Rounded to 1 decimal after the fit.
  assert.deepEqual(
    fitPoints([{ key: 'goals', weight: 0.25, points: 3 }], 3.333).map((r) => r.points),
    [3.3],
  )
})

void test('plain stats', () => {
  const t = title([
    {
      id: 1,
      positions: ['W', 'W'],
      over: (k) =>
        k === 1
          ? {
              goals: 1,
              toiSeconds: 3600,
              passAttempts: 20,
              passCompletions: 10,
              ratingOffense: 60,
              giveaways: 2,
              possession: 120,
            }
          : {
              goals: 2,
              toiSeconds: 1800,
              passAttempts: 40,
              passCompletions: 20,
              ratingOffense: 81,
              giveaways: 1,
              possession: 60,
            },
    },
  ])
  const [p] = buildProfiles({ recipe: RECIPE_V1, reference: REF, ...t })
  assert.ok(p)
  assert.equal(p.games, 2)
  assert.equal(p.detail.stats.goals.mine, 2) // 3 goals in 1.5 hours
  assert.equal(p.detail.stats.passPct.mine, 0.5) // 30 of 60, no added passes
  assert.equal(p.detail.stats.eaOffence.mine, 70.5) // mean per game
  assert.equal(p.detail.stats.giveawaysPerPuckMinute.mine, 1) // 3 giveaways in 3 puck minutes
  assert.equal(p.detail.overall, null)
  assert.equal(p.detail.points, null)
})

/** Total over minutes of the opponent lines in one group that the rules can score. */
function oppPer60(group: PositionGroup, key: 'goals'): number {
  const xs = OPP.filter(
    (l) => positionGroup(l.position) === group && gameParts(l, REF, RECIPE_V1) !== null,
  )
  return (sum(xs.map((l) => l[key])) / sum(xs.map((l) => l.toiSeconds ?? 0))) * 3600
}

void test('opponent average mixed by position', () => {
  const t = title([{ id: 1, positions: ['W', 'D', 'W', 'W'] }])
  const [p] = buildProfiles({ recipe: RECIPE_V1, reference: REF, ...t })
  const want = 0.75 * oppPer60('W', 'goals') + 0.25 * oppPer60('D', 'goals')
  assert.ok(Math.abs((p?.detail.stats.goals.average ?? 0) - want) < 1e-9)
  // EA's rating: the plain average per game, mixed the same way.
  const rating = (g: PositionGroup) => {
    const xs = OPP.filter(
      (l) => positionGroup(l.position) === g && gameParts(l, REF, RECIPE_V1) !== null,
    ).map((l) => l.ratingOffense ?? 0)
    return sum(xs) / xs.length
  }
  const wantRating = 0.75 * rating('W') + 0.25 * rating('D')
  assert.ok(Math.abs((p?.detail.stats.eaOffence.average ?? 0) - wantRating) < 1e-9)
})

void test('missing opponent position', () => {
  const noD = OPP.filter((l) => l.position !== 'defenseMen')
  const t = title([{ id: 1, positions: ['W', 'D', 'W', 'W'] }], noD)
  const [p] = buildProfiles({ recipe: RECIPE_V1, reference: REF, ...t })
  assert.ok(Math.abs((p?.detail.stats.goals.average ?? 0) - oppPer60('W', 'goals')) < 1e-9)

  const none = title([{ id: 1, positions: ['W', 'D', 'W', 'W'] }], [])
  const [q] = buildProfiles({ recipe: RECIPE_V1, reference: REF, ...none })
  assert.ok(q)
  for (const s of Object.values(q.detail.stats)) assert.equal(s.average, null)
  assert.notEqual(q.detail.stats.goals.mine, null)
})

void test('zero denominators give null', () => {
  const t = title([
    {
      id: 1,
      positions: times('W', 42),
      over: (k) => (k > 22 ? { passAttempts: 0, passCompletions: 0, possession: 0 } : {}),
    },
  ])
  const [p] = buildProfiles({ recipe: RECIPE_V1, reference: REF, ...t })
  assert.ok(p?.detail.form)
  assert.equal(p.detail.form.last.passPct, null)
  assert.equal(p.detail.form.last.giveawaysPerPuckMinute, null)
  assert.notEqual(p.detail.form.season.passPct, null)
  assert.equal(findNonFinite(p.detail), null)
  // The walk finds a NaN or an infinity anywhere, with its path.
  assert.equal(findNonFinite({ a: [1, { b: Number.NaN }] }), 'a.1.b')
  assert.equal(findNonFinite({ a: null, b: 'x', c: Number.NEGATIVE_INFINITY }), 'c')
  assert.equal(findNonFinite({ a: null, b: 'x', c: [0, -1.5] }), null)
})

void test('form', () => {
  const p = byId(PROFILES, 1)
  assert.equal(p.games, 45)
  const form = p.detail.form
  assert.ok(form)
  // "Before" = his Overall saved after the game just before his 26th game (the 20th from the end).
  const mine = MAIN.games.filter((g) => g.playerId === 1)
  const first = mine[25]
  assert.ok(first)
  const cut = MAIN.games.findIndex((g) => g.matchId === first.matchId)
  const before = computeOveralls(MAIN.games.slice(0, cut), RECIPE_V1).find((o) => o.playerId === 1)
  assert.deepEqual(form.before, before?.main)
  const last20 = mine.slice(25)
  const count = (pos: PositionGroup) => last20.filter((g) => g.position === pos).length
  assert.deepEqual(form.positions, { C: count('C'), W: count('W'), D: count('D') })
  assert.equal(count('W') + count('C') + count('D'), 20)
  // Match 26 is at 03:00 UTC on 2026-11-26: the evening of 2026-11-25 in Edmonton.
  assert.equal(form.from, '2026-11-25')
  assert.equal(form.to, '2026-12-14')
  assert.equal(edmontonDate(new Date('2026-11-26T03:00:00Z')), '2026-11-25')
  assert.equal(edmontonDate(new Date('2026-11-26T12:00:00Z')), '2026-11-26')
  // Season: all his counted games; last: his last 20 (goals per 60 as totals over minutes).
  const his = MAIN.lines.filter((l) => l.side === 'us' && l.playerId === 1)
  const per60 = (ls: typeof his) =>
    (sum(ls.map((l) => l.line.goals)) / sum(ls.map((l) => l.line.toiSeconds ?? 0))) * 3600
  assert.ok(Math.abs((form.season.goals ?? 0) - per60(his)) < 1e-9)
  assert.ok(Math.abs((form.last.goals ?? 0) - per60(his.slice(25))) < 1e-9)

  assert.equal(byId(PROFILES, 5).games, 39)
  assert.equal(byId(PROFILES, 5).detail.form, null)
})

void test('arrow', () => {
  const p = byId(PROFILES, 3)
  assert.equal(p.games, 30)
  const twentieth = MAIN.games.filter((g) => g.playerId === 3)[19]
  assert.ok(twentieth)
  const through = MAIN.games.filter((g) => g.matchId <= twentieth.matchId)
  const then = computeOveralls(through, RECIPE_V1).find((o) => o.playerId === 3)?.main?.overall
  assert.ok(then !== undefined)
  assert.equal(p.detail.arrowFrom, Math.round(then))
  assert.equal(byId(PROFILES, 4).games, 29)
  assert.equal(byId(PROFILES, 4).detail.arrowFrom, null)
  // 45 games: an arrow too.
  assert.notEqual(byId(PROFILES, 1).detail.arrowFrom, null)
})

void test('rank fields', () => {
  const all = computeOveralls(MAIN.games, RECIPE_V1)
  assert.equal(PROFILES.length, all.length)
  for (const o of all) {
    const p = byId(PROFILES, o.playerId)
    assert.equal(p.games, o.games)
    assert.equal(p.detail.rank, o.rank)
    assert.deepEqual(p.detail.overall, o.main)
    assert.equal(p.detail.rankedPlayers, 5)
    assert.deepEqual(
      p.detail.positions,
      o.positions.map((x) => ({
        position: x.position,
        games: x.games,
        overall: x.numbers?.overall ?? null,
      })),
    )
  }
  const few = byId(PROFILES, 6)
  assert.equal(few.games, 12)
  assert.equal(few.detail.overall, null)
  assert.equal(few.detail.rank, null)
  assert.equal(few.detail.points, null)
  assert.equal(few.detail.form, null)
  assert.equal(few.detail.arrowFrom, null)
  assert.equal(few.detail.positions.length, 1)
  const [only] = few.detail.positions
  assert.ok(only)
  assert.equal(only.position, 'W')
  assert.equal(only.games, 12)
  assert.equal(typeof only.overall, 'number') // 10 games or more at W
  assert.notEqual(few.detail.stats.goals.mine, null)
  assert.notEqual(few.detail.stats.goals.average, null)
  // Every number in every profile is finite (a NaN would become null in JSON without a sound).
  for (const q of PROFILES) assert.equal(findNonFinite(q.detail), null)
})

void test('points add up over random players (property)', () => {
  const r = rng(2026)
  const pick = (): PositionGroup => (['C', 'W', 'D'] as const)[Math.floor(r() * 3)] ?? 'W'
  for (let t = 0; t < 12; t++) {
    const specs: PlayerSpec[] = Array.from({ length: 2 + Math.floor(r() * 3) }, (_, i) => {
      const n = 20 + Math.floor(r() * 50)
      const main = pick()
      // Mostly one position, sometimes a few games elsewhere.
      return { id: i + 1, positions: Array.from({ length: n }, () => (r() < 0.85 ? main : pick())) }
    })
    const tt = title(specs, OPP, 100 + t)
    for (const p of buildProfiles({ recipe: RECIPE_V1, reference: REF, ...tt })) {
      assertAddsUp(p)
      assert.equal(findNonFinite(p.detail), null)
    }
  }
})
