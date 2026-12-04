import test from 'node:test'
import assert from 'node:assert/strict'
import { counterAllowed, proposeGoal } from './goal-propose.js'
import {
  FO_GOAL_KINDS,
  goalSetterFor,
  goalResultGoodwill,
  goalWordKey,
  goalsAllowedFor,
  parseGoalSpec,
  type GoalKind,
  type GoalSpec,
} from './goal-types.js'
import type { GoalNorm } from './goal-propose.js'

function must<T>(x: T | undefined): T {
  assert.ok(x !== undefined)
  return x
}

const norm = (over: Partial<GoalNorm> = {}): GoalNorm => ({
  games: 30,
  goalsPerGame: 0.8,
  assistsPerGame: 1.1,
  pointsPerGame: 1.9,
  pimPerGame: 0.4,
  clubPimPerGame: 0.5,
  savePct: null,
  playedShare: 1,
  groupShares: { F: 1, D: 0, G: 0 },
  ...over,
})

void test('points_pg: his own points a game plus 5%, over the 8 game / 21 day window', () => {
  const s = proposeGoal({ kind: 'points_pg', norm: norm({ pointsPerGame: 1.9 }), role: 'skater' })
  assert.ok(s)
  assert.equal(s.kind, 'points_pg')
  assert.equal(s.target, 2) // 1.9 * 1.05 = 1.995 -> 2.00
  assert.equal(s.games, 8)
  assert.equal(s.days, 21)
  assert.deepEqual(s.basis, { perGame: 1.9, games: 30 })
})

void test('total goals: his own pace over 8 games plus 5%, a whole number of at least 1', () => {
  const g = proposeGoal({ kind: 'goals_total', norm: norm({ goalsPerGame: 0.8 }), role: 'skater' })
  assert.equal(g?.target, 7) // 0.8*8*1.05 = 6.72 -> 7
  const a = proposeGoal({
    kind: 'assists_total',
    norm: norm({ assistsPerGame: 1.1 }),
    role: 'skater',
  })
  assert.equal(a?.target, 9) // 9.24 -> 9
  const p = proposeGoal({
    kind: 'points_total',
    norm: norm({ pointsPerGame: 1.9 }),
    role: 'skater',
  })
  assert.equal(p?.target, 16) // 15.96 -> 16
  const small = proposeGoal({
    kind: 'goals_total',
    norm: norm({ goalsPerGame: 0.05 }),
    role: 'skater',
  })
  assert.equal(small?.target, 1)
})

void test('a production goal needs something to grow from', () => {
  assert.equal(
    proposeGoal({ kind: 'goals_total', norm: norm({ goalsPerGame: 0 }), role: 'skater' }),
    null,
  )
  assert.equal(
    proposeGoal({ kind: 'points_pg', norm: norm({ pointsPerGame: 0 }), role: 'skater' }),
    null,
  )
  assert.equal(proposeGoal({ kind: 'points_pg', norm: norm({ games: 2 }), role: 'skater' }), null)
})

void test('save_pct: goalies only; his own save percentage plus half a point', () => {
  const n = norm({ savePct: 0.9, goalsPerGame: 0, pointsPerGame: 0 })
  const s = proposeGoal({ kind: 'save_pct', norm: n, role: 'goalie' })
  assert.equal(s?.target, 0.905)
  assert.equal(proposeGoal({ kind: 'save_pct', norm: n, role: 'skater' }), null)
  assert.equal(
    proposeGoal({ kind: 'save_pct', norm: norm({ savePct: null }), role: 'goalie' }),
    null,
  )
  assert.equal(
    proposeGoal({ kind: 'save_pct', norm: norm({ savePct: 0.999 }), role: 'goalie' })?.target,
    1,
  )
})

void test('a goalie gets no skater production goals; a skater gets no save percentage goal', () => {
  for (const kind of ['points_pg', 'goals_total', 'assists_total', 'points_total'] as const)
    assert.equal(proposeGoal({ kind, norm: norm(), role: 'goalie' }), null, kind)
})

