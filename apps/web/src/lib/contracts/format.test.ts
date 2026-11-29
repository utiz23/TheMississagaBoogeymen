import test from 'node:test'
import assert from 'node:assert/strict'
import {
  PRETEND_LINE,
  formatCapHit,
  formatPerPoint,
  termLong,
  termShort,
  termCompact,
  titleNameOffset,
  typeDetail,
  typeLabel,
} from './format.ts'

void test('cap hit text', () => {
  assert.equal(formatCapHit(850_000), '$850K')
  assert.equal(formatCapHit(775_000), '$775K')
  assert.equal(formatCapHit(1_100_000), '$1.1M')
  assert.equal(formatCapHit(6_250_000), '$6.25M')
  assert.equal(formatCapHit(10_000_000), '$10M')
  assert.equal(formatCapHit(1_025_000), '$1.025M')
  assert.equal(formatCapHit(0), '—')
})

void test('type words: 2-way deal, entry-level and one-way as written', () => {
  assert.equal(typeLabel('two-way'), '2-way deal')
  assert.equal(typeLabel('entry-level'), 'Entry-level')
  assert.equal(typeLabel('one-way'), 'One-way')
})

void test('term, per point and title names', () => {
  assert.equal(termShort(1), '1 season')
  assert.equal(termShort(3), '3 seasons')
  assert.equal(termLong(1), '1 season')
  assert.equal(termLong(2), '2 seasons')
  assert.equal(termCompact(3), '3 szn')
  assert.equal(typeDetail('entry-level'), 'Entry-level (2-way)')
  assert.equal(typeDetail('one-way'), 'One-way')
  assert.equal(formatPerPoint(850_000, 120), '$7.1K')
  assert.equal(formatPerPoint(850_000, 0), null)
  assert.equal(formatPerPoint(850_000, null), null)
  assert.equal(titleNameOffset('NHL 27', 1), 'NHL 28')
  assert.equal(titleNameOffset('NHL 27', 0), 'NHL 27')
  assert.equal(titleNameOffset('Club', 1), null)
})

void test('the pretend line is the one the GM approved', () => {
  assert.equal(PRETEND_LINE, 'Pretend contracts, for fun. Set by the GM.')
})
