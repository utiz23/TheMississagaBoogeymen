/**
 * Run: node --test apps/web/src/lib/overall/section-model.test.ts
 */
import test from 'node:test'
import assert from 'node:assert/strict'
import type { TitleProfile } from '@eanhl/db/queries'
import {
  FORM_STAT_LABELS,
  INGREDIENT_LABELS,
  LOWER_IS_BETTER,
  arrowOf,
  breakdownShares,
  comparePointRows,
  dateRange,
  defaultCompareTarget,
  formChange,
  formNotice,
  formatStat,
  leadCount,
  leader,
  partShare,
  rankLabel,
  rankedProfiles,
  signedPoints,
  teamBarShare,
  totalLine,
  trianglePoints,
  wholeNumber,
} from './section-model.ts'

const profile = (
  playerId: number,
  overall: number | null,
  rank: number | null = null,
): TitleProfile =>
  ({
    playerId,
    gamertag: `p${String(playerId)}`,
    games: 50,
    detail: {
      overall:
        overall === null
          ? null
          : { overall, offence: overall, defence: overall, possession: overall },
      rank,
    },
  }) as TitleProfile

void test('labels: every ingredient and Form stat has one; fewer giveaways is better', () => {
  assert.equal(INGREDIENT_LABELS.eaOffence, "EA's offence rating")
  assert.equal(INGREDIENT_LABELS.giveawaysPerPuckMinute, 'Fewer giveaways')
  assert.equal(Object.keys(INGREDIENT_LABELS).length, 11)
  assert.equal(FORM_STAT_LABELS.giveawaysPerPuckMinute, 'Giveaways per puck min')
  assert.equal(Object.keys(FORM_STAT_LABELS).length, 8)
  assert.deepEqual([...LOWER_IS_BETTER], ['giveawaysPerPuckMinute'])
})

void test('defaultCompareTarget: the player one place above, the second for the top player', () => {
  const list = [profile(4, 70), profile(2, 90), profile(3, 80), profile(1, 80)]
  // ranked: 2 (90), 1 (80), 3 (80), 4 (70)
  assert.equal(defaultCompareTarget(list, 3), 1)
  assert.equal(defaultCompareTarget(list, 4), 3)
  assert.equal(defaultCompareTarget(list, 2), 1)
})

void test('defaultCompareTarget edge cases: unranked, unknown or only ranked player', () => {
  assert.equal(defaultCompareTarget([profile(1, 80), profile(2, null), profile(3, 70)], 2), null)
  assert.equal(defaultCompareTarget([profile(1, 80), profile(2, 70)], 9), null)
  assert.equal(defaultCompareTarget([profile(1, 80), profile(2, null)], 1), null)
  assert.equal(defaultCompareTarget([], 1), null)
})

void test('rankedProfiles: players with an Overall only, best first, ties by id', () => {
  const list = [profile(4, 70), profile(5, null), profile(3, 80), profile(1, 80)]
  assert.deepEqual(
    rankedProfiles(list).map((p) => p.playerId),
    [1, 3, 4],
  )
})

void test('leader decides on the numbers as shown', () => {
  assert.equal(leader(87.0, 86.5, 0, false), 'tie')
  assert.equal(leader(88, 89, 0, false), 'b')
  assert.equal(leader(1.23, 1.53, 2, true), 'a')
  assert.equal(leader(null, 2, 2, false), null)
  assert.equal(leader(2, null, 2, false), null)
})

void test('leadCount: ties and missing rows count for neither', () => {
  assert.deepEqual(leadCount(['a', 'b', 'b', 'tie', null]), { a: 1, b: 2 })
})

void test('formChange: better, worse, steady and a zero season', () => {
  assert.deepEqual(formChange(0.7, 1.45, false), { kind: 'better', percent: 107 })
  assert.deepEqual(formChange(1.28, 1.47, true), { kind: 'worse', percent: 15 })
  assert.equal(formChange(3.05, 3.23, false)?.kind, 'steady')
  assert.deepEqual(formChange(0, 1, false), { kind: 'better', percent: null })
  assert.deepEqual(formChange(0, 1, true), { kind: 'worse', percent: null })
  assert.equal(formChange(0, 0, false)?.kind, 'steady')
  assert.equal(formChange(null, 1, false), null)
  assert.equal(formChange(1, null, false), null)
})

void test('arrowOf: the whole-number change, or null', () => {
  assert.equal(arrowOf(86.98, 85), 2)
  assert.equal(arrowOf(83.4, 85), -2)
  assert.equal(arrowOf(85.4, 85), null)
  assert.equal(arrowOf(87, null), null)
  assert.equal(arrowOf(null, 85), null)
})

