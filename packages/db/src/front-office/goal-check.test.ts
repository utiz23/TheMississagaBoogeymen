import test from 'node:test'
import assert from 'node:assert/strict'
import { checkGoal, planGoalChecks } from './goal-check.js'
import type { GoalEvidence, GoalKind, GoalSpec, OpenGoal } from './goal-types.js'
import type { CountedGame } from './types.js'

function must<T>(x: T | undefined): T {
  assert.ok(x !== undefined)
  return x
}

const FROM = '2026-12-01T12:00:00.000Z'
const DAY = 86_400_000
const at = (days: number) => new Date(Date.parse(FROM) + days * DAY).toISOString()

function game(i: number, over: Partial<CountedGame> = {}): CountedGame {
  return {
    playedAt: at(i * 0.5 + 0.1),
    goals: 0,
    assists: 0,
    pim: 0,
    position: 'F',
    saves: 0,
    shotsAgainst: 0,
    ...over,
  }
}

function games(n: number, over: (i: number) => Partial<CountedGame> = () => ({})): CountedGame[] {
  return Array.from({ length: n }, (_, i) => game(i, over(i)))
}

function spec(kind: GoalKind, target: number, over: Partial<GoalSpec> = {}): GoalSpec {
  return { kind, target, games: 8, days: 21, basis: {}, ...over }
}

const ev = (g: CountedGame[]): GoalEvidence => ({ fromAt: FROM, games: g })
const NOW_AFTER = new Date(at(30))
const NOW_EARLY = new Date(at(2))

// --- window ---

void test('the window is open (pending) with fewer than 8 games and time left', () => {
  const r = checkGoal(spec('goals_total', 6), ev(games(5, () => ({ goals: 2 }))), NOW_EARLY)
  assert.equal(r.result, 'pending')
  assert.equal(r.evidence?.endedBy, 'open')
})

void test('the window closes at 8 counted games, even with days left', () => {
  const r = checkGoal(spec('goals_total', 6), ev(games(8, () => ({ goals: 1 }))), NOW_EARLY)
  assert.equal(r.result, 'met')
  assert.equal(r.evidence?.endedBy, 'games')
  assert.equal(r.evidence.games, 8)
})

void test('games after the 8th and games before from_at do not count', () => {
  const g = [game(-3, { goals: 9 }), ...games(8, () => ({ goals: 1 })), game(9, { goals: 50 })]
  // game(-3) is before fromAt; game(9) is the 9th in the window
  const r = checkGoal(spec('goals_total', 8), ev(g), NOW_AFTER)
  assert.equal(r.result, 'met')
  assert.equal(r.evidence?.goals, 8)
  assert.equal(r.evidence.games, 8)
})

void test('the window closes after 21 days; later games do not count', () => {
  const g = [...games(4, () => ({ goals: 1 })), { ...game(0, { goals: 40 }), playedAt: at(21.5) }]
  const r = checkGoal(spec('goals_total', 4), ev(g), NOW_AFTER)
  assert.equal(r.result, 'met')
  assert.equal(r.evidence?.endedBy, 'days')
  assert.equal(r.evidence.goals, 4)
})

void test('time has not run out yet: 4 games and day 20 is still pending', () => {
  const r = checkGoal(spec('goals_total', 4), ev(games(4, () => ({ goals: 1 }))), new Date(at(20)))
  assert.equal(r.result, 'pending')
})

void test('fewer than 3 counted games at the window end is void', () => {
  const r = checkGoal(spec('goals_total', 1), ev(games(2, () => ({ goals: 5 }))), NOW_AFTER)
  assert.equal(r.result, 'void')
  assert.ok(r.evidence)
  assert.equal(r.evidence.games, 2)
  const none = checkGoal(spec('points_pg', 1), ev([]), NOW_AFTER)
  assert.equal(none.result, 'void')
})

void test('exactly 3 counted games at the window end is enough', () => {
  const r = checkGoal(spec('goals_total', 3), ev(games(3, () => ({ goals: 1 }))), NOW_AFTER)
  assert.equal(r.result, 'met')
})

// --- kinds ---

