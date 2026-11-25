import test from 'node:test'
import assert from 'node:assert/strict'
import type { NewsGameFacts, NewsPlayerLine } from '@eanhl/db/news'
import type { NewsSingleGameRow } from '@eanhl/db/queries'
import { applyStandouts, trackingStart } from './standouts.ts'

let nextNight = 1
const row = (
  over: Partial<NewsSingleGameRow> & Pick<NewsSingleGameRow, 'playerId' | 'matchId'>,
): NewsSingleGameRow => ({
  night: `2026-01-${String(nextNight++).padStart(2, '0')}`,
  gameTitleName: 'NHL 26',
  gameMode: '6s',
  isGoalie: false,
  goals: 0,
  assists: 0,
  shots: 0,
  hits: 0,
  pim: 0,
  takeaways: 0,
  interceptions: 0,
  blockedShots: 0,
  penaltiesDrawn: 0,
  saves: null,
  ...over,
})
const line = (playerId: number, name: string): NewsPlayerLine =>
  ({ playerId, name, standouts: [] }) as unknown as NewsPlayerLine
const game = (matchId: number, players: NewsPlayerLine[], endedEarly = false) =>
  ({ matchId, players, endedEarly }) as unknown as NewsGameFacts
const names = new Map([
  [1, 'Scoot'],
  [3, 'Menace'],
])
const nameOf = (id: number) => names.get(id) ?? null
const SCOPE = 'since the site began tracking 6s games (NHL 26, January 2026)'

void test('trackingStart: the first row title and the month of its night', () => {
  assert.equal(
    trackingStart([row({ playerId: 1, matchId: 1, night: '2026-01-04' })]),
    'NHL 26, January 2026',
  )
  assert.equal(trackingStart([]), null)
})

void test('applyStandouts: a new club record (the 52 PIM case) with the old holder and night; scope in words', () => {
  const rows = [
    row({ playerId: 1, matchId: 10, night: '2026-01-04', pim: 25 }),
    row({ playerId: 3, matchId: 11, night: '2026-05-26', pim: 19, penaltiesDrawn: 4 }),
    row({ playerId: 3, matchId: 12, night: '2026-09-18', pim: 19, penaltiesDrawn: 2 }),
    // A later tie of 25 does not take the mark from the first holder.
    row({ playerId: 5, matchId: 13, night: '2026-10-01', pim: 25 }),
    row({ playerId: 3, matchId: 20, night: '2026-11-21', pim: 52, penaltiesDrawn: 5, hits: 0 }),
  ]
  const [g] = applyStandouts([game(20, [line(3, 'Menace')])], rows, nameOf)
  assert.deepEqual(g!.players[0]!.standouts, [
    {
      kind: 'club record',
      stat: 'pim',
      value: 52,
      old: 25,
      oldHolder: 'Scoot',
      oldNight: '2026-01-04',
      scope: `most penalty minutes in one 6s game by a club member ${SCOPE}`,
    },
    // 5 penalties drawn beat the club's best (his own 4): a club record, not a personal best.
    {
      kind: 'club record',
      stat: 'penaltiesDrawn',
      value: 5,
      old: 4,
      oldHolder: 'Menace',
      oldNight: '2026-05-26',
      scope: `most penalties drawn in one 6s game by a club member ${SCOPE}`,
    },
  ])
})

void test('applyStandouts: a tie is "club record tied"; an unnameable old holder is null', () => {
  const rows = [
    row({ playerId: 7, matchId: 1, hits: 12 }),
    row({ playerId: 3, matchId: 2, hits: 3 }),
    row({ playerId: 3, matchId: 3, hits: 4 }),
    row({ playerId: 3, matchId: 4, hits: 12 }),
  ]
  const [g] = applyStandouts([game(4, [line(3, 'Menace')])], rows, nameOf)
  assert.deepEqual(
    g!.players[0]!.standouts.map((s) => [s.kind, s.stat, s.value, s.old, s.oldHolder]),
    [['club record tied', 'hits', 12, 12, null]],
  )
})

