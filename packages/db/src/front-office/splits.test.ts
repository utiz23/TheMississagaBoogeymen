import test from 'node:test'
import assert from 'node:assert/strict'
import {
  POSITION_GROUPS,
  POSITION_SPLIT_WINDOW,
  clubNormsOf,
  positionSplitOf,
  recordLineOf,
  teamRecordSplitOf,
  type GroupTotals,
} from './splits.js'
import type { StatsGame } from './why.js'

const game = (position: StatsGame['position'], o: Partial<StatsGame> = {}): StatsGame => ({
  goals: 0,
  assists: 0,
  position,
  saves: 0,
  shotsAgainst: 0,
  ...o,
})
const games = (n: number, position: StatsGame['position'], o: Partial<StatsGame> = {}) =>
  Array.from({ length: n }, () => game(position, o))

// ── the player's recent games by position group ─────────────────────────────

void test('the trial case: 13 games at D and 13 at forward in the last 26', () => {
  // Oldest first, as `listCountedGames` gives them: 30 older games at forward, then the last 26.
  const list = [
    ...games(30, 'F', { goals: 1, assists: 1 }),
    ...games(13, 'D', { goals: 0, assists: 1 }),
    ...games(13, 'F', { goals: 1, assists: 1 }),
  ]
  const s = positionSplitOf(list)
  assert.equal(s.window, POSITION_SPLIT_WINDOW)
  assert.equal(s.window, 26)
  assert.equal(s.games, 26)
  assert.equal(s.groups.D.games, 13)
  assert.equal(s.groups.D.share, 0.5)
  assert.equal(s.groups.D.points, 13)
  assert.equal(s.groups.D.ppg, 1)
  assert.equal(s.groups.F.games, 13)
  assert.equal(s.groups.F.points, 26)
  assert.equal(s.groups.F.ppg, 2)
  assert.equal(s.groups.G.games, 0)
  assert.equal(s.groups.G.share, 0)
  assert.equal(s.groups.G.ppg, null)
  assert.equal(s.groups.G.savePct, null)
  // A tie goes to F, then D, then G.
  assert.equal(s.top, 'F')
})

void test('forward games by forward position: games and points a game at left wing, center and right wing', () => {
  const list = [
    // Older than the window of 10: never counted.
    ...games(4, 'F', { slot: 'LW', goals: 3 }),
    ...games(3, 'F', { slot: 'RW', goals: 1, assists: 1 }),
    game('F', { slot: 'RW', goals: 1 }),
    ...games(2, 'F', { slot: 'C', assists: 1 }),
    // A forward game with no forward position: in group F, in no slot.
    game('F', { goals: 1 }),
    ...games(3, 'D', { assists: 1 }),
  ]
  const s = positionSplitOf(list, 10)
  assert.equal(s.groups.F.games, 7)
  assert.deepEqual(s.slots.RW, { slot: 'RW', games: 4, goals: 4, assists: 3, points: 7, ppg: 1.75 })
  assert.deepEqual(s.slots.C, { slot: 'C', games: 2, goals: 0, assists: 2, points: 2, ppg: 1 })
  assert.deepEqual(s.slots.LW, { slot: 'LW', games: 0, goals: 0, assists: 0, points: 0, ppg: null })
  assert.equal(s.slots.LW.games + s.slots.C.games + s.slots.RW.games, s.groups.F.games - 1)
  // A slot on a game that is not a forward game is not read.
  const odd = positionSplitOf([game('D', { slot: 'RW', goals: 2 })])
  assert.equal(odd.slots.RW.games, 0)
  assert.equal(odd.groups.D.games, 1)
})

void test('only the last `window` games count, and fewer games than the window are all counted', () => {
  const list = [...games(5, 'D'), ...games(4, 'F', { goals: 1 })]
  const short = positionSplitOf(list, 4)
  assert.equal(short.games, 4)
  assert.equal(short.groups.F.games, 4)
  assert.equal(short.groups.D.games, 0)
  assert.equal(short.top, 'F')
  const all = positionSplitOf(list)
  assert.equal(all.games, 9)
  assert.equal(all.groups.D.games, 5)
  assert.equal(all.top, 'D')
  assert.equal(all.groups.D.share, 0.556)
  assert.equal(all.groups.F.share, 0.444)
})

