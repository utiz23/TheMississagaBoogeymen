import test from 'node:test'
import assert from 'node:assert/strict'
import {
  NIGHT_MAX_MILESTONES,
  NIGHT_MAX_OPPONENT_CHARS,
  parseDiscordNightCard,
} from '@eanhl/db/discord'
import {
  buildNightCard,
  cutOpponent,
  parseNightParam,
  type NightCardGameInput,
  type NightCardInput,
  type NightCardPlayerInput,
} from './night-card.ts'

let nextId = 100
function game(over: Partial<NightCardGameInput> = {}): NightCardGameInput {
  nextId += 1
  return {
    id: nextId,
    result: 'WIN',
    scoreFor: 3,
    scoreAgainst: 1,
    shotsFor: 20,
    shotsAgainst: 10,
    opponentName: `Club ${String(nextId)}`,
    gameMode: '6s',
    playedAt: new Date(Date.UTC(2026, 11, 19, 2, 0, 0) + nextId * 60_000),
    ...over,
  }
}
const player = (
  playerId: number,
  gamertag: string,
  over: Partial<NightCardPlayerInput> = {},
): NightCardPlayerInput => ({
  playerId,
  gamertag,
  aiGoalie: false,
  gp: 5,
  goals: 1,
  assists: 1,
  ...over,
})
const T = (goals: number, assists: number, games: number) => ({
  goals,
  assists,
  points: goals + assists,
  games,
})

function input(over: Partial<NightCardInput> = {}): NightCardInput {
  return {
    night: '2026-12-18',
    titleName: 'NHL 27',
    games: [game()],
    players: [],
    names: new Map(),
    memberIds: new Set(),
    totalsBefore: new Map(),
    totalsAfter: new Map(),
    titleResults: ['WIN'],
    soFar: false,
    ...over,
  }
}
const must = (i: NightCardInput) => {
  const c = buildNightCard(i)
  assert.ok(c !== null)
  return c
}

void test('labels: day, date, record text, mode, footer record', () => {
  const c = must(
    input({
      games: [
        game({ result: 'WIN' }),
        game({ result: 'LOSS', scoreFor: 1, scoreAgainst: 2 }),
        game({ result: 'OTL', scoreFor: 0, scoreAgainst: 1 }),
      ],
      titleResults: ['WIN', 'WIN', 'LOSS', 'OTL', 'WIN'],
    }),
  )
  assert.equal(c.night, '2026-12-18')
  assert.equal(c.dayLabel, 'Friday night')
  assert.equal(c.dateLabel, 'Dec 18')
  assert.deepEqual(c.record, { wins: 1, losses: 1, otl: 1 })
  assert.equal(c.recordText, '1-1-1')
  assert.equal(c.games, 3)
  assert.equal(c.modeLabel, '6s')
  assert.deepEqual(c.title, { name: 'NHL 27', record: { wins: 3, losses: 1, otl: 1 } })
  assert.equal(c.soFar, false)
})

void test('totals: goals, shots and shutouts come from counted games only', () => {
  const c = must(
    input({
      games: [
        game({ result: 'WIN', scoreFor: 5, scoreAgainst: 0, shotsFor: 30, shotsAgainst: 12 }),
        game({ result: 'LOSS', scoreFor: 0, scoreAgainst: 0, shotsFor: 8, shotsAgainst: 9 }),
        game({ result: 'WIN', scoreFor: 2, scoreAgainst: 1, shotsFor: 25, shotsAgainst: 11 }),
        game({ result: 'DNF', scoreFor: 9, scoreAgainst: 0, shotsFor: 99, shotsAgainst: 1 }),
      ],
    }),
  )
  assert.deepEqual(c.goals, { for: 7, against: 1 })
  assert.deepEqual(c.shots, { for: 63, against: 32 })
  // Shutout = a counted win with 0 against: the 0-0 loss and the DNF 9-0 are not shutouts.
  assert.equal(c.shutouts, 1)
  assert.equal(c.games, 3)
  assert.equal(c.recordText, '2-1-0')
})

void test('a DNF is listed in Results with its tag and counts in nothing else', () => {
  const c = must(
    input({
      games: [game({ result: 'WIN' }), game({ result: 'DNF', opponentName: 'Quitters' })],
    }),
  )
  assert.deepEqual(
    c.results.map((r) => r.result),
    ['WIN', 'DNF'],
  )
  assert.equal(c.results[1]?.opponent, 'Quitters')
  assert.equal(c.games, 1)
  assert.equal(c.recordText, '1-0-0')
})

void test('a night with only a DNF has no card', () => {
  assert.equal(buildNightCard(input({ games: [game({ result: 'DNF' })] })), null)
  assert.equal(buildNightCard(input({ games: [] })), null)
})