void test('applyStandouts: a personal best needs 2 earlier games in the role (D2) and a value of 2 or more', () => {
  const club = row({ playerId: 1, matchId: 1, goals: 5, shots: 15 })
  // 3rd game, 3 shots > his 1 and 2: a personal best (the club has 15).
  const third = [
    club,
    row({ playerId: 3, matchId: 2, shots: 1, night: '2026-02-01' }),
    row({ playerId: 3, matchId: 3, shots: 2, night: '2026-02-08' }),
    row({ playerId: 3, matchId: 4, shots: 3, goals: 1 }),
  ]
  const [g] = applyStandouts([game(4, [line(3, 'Menace')])], third, nameOf)
  assert.deepEqual(g!.players[0]!.standouts, [
    {
      kind: 'personal best',
      stat: 'shots',
      value: 3,
      old: 2,
      oldHolder: null,
      oldNight: '2026-02-08',
      scope: `the player's most shots in one 6s game ${SCOPE}`,
    },
  ])
  // 1 goal and 1 point beat his 0 but are under 2: no personal best.
  // 2nd game: no personal best yet.
  const second = [
    club,
    row({ playerId: 3, matchId: 2, shots: 1 }),
    row({ playerId: 3, matchId: 3, shots: 4 }),
  ]
  assert.deepEqual(
    applyStandouts([game(3, [line(3, 'Menace')])], second, nameOf)[0]!.players[0]!.standouts,
    [],
  )
  // Equal to his own best: no personal best.
  const equal = [...third.slice(0, 3), row({ playerId: 3, matchId: 4, shots: 2 })]
  assert.deepEqual(
    applyStandouts([game(4, [line(3, 'Menace')])], equal, nameOf)[0]!.players[0]!.standouts,
    [],
  )
})

void test('applyStandouts: goalies compare saves with goalie rows only; skater stats skip goalie rows', () => {
  const rows = [
    row({ playerId: 1, matchId: 1, isGoalie: true, saves: 30, hits: 9 }),
    row({ playerId: 3, matchId: 2, hits: 2 }),
    row({ playerId: 3, matchId: 3, hits: 3 }),
    row({ playerId: 1, matchId: 4, isGoalie: true, saves: 31 }),
    row({ playerId: 3, matchId: 4, hits: 5 }),
  ]
  const [g] = applyStandouts([game(4, [line(1, 'Scoot'), line(3, 'Menace')])], rows, nameOf)
  assert.deepEqual(
    g!.players[0]!.standouts.map((s) => [s.kind, s.stat, s.value, s.old]),
    [['club record', 'saves', 31, 30]],
  )
  // 5 hits beat every skater row (the goalie's 9 hits do not count).
  assert.deepEqual(
    g!.players[1]!.standouts.map((s) => [s.kind, s.stat, s.value, s.old]),
    [['club record', 'hits', 5, 3]],
  )
})

void test('applyStandouts: an ended-early game has only goals, assists and points; a sheet game is the bar for the next one', () => {
  const rows = [
    row({ playerId: 1, matchId: 1, goals: 2, pim: 10 }),
    row({ playerId: 3, matchId: 2, goals: 3, pim: 20 }),
    row({ playerId: 3, matchId: 3, goals: 3 }),
  ]
  const out = applyStandouts(
    [game(2, [line(3, 'Menace')], true), game(3, [line(3, 'Menace')])],
    rows,
    nameOf,
  )
  // Game 2 ended early: the 20 PIM is no standout; 3 goals and 3 points are records.
  assert.deepEqual(
    out[0]!.players[0]!.standouts.map((s) => [s.kind, s.stat]),
    [
      ['club record', 'goals'],
      ['club record', 'points'],
    ],
  )
  // Game 3: 3 goals tie the mark set in game 2 of the same sheet.
  assert.deepEqual(
    out[1]!.players[0]!.standouts.map((s) => [s.kind, s.stat, s.oldHolder, s.oldNight]),
    [
      ['club record tied', 'goals', 'Menace', rows[1]!.night],
      ['club record tied', 'points', 'Menace', rows[1]!.night],
    ],
  )
})

