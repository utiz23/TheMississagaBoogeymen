import test from 'node:test'
import assert from 'node:assert/strict'
import {
  localPositionCounts,
  placeMainThenFill,
  playerProfiles,
  type BuiltDepthChart,
  type ChartMember,
  type ChartSlot,
} from './depth-chart-build.ts'

const m = (
  playerId: number,
  gp: Partial<Record<'lwGp' | 'cGp' | 'rwGp' | 'dGp' | 'goalieGp', number>>,
  extra: Partial<ChartMember> = {},
): ChartMember => {
  const row = { lwGp: 0, cGp: 0, rwGp: 0, dGp: 0, goalieGp: 0, ...gp }
  return {
    playerId,
    gamesPlayed: row.lwGp + row.cGp + row.rwGp + row.dGp + row.goalieGp,
    favoritePosition: null,
    preferredPosition: null,
    ...row,
    ...extra,
  }
}

type Slot = ChartSlot<ChartMember> | null
type Chart = BuiltDepthChart<ChartMember>

/** "3" = main card of player 3, "3d" = fill (depth) card, null = open slot. */
const ids = (slots: Slot[]) =>
  slots.map((s) => (s === null ? null : `${String(s.player.playerId)}${s.isDepth ? 'd' : ''}`))
const lw = (c: Chart) => ids(c.forwards.map((l) => l.lw))
const center = (c: Chart) => ids(c.forwards.map((l) => l.c))
const rw = (c: Chart) => ids(c.forwards.map((l) => l.rw))
const defense = (c: Chart) => c.defense.flatMap((p) => ids([p.ld, p.rd]))
const unplaced = (c: Chart) => c.unplaced.map((p) => p.playerId)

/** The chart's columns: every position's slots, top to bottom. */
const columns = (c: Chart): Slot[][] => [
  c.forwards.map((l) => l.lw),
  c.forwards.map((l) => l.c),
  c.forwards.map((l) => l.rw),
  c.defense.flatMap((p) => [p.ld, p.rd]),
  c.goalies,
]

/** Cards per player id. */
function cardCounts(c: Chart): Map<number, number> {
  const counts = new Map<number, number>()
  for (const s of columns(c).flat()) {
    if (s !== null) counts.set(s.player.playerId, (counts.get(s.player.playerId) ?? 0) + 1)
  }
  return counts
}
const maxCards = (c: Chart) => Math.max(0, ...cardCounts(c).values())

// NHL 27 on 2026-10-08 (EA position GP), plus a carried-over goalie.
const stick = m(3, { lwGp: 21, cGp: 43, dGp: 8 })
const silky = m(2, { lwGp: 1, cGp: 27, dGp: 32, goalieGp: 5 })
const henry = m(1, { lwGp: 28, dGp: 27 })
const joey = m(5, { lwGp: 5, cGp: 3, rwGp: 8, dGp: 25, goalieGp: 7 })
const wagner = m(230, { goalieGp: 34 })
const benson = m(12, {}, { preferredPosition: 'goalie' })
// No games this title (carried over): shows at the EA favorite position.
const utiz = m(28, {}, { favoritePosition: 'center' })
const club = [stick, silky, henry, joey, wagner, benson, utiz]

// ─── Games per position and the main position ───────────────────────────────

void test('profiles: main = most games; "also" = other positions with 3+ games, most first', () => {
  const [s, k] = playerProfiles([stick, silky])
  assert.equal(s?.main, 'C')
  assert.deepEqual(s.also, [
    { pos: 'LW', games: 21 },
    { pos: 'D', games: 8 },
  ])
  assert.equal(k?.main, 'D')
  // LW (1 game) is under the 3-game line.
  assert.deepEqual(k.also, [
    { pos: 'C', games: 27 },
    { pos: 'G', games: 5 },
  ])
})

void test('profiles: a repeated player id keeps the first row only', () => {
  assert.equal(playerProfiles([stick, { ...stick, cGp: 1 }]).length, 1)
})

void test('local positions: summed per player; unknown positions dropped', () => {
  const local = localPositionCounts([
    { playerId: 9, position: 'rightWing', gameCount: 4 },
    { playerId: 9, position: 'rightWing', gameCount: 1 },
    { playerId: 9, position: 'defenseMen', gameCount: 2 },
    { playerId: 9, position: 'wing', gameCount: 3 },
    { playerId: 9, position: null, gameCount: 3 },
  ])
  assert.deepEqual(local.get(9), { RW: 5, D: 2 })
  // Without an EA split the local counts decide the main position.
  const [p] = playerProfiles([m(9, {}, { gamesPlayed: 7 })], local)
  assert.equal(p?.main, 'RW')
})

void test('no games this title: shown once, at the profile position, else EA favorite', () => {
  const cap = m(231, {}, { preferredPosition: 'rightWing', favoritePosition: 'center' })
  const chart = placeMainThenFill([utiz, cap])
  assert.deepEqual(center(chart), ['28', null, null, null])
  assert.deepEqual(rw(chart), ['231', null, null, null])
  assert.equal(maxCards(chart), 1)
})

void test('without an EA split, locally recorded positions decide', () => {
  const p = m(9, {}, { gamesPlayed: 6 })
  const chart = placeMainThenFill([p], new Map([[9, { RW: 4, D: 2 }]]))
  assert.deepEqual(rw(chart), ['9', null, null, null])
  // 2 games at D is under the 3-game line: no fill card.
  assert.equal(chart.defense[0]?.ld, null)
})

