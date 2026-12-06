import test from 'node:test'
import assert from 'node:assert/strict'
import { placeMainThenFill, type ChartMember } from './depth-chart-build.ts'
import {
  aiFillChart,
  aiSkatersWithPosition,
  openSkaterSlotCount,
  type AiFill,
  type AiFillChart,
  type AiSkaterSource,
} from './depth-chart-ai-fill.ts'

const m = (
  playerId: number,
  gp: Partial<Record<'lwGp' | 'cGp' | 'rwGp' | 'dGp' | 'goalieGp', number>>,
): ChartMember => {
  const row = { lwGp: 0, cGp: 0, rwGp: 0, dGp: 0, goalieGp: 0, ...gp }
  return {
    playerId,
    gamesPlayed: row.lwGp + row.cGp + row.rwGp + row.dGp + row.goalieGp,
    favoritePosition: null,
    preferredPosition: null,
    ...row,
  }
}

/** A chart given as "p" (a player has the slot) or null (open slot). */
const slots = (forwards: (string | null)[][], defense: (string | null)[][]) => ({
  forwards: forwards.map(([lw, c, rw]) => ({ lw: lw ?? null, c: c ?? null, rw: rw ?? null })),
  defense: defense.map(([ld, rd]) => ({ ld: ld ?? null, rd: rd ?? null })),
})

/** "AI" for a generic card, "AI:Nagy+Petrov" for a named card, null where a player has the slot. */
const mark = (f: AiFill | null) =>
  f === null ? null : f.names.length === 0 ? 'AI' : `AI:${f.names.join('+')}`
const marks = (c: AiFillChart) => ({
  forwards: c.forwards.map((l) => [mark(l.lw), mark(l.c), mark(l.rw)]),
  defense: c.defense.map((p) => [mark(p.ld), mark(p.rd)]),
})

const NHL27 = { id: 3, releaseOrder: 27 }

const aiSkater = (
  name: string,
  aiPosition: string | null,
  extra: Partial<AiSkaterSource> = {},
): AiSkaterSource => ({
  playerId: null,
  name,
  goalieSide: null,
  deal: { aiPosition, signedTitleId: 3, signedTitleOrder: 27 },
  ...extra,
})

// ─── Which slots become AI ──────────────────────────────────────────────────

void test('every open forward and defense slot becomes an AI card; a slot with a player does not', () => {
  const chart = slots(
    [
      ['p', 'p', 'p'],
      ['p', null, 'p'],
      [null, null, null],
    ],
    [
      ['p', 'p'],
      ['p', null],
    ],
  )
  assert.deepEqual(marks(aiFillChart(chart)), {
    forwards: [
      [null, null, null],
      [null, 'AI', null],
      ['AI', 'AI', 'AI'],
    ],
    defense: [
      [null, null],
      [null, 'AI'],
    ],
  })
  assert.equal(openSkaterSlotCount(chart), 5)
})

void test('an AI card has the position of its slot', () => {
  const fills = aiFillChart(slots([[null, null, null]], [[null, null]]))
  assert.deepEqual(
    [fills.forwards[0]?.lw, fills.forwards[0]?.c, fills.forwards[0]?.rw].map((f) => f?.position),
    ['LW', 'C', 'RW'],
  )
  assert.deepEqual(
    [fills.defense[0]?.ld, fills.defense[0]?.rd].map((f) => f?.position),
    ['LD', 'RD'],
  )
})

void test('a full chart has no AI card', () => {
  const chart = slots([['p', 'p', 'p']], [['p', 'p']])
  assert.deepEqual(marks(aiFillChart(chart)), {
    forwards: [[null, null, null]],
    defense: [[null, null]],
  })
  assert.equal(openSkaterSlotCount(chart), 0)
})

void test('the placed chart: open slots become AI cards and the goalie row gets none', () => {
  // 5 forwards-and-defense players and no goalie: the goalie row is empty.
  const chart = placeMainThenFill([
    m(1, { cGp: 30 }),
    m(2, { lwGp: 20 }),
    m(3, { rwGp: 20 }),
    m(4, { dGp: 25 }),
    m(5, { dGp: 15 }),
  ])
  const fills = aiFillChart(chart)
  assert.deepEqual(Object.keys(fills).sort(), ['defense', 'forwards'])
  assert.deepEqual(chart.goalies, [])
  assert.deepEqual(marks(fills).forwards[0], [null, null, null])
  assert.deepEqual(marks(fills).forwards[1], ['AI', 'AI', 'AI'])
  assert.deepEqual(marks(fills).defense, [
    [null, null],
    ['AI', 'AI'],
    ['AI', 'AI'],
  ])
  // 12 forward + 6 defense slots, 5 players.
  assert.equal(openSkaterSlotCount(chart), 13)
})

