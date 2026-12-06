import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import {
  HONEST_MIN_RANK_GAMES,
  HONEST_MIN_RATE_GAMES,
  HONEST_SHRINK_K,
  countedGames,
  formatRatePct,
  formatSignedPerGame,
  honestBaseline,
  honestNumbers,
  honestVerdictLabel,
  rankBest,
  shrunkRate,
  winRateRange,
  type HonestBaseline,
  type HonestRecord,
} from './honest-numbers.ts'

function record(over: Partial<HonestRecord> = {}): HonestRecord {
  return { wins: 0, losses: 0, otl: 0, dnf: 0, goalsFor: 0, goalsAgainst: 0, ...over }
}

/** The club's NHL 27 6s record on 2026-12-05: 81-47-6 and 18 DNF, 60.4%. */
const TEAM_RECORD = record({
  wins: 81,
  losses: 47,
  otl: 6,
  dnf: 18,
  goalsFor: 500,
  goalsAgainst: 452,
})
const TEAM: HonestBaseline = honestBaseline(TEAM_RECORD)

const near = (actual: number | null, expected: number, eps = 0.0005) => {
  assert.ok(actual !== null, 'expected a number, got null')
  assert.ok(Math.abs(actual - expected) < eps, `${String(actual)} is not near ${String(expected)}`)
}

void describe('the constants', () => {
  void it('are the numbers of the spec', () => {
    assert.equal(HONEST_MIN_RATE_GAMES, 10)
    assert.equal(HONEST_MIN_RANK_GAMES, 20)
    assert.equal(HONEST_SHRINK_K, 25)
  })
})

void describe('countedGames and honestBaseline', () => {
  void it('a DNF game is not a counted game', () => {
    assert.equal(countedGames(TEAM_RECORD), 134)
  })

  void it('the team rate uses counted games as the divisor', () => {
    assert.equal(TEAM.counted, 134)
    near(TEAM.winRate, 81 / 134)
    assert.equal(formatRatePct(TEAM.winRate ?? 0, 1), '60.4%')
    near(TEAM.goalDiffPerGame, 48 / 134)
  })

  void it('a team with no counted game has no baseline', () => {
    assert.deepEqual(honestBaseline(record({ dnf: 3 })), {
      counted: 0,
      winRate: null,
      goalDiffPerGame: null,
    })
  })
})

void describe('shrunkRate: the examples of the spec, at the team rate of 60.4%', () => {
  const teamRate = 0.604
  void it('20 wins in 31 games: raw 65%, shown 63%', () => {
    assert.equal(formatRatePct(shrunkRate(20, 31, teamRate)), '63%')
  })
  void it('18 wins in 35 games: raw 51%, shown 55%', () => {
    assert.equal(formatRatePct(shrunkRate(18, 35, teamRate)), '55%')
  })
  void it('69 wins in 113 games: raw 61%, shown 61%', () => {
    assert.equal(formatRatePct(shrunkRate(69, 113, teamRate)), '61%')
  })
  void it('no games gives the team rate; many games give the raw rate', () => {
    near(shrunkRate(0, 0, teamRate), teamRate)
    near(shrunkRate(9000, 10000, teamRate), 0.9, 0.001)
  })
  void it('K is a setting', () => {
    near(shrunkRate(6, 7, teamRate, 0), 6 / 7)
  })
})

void describe('winRateRange (95%)', () => {
  void it('is about +/-9 points at 113 games and +/-17 at 31', () => {
    const big = winRateRange(69, 113)
    assert.ok(big)
    near((big[1] - big[0]) / 2, 0.09, 0.005)
    const small = winRateRange(20, 31)
    assert.ok(small)
    near((small[1] - small[0]) / 2, 0.16, 0.012)
  })
  void it('a perfect record still has a range, inside 0 to 1', () => {
    const range = winRateRange(10, 10)
    assert.ok(range)
    near(range[0], 0.722, 0.002)
    assert.equal(range[1], 1)
    const none = winRateRange(0, 10)
    assert.ok(none)
    assert.equal(none[0], 0)
  })
  void it('no counted game: no range', () => {
    assert.equal(winRateRange(0, 0), null)
  })
})

