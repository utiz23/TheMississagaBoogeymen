/* eslint-disable @typescript-eslint/no-non-null-assertion -- tests index fixed fixtures */
import test from 'node:test'
import assert from 'node:assert/strict'
import { capCheck } from '@eanhl/db/front-office'
import type { PublicContractRow } from '@eanhl/db/queries'
import { CAP_LIMIT } from '../contracts/size.ts'
import { buildCalendarFromTitles, seasonIndexOf, seasonsLeft } from '../contracts/seasons.ts'
import type { SeasonCalendar } from '../contracts/seasons.ts'
import { contractView, summarize, type SeasonClock } from '../contracts/view.ts'
import {
  buildCapSheet,
  handleCapSheet,
  ownerKeyOf,
  type CapSheetDeps,
  type CapSheetInput,
} from './cap-sheet.ts'

const base = buildCalendarFromTitles([
  { id: 0, name: 'NHL 22', releaseOrder: 22, launchedAt: null },
  { id: 1, name: 'NHL 26', releaseOrder: 26, launchedAt: new Date('2025-10-01T00:00:00Z') },
  { id: 2, name: 'NHL 27', releaseOrder: 27, launchedAt: null },
])
const cal: SeasonCalendar = { seasons: base.seasons.map((s, i) => ({ ...s, id: 1000 + i })) }
const id = (order: number, n: number) => 1000 + seasonIndexOf(cal, order, n)!
const clock: SeasonClock = {
  calendar: cal,
  currentIndex: seasonIndexOf(cal, 27, 2)!,
  currentLabel: 'Season 2, NHL 27',
}

let nextId = 1
function row(over: Partial<PublicContractRow> = {}): PublicContractRow {
  nextId += 1
  return {
    id: nextId,
    playerId: nextId,
    isAi: false,
    aiGoalieSide: null,
    aiSide: null,
    aiPosition: null,
    signedSeasonId: id(27, 2),
    contractType: 'one-way',
    capHit: 1_000_000,
    lengthYears: 1,
    signedTitleId: 2,
    signedTitleName: 'NHL 27',
    signedTitleOrder: 27,
    proposedBy: 'gm',
    approvedAt: new Date('2026-11-28T20:00:00Z'),
    gamertag: `Player ${String(nextId)}`,
    jerseyNumber: null,
    ...over,
  }
}

const ROWS: PublicContractRow[] = [
  row({ playerId: 21, gamertag: 'Player A', capHit: 9_000_000, lengthYears: 4 }),
  row({ playerId: 22, gamertag: 'Player B', capHit: 5_500_000, lengthYears: 2 }),
  row({
    playerId: 23,
    gamertag: 'Player C',
    capHit: 2_000_000,
    lengthYears: 3,
    // Signed two seasons ago: this is the contract year.
    signedSeasonId: id(26, 5),
    signedTitleOrder: 26,
  }),
  // Signed in an earlier season, 1 year: it ended, so a free agent now and not in the sheet.
  row({
    playerId: 24,
    gamertag: 'Player D',
    capHit: 3_000_000,
    lengthYears: 1,
    signedSeasonId: id(26, 3),
    signedTitleOrder: 26,
  }),
  row({
    playerId: 25,
    gamertag: 'Goalie AI',
    isAi: true,
    aiGoalieSide: 'home',
    capHit: 2_500_000,
    lengthYears: 2,
  }),
  row({
    playerId: null,
    gamertag: 'Skater AI',
    isAi: true,
    aiPosition: 'LD',
    capHit: 1_250_000,
    lengthYears: 7,
  }),
]

const input: CapSheetInput = { rows: ROWS, clock, names: new Map([[21, 'Alpha']]) }
const TOKEN = 'k'.repeat(32)
const auth = { token: TOKEN, expected: TOKEN }
const deps = (load: CapSheetDeps['load']): CapSheetDeps => ({ load })

void test('the payroll is the sum of the running deals and the free agent adds nothing', () => {
  const sheet = buildCapSheet(input)
  const running = ROWS.filter((r) => r.gamertag !== 'Player D')
  assert.equal(
    sheet.payroll,
    running.reduce((s, r) => s + r.capHit, 0),
  )
  assert.equal(sheet.deals.length, running.length)
  assert.equal(
    sheet.payroll,
    sheet.deals.reduce((s, d) => s + d.capHit, 0),
  )
  assert.ok(!sheet.deals.some((d) => d.name === 'Player D'))
  assert.equal(sheet.cap, CAP_LIMIT)
  assert.equal(sheet.capSpace, CAP_LIMIT - sheet.payroll)
})

void test('payroll and space agree with the page summary of the same deals', () => {
  const views = ROWS.map((r) => contractView(r, clock))
  const s = summarize(views)
  const sheet = buildCapSheet(input)
  assert.equal(sheet.payroll, s.payroll)
  assert.equal(sheet.capSpace, s.capSpace)
})

void test('payroll by season equals the deals still running in that season', () => {
  const sheet = buildCapSheet(input)
  assert.equal(sheet.payrollBySeason.length, 8)
  sheet.payrollBySeason.forEach((p, k) => {
    assert.equal(p.k, k)
    const alive = sheet.deals.filter((d) => d.yearsLeft > k).reduce((s, d) => s + d.capHit, 0)
    assert.equal(p.payroll, alive, `season +${String(k)}`)
    assert.equal(p.space, CAP_LIMIT - alive)
  })
  assert.equal(sheet.payrollBySeason[0]!.label, 'Season 2, NHL 27')
  assert.equal(sheet.payrollBySeason[1]!.label, 'Season 3, NHL 27')
  // Only the 7-year AI skater deal is left in the last listed season, and it ends after season 6.
  assert.equal(sheet.payrollBySeason[6]!.payroll, 1_250_000)
  assert.equal(sheet.payrollBySeason[7]!.payroll, 0)
})

