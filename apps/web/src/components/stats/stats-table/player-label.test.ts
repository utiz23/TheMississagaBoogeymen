import test from 'node:test'
import assert from 'node:assert/strict'
import {
  abbreviatePosition,
  playerSubline,
  playerTooltip,
  tableName,
  withSiteNames,
} from './player-label.ts'
import type { PlayerMeta } from './player-label.ts'

void test('position abbreviations, including LD/RD; unknown passes through; blank is null', () => {
  assert.equal(abbreviatePosition('leftDefenseMen'), 'LD')
  assert.equal(abbreviatePosition('defenseMen'), 'D')
  assert.equal(abbreviatePosition('weird'), 'weird')
  assert.equal(abbreviatePosition(''), null)
  assert.equal(abbreviatePosition(null), null)
})

void test('preferredPosition beats meta.position beats row position; missing meta is safe', () => {
  const meta = {
    jerseyNumber: 85,
    preferredPosition: 'rightDefenseMen',
    position: 'defenseMen',
    lastSeenIso: '2026-09-24',
  }
  assert.deepEqual(playerSubline(meta, 'center'), { jersey: '#85', pos: 'RD' })
  assert.deepEqual(playerSubline({ ...meta, preferredPosition: null }, 'center'), {
    jersey: '#85',
    pos: 'D',
  })
  assert.deepEqual(playerSubline(undefined, 'center'), { jersey: null, pos: 'C' })
  assert.deepEqual(playerSubline(undefined, null), { jersey: null, pos: null })
})

void test('tooltip says last known position, and last-seen is a local capture date', () => {
  const t = playerTooltip(
    { jerseyNumber: 7, preferredPosition: null, position: 'leftWing', lastSeenIso: '2026-09-24' },
    'HenryTheBobJr',
    null,
  )
  assert.equal(
    t,
    'HenryTheBobJr · #7 · LW (last known position) · Last locally captured 2026-09-24',
  )
  assert.equal(playerTooltip(undefined, 'Guest', null), 'Guest')
})

void test('tableName: site name through headingName, else the gamertag', () => {
  const base = { jerseyNumber: null, preferredPosition: null, position: null, lastSeenIso: null }
  assert.equal(tableName({ ...base, siteName: 'Silky' }, 'SILKYJOKER85'), 'Silky')
  assert.equal(tableName({ ...base, siteName: '  Erb  ' }, 'HENRYTHEBOBJR'), 'Erb')
  // A long two-word name is shortened the way the player page heading shortens it.
  assert.equal(tableName({ ...base, siteName: 'Matteo Lehmann Jr' }, 'X'), 'M. Jr')
  assert.equal(tableName({ ...base, siteName: null }, 'ORDINARY_SAMICH'), 'ORDINARY_SAMICH')
  assert.equal(tableName({ ...base, siteName: '   ' }, 'ORDINARY_SAMICH'), 'ORDINARY_SAMICH')
  assert.equal(tableName(base, 'ORDINARY_SAMICH'), 'ORDINARY_SAMICH')
  assert.equal(tableName(undefined, 'Guest'), 'Guest')
})

void test('withSiteNames adds names, keeps other fields, skips blank names, leaves input alone', () => {
  const meta: Record<number, PlayerMeta> = {
    1: { jerseyNumber: 85, preferredPosition: 'center', position: 'center', lastSeenIso: null },
  }
  const out = withSiteNames(
    meta,
    new Map<number, string | null>([
      [1, 'Silky'],
      [2, 'Beev'],
      [3, null],
      [4, '  '],
    ]),
  )
  const one = out[1]
  const two = out[2]
  assert.ok(one !== undefined && two !== undefined)
  assert.equal(one.siteName, 'Silky')
  assert.equal(one.jerseyNumber, 85)
  assert.equal(two.siteName, 'Beev')
  assert.equal(two.jerseyNumber, null)
  assert.equal(3 in out, false)
  assert.equal(4 in out, false)
  assert.equal('siteName' in (meta[1] ?? {}), false)
})
