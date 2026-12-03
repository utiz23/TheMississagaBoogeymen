/**
 * The render script of plan task F5 builds every front office statement. Not a database test: it
 * checks that each statement renders, has the placeholders its sample values fill, and that the
 * output keeps the read and the write parts apart.
 *   pnpm --filter @eanhl/db build
 *   node --test packages/db/dist/queries/__tests__/front-office-render.test.js
 */
import test from 'node:test'
import assert from 'node:assert/strict'

process.env.DATABASE_URL = 'postgresql://fo-test:unused@127.0.0.1:1/unused'

const r = await import('../../tools/front-office-render.js')

void test('every statement renders, with as many sample values as placeholders', async () => {
  const all = await r.renderAll()
  assert.ok(all.read.length >= 20)
  assert.ok(all.write.length >= 25)
  for (const s of [...all.read, ...all.write]) {
    const slots = new Set([...s.sql.matchAll(/\$(\d+)/g)].map((m) => Number(m[1])))
    assert.equal(slots.size, s.params.length, s.name)
    for (let i = 1; i <= s.params.length; i++)
      assert.ok(slots.has(i), `${s.name} lacks $${String(i)}`)
  }
})

void test('the read part holds no write; the write part is wrapped BEGIN ... ROLLBACK', async () => {
  const all = await r.renderAll()
  for (const s of all.read) {
    assert.doesNotMatch(s.sql, /^\s*(insert|update|delete)\b/i, s.name)
    assert.doesNotMatch(s.sql, /for update/i, s.name)
  }
  const out = r.formatAll(all)
  const [readPart, writePart] = out.split('-- === WRITE')
  assert.ok(readPart && writePart)
  assert.doesNotMatch(readPart, /BEGIN;|ROLLBACK;/)
  assert.equal((writePart.match(/^BEGIN;$/gm) ?? []).length, all.write.length)
  assert.equal((writePart.match(/^ROLLBACK;$/gm) ?? []).length, all.write.length)
  assert.match(out, /PREPARE fo_settings AS/)
  assert.match(out, /EXECUTE fo_accept\('/)
})

void test('sample values are quoted safely', () => {
  const t = r.formatStatement({ name: 'x', sql: 'select $1, $2, $3', params: ["it's", null, 4] })
  assert.match(t, /EXECUTE fo_x\('it''s', NULL, 4\);/)
})
