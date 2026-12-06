/* eslint-disable @typescript-eslint/no-non-null-assertion, @typescript-eslint/no-unnecessary-condition -- tests index fixed fixtures */
import test from 'node:test'
import assert from 'node:assert/strict'
import type { PublicContractRow } from '@eanhl/db/queries'
import { buildCalendarFromTitles, seasonIndexOf, type SeasonCalendar } from './seasons.ts'
import { contractView, summarize, toTableContracts, type SeasonClock } from './view.ts'

const titles = [26, 27].map((o, i) => ({
  id: i + 1,
  name: `NHL ${String(o)}`,
  releaseOrder: o,
  launchedAt: o === 26 ? new Date('2025-10-01T00:00:00Z') : null,
}))
const base = buildCalendarFromTitles([
  { id: 0, name: 'NHL 22', releaseOrder: 22, launchedAt: null },
  ...titles,
])
// Table ids: 1000 + place in the line.
const cal: SeasonCalendar = { seasons: base.seasons.map((s, i) => ({ ...s, id: 1000 + i })) }
const id = (order: number, n: number) => 1000 + seasonIndexOf(cal, order, n)!
const clock = (order: number, n: number): SeasonClock => ({
  calendar: cal,
  currentIndex: seasonIndexOf(cal, order, n)!,
  currentLabel: `Season ${String(n)}, NHL ${String(order)}`,
})

function row(over: Partial<PublicContractRow> = {}): PublicContractRow {
  return {
    id: 1,
    playerId: 8,
    isAi: false,
    aiGoalieSide: null,
    aiSide: null,
    aiPosition: null,
    signedSeasonId: id(26, 3),
    contractType: 'two-way',
    capHit: 850_000,
    lengthYears: 3,
    signedTitleId: 1,
    signedTitleName: 'NHL 26',
    signedTitleOrder: 26,
    proposedBy: 'gm',
    approvedAt: new Date('2026-11-28T20:00:00Z'),
    gamertag: 'Ordinary_Samich',
    jerseyNumber: 14,
    ...over,
  }
}

void test('seasons left across titles, as the pages show them (3 seasons from Season 3, NHL 26)', () => {
  const at3 = contractView(row(), clock(26, 3))
  assert.equal(at3.yearsLeft, 3)
  assert.equal(at3.state, 'active')
  assert.equal(at3.leftText, '3 seasons left')
  assert.equal(at3.runsThrough, 'Season 5, NHL 26')
  assert.equal(at3.runsThroughShort, 'S5 NHL 26')
  assert.equal(at3.expiresText, 'Expires end of Season 5, NHL 26')
  assert.equal(at3.signedLabel, 'Season 3, NHL 26')
  assert.equal(at3.signedShort, 'S3 NHL 26')
  const at5 = contractView(row(), clock(26, 5))
  assert.equal(at5.yearsLeft, 1)
  assert.equal(at5.state, 'contract-year')
  assert.equal(at5.leftText, 'contract year')
  // The next season is in the next title: the deal is over.
  const at27 = contractView(row(), clock(27, 1))
  assert.equal(at27.yearsLeft, 0)
  assert.equal(at27.state, 'free-agent')
  assert.equal(at27.leftText, 'free agent')
  assert.equal(at27.expiresText, 'Expired end of Season 5, NHL 26')
})

void test('a deal that runs past the table names its last season ("Season 3, NHL 28")', () => {
  const v = contractView(row({ signedSeasonId: id(27, 2), lengthYears: 7 }), clock(27, 2))
  assert.equal(v.runsThrough, 'Season 3, NHL 28')
  assert.equal(v.expiresText, 'Expires end of Season 3, NHL 28')
  assert.equal(v.yearsLeft, 7)
})

void test('a view has the words the pages print and no private field', () => {
  const v = contractView(row({ contractType: 'entry-level' }), clock(26, 3))
  assert.equal(v.capText, '$850K')
  assert.equal(v.typeText, 'Entry-level')
  assert.equal(v.typeDetail, 'Entry-level (2-way)')
  assert.equal(v.termText, '3 seasons')
  assert.equal(v.termCompact, '3 szn')
  const keys = Object.keys(v)
  for (const bad of ['gmNote', 'why', 'explanation', 'replacedAt', 'status', 'approvedAt']) {
    assert.ok(!keys.includes(bad), `view has ${bad}`)
  }
  assert.ok(!JSON.stringify(v).includes('private'))
})

