import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  EVENT_POINTS,
  REL_LEVELS,
  REL_MAX_POINTS,
  REL_THRESHOLDS,
  addedTotal,
  clampToRange,
  decayHalfLifeDays,
  decayedPoints,
  eventPoints,
  leanOf,
  levelForPress,
  matchesTaste,
  relAtLeast,
  relLevelAt,
  relLevelOf,
  repairFactor,
  stepFactor,
} from './relationships.js'
import { REPORTERS, REPORTER_IDS } from './reporters.js'

const T0 = new Date('2026-11-14T12:00:00Z')
const after = (days: number) => new Date(T0.getTime() + days * 86_400_000)

void test('favour points fade by half every 7 days; feud points fade slower the deeper the beef', () => {
  assert.equal(decayedPoints(8, T0, T0), 8)
  assert.ok(Math.abs(decayedPoints(8, T0, after(7)) - 4) < 1e-9)
  assert.ok(Math.abs(decayedPoints(8, T0, after(14)) - 2) < 1e-9)
  // Feud side: half-life 21 days at a simmer, 30 at a feud, 60 at open war, joined by straight lines.
  assert.equal(decayHalfLifeDays(5), 7)
  assert.equal(decayHalfLifeDays(-1), 21)
  assert.equal(decayHalfLifeDays(-2), 21)
  assert.equal(decayHalfLifeDays(-5), 30)
  assert.equal(decayHalfLifeDays(-10), 60)
  assert.equal(decayHalfLifeDays(-12), 60)
  assert.ok(Math.abs(decayHalfLifeDays(-3.5) - 25.5) < 1e-9)
  assert.ok(Math.abs(decayedPoints(-5, T0, after(30)) + 2.5) < 1e-9)
  assert.ok(Math.abs(decayedPoints(-10, T0, after(60)) + 5) < 1e-9)
  assert.ok(Math.abs(decayedPoints(-2, T0, after(21)) + 1) < 1e-9)
  // A clock that runs backwards never raises the points.
  assert.equal(decayedPoints(-8, T0, after(-1)), -8)
})

void test('days until a feud reads neutral (|points| under 2): simmer weeks, feud weeks, war months', () => {
  const daysToNeutral = (points: number): number => {
    let d = 0
    while (Math.abs(decayedPoints(points, T0, after(d))) >= REL_THRESHOLDS.simmering) d++
    return d
  }
  // Old rule (7-day half-life): -3 -> 4 days, -6 -> 11, -12 -> 18.
  const table = { simmer: daysToNeutral(-3), feud: daysToNeutral(-6), war: daysToNeutral(-12) }
  assert.ok(table.simmer >= 10 && table.simmer <= 21, `simmer ${table.simmer}`)
  assert.ok(table.feud >= 42 && table.feud <= 63, `feud ${table.feud}`)
  assert.ok(table.war >= 90, `war ${table.war}`)
})

void test('the fade is smooth and falling: more negative stays more negative, no step at a level border', () => {
  for (let p = -12; p < -0.1; p += 0.1) {
    for (const d of [1, 10, 40, 100]) {
      assert.ok(decayedPoints(p, T0, after(d)) <= decayedPoints(p + 0.05, T0, after(d)) + 1e-9)
    }
  }
  let prev = decayedPoints(-12, T0, T0)
  for (let d = 0.25; d <= 200; d += 0.25) {
    const now = decayedPoints(-12, T0, after(d))
    assert.ok(now >= prev - 1e-12, `rises at day ${d}`)
    assert.ok(now - prev < 0.2, `jumps at day ${d}`)
    prev = now
  }
})

void test('repair counts less on a feud: x1 at a simmer, x0.5 at a feud, x0.33 at war; insults never', () => {
  assert.equal(repairFactor(0, 1), 1)
  assert.equal(repairFactor(3, 1), 1)
  assert.equal(repairFactor(-2, 1), 1)
  assert.equal(repairFactor(-5, 1), 0.5)
  assert.equal(repairFactor(-10, 1), 0.33)
  assert.equal(repairFactor(-12, 1), 0.33)
  assert.equal(repairFactor(-5, -3), 1)
  // addedTotal fades, cuts the repair, caps.
  assert.equal(addedTotal(null, T0, 2), 2)
  assert.ok(Math.abs(addedTotal({ points: -5, lastEventAt: T0 }, T0, 2) + 4) < 1e-9)
  assert.ok(Math.abs(addedTotal({ points: -10, lastEventAt: T0 }, T0, 2) + 9.34) < 1e-9)
  assert.equal(addedTotal({ points: -11, lastEventAt: T0 }, T0, -5), -REL_MAX_POINTS)
  assert.equal(addedTotal({ points: 11, lastEventAt: T0 }, T0, 5), REL_MAX_POINTS)
})