void test('points_pg: met, partly (90% of target), missed', () => {
  const run = (assists: number) =>
    checkGoal(
      spec('points_pg', 1.8),
      ev(games(8, (i) => ({ assists: i < assists ? 2 : 1 }))),
      NOW_AFTER,
    )
  // total points = 8 + assists-with-2 count; per game = total / 8
  assert.equal(run(7).result, 'met') // 15/8 = 1.875
  assert.equal(run(6).result, 'partly') // 14/8 = 1.75: 97%
  const low = checkGoal(spec('points_pg', 1.8), ev(games(8, () => ({ assists: 1 }))), NOW_AFTER)
  assert.equal(low.result, 'missed') // 1.0 < 1.62
  const edge = checkGoal(
    spec('points_pg', 2),
    ev(games(10, (i) => ({ goals: i < 9 ? 1 : 0 })).slice(0, 8)),
    NOW_AFTER,
  )
  assert.equal(edge.result, 'missed') // 1.0 of 2.0
})

void test('goals_total, assists_total, points_total: met, partly, missed, void', () => {
  const g = (n: number) => games(8, (i) => ({ goals: i < n ? 1 : 0, assists: i < n ? 1 : 0 }))
  const nine = games(8, (i) => ({ goals: i === 0 ? 2 : 1, assists: i === 0 ? 2 : 1 }))
  for (const [kind, key] of [
    ['goals_total', 'goals'],
    ['assists_total', 'assists'],
  ] as const) {
    assert.equal(checkGoal(spec(kind, 6), ev(g(6)), NOW_AFTER).result, 'met', key)
    assert.equal(checkGoal(spec(kind, 10), ev(nine), NOW_AFTER).result, 'partly', key) // 9 >= 9
    assert.equal(checkGoal(spec(kind, 6), ev(g(4)), NOW_AFTER).result, 'missed', key)
    assert.equal(checkGoal(spec(kind, 6), ev(g(4).slice(0, 2)), NOW_AFTER).result, 'void', key)
  }
  assert.equal(checkGoal(spec('points_total', 12), ev(g(6)), NOW_AFTER).result, 'met')
  assert.equal(checkGoal(spec('points_total', 13), ev(g(6)), NOW_AFTER).result, 'partly') // 12 >= 11.7
  assert.equal(checkGoal(spec('points_total', 12), ev(g(5)), NOW_AFTER).result, 'missed') // 10 < 10.8
})

void test('save_pct: saves over shots against, goalie games only', () => {
  const g = (saves: number, sa: number) =>
    games(8, () => ({ position: 'G' as const, saves, shotsAgainst: sa }))
  assert.equal(checkGoal(spec('save_pct', 0.9), ev(g(27, 30)), NOW_AFTER).result, 'met') // .900 exactly
  assert.equal(checkGoal(spec('save_pct', 0.9), ev(g(26, 30)), NOW_AFTER).result, 'partly') // .867 >= .81
  assert.equal(checkGoal(spec('save_pct', 0.9), ev(g(20, 30)), NOW_AFTER).result, 'missed') // .667
  const r = checkGoal(spec('save_pct', 0.9), ev(g(27, 30)), NOW_AFTER)
  assert.equal(r.evidence?.saves, 27 * 8)
  assert.equal(r.evidence.shotsAgainst, 30 * 8)
  assert.ok(Math.abs((r.evidence.actual ?? 0) - 0.9) < 1e-9)
})

void test('save_pct: skater games do not count; no shots at all is void', () => {
  const mix = [
    ...games(3, () => ({ position: 'G' as const, saves: 9, shotsAgainst: 10 })),
    ...games(3, () => ({ position: 'F' as const, saves: 0, shotsAgainst: 0 })).map((x, i) => ({
      ...x,
      playedAt: at(2 + i * 0.5),
    })),
  ]
  const r = checkGoal(spec('save_pct', 0.9), ev(mix), NOW_AFTER)
  assert.equal(r.result, 'met')
  assert.ok(r.evidence)
  assert.equal(r.evidence.games, 3)
  const none = checkGoal(
    spec('save_pct', 0.9),
    ev(games(8, () => ({ position: 'G' as const }))),
    NOW_AFTER,
  )
  assert.equal(none.result, 'void')
  const fewG = checkGoal(
    spec('save_pct', 0.9),
    ev(games(2, () => ({ position: 'G' as const, saves: 9, shotsAgainst: 10 }))),
    NOW_AFTER,
  )
  assert.equal(fewG.result, 'void')
})