void test('position: only on a second position in 25% or more of his games', () => {
  const n = norm({ groupShares: { F: 0.7, D: 0.3, G: 0 } })
  const s = proposeGoal({ kind: 'position', norm: n, role: 'skater' })
  assert.ok(s)
  assert.equal(s.group, 'D')
  assert.equal(s.target, 0.375) // 0.3 * 8 * 1.05 = 2.52 -> 3 of 8
  assert.deepEqual(Object.keys(s.basis).sort(), ['games', 'shareD'].sort())
  const none = norm({ groupShares: { F: 0.8, D: 0.2, G: 0 } })
  assert.equal(proposeGoal({ kind: 'position', norm: none, role: 'skater' }), null)
  const exactly = norm({ groupShares: { F: 0.75, D: 0.25, G: 0 } })
  assert.equal(proposeGoal({ kind: 'position', norm: exactly, role: 'skater' })?.group, 'D')
})

void test('position: the named group is the second one, not the main one', () => {
  const n = norm({ groupShares: { F: 0.3, D: 0.7, G: 0 } })
  assert.equal(proposeGoal({ kind: 'position', norm: n, role: 'skater' })?.group, 'F')
})

void test('games_played: only for a player who missed games; a count of at least 3', () => {
  const s = proposeGoal({ kind: 'games_played', norm: norm({ playedShare: 0.7 }), role: 'skater' })
  assert.equal(s?.target, 6) // 8 * .7 * 1.05 = 5.88 -> 6
  assert.equal(
    proposeGoal({ kind: 'games_played', norm: norm({ playedShare: 0.95 }), role: 'skater' }),
    null,
  )
  assert.equal(
    proposeGoal({ kind: 'games_played', norm: norm({ playedShare: 0 }), role: 'skater' }),
    null,
  )
  assert.equal(
    proposeGoal({ kind: 'games_played', norm: norm({ playedShare: 0.1 }), role: 'skater' })?.target,
    3,
  )
  assert.ok(proposeGoal({ kind: 'games_played', norm: norm({ playedShare: 0.5 }), role: 'goalie' }))
})

void test('pim_max: only when his penalty minutes are above the club norm; 5% under his own pace', () => {
  const n = norm({ pimPerGame: 1.5, clubPimPerGame: 0.6 })
  const s = proposeGoal({ kind: 'pim_max', norm: n, role: 'skater' })
  assert.equal(s?.target, 11) // 1.5 * 8 * .95 = 11.4 -> 11
  assert.equal(
    proposeGoal({
      kind: 'pim_max',
      norm: norm({ pimPerGame: 0.6, clubPimPerGame: 0.6 }),
      role: 'skater',
    }),
    null,
  )
  assert.equal(
    proposeGoal({
      kind: 'pim_max',
      norm: norm({ pimPerGame: 0.2, clubPimPerGame: 0.1 }),
      role: 'skater',
    })?.target,
    1,
  )
})

void test('proposeGoal is deterministic and does not change its input', () => {
  const n = norm({ groupShares: { F: 0.6, D: 0.4, G: 0 }, playedShare: 0.8, pimPerGame: 1.2 })
  const copy = structuredClone(n)
  for (const kind of FO_GOAL_KINDS) {
    const a = proposeGoal({ kind, norm: n, role: 'skater' })
    const b = proposeGoal({ kind, norm: n, role: 'skater' })
    assert.deepEqual(a, b)
  }
  assert.deepEqual(n, copy)
})

void test('every spec proposeGoal makes is readable by parseGoalSpec', () => {
  const n = norm({
    groupShares: { F: 0.6, D: 0.4, G: 0 },
    playedShare: 0.8,
    pimPerGame: 1.2,
    savePct: 0.88,
  })
  for (const kind of FO_GOAL_KINDS)
    for (const role of ['skater', 'goalie'] as const) {
      const s = proposeGoal({ kind, norm: n, role })
      if (s) assert.deepEqual(parseGoalSpec(JSON.parse(JSON.stringify(s))), s)
    }
})

