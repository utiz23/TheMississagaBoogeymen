/**
 * Tests for OpponentInfoBackoff: a club whose clubs/info keeps failing is not
 * asked again for 24 h. No database needed (the module only needs the env var
 * to exist at import time; the pool connects lazily).
 */

import test from 'node:test'
import assert from 'node:assert/strict'

process.env.DATABASE_URL ??= 'postgresql://unused:unused@127.0.0.1:1/unused'
const { OpponentInfoBackoff } = await import('./ingest-opponents.js')

const HOUR = 60 * 60 * 1000
const DAY = 24 * HOUR

void test('a club is asked every pass until its 4th failure, then skipped for 24 h', () => {
  let t = 0
  const b = new OpponentInfoBackoff(() => t)
  const starts: boolean[] = []
  for (let i = 0; i < 4; i++) {
    assert.equal(b.isSkipped('c'), false)
    starts.push(b.recordFailure('c'))
    t += 5 * 60 * 1000
  }
  assert.deepEqual(starts, [false, false, false, true], 'one skip-start signal, on the 4th failure')
  // 288 passes in the next day: never asked, and no further skip-start signal.
  for (let i = 0; i < 280; i++) {
    assert.equal(b.isSkipped('c'), true)
    t += 5 * 60 * 1000
  }
})

void test('after 24 h the club is asked once, and a failure blocks it for another 24 h', () => {
  let t = 0
  const b = new OpponentInfoBackoff(() => t)
  for (let i = 0; i < 4; i++) b.recordFailure('c')
  t = DAY - 1
  assert.equal(b.isSkipped('c'), true)
  t = DAY
  assert.equal(b.isSkipped('c'), false)
  assert.equal(b.recordFailure('c'), true, 'new skip window logs once more')
  assert.equal(b.isSkipped('c'), true)
  t = DAY + DAY - 1
  assert.equal(b.isSkipped('c'), true)
  t = 2 * DAY
  assert.equal(b.isSkipped('c'), false)
})

void test('a success clears the failure count', () => {
  const b = new OpponentInfoBackoff(() => 0)
  for (let i = 0; i < 3; i++) b.recordFailure('c')
  b.recordSuccess('c')
  assert.equal(b.recordFailure('c'), false)
  assert.equal(b.isSkipped('c'), false)
})

void test('a good club is never skipped, and clubs are independent', () => {
  const b = new OpponentInfoBackoff(() => 0)
  for (let i = 0; i < 10; i++) {
    assert.equal(b.isSkipped('good'), false)
    b.recordSuccess('good')
  }
  for (let i = 0; i < 4; i++) b.recordFailure('bad')
  assert.equal(b.isSkipped('bad'), true)
  assert.equal(b.isSkipped('good'), false)
})
