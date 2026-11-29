import test from 'node:test'
import assert from 'node:assert/strict'
import type { MemoryForWriter } from '@eanhl/db/news'
import {
  EMPTY_ALREADY,
  MEMORY_END,
  MEMORY_START,
  memoryBlock,
  memoryNames,
  memoryNamesPerson,
  memoryNumbers,
  memoryTrusted,
} from './format.ts'

const EMPTY: MemoryForWriter = {
  cards: [],
  storylines: [],
  numbers: [],
  offeredStorylineIds: [],
  blocked: [],
  chars: 0,
  claimLineCount: 0,
}
const FULL: MemoryForWriter = {
  cards: [
    { playerId: 1, name: 'Player A', text: 'Player A, forward.\nBack after 12 days away.' },
    { playerId: null, name: 'The club', text: 'Season 3, NHL 27.' },
  ],
  storylines: [{ id: 7, text: 'Player A is in the last season of his deal.' }],
  numbers: [12, 3, 27, 7],
  offeredStorylineIds: [7],
  blocked: [],
  chars: 100,
  claimLineCount: 0,
}

void test('memoryBlock: null and empty give null', () => {
  assert.equal(memoryBlock(null), null)
  assert.equal(memoryBlock(EMPTY), null)
})

void test('memoryBlock: header, rules, cards, storyline lines, end', () => {
  const b = memoryBlock(FULL)!
  const lines = b.split('\n')
  assert.equal(lines[0], MEMORY_START)
  assert.equal(lines[lines.length - 1], MEMORY_END)
  assert.ok(b.includes('Use at most one or two lines; none is required.')) // no writer: the old line
  assert.ok(b.includes('Never quote a line'))
  assert.ok(b.includes('Player A, forward.'))
  assert.ok(b.includes('- Player A is in the last season of his deal.'))
  // the block adds no digit of its own: header and rules are digit-free
  assert.deepEqual(
    [...memoryNumbers(FULL)].sort((a, b2) => a - b2),
    [3, 12, 27],
  )
})

void test('memoryNumbers: exactly the numbers of the printed lines', () => {
  // the stored `numbers` field is not trusted: the printed text decides
  const n = memoryNumbers({ ...FULL, numbers: [999] })
  assert.equal(n.has(999), false)
  assert.equal(n.has(12), true)
  assert.equal(memoryNumbers(null).size, 0)
  assert.equal(memoryNumbers(EMPTY).size, 0)
})

void test('memoryTrusted: one entry per card and per storyline', () => {
  const t = memoryTrusted(FULL)
  assert.equal(t.length, 3)
  assert.equal(t[2], 'Player A is in the last season of his deal.')
  assert.deepEqual(memoryTrusted(null), [])
  assert.deepEqual(memoryTrusted(EMPTY), [])
})

void test('EMPTY_ALREADY is empty', () => {
  assert.equal(EMPTY_ALREADY.pinnedStorylineKey, null)
  for (const s of [
    EMPTY_ALREADY.relationshipPairs,
    EMPTY_ALREADY.clubFinalsAttempts,
    EMPTY_ALREADY.returnPlayerIds,
    EMPTY_ALREADY.contractPlayerIds,
    EMPTY_ALREADY.gmNoteIds,
  ])
    assert.equal(s.size, 0)
})

void test('memoryNames: the names the printed lines carry; none for null or empty', () => {
  const m: MemoryForWriter = { ...FULL, namedPlayers: ['Player A', 'Joey Flopfish'] }
  assert.deepEqual(memoryNames(m), ['Player A', 'Joey Flopfish'])
  assert.deepEqual(memoryNames(null), [])
  assert.deepEqual(memoryNames(EMPTY), [])
  assert.deepEqual(memoryNames(FULL), []) // a block without the list names nobody extra
  assert.equal(memoryNamesPerson(m, '  joey   FLOPFISH '), true)
  assert.equal(memoryNamesPerson(m, 'Igor'), false)
  assert.equal(memoryNamesPerson(undefined, 'Joey Flopfish'), false)
})

void test('the block rules let the writer name a person the lines name', () => {
  const b = memoryBlock(FULL)!
  assert.ok(b.includes('or a person these lines name'))
  assert.ok(!b.includes('Name only people on the fact sheet. '))
})

const WRITERS = [
  'game_post',
  'game_article',
  'night',
  'week',
  'scrum',
  'interview',
  'reply',
] as const

void test('memoryBlock: each writer gets its own use rule, with the limit and the "none fits" way out', () => {
  const seen = new Set<string>()
  for (const w of WRITERS) {
    const b = memoryBlock(FULL, w)!
    assert.ok(b.includes('How to use them:'), w)
    assert.ok(!b.includes('Use at most one or two lines; none is required.'), w)
    const use = b.split('\n').find((l) => l.includes('How to use them:'))!
    seen.add(use)
    // the use rule adds no digit: the numbers of the block are the lines' own
    assert.ok(!/\d/.test(use), w)
    assert.ok(/none|None/.test(use), w)
  }
  assert.equal(seen.size, WRITERS.length)
})

void test('memoryBlock: the limits per writer', () => {
  const use = (w: (typeof WRITERS)[number]): string =>
    memoryBlock(FULL, w)!
      .split('\n')
      .find((l) => l.includes('How to use them:'))!
  assert.ok(use('game_post').includes('at most one line in a post'))
  assert.ok(use('game_post').includes('no line twice'))
  assert.ok(use('game_article').includes('two at most'))
  assert.ok(use('night').includes('two at most'))
  assert.ok(use('week').includes('three at most'))
  assert.ok(use('scrum').includes('One memory angle in a question, never two'))
  assert.ok(use('interview').includes('One memory angle in a question, never two'))
  assert.ok(use('reply').includes('about the person you answer'))
})

void test('memoryBlock: the shared rules keep a claim a claim and keep the hard lines', () => {
  for (const w of WRITERS) {
    const b = memoryBlock(FULL, w)!
    assert.ok(b.includes('it stays his claim: never state it as a fact'), w)
    assert.ok(b.includes('Never quote a line'), w)
    assert.ok(b.includes('the hard lines and Go easy stay as they are'), w)
  }
})
