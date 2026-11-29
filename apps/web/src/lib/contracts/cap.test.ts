/* eslint-disable @typescript-eslint/no-non-null-assertion, @typescript-eslint/no-unnecessary-condition -- tests index fixed fixtures */
import test from 'node:test'
import assert from 'node:assert/strict'
import type { PublicContractRow } from '@eanhl/db/queries'
import {
  buildBreakdown,
  buildCapSummary,
  capGroupOf,
  groupOfView,
  positionCode,
  type CapEntry,
} from './cap.ts'
import { CAP_LIMIT, MIN_CAP_HIT } from './size.ts'
import { buildCalendarFromTitles, seasonIndexOf, type SeasonCalendar } from './seasons.ts'
import { contractView, summarize, type ContractView, type SeasonClock } from './view.ts'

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
const cal: SeasonCalendar = { seasons: base.seasons.map((s, i) => ({ ...s, id: 1000 + i })) }
const id = (order: number, n: number) => 1000 + seasonIndexOf(cal, order, n)!
const clock: SeasonClock = {
  calendar: cal,
  currentIndex: seasonIndexOf(cal, 27, 2)!,
  currentLabel: 'Season 2, NHL 27',
}

function row(over: Partial<PublicContractRow> = {}): PublicContractRow {
  return {
    id: 1,
    playerId: 8,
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
    gamertag: 'Gamer',
    jerseyNumber: null,
    ...over,
  }
}

const POS: Record<number, string> = { 1: 'leftWing', 2: 'defenseMen', 3: 'center', 4: 'defenseMen' }
const positionOf = (pid: number) => POS[pid] ?? null

/** A small club: 4 members, 1 AI goalie, 2 AI skaters (one with no position), 1 free agent. */
function fixture(): { entries: CapEntry[]; views: ContractView[] } {
  const rows: { r: PublicContractRow; points: number | null; name: string }[] = [
    {
      r: row({ id: 1, playerId: 1, capHit: 8_500_000, lengthYears: 3 }),
      points: 100,
      name: 'Silky',
    },
    { r: row({ id: 2, playerId: 2, capHit: 6_000_000, lengthYears: 1 }), points: 40, name: 'Erb' },
    { r: row({ id: 3, playerId: 3, capHit: 850_000, lengthYears: 2 }), points: 120, name: 'Beev' },
    { r: row({ id: 4, playerId: 4, capHit: 2_000_000, lengthYears: 7 }), points: 0, name: 'Raz' },
    {
      r: row({
        id: 5,
        playerId: 229,
        isAi: true,
        aiGoalieSide: 'home',
        capHit: 3_000_000,
        lengthYears: 2,
        gamertag: 'Matteo Lehmann',
      }),
      points: null,
      name: '',
    },
    {
      r: row({
        id: 6,
        playerId: null,
        isAi: true,
        aiPosition: 'RD',
        capHit: 1_500_000,
        lengthYears: 4,
        gamertag: 'Nagy',
      }),
      points: null,
      name: '',
    },
    {
      r: row({
        id: 7,
        playerId: null,
        isAi: true,
        capHit: 900_000,
        lengthYears: 1,
        gamertag: 'Lee',
      }),
      points: null,
      name: '',
    },
    // A free agent: ended last title. Never part of any split.
    {
      r: row({ id: 8, playerId: 5, capHit: 9_900_000, lengthYears: 1, signedSeasonId: id(26, 1) }),
      points: 500,
      name: 'Gone',
    },
  ]
  const views = rows.map(({ r, name }) => contractView(r, clock, name === '' ? null : name))
  const entries = views.map((view, i) => ({
    view,
    group: groupOfView(view, positionOf),
    points: rows[i]!.points,
  }))
  return { entries, views }
}

void test('position text maps to a group; unknown stays unknown', () => {
  assert.equal(capGroupOf('leftWing'), 'F')
  assert.equal(capGroupOf('center'), 'F')
  assert.equal(capGroupOf('RW'), 'F')
  assert.equal(capGroupOf('W'), 'F')
  assert.equal(capGroupOf('defenseMen'), 'D')
  assert.equal(capGroupOf('LD'), 'D')
  assert.equal(capGroupOf('rightDefense'), 'D')
  assert.equal(capGroupOf('goalie'), 'G')
  assert.equal(capGroupOf('G'), 'G')
  assert.equal(capGroupOf(null), 'U')
  assert.equal(capGroupOf('  '), 'U')
})

