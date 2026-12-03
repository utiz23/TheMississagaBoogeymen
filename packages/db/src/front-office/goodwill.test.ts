import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { goodwillOf } from './goodwill.js'
import { FO_GOAL_STATUSES, type GoalStatus } from './types.js'

const g = (...statuses: GoalStatus[]) => statuses.map((status) => ({ status }))

void test('met is +1, missed is -1, everything else is 0', () => {
  assert.equal(goodwillOf(g('met')), 1)
  assert.equal(goodwillOf(g('missed')), -1)
  for (const s of FO_GOAL_STATUSES.filter((x) => x !== 'met' && x !== 'missed'))
    assert.equal(goodwillOf(g(s)), 0, s)
})

void test('the sum clamps at -3 and +3', () => {
  assert.equal(goodwillOf(g('met', 'met', 'met')), 3)
  assert.equal(goodwillOf(g('met', 'met', 'met', 'met', 'met')), 3)
  assert.equal(goodwillOf(g('missed', 'missed', 'missed', 'missed')), -3)
  assert.equal(goodwillOf(g('met', 'missed', 'partly', 'void')), 0)
  assert.equal(goodwillOf([]), 0)
})

void test('goodwill.ts is pure', () => {
  const src = readFileSync(new URL('../../src/front-office/goodwill.ts', import.meta.url), 'utf8')
  const code = src.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '')
  assert.doesNotMatch(code, /\bDate\b|Math\.random|randomUUID|randomBytes|performance|setTimeout/)
})