void test('position: share of the window at the named group', () => {
  const g = (d: number) => games(8, (i) => ({ position: i < d ? ('D' as const) : ('F' as const) }))
  const s = spec('position', 0.75, { group: 'D' })
  assert.equal(checkGoal(s, ev(g(6)), NOW_AFTER).result, 'met') // 6 of 8
  assert.equal(checkGoal(s, ev(g(5)), NOW_AFTER).result, 'missed') // .625 < .675
  assert.equal(checkGoal(s, ev(g(3)), NOW_AFTER).result, 'missed')
  assert.equal(checkGoal(s, ev(g(8)), NOW_AFTER).result, 'met')
  // with a 10 game window, 9 of 10 against a target of 100% is 90%: partly
  const ten = spec('position', 1, { group: 'D', games: 10 })
  const g10 = games(10, (i) => ({ position: i < 9 ? ('D' as const) : ('F' as const) }))
  assert.equal(checkGoal(ten, ev(g10), NOW_AFTER).result, 'partly')
  const r = checkGoal(s, ev(g(6)), NOW_AFTER)
  assert.deepEqual(r.evidence?.groupGames, { F: 2, D: 6, G: 0 })
  assert.equal(r.evidence.actual, 0.75)
})

void test('position without a group is void (a bad spec never meets)', () => {
  assert.equal(checkGoal(spec('position', 0.5), ev(games(8)), NOW_AFTER).result, 'void')
})

void test('games_played: a count; low attendance is missed, not void', () => {
  const s = spec('games_played', 6)
  assert.equal(checkGoal(s, ev(games(8)), NOW_EARLY).result, 'met') // 8 games ends the window
  assert.equal(checkGoal(s, ev(games(6)), NOW_AFTER).result, 'met')
  assert.equal(checkGoal(s, ev(games(5)), NOW_AFTER).result, 'missed') // 5 < 5.4
  const big = spec('games_played', 10, { games: 12 })
  assert.equal(checkGoal(big, ev(games(9)), NOW_AFTER).result, 'partly') // 9 >= 9
  assert.equal(checkGoal(s, ev(games(4)), NOW_AFTER).result, 'missed')
  assert.equal(checkGoal(s, ev(games(1)), NOW_AFTER).result, 'missed')
  assert.equal(checkGoal(s, ev([]), NOW_AFTER).result, 'missed')
})

void test('pim_max: lower is better; the direction of partly is reversed', () => {
  const g = (pim: number) => games(8, (i) => ({ pim: i === 0 ? pim : 0 }))
  const s = spec('pim_max', 10)
  assert.equal(checkGoal(s, ev(g(0)), NOW_AFTER).result, 'met')
  assert.equal(checkGoal(s, ev(g(10)), NOW_AFTER).result, 'met') // at the ceiling
  assert.equal(checkGoal(s, ev(g(11)), NOW_AFTER).result, 'partly') // 11 <= 10/0.9 = 11.1
  assert.equal(checkGoal(s, ev(g(12)), NOW_AFTER).result, 'missed')
  assert.equal(checkGoal(s, ev(g(40)), NOW_AFTER).result, 'missed')
})

void test('pim_max with a target of 0 needs a clean window', () => {
  const s = spec('pim_max', 0)
  assert.equal(checkGoal(s, ev(games(8)), NOW_AFTER).result, 'met')
  assert.equal(
    checkGoal(s, ev(games(8, (i) => ({ pim: i === 3 ? 2 : 0 }))), NOW_AFTER).result,
    'missed',
  )
})

void test('pim_max: fewer than 3 games is void', () => {
  assert.equal(checkGoal(spec('pim_max', 10), ev(games(2)), NOW_AFTER).result, 'void')
})

void test('input order does not matter and the evidence is not changed', () => {
  const g = games(8, (i) => ({ goals: i % 3 }))
  const e = ev(g)
  const copy = structuredClone(e)
  const forward = checkGoal(spec('goals_total', 8), e, NOW_AFTER)
  const shuffled = checkGoal(spec('goals_total', 8), ev([...g].reverse()), NOW_AFTER)
  assert.deepEqual(shuffled, forward)
  assert.deepEqual(e, copy)
})

void test('a bad from_at never closes a goal', () => {
  const r = checkGoal(spec('goals_total', 1), { fromAt: 'not a date', games: games(8) }, NOW_AFTER)
  assert.equal(r.result, 'pending')
})

// --- plan ---

function open(id: number, over: Partial<OpenGoal> = {}): OpenGoal {
  return { id, status: 'active', spec: spec('goals_total', 6), pressLevel: 'full', ...over }
}

