import test from 'node:test'
import assert from 'node:assert/strict'
import { parseCapHit, parseDateOnly, parseDealFields, parseNote, parsePlayerId } from './form.ts'

function form(fields: Record<string, string>): FormData {
  const f = new FormData()
  for (const [k, v] of Object.entries(fields)) f.append(k, v)
  return f
}

void test('cap hit as typed', () => {
  assert.equal(parseCapHit('850000'), 850_000)
  assert.equal(parseCapHit('850,000'), 850_000)
  assert.equal(parseCapHit('$850,000'), 850_000)
  assert.equal(parseCapHit('850K'), 850_000)
  assert.equal(parseCapHit('1.2M'), 1_200_000)
  assert.equal(parseCapHit('850.5'), null)
  assert.equal(parseCapHit('lots'), null)
  assert.equal(parseCapHit(''), null)
})

void test('deal fields: type, 1 to 7 seasons (entry-level longer), cap hit $850K to $20.8M, entry-level up to $1M', () => {
  const ok = parseDealFields(form({ contractType: 'two-way', lengthYears: '1', capHit: '850,000' }))
  assert.deepEqual(ok, {
    ok: true,
    value: { contractType: 'two-way', capHit: 850_000, lengthYears: 1 },
  })
  const bad = (f: Record<string, string>) => parseDealFields(form(f)).ok
  const base = { contractType: 'one-way', lengthYears: '3', capHit: '5000000' }
  assert.equal(bad(base), true)
  assert.equal(bad({ ...base, contractType: 'free-lunch' }), false)
  assert.equal(bad({ ...base, lengthYears: '0' }), false)
  assert.equal(bad({ ...base, lengthYears: '7' }), true)
  assert.equal(bad({ ...base, lengthYears: '8' }), false)
  // The one allowed exception: a long entry-level deal (a final-year ELC).
  assert.equal(
    bad({ ...base, contractType: 'entry-level', capHit: '900000', lengthYears: '12' }),
    true,
  )
  assert.equal(
    bad({ ...base, contractType: 'entry-level', capHit: '1000000', lengthYears: '3' }),
    true,
  )
  assert.equal(
    bad({ ...base, contractType: 'entry-level', capHit: '1000001', lengthYears: '3' }),
    false,
  )
  assert.equal(bad({ ...base, lengthYears: '2.5' }), false)
  assert.equal(bad({ ...base, capHit: '849999' }), false)
  assert.equal(bad({ ...base, capHit: '850000' }), true)
  assert.equal(bad({ ...base, capHit: '20800000' }), true)
  assert.equal(bad({ ...base, capHit: '20800001' }), false)
})

void test('player id and note', () => {
  assert.equal(parsePlayerId(form({ playerId: '8' })), 8)
  assert.equal(parsePlayerId(form({ playerId: '0' })), null)
  assert.equal(parsePlayerId(form({ playerId: 'x' })), null)
  assert.equal(parsePlayerId(form({})), null)
  assert.deepEqual(parseNote(form({ gmNote: '  New guy.  ' })), { ok: true, value: 'New guy.' })
  assert.deepEqual(parseNote(form({ gmNote: '   ' })), { ok: true, value: null })
  assert.equal(parseNote(form({ gmNote: 'x'.repeat(301) })).ok, false)
})

void test('a calendar date as typed: YYYY-MM-DD only, read as UTC midnight', () => {
  assert.equal(parseDateOnly('2027-01-28')?.toISOString(), '2027-01-28T00:00:00.000Z')
  assert.equal(parseDateOnly(' 2027-01-28 ')?.toISOString(), '2027-01-28T00:00:00.000Z')
  assert.equal(parseDateOnly('2027-02-31'), null)
  assert.equal(parseDateOnly('28-01-2027'), null)
  assert.equal(parseDateOnly(''), null)
})
