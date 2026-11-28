/** Task contracts-a: the skater table's CONTRACTS tab. */
import test from 'node:test'
import assert from 'node:assert/strict'
import { resolveCell } from './metrics.ts'
import { SKATER_METRICS } from './skater-metrics.ts'
import type { SkaterDisplayRow, TableContract } from './types.ts'
import { CONTRACT_VIEW, SKATER_VIEWS, resolveViews, visibleKeysFor } from './views.ts'

const deal = (over: Partial<TableContract> = {}): TableContract => ({
  capHit: 850_000,
  capText: '$850K',
  contractType: 'two-way',
  typeText: '2-way deal',
  lengthYears: 1,
  termText: '1 yr',
  yearsLeft: 1,
  state: 'contract-year',
  ...over,
})

const row = (over: Partial<SkaterDisplayRow> = {}): SkaterDisplayRow => ({
  playerId: 8,
  gamertag: 'Beev',
  position: 'leftWing',
  gamesPlayed: 98,
  goals: 49,
  assists: 71,
  points: 120,
  plusMinus: 16,
  pim: 0,
  shots: 0,
  hits: 0,
  takeaways: 0,
  giveaways: 0,
  faceoffPct: null,
  passPct: null,
  shotAttempts: null,
  toiSeconds: null,
  expanded: null,
  ...over,
})

const text = (key: string, r: SkaterDisplayRow) => {
  const m = SKATER_METRICS[key]
  assert.ok(m, key)
  return resolveCell(m, r, false).text
}

void test('the CONTRACTS tab columns: cap hit, type, term, left, $ / PT', () => {
  const r = row({ contract: deal() })
  assert.equal(text('ct_cap', r), '$850K')
  assert.equal(text('ct_type', r), '2-way deal')
  assert.equal(text('ct_term', r), '1 yr')
  assert.equal(text('ct_left', r), 'CY')
  // $850K / 120 points = $7.1K
  assert.equal(text('ct_ppt', r), '$7.1K')
  assert.equal(resolveCell(SKATER_METRICS.ct_ppt!, r, false).value, 850_000 / 120)
})

void test('years left reads a number, CY or FA', () => {
  assert.equal(text('ct_left', row({ contract: deal({ yearsLeft: 3, state: 'active' }) })), '3')
  assert.equal(
    text('ct_left', row({ contract: deal({ yearsLeft: 0, state: 'free-agent' }) })),
    'FA',
  )
})

void test('no approved deal, or no points: dashes, never a zero', () => {
  for (const key of ['ct_cap', 'ct_type', 'ct_term', 'ct_left', 'ct_ppt']) {
    assert.equal(text(key, row()), '—', key)
    assert.equal(resolveCell(SKATER_METRICS[key]!, row({ contract: null }), false).value, null, key)
  }
  assert.equal(text('ct_ppt', row({ points: 0, contract: deal() })), '—')
  assert.equal(text('ct_cap', row({ points: 0, contract: deal() })), '$850K')
})

void test('the tab is its own view and never joins "All stats"', () => {
  const plain = resolveViews(SKATER_VIEWS, SKATER_METRICS, true)
  assert.ok(!plain.some((v) => v.id === 'contracts'))
  assert.ok(!plain.find((v) => v.id === 'all')?.keys.some((k) => k.startsWith('ct_')))
  const withTab = resolveViews([...SKATER_VIEWS, CONTRACT_VIEW], SKATER_METRICS, true)
  const tab = withTab[withTab.length - 1]
  assert.equal(tab?.id, 'contracts')
  assert.equal(tab?.defaultSort, 'ct_ppt')
  assert.deepEqual(visibleKeysFor(tab!), [
    'gp',
    'ct_cap',
    'ct_type',
    'ct_term',
    'ct_left',
    'ct_ppt',
  ])
  // It stays usable without EA expanded stats (archive titles).
  assert.ok(
    resolveViews([...SKATER_VIEWS, CONTRACT_VIEW], SKATER_METRICS, false).some(
      (v) => v.id === 'contracts',
    ),
  )
})
