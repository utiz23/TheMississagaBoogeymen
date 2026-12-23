import test from 'node:test'
import assert from 'node:assert/strict'
import { detectFeuds, type FeudInput } from './detect-feud.js'
import type { RelLevel } from '../relationships.js'

const NOW = new Date('2026-11-20T18:00:00Z') // Edmonton 11:00, night 2026-11-20
const LATER = new Date('2026-11-21T18:00:00Z')

function row(over: Partial<FeudInput> = {}): FeudInput {
  return {
    playerId: 11,
    name: 'Player A',
    reporter: 'barlow',
    level: 'feud',
    lastEventAt: new Date('2026-11-19T04:00:00Z'),
    ...over,
  }
}

void test('war and feud rows open a feud with importance 4 and 3', () => {
  const ev = detectFeuds({
    rows: [row({ level: 'war' }), row({ playerId: 12, name: 'Player B', level: 'feud' })],
    openFeuds: [],
    now: NOW,
  })
  assert.equal(ev.length, 2)
  assert.ok(ev.every((e) => e.kind === 'feud_started' && e.source === 'relationship'))
  assert.equal(ev[0]!.importance, 4)
  assert.equal(ev[1]!.importance, 3)
  assert.deepEqual(ev[0]!.subjectPlayerIds, [11])
  assert.equal(ev[0]!.subjectReporter, 'barlow')
  assert.equal(ev[0]!.data['level'], 'war')
  assert.equal(ev[0]!.occurredAt.getTime(), row().lastEventAt.getTime())
  assert.equal(ev[0]!.dedupeKey, 'feud_started:11:barlow:2026-11-20')
  assert.ok(ev[0]!.summary.length >= 1 && ev[0]!.summary.length <= 240)
})

void test('simmering gives nothing', () => {
  assert.deepEqual(
    detectFeuds({ rows: [row({ level: 'simmering' })], openFeuds: [], now: NOW }),
    [],
  )
})

void test('a feud row with an open feud gives nothing new', () => {
  assert.deepEqual(
    detectFeuds({ rows: [row()], openFeuds: [{ playerId: 11, reporter: 'barlow' }], now: NOW }),
    [],
  )
})

void test('an open feud heals at neutral, warm, fan or glazing', () => {
  for (const level of ['neutral', 'warm', 'fan', 'glazing'] as RelLevel[]) {
    const ev = detectFeuds({
      rows: [row({ level })],
      openFeuds: [{ playerId: 11, reporter: 'barlow' }],
      now: NOW,
    })
    assert.equal(ev.length, 1, level)
    assert.equal(ev[0]!.kind, 'feud_healed')
    assert.equal(ev[0]!.dedupeKey, 'feud_healed:11:barlow:2026-11-20')
  }
})

void test('an open feud at simmering does not heal (no flapping)', () => {
  assert.deepEqual(
    detectFeuds({
      rows: [row({ level: 'simmering' })],
      openFeuds: [{ playerId: 11, reporter: 'barlow' }],
      now: NOW,
    }),
    [],
  )
})

void test('an open feud with no row heals', () => {
  const ev = detectFeuds({ rows: [], openFeuds: [{ playerId: 11, reporter: 'barlow' }], now: NOW })
  assert.equal(ev.length, 1)
  assert.equal(ev[0]!.kind, 'feud_healed')
  assert.ok(ev[0]!.summary.length >= 1)
})

void test('the key changes with the night; other reporters do not collide', () => {
  const a = detectFeuds({ rows: [row()], openFeuds: [], now: NOW })[0]!
  const b = detectFeuds({ rows: [row()], openFeuds: [], now: LATER })[0]!
  assert.notEqual(a.dedupeKey, b.dedupeKey)
  const both = detectFeuds({
    rows: [row(), row({ reporter: 'voss' })],
    openFeuds: [],
    now: NOW,
  })
  assert.equal(new Set(both.map((e) => e.dedupeKey)).size, 2)
})

void test('no feud for a retired reporter', () => {
  const ev = detectFeuds({
    rows: [row({ reporter: 'halberd', level: 'war' }), row({ playerId: 12, level: 'feud' })],
    openFeuds: [],
    now: NOW,
  })
  assert.deepEqual(
    ev.map((e) => e.dedupeKey),
    ['feud_started:12:barlow:2026-11-20'],
  )
})

void test('an open feud of a retired reporter heals', () => {
  const ev = detectFeuds({
    rows: [row({ reporter: 'halberd', level: 'war' })],
    openFeuds: [{ playerId: 11, reporter: 'halberd' }],
    now: NOW,
  })
  assert.deepEqual(
    ev.map((e) => e.kind),
    ['feud_healed'],
  )
})