void test('trianglePoints: 40 at the centre, 99 at the corner, values clamped', () => {
  const near = (a: [number, number] | undefined, x: number, y: number) => {
    assert.ok(a !== undefined && Math.abs(a[0] - x) < 1e-9 && Math.abs(a[1] - y) < 1e-9, String(a))
  }
  const [top, left, right] = trianglePoints([99, 70, 40], 200)
  near(top, 100, 112 - 80)
  const r = (80 * 30) / 59
  near(left, 100 - r * Math.cos(Math.PI / 6), 112 + r / 2)
  near(right, 100, 112)
  assert.deepEqual(trianglePoints([120, 10, 40], 200), trianglePoints([99, 40, 40], 200))
})

void test('rankLabel: ordinals and shared ranks', () => {
  const list = [profile(1, 90, 1), profile(2, 89, 1), profile(3, 80, 3), profile(4, 70, 4)]
  assert.equal(rankLabel(1, list), '1ST · SHARED')
  assert.equal(rankLabel(3, list), '3RD')
  assert.equal(rankLabel(4, list), '4TH')
  assert.equal(rankLabel(2, [profile(2, 80, 2)]), '2ND')
  assert.equal(rankLabel(11, []), '11TH')
  assert.equal(rankLabel(21, []), '21ST')
})

void test('formatStat: a dash for no number, percent for pass %', () => {
  assert.equal(formatStat('goals', 1.214, 2), '1.21')
  assert.equal(formatStat('eaOffence', 89.4, 0), '89')
  assert.equal(formatStat('passPct', 0.7251, 0), '73%')
  for (const v of [null, undefined, NaN, Infinity]) {
    assert.equal(formatStat('goals', v, 2), '–')
    assert.equal(wholeNumber(v), '–')
  }
  assert.equal(wholeNumber(86.5), '87')
})

void test('signedPoints and totalLine: the total is the shown whole number', () => {
  assert.equal(signedPoints(7.7), '+7.7')
  assert.equal(signedPoints(-1.2), '-1.2')
  assert.equal(signedPoints(0), '0.0')
  assert.equal(signedPoints(null), '–')
  assert.deepEqual(totalLine(87.11), { diff: '+17', total: '87' })
  assert.deepEqual(totalLine(65.12), { diff: '-5', total: '65' })
  assert.deepEqual(totalLine(70.2), { diff: '+0', total: '70' })
})

void test('comparePointRows: both players side by side, a missing row is null', () => {
  const rows = comparePointRows(
    [{ key: 'goals', weight: 0.25, points: 3 }],
    [
      { key: 'goals', weight: 0.25, points: -1 },
      { key: 'other', weight: null, points: 2 },
    ],
  )
  assert.deepEqual(rows, [
    { key: 'goals', a: 3, b: -1 },
    { key: 'other', a: null, b: 2 },
  ])
})

void test('partShare: the 40 to 99 scale', () => {
  assert.equal(partShare(40), 0)
  assert.equal(partShare(99), 1)
  assert.equal(partShare(12), 0)
  assert.equal(partShare(69.5), 0.5)
})

void test('breakdownShares: the longer of the two ends below the right edge', () => {
  const s = breakdownShares(1.21, 0.8)
  assert.ok(Math.abs((s.mine ?? 0) - 1 / 1.15) < 1e-9)
  assert.ok(Math.abs((s.average ?? 0) - 0.8 / (1.21 * 1.15)) < 1e-9)
  assert.deepEqual(breakdownShares(null, null), { mine: null, average: null })
  assert.deepEqual(breakdownShares(0, 0), { mine: 0, average: 0 })
  assert.equal(breakdownShares(null, 2).mine, null)
})

void test('teamBarShare: place in the team range, longer is better', () => {
  assert.equal(teamBarShare(2, [1, 2], false), 0.95)
  assert.equal(teamBarShare(1, [1, 2], false), 0.1)
  assert.equal(teamBarShare(1, [1, 2], true), 0.95)
  assert.equal(teamBarShare(1, [1, 1, null], false), 0.95)
  assert.equal(teamBarShare(null, [1, 2], false), null)
})

void test('dateRange reads the stored Edmonton dates without a time-zone shift', () => {
  assert.equal(dateRange('2026-12-01', '2026-12-20'), 'Dec 1 to Dec 20')
  assert.equal(dateRange('2026-12-14', '2026-12-14'), 'Dec 14')
})

void test('formNotice: under 40 games, or 40 games with no earlier Overall', () => {
  assert.equal(formNotice(36), '36 counted games. Recent form starts at 40.')
  assert.equal(formNotice(45), 'Recent form is not available for these games.')
})