void test('planGoalChecks closes a finished goal once and skips pending, closed and unknown goals', () => {
  const evidence = new Map<number, GoalEvidence>([
    [1, ev(games(8, () => ({ goals: 1 })))],
    [2, ev(games(3, () => ({ goals: 1 })))], // pending
    [4, ev(games(8, () => ({ goals: 1 })))],
  ])
  const goals = [
    open(1),
    open(2),
    open(3), // no evidence
    open(4, { status: 'met' }), // already closed
    open(5, { status: 'declined' }),
  ]
  const updates = planGoalChecks(goals, evidence, NOW_AFTER)
  assert.equal(updates.length, 2) // goal 1 met; goal 2 void? 3 games, time ran out (day 30) -> missed
  const u1 = must(updates.find((u) => u.id === 1))
  assert.equal(u1.status, 'met')
  assert.equal(u1.goodwillDelta, 1)
  assert.equal(u1.word, 'goal_met')
  assert.equal(u1.checkedAt, NOW_AFTER.toISOString())
  assert.equal(u1.result?.goals, 8)
  const u2 = must(updates.find((u) => u.id === 2))
  assert.equal(u2.status, 'missed')
  assert.equal(u2.goodwillDelta, -1)
})

void test('a closed goal never changes on a second plan (I12)', () => {
  const evidence = new Map([[1, ev(games(8, () => ({ goals: 1 })))]])
  const first = planGoalChecks([open(1)], evidence, NOW_AFTER)
  assert.equal(first.length, 1)
  // the service writes the status; a second pass with MORE games or a later time changes nothing
  const closed = open(1, { status: must(first[0]).status as OpenGoal['status'] })
  const later = new Map([[1, ev(games(8, () => ({ goals: 0 })))]])
  assert.deepEqual(planGoalChecks([closed], later, new Date(at(60))), [])
})

void test('good will from each result: met +1, partly 0, missed -1, void 0', () => {
  const g = (goalsPerGame: number, n = 8) => ev(games(n, () => ({ goals: goalsPerGame })))
  const plan = (e: GoalEvidence, target = 8) =>
    must(
      planGoalChecks(
        [open(1, { spec: spec('goals_total', target) })],
        new Map([[1, e]]),
        NOW_AFTER,
      )[0],
    )
  assert.equal(plan(g(1)).goodwillDelta, 1)
  const nine = ev(games(8, (i) => ({ goals: i === 0 ? 2 : 1 }))) // 9 goals
  assert.equal(plan(nine, 10).goodwillDelta, 0) // 9 of 10: partly
  assert.equal(plan(nine, 10).status, 'partly')
  assert.equal(plan(g(0)).goodwillDelta, -1)
  assert.equal(plan(g(1, 2)).goodwillDelta, 0) // void
  assert.equal(plan(g(1, 2)).status, 'void')
})

void test('"Go easy": a missed goal gets the soft key, never the scolding one', () => {
  const evidence = new Map([[1, ev(games(8))]])
  const easy = must(planGoalChecks([open(1, { pressLevel: 'easy' })], evidence, NOW_AFTER)[0])
  assert.equal(easy.status, 'missed')
  assert.equal(easy.word, 'goal_missed_soft')
  const full = must(planGoalChecks([open(1)], evidence, NOW_AFTER)[0])
  assert.equal(full.word, 'goal_missed')
})

void test('"Leave me out": an open goal becomes void, with no words and no good will', () => {
  const evidence = new Map([[1, ev(games(8, () => ({ goals: 1 })))]])
  for (const status of ['active', 'proposed'] as const) {
    const u = planGoalChecks([open(1, { status, pressLevel: 'out' })], evidence, NOW_EARLY)
    assert.equal(u.length, 1)
    assert.equal(must(u[0]).status, 'void')
    assert.equal(must(u[0]).word, null)
    assert.equal(must(u[0]).goodwillDelta, 0)
    assert.equal(must(u[0]).result, null)
  }
  // with no evidence at all
  assert.equal(
    planGoalChecks([open(1, { pressLevel: 'out' })], new Map(), NOW_EARLY)[0]?.status,
    'void',
  )
})

