import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { FO_LIMITS } from './constants.js'
import { rangeOf } from './range.js'
import { sheetHash, sheetOf, validateSheet } from './sheet.js'
import type { DealTerms, Sheet, Snapshot } from './types.js'

function snap(capHit: number, seasons: number, value = 0.5): Snapshot {
  return {
    fair: { contractType: value < 0.22 ? 'two-way' : 'one-way', capHit, seasons, value },
    ruleVersion: 'test-1',
    inputs: null,
    at: '2026-12-03T00:00:00.000Z',
  }
}
const S = snap(4_000_000, 4)
const ok: DealTerms = { contractType: 'one-way', capHit: 4_000_000, seasons: 3 }

void test('sheetOf: fixed text with every term in it', () => {
  const sheet: Sheet = sheetOf(12, 2, ok, 'Season 2', 'Season 4, NHL 27 or 28')
  assert.equal(sheet.talkId, 12)
  assert.equal(sheet.version, 2)
  assert.deepEqual(sheet.terms, ok)
  assert.equal(sheet.startSeasonLabel, 'Season 2')
  assert.equal(sheet.endSeasonLabel, 'Season 4, NHL 27 or 28')
  assert.equal(
    sheet.text,
    [
      'Term sheet, version 2',
      'Type: one-way',
      'Cap hit: $4,000,000 a season',
      'Length: 3 seasons, this season included',
      'First season: Season 2',
      'Last season: Season 4, NHL 27 or 28',
      'Press Accept to sign exactly these terms.',
    ].join('\n'),
  )
})

void test('sheetOf: one season reads "1 season"; the text is the same every time', () => {
  const a = sheetOf(1, 1, { ...ok, seasons: 1 }, 'Season 2', 'Season 2')
  assert.match(a.text, /Length: 1 season, this season included/)
  assert.equal(a.text, sheetOf(1, 1, { ...ok, seasons: 1 }, 'Season 2', 'Season 2').text)
})

void test('sheetOf copies the terms (a later change to the input does not change the sheet)', () => {
  const t = { ...ok }
  const sheet = sheetOf(1, 1, t, 'Season 2', 'Season 4')
  t.capHit = 9_000_000
  assert.equal(sheet.terms.capHit, 4_000_000)
})

void test('sheetHash: sha256 hex, stable, and every field changes it', () => {
  const base = sheetHash(5, 1, ok, 20)
  assert.match(base, /^[0-9a-f]{64}$/)
  assert.equal(base, sheetHash(5, 1, { ...ok }, 20))
  const variants = [
    sheetHash(6, 1, ok, 20),
    sheetHash(5, 2, ok, 20),
    sheetHash(5, 1, { ...ok, contractType: 'two-way' }, 20),
    sheetHash(5, 1, { ...ok, capHit: 4_025_000 }, 20),
    sheetHash(5, 1, { ...ok, seasons: 4 }, 20),
    sheetHash(5, 1, ok, 21),
  ]
  for (const v of variants) assert.notEqual(v, base)
  assert.equal(new Set([base, ...variants]).size, variants.length + 1)
})

void test('sheetHash: a hash cannot be reached by moving a digit between fields', () => {
  assert.notEqual(sheetHash(1, 23, ok, 4), sheetHash(12, 3, ok, 4))
  assert.notEqual(
    sheetHash(1, 1, { ...ok, seasons: 3 }, 24),
    sheetHash(1, 1, { ...ok, seasons: 32 }, 4),
  )
})

void test('validateSheet: a deal inside the range passes', () => {
  assert.deepEqual(validateSheet(ok, S), { ok: true })
  const { lo, hi } = rangeOf(S.fair)
  assert.deepEqual(validateSheet({ ...ok, capHit: lo }, S), { ok: true })
  assert.deepEqual(validateSheet({ ...ok, capHit: hi }, S), { ok: true })
  for (let seasons: number = FO_LIMITS.minSeasons; seasons <= FO_LIMITS.maxSeasons; seasons++)
    assert.deepEqual(validateSheet({ ...ok, seasons }, S), { ok: true })
})

void test('validateSheet: out_of_range', () => {
  const { lo, hi } = rangeOf(S.fair)
  const out = { ok: false, code: 'out_of_range' }
  assert.deepEqual(validateSheet({ ...ok, capHit: hi + 25_000 }, S), out)
  assert.deepEqual(validateSheet({ ...ok, capHit: lo - 25_000 }, S), out)
  assert.deepEqual(validateSheet({ ...ok, capHit: 4_010_000 }, S), out) // off the step
  assert.deepEqual(validateSheet({ ...ok, capHit: Number.NaN }, S), out)
})

void test('validateSheet: min_max (the contract rules, before the range)', () => {
  const low = snap(900_000, 2)
  assert.deepEqual(validateSheet({ ...ok, capHit: 825_000 }, low), { ok: false, code: 'min_max' })
  const high = snap(20_800_000, 2)
  assert.deepEqual(validateSheet({ ...ok, capHit: 20_825_000 }, high), {
    ok: false,
    code: 'min_max',
  })
})

void test('validateSheet: bad_seasons', () => {
  for (const seasons of [0, -1, 8, 2.5, Number.NaN])
    assert.deepEqual(
      validateSheet({ ...ok, seasons }, S),
      { ok: false, code: 'bad_seasons' },
      String(seasons),
    )
})

void test('validateSheet: bad_type (not the type the snapshot fixed) and elc_cap', () => {
  const bad = { ok: false, code: 'bad_type' }
  assert.deepEqual(validateSheet({ ...ok, contractType: 'two-way' }, S), bad)
  const two = snap(900_000, 2, 0.1)
  assert.deepEqual(validateSheet({ ...ok, contractType: 'one-way' }, two), bad)
  const entry = (capHit: number): DealTerms =>
    ({ ...ok, contractType: 'entry-level', capHit }) as unknown as DealTerms
  assert.deepEqual(validateSheet(entry(1_025_000), S), { ok: false, code: 'elc_cap' })
  assert.deepEqual(validateSheet(entry(1_000_000), S), bad)
  const weird = { ...ok, contractType: 'banana' } as unknown as DealTerms
  assert.deepEqual(validateSheet(weird, S), bad)
})

void test('sheet.ts is pure: no clock, no random', () => {
  const src = readFileSync(new URL('../../src/front-office/sheet.ts', import.meta.url), 'utf8')
  const code = src.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '')
  assert.doesNotMatch(code, /\bDate\b|Math\.random|randomUUID|randomBytes|performance|setTimeout/)
  assert.doesNotMatch(code, /\bmode\b/i)
})