void test('a grave abuse is a feud at once for every reporter that can feud, and never for Rink', () => {
  assert.equal(EVENT_POINTS.insultSevere, -8)
  for (const id of REPORTER_IDS) {
    if (id === 'rink') {
      assert.equal(eventPoints(id, 'insultSevere'), 0)
      continue
    }
    assert.equal(eventPoints(id, 'insultSevere'), -8, id)
    const row = { points: eventPoints(id, 'insultSevere'), lastEventAt: T0 }
    // At least a feud, or the deepest level the reporter's range allows (Voss stops higher).
    const level = relLevelAt(row, id, T0)
    const reach = clampToRange('feud', REPORTERS[id].range)
    assert.ok(relAtLeast(reach, level) && level !== 'neutral', `${id} reads ${level}`)
  }
})

void test('points never exceed the cap on either side', () => {
  assert.equal(decayedPoints(500, T0, T0), REL_MAX_POINTS)
  assert.equal(decayedPoints(-500, T0, T0), -REL_MAX_POINTS)
})

void test('the signed scale maps to seven levels at the thresholds, both ways', () => {
  assert.deepEqual(
    [...REL_LEVELS],
    ['war', 'feud', 'simmering', 'neutral', 'warm', 'fan', 'glazing'],
  )
  assert.equal(relLevelOf(0), 'neutral')
  assert.equal(relLevelOf(1.99), 'neutral')
  assert.equal(relLevelOf(-1.99), 'neutral')
  assert.equal(relLevelOf(-REL_THRESHOLDS.simmering), 'simmering')
  assert.equal(relLevelOf(-4.99), 'simmering')
  assert.equal(relLevelOf(-REL_THRESHOLDS.feud), 'feud')
  assert.equal(relLevelOf(-9.99), 'feud')
  assert.equal(relLevelOf(-REL_THRESHOLDS.war), 'war')
  assert.equal(relLevelOf(-REL_MAX_POINTS), 'war')
  assert.equal(relLevelOf(REL_THRESHOLDS.warm), 'warm')
  assert.equal(relLevelOf(4.99), 'warm')
  assert.equal(relLevelOf(REL_THRESHOLDS.fan), 'fan')
  assert.equal(relLevelOf(9.99), 'fan')
  assert.equal(relLevelOf(REL_THRESHOLDS.glazing), 'glazing')
  assert.equal(relLevelOf(REL_MAX_POINTS), 'glazing')
})

void test('T5 thresholds are kept on the negative side (-2 / -5 / -10)', () => {
  assert.deepEqual([REL_THRESHOLDS.simmering, REL_THRESHOLDS.feud, REL_THRESHOLDS.war], [2, 5, 10])
  // A stored T5 value (positive 6) becomes -6 in migration 0078: a feud.
  assert.equal(relLevelOf(-6), 'feud')
})

void test('one number: a reporter cannot feud and glaze the same player at once', () => {
  // Glazed (+10), then three strong insults (-6) land on the same number.
  const total = 10 + 3 * EVENT_POINTS.insultStrong
  assert.equal(relLevelOf(total), 'neutral')
  assert.equal(relLevelOf(10 + EVENT_POINTS.insultStrong), 'fan')
  assert.ok(relAtLeast('glazing', 'warm'))
  assert.ok(!relAtLeast('feud', 'neutral'))
})

void test('a feud cools off slowly, a glaze cools off fast: war steps down over weeks, a glaze in days', () => {
  const war = { points: -10, lastEventAt: T0 }
  // Pettibone (floor war) shows the full ladder.
  assert.equal(relLevelAt(war, 'pettibone', T0), 'war')
  const w12 = { points: -12, lastEventAt: T0 }
  assert.equal(relLevelAt(w12, 'pettibone', after(7)), 'war')
  assert.equal(relLevelAt(w12, 'pettibone', after(30)), 'feud')
  assert.equal(relLevelAt(w12, 'pettibone', after(120)), 'simmering')
  assert.equal(relLevelAt(w12, 'pettibone', after(300)), 'neutral')
  const glaze = { points: 10, lastEventAt: T0 }
  assert.equal(relLevelAt(glaze, 'vale', T0), 'glazing')
  assert.equal(relLevelAt(glaze, 'vale', after(7)), 'fan')
  assert.equal(relLevelAt(glaze, 'vale', after(35)), 'neutral')
})

void test('dispositions scale the steps and give a lean', () => {
  assert.equal(stepFactor('up', 2), 1.5)
  assert.equal(stepFactor('up', -2), 0.5)
  assert.equal(stepFactor('down', 2), 0.5)
  assert.equal(stepFactor('down', -2), 1.5)
  assert.equal(stepFactor('up', 0), 1)
  assert.equal(leanOf(2), 1)
  assert.equal(leanOf(-2), -1)
  // Vale (+2) takes a thank-you as 1.5, Pettibone (-2) as 0.5.
  assert.equal(eventPoints('vale', 'praiseNice'), 1.5)
  assert.equal(eventPoints('pettibone', 'praiseNice'), 0.5)
  // And the reverse for an insult.
  assert.equal(eventPoints('vale', 'insultMild'), -0.5)
  assert.equal(eventPoints('pettibone', 'insultMild'), -1.5)
  assert.equal(eventPoints('barlow', 'insultStrong'), -3)
})

