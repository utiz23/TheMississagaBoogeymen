import test from 'node:test'
import assert from 'node:assert/strict'
import { buildProposalInputs } from './stats.ts'

const zeros = {
  goals: 0,
  assists: 0,
  plusMinus: 0,
  shots: 0,
  hits: 0,
  interceptions: 0,
  blockedShots: 0,
  takeaways: 0,
  giveaways: 0,
  faceoffWins: 0,
  faceoffLosses: 0,
  penaltiesDrawn: 0,
  pim: 0,
  saves: null,
  goalsAgainst: null,
  shotsAgainst: null,
  despSaves: null,
  breakawaySaves: null,
  penSaves: null,
  pokechecks: null,
  scoreFor: 1,
  scoreAgainst: 2,
  result: 'LOSS' as const,
  isGoalie: false,
}

void test('inputs: games in all titles, games and average score this title, role', () => {
  const stats = {
    totalGames: new Map([
      [1, 129],
      [2, 30],
    ]),
    titleRows: [
      // Player 1: two games, 2 goals (+8) and 1 goal (+4): average 6 (losses, no win bonus).
      { ...zeros, playerId: 1, goals: 2 },
      { ...zeros, playerId: 1, goals: 1 },
      // Player 2: goalie games only.
      { ...zeros, playerId: 2, isGoalie: true, saves: 10, shotsAgainst: 10, goalsAgainst: 0 },
    ],
  }
  const [a, b, c] = buildProposalInputs([1, 2, 3], stats)
  assert.deepEqual(a, { playerId: 1, totalGames: 129, titleGames: 2, avgScore: 6, role: 'skater' })
  assert.equal(b?.role, 'goalie')
  assert.equal(b?.titleGames, 1)
  // Player 3 has no rows at all.
  assert.deepEqual(c, { playerId: 3, totalGames: 0, titleGames: 0, avgScore: null, role: 'skater' })
})
