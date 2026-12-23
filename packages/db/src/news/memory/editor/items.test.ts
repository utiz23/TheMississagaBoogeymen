import test from 'node:test'
import assert from 'node:assert/strict'
import {
  acceptEditorItems,
  type AcceptContext,
  type ChelMessage,
  type EditorItem,
} from './items.js'
import { memoryEventRuleProblem } from './db-rules.js'
import type { MemoryEvent } from '../types.js'

// 2026-12-22T04:00Z = 21:00 Edmonton on 12-21, night 2026-12-21.
const AT = new Date('2026-12-22T04:00:00Z')
const NOW = new Date('2026-12-22T05:00:00Z')

const STICK = 5
const BEEV = 6
const EASY = 7
const OUT = 8

function msg(over: Partial<ChelMessage> & { id: string }): ChelMessage {
  return {
    at: AT,
    authorKind: 'fo',
    playerId: null,
    reporter: null,
    fo: 'Ray',
    text: 'Stick is suspended one game',
    replyToId: null,
    own: false,
    ...over,
  }
}

const MESSAGES: ChelMessage[] = [
  msg({ id: 'm1' }),
  msg({
    id: 'm2',
    authorKind: 'member',
    playerId: BEEV,
    fo: null,
    text: "I'm on IR til the new year",
  }),
  msg({
    id: 'm3',
    authorKind: 'reporter',
    reporter: 'pettibone',
    fo: null,
    text: 'Stick should sit',
  }),
  msg({ id: 'm4', text: 'Stick is suspended one game. Again.' }),
  msg({ id: 'm5', text: 'Easy is suspended one game' }),
  msg({ id: 'm6', authorKind: 'member', playerId: OUT, fo: null, text: 'lol' }),
  msg({
    id: 'm7',
    authorKind: 'reporter',
    reporter: 'barlow',
    fo: null,
    text: 'The front office has suspended Stick for one game.',
  }),
  msg({ id: 'own1', own: true, authorKind: 'reporter', reporter: 'barlow', fo: null }),
]

function ctx(over: Partial<AcceptContext> = {}): AcceptContext {
  return {
    now: NOW,
    guildId: 'g1',
    channelId: 'c1',
    messages: new Map(MESSAGES.map((m) => [m.id, m])),
    pressLevels: new Map<number, 'full' | 'easy' | 'out'>([
      [STICK, 'full'],
      [BEEV, 'full'],
      [EASY, 'easy'],
      [OUT, 'out'],
    ]),
    knownPlayerIds: new Set([STICK, BEEV, EASY, OUT]),
    openFacts: [],
    ...over,
  }
}

function item(over: Partial<EditorItem> = {}): EditorItem {
  return {
    kind: 'story_fact',
    subjects: { playerIds: [STICK], reporter: null, characters: ['Ray'], club: false },
    summary: 'Stick Menace is suspended for one game',
    status: 'suspended',
    end: { type: 'games' },
    source: 'm1',
    why: 'Ray posted the suspension',
    confidence: 'high',
    ...over,
  }
}

void test('a front-office suspension is a story fact', () => {
  const r = acceptEditorItems([item()], ctx())
  assert.deepEqual(r.dropped, [])
  assert.deepEqual(r.addSources, [])
  assert.equal(r.drafts.length, 1)
  const d = r.drafts[0]!
  assert.equal(d.kind, 'story_fact')
  assert.equal(d.trust, 'fact')
  assert.equal(d.source, 'chel_chat')
  assert.equal(d.data['status'], 'suspended')
  assert.deepEqual(d.data['end'], { type: 'games' })
  assert.deepEqual(d.data['sources'], ['m1'])
  assert.equal(d.data['link'], 'https://discord.com/channels/g1/c1/m1')
  assert.equal(d.data['why'], 'Ray posted the suspension')
  assert.equal(d.data['confidence'], 'high')
  assert.deepEqual(d.data['characters'], ['Ray'])
  assert.equal(d.dedupeKey, 'story:m1:5:suspended')
  assert.equal(d.night, '2026-12-21')
  assert.equal(d.occurredAt.getTime(), AT.getTime())
  assert.deepEqual(d.subjectPlayerIds, [STICK])
  assert.equal(d.importance, 4)
  assert.equal(d.expiresAt, null) // games end: decided by factEndsAt at run time
})

