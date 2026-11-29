import test from 'node:test'
import assert from 'node:assert/strict'
import type { TitleLine } from './history.ts'
import {
  AI_GOALIE_CAP_MAX,
  AI_GOALIE_CAP_MIN,
  CAP_LIMIT,
  ELC_MAX_CAP_HIT,
  MAX_CAP_HIT,
  MAX_VALUE,
  MAX_SEASONS,
  MIN_CAP_HIT,
  capForValue,
  entryCap,
  playerRole,
  seasonsForValue,
  standardType,
  valueOf,
  whyStandard,
} from './size.ts'

const line = (over: Partial<TitleLine>): TitleLine => ({
  titleOrder: 26,
  skaterGp: 0,
  points: 0,
  goalieGp: 0,
  goalieWins: null,
  savePct: null,
  position: null,
  source: 'ea',
  ...over,
})

void test('NHL cap numbers of 2026-27', () => {
  assert.equal(CAP_LIMIT, 104_000_000)
  assert.equal(MIN_CAP_HIT, 850_000)
  assert.equal(MAX_CAP_HIT, 20_800_000)
  assert.equal(MAX_CAP_HIT / CAP_LIMIT, 0.2)
  assert.equal(ELC_MAX_CAP_HIT, 1_000_000)
})

void test('every value gives a cap hit inside the NHL range, in $25K steps, rising with value', () => {
  let last = 0
  for (let v = 0; v <= 1.0001; v += 0.01) {
    const cap = capForValue(v)
    assert.ok(cap >= MIN_CAP_HIT && cap <= MAX_CAP_HIT, `cap ${String(cap)} at value ${String(v)}`)
    assert.equal(cap % 25_000, 0)
    assert.ok(cap >= last)
    last = cap
  }
  assert.equal(capForValue(-3), MIN_CAP_HIT)
  assert.equal(capForValue(9), capForValue(1))
  // The club's best lands in Matthews/Makar territory, never above the maximum; a goalie tops out lower.
  assert.ok(capForValue(1) >= 13_000_000 && capForValue(1) <= 20_800_000)
  assert.ok(capForValue(1, 'goalie') < capForValue(1))
  // Depth $850K to $2M, solid regulars $3M to $9M.
  assert.ok(capForValue(0.1) <= 2_000_000)
  assert.ok(capForValue(0.55) >= 3_000_000 && capForValue(0.55) <= 9_000_000)
})

void test('terms are 1 to 7 seasons, longer for a higher value', () => {
  assert.equal(seasonsForValue(0), 1)
  assert.equal(seasonsForValue(1), MAX_SEASONS)
  assert.ok(seasonsForValue(0.5) > seasonsForValue(0.2))
  for (let v = -1; v <= 2; v += 0.05) {
    const s = seasonsForValue(v)
    assert.ok(s >= 1 && s <= 7 && Number.isInteger(s))
  }
})

void test('entry-level deals are $850K to $1M', () => {
  assert.equal(entryCap(0), 850_000)
  assert.equal(entryCap(1), 1_000_000)
  for (let v = 0; v <= 1; v += 0.05) {
    const cap = entryCap(v)
    assert.ok(cap >= 850_000 && cap <= 1_000_000)
  }
})

void test('depth players sign two-way deals, the rest one-way', () => {
  assert.equal(standardType(0.05), 'two-way')
  assert.equal(standardType(0.6), 'one-way')
})

void test('skater value: points per game weighted by title, games count, a small sample counts less', () => {
  const star = valueOf([line({ skaterGp: 600, points: 1400 })])
  assert.equal(star.role, 'skater')
  assert.ok(Math.abs((star.ppg ?? 0) - 1400 / 600) < 1e-9)
  const tiny = valueOf([line({ skaterGp: 6, points: 14 })])
  assert.ok(tiny.value < star.value)
  assert.ok(valueOf([line({ skaterGp: 600, points: 700 })]).value < star.value)
  // Newer titles count more: the same two titles in the other order give a different weight.
  const old = line({ titleOrder: 22, skaterGp: 500, points: 500 })
  const recent = line({ titleOrder: 26, skaterGp: 500, points: 1200 })
  const weighted = valueOf([old, recent])
  const flat = (500 + 1200) / 1000
  assert.ok((weighted.ppg ?? 0) > flat)
  assert.equal(weighted.titles, 2)
  assert.equal(valueOf([]).value, 0)
})