void test('every split adds up to the payroll the cap block shows', () => {
  const { entries, views } = fixture()
  const b = buildBreakdown(entries, clock)
  const payroll = summarize(views).payroll
  assert.equal(
    payroll,
    8_500_000 + 6_000_000 + 850_000 + 2_000_000 + 3_000_000 + 1_500_000 + 900_000,
  )
  assert.equal(b.payroll, payroll)
  const sum = (xs: { total: number }[]) => xs.reduce((s, x) => s + x.total, 0)
  assert.equal(sum(b.byGroup), payroll, 'by position')
  assert.equal(b.real.total + b.ai.total, payroll, 'real + AI')
  assert.equal(sum(b.comingOff), payroll, 'off the books (incl. later)')
  const count = (xs: { count: number }[]) => xs.reduce((s, x) => s + x.count, 0)
  assert.equal(count(b.byGroup), 7)
  assert.equal(count(b.comingOff), 7)
  assert.equal(b.real.count + b.ai.count, 7)
})

void test('by position: forwards, defence, goalies, and unknown only when someone is in it', () => {
  const { entries } = fixture()
  const b = buildBreakdown(entries, clock)
  const get = (g: string) => b.byGroup.find((x) => x.group === g)
  assert.equal(get('F')?.total, 8_500_000 + 850_000) // Silky, Beev
  assert.equal(get('D')?.total, 6_000_000 + 2_000_000 + 1_500_000) // Erb, Raz, AI RD
  assert.equal(get('G')?.total, 3_000_000)
  assert.equal(get('U')?.total, 900_000) // AI skater with no position
  const noUnknown = buildBreakdown(
    entries.filter((e) => e.view.name !== 'Lee'),
    clock,
  )
  assert.equal(
    noUnknown.byGroup.find((x) => x.group === 'U'),
    undefined,
  )
})

void test('members vs AI', () => {
  const b = buildBreakdown(fixture().entries, clock)
  assert.deepEqual(b.real, { count: 4, total: 8_500_000 + 6_000_000 + 850_000 + 2_000_000 })
  assert.deepEqual(b.ai, { count: 3, total: 3_000_000 + 1_500_000 + 900_000 })
})

void test('off the books: the next 4 seasons by name, then later; the free agent is not there', () => {
  const b = buildBreakdown(fixture().entries, clock)
  assert.equal(b.comingOff.length, 5)
  // Now: Season 2, NHL 27. 1 left = ends this season.
  const [s1, s2, s3, s4, later] = b.comingOff
  assert.equal(s1!.label, 'Season 2, NHL 27')
  assert.deepEqual(s1!.names, ['Erb', 'Lee']) // biggest cap hit first
  assert.equal(s1!.total, 6_900_000)
  assert.equal(s2!.label, 'Season 3, NHL 27')
  assert.deepEqual(s2!.names, ['Matteo Lehmann', 'Beev'])
  assert.equal(s3!.label, 'Season 4, NHL 27')
  assert.deepEqual(s3!.names, ['Silky'])
  assert.equal(s4!.label, 'Season 5, NHL 27')
  assert.deepEqual(s4!.names, ['Nagy'])
  assert.equal(later!.label, 'Later')
  assert.deepEqual(later!.names, ['Raz'])
  assert.ok(b.comingOff.every((s) => !s.names.includes('Gone')))
})

void test('no deal runs past the listed seasons: no "later" row; an empty season stays', () => {
  const { entries } = fixture()
  const b = buildBreakdown(
    entries.filter((e) => e.view.name !== 'Raz' && e.view.name !== 'Nagy'),
    clock,
  )
  assert.equal(b.comingOff.length, 4)
  assert.equal(b.comingOff[3]!.count, 0)
  assert.equal(b.comingOff[3]!.total, 0)
})

void test('biggest deal and best value: members with points only; AI and free agents never win value', () => {
  const b = buildBreakdown(fixture().entries, clock)
  assert.equal(b.biggest?.name, 'Silky')
  // Per point: Silky 85K, Erb 150K, Beev 7.1K. Raz has 0 points (skipped). The free agent has the
  // lowest $ / point of all but is not on the books.
  assert.equal(b.bestValue?.view.name, 'Beev')
  assert.equal(b.bestValue?.points, 120)
  assert.ok(Math.abs((b.bestValue?.perPoint ?? 0) - 850_000 / 120) < 1e-6)
})