void test("a member's message is never a fact", () => {
  const r = acceptEditorItems(
    [
      item({
        subjects: { playerIds: [BEEV], reporter: null, characters: [], club: false },
        summary: 'Beev says he is on IR until the new year',
        status: 'injured',
        end: { type: 'date', date: '2027-01-01' },
        source: 'm2',
        why: 'Beev said it in chat',
      }),
    ],
    ctx(),
  )
  assert.equal(r.drafts.length, 1)
  const d = r.drafts[0]!
  assert.equal(d.kind, 'claim')
  assert.equal(d.trust, 'claim')
  assert.equal(d.source, 'chel_chat')
  assert.deepEqual(d.data['end'], { type: 'date', date: '2027-01-01' })
  assert.equal(d.data['statement'], 'he is on IR until the new year')
  // date end: 2027-01-01 00:00 America/Edmonton (MST, UTC-7)
  assert.equal(d.expiresAt?.toISOString(), '2027-01-01T07:00:00.000Z')
})

void test('a reporter opinion is banter', () => {
  const r = acceptEditorItems(
    [
      item({
        source: 'm3',
        summary: 'Gord says Stick should sit',
        subjects: { playerIds: [STICK], reporter: 'pettibone', characters: [], club: false },
      }),
    ],
    ctx(),
  )
  assert.equal(r.drafts.length, 1)
  const d = r.drafts[0]!
  assert.equal(d.kind, 'chat_banter')
  assert.equal(d.trust, 'banter')
  assert.equal(d.source, 'chel_chat')
  // banter: the message night and the next one, then gone (06:00 Edmonton on 12-23)
  assert.equal(d.expiresAt?.toISOString(), '2026-12-23T13:00:00.000Z')
})

void test('a reporter post that reports the change is a fact', () => {
  const r = acceptEditorItems([item({ source: 'm7' })], ctx())
  assert.equal(r.drafts[0]!.kind, 'story_fact')
})

void test('low confidence fact is banter', () => {
  const r = acceptEditorItems([item({ confidence: 'low' })], ctx())
  assert.equal(r.drafts.length, 1)
  assert.equal(r.drafts[0]!.kind, 'chat_banter')
  assert.equal(r.drafts[0]!.trust, 'banter')
})

void test('a repeat adds a source and keeps the end', () => {
  const open: MemoryEvent = {
    ...acceptEditorItems([item()], ctx()).drafts[0]!,
    id: 77,
  }
  const r = acceptEditorItems([item({ source: 'm4' })], ctx({ openFacts: [open] }))
  assert.deepEqual(r.drafts, [])
  assert.deepEqual(r.addSources, [{ eventId: 77, source: 'm4' }])
  assert.deepEqual(r.dropped, [])
  // the same source again: nothing to add
  const again = acceptEditorItems([item({ source: 'm1' })], ctx({ openFacts: [open] }))
  assert.deepEqual(again.addSources, [])
  assert.deepEqual(again.drafts, [])
  // another end is another fact, not a repeat
  const other = acceptEditorItems(
    [item({ source: 'm4', end: { type: 'date', date: '2027-01-05' } })],
    ctx({ openFacts: [open] }),
  )
  assert.equal(other.drafts.length, 1)
})

void test('two items about the same fact in one batch make one event with two sources', () => {
  const r = acceptEditorItems([item(), item({ source: 'm4' })], ctx())
  assert.equal(r.drafts.length, 1)
  assert.deepEqual(r.drafts[0]!.data['sources'], ['m1', 'm4'])
  const dup = acceptEditorItems([item(), item()], ctx())
  assert.equal(dup.drafts.length, 1)
  assert.equal(dup.dropped.length, 1)
})