// --- counters ---

const prop = (kind: GoalKind, target: number): GoalSpec => ({
  kind,
  target,
  games: 8,
  days: 21,
  basis: {},
})

void test('counterAllowed: 0.8x to 1.3x is ok; below is too soft; above is too hard', () => {
  const p = prop('goals_total', 10)
  assert.equal(counterAllowed(p, 10), 'ok')
  assert.equal(counterAllowed(p, 8), 'ok') // 0.8x exactly
  assert.equal(counterAllowed(p, 13), 'ok') // 1.3x exactly
  assert.equal(counterAllowed(p, 7), 'too_soft') // 0.7x
  assert.equal(counterAllowed(p, 14), 'too_hard') // 1.4x
})

void test('counterAllowed at the edges of the design: 0.79x and 1.31x', () => {
  const p = prop('points_total', 100)
  assert.equal(counterAllowed(p, 79), 'too_soft')
  assert.equal(counterAllowed(p, 80), 'ok')
  assert.equal(counterAllowed(p, 130), 'ok')
  assert.equal(counterAllowed(p, 131), 'too_hard')
})

void test('counterAllowed: for pim_max a higher number is the softer goal', () => {
  const p = prop('pim_max', 10)
  assert.equal(counterAllowed(p, 10), 'ok')
  assert.equal(counterAllowed(p, 12), 'ok') // 10/12 = 0.83x as hard
  assert.equal(counterAllowed(p, 13), 'too_soft') // 0.77x
  assert.equal(counterAllowed(p, 8), 'ok') // 1.25x as hard
  assert.equal(counterAllowed(p, 7), 'too_hard') // 1.43x
  assert.equal(counterAllowed(p, 0), 'too_hard')
})

void test('counterAllowed: a number that is not a number, or negative, is too soft', () => {
  const p = prop('goals_total', 10)
  for (const c of [Number.NaN, -3, Number.NEGATIVE_INFINITY, Number.POSITIVE_INFINITY])
    assert.equal(counterAllowed(p, c), 'too_soft')
  assert.equal(counterAllowed(p, 0), 'too_soft')
  assert.equal(counterAllowed(prop('pim_max', 10), -1), 'too_soft')
})

void test('counterAllowed: a proposal with target 0 never lets a counter pass as ok', () => {
  assert.notEqual(counterAllowed(prop('pim_max', 0), 5), 'ok')
  assert.notEqual(counterAllowed(prop('goals_total', 0), 5), 'ok')
})

// --- small helpers ---

void test('good will: met +1, partly 0, missed -1, void 0', () => {
  assert.equal(goalResultGoodwill('met'), 1)
  assert.equal(goalResultGoodwill('partly'), 0)
  assert.equal(goalResultGoodwill('missed'), -1)
  assert.equal(goalResultGoodwill('void'), 0)
})

void test('press levels: no goals for "Leave me out"; no scolding key for "Go easy"', () => {
  assert.equal(goalsAllowedFor('out'), false)
  assert.equal(goalsAllowedFor('easy'), true)
  assert.equal(goalsAllowedFor('full'), true)
  for (const r of ['met', 'partly', 'missed', 'void'] as const) {
    assert.equal(goalWordKey(r, 'out'), null)
    assert.notEqual(goalWordKey(r, 'easy'), 'goal_missed')
  }
  assert.equal(goalWordKey('missed', 'easy'), 'goal_missed_soft')
  assert.equal(goalWordKey('missed', 'full'), 'goal_missed')
})