void test('goalie value: save percentage, wins and games', () => {
  const good = valueOf([line({ goalieGp: 150, goalieWins: 100, savePct: 80 })])
  const poor = valueOf([line({ goalieGp: 150, goalieWins: 40, savePct: 66 })])
  assert.equal(good.role, 'goalie')
  assert.ok(good.value > poor.value)
  assert.equal(good.savePct, 80)
  assert.ok(Math.abs((good.winRate ?? 0) - 100 / 150) < 1e-9)
  // No wins known (the archive): the save percentage stands in.
  const archive = valueOf([line({ goalieGp: 150, savePct: 80 })])
  assert.equal(archive.winRate, null)
  assert.ok(archive.value > poor.value)
})

void test('role: goalie when more games were in goal', () => {
  assert.equal(playerRole([line({ skaterGp: 46, goalieGp: 59 })]), 'goalie')
  assert.equal(playerRole([line({ skaterGp: 531, goalieGp: 22 })]), 'skater')
})

void test('the why text carries the numbers the rule used', () => {
  const f = valueOf([line({ skaterGp: 600, points: 1400 })])
  const cap = capForValue(f.value)
  const seasons = seasonsForValue(f.value)
  const why = whyStandard(f, cap, seasons, 'Whole known history')
  assert.match(
    why,
    /2\.33 points per game over 600 skater games \(judged as a forward\) in 1 title/,
  )
  assert.match(why, new RegExp(`value ${f.value.toFixed(2)} of 1`))
  assert.match(why, new RegExp(`for ${String(seasons)} seasons?\\.`))
})

void test('position-aware value: a defenceman is judged against defencemen, not against forwards', () => {
  // The same 1,800 games at 1.96 points per game.
  const career = [line({ titleOrder: 26, skaterGp: 1800, points: 3530 })]
  const asForward = valueOf(career, 'F')
  const asDefence = valueOf(career, 'D')
  assert.equal(asDefence.group, 'D')
  assert.ok(
    asDefence.value > asForward.value + 0.3,
    `${String(asDefence.value)} vs ${String(asForward.value)}`,
  )
  // As a forward 1.96 is a mid-tier $4M-ish player; as a defenceman he is in the club's top tier.
  assert.ok(capForValue(asForward.value) < 7_000_000)
  assert.ok(
    capForValue(asDefence.value) >= 10_000_000 && capForValue(asDefence.value) <= 15_000_000,
  )
  // A forward and a defenceman with the same points per game: the defenceman is worth more.
  const same = [line({ skaterGp: 600, points: 1000 })]
  assert.ok(valueOf(same, 'D').value > valueOf(same, 'F').value)
  // The default group is forwards, and the why names the group.
  assert.equal(valueOf(same).group, 'F')
  assert.match(
    whyStandard(asDefence, capForValue(asDefence.value), 6, 'Whole known history'),
    /judged as a defenceman/,
  )
})

void test('nobody is a perfect 1: the value tops out at MAX_VALUE', () => {
  const huge = valueOf([line({ skaterGp: 5000, points: 20000 })], 'F')
  assert.equal(huge.value, MAX_VALUE)
  assert.ok(capForValue(huge.value) <= 15_000_000)
})

void test('AI goalie cap: $2M to $3M, sized by its own goalie stats inside the band', () => {
  const good = valueOf([line({ goalieGp: 150, goalieWins: 100, savePct: 80 })])
  const poor = valueOf([line({ goalieGp: 150, goalieWins: 40, savePct: 66 })])
  const goodCap = capForValue(good.value, 'goalie', true)
  const poorCap = capForValue(poor.value, 'goalie', true)
  for (const cap of [
    goodCap,
    poorCap,
    capForValue(0, 'goalie', true),
    capForValue(1, 'goalie', true),
  ]) {
    assert.ok(cap >= AI_GOALIE_CAP_MIN && cap <= AI_GOALIE_CAP_MAX, String(cap))
    assert.equal(cap % 25_000, 0)
  }
  assert.ok(goodCap > poorCap)
  assert.equal(capForValue(0, 'goalie', true), 2_000_000)
  assert.ok(capForValue(good.value, 'goalie', false) > AI_GOALIE_CAP_MAX)
})