void test('out player never in an item', () => {
  const r = acceptEditorItems(
    [
      // a fact about him
      item({ subjects: { playerIds: [STICK, OUT], reporter: null, characters: [], club: false } }),
      // banter about him by others
      item({
        kind: 'banter',
        status: null,
        end: null,
        subjects: { playerIds: [OUT], reporter: null, characters: [], club: false },
      }),
      // his own message, about someone else
      item({
        kind: 'he_says',
        status: null,
        end: null,
        source: 'm6',
        subjects: { playerIds: [STICK], reporter: null, characters: [], club: false },
      }),
    ],
    ctx(),
  )
  assert.deepEqual(r.drafts, [])
  assert.deepEqual(
    r.dropped.map((d) => d.index),
    [0, 1, 2],
  )
})

void test('go-easy player gets no critical fact', () => {
  const sub = { playerIds: [EASY], reporter: null, characters: [], club: false }
  const r = acceptEditorItems(
    [
      item({ subjects: sub, source: 'm5', summary: 'Easy is suspended for one game' }),
      item({ subjects: sub, source: 'm5', status: 'captain', summary: 'Easy wears the C' }),
      item({ subjects: sub, source: 'm5', kind: 'banter', status: null, end: null }),
    ],
    ctx(),
  )
  assert.deepEqual(
    r.dropped.map((d) => d.index),
    [0],
  )
  assert.deepEqual(
    r.drafts.map((d) => d.kind),
    ['story_fact', 'chat_banter'],
  )
})

void test('bad items are dropped one by one', () => {
  const items: unknown[] = [
    'not an item', // 0 bad shape
    { ...item(), subjects: { playerIds: [999], reporter: null, characters: [], club: false } }, // 1 unknown id
    { ...item(), status: 'traded' }, // 2 unknown status
    { ...item(), summary: 'x'.repeat(241) }, // 3 summary too long
    { ...item(), end: { type: 'date', date: '2026-12-20' } }, // 4 date end in the past
    { ...item(), source: 'nope' }, // 5 unknown source message
    { ...item(), source: 'own1' }, // 6 own post: context only
    { ...item(), subjects: { playerIds: [], reporter: null, characters: [], club: false } }, // 7 no subject
    { ...item(), end: { type: 'date', date: '2027-02-30' } }, // 8 not a real date
    { ...item(), status: { toString: 1 } }, // 9 a status String() cannot print
    {
      ...item(),
      subjects: {
        playerIds: [STICK],
        reporter: null,
        club: false,
        get characters(): string[] {
          throw new Error('boom')
        },
      },
    }, // 10 a throw inside the gate
    item({ summary: 'x'.repeat(240) }), // 11 good
  ]
  const r = acceptEditorItems(items, ctx())
  assert.deepEqual(
    r.dropped.map((d) => d.index),
    [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10],
  )
  assert.equal(r.dropped[9]!.why, 'unknown status: object')
  assert.match(r.dropped[10]!.why, /^internal: boom/)
  assert.ok(r.dropped.every((d) => d.why.length > 0))
  assert.equal(r.drafts.length, 1)
  assert.equal(r.drafts[0]!.summary.length, 240)
})

void test('a missing status or end is the same as null', () => {
  const raw: Record<string, unknown> = { ...item({ kind: 'banter' }) }
  delete raw['status']
  delete raw['end']
  const r = acceptEditorItems([raw], ctx())
  assert.deepEqual(r.dropped, [])
  assert.equal(r.drafts[0]!.kind, 'chat_banter')
  assert.equal(r.drafts[0]!.dedupeKey, 'story:m1:5:banter')
})

void test('he says keeps the claim expiry when it has no date end', () => {
  const r = acceptEditorItems(
    [
      item({
        kind: 'he_says',
        status: null,
        end: null,
        source: 'm2',
        summary: 'Beev says he is the best goalie in the league',
        subjects: { playerIds: [BEEV], reporter: null, characters: [], club: false },
      }),
    ],
    ctx(),
  )
  const d = r.drafts[0]!
  assert.equal(d.kind, 'claim')
  assert.equal(d.expiresAt?.getTime(), AT.getTime() + 30 * 24 * 60 * 60 * 1000)
  assert.equal(d.dedupeKey, 'story:m2:6:he_says')
})

void test('an open fact ages out 30 days after its source', () => {
  const r = acceptEditorItems(
    [item({ status: 'sent_down', end: { type: 'open' }, summary: 'Stick sent to the Outlaws' })],
    ctx(),
  )
  assert.equal(r.drafts[0]!.expiresAt?.getTime(), AT.getTime() + 30 * 24 * 60 * 60 * 1000)
})

