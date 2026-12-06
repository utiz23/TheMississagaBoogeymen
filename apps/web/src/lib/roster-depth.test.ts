import test from 'node:test'
import assert from 'node:assert/strict'
import { playerProfiles, placeMainThenFill, type ChartMember } from './depth-chart-build.ts'
import { buildPositionTable, buildRosterDepth, type DepthTableGroup } from './roster-depth.ts'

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

// The same players as depth-chart-build.test.ts.
const stick = m(3, { lwGp: 21, cGp: 43, dGp: 8 })
const silky = m(2, { lwGp: 1, cGp: 27, dGp: 32, goalieGp: 5 })
const henry = m(1, { lwGp: 28, dGp: 27 })
const joey = m(5, { lwGp: 5, cGp: 3, rwGp: 8, dGp: 25, goalieGp: 7 })
const wagner = m(230, { goalieGp: 34 })
const benson = m(12, {}, { preferredPosition: 'goalie' })
const club = [stick, silky, henry, joey, wagner, benson]

const group = (table: DepthTableGroup<ChartMember>[], pos: string) => {
  const g = table.find((x) => x.pos === pos)
  assert.ok(g)
  return g
}
/** The ids of the rows marked "on the chart" in one position's table. */
const marked = (table: DepthTableGroup<ChartMember>[], pos: string) =>
  group(table, pos)
    .rows.filter((r) => r.onChart)
    .map((r) => r.player.playerId)

void test('table: every position a player has games at, with his share of the games', () => {
  const table = buildPositionTable(playerProfiles(club), placeMainThenFill(club))
  assert.deepEqual(
    table.map((g) => g.pos),
    ['LW', 'C', 'RW', 'D', 'G'],
  )
  const d = group(table, 'D')
  assert.equal(d.totalGames, 92)
  // stick has 8 games at D but no card there (his one extra card is at LW).
  assert.deepEqual(
    d.rows.map((r) => [r.player.playerId, r.games, r.sharePct, r.onChart]),
    [
      [2, 32, 35, true],
      [1, 27, 29, true],
      [5, 25, 27, true],
      [3, 8, 9, false],
    ],
  )
  // G: skaters with goalie games are rows here; Benson has a row with no games.
  assert.deepEqual(
    group(table, 'G').rows.map((r) => [r.player.playerId, r.games, r.onChart]),
    [
      [230, 34, true],
      [5, 7, false],
      [2, 5, false],
      [12, 0, true],
    ],
  )
  // A position with no games has share 0, not NaN.
  const zero = buildPositionTable(playerProfiles([benson]), placeMainThenFill([benson]))
  assert.equal(group(zero, 'G').rows[0]?.sharePct, 0)
})

void test('roster wiring: page rows + eligibility rows give the chart and the marked tables', () => {
  // A player with games but no EA split: his locally recorded positions decide.
  const noSplit = m(9, {}, { gamesPlayed: 9 })
  const eligibility = [
    { playerId: 9, position: 'rightWing', gameCount: 5 },
    { playerId: 9, position: 'center', gameCount: 4 },
    // stick has an EA split, so his local rows are not used.
    { playerId: 3, position: 'rightWing', gameCount: 50 },
    { playerId: 9, position: null, gameCount: 2 },
  ]
  // The page gives the EA rows, then the carry-overs; a repeated player counts once.
  const { chart, table } = buildRosterDepth([...club, noSplit, stick], eligibility)

  // The chart is the placement of lib/depth-chart-build.ts for the same input.
  assert.deepEqual(
    chart,
    placeMainThenFill(
      [...club, noSplit],
      new Map([
        [9, { RW: 5, C: 4 }],
        [3, { RW: 50 }],
      ]),
    ),
  )
  const card = (s: { player: ChartMember; isDepth: boolean } | null | undefined) =>
    s == null ? null : `${String(s.player.playerId)}${s.isDepth ? 'd' : ''}`
  // RW: the local-split player is the main card; joey's fill card (8 games) is below him.
  assert.deepEqual(
    chart.forwards.map((l) => card(l.rw)),
    ['9', '5d', null, null],
  )
  // C: stick (main), then the fill cards silky 27 and the local-split player 4.
  assert.deepEqual(
    chart.forwards.map((l) => card(l.c)),
    ['3', '2d', '9d', null],
  )

  // Each table marks exactly the players with a card at that position.
  assert.deepEqual(marked(table, 'LW'), [1, 3])
  assert.deepEqual(marked(table, 'C'), [3, 2, 9])
  assert.deepEqual(marked(table, 'RW'), [5, 9])
  assert.deepEqual(marked(table, 'D'), [2, 1, 5])
  assert.deepEqual(marked(table, 'G'), [230, 12])
  // The tables use the same games as the chart: local counts for player 9 only.
  assert.deepEqual(
    group(table, 'RW').rows.map((r) => [r.player.playerId, r.games]),
    [
      [5, 8],
      [9, 5],
    ],
  )
  // Rows with games but no card are listed and not marked (joey: C 3, LW 5).
  assert.deepEqual(
    group(table, 'C').rows.map((r) => [r.player.playerId, r.onChart]),
    [
      [3, true],
      [2, true],
      [9, true],
      [5, false],
    ],
  )
})