void test('mode label: 6s, 3s, both; the DNF game and a null mode do not count', () => {
  const m = (modes: (string | null)[], dnf?: string) =>
    must(
      input({
        games: [
          ...modes.map((gameMode) => game({ gameMode })),
          ...(dnf === undefined ? [] : [game({ result: 'DNF', gameMode: dnf })]),
        ],
      }),
    ).modeLabel
  assert.equal(m(['6s', '6s']), '6s')
  assert.equal(m(['3s']), '3s')
  assert.equal(m(['3s', '6s', '3s']), '6s and 3s')
  assert.equal(m(['6s'], '3s'), '6s')
  assert.equal(m([null, '6s']), '6s')
  assert.equal(m([null]), null)
})

void test('games are listed in play order whatever order they arrive in', () => {
  const a = game({ opponentName: 'First' })
  const b = game({ opponentName: 'Second' })
  const c = game({ opponentName: 'Third' })
  const out = must(input({ games: [c, a, b] }))
  assert.deepEqual(
    out.results.map((r) => r.opponent),
    ['First', 'Second', 'Third'],
  )
  assert.equal(out.lastGameEndedAt, c.playedAt.toISOString())
})

void test('the last game end counts a DNF too; the card covers the last counted game', () => {
  const win = game()
  const dnf = game({ result: 'DNF', playedAt: new Date(win.playedAt.getTime() + 600_000) })
  const c = must(input({ games: [win, dnf] }))
  assert.equal(c.lastGameEndedAt, dnf.playedAt.toISOString())
  assert.equal(c.coversUntil, win.playedAt.toISOString())
})

void test('scorers: points, then goals, then fewer games, then name; at most 4 with a point', () => {
  const c = must(
    input({
      players: [
        player(1, 'Zed', { goals: 3, assists: 2, gp: 4 }), // 5 pts
        player(2, 'Amy', { goals: 2, assists: 3, gp: 4 }), // 5 pts, fewer goals
        player(3, 'Bob', { goals: 3, assists: 2, gp: 3 }), // 5 pts, same goals, fewer games
        player(4, 'Cat', { goals: 3, assists: 2, gp: 3 }), // full tie with Bob: name
        player(5, 'Dan', { goals: 1, assists: 0, gp: 4 }), // 1 pt, 5th: cut
        player(6, 'Eve', { goals: 0, assists: 0, gp: 4 }), // no point
      ],
    }),
  )
  assert.deepEqual(
    c.scorers.map((p) => p.name),
    ['Bob', 'Cat', 'Zed', 'Amy'],
  )
  assert.equal(c.scorers[0]?.points, 5)
})

void test('scorers: nobody with a point means no table and no highlight', () => {
  const c = must(input({ players: [player(1, 'A', { goals: 0, assists: 0 })] }))
  assert.deepEqual(c.scorers, [])
})

void test('players join all rows given (positions and modes are already summed by the loader)', () => {
  const c = must(
    input({
      players: [player(1, 'Silky', { goals: 14, assists: 13, gp: 10 })],
      names: new Map([[1, 'Silky']]),
    }),
  )
  assert.deepEqual(c.scorers[0], { name: 'Silky', gp: 10, goals: 14, assists: 13, points: 27 })
})

void test('names: the site name for a member, the gamertag for a guest; AI goalies never appear', () => {
  const c = must(
    input({
      players: [
        player(2, 'silkyjoker85', { goals: 5, assists: 5 }),
        player(900, 'GuestGuy99', { goals: 4, assists: 4 }),
        player(229, 'Matteo Lehmann', { goals: 0, assists: 9, aiGoalie: true }),
        player(3, 'noprofile', { goals: 3, assists: 3 }),
      ],
      names: new Map([
        [2, 'Silky'],
        [229, 'Matteo Lehmann'],
      ]),
      memberIds: new Set([2, 3]),
    }),
  )
  assert.deepEqual(
    c.scorers.map((p) => p.name),
    ['Silky', 'GuestGuy99', 'noprofile'],
  )
  assert.ok(!JSON.stringify(c).includes('Lehmann'))
  assert.ok(!JSON.stringify(c).includes('silkyjoker85'))
})

void test('a blank profile name falls back to the gamertag', () => {
  const c = must(
    input({
      players: [player(7, 'Gamertag7', { goals: 2, assists: 0 })],
      names: new Map([[7, '   ']]),
      memberIds: new Set([7]),
    }),
  )
  assert.equal(c.scorers[0]?.name, 'Gamertag7')
})

void test('milestones: every tier crossed, members only, never an AI goalie, none for a guest', () => {
  const c = must(
    input({
      players: [
        player(1, 'Erb', { goals: 4, assists: 2 }),
        player(900, 'Guest', { goals: 3, assists: 3 }),
        player(229, 'Lehmann', { goals: 0, assists: 1, aiGoalie: true }),
      ],
      names: new Map([[1, 'Erb']]),
      memberIds: new Set([1, 229]),
      totalsBefore: new Map([
        [1, T(97, 40, 99)],
        [900, T(49, 0, 3)],
        [229, T(0, 99, 99)],
      ]),
      totalsAfter: new Map([
        [1, T(101, 42, 100)],
        [900, T(52, 3, 4)],
        [229, T(0, 100, 100)],
      ]),
    }),
  )
  assert.deepEqual(c.milestones, [
    { name: 'Erb', stat: 'goals', value: 100 },
    { name: 'Erb', stat: 'games', value: 100 },
  ])
})