void test('each deal carries what capCheck needs: seasons left follow from length, signed index and now', () => {
  const sheet = buildCapSheet(input)
  assert.equal(sheet.currentIndex, clock.currentIndex)
  for (const d of sheet.deals) {
    assert.ok(d.yearsLeft >= 1)
    assert.equal(seasonsLeft(d.lengthYears, d.signedIndex, sheet.currentIndex), d.yearsLeft, d.name)
  }
  const c = sheet.deals.find((d) => d.name === 'Player C')!
  assert.equal(c.signedIndex, seasonIndexOf(cal, 26, 5))
  assert.equal(c.yearsLeft, 1)
  assert.equal(c.yearsLeft, 3 - (clock.currentIndex - c.signedIndex))
})

void test('owner keys are unique and name the member or the AI skater', () => {
  const sheet = buildCapSheet(input)
  const keys = sheet.deals.map((d) => d.ownerKey)
  assert.equal(new Set(keys).size, keys.length)
  assert.ok(keys.includes('p21'))
  assert.ok(keys.includes('ai:skater ai'))
  assert.equal(ownerKeyOf({ playerId: 5, gamertag: 'x' }), 'p5')
})

void test('the name is the site name, the gamertag when there is none; the order is biggest first', () => {
  const sheet = buildCapSheet(input)
  assert.equal(sheet.deals[0]!.name, 'Alpha')
  assert.equal(sheet.deals[0]!.capHit, 9_000_000)
  const caps = sheet.deals.map((d) => d.capHit)
  assert.deepEqual(
    caps,
    [...caps].sort((a, b) => b - a),
  )
})

void test('no private deal field is in the response', async () => {
  const withPrivate = ROWS.map((r) => ({
    ...r,
    gmNote: 'secret',
    why: 'secret',
    explanation: 'secret',
  })) as unknown as PublicContractRow[]
  const res = await handleCapSheet(
    auth,
    deps(() => Promise.resolve({ ...input, rows: withPrivate })),
  )
  const text = JSON.stringify(await res.json())
  assert.ok(!text.includes('secret'))
  for (const key of [
    'gm_note',
    'gmNote',
    'why',
    'explanation',
    'proposedBy',
    'approvedAt',
    'gamertag',
  ]) {
    assert.ok(!text.includes(`"${key}"`), `${key} must not be in the cap sheet`)
  }
})

void test('the route needs the token: 404 without, wrong or short token, and no read happens', async () => {
  let reads = 0
  const d = deps(() => {
    reads += 1
    return Promise.resolve(input)
  })
  for (const a of [
    { token: null, expected: TOKEN },
    { token: 'z'.repeat(32), expected: TOKEN },
    { token: 'short', expected: 'short' },
    { token: TOKEN, expected: undefined },
  ]) {
    assert.equal((await handleCapSheet(a, d)).status, 404)
  }
  assert.equal(reads, 0)
})

void test('with the token the sheet is JSON and never cached', async () => {
  const res = await handleCapSheet(
    auth,
    deps(() => Promise.resolve(input)),
  )
  assert.equal(res.status, 200)
  assert.equal(res.headers.get('cache-control'), 'no-store')
  const body = (await res.json()) as { payroll: number }
  assert.equal(body.payroll, buildCapSheet(input).payroll)
})

void test('a failed read or no running season gives 503, never a payroll of 0', async () => {
  assert.equal(
    (
      await handleCapSheet(
        auth,
        deps(() => Promise.reject(new Error('down'))),
      )
    ).status,
    503,
  )
  assert.equal(
    (
      await handleCapSheet(
        auth,
        deps(() => Promise.resolve(null)),
      )
    ).status,
    503,
  )
})

void test('the sheet deals feed capCheck (F4) and agree with the sheet payroll by season', () => {
  const sheet = buildCapSheet(input)
  const deals = sheet.deals.map((d) => ({
    ownerKey: d.ownerKey,
    capHit: d.capHit,
    lengthYears: d.lengthYears,
    signedIndex: d.signedIndex,
  }))
  const next = { contractType: 'one-way' as const, capHit: 1_000_000, seasons: 3 }
  // A free agent adds only the new cap hit.
  const added = capCheck({
    deals,
    replaceOwner: 'p24',
    next,
    currentIndex: sheet.currentIndex,
    cap: sheet.cap,
  })
  assert.ok(added.ok)
  added.payrollBySeason.forEach((p, k) => {
    assert.equal(p, sheet.payrollBySeason[k]!.payroll + 1_000_000)
  })
  // A replacement frees the old deal in every season.
  const replaced = capCheck({
    deals,
    replaceOwner: 'p21',
    next,
    currentIndex: sheet.currentIndex,
    cap: sheet.cap,
  })
  assert.ok(replaced.ok)
  replaced.payrollBySeason.forEach((p, k) => {
    const old = k < 4 ? 9_000_000 : 0
    assert.equal(p, sheet.payrollBySeason[k]!.payroll - old + 1_000_000)
  })
})