// ─── Names ──────────────────────────────────────────────────────────────────

void test('a named AI skater goes on the card of his position only', () => {
  const chart = slots([['p', 'p', null]], [['p', null]])
  const fills = aiFillChart(chart, [
    { name: 'Nagy', position: 'RD' },
    { name: 'Jackson', position: 'LD' },
  ])
  // RW has no named skater: generic. LD has a player: Jackson is not shown.
  assert.deepEqual(marks(fills), { forwards: [[null, null, 'AI']], defense: [[null, 'AI:Nagy']] })
})

void test('more names than open slots: the names share the cards in turn, top slot first', () => {
  const chart = slots(
    [],
    [
      ['p', null],
      ['p', null],
    ],
  )
  const fills = aiFillChart(chart, [
    { name: 'Nagy', position: 'RD' },
    { name: 'Petrov', position: 'RD' },
    { name: 'Young', position: 'RD' },
  ])
  assert.deepEqual(marks(fills).defense, [
    [null, 'AI:Nagy+Young'],
    [null, 'AI:Petrov'],
  ])
})

void test('more open slots than names: the lower slots are generic', () => {
  const chart = slots([[null], [null], [null]], [])
  const fills = aiFillChart(chart, [{ name: 'Brunner', position: 'LW' }])
  assert.deepEqual(
    marks(fills).forwards.map((l) => l[0]),
    ['AI:Brunner', 'AI', 'AI'],
  )
})

// ─── Who can be named ───────────────────────────────────────────────────────

void test('an AI skater is named from the position on his deal', () => {
  const named = aiSkatersWithPosition(
    [aiSkater('Gill', 'RW'), aiSkater('Jackson', ' ld '), aiSkater('Nagy', 'RD')],
    NHL27,
  )
  assert.deepEqual(named, [
    { name: 'Gill', position: 'RW' },
    { name: 'Jackson', position: 'LD' },
    { name: 'Nagy', position: 'RD' },
  ])
})

void test('no position on the deal, or one that does not name a slot: not named', () => {
  const rows = [
    aiSkater('Lee', null),
    aiSkater('Dvorak', 'D'),
    aiSkater('Wilson', 'F'),
    aiSkater('Petrov', ''),
    aiSkater('Keith', 'RD', { deal: null }),
    aiSkater('  ', 'RD'),
  ]
  assert.deepEqual(aiSkatersWithPosition(rows, NHL27), [])
})

void test('an AI goalie is never named for a skater slot', () => {
  const rows = [
    aiSkater('Lehmann', 'RD', { playerId: 229, goalieSide: 'home' }),
    aiSkater('Wagner', 'G', { playerId: 230, goalieSide: 'away' }),
    // A goalie position on a skater deal names no skater slot.
    aiSkater('Odd', 'G'),
  ]
  assert.deepEqual(aiSkatersWithPosition(rows, NHL27), [])
})

void test('an AI player with a players row is not named: the chart places him as a player', () => {
  assert.deepEqual(
    aiSkatersWithPosition([aiSkater('Jimmy Cap', 'C', { playerId: 231 })], NHL27),
    [],
  )
})

void test('a deal signed for a later title than the chart is not used', () => {
  const rows = [aiSkater('Nagy', 'RD')]
  assert.deepEqual(aiSkatersWithPosition(rows, { id: 2, releaseOrder: 26 }), [])
  assert.equal(aiSkatersWithPosition(rows, { id: 4, releaseOrder: 28 }).length, 1)
  // The same title is enough when an order is missing; a different title is then unknown.
  assert.equal(aiSkatersWithPosition(rows, { id: 3, releaseOrder: null }).length, 1)
  assert.deepEqual(aiSkatersWithPosition(rows, { id: 4, releaseOrder: null }), [])
})