void test('a homer glazes easily and a critic almost never', () => {
  // One compliment (nice) plus the lean: Vale is warm at once, Pettibone is not.
  const vale = { points: eventPoints('vale', 'praiseNice'), lastEventAt: T0 }
  const gord = { points: eventPoints('pettibone', 'praiseNice'), lastEventAt: T0 }
  assert.equal(relLevelAt(vale, 'vale', T0), 'warm')
  assert.equal(relLevelAt(gord, 'pettibone', T0), 'neutral')
  // Three glowing compliments: Vale glazing-capable (7.5 = fan at most from points, range allows glazing).
  const gush = { points: 4 * eventPoints('vale', 'praiseGlowing'), lastEventAt: T0 }
  assert.equal(relLevelAt(gush, 'vale', T0), 'glazing')
  // Pettibone has a ceiling: he cannot get past warm, whatever the points.
  assert.equal(relLevelAt({ points: 12, lastEventAt: T0 }, 'pettibone', T0), 'warm')
})

void test('Father Rink never goes below neutral (hard rule)', () => {
  assert.equal(REPORTERS.rink.range.floor, 'neutral')
  // No negative event is worth anything for Rink.
  assert.equal(eventPoints('rink', 'insultMild'), 0)
  assert.equal(eventPoints('rink', 'insultStrong'), 0)
  // Even a stored negative row (T5 data mapped to the negative side) reads neutral.
  for (const points of [-1, -2, -5, -10, -12]) {
    assert.equal(relLevelAt({ points, lastEventAt: T0 }, 'rink', T0), 'neutral', `points ${points}`)
    assert.equal(relLevelAt({ points, lastEventAt: T0 }, 'rink', after(3)), 'neutral')
  }
  // He can be favourable.
  assert.equal(relLevelAt({ points: 11, lastEventAt: T0 }, 'rink', T0), 'glazing')
  assert.ok(eventPoints('rink', 'praiseNice') > 0)
})

void test('every reporter range is a real range, only Rink has a neutral floor', () => {
  for (const id of REPORTER_IDS) {
    const r = REPORTERS[id]
    assert.ok(relAtLeast(r.range.ceiling, r.range.floor), id)
    assert.ok([-2, -1, 0, 1, 2].includes(r.disposition), id)
    assert.ok(r.taste.length > 0, id)
    if (id === 'rink') continue
    assert.ok(!relAtLeast(r.range.floor, 'neutral'), `${id} can feud`)
  }
  // Pettibone and Mercer reach open war, Vale glazing.
  assert.equal(REPORTERS.pettibone.range.floor, 'war')
  assert.equal(REPORTERS.mercer.range.floor, 'war')
  assert.equal(REPORTERS.vale.range.ceiling, 'glazing')
})

void test('a step outside the range is not stored', () => {
  assert.equal(eventPoints('quill', 'praiseNice') > 0, true)
  // A reporter whose ceiling is neutral would take no positive step: none of the nine today, so pin the clamp.
  assert.equal(clampToRange('glazing', { floor: 'war', ceiling: 'warm' }), 'warm')
  assert.equal(clampToRange('war', { floor: 'feud', ceiling: 'fan' }), 'feud')
  assert.equal(clampToRange('neutral', { floor: 'neutral', ceiling: 'glazing' }), 'neutral')
})

void test('Go easy never gets the feud side, the favour side stays', () => {
  assert.equal(levelForPress('war', 'easy'), 'neutral')
  assert.equal(levelForPress('feud', 'easy'), 'neutral')
  assert.equal(levelForPress('simmering', 'easy'), 'neutral')
  assert.equal(levelForPress('glazing', 'easy'), 'glazing')
  assert.equal(levelForPress('warm', 'easy'), 'warm')
  assert.equal(levelForPress('feud', 'full'), 'feud')
})

void test('taste: a big night in the reporter taste is a hit, a quiet one is not', () => {
  const quiet = { goals: 1, assists: 0, points: 1, shots: 3, hits: 2, saves: null }
  assert.equal(matchesTaste('vale', quiet), false)
  assert.equal(matchesTaste('vale', { ...quiet, goals: 3, points: 3 }), true)
  assert.equal(matchesTaste('bergstrom', { ...quiet, shots: 9 }), true)
  assert.equal(matchesTaste('bergstrom', { ...quiet, goals: 3, points: 3 }), false)
  // Null stats (a game that ended early) never match.
  assert.equal(matchesTaste('bergstrom', { ...quiet, shots: null, hits: null }), false)
  assert.equal(matchesTaste('rink', { ...quiet, saves: 31 }), true)
})
