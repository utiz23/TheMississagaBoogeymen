import test from 'node:test'
import assert from 'node:assert/strict'
import { detectClubFinals, type FinalsAttemptInput, type FinalsGameInput } from './detect-finals.js'

const T = 7
function game(matchId: number, day: number, round: number, won: boolean): FinalsGameInput {
  return {
    matchId,
    playedAt: new Date(Date.UTC(2026, 10, day, 3, 0, 0)),
    round,
    roundWon: won,
    eliminated: false,
    finalWon: false,
  }
}
function attempt(over: Partial<FinalsAttemptInput> = {}): FinalsAttemptInput {
  return {
    gameTitleId: T,
    attempt: 1,
    startedAt: new Date('2026-11-07T03:00:00Z'),
    endedAt: new Date('2026-11-13T01:08:00Z'),
    status: 'eliminated',
    roundReached: 4,
    roundsWon: 3,
    wins: 13,
    losses: 9,
    lastMatchId: 900,
    games: [
      game(100, 7, 1, true),
      game(200, 9, 2, true),
      game(300, 11, 3, true),
      game(900, 12, 4, false),
    ],
    ...over,
  }
}

void test('an eliminated round-4 attempt gives start, 3 round wins and one elimination', () => {
  const ev = detectClubFinals([attempt()])
  assert.deepEqual(
    ev.map((e) => e.kind),
    [
      'club_finals_run_started',
      'club_finals_round_won',
      'club_finals_round_won',
      'club_finals_round_won',
      'club_finals_eliminated',
    ],
  )
  const out = ev.find((e) => e.kind === 'club_finals_eliminated')!
  assert.equal(out.data['round'], 4)
  assert.equal(out.data['matchId'], 900)
  assert.equal(out.dedupeKey, 'finals_eliminated:7:1')
  assert.equal(out.importance, 5)
  assert.equal(out.occurredAt.toISOString(), '2026-11-13T01:08:00.000Z')
  for (const e of ev) {
    assert.equal(e.source, 'club_finals')
    assert.equal(e.trust, 'fact')
    assert.equal(e.subjectClub, true)
    assert.deepEqual(e.subjectPlayerIds, [])
    assert.equal(e.gameTitleId, T)
    assert.ok(e.summary.length >= 1 && e.summary.length <= 240)
  }
  const won = ev.filter((e) => e.kind === 'club_finals_round_won')
  assert.deepEqual(
    won.map((e) => e.dedupeKey),
    ['finals_round_won:7:1:1', 'finals_round_won:7:1:2', 'finals_round_won:7:1:3'],
  )
  assert.equal(won[0]!.data['matchId'], 100)
  assert.equal(won[0]!.occurredAt.getTime(), Date.UTC(2026, 10, 7, 3, 0, 0))
})

void test('an active attempt gives start and round wins, no terminal event', () => {
  const ev = detectClubFinals(
    [
      attempt({
        status: 'active',
        roundReached: 2,
        games: [game(100, 7, 1, true), game(150, 8, 2, false)],
      }),
    ],
    new Date('2026-11-14T00:00:00Z'),
  )
  assert.deepEqual(
    ev.map((e) => e.kind),
    ['club_finals_run_started', 'club_finals_round_won'],
  )
})

void test('a final_won attempt gives club_finals_won', () => {
  const ev = detectClubFinals([attempt({ status: 'final_won', roundReached: 4 })])
  const won = ev.find((e) => e.kind === 'club_finals_won')
  assert.ok(won)
  assert.equal(won.dedupeKey, 'finals_won:7:1')
  assert.equal(won.importance, 5)
  assert.ok(!ev.some((e) => e.kind === 'club_finals_eliminated'))
})

void test('keys are stable across calls and unique inside one call', () => {
  const input = [attempt(), attempt({ attempt: 2, status: 'active', games: [] })]
  const now = new Date('2026-11-14T00:00:00Z')
  const a = detectClubFinals(input, now).map((e) => e.dedupeKey)
  const b = detectClubFinals(input, now).map((e) => e.dedupeKey)
  assert.deepEqual(a, b)
  assert.equal(new Set(a).size, a.length)
})