void test('no game: every group is empty and there is no top group', () => {
  const s = positionSplitOf([])
  assert.equal(s.games, 0)
  assert.equal(s.top, null)
  for (const g of POSITION_GROUPS) {
    assert.deepEqual(s.groups[g], {
      group: g,
      games: 0,
      share: 0,
      goals: 0,
      assists: 0,
      points: 0,
      ppg: null,
      saves: 0,
      shotsAgainst: 0,
      savePct: null,
    })
  }
})

void test('points a game has 2 decimals; a goalie line has a save percentage with 3', () => {
  const list = [
    ...games(2, 'F', { goals: 1, assists: 0 }),
    game('F'),
    game('G', { saves: 27, shotsAgainst: 30 }),
    game('G', { saves: 20, shotsAgainst: 22 }),
  ]
  const s = positionSplitOf(list)
  assert.equal(s.groups.F.ppg, 0.67)
  assert.equal(s.groups.G.games, 2)
  assert.equal(s.groups.G.saves, 47)
  assert.equal(s.groups.G.shotsAgainst, 52)
  assert.equal(s.groups.G.savePct, 0.904)
  // A skater group has no save percentage, also when a stray save is on a row.
  assert.equal(s.groups.F.savePct, null)
})

void test('a window that is not a whole number of 1 or more is an error', () => {
  for (const w of [0, -1, 2.5, Number.NaN])
    assert.throws(() => positionSplitOf([], w), RangeError, String(w))
})

void test('the input list is not changed', () => {
  const list = Object.freeze([...games(3, 'D'), ...games(3, 'F')])
  positionSplitOf(list, 2)
  assert.equal(list.length, 6)
})

// ── the club's norm per position group ──────────────────────────────────────

void test('club norms: points a game and save percentage per group; a missing group is empty', () => {
  const rows: GroupTotals[] = [
    { group: 'F', games: 300, players: 7, goals: 240, assists: 300, saves: 0, shotsAgainst: 0 },
    { group: 'D', games: 150, players: 4, goals: 30, assists: 75, saves: 0, shotsAgainst: 0 },
  ]
  const n = clubNormsOf(rows)
  assert.deepEqual(n.F, { group: 'F', games: 300, players: 7, ppg: 1.8, savePct: null })
  assert.deepEqual(n.D, { group: 'D', games: 150, players: 4, ppg: 0.7, savePct: null })
  assert.deepEqual(n.G, { group: 'G', games: 0, players: 0, ppg: null, savePct: null })
})

void test('club norms: the goalie group has a save percentage; no shots give null', () => {
  const n = clubNormsOf([
    { group: 'G', games: 40, players: 2, goals: 0, assists: 2, saves: 900, shotsAgainst: 1000 },
  ])
  assert.deepEqual(n.G, { group: 'G', games: 40, players: 2, ppg: 0.05, savePct: 0.9 })
  const none = clubNormsOf([
    { group: 'G', games: 3, players: 1, goals: 0, assists: 0, saves: 0, shotsAgainst: 0 },
  ])
  assert.equal(none.G.savePct, null)
})

// ── the team's record with and without a player ─────────────────────────────

void test('the trial case: 79-53 with him is 59.8%, 12-5 without him is 70.6%', () => {
  const s = teamRecordSplitOf({
    with: { wins: 79, losses: 45, otl: 8 },
    without: { wins: 12, losses: 4, otl: 1 },
  })
  assert.deepEqual(s.with, { wins: 79, losses: 53, otl: 8, games: 132, winPct: 59.8 })
  assert.deepEqual(s.without, { wins: 12, losses: 5, otl: 1, games: 17, winPct: 70.6 })
})

void test('a record line: losses are every game not won; no game gives no percentage', () => {
  assert.deepEqual(recordLineOf({ wins: 0, losses: 0, otl: 0 }), {
    wins: 0,
    losses: 0,
    otl: 0,
    games: 0,
    winPct: null,
  })
  assert.deepEqual(recordLineOf({ wins: 1, losses: 1, otl: 1 }), {
    wins: 1,
    losses: 2,
    otl: 1,
    games: 3,
    winPct: 33.3,
  })
  assert.equal(recordLineOf({ wins: 2, losses: 1, otl: 0 }).winPct, 66.7)
  assert.equal(recordLineOf({ wins: 5, losses: 0, otl: 0 }).winPct, 100)
})

void test('a count that is not a whole number of 0 or more is read as 0', () => {
  const r = recordLineOf({ wins: -3, losses: Number.NaN, otl: 1.5 })
  assert.deepEqual(r, { wins: 0, losses: 0, otl: 0, games: 0, winPct: null })
})