void describe('honestNumbers', () => {
  void it('always gives the games; a DNF game is a game but not a counted game', () => {
    const n = honestNumbers(
      record({ wins: 15, losses: 9, dnf: 2, goalsFor: 84, goalsAgainst: 72 }),
      TEAM,
    )
    assert.equal(n.games, 26)
    assert.equal(n.counted, 24)
    assert.equal(n.dnf, 2)
    near(n.goalsForPerGame, 3.5)
    near(n.goalsAgainstPerGame, 3)
  })

  void it('under 10 counted games: the record only, no rate (6 wins in 7 games)', () => {
    const n = honestNumbers(record({ wins: 6, losses: 1, goalsFor: 30, goalsAgainst: 10 }), TEAM)
    assert.equal(n.games, 7)
    assert.equal(n.showRates, false)
    assert.equal(n.rankable, false)
    assert.equal(n.winRate, null)
    assert.equal(n.goalDiffPerGame, null)
    assert.equal(n.winRateRange, null)
    assert.equal(n.verdict, null)
  })

  void it('DNF games do not help to reach the minimum: 9 counted + 5 DNF shows no rate', () => {
    const n = honestNumbers(record({ wins: 9, dnf: 5 }), TEAM)
    assert.equal(n.games, 14)
    assert.equal(n.showRates, false)
  })

  void it('10 to 19 counted games: a rate, but not in a ranked list', () => {
    const n = honestNumbers(
      record({ wins: 7, losses: 2, otl: 1, goalsFor: 40, goalsAgainst: 30 }),
      TEAM,
    )
    assert.equal(n.showRates, true)
    assert.equal(n.rankable, false)
    near(n.winRate, (7 + 25 * (81 / 134)) / 35)
    near(n.goalDiffPerGame, (10 + 25 * (48 / 134)) / 35)
    assert.equal(n.verdict, 'too-close')
  })

  void it('20 counted games or more: in a ranked list', () => {
    assert.equal(honestNumbers(record({ wins: 12, losses: 8 }), TEAM).rankable, true)
    assert.equal(honestNumbers(record({ wins: 12, losses: 7, dnf: 4 }), TEAM).rankable, false)
  })

  void it('the top trio of the spec (15-9, 2 DNF) is too close to call', () => {
    const n = honestNumbers(
      record({ wins: 15, losses: 9, dnf: 2, goalsFor: 84, goalsAgainst: 72 }),
      TEAM,
    )
    assert.equal(n.verdict, 'too-close')
    assert.equal(honestVerdictLabel('too-close'), 'Too close to call')
    // 15 of 24 = 62.5% raw; shown is pulled toward 60.4%.
    assert.equal(formatRatePct(n.winRate ?? 0), '61%')
  })

  void it('a range fully above or below the team rate is not a tie', () => {
    const above = honestNumbers(record({ wins: 36, losses: 4 }), TEAM)
    assert.equal(above.verdict, 'above')
    const below = honestNumbers(record({ wins: 8, losses: 32 }), TEAM)
    assert.equal(below.verdict, 'below')
    assert.equal(honestVerdictLabel('above'), 'Above the team')
    assert.equal(honestVerdictLabel('below'), 'Below the team')
  })

  void it('the goal difference is pulled toward the team, the same way as the win rate', () => {
    // 10 games at +3.00 a game; the team is at about +0.36.
    const n = honestNumbers(record({ wins: 8, losses: 2, goalsFor: 50, goalsAgainst: 20 }), TEAM)
    near(n.goalDiffPerGame, (30 + 25 * (48 / 134)) / 35)
    assert.ok((n.goalDiffPerGame ?? 0) < 3)
    assert.ok((n.goalDiffPerGame ?? 0) > (TEAM.goalDiffPerGame ?? 0))
  })

  void it('no team baseline: no rate for any row', () => {
    const noTeam = honestBaseline(record({ dnf: 2 }))
    const n = honestNumbers(record({ wins: 30, losses: 10 }), noTeam)
    assert.equal(n.showRates, false)
    assert.equal(n.rankable, false)
    assert.equal(n.verdict, null)
  })

  void it('no counted game: the goals a game are null, not NaN', () => {
    const n = honestNumbers(record({ dnf: 3 }), TEAM)
    assert.equal(n.games, 3)
    assert.equal(n.goalsForPerGame, null)
    assert.equal(n.goalsAgainstPerGame, null)
  })
})

void describe('rankBest', () => {
  void it('leaves out rows under 20 counted games and leads with the goal difference', () => {
    const rows = [
      { id: 'hot-streak', r: record({ wins: 9, losses: 1, goalsFor: 60, goalsAgainst: 10 }) },
      { id: 'steady', r: record({ wins: 20, losses: 11, goalsFor: 110, goalsAgainst: 90 }) },
      { id: 'best', r: record({ wins: 22, losses: 13, goalsFor: 140, goalsAgainst: 100 }) },
      { id: 'under', r: record({ wins: 19, dnf: 6, goalsFor: 99, goalsAgainst: 1 }) },
    ].map(({ id, r }) => ({ item: id, numbers: honestNumbers(r, TEAM) }))
    assert.deepEqual(rankBest(rows), ['best', 'steady'])
  })
})

void describe('the formats', () => {
  void it('formatSignedPerGame', () => {
    assert.equal(formatSignedPerGame(0.412), '+0.41')
    assert.equal(formatSignedPerGame(-0.2), '-0.20')
    assert.equal(formatSignedPerGame(0), '0.00')
    assert.equal(formatSignedPerGame(-0.001), '0.00')
  })
  void it('formatRatePct', () => {
    assert.equal(formatRatePct(0.627), '63%')
    assert.equal(formatRatePct(81 / 134, 1), '60.4%')
  })
})