void test('a round won twice in the games list gives one event', () => {
  const ev = detectClubFinals(
    [attempt({ status: 'active', games: [game(100, 7, 1, true), game(101, 7, 1, true)] })],
    new Date('2026-11-14T00:00:00Z'),
  )
  assert.equal(ev.filter((e) => e.kind === 'club_finals_round_won').length, 1)
})

void test('an empty list gives no events', () => {
  assert.deepEqual(detectClubFinals([]), [])
})

// Attempt 3 of title 7 on live: 11-14 to 11-15, round 2, still `active` after Season 1 ended on 11-19.
function attempt3(over: Partial<FinalsAttemptInput> = {}): FinalsAttemptInput {
  return attempt({
    attempt: 3,
    startedAt: new Date('2026-11-14T03:00:00Z'),
    endedAt: new Date('2026-11-15T04:30:00Z'),
    status: 'active',
    roundReached: 2,
    roundsWon: 2,
    wins: 6,
    losses: 2,
    lastMatchId: 950,
    games: [game(940, 14, 1, true), game(950, 15, 2, true)],
    seasonEndsAt: new Date('2026-11-19T00:00:00Z'),
    ...over,
  })
}
const AFTER_SEASON = new Date('2026-11-29T12:00:00Z')

void test('an active attempt whose club season has ended gives a closed event', () => {
  const ev = detectClubFinals([attempt3()], AFTER_SEASON)
  const closed = ev.filter((e) => e.data['outcome'] === 'closed')
  assert.equal(closed.length, 1)
  const c = closed[0]!
  assert.equal(c.kind, 'club_finals_eliminated') // the live CHECK on `kind` has no closed kind
  assert.equal(c.dedupeKey, 'finals_closed:7:3')
  assert.deepEqual(c.data, {
    attempt: 3,
    round: 2,
    outcome: 'closed',
    matchId: 950,
    wins: 6,
    losses: 2,
  })
  assert.equal(c.occurredAt.toISOString(), '2026-11-19T00:00:00.000Z')
  assert.equal(c.source, 'club_finals')
  assert.equal(c.trust, 'fact')
  assert.equal(c.matchId, 950)
  assert.ok(c.summary.length >= 1 && c.summary.length <= 240)
  assert.match(c.summary, /closed/i)
  assert.ok(!/eliminated/i.test(c.summary))
})

void test('an active attempt in a running season gives no closed event', () => {
  const run = attempt3({ seasonEndsAt: new Date('2026-12-20T00:00:00Z') })
  assert.ok(!detectClubFinals([run], AFTER_SEASON).some((e) => e.data['outcome'] === 'closed'))
  const noEnd = attempt3({ seasonEndsAt: null, endedAt: new Date('2026-11-27T04:00:00Z') })
  assert.ok(!detectClubFinals([noEnd], AFTER_SEASON).some((e) => e.data['outcome'] === 'closed'))
})

void test('no season end known: an active attempt idle for more than 14 days is closed', () => {
  const stale = attempt3({ seasonEndsAt: null })
  const closed = detectClubFinals([stale], AFTER_SEASON).filter(
    (e) => e.data['outcome'] === 'closed',
  )
  assert.equal(closed.length, 1)
  assert.equal(closed[0]!.occurredAt.toISOString(), '2026-11-15T04:30:00.000Z')
  const omitted = attempt3()
  delete omitted.seasonEndsAt
  assert.equal(
    detectClubFinals([omitted], new Date('2026-12-05T00:00:00Z')).filter(
      (e) => e.data['outcome'] === 'closed',
    ).length,
    1,
  )
})

void test('eliminated and won attempts never get a closed event', () => {
  const ev = detectClubFinals(
    [attempt({ seasonEndsAt: new Date('2026-11-19T00:00:00Z') })],
    AFTER_SEASON,
  )
  assert.ok(!ev.some((e) => e.data['outcome'] === 'closed'))
  assert.ok(ev.some((e) => e.dedupeKey === 'finals_eliminated:7:1'))
})

void test('closed events keep stable, unique keys', () => {
  const input = [attempt(), attempt3()]
  const a = detectClubFinals(input, AFTER_SEASON).map((e) => e.dedupeKey)
  const b = detectClubFinals(input, AFTER_SEASON).map((e) => e.dedupeKey)
  assert.deepEqual(a, b)
  assert.equal(new Set(a).size, a.length)
})
