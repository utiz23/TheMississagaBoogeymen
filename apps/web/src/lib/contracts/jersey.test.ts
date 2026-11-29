import test from 'node:test'
import assert from 'node:assert/strict'
import { assignAiJerseys } from './jersey.ts'

void test('a number no member uses stays', () => {
  const r = assignAiJerseys([{ key: 'a', preferred: 12 }], new Set([7, 96]))
  assert.deepEqual(r, [{ key: 'a', number: 12, movedFrom: null }])
})

void test('members have priority: a clashing AI player moves to the nearest free number (+1 first)', () => {
  // The known clashes: AI Petrov #7 (Erb #7) and AI Wilson #96 (Stick Menace #96).
  const r = assignAiJerseys(
    [
      { key: 'petrov', preferred: 7 },
      { key: 'wilson', preferred: 96 },
    ],
    new Set([7, 96, 13]),
  )
  assert.deepEqual(r, [
    { key: 'petrov', number: 8, movedFrom: 7 },
    { key: 'wilson', number: 97, movedFrom: 96 },
  ])
})

void test('the search skips member numbers, trying +1, -1, +2, -2, +3, -3 in that order', () => {
  const nearest = (taken: number[]) =>
    assignAiJerseys([{ key: 'p', preferred: 7 }], new Set([7, ...taken]))[0]?.number
  assert.equal(nearest([8]), 6)
  assert.equal(nearest([8, 6]), 9)
  assert.equal(nearest([8, 6, 9]), 5)
  assert.equal(nearest([8, 6, 9, 5]), 10)
  assert.equal(nearest([8, 6, 9, 5, 10]), 4)
})

void test('other AI numbers are skipped too, whichever AI player comes first', () => {
  const r = assignAiJerseys(
    [
      { key: 'x', preferred: 7 },
      { key: 'y', preferred: 8 },
    ],
    new Set([7]),
  )
  // y keeps 8 (nobody in the way), so x cannot take 8 and goes to 6 (the nearest free: +1 is 8, taken; -1 is 6).
  assert.deepEqual(r, [
    { key: 'x', number: 6, movedFrom: 7 },
    { key: 'y', number: 8, movedFrom: null },
  ])
})

void test('the search stays within 0 to 98 and an unknown number stays unknown', () => {
  const r = assignAiJerseys(
    [
      { key: 'hi', preferred: 98 },
      { key: 'lo', preferred: 0 },
      { key: 'none', preferred: null },
    ],
    new Set([98, 0]),
  )
  assert.deepEqual(r, [
    { key: 'hi', number: 97, movedFrom: 98 },
    { key: 'lo', number: 1, movedFrom: 0 },
    { key: 'none', number: null, movedFrom: null },
  ])
})

void test('deterministic: the same input gives the same output', () => {
  const input = [
    { key: 'a', preferred: 7 },
    { key: 'b', preferred: 7 },
    { key: 'c', preferred: 96 },
  ]
  const members = new Set([7, 96])
  assert.deepEqual(assignAiJerseys(input, members), assignAiJerseys(input, members))
})
