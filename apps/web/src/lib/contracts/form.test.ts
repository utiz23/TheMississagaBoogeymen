import test from 'node:test'
import assert from 'node:assert/strict'
import { parseCapHit, parseDealFields, parseNote, parsePlayerId } from './form.ts'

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

void test('deal fields: type, years 1 to 8, cap hit $100K to $20M', () => {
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
  assert.equal(bad({ ...base, lengthYears: '9' }), false)
  assert.equal(bad({ ...base, lengthYears: '2.5' }), false)
  assert.equal(bad({ ...base, capHit: '50000' }), false)
  assert.equal(bad({ ...base, capHit: '20000001' }), false)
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