void test('setters: Bunk for role goals, Ray for every stat goal, Hal never (any cap hit)', () => {
  assert.equal(goalSetterFor('position', 12_000_000), 'bunk')
  assert.equal(goalSetterFor('pim_max', 1_000_000), 'bunk')
  assert.equal(goalSetterFor('games_played', 1_000_000), 'bunk')
  assert.equal(goalSetterFor('points_pg', 10_000_000), 'ray')
  assert.equal(goalSetterFor('goals_total', 14_000_000), 'ray')
  assert.equal(goalSetterFor('position', 14_000_000), 'bunk')
  assert.equal(goalSetterFor('points_pg', 9_975_000), 'ray')
  assert.equal(goalSetterFor('save_pct', 2_000_000), 'ray')
})

void test('parseGoalSpec rejects anything incomplete', () => {
  const ok = { kind: 'goals_total', target: 5, games: 8, days: 21, basis: { a: 1 } }
  assert.deepEqual(parseGoalSpec(ok), ok)
  for (const bad of [
    null,
    'x',
    [],
    { ...ok, kind: 'plus_minus' },
    { ...ok, target: '5' },
    { ...ok, target: Number.NaN },
    { ...ok, target: -1 },
    { ...ok, games: 0 },
    { ...ok, games: 1.5 },
    { ...ok, days: 0 },
    { ...ok, basis: { a: 'x' } },
    { ...ok, basis: 3 },
    { ...ok, kind: 'position' },
    { ...ok, group: 'X' },
  ])
    assert.equal(parseGoalSpec(bad), null)
  assert.equal(parseGoalSpec({ ...ok, kind: 'position', group: 'D' })?.group, 'D')
})

// --- seeded properties ---

function mulberry32(seed: number): () => number {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

void test('property: proposals are deterministic, valid, and a counter at the target is always ok', () => {
  const rnd = mulberry32(606)
  let made = 0
  for (let i = 0; i < 4000; i++) {
    const f = rnd()
    const d = rnd() * (1 - f)
    const n = norm({
      games: Math.floor(rnd() * 40),
      goalsPerGame: rnd() * 2,
      assistsPerGame: rnd() * 2,
      pointsPerGame: rnd() * 4,
      pimPerGame: rnd() * 3,
      clubPimPerGame: rnd() * 1.5,
      savePct: rnd() < 0.5 ? null : 0.7 + rnd() * 0.3,
      playedShare: rnd(),
      groupShares: { F: f, D: d, G: 1 - f - d },
    })
    for (const kind of FO_GOAL_KINDS)
      for (const role of ['skater', 'goalie'] as const) {
        const a = proposeGoal({ kind, norm: n, role })
        assert.deepEqual(proposeGoal({ kind, norm: n, role }), a)
        if (!a) continue
        made++
        assert.equal(a.kind, kind)
        assert.ok(Number.isFinite(a.target) && a.target >= 0)
        assert.deepEqual(parseGoalSpec(JSON.parse(JSON.stringify(a))), a)
        assert.equal(counterAllowed(a, a.target), 'ok')
      }
  }
  assert.ok(made > 5000, `made ${String(made)}`)
})

void test('property: a harder counter is never softer than an easier one (monotone in difficulty)', () => {
  const rnd = mulberry32(31)
  const rank = { too_soft: 0, ok: 1, too_hard: 2 } as const
  for (let i = 0; i < 3000; i++) {
    const kind = must(FO_GOAL_KINDS[Math.floor(rnd() * FO_GOAL_KINDS.length)])
    const p = prop(kind, 1 + Math.floor(rnd() * 20))
    const x = Math.floor(rnd() * 60)
    const y = Math.floor(rnd() * 60)
    const [easier, harder] =
      kind === 'pim_max' ? [Math.max(x, y), Math.min(x, y)] : [Math.min(x, y), Math.max(x, y)]
    assert.ok(
      rank[counterAllowed(p, easier)] <= rank[counterAllowed(p, harder)],
      `${kind} ${String(p.target)} ${String(easier)} ${String(harder)}`,
    )
  }
})
