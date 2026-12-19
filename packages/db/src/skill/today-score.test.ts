import test from 'node:test'
import assert from 'node:assert/strict'
import { todaySkaterScore, type SkaterScoreInput } from './today-score.js'

const ZERO: SkaterScoreInput = {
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
}

void test('todaySkaterScore: 2 goals, 1 assist, +2, a win', () => {
  const line = { ...ZERO, goals: 2, assists: 1, plusMinus: 2 }
  assert.ok(Math.abs(todaySkaterScore(line, true) - 12.65) < 1e-9)
  assert.ok(Math.abs(todaySkaterScore(line, false) - 11.65) < 1e-9)
})
