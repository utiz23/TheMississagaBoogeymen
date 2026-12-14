import test from 'node:test'
import assert from 'node:assert/strict'
import { insightView, type InsightLine, type Insights } from '../../lib/games/insights.ts'

/**
 * The component draws `insightView(...)`; the node test runner cannot load .tsx, so this test
 * reads the view model: what groups, rows, arrows, tones and bar heights the component gets.
 */

const line = (
  over: Partial<InsightLine> & { key: string; group: InsightLine['group'] },
): InsightLine => ({
  headline: 'Stick Menace is running people over',
  metricLabel: 'Hits / game',
  value: '7.4',
  direction: 'up',
  tone: 'good',
  seasonText: 'season 4.0',
  detail: {
    summary: '7.4 hits a game over the last 10, against 4.0 for the season.',
    bars: Array.from({ length: 10 }, (_, i) => ({
      label: `Opp${i}`,
      value: i === 0 ? 0 : i * 2,
      over: i * 2 > 4,
    })),
    seasonValue: 4,
    facts: [{ label: 'season', value: '4.0' }],
  },
  ...over,
})

const EMPTY: Insights = { club: [], hot: [], cold: [] }

void test('nothing to show returns null', () => {
  assert.equal(insightView(EMPTY), null)
})

void test('only groups that have lines appear, in the order Club, Hot, Cold', () => {
  const v = insightView({
    club: [],
    hot: [line({ key: 'h', group: 'hot' })],
    cold: [line({ key: 'c', group: 'cold', tone: 'bad', direction: 'down' })],
  })
  assert.deepEqual(
    v?.map((g) => g.label),
    ['Hot', 'Cold'],
  )
})

void test('a row carries the headline, the metric, the value, an arrow and the tone', () => {
  const v = insightView({
    ...EMPTY,
    cold: [line({ key: 'c', group: 'cold', tone: 'bad', direction: 'down', value: '1' })],
  })
  const row = v?.[0]?.rows[0]
  assert.equal(row?.arrow, '↓')
  assert.equal(row?.tone, 'bad')
  assert.equal(row?.value, '1')
  assert.equal(row?.metricLabel, 'Hits / game')
  const up = insightView({ ...EMPTY, hot: [line({ key: 'h', group: 'hot' })] })?.[0]?.rows[0]
  assert.equal(up?.arrow, '↑')
  assert.equal(up?.tone, 'good')
})

void test('the detail has 10 bars, a season line and the facts', () => {
  const row = insightView({ ...EMPTY, hot: [line({ key: 'h', group: 'hot' })] })?.[0]?.rows[0]
  assert.equal(row?.bars.length, 10)
  assert.equal(row?.facts.length, 1)
  // Highest bar is 18 of a 0..18 range: 100%. Season 4 of 18: 22.2%.
  assert.equal(row?.bars[9]?.heightPct, 100)
  assert.equal(row?.seasonLinePct, 22.2)
  // A zero bar stays visible.
  assert.equal(row?.bars[0]?.heightPct, 3)
  assert.equal(row?.bars[0]?.text, '0')
})

void test('bar text override (W / L) wins over the number', () => {
  const l = line({ key: 'k', group: 'club' })
  l.detail.bars[0] = { label: 'X', value: 100, over: true, text: 'W' }
  const row = insightView({ ...EMPTY, club: [l] })?.[0]?.rows[0]
  assert.equal(row?.bars[0]?.text, 'W')
})

void test('negative bars (plus/minus) stay inside 0 to 100 percent', () => {
  const l = line({ key: 'p', group: 'cold' })
  l.detail.bars = [
    { label: 'A', value: -3, over: false },
    { label: 'B', value: 2, over: true },
  ]
  l.detail.seasonValue = -0.5
  const row = insightView({ ...EMPTY, cold: [l] })?.[0]?.rows[0]
  for (const b of row?.bars ?? []) assert.ok(b.heightPct >= 3 && b.heightPct <= 100)
  assert.ok((row?.seasonLinePct ?? -1) >= 0 && (row?.seasonLinePct ?? 101) <= 100)
})

void test('a club tile key is the metric and its window', () => {
  const wins = line({ key: 'w', group: 'club', metricLabel: 'Wins, last 10' })
  const share = line({ key: 's', group: 'club', metricLabel: 'Goal share' })
  const rows = insightView({ ...EMPTY, club: [wins, share] })?.[0]?.rows
  assert.equal(rows?.[0]?.tileKey, 'Wins · last 10')
  assert.equal(rows?.[1]?.tileKey, 'Goal share · last 10')
})

void test('a hot group alone is one group; club alone is one group', () => {
  assert.equal(insightView({ ...EMPTY, hot: [line({ key: 'h', group: 'hot' })] })?.length, 1)
  assert.equal(
    insightView({ ...EMPTY, club: [line({ key: 'c', group: 'club' })] })?.[0]?.key,
    'club',
  )
})
