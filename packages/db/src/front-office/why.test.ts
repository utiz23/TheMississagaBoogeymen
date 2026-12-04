import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { ownStatsOf, STATS_MIN_GAMES, type StatsGame } from './why.js'

const game = (goals: number, assists: number, o: Partial<StatsGame> = {}): StatsGame => ({
  goals,
  assists,
  position: 'F',
  saves: 0,
  shotsAgainst: 0,
  ...o,
})
const games = (n: number, goals: number, assists: number, o: Partial<StatsGame> = {}) =>
  Array.from({ length: n }, () => game(goals, assists, o))

const skater = { role: 'skater', group: 'F', ppg: 1.9, games: 480 }
const goalie = { role: 'goalie', group: 'F', ppg: null, savePct: 88.4, games: 120 }

void test('a skater with a down year: this season against his career line', () => {
  const s = ownStatsOf(skater, games(20, 1, 0)) // 1.0 a game
  assert.deepEqual(s, { kind: 'ppg', now: 1, games: 20, usual: 1.9, direction: 'down' })
})

void test('a skater with an up year', () => {
  const s = ownStatsOf(skater, games(10, 1, 2)) // 3.0 a game
  assert.ok(s !== null)
  assert.equal(s.direction, 'up')
  assert.equal(s.now, 3)
})

void test('a small difference is level', () => {
  const s = ownStatsOf(skater, [...games(10, 1, 1), ...games(10, 1, 0)]) // 1.5 vs 1.9: down; 1.8 below
  assert.equal(s?.direction, 'down')
  const level = ownStatsOf({ ...skater, ppg: 1.5 }, [...games(10, 1, 1), ...games(10, 1, 0)])
  assert.equal(level?.direction, 'level')
})

void test('numbers are rounded to two decimals (ppg) before they are compared', () => {
  const s = ownStatsOf({ ...skater, ppg: 1.234 }, games(3, 0, 0).concat(games(MIN(), 1, 0)))
  assert.equal(s?.usual, 1.23)
})
function MIN(): number {
  return STATS_MIN_GAMES
}

void test('too few games this season: no line, nothing to say', () => {
  assert.equal(ownStatsOf(skater, games(STATS_MIN_GAMES - 1, 0, 0)), null)
})

void test('a skater line ignores goalie games and the other way round', () => {
  const mixed = [
    ...games(12, 1, 0),
    ...games(30, 0, 0, { position: 'G', saves: 20, shotsAgainst: 24 }),
  ]
  assert.equal(ownStatsOf(skater, mixed)?.games, 12)
  const g = ownStatsOf(goalie, mixed)
  assert.equal(g?.games, 30)
})

void test('a goalie: save percentage this season against his career line', () => {
  const g = ownStatsOf(goalie, games(12, 0, 0, { position: 'G', saves: 24, shotsAgainst: 30 })) // .800
  assert.deepEqual(g, { kind: 'savePct', now: 0.8, games: 12, usual: 0.884, direction: 'down' })
})

void test('unreadable inputs give null, never a guess', () => {
  assert.equal(ownStatsOf(null, games(20, 1, 1)), null)
  assert.equal(ownStatsOf({}, games(20, 1, 1)), null)
  assert.equal(ownStatsOf({ role: 'skater', ppg: null }, games(20, 1, 1)), null)
  assert.equal(ownStatsOf({ role: 'goalie', savePct: null }, games(20, 1, 1)), null)
  assert.equal(ownStatsOf({ role: 'skater', ppg: 'x' }, games(20, 1, 1)), null)
})

void test('why.ts is pure: no clock, no random, no database', () => {
  const src = readFileSync(new URL('../../src/front-office/why.ts', import.meta.url), 'utf8')
  const code = src.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '')
  assert.doesNotMatch(code, /\bDate\b|Math\.random|performance|setTimeout/)
  const froms = [...code.matchAll(/from\s+['"]([^'"]+)['"]/g)].map((m) => m[1])
  for (const f of froms) assert.ok(['./constants.js', './types.js'].includes(f ?? ''), f)
})