void test('AI deals: a call-up has no link and no table row; an AI goalie keeps its link', () => {
  const skater = contractView(
    row({ playerId: null, isAi: true, gamertag: 'Gill', jerseyNumber: null, aiPosition: 'RW' }),
    clock(27, 2),
  )
  assert.equal(skater.callUp, true)
  assert.equal(skater.linkable, false)
  assert.equal(skater.position, 'RW')
  assert.equal(skater.isAi, true)
  const jimmy = contractView(
    row({ playerId: 231, isAi: true, gamertag: 'Jimmy Cap' }),
    clock(27, 2),
  )
  assert.equal(jimmy.callUp, true)
  assert.equal(jimmy.linkable, false)
  const goalie = contractView(
    row({
      playerId: 229,
      isAi: true,
      aiGoalieSide: 'home',
      gamertag: 'Matteo Lehmann',
      signedSeasonId: id(27, 1),
    }),
    clock(27, 2),
  )
  assert.equal(goalie.callUp, false)
  assert.equal(goalie.linkable, true)
  const table = toTableContracts([skater, jimmy, goalie])
  assert.deepEqual(Object.keys(table), ['229'])
})

void test('summary: payroll against the $104M cap; a free agent adds no cap hit; contract years are counted', () => {
  const rows = [
    row({
      playerId: 1,
      gamertag: 'Silky',
      capHit: 8_500_000,
      lengthYears: 4,
      signedSeasonId: id(27, 1),
    }),
    row({
      playerId: 2,
      gamertag: 'Beev',
      capHit: 850_000,
      lengthYears: 2,
      signedSeasonId: id(27, 1),
    }),
    row({
      playerId: 3,
      gamertag: 'Old',
      capHit: 3_000_000,
      lengthYears: 1,
      signedSeasonId: id(26, 1),
    }),
  ]
  const views = rows.map((r) => contractView(r, clock(27, 2)))
  const s = summarize(views)
  assert.equal(s.signed, 2)
  assert.equal(s.freeAgents, 1)
  assert.equal(s.expiring, 1)
  assert.equal(s.payroll, 9_350_000)
  assert.equal(s.capLimit, 104_000_000)
  assert.equal(s.capSpace, 104_000_000 - 9_350_000)
  assert.equal(s.top?.gamertag, 'Silky')
})

void test('table deals: keyed by player id, free agents left out', () => {
  const views = [
    contractView(row({ playerId: 1, signedSeasonId: id(27, 1) }), clock(27, 2)),
    contractView(row({ playerId: 2, lengthYears: 1, signedSeasonId: id(26, 1) }), clock(27, 2)),
  ]
  const t = toTableContracts(views)
  assert.deepEqual(Object.keys(t), ['1'])
  assert.equal(t[1]?.capText, '$850K')
  assert.equal(t[1]?.state, 'active')
})

void test('names: a member shows the site name the player page heading shows; an AI player keeps its name', () => {
  const c = clock(27, 2)
  // Profile name wins over the gamertag.
  assert.equal(contractView(row({ gamertag: 'Ordinary_Samich' }), c, 'Beev').name, 'Beev')
  // No profile name (null or blank): the gamertag.
  assert.equal(contractView(row({ gamertag: 'Ordinary_Samich' }), c, null).name, 'Ordinary_Samich')
  assert.equal(contractView(row({ gamertag: 'Ordinary_Samich' }), c, '  ').name, 'Ordinary_Samich')
  assert.equal(contractView(row({ gamertag: 'Ordinary_Samich' }), c).name, 'Ordinary_Samich')
  // A long two-word name is shortened the way the heading shortens it.
  assert.equal(contractView(row({ gamertag: 'x' }), c, 'DaQuarius McBum').name, 'D. McBum')
  // An AI player keeps the stored AI name, even when a profile name is passed.
  const goalie = contractView(
    row({ playerId: 229, isAi: true, aiGoalieSide: 'home', gamertag: 'Matteo Lehmann' }),
    c,
    'Lehmann',
  )
  assert.equal(goalie.name, 'Matteo Lehmann')
  const skater = contractView(row({ playerId: null, isAi: true, gamertag: 'Gill' }), c)
  assert.equal(skater.name, 'Gill')
  // The gamertag stays on the view (keys), the table deal gets the site name.
  const v = contractView(
    row({ playerId: 8, gamertag: 'Ordinary_Samich', signedSeasonId: id(27, 1) }),
    c,
    'Beev',
  )
  assert.equal(v.gamertag, 'Ordinary_Samich')
  assert.equal(toTableContracts([v])[8]?.name, 'Beev')
})
