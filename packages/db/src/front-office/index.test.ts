import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync, readdirSync } from 'node:fs'

const SRC = new URL('../../src/front-office/', import.meta.url)
const STUBS = [
  'range',
  'ladder',
  'patience',
  'goodwill',
  'sheet',
  'standing',
  'cap-check',
  'goal-types',
  'goal-propose',
  'goal-check',
  'deadline',
]

void test('index.ts exports every module of the folder', () => {
  const index = readFileSync(new URL('index.ts', SRC), 'utf8')
  const modules = readdirSync(SRC)
    .filter((f) => f.endsWith('.ts') && !f.endsWith('.test.ts') && f !== 'index.ts')
    .map((f) => f.replace(/\.ts$/, ''))
  for (const m of ['constants', 'types', ...STUBS])
    assert.ok(modules.includes(m), `missing file ${m}.ts`)
  for (const m of modules) {
    assert.match(index, new RegExp(`export \\* from '\\./${m}\\.js'`), `index.ts lacks ${m}`)
  }
})

void test('constants.ts and types.ts import nothing but each other (no ORM, no clock)', () => {
  const constants = readFileSync(new URL('constants.ts', SRC), 'utf8')
  assert.doesNotMatch(constants, /^\s*import\b/m, 'constants.ts has an import')
  const types = readFileSync(new URL('types.ts', SRC), 'utf8')
  const froms = [...types.matchAll(/from\s+['"]([^'"]+)['"]/g)].map((m) => m[1])
  assert.deepEqual(froms, ['./constants.js'])
})

void test('the stubs import nothing (a file that is filled in no longer carries the stub line)', () => {
  for (const m of STUBS) {
    const file = new URL(`${m}.ts`, SRC)
    const text = readFileSync(file, 'utf8')
    if (!text.includes('Stub from F1')) continue
    assert.doesNotMatch(text, /^\s*import\b/m, `${m}.ts has an import`)
  }
})
