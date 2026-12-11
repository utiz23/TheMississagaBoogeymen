import assert from 'node:assert/strict'
import test from 'node:test'
import type { ChartMember } from '../depth-chart-build.ts'
import {
  MAX_PREGAME_PLAYERS,
  PREGAME_SKATER_SLOTS,
  buildPregameLineup,
  parsePregameQuery,
  pregameLineupJson,
  placePregameRink,
  type PregameRink,
} from './pregame.ts'

void test('a valid query keeps the order of the players', () => {
  assert.deepEqual(parsePregameQuery('7', '3,2,1,8,6'), { titleId: 7, playerIds: [3, 2, 1, 8, 6] })
})

void test('bad queries are null', () => {
  assert.equal(parsePregameQuery(undefined, '1'), null)
  assert.equal(parsePregameQuery('7', undefined), null)
  assert.equal(parsePregameQuery('7', ''), null)
  assert.equal(parsePregameQuery('7', '1,,2'), null)
  assert.equal(parsePregameQuery('7', '1,1'), null)
  assert.equal(parsePregameQuery('7', '0,1'), null)
  assert.equal(parsePregameQuery('7', '1,x'), null)
  assert.equal(parsePregameQuery('x', '1'), null)
  assert.equal(parsePregameQuery(['7'], '1'), null)
  const many = Array.from({ length: MAX_PREGAME_PLAYERS + 1 }, (_, i) => i + 1).join(',')
  assert.equal(parsePregameQuery('7', many), null)
})

type Gp = Partial<Record<'lwGp' | 'cGp' | 'rwGp' | 'dGp' | 'goalieGp', number>>

const member = (playerId: number, gp: Gp): ChartMember => {
  const row = { lwGp: 0, cGp: 0, rwGp: 0, dGp: 0, goalieGp: 0, ...gp }
  return {
    playerId,
    gamesPlayed: row.lwGp + row.cGp + row.rwGp + row.dGp + row.goalieGp,
    ...row,
    favoritePosition: null,
    preferredPosition: null,
  }
}

const ids = (r: PregameRink<ChartMember>) =>
  Object.fromEntries(PREGAME_SKATER_SLOTS.map((s) => [s, r.slots[s]?.playerId ?? null]))

const lw = (id: number, n = 50) => member(id, { lwGp: n })
const c = (id: number, n = 50) => member(id, { cGp: n })
const rw = (id: number, n = 50) => member(id, { rwGp: n })
const d = (id: number, n = 50) => member(id, { dGp: n })

void test('5 in: each player at his main position', () => {
  const r = placePregameRink([d(1), c(2), rw(3), lw(4), d(5)])
  assert.deepEqual(ids(r), { LW: 4, C: 2, RW: 3, LD: 1, RD: 5 })
  assert.deepEqual(r.bench, [])
  assert.equal(r.hasGoalieMain, false)
})

void test('4 in: the slot nobody fills is open (null)', () => {
  const r = placePregameRink([d(1), c(2), rw(3), d(5)])
  assert.deepEqual(ids(r), { LW: null, C: 2, RW: 3, LD: 1, RD: 5 })
  assert.deepEqual(r.bench, [])
})

void test('the D with most games at D takes LD', () => {
  const r = placePregameRink([d(1, 10), d(2, 80), c(3), lw(4), rw(5)])
  assert.equal(r.slots.LD?.playerId, 2)
  assert.equal(r.slots.RD?.playerId, 1)
})

void test('two players with the same main position: the second takes his best open slot', () => {
  // 1 and 2 are both C (1 has more games). 2 also played 12 games at LW.
  const two = member(2, { cGp: 40, lwGp: 12 })
  const r = placePregameRink([member(1, { cGp: 60 }), two, rw(3), d(4), d(5)])
  assert.deepEqual(ids(r), { LW: 2, C: 1, RW: 3, LD: 4, RD: 5 })
})

void test('two players with the same main, no second position: any open slot, never twice', () => {
  const r = placePregameRink([c(1, 60), c(2, 40), rw(3), d(4), d(5)])
  assert.deepEqual(ids(r), { LW: 2, C: 1, RW: 3, LD: 4, RD: 5 })
  const seen = Object.values(ids(r))
  assert.equal(new Set(seen).size, seen.length)
})

void test('6 in: the 5 skaters by the rule, the sixth is on the bench', () => {
  const r = placePregameRink([lw(1), c(2), rw(3), d(4), d(5), d(6, 5)])
  assert.deepEqual(ids(r), { LW: 1, C: 2, RW: 3, LD: 4, RD: 5 })
  assert.deepEqual(
    r.bench.map((p) => p.playerId),
    [6],
  )
})