void test('applyStandouts: the first stored game sets no record; a line without a row (no member) gets none', () => {
  const rows = [row({ playerId: 3, matchId: 1, goals: 4 })]
  assert.deepEqual(
    applyStandouts([game(1, [line(3, 'Menace')])], rows, nameOf)[0]!.players[0]!.standouts,
    [],
  )
  assert.deepEqual(
    applyStandouts([game(1, [line(9, 'Guest')])], rows, nameOf)[0]!.players[0]!.standouts,
    [],
  )
  assert.deepEqual(
    applyStandouts([game(99, [line(3, 'Menace')])], rows, nameOf)[0]!.players[0]!.standouts,
    [],
  )
})

void test('applyStandouts: same mode only (D6 b): a 6s game ignores 3s rows, a 3s game ignores 6s rows; scope names the mode', () => {
  const rows = [
    row({ playerId: 1, matchId: 1, night: '2026-01-04', pim: 25, shots: 5 }),
    row({ playerId: 5, matchId: 2, night: '2026-04-11', gameMode: '3s', pim: 40, shots: 2 }),
    row({ playerId: 3, matchId: 3, night: '2026-05-01', gameMode: '3s', pim: 12, shots: 3 }),
    row({ playerId: 3, matchId: 4, night: '2026-11-21', pim: 30, shots: 1 }),
  ]
  const out = applyStandouts(
    [game(3, [line(3, 'Menace')]), game(4, [line(3, 'Menace')])],
    rows,
    nameOf,
  )
  // 3s game 3: 3 shots beat the 3s best (2; the 6s 5 does not count); 12 PIM is under the 3s mark 40 (the 6s 25 does not count).
  assert.deepEqual(out[0]!.players[0]!.standouts, [
    {
      kind: 'club record',
      stat: 'shots',
      value: 3,
      old: 2,
      oldHolder: null,
      oldNight: '2026-04-11',
      scope:
        'most shots in one 3s game by a club member since the site began tracking 3s games (NHL 26, April 2026)',
    },
  ])
  // 6s game 4: 30 PIM beats the 6s mark 25 (the 3s 40 does not count); 1 shot is no record.
  assert.deepEqual(out[1]!.players[0]!.standouts, [
    {
      kind: 'club record',
      stat: 'pim',
      value: 30,
      old: 25,
      oldHolder: 'Scoot',
      oldNight: '2026-01-04',
      scope: `most penalty minutes in one 6s game by a club member ${SCOPE}`,
    },
  ])
})

void test('applyStandouts: the first game of a mode sets no record, and personal bests count games of that mode only', () => {
  const rows = [
    row({ playerId: 3, matchId: 1, hits: 1 }),
    row({ playerId: 3, matchId: 2, hits: 2 }),
    row({ playerId: 3, matchId: 3, hits: 3 }),
    row({ playerId: 1, matchId: 4, gameMode: '3s', hits: 9 }),
    row({ playerId: 3, matchId: 4, gameMode: '3s', hits: 4 }),
  ]
  // His first 3s game: the 3 earlier 6s games do not make it his 3rd; 4 hits < the 3s game's 9 for no club record.
  // And in a 3s game without earlier 3s rows, nothing is a club record.
  assert.deepEqual(
    applyStandouts([game(4, [line(1, 'Scoot'), line(3, 'Menace')])], rows, nameOf)[0]!.players.map(
      (p) => p.standouts,
    ),
    [[], []],
  )
})

void test('applyStandouts: a game without a mode gets no standouts', () => {
  const rows = [
    row({ playerId: 1, matchId: 1, pim: 4 }),
    row({ playerId: 3, matchId: 2, gameMode: null, pim: 50 }),
  ]
  assert.deepEqual(
    applyStandouts([game(2, [line(3, 'Menace')])], rows, nameOf)[0]!.players[0]!.standouts,
    [],
  )
})
