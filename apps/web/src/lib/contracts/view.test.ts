import test from 'node:test'
import assert from 'node:assert/strict'
import type { PublicContractRow } from '@eanhl/db/queries'
import { contractView, summarize, toTableContracts, type TitleClock } from './view.ts'

const ORDERS = [25, 26, 27, 28, 29]
const clock = (currentOrder: number, currentName: string): TitleClock => ({
  titleOrders: ORDERS.filter((o) => o <= currentOrder),
  currentOrder,
  currentName,
})

function row(over: Partial<PublicContractRow> = {}): PublicContractRow {
  return {
    id: 1,
    playerId: 8,
    contractType: 'two-way',
    capHit: 850_000,
    lengthYears: 2,
    signedTitleId: 3,
    signedTitleName: 'NHL 27',
    signedTitleOrder: 27,
    proposedBy: 'gm',
    approvedAt: new Date('2026-11-28T20:00:00Z'),
    gamertag: 'Ordinary_Samich',
    jerseyNumber: 14,
    ...over,
  }
}

void test('years left by title order, as the pages show them', () => {
  const at27 = contractView(row(), clock(27, 'NHL 27'))
  assert.equal(at27.yearsLeft, 2)
  assert.equal(at27.state, 'active')
  assert.equal(at27.leftText, '2 left')
  assert.equal(at27.runsThrough, 'NHL 28')
  const at28 = contractView(row(), clock(28, 'NHL 28'))
  assert.equal(at28.yearsLeft, 1)
  assert.equal(at28.state, 'contract-year')
  assert.equal(at28.leftText, 'contract year')
  const at29 = contractView(row(), clock(29, 'NHL 29'))
  assert.equal(at29.yearsLeft, 0)
  assert.equal(at29.state, 'free-agent')
  assert.equal(at29.leftText, 'free agent')
})

void test('a view has the words the pages print and no private field', () => {
  const v = contractView(row({ contractType: 'two-way' }), clock(27, 'NHL 27'))
  assert.equal(v.capText, '$850K')
  assert.equal(v.typeText, '2-way deal')
  assert.equal(v.termText, '2 yrs')
  const keys = Object.keys(v)
  for (const bad of ['gmNote', 'why', 'replacedAt', 'status', 'approvedAt']) {
    assert.ok(!keys.includes(bad), `view has ${bad}`)
  }
  // Nothing in the serialised view can carry a Date or a private note to the client.
  assert.ok(!JSON.stringify(v).includes('private'))
})

void test('summary: a free agent adds no cap hit; contract years are counted', () => {
  const rows = [
    row({ playerId: 1, gamertag: 'Silky', capHit: 8_500_000, lengthYears: 4 }),
    row({ playerId: 2, gamertag: 'Beev', capHit: 850_000, lengthYears: 1 }),
    row({ playerId: 3, gamertag: 'Old', capHit: 3_000_000, lengthYears: 1, signedTitleOrder: 26 }),
  ]
  const views = rows.map((r) => contractView(r, clock(27, 'NHL 27')))
  const s = summarize(views)
  assert.equal(s.signed, 2)
  assert.equal(s.freeAgents, 1)
  assert.equal(s.expiring, 1)
  assert.equal(s.totalCap, 9_350_000)
  assert.equal(s.top?.gamertag, 'Silky')
})

void test('table deals: keyed by player id, free agents left out', () => {
  const views = [
    contractView(row({ playerId: 1 }), clock(27, 'NHL 27')),
    contractView(row({ playerId: 2, lengthYears: 1, signedTitleOrder: 26 }), clock(27, 'NHL 27')),
  ]
  const t = toTableContracts(views)
  assert.deepEqual(Object.keys(t), ['1'])
  assert.equal(t[1]?.capText, '$850K')
  assert.equal(t[1]?.state, 'active')
})