void test('milestones: round numbers first, then points, goals, assists, games; no cap of 3', () => {
  const c = must(
    input({
      players: [player(1, 'Joey', { goals: 2, assists: 2 })],
      names: new Map([[1, 'Joey Flopfish']]),
      memberIds: new Set([1]),
      totalsBefore: new Map([[1, T(49, 99, 99)]]),
      totalsAfter: new Map([[1, T(50, 100, 100)]]),
    }),
  )
  // points 149 → 150 crosses no 100 step; goals 50 (a 50), assists 100 (a 100), games 100 (a 100).
  assert.deepEqual(
    c.milestones.map((m) => `${m.stat}:${String(m.value)}`),
    ['assists:100', 'games:100', 'goals:50'],
  )
  assert.equal(c.milestones[0]?.name, 'Joey Flopfish')
})

void test('milestones: at most 6, best first; the section can be empty', () => {
  const players = Array.from({ length: 4 }, (_, i) => player(i + 1, `P${String(i + 1)}`))
  const ids = players.map((p) => p.playerId)
  const c = must(
    input({
      players,
      memberIds: new Set(ids),
      totalsBefore: new Map(ids.map((id) => [id, T(49, 49, 99)])),
      totalsAfter: new Map(ids.map((id) => [id, T(50, 50, 100)])),
    }),
  )
  // Per player: goals 50, assists 50, points 100, games 100 = 4 each, 16 in all, 6 shown.
  assert.equal(c.milestones.length, NIGHT_MAX_MILESTONES)
  assert.equal(c.milestones[0]?.value, 100)
  const quiet = must(
    input({
      players: [player(1, 'A')],
      memberIds: new Set([1]),
      totalsBefore: new Map([[1, T(10, 10, 10)]]),
      totalsAfter: new Map([[1, T(11, 11, 11)]]),
    }),
  )
  assert.deepEqual(quiet.milestones, [])
})

void test('long opponent names end with an ellipsis and never pass the limit', () => {
  const long = 'The Amazingly Overlong Hockey Club Of Somewhere Far Away'
  const c = must(input({ games: [game({ opponentName: long }), game({ opponentName: 'Short' })] }))
  const cut = c.results[0]!.opponent
  assert.ok(cut.endsWith('…'))
  assert.equal(Array.from(cut).length, NIGHT_MAX_OPPONENT_CHARS)
  assert.equal(c.results[1]?.opponent, 'Short')
  assert.equal(
    cutOpponent('x'.repeat(NIGHT_MAX_OPPONENT_CHARS)),
    'x'.repeat(NIGHT_MAX_OPPONENT_CHARS),
  )
  assert.equal(cutOpponent(`${'ab '.repeat(20)}`).includes(' …'), false)
  // Letters outside the BMP count as one character each.
  assert.equal(Array.from(cutOpponent('😀'.repeat(40))).length, NIGHT_MAX_OPPONENT_CHARS)
  assert.equal(cutOpponent('  Spaced  '), 'Spaced')
})

void test('one game and twenty games both build a card the contract accepts', () => {
  for (const n of [1, 20]) {
    const games = Array.from({ length: n }, (_, i) =>
      game({ result: i % 5 === 4 ? 'LOSS' : 'WIN', opponentName: `Opponent number ${String(i)}` }),
    )
    const c = must(input({ games }))
    assert.equal(c.results.length, n)
    assert.equal(c.games, n)
    assert.deepEqual(parseDiscordNightCard(JSON.parse(JSON.stringify(c))), c)
  }
})

void test('so far: the flag is carried; the night label does not move', () => {
  const c = must(input({ soFar: true }))
  assert.equal(c.soFar, true)
  assert.equal(c.dayLabel, 'Friday night')
})

void test('the night key decides the day label (a Sunday night that runs past midnight is still Sunday)', () => {
  assert.equal(must(input({ night: '2026-12-20' })).dayLabel, 'Sunday night')
  assert.equal(must(input({ night: '2026-01-05' })).dateLabel, 'Jan 5')
})

void test('night param: a real YYYY-MM-DD date, nothing else', () => {
  assert.equal(parseNightParam('2026-12-18'), '2026-12-18')
  assert.equal(parseNightParam('2024-02-29'), '2024-02-29')
  for (const bad of [
    '2026-02-30',
    '2026-13-01',
    '26-12-18',
    '2026-12-18 ',
    '2026/12/18',
    '',
    'latest',
    '2026-12-18; drop',
  ]) {
    assert.equal(parseNightParam(bad), null, bad)
  }
})
