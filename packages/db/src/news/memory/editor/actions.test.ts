import test from 'node:test'
import assert from 'node:assert/strict'
import {
  EDITOR_LIMITS,
  draftEndsAt,
  draftExpired,
  planEditorActions,
  welcomeRef,
  type EditorBeat,
  type PlanInput,
} from './actions.js'
import type { MemoryEvent, MemoryEventDraft, StoryDraft } from '../types.js'

// 2026-12-22T04:00Z = 21:00 Edmonton on 12-21, night 2026-12-21.
const NOW = new Date('2026-12-22T04:00:00Z')
const NIGHT = '2026-12-21'
const STICK = 5
const FAFA = 11

function fact(over: Partial<MemoryEvent> & { id: number; dedupeKey: string }): MemoryEvent {
  return {
    kind: 'story_fact',
    source: 'chel_chat',
    trust: 'fact',
    occurredAt: new Date('2026-12-22T01:00:00Z'),
    night: NIGHT,
    matchId: null,
    gameTitleId: null,
    subjectPlayerIds: [STICK],
    subjectClub: false,
    subjectReporter: null,
    summary: 'Ray suspended Stick for one game',
    data: { status: 'suspended', end: { type: 'games' } },
    importance: 4,
    expiresAt: null,
    ...over,
  }
}

const SUSPENDED = fact({ id: 1, dedupeKey: 'story:m1:5:suspended' })

function beat(over: Partial<EditorBeat> = {}): EditorBeat {
  return {
    ref: 'b0',
    author: { kind: 'reporter', id: 'barlow' },
    size: 'small',
    aboutKey: SUSPENDED.dedupeKey,
    replyTo: null,
    factToSave: null,
    why: 'Gord on the suspension',
    ...over,
  }
}

function member(id: number): MemoryEventDraft {
  return {
    dedupeKey: `member_joined:nhl26:${String(id)}`,
    kind: 'member_joined',
    source: 'game_data',
    trust: 'fact',
    occurredAt: NOW,
    night: NIGHT,
    matchId: null,
    gameTitleId: 2,
    subjectPlayerIds: [id],
    subjectClub: false,
    subjectReporter: null,
    summary: 'fafafooey99 joined the club (nhl26)',
    data: { name: 'fafafooey99' },
    importance: 4,
    expiresAt: null,
  }
}

function waiting(id: number, createdAt: string, night = NIGHT): StoryDraft {
  return {
    id,
    night,
    origin: 'tap',
    status: 'waiting',
    author: { kind: 'fo', id: 'ray' },
    body: `draft ${String(id)}`,
    replyToMessageId: null,
    groupKey: null,
    factToSave: null,
    why: 'a consequence',
    dmMessageId: null,
    postedMessageId: null,
    createdAt: new Date(createdAt),
  }
}

function input(over: Partial<PlanInput> = {}): PlanInput {
  return {
    night: NIGHT,
    now: NOW,
    beats: [],
    newMembers: [],
    openFacts: [SUSPENDED],
    autoPostedTonight: 0,
    waitingDrafts: [],
    mode: 'on',
    origin: 'auto',
    ...over,
  }
}

void test('a beat about banter only is skipped', () => {
  const r = planEditorActions(
    input({
      beats: [
        beat({ ref: 'a', aboutKey: null }),
        beat({ ref: 'b', aboutKey: 'story:m9:5:chat_banter' }),
        beat({ ref: 'c', size: 'big', aboutKey: null }),
      ],
    }),
  )
  assert.deepEqual(r.insert, [])
  assert.deepEqual(
    r.skipped.map((s) => s.why),
    ['banter', 'banter', 'banter'],
  )
})

void test('a beat about an open fact, a conflict or a new member is kept', () => {
  const conflict = {
    ...member(STICK),
    dedupeKey: 'fact_conflict:1:2026-12-22',
    kind: 'fact_conflict' as const,
  }
  const r = planEditorActions(
    input({
      beats: [
        beat({ ref: 'a' }),
        beat({ ref: 'b', aboutKey: conflict.dedupeKey }),
        beat({ ref: 'c', aboutKey: member(FAFA).dedupeKey }),
      ],
      conflicts: [conflict],
      newMembers: [member(FAFA)],
      // the welcome itself is skipped here (an open signing), so only the beats count
      openFacts: [
        SUSPENDED,
        fact({
          id: 2,
          dedupeKey: 'story:m2:11:signed',
          subjectPlayerIds: [FAFA],
          data: { status: 'signed', end: { type: 'open' } },
        }),
      ],
    }),
  )
  assert.deepEqual(
    r.insert.map((d) => d.ref),
    ['a', 'b', 'c'],
  )
})

