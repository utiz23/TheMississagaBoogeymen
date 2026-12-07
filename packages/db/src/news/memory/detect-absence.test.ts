import test from 'node:test'
import assert from 'node:assert/strict'
import {
  detectAbsences,
  detectReturns,
  isLongAbsence,
  returnsOfMatches,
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

// ── Long absence (operator, 2026-12-06): 20+ club games missed AND 21+ nights ─

const DAY = 24 * 60 * 60 * 1000
const T0 = new Date('2026-10-01T20:00:00-06:00').getTime()
/** A game `d` days after T0 (every game at the same hour: the night key is exact). */
function at(matchId: number, d: number): CountedGame {
  return { matchId, playedAt: new Date(T0 + d * DAY) }
}
/** `n` club games the member did not play, one per day from day 1 on (ids 100+). */
function missed(n: number): CountedGame[] {
  return Array.from({ length: n }, (_, i) => at(100 + i, 1 + i))
}

void test('long absence: the limits are 20 club games and 21 nights, both needed', () => {
  assert.equal(isLongAbsence(21, 20), true)
  assert.equal(isLongAbsence(21, 19), false)
  assert.equal(isLongAbsence(20, 20), false)
  assert.equal(isLongAbsence(40, 50), true)
})

void test('long absence: 25 nights and 24 missed club games give importance 5', () => {
  const a = at(1, 0)
  const b = at(2, 25)
  const events = detectReturns(
    input({
      clubGames: [a, ...missed(24), b],
      members: [{ playerId: 5, name: 'Joey', games: [a, b] }],
    }),
  )
  assert.equal(events.length, 1)
  assert.equal(events[0]!.importance, 5)
  assert.equal(events[0]!.data['gapDays'], 25)
  assert.equal(events[0]!.data['clubGamesMissed'], 24)
})

void test('long absence: a short gap (12 nights, 11 club games) keeps importance 3', () => {
  const a = at(1, 0)
  const b = at(2, 12)
  const events = detectReturns(
    input({
      clubGames: [a, ...missed(11), b],
      members: [{ playerId: 5, name: 'Joey', games: [a, b] }],
    }),
  )
  assert.equal(events[0]!.importance, 3)
})

void test('long absence: many nights but only 19 club games keeps importance 3 (Joey game 3413 on live: 30 nights, 19 games)', () => {
  const a = at(1, 0)
  const b = at(2, 30)
  const events = detectReturns(
    input({
      clubGames: [a, ...missed(19), b],
      members: [{ playerId: 5, name: 'Joey', games: [a, b] }],
    }),
  )
  assert.equal(events[0]!.importance, 3)
})

void test('long absence: many club games but only 20 nights keeps importance 3', () => {
  const a = at(1, 0)
  const b = at(2, 20)
  const events = detectReturns(
    input({
      clubGames: [a, ...missed(19), b],
      members: [{ playerId: 5, name: 'Joey', games: [a, b] }],
    }),
  )
  assert.equal(events[0]!.importance, 3)
  const more = detectReturns(
    input({
      clubGames: [
        a,
        ...Array.from({ length: 30 }, (_, i) => ({
          matchId: 100 + i,
          playedAt: new Date(T0 + DAY + i * 3_600_000),
        })),
        b,
      ],
      members: [{ playerId: 5, name: 'Joey', games: [a, b] }],
    }),
  )
  assert.equal(more[0]!.importance, 3)
})

void test('returnsOfMatches: finds the return of the asked match only, with the counted numbers', () => {
  const a = at(1, 0)
  const b = at(2, 25)
  const c = at(3, 26)
  const i = input({
    clubGames: [a, ...missed(24), b, c],
    members: [{ playerId: 5, name: 'Joey', games: [a, b, c] }],
  })
  const map = returnsOfMatches(i, [2, 3])
  assert.equal(map.size, 1)
  const r = map.get(2)![0]!
  assert.deepEqual(
    {
      id: r.playerId,
      gap: r.gapDays,
      missed: r.clubGamesMissed,
      prev: r.previousMatchId,
      long: r.long,
    },
    { id: 5, gap: 25, missed: 24, prev: 1, long: true },
  )
  assert.equal(map.get(3), undefined)
})

void test('returnsOfMatches: a person who is not a member (a guest, an AI goalie) is not in the input, so no return', () => {
  const a = at(1, 0)
  const b = at(2, 25)
  assert.equal(
    returnsOfMatches(input({ clubGames: [a, ...missed(24), b], members: [] }), [2]).size,
    0,
  )
})