void test('a proposed goal (not started) with a normal press level is left alone', () => {
  assert.deepEqual(
    planGoalChecks([open(1, { status: 'proposed' })], new Map([[1, ev(games(8))]]), NOW_AFTER),
    [],
  )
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

const KINDS: GoalKind[] = [
  'points_pg',
  'goals_total',
  'assists_total',
  'points_total',
  'save_pct',
  'position',
  'games_played',
  'pim_max',
]

function randomCase(rnd: () => number) {
  const kind = must(KINDS[Math.floor(rnd() * KINDS.length)])
  const n = Math.floor(rnd() * 12)
  const g: CountedGame[] = Array.from({ length: n }, (_, i) => {
    const pos = must((['F', 'D', 'G'] as const)[Math.floor(rnd() * 3)])
    const sa = pos === 'G' ? 10 + Math.floor(rnd() * 25) : 0
    return {
      playedAt: at(i * 1.7 + rnd()),
      goals: Math.floor(rnd() * 4),
      assists: Math.floor(rnd() * 4),
      pim: Math.floor(rnd() * 6),
      position: pos,
      saves: pos === 'G' ? Math.floor(rnd() * (sa + 1)) : 0,
      shotsAgainst: sa,
    }
  })
  const target =
    kind === 'points_pg'
      ? Math.round(rnd() * 400) / 100
      : kind === 'save_pct'
        ? Math.round(rnd() * 1000) / 1000
        : kind === 'position'
          ? Math.floor(rnd() * 9) / 8
          : Math.floor(rnd() * 14)
  const s = spec(
    kind,
    target,
    kind === 'position' ? { group: must((['F', 'D', 'G'] as const)[Math.floor(rnd() * 3)]) } : {},
  )
  const now = new Date(at(rnd() * 40))
  return { s, g, now }
}

void test('property: the same games give the same result, in any input order', () => {
  const rnd = mulberry32(1212)
  for (let i = 0; i < 3000; i++) {
    const { s, g, now } = randomCase(rnd)
    const a = checkGoal(s, ev(g), now)
    assert.deepEqual(checkGoal(s, ev(g), now), a)
    assert.deepEqual(checkGoal(s, ev([...g].reverse()), now), a)
  }
})

void test('property: a result that is closed does not change when later games arrive', () => {
  const rnd = mulberry32(99)
  for (let i = 0; i < 3000; i++) {
    const { s, g, now } = randomCase(rnd)
    const a = checkGoal(s, ev(g), now)
    if (a.result === 'pending') continue
    const lateGames = Array.from({ length: 5 }, (_, k) => ({
      ...game(0, { goals: 9, assists: 9, pim: 0, position: 'F' as const }),
      playedAt: at(100 + k),
    }))
    const b = checkGoal(s, ev([...g, ...lateGames]), new Date(at(200)))
    assert.deepEqual(b, a)
  }
})

const RANK: Record<string, number> = { missed: 0, partly: 1, met: 2 }

void test('property: more production never lowers the result; more penalty minutes never raise it', () => {
  const rnd = mulberry32(4242)
  let compared = 0
  for (let i = 0; i < 4000; i++) {
    const { s, g, now } = randomCase(rnd)
    if (g.length < 3) continue
    const a = checkGoal(s, ev(g), now)
    if (a.result !== 'met' && a.result !== 'partly' && a.result !== 'missed') continue
    const bump = (x: CountedGame): CountedGame => ({ ...x })
    let g2: CountedGame[] | null = null
    if (s.kind === 'goals_total' || s.kind === 'points_total' || s.kind === 'points_pg')
      g2 = g.map((x, k) => (k === 0 ? { ...bump(x), goals: x.goals + 2 } : x))
    if (s.kind === 'assists_total')
      g2 = g.map((x, k) => (k === 0 ? { ...bump(x), assists: x.assists + 2 } : x))
    if (s.kind === 'pim_max') {
      const worse = g.map((x, k) => (k === 0 ? { ...x, pim: x.pim + 3 } : x))
      const b = checkGoal(s, ev(worse), now)
      assert.ok(b.result !== 'void')
      assert.ok(must(RANK[b.result]) <= must(RANK[a.result]), `pim case ${String(i)}`)
      compared++
      continue
    }
    if (!g2) continue
    const b = checkGoal(s, ev(g2), now)
    // bumping the first game only changes the window when that game is inside it; it always is (first game)
    assert.ok(must(RANK[b.result]) >= must(RANK[a.result]), `case ${String(i)} ${s.kind}`)
    compared++
  }
  assert.ok(compared > 500, `compared ${String(compared)}`)
})

void test('property: planning twice with the closed status applied yields nothing the second time', () => {
  const rnd = mulberry32(8)
  for (let i = 0; i < 1500; i++) {
    const { s, g, now } = randomCase(rnd)
    const press = must((['full', 'easy', 'out'] as const)[Math.floor(rnd() * 3)])
    const goals = [open(1, { spec: s, pressLevel: press })]
    const evidence = new Map([[1, ev(g)]])
    const first = planGoalChecks(goals, evidence, now)
    for (const u of first) {
      assert.ok(['met', 'partly', 'missed', 'void'].includes(u.status))
      const closed = [{ ...must(goals[0]), status: u.status }] as OpenGoal[]
      assert.deepEqual(planGoalChecks(closed, evidence, new Date(now.getTime() + 9 * DAY)), [])
    }
  }
})