void test('an empty or placeholder summary drops the item, for every kind', () => {
  const banter = { kind: 'banter' as const, status: null, end: null }
  const claim = { kind: 'he_says' as const, status: null, end: null, source: 'm2' }
  const items: unknown[] = [
    item({ ...banter, summary: 'Placeholder removed' }), // 0 the dry run's banter item
    item({ ...banter, summary: '   ' }), // 1 blank
    item({ ...claim, summary: '[placeholder]' }), // 2
    item({ summary: 'N/A' }), // 3 a fact
    item({ ...banter, summary: '...' }), // 4 punctuation only
    item({ ...claim, summary: 'TBD' }), // 5
    item({ ...banter, summary: '(none)' }), // 6
    item({ ...banter, summary: 'Removed.' }), // 7
    item({ ...banter, summary: 'Pettibone says the placeholder goalie stood on his head' }), // 8 good
  ]
  const r = acceptEditorItems(items, ctx())
  assert.deepEqual(
    r.dropped.map((d) => d.index),
    [0, 1, 2, 3, 4, 5, 6, 7],
  )
  for (const d of r.dropped) assert.match(d.why, /summary/)
  assert.equal(r.drafts.length, 1)
  assert.match(r.drafts[0]!.summary, /placeholder goalie/)
})

// The live failure of 2026-12-23: the model gave a banter whose only subject was a front-office
// character; news_memory_events_subject_check refused it and the whole run failed.
void test('an item whose only subject is a character is dropped (news_memory_events_subject_check)', () => {
  const onlyRay = { playerIds: [], reporter: null, characters: ['Ray'], club: false }
  const items: unknown[] = [
    item({ kind: 'banter', status: null, end: null, source: 'm2', subjects: onlyRay }), // 0 the live case
    item({ subjects: onlyRay, summary: 'Ray names a new assistant coach', status: 'other' }), // 1 a fact
    item({ kind: 'he_says', status: null, end: null, source: 'm3', subjects: onlyRay }), // 2 he_says by a bot
    item({
      kind: 'banter',
      status: null,
      end: null,
      source: 'm2',
      subjects: { playerIds: [], reporter: null, characters: ['Ray'], club: true },
    }), // 3 club: kept
    item({
      kind: 'banter',
      status: null,
      end: null,
      source: 'm3',
      subjects: { playerIds: [], reporter: 'pettibone', characters: ['Ray'], club: false },
    }), // 4 reporter: kept
    item({
      kind: 'he_says',
      status: null,
      end: null,
      source: 'm2',
      subjects: onlyRay,
    }), // 5 a member's "he says": the speaker is the subject, kept
  ]
  const r = acceptEditorItems(items, ctx())
  assert.deepEqual(
    r.dropped.map((d) => d.index),
    [0, 1, 2],
  )
  for (const d of r.dropped) assert.match(d.why, /no subject/)
  assert.equal(r.drafts.length, 3)
  for (const d of r.drafts) assert.equal(memoryEventRuleProblem(d), null)
})

void test('every draft the gate gives passes the database rules; a NUL in the text drops the item', () => {
  const items: unknown[] = [
    item(),
    item({ kind: 'he_says', status: null, end: null, source: 'm2' }),
    item({ kind: 'banter', status: null, end: null, source: 'm3' }),
    item({ status: 'sent_down', end: { type: 'open' }, source: 'm4' }),
    item({ end: { type: 'date', date: '2027-01-05' }, source: 'm7', status: 'suspended' }),
    item({ kind: 'banter', status: null, end: null, source: 'm2', summary: 'Beev\u0000 jokes' }), // 5
    item({ kind: 'banter', status: null, end: null, source: 'm4', why: 'mood\u0000' }), // 6
  ]
  const r = acceptEditorItems(items, ctx())
  assert.deepEqual(
    r.dropped.map((d) => d.index),
    [5, 6],
  )
  for (const d of r.dropped) assert.match(d.why, /NUL/)
  assert.ok(r.drafts.length >= 4)
  for (const d of r.drafts) assert.equal(memoryEventRuleProblem(d), null, d.dedupeKey)
})
