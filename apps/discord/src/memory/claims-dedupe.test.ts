import test from 'node:test'
import assert from 'node:assert/strict'
import type { MemoryEventDraft } from '@eanhl/db/news'
import { dropDuplicateClaims, hasClaim, knownClaimsOf, rememberClaim } from './claims-dedupe.ts'

function draft(playerId: number, statement: string, key: string): MemoryEventDraft {
  return {
    dedupeKey: key,
    kind: 'claim',
    source: 'press_answer',
    trust: 'claim',
    occurredAt: new Date('2026-11-30T03:00:00Z'),
    night: '2026-11-29',
    matchId: null,
    gameTitleId: null,
    subjectPlayerIds: [playerId],
    subjectClub: false,
    subjectReporter: null,
    summary: `P says ${statement}`,
    data: { statement } as unknown as Record<string, unknown>,
    importance: 2,
    expiresAt: null,
  }
}

void test('the Erb case: same text from two answers, the later copy is dropped', () => {
  const known = knownClaimsOf([])
  const first = dropDuplicateClaims(
    [draft(5, 'he just puts pucks in deep', 'claim:scrum:21:0')],
    known,
  )
  const second = dropDuplicateClaims(
    [draft(5, 'he just puts pucks in deep', 'claim:scrum:23:0')],
    known,
  )
  assert.equal(first.keep.length, 1)
  assert.equal(second.keep.length, 0)
  assert.deepEqual(
    second.dropped.map((d) => d.dedupeKey),
    ['claim:scrum:23:0'],
  )
})

void test('stored text counts, normalized; another player does not', () => {
  const known = knownClaimsOf([{ playerId: 5, statement: '  He just  puts pucks in deep.' }])
  assert.equal(hasClaim(known, 5, 'he just puts pucks in deep'), true)
  assert.equal(hasClaim(known, 6, 'he just puts pucks in deep'), false)
  const out = dropDuplicateClaims(
    [draft(6, 'he just puts pucks in deep', 'a'), draft(5, 'HE JUST PUTS PUCKS IN DEEP.', 'b')],
    known,
  )
  assert.deepEqual(
    out.keep.map((d) => d.dedupeKey),
    ['a'],
  )
  assert.deepEqual(
    out.dropped.map((d) => d.dedupeKey),
    ['b'],
  )
})

void test('two copies inside one batch: the first is kept', () => {
  const out = dropDuplicateClaims(
    [draft(5, 'he is back', 'a'), draft(5, 'he is back.', 'b'), draft(5, 'he is out', 'c')],
    knownClaimsOf([]),
  )
  assert.deepEqual(
    out.keep.map((d) => d.dedupeKey),
    ['a', 'c'],
  )
})

void test('a draft without a readable statement or speaker is kept (never silently lost)', () => {
  const odd = { ...draft(5, 'x', 'a'), data: {} }
  const noPlayer = { ...draft(5, 'x', 'b'), subjectPlayerIds: [] }
  const out = dropDuplicateClaims([odd, noPlayer], knownClaimsOf([]))
  assert.equal(out.keep.length, 2)
})

void test('rememberClaim adds to the map', () => {
  const known = knownClaimsOf([])
  rememberClaim(known, 1, 'He is back.')
  assert.equal(hasClaim(known, 1, 'he is back'), true)
})