void test('an expired fact is no anchor', () => {
  const ended = fact({
    id: 3,
    dedupeKey: 'story:m3:5:suspended',
    expiresAt: new Date('2026-12-22T03:00:00Z'),
  })
  const r = planEditorActions(
    input({ openFacts: [ended], beats: [beat({ aboutKey: ended.dedupeKey })] }),
  )
  assert.deepEqual(r.insert, [])
  assert.deepEqual(
    r.skipped.map((s) => s.why),
    ['banter'],
  )
})

void test('cap of 3 a night', () => {
  const beats = [0, 1, 2, 3, 4].map((i) => beat({ ref: `b${String(i)}` }))
  const r = planEditorActions(input({ beats, autoPostedTonight: 1 }))
  assert.equal(r.insert.length, 2)
  assert.ok(r.insert.every((d) => d.status === 'queued' && d.origin === 'auto'))
  assert.deepEqual(
    r.insert.map((d) => d.ref),
    ['b0', 'b1'],
  )
  assert.deepEqual(
    r.skipped.map((s) => s.why),
    ['cap', 'cap', 'cap'],
  )
  assert.equal(EDITOR_LIMITS.autoPostsPerNight, 3)
})

void test('welcome counts once', () => {
  const r = planEditorActions(
    input({
      openFacts: [SUSPENDED],
      newMembers: [member(FAFA)],
      beats: [beat({ ref: 'x' }), beat({ ref: 'y' }), beat({ ref: 'z' })],
      autoPostedTonight: 0,
      bodies: new Map([
        [welcomeRef(FAFA, 'ray'), 'Ray welcomes fafafooey99.'],
        [welcomeRef(FAFA, 'wire'), 'Barlow: a new face.'],
        ['x', 'x text'],
      ]),
    }),
  )
  const welcome = r.insert.filter((d) => d.groupKey === `welcome:${String(FAFA)}`)
  assert.equal(welcome.length, 2)
  assert.deepEqual(
    welcome.map((d) => d.author),
    [
      { kind: 'fo', id: 'ray' },
      { kind: 'reporter', id: 'barlow' },
    ],
  )
  assert.deepEqual(
    welcome.map((d) => d.body),
    ['Ray welcomes fafafooey99.', 'Barlow: a new face.'],
  )
  // the welcome is one of the 3: two beats fit, the third is over the cap
  const beats = r.insert.filter((d) => d.groupKey === null)
  assert.deepEqual(
    beats.map((d) => d.ref),
    ['x', 'y'],
  )
  assert.equal(beats[0]?.body, 'x text')
  assert.deepEqual(
    r.skipped.map((s) => s.why),
    ['cap'],
  )
})

void test('no welcome after a signing', () => {
  const signed = fact({
    id: 2,
    dedupeKey: 'story:m2:11:signed',
    subjectPlayerIds: [FAFA],
    data: { status: 'signed', end: { type: 'open' } },
  })
  const r = planEditorActions(input({ openFacts: [SUSPENDED, signed], newMembers: [member(FAFA)] }))
  assert.deepEqual(r.insert, [])
  assert.deepEqual(
    r.skipped.map((s) => s.why),
    ['signed'],
  )
  // an expired signing does not stop the welcome
  const old = { ...signed, expiresAt: new Date('2026-12-01T00:00:00Z') }
  const r2 = planEditorActions(input({ openFacts: [old], newMembers: [member(FAFA)] }))
  assert.equal(r2.insert.length, 2)
})

void test('a fourth waiting draft expires the oldest', () => {
  const r = planEditorActions(
    input({
      waitingDrafts: [
        waiting(12, '2026-12-22T01:30:00Z'),
        waiting(10, '2026-12-22T01:00:00Z'),
        waiting(11, '2026-12-22T01:10:00Z'),
      ],
      beats: [beat({ size: 'big' })],
    }),
  )
  assert.deepEqual(r.expire, [10])
  assert.equal(r.insert.length, 1)
  assert.equal(r.insert[0]?.status, 'waiting')
  assert.equal(r.insert[0]?.origin, 'tap')
})

void test('a big beat never counts toward the cap', () => {
  const r = planEditorActions(input({ beats: [beat({ size: 'big' })], autoPostedTonight: 3 }))
  assert.equal(r.insert.length, 1)
  assert.equal(r.insert[0]?.status, 'waiting')
})

