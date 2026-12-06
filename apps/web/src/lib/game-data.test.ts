/**
 * Run: node --test apps/web/src/lib/game-data.test.ts
 */
import test from 'node:test'
import assert from 'node:assert/strict'
import {
  buildGameDetail,
  buildGameSummary,
  FIELD_NOTES,
  inlineJson,
  localDate,
} from './game-data.ts'

type Args = Parameters<typeof buildGameDetail>

const match = {
  id: 3208,
  gameTitleId: 3,
  gameMode: '6s',
  playedAt: new Date('2026-11-30T04:30:00Z'), // 21:30 on Nov 29 in Edmonton
  result: 'WIN',
  opponentName: 'Test </script> Club',
  opponentClubId: '555',
  scoreFor: 4,
  scoreAgainst: 1,
  shotsFor: 20,
  shotsAgainst: 10,
  hitsFor: 6,
  hitsAgainst: 4,
  faceoffPct: '56.52',
  timeOnAttack: 600,
  timeOnAttackAgainst: 400,
  ppGoals: 1,
  ppOpportunities: 3,
  ppGoalsAgainst: 0,
  ppOpportunitiesAgainst: 0,
  penaltyMinutes: null, // the worker stores 0 PIM as null
  penaltyMinutesAgainst: 4,
  bgmWasHome: true,
} as unknown as Args[0]

const zero = {
  assists: 0,
  shotAttempts: 0,
  deflections: 0,
  passAttempts: 0,
  passCompletions: 0,
  possession: 0,
  blockedShots: 0,
  takeaways: 0,
  giveaways: 0,
  interceptions: 0,
  shGoals: 0,
  saves: null,
  goalsAgainst: null,
  shotsAgainst: null,
  faceoffWins: 0,
  faceoffLosses: 0,
}
const bgmRows = [
  { ...zero, assists: 5, shotAttempts: 30, faceoffWins: 7, faceoffLosses: 1, possession: 500 },
  { ...zero, saves: 9, goalsAgainst: 1, shotsAgainst: 10 },
] as unknown as Args[3]
// Opponent skaters only: no goalie row, as EA usually sends.
const oppRows = [{ ...zero, assists: 1, takeaways: 0 }] as unknown as Args[4]

void test('summary: club-local date, raw result code, feed url', () => {
  const s = buildGameSummary(match, 'nhl27', false)
  assert.equal(s.played_date, '2026-11-29')
  assert.equal(s.played_at, '2026-11-30T04:30:00.000Z')
  assert.equal(s.result, 'WIN')
  assert.equal(s.url, '/api/v1/games/3208')
  assert.equal(localDate(new Date('2026-07-01T05:59:00Z')), '2026-06-30')
})

void test('detail: zeros stay 0, missing goalie data is null, faceoffs from BGM counters', () => {
  const d = buildGameDetail(match, 'nhl27', true, bgmRows, oppRows)
  assert.equal(d.finals, true)
  assert.equal(d.bgm_assists, 5)
  assert.equal(d.opp_takeaways, 0) // a hidden row on the page, but a real 0
  assert.equal(d.opp_pp_chances, 0)
  assert.equal(d.bgm_penalty_minutes, 0)
  assert.equal(d.opp_penalty_minutes, 4)
  assert.equal(d.bgm_faceoffs_won, 7)
  assert.equal(d.opp_faceoffs_won, 1)
  assert.equal(d.faceoff_pct_stored, 56.52)
  assert.equal(d.bgm_saves, 9)
  assert.equal(d.bgm_shots_faced, 10)
  assert.equal(d.opp_saves, null) // BGM shot 20 times; no opponent goalie row
  assert.equal(d.opp_goals_allowed, null)
  // Full set (TOA and FO% present): 70 / 25 / 5 / 0.
  assert.equal(d.dtw_weight_shots, 0.7)
  assert.equal(d.dtw_weight_toa, 0.25)
  assert.equal(d.dtw_weight_faceoffs, 0.05)
  assert.equal(d.dtw_weight_hits, 0)
  // 20/30 shots, 600/1000 s TOA, 56.52% faceoffs.
  assert.equal(d.dtw_bgm, 64.5)
})

void test('detail: no shots, no Deserve-to-Win score and no weights', () => {
  const noShots = { ...match, shotsFor: 0, shotsAgainst: 0 } as unknown as Args[0]
  const d = buildGameDetail(noShots, 'nhl27', false, bgmRows, oppRows)
  assert.equal(d.dtw_bgm, null)
  assert.equal(d.dtw_weight_shots, null)
  assert.equal(d.dtw_weight_toa, null)
  assert.equal(d.dtw_weight_faceoffs, null)
  assert.equal(d.dtw_weight_hits, null)
})

void test('field notes: the Deserve-to-Win notes give the current weights; hits do not count', () => {
  const weights = FIELD_NOTES['dtw_weight_*'] ?? ''
  assert.ok(weights.includes('shots 70%, time on attack 25%, faceoffs 5%'))
  assert.ok(weights.includes('shots 75%, time on attack 25%'))
  assert.ok(weights.includes('shots 95%, faceoffs 5%'))
  assert.ok(weights.includes('shots 100%'))
  assert.ok(weights.includes('dtw_weight_hits is always 0'))
  assert.ok(!(FIELD_NOTES.dtw_bgm ?? '').includes('hits'))
})

void test('detail: a side with no player rows has null player totals, not 0', () => {
  const d = buildGameDetail(match, 'nhl27', false, bgmRows, [] as unknown as Args[4])
  assert.equal(d.opp_assists, null)
  assert.equal(d.opp_giveaways, null)
  assert.equal(d.opp_shots, 10) // team value from the match row
})

void test('inline JSON cannot close its <script> tag', () => {
  const out = inlineJson(buildGameSummary(match, 'nhl27', false))
  assert.ok(!out.includes('</script>'))
  assert.equal((JSON.parse(out) as { opponent: string }).opponent, 'Test </script> Club')
})