// ─── Placement: main first, then fill ───────────────────────────────────────

void test('the chart has 4 lines, 3 pairs and a goalie list', () => {
  const chart = placeMainThenFill(club)
  assert.equal(chart.forwards.length, 4)
  assert.equal(chart.defense.length, 3)
  const empty = placeMainThenFill([])
  assert.equal(empty.forwards.length, 4)
  assert.equal(empty.defense.length, 3)
  assert.deepEqual(columns(empty).flat().filter(Boolean), [])
  assert.deepEqual(empty.goalies, [])
  assert.deepEqual(empty.unplaced, [])
})

void test('main positions first; empty slots take secondary cards, one extra per player', () => {
  const chart = placeMainThenFill(club)
  // Fill order by games: silky C 27, henry D 27, stick LW 21, (stick D 8: has his extra), joey RW 8.
  assert.deepEqual(lw(chart), ['1', '3d', null, null])
  // The 0-game center keeps his slot but is below the fill card.
  assert.deepEqual(center(chart), ['3', '2d', '28', null])
  assert.deepEqual(rw(chart), ['5d', null, null, null])
  // Main D first (32, 25), then the fill card (27).
  assert.deepEqual(defense(chart), ['2', '5', '1d', null, null, null])
  // Two main goalies: no open goalie slot, so no skater in goal.
  assert.deepEqual(ids(chart.goalies), ['230', '12'])
  // A slot carries the games at its position.
  assert.equal(chart.forwards[0]?.c?.games, 43)
  assert.equal(chart.forwards[1]?.c?.games, 27)
})

void test('a player has at most two cards, and every player of this club has a card', () => {
  // The rule of 2026-10-08 showed silky 4 times and joey 5 times.
  const chart = placeMainThenFill(club)
  assert.equal(maxCards(chart), 2)
  assert.equal(cardCounts(chart).size, club.length)
  assert.deepEqual(unplaced(chart), [])
})

void test('a card with 0 games is below every card with games at that position', () => {
  // Three 0-game players at C, RW and G, in front of the players with games in the input.
  const mcbum = m(40, {}, { preferredPosition: 'rightWing' })
  const erb = m(7, { rwGp: 12, cGp: 9, lwGp: 6, dGp: 4 })
  const rows = [utiz, mcbum, benson, ...club, erb]
  for (const column of columns(placeMainThenFill(rows))) {
    const games = column.filter((s) => s !== null).map((s) => s.games)
    const firstZero = games.indexOf(0)
    if (firstZero === -1) continue
    assert.ok(
      games.slice(firstZero).every((g) => g === 0),
      games.join(','),
    )
  }
})

void test('a fill card never takes a slot from a main-position player', () => {
  const centers = [40, 30, 20].map((g, i) => m(100 + i, { cGp: g }))
  const wing = m(110, { lwGp: 50, cGp: 45 })
  const dman = m(111, { dGp: 50, cGp: 35 })
  const chart = placeMainThenFill([...centers, utiz, wing, dman])
  // 3 centers with games + the 0-game center = 4 slots: no room for a fill card.
  assert.deepEqual(center(chart), ['100', '101', '102', '28'])
  assert.deepEqual(unplaced(chart), [])
  // One slot open: the fill with the most games takes it, above the 0-game center.
  const open = placeMainThenFill([...centers.slice(0, 2), utiz, wing, dman])
  assert.deepEqual(center(open), ['100', '101', '110d', '28'])
})

void test('a full position keeps the players with the most games; the others are unplaced', () => {
  const centers = [10, 40, 20, 30].map((g, i) => m(100 + i, { cGp: g }))
  const mcbum = m(40, {}, { favoritePosition: 'center' })
  const chart = placeMainThenFill([utiz, mcbum, ...centers])
  assert.deepEqual(center(chart), ['101', '103', '102', '100'])
  assert.deepEqual(unplaced(chart), [28, 40])
})

void test('every main goalie has a card (AI goalies too), main goalies with games first', () => {
  const lehmann = m(229, { goalieGp: 20 })
  const third = m(231, { goalieGp: 2 })
  // A defenseman with more goalie games than one of the goalies.
  const skater = m(41, { dGp: 30, goalieGp: 12 })
  const chart = placeMainThenFill([skater, benson, third, lehmann, wagner])
  assert.deepEqual(ids(chart.goalies), ['230', '229', '231', '12'])
})

void test('the goalie row takes a fill card only while it has fewer than 2 goalies', () => {
  const skater = m(41, { dGp: 30, goalieGp: 12 })
  assert.deepEqual(ids(placeMainThenFill([skater, wagner]).goalies), ['230', '41d'])
  assert.deepEqual(ids(placeMainThenFill([skater, wagner, benson]).goalies), ['230', '12'])
})

void test('a repeated player row counts once; local positions are the fallback', () => {
  const noSplit = m(9, {}, { gamesPlayed: 6 })
  const local = new Map([[9, { RW: 4, D: 3 }]])
  const chart = placeMainThenFill([stick, noSplit, stick], local)
  assert.deepEqual(center(chart), ['3', null, null, null])
  assert.equal(rw(chart)[0], '9')
})