void test('a waiting draft of an ended night expires; it frees its place', () => {
  const r = planEditorActions(
    input({
      now: new Date('2026-12-23T04:00:00Z'), // night 12-22
      night: '2026-12-22',
      waitingDrafts: [
        waiting(10, '2026-12-22T01:00:00Z', '2026-12-21'),
        waiting(11, '2026-12-22T01:10:00Z', '2026-12-22'),
        waiting(12, '2026-12-22T01:20:00Z', '2026-12-22'),
      ],
      openFacts: [{ ...SUSPENDED, night: '2026-12-22' }],
      beats: [beat({ size: 'big' })],
    }),
  )
  assert.deepEqual(r.expire, [10])
  assert.equal(r.insert.length, 1)
})

void test('cook beats all wait and do not count', () => {
  const r = planEditorActions(
    input({
      origin: 'cook',
      autoPostedTonight: 3,
      beats: [
        beat({ ref: 'a', aboutKey: null }),
        beat({ ref: 'b' }),
        beat({ ref: 'c', size: 'big' }),
      ],
    }),
  )
  assert.deepEqual(
    r.insert.map((d) => [d.ref, d.status, d.origin]),
    [
      ['a', 'waiting', 'cook'],
      ['b', 'waiting', 'cook'],
      ['c', 'waiting', 'cook'],
    ],
  )
  assert.deepEqual(r.skipped, [])
})

void test('log mode posts nothing', () => {
  const r = planEditorActions(
    input({
      mode: 'log',
      newMembers: [member(FAFA)],
      waitingDrafts: [
        waiting(10, '2026-12-22T01:00:00Z'),
        waiting(11, '2026-12-22T01:10:00Z'),
        waiting(12, '2026-12-22T01:20:00Z'),
      ],
      beats: [beat({ ref: 'a' }), beat({ ref: 'b', size: 'big' })],
    }),
  )
  assert.ok(r.insert.length === 4)
  assert.ok(r.insert.every((d) => d.status === 'logged'))
  // a logged draft never waits, so no waiting draft is replaced
  assert.deepEqual(r.expire, [])
  const cook = planEditorActions(input({ mode: 'log', origin: 'cook', beats: [beat()] }))
  assert.deepEqual(
    cook.insert.map((d) => d.status),
    ['logged'],
  )
})

void test('draft expires at 06:00 Edmonton after its night', () => {
  const d = waiting(1, '2026-12-22T01:00:00Z', '2026-12-22')
  // 2026-12-23 06:00 MST = 13:00Z
  assert.equal(draftEndsAt('2026-12-22').toISOString(), '2026-12-23T13:00:00.000Z')
  assert.equal(draftExpired(d, new Date('2026-12-23T12:59:59Z')), false)
  assert.equal(draftExpired(d, new Date('2026-12-23T13:00:00Z')), true)
  // summer time: 06:00 MDT = 12:00Z
  assert.equal(draftEndsAt('2026-07-01').toISOString(), '2026-07-02T12:00:00.000Z')
})

void test('the why is cut to the draft limit', () => {
  const r = planEditorActions(input({ beats: [beat({ why: 'w'.repeat(400) })] }))
  assert.equal(Array.from(r.insert[0]?.why ?? '').length, 300)
})

void test('a beat that saves a fact carries it on the draft', () => {
  const save = member(STICK)
  const r = planEditorActions(
    input({ beats: [beat({ size: 'big', factToSave: save, replyTo: 'm7' })] }),
  )
  assert.equal(r.insert[0]?.factToSave, save)
  assert.equal(r.insert[0]?.replyToMessageId, 'm7')
})

void test('a front-office or fact-saving beat always waits, whatever its size', () => {
  const save = member(STICK)
  const r = planEditorActions(
    input({
      beats: [
        beat({ ref: 'fo', author: { kind: 'fo', id: 'ray' }, size: 'small' }),
        beat({ ref: 'fact', size: 'small', factToSave: save }),
        beat({ ref: 'plain', size: 'small' }),
      ],
      newMembers: [member(FAFA)],
    }),
  )
  const by = new Map(r.insert.map((d) => [d.ref, d]))
  assert.equal(by.get('fo')?.status, 'waiting')
  assert.equal(by.get('fo')?.origin, 'tap')
  assert.equal(by.get('fact')?.status, 'waiting')
  assert.equal(by.get('fact')?.origin, 'tap')
  assert.equal(by.get('plain')?.status, 'queued')
  // the welcome is the only automatic front-office post
  assert.equal(by.get(welcomeRef(FAFA, 'ray'))?.status, 'queued')
  assert.deepEqual(by.get(welcomeRef(FAFA, 'ray'))?.author, { kind: 'fo', id: 'ray' })
  // in log mode they are logged, never queued
  const log = planEditorActions(
    input({ mode: 'log', beats: [beat({ author: { kind: 'fo', id: 'ray' }, size: 'small' })] }),
  )
  assert.equal(log.insert[0]?.status, 'logged')
  assert.equal(log.insert[0]?.origin, 'tap')
})
