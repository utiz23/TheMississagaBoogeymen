/**
 * Score of a game where one team quit (winnerByDnf). EA's `score` field can
 * leave out the quitting player's goal (match 971: score 4-1, raw count and
 * player lines 4-2). The raw count (gfraw/garaw) is used only when the game is
 * not a 3-0 forfeit AND the raw count equals the player lines on both sides
 * (match 2684: raw 5-4, player lines 5-2, so EA's 5-2 stays).
 */

import test from 'node:test'
import assert from 'node:assert/strict'
import { transformMatch } from './transform.js'

function player(name: string, goals: number, dnf = false): Record<string, string> {
  return {
    playername: name,
    position: 'center',
    skgoals: String(goals),
    skassists: '0',
    skplusmin: '0',
    skshots: '0',
    skhits: '0',
    skpim: '0',
    sktakeaways: '0',
    skgiveaways: '0',
    skfow: '0',
    skfol: '0',
    skpassattempts: '0',
    skpasspct: '0',
    skshotattempts: '0',
    skbs: '0',
    skppg: '0',
    skshg: '0',
    skinterceptions: '0',
    skpenaltiesdrawn: '0',
    skpossession: '0',
    skdeflections: '0',
    sksaucerpasses: '0',
    isGuest: '0',
    player_dnf: dnf ? '1' : '0',
    removedReason: dnf ? '7' : '6',
    teamSide: '1',
  }
}

function payload(o: {
  score: [number, number]
  raw?: [number, number]
  ourGoals: number[]
  oppGoals: number[]
  ourResult: string
  ourWinnerByDnf?: string
  oppWinnerByDnf?: string
}): unknown {
  const [sf, sa] = o.score
  const club = (
    s: number,
    a: number,
    raw: [number, number] | undefined,
    wbd: string,
    res: string,
    name: string,
  ) => ({
    score: String(s),
    goals: String(s),
    goalsAgainst: String(a),
    shots: '10',
    result: res,
    winnerByDnf: wbd,
    ...(raw ? { gfraw: String(raw[0]), garaw: String(raw[1]) } : {}),
    details: { name },
  })
  return {
    matchId: '99999999999999',
    timestamp: '1715520000',
    clubs: {
      '19224': club(sf, sa, o.raw, o.ourWinnerByDnf ?? '0', o.ourResult, 'BGM'),
      '88888': club(
        sa,
        sf,
        o.raw ? [o.raw[1], o.raw[0]] : undefined,
        o.oppWinnerByDnf ?? '0',
        '10',
        'Opp',
      ),
    },
    aggregate: {
      '19224': { skfow: '0', faceofftotal: '0', pim: '0' },
      '88888': { skfow: '0', faceofftotal: '0', pim: '0' },
    },
    players: {
      '19224': Object.fromEntries(
        o.ourGoals.map((g, i) => [String(1001 + i), player(`us${String(i)}`, g)]),
      ),
      '88888': Object.fromEntries(
        o.oppGoals.map((g, i) => [String(2001 + i), player(`opp${String(i)}`, g, i === 0)]),
      ),
    },
  }
}

const run = (p: unknown) => transformMatch(p, 1, '19224', 'gameType5', 'BGM').match

void test('quit game, raw count = player lines (971 shape): the raw count is the score', () => {
  const m = run(
    payload({
      score: [4, 1],
      raw: [4, 2],
      ourGoals: [2, 1, 1],
      oppGoals: [1, 1],
      ourResult: '16385',
      ourWinnerByDnf: '1',
    }),
  )
  assert.equal(m.scoreFor, 4)
  assert.equal(m.scoreAgainst, 2)
  assert.equal(m.result, 'WIN')
})

void test('quit game, raw count differs from player lines (2684 shape): EA score stays', () => {
  const m = run(
    payload({
      score: [5, 2],
      raw: [5, 4],
      ourGoals: [3, 2],
      oppGoals: [1, 1],
      ourResult: '16385',
      ourWinnerByDnf: '1',
    }),
  )
  assert.equal(m.scoreFor, 5)
  assert.equal(m.scoreAgainst, 2)
})

void test('3-0 forfeit win keeps 3-0 even when raw count = player lines', () => {
  const m = run(
    payload({
      score: [3, 0],
      raw: [2, 0],
      ourGoals: [2],
      oppGoals: [0],
      ourResult: '16385',
      ourWinnerByDnf: '1',
    }),
  )
  assert.equal(m.scoreFor, 3)
  assert.equal(m.scoreAgainst, 0)
})

void test('0-3 forfeit loss (we quit) keeps 0-3', () => {
  const m = run(
    payload({
      score: [0, 3],
      raw: [1, 2],
      ourGoals: [1],
      oppGoals: [2],
      ourResult: '10',
      oppWinnerByDnf: '1',
    }),
  )
  assert.equal(m.scoreFor, 0)
  assert.equal(m.scoreAgainst, 3)
  assert.equal(m.result, 'DNF')
})

void test('no quit: the raw count is never used, even if it differs', () => {
  const m = run(
    payload({ score: [4, 1], raw: [4, 2], ourGoals: [2, 1, 1], oppGoals: [1, 1], ourResult: '1' }),
  )
  assert.equal(m.scoreFor, 4)
  assert.equal(m.scoreAgainst, 1)
})

void test('quit game without raw fields: EA score stays', () => {
  const m = run(
    payload({
      score: [4, 1],
      ourGoals: [2, 1, 1],
      oppGoals: [1, 1],
      ourResult: '16385',
      ourWinnerByDnf: '1',
    }),
  )
  assert.equal(m.scoreAgainst, 1)
})