void test('8 in: three on the bench, most games first', () => {
  const rows = [lw(1), c(2), rw(3), d(4), d(5), c(6, 5), d(7, 30), lw(8, 20)]
  const r = placePregameRink(rows)
  assert.deepEqual(
    r.bench.map((p) => p.playerId),
    [7, 8, 6],
  )
  // 5 slots + 3 bench = 8 players, once each.
  const all = [...Object.values(ids(r)), ...r.bench.map((p) => p.playerId)]
  assert.deepEqual(all.slice().sort(), [1, 2, 3, 4, 5, 6, 7, 8].sort())
})

void test('a goalie-main player never takes the G slot and goes to the bench', () => {
  const r = placePregameRink([lw(1), c(2), rw(3), d(4), member(9, { goalieGp: 40 })])
  assert.equal(r.hasGoalieMain, true)
  assert.deepEqual(ids(r), { LW: 1, C: 2, RW: 3, LD: 4, RD: null })
  assert.deepEqual(
    r.bench.map((p) => p.playerId),
    [9],
  )
})

void test('a goalie-main player with 3+ games at a skater position fills an open slot there', () => {
  const g = member(9, { goalieGp: 40, dGp: 6 })
  const r = placePregameRink([lw(1), c(2), rw(3), d(4), g])
  assert.equal(r.slots.RD?.playerId, 9)
  assert.deepEqual(r.bench, [])
  assert.equal(r.hasGoalieMain, true)
})

void test('a player with no games is placed at his profile position', () => {
  const rookie: ChartMember = { ...member(7, {}), preferredPosition: 'leftWing' }
  const r = placePregameRink([rookie, c(2), rw(3), d(4), d(5)])
  assert.equal(r.slots.LW?.playerId, 7)
})

void test('the JSON of the lineup matches the card placement for 4, 5 and 6 in', () => {
  const named = (m: ChartMember) => ({ ...m, name: `P${String(m.playerId)}` })
  const nameOf = (p: { name: string }) => p.name
  const cases = [
    [d(1), c(2), rw(3), d(5)],
    [d(1), c(2), rw(3), lw(4), d(5)],
    [d(1), c(2), rw(3), lw(4), d(5), c(6, 3)],
  ].map((rows) => rows.map(named))
  for (const rows of cases) {
    const lineup = buildPregameLineup(rows)
    const json = pregameLineupJson(lineup, nameOf)
    // The card draws lineup.slots in the order LW, C, RW, LD, RD; the JSON must say the same.
    const card = ['LW', 'C', 'RW', 'LD', 'RD'] as const
    const fromCard = card.map((s) => {
      const e = lineup.slots[s]
      return e?.kind === 'player' ? e.player.playerId : null
    })
    assert.deepEqual(
      json.slots.slice(0, 5).map((s) => s.playerId),
      fromCard,
    )
    assert.deepEqual(
      json.slots.map((s) => s.pos),
      ['LW', 'C', 'RW', 'D', 'D', 'G'],
    )
    for (const s of json.slots.slice(0, 5)) assert.equal(s.open, s.playerId === null)
    for (const s of json.slots.slice(0, 5)) {
      assert.equal(s.name, s.playerId === null ? null : `P${String(s.playerId)}`)
    }
    assert.deepEqual(json.slots[5], { pos: 'G', playerId: null, name: null, open: true })
    assert.deepEqual(
      json.bench.map((b) => b.playerId),
      lineup.bench.map((b) => (b.kind === 'player' ? b.player.playerId : b.playerId)),
    )
  }
  assert.equal(
    pregameLineupJson(buildPregameLineup(cases[0] ?? []), nameOf).slots.filter(
      (s) => s.open && s.pos !== 'G',
    ).length,
    1,
  )
  assert.equal(pregameLineupJson(buildPregameLineup(cases[2] ?? []), nameOf).bench.length, 1)
})

void test('a player with no roster row takes an open slot, then the bench', () => {
  const lineup = buildPregameLineup([c(2), rw(3), d(5)], [90, 91, 92])
  const json = pregameLineupJson(lineup, (p) => `P${String(p.playerId)}`)
  assert.deepEqual(
    json.slots.slice(0, 5).map((s) => s.playerId),
    [90, 2, 3, 5, 91],
  )
  assert.deepEqual(json.bench, [{ playerId: 92, name: null }])
})