void test('no points anywhere: no best value; no deals: nothing', () => {
  const { entries } = fixture()
  const b = buildBreakdown(
    entries.map((e) => ({ ...e, points: null })),
    clock,
  )
  assert.equal(b.bestValue, null)
  const empty = buildBreakdown([], clock)
  assert.equal(empty.payroll, 0)
  assert.equal(empty.biggest, null)
  assert.equal(empty.bestValue, null)
})

void test('a breakdown has no proposal, expired deal or private text', () => {
  const b = buildBreakdown(fixture().entries, clock)
  const json = JSON.stringify(b)
  for (const bad of ['gmNote', 'why', 'explanation', 'replacedAt', 'Gone']) {
    assert.ok(!json.includes(bad), `breakdown has ${bad}`)
  }
})

void test('an AI deal with a player id (Jimmy Cap) counts as AI, is in the splits, and has no link', () => {
  const jimmy = contractView(
    row({
      id: 9,
      playerId: 231,
      isAi: true,
      capHit: 850_000,
      lengthYears: 1,
      gamertag: 'Jimmy Cap',
    }),
    clock,
  )
  assert.equal(jimmy.linkable, false)
  const { entries } = fixture()
  const b = buildBreakdown(
    [...entries, { view: jimmy, group: groupOfView(jimmy, positionOf), points: 90 }],
    clock,
  )
  assert.equal(b.ai.count, 4)
  assert.equal(b.real.count, 4)
  assert.equal(b.ai.total, 3_000_000 + 1_500_000 + 900_000 + 850_000)
  assert.ok(b.comingOff[0]!.names.includes('Jimmy Cap'))
  const sum = (xs: { total: number }[]) => xs.reduce((s, x) => s + x.total, 0)
  assert.equal(sum(b.comingOff), b.payroll)
  assert.equal(sum(b.byGroup), b.payroll)
  // Points never make an AI player the best value.
  assert.equal(b.bestValue?.view.name, 'Beev')
})

void test('position codes: EA names and GM codes become short codes', () => {
  assert.equal(positionCode('leftWing', 'F'), 'LW')
  assert.equal(positionCode('rightWing', 'F'), 'RW')
  assert.equal(positionCode('center', 'F'), 'C')
  assert.equal(positionCode('defenseMen', 'D'), 'D')
  assert.equal(positionCode('goalie', 'G'), 'G')
  assert.equal(positionCode('RD', 'D'), 'RD')
  assert.equal(positionCode(null, 'U'), '')
  assert.equal(positionCode(null, 'F'), 'F')
})

void test('summary: payroll, space and every panel add up to the payroll the cap block shows', () => {
  const { entries, views } = fixture()
  const s = buildCapSummary(entries, clock)
  const payroll = summarize(views).payroll
  const sum = (xs: { total: number }[]) => xs.reduce((t, x) => t + x.total, 0)
  assert.equal(s.payroll, payroll)
  assert.equal(s.capLimit, CAP_LIMIT)
  assert.equal(s.capSpace, summarize(views).capSpace)
  assert.equal(s.deals, 7)
  assert.equal(
    s.segments.reduce((t, x) => t + x.capHit, 0),
    payroll,
    'share bar',
  )
  assert.equal(sum(s.byGroup), payroll, 'by position')
  assert.equal(s.real.total + s.ai.total, payroll, 'members + AI')
  assert.equal(
    s.topEarners.top.reduce((t, x) => t + x.capHit, 0) + s.topEarners.otherTotal,
    payroll,
    'top earners + other',
  )
  assert.equal(s.topEarners.top.length + s.topEarners.otherCount, 7)
  assert.equal(s.minimumDealsLeft, Math.floor(s.capSpace / MIN_CAP_HIT))
  assert.ok(!s.segments.some((x) => x.name === 'Gone'), 'the free agent is not on the books')
})

void test('summary: share bar is biggest first; shares add to 100 within rounding', () => {
  const s = buildCapSummary(fixture().entries, clock)
  const caps = s.segments.map((x) => x.capHit)
  assert.deepEqual(
    caps,
    [...caps].sort((a, b) => b - a),
  )
  assert.equal(s.biggest?.name, 'Silky')
  const total = s.segments.reduce((t, x) => t + x.sharePct, 0)
  assert.ok(Math.abs(total - 100) < 0.5, `shares add to ${String(total)}`)
  const keys = new Set(s.segments.map((x) => x.key))
  assert.equal(keys.size, s.segments.length, 'block keys are unique')
})

