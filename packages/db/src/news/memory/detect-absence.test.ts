import test from 'node:test'
import assert from 'node:assert/strict'
import {
  detectAbsences,
  detectReturns,
  type AbsenceInput,
  type CountedGame,
} from './detect-absence.js'

const NOW = new Date('2026-11-29T12:00:00-07:00') // night 2026-11-29

function game(matchId: number, iso: string): CountedGame {
  return { matchId, playedAt: new Date(iso) }
}

function input(over: Partial<AbsenceInput>): AbsenceInput {
  return { now: NOW, gameTitleId: 3, clubGames: [], members: [], ...over }
}

void test('10 nights away with a club game since: one absence event', () => {
  const last = game(11, '2026-11-19T20:00:00-07:00') // night 11-19, 10 nights before 11-29
  const clubGames = [
    game(10, '2026-11-12T20:00:00-07:00'),
    last,
    game(12, '2026-11-22T20:00:00-07:00'),
  ]
  const events = detectAbsences(
    input({
      clubGames,
      members: [
        { playerId: 7, name: 'Player A', games: [game(10, '2026-11-12T20:00:00-07:00'), last] },
      ],
    }),
  )
  assert.equal(events.length, 1)
  const e = events[0]!
  assert.equal(e.kind, 'absence_started')
  assert.equal(e.dedupeKey, 'absence_started:7:11')
  assert.equal(e.source, 'game_data')
  assert.equal(e.trust, 'fact')
  assert.equal(e.importance, 3)
  assert.deepEqual(e.subjectPlayerIds, [7])
  assert.equal(e.occurredAt.getTime(), last.playedAt.getTime())
  assert.deepEqual(e.data, {
    lastMatchId: 11,
    lastNight: '2026-11-19',
    daysAway: 10,
    clubGamesSince: 1,
  })
  assert.ok(e.summary.length >= 1 && e.summary.length <= 240)
})

void test('9 nights away is no absence', () => {
  const last = game(11, '2026-11-20T20:00:00-07:00')
  const events = detectAbsences(
    input({
      clubGames: [last, game(12, '2026-11-25T20:00:00-07:00')],
      members: [
        { playerId: 7, name: 'Player A', games: [game(9, '2026-11-10T20:00:00-07:00'), last] },
      ],
    }),
  )
  assert.deepEqual(events, [])
})

void test('the 6 am boundary: a 05:59 game counts for the night before', () => {
  // 2026-11-19T05:59 is night 11-18: 11 nights before 11-29.
  const last = game(11, '2026-11-19T05:59:00-07:00')
  const events = detectAbsences(
    input({
      clubGames: [last, game(12, '2026-11-25T20:00:00-07:00')],
      members: [
        { playerId: 7, name: 'Player A', games: [game(9, '2026-11-10T20:00:00-07:00'), last] },
      ],
    }),
  )
  assert.equal(events[0]?.data['daysAway'], 11)
})

void test('no club game after his last game: no absence', () => {
  const last = game(11, '2026-11-10T20:00:00-07:00')
  const events = detectAbsences(
    input({
      clubGames: [last],
      members: [
        { playerId: 7, name: 'Player A', games: [game(9, '2026-11-05T20:00:00-07:00'), last] },
      ],
    }),
  )
  assert.deepEqual(events, [])
})

void test('a member with 0 or 1 game gives none', () => {
  const clubGames = [game(5, '2026-11-01T20:00:00-07:00'), game(6, '2026-11-25T20:00:00-07:00')]
  const events = detectAbsences(
    input({
      clubGames,
      members: [
        { playerId: 7, name: 'Player A', games: [] },
        { playerId: 8, name: 'Player B', games: [game(5, '2026-11-01T20:00:00-07:00')] },
      ],
    }),
  )
  assert.deepEqual(events, [])
})

void test('no club games (new title launch) gives none', () => {
  const events = detectAbsences(
    input({
      clubGames: [],
      members: [
        {
          playerId: 7,
          name: 'Player A',
          games: [game(1, '2026-10-01T20:00:00-07:00'), game(2, '2026-10-02T20:00:00-07:00')],
        },
      ],
    }),
  )
  assert.deepEqual(events, [])
})

void test('two calls give deep-equal results', () => {
  const last = game(11, '2026-11-10T20:00:00-07:00')
  const i = input({
    clubGames: [last, game(12, '2026-11-20T20:00:00-07:00')],
    members: [
      { playerId: 7, name: 'Player A', games: [game(9, '2026-11-05T20:00:00-07:00'), last] },
    ],
  })
  assert.deepEqual(detectAbsences(i), detectAbsences(i))
  assert.deepEqual(detectReturns(i), detectReturns(i))
})

void test('return: gap 10 with a club game inside gives one event', () => {
  const a = game(1, '2026-11-01T20:00:00-07:00')
  const b = game(3, '2026-11-11T20:00:00-07:00') // 10 nights later
  const events = detectReturns(
    input({
      clubGames: [a, game(2, '2026-11-05T20:00:00-07:00'), b],
      members: [{ playerId: 7, name: 'Player A', games: [a, b] }],
    }),
  )
  assert.equal(events.length, 1)
  const e = events[0]!
  assert.equal(e.kind, 'return_game')
  assert.equal(e.dedupeKey, 'return_game:7:3')
  assert.equal(e.occurredAt.getTime(), b.playedAt.getTime())
  assert.deepEqual(e.data, {
    returnMatchId: 3,
    previousMatchId: 1,
    gapDays: 10,
    clubGamesMissed: 1,
  })
  assert.ok(e.summary.length >= 1 && e.summary.length <= 240)
})

void test('return: gap 9 gives none', () => {
  const a = game(1, '2026-11-01T20:00:00-07:00')
  const b = game(3, '2026-11-10T20:00:00-07:00')
  const events = detectReturns(
    input({
      clubGames: [a, game(2, '2026-11-05T20:00:00-07:00'), b],
      members: [{ playerId: 7, name: 'Player A', games: [a, b] }],
    }),
  )
  assert.deepEqual(events, [])
})

void test('return: gap 12 with no club game inside gives none', () => {
  const a = game(1, '2026-11-01T20:00:00-07:00')
  const b = game(3, '2026-11-13T20:00:00-07:00')
  const events = detectReturns(
    input({ clubGames: [a, b], members: [{ playerId: 7, name: 'Player A', games: [a, b] }] }),
  )
  assert.deepEqual(events, [])
})
