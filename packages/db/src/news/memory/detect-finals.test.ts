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
  const ev = detectClubFinals([
    attempt({
      status: 'active',
      roundReached: 2,
      games: [game(100, 7, 1, true), game(150, 8, 2, false)],
    }),
  ])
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
  const a = detectClubFinals(input).map((e) => e.dedupeKey)
  const b = detectClubFinals(input).map((e) => e.dedupeKey)
  assert.deepEqual(a, b)
  assert.equal(new Set(a).size, a.length)
})

void test('a round won twice in the games list gives one event', () => {
  const ev = detectClubFinals([
    attempt({ status: 'active', games: [game(100, 7, 1, true), game(101, 7, 1, true)] }),
  ])
  assert.equal(ev.filter((e) => e.kind === 'club_finals_round_won').length, 1)
})

void test('an empty list gives no events', () => {
  assert.deepEqual(detectClubFinals([]), [])
})