void test('summary: AI is marked and the AI skater with no position is its own slice', () => {
  const s = buildCapSummary(fixture().entries, clock)
  const by = (n: string) => s.segments.find((x) => x.name === n)
  assert.equal(by('Matteo Lehmann')?.positionText, 'AI G')
  assert.equal(by('Nagy')?.positionText, 'AI RD')
  assert.equal(by('Lee')?.positionText, 'AI skater')
  assert.equal(by('Lee')?.isAi, true)
  assert.equal(by('Silky')?.isAi, false)
  const none = s.byGroup.find((g) => g.group === 'U')
  assert.equal(none?.label, 'Position not set')
  assert.equal(none?.total, 900_000)
})

void test('summary: contract-year blocks are flagged and counted from the last-season deals', () => {
  const s = buildCapSummary(fixture().entries, clock)
  const flagged = s.segments.filter((x) => x.contractYear)
  assert.deepEqual(flagged.map((x) => x.name).sort(), ['Erb', 'Lee'])
  assert.equal(s.contractYear.count, 2)
  assert.equal(s.contractYear.total, 6_900_000)
  assert.equal(s.contractYear.label, 'Season 2, NHL 27')
  assert.ok(s.segments.find((x) => x.name === 'Erb')?.endsText.endsWith('contract year'))
})

void test('summary: each step takes off the deals that end that season and matches the end seasons', () => {
  const { entries, views } = fixture()
  const s = buildCapSummary(entries, clock)
  const payroll = summarize(views).payroll
  const b = buildBreakdown(entries, clock)
  assert.equal(s.steps.length, 1 + 4)
  assert.equal(s.steps[0]!.when, 'Now')
  assert.equal(s.steps[0]!.left, payroll)
  // Season 2 -> deals with 1 season left (Erb 6M, Lee 0.9M) are gone after S2.
  assert.equal(s.steps[1]!.when, 'After S2')
  assert.equal(s.steps[1]!.off, 6_900_000)
  assert.equal(s.steps[1]!.left, payroll - 6_900_000)
  assert.equal(s.nextSeason.left, payroll - 6_900_000)
  assert.equal(s.nextSeason.space, CAP_LIMIT - (payroll - 6_900_000))
  // Raz (7 seasons) is the only deal still on the books after S5.
  assert.equal(s.steps[4]!.left, 2_000_000)
  s.steps.slice(1).forEach((step, i) => {
    assert.equal(step.off, b.comingOff[i]!.total, `off at ${step.when}`)
    assert.equal(step.space, CAP_LIMIT - step.left)
  })
  // Each deal ends in exactly one step, or later: nothing is dropped or counted twice.
  const offAll = s.steps.reduce((t, x) => t + x.off, 0)
  assert.equal(offAll + s.steps[4]!.left, payroll)
  const laterDeals = entries.filter((e) => e.view.yearsLeft > 4)
  assert.equal(
    s.steps[4]!.left,
    laterDeals.reduce((t, e) => t + e.view.capHit, 0),
  )
})

void test('summary: a step names the title only when it differs from now', () => {
  const s = buildCapSummary(fixture().entries, clock, CAP_LIMIT, 4)
  // Now = Season 2, NHL 27; five seasons per title, so S5 is still NHL 27.
  assert.deepEqual(
    s.steps.map((x) => x.when),
    ['Now', 'After S2', 'After S3', 'After S4', 'After S5'],
  )
  const far = buildCapSummary(fixture().entries, clock, CAP_LIMIT, 5)
  assert.equal(far.steps[5]!.when, 'After S1 NHL 28')
})

void test('summary: best value, tiles and an over-the-cap payroll', () => {
  const { entries } = fixture()
  const s = buildCapSummary(entries, clock)
  assert.equal(s.bestValue?.segment.name, 'Beev')
  assert.equal(s.bestValue?.points, 120)
  assert.equal(s.bestValue?.leftText, '2 seasons left')
  const small = buildCapSummary(entries, clock, 10_000_000)
  assert.ok(small.capSpace < 0)
  assert.equal(small.minimumDealsLeft, 0)
  assert.equal(small.usedPct, Math.round((small.payroll / 10_000_000) * 100))
  const empty = buildCapSummary([], clock)
  assert.equal(empty.deals, 0)
  assert.equal(empty.payroll, 0)
  assert.equal(empty.biggest, null)
  assert.equal(empty.bestValue, null)
})

void test('summary carries no proposal, expired deal or private text', () => {
  const json = JSON.stringify(buildCapSummary(fixture().entries, clock))
  for (const bad of ['gmNote', 'why', 'explanation', 'replacedAt', 'Gone']) {
    assert.ok(!json.includes(bad), `summary has ${bad}`)
  }
})
