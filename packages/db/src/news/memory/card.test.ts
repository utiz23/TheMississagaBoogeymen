import test from 'node:test'
import assert from 'node:assert/strict'
import { buildClubCard, buildPlayerCard, type CardInputs } from './card.js'
import { renderCard } from './render.js'
import type { MemoryEvent, MemoryStoryline } from './types.js'

const NOW = new Date('2026-11-29T12:00:00-07:00')
const DAY = 24 * 3600 * 1000

function ev(over: Partial<MemoryEvent>): MemoryEvent {
  return {
    id: 1,
    dedupeKey: 'k',
    kind: 'gm_note',
    source: 'gm_note',
    trust: 'fact',
    occurredAt: new Date(NOW.getTime() - 2 * DAY),
    night: '2026-11-27',
    matchId: null,
    gameTitleId: 1,
    subjectPlayerIds: [7],
    subjectClub: false,
    subjectReporter: null,
    summary: 'A note',
    data: {},
    importance: 3,
    expiresAt: new Date(NOW.getTime() + 20 * DAY),
    ...over,
  }
}

function story(over: Partial<MemoryStoryline>): MemoryStoryline {
  return {
    id: 1,
    dedupeKey: 's',
    kind: 'contract_year',
    status: 'building',
    title: 'title',
    angle: '',
    subjectPlayerIds: [7],
    subjectClub: false,
    subjectReporter: null,
    openedAt: new Date(NOW.getTime() - 5 * DAY),
    lastEventAt: new Date(NOW.getTime() - 5 * DAY),
    ageOutAt: null,
    importance: 3,
    data: {},
    eventIds: [],
    resolvedAt: null,
    closedByGm: false,
    gmPriority: 0,
    ...over,
  }
}

function inputs(over: Partial<CardInputs> & { press?: 'full' | 'easy' | 'out' }): CardInputs {
  return {
    player: {
      playerId: 7,
      name: 'Player A',
      pressLevel: over.press ?? 'full',
      position: 'F',
      role: 'Captain',
      deal: { typeText: 'one-way', capText: '4.0M cap', seasonsLeft: 1, state: 'contract-year' },
      lastGame: { matchId: 100, playedAt: new Date('2026-11-27T20:00:00-07:00') },
    },
    events: over.events ?? [],
    storylines: over.storylines ?? [],
    relationships: over.relationships ?? [],
  }
}

void test('press level out: no card even with events and storylines stored', () => {
  const card = buildPlayerCard(
    inputs({
      press: 'out',
      events: [ev({})],
      storylines: [
        story({ kind: 'absence' }),
        story({ id: 2, kind: 'gm', title: 'About Player A' }),
      ],
      relationships: [{ reporter: 'barlow', level: 'war' }],
    }),
    NOW,
  )
  assert.equal(card, null)
})

void test('a storyline that names another player is dropped, so an out player is never printed', () => {
  // Player B (id 8) is "out": his card is null, and his feud storyline also lists Player A (id 7).
  const shared = story({ id: 5, kind: 'feud', subjectPlayerIds: [7, 8], subjectReporter: 'barlow' })
  const card = buildPlayerCard(inputs({ storylines: [shared, story({ id: 6 })] }), NOW)!
  const text = renderCard(card)
  assert.ok(!card.storylineIds.includes(5))
  assert.ok(card.storylineIds.includes(6))
  assert.doesNotMatch(text, /Player B/)
  assert.doesNotMatch(text, /not on speaking terms|open war/)
})

void test('club card never prints a player: player-subject storylines are dropped', () => {
  const clubWide = story({
    id: 1,
    kind: 'club_finals',
    subjectPlayerIds: [],
    subjectClub: true,
    status: 'building',
    dedupeKey: 'club_finals:1:3',
    data: { round: 2 },
  })
  const aboutOut = story({
    id: 2,
    kind: 'gm',
    title: 'Player B is the story',
    subjectPlayerIds: [8],
    subjectClub: true,
  })
  const card = buildClubCard(
    { seasonLabel: null, storylines: [clubWide, aboutOut], events: [] },
    NOW,
  )
  const text = renderCard(card)
  assert.deepEqual(card.storylineIds, [1])
  assert.doesNotMatch(text, /Player B/)
})

void test('easy drops slump, contradicted, feud, war relationship and critical note; keeps contract year and a fan', () => {
  const full = {
    storylines: [
      story({ id: 1, kind: 'contract_year' }),
      story({ id: 2, kind: 'slump', title: 'Cold', importance: 5 }),
      story({ id: 3, kind: 'claim_contradicted', data: { statement: 'x' }, importance: 5 }),
      story({ id: 4, kind: 'feud', subjectReporter: 'barlow', importance: 5 }),
    ],
    relationships: [
      { reporter: 'barlow' as const, level: 'war' as const },
      { reporter: 'vale' as const, level: 'fan' as const },
    ],
    events: [
      ev({ id: 10, data: { critical: true, noteId: 1 }, summary: 'Call him out' }),
      ev({ id: 11, data: { critical: false, noteId: 2 }, summary: 'Give him time' }),
    ],
  }
  const easy = buildPlayerCard(inputs({ ...full, press: 'easy' }), NOW)!
  const easyText = renderCard(easy)
  assert.deepEqual(easy.storylineIds, [1])
  assert.match(easyText, /last season of his deal/)
  assert.match(easyText, /: fan/)
  assert.doesNotMatch(easyText, /open war|speaking terms|Cold|data says otherwise|Call him out/)
  assert.match(easyText, /Give him time/)
  assert.equal(easy.lines.filter((l) => l.kind === 'relationship').length, 1)
  // the same inputs for a full player keep every one of them
  const fullCard = buildPlayerCard(inputs({ ...full, press: 'full' }), NOW)!
  const fullText = renderCard(fullCard)
  assert.deepEqual([...fullCard.storylineIds].sort(), [2, 3, 4])
  assert.match(fullText, /open war/)
  assert.match(fullText, /Call him out/)
})

const relLines = (card: NonNullable<ReturnType<typeof buildPlayerCard>>): string[] =>
  card.lines.filter((l) => l.kind === 'relationship').map((l) => l.ref)

void test('relationships: only feud, war, fan and glazing; warm, simmering and neutral are left out', () => {
  const card = buildPlayerCard(
    inputs({
      relationships: [
        { reporter: 'barlow', level: 'warm' },
        { reporter: 'vale', level: 'simmering' },
        { reporter: 'quill', level: 'neutral' },
        { reporter: 'mercer', level: 'feud' },
      ],
    }),
    NOW,
  )!
  assert.deepEqual(relLines(card), ['relationship:7:mercer'])
})

void test('relationships: at most 2 per card, strongest first (war and glazing before feud and fan)', () => {
  const card = buildPlayerCard(
    inputs({
      relationships: [
        { reporter: 'barlow', level: 'fan' },
        { reporter: 'vale', level: 'feud' },
        { reporter: 'quill', level: 'war' },
        { reporter: 'mercer', level: 'glazing' },
      ],
    }),
    NOW,
  )!
  assert.deepEqual(relLines(card).sort(), ['relationship:7:mercer', 'relationship:7:quill'])
})

void test("relationships: the writer's own notable relationship is always kept, even when weaker", () => {
  const rels = [
    { reporter: 'quill' as const, level: 'war' as const },
    { reporter: 'mercer' as const, level: 'glazing' as const },
    { reporter: 'barlow' as const, level: 'fan' as const },
  ]
  const own = buildPlayerCard(inputs({ relationships: rels }), NOW, { reporter: 'barlow' })!
  assert.ok(relLines(own).includes('relationship:7:barlow'))
  assert.equal(relLines(own).length, 2)
  // the writer's own relationship is not notable (warm): nothing is added for him
  const quiet = buildPlayerCard(
    inputs({ relationships: [{ reporter: 'barlow', level: 'warm' }] }),
    NOW,
    { reporter: 'barlow' },
  )!
  assert.deepEqual(relLines(quiet), [])
})

void test('card order, caps and refs', () => {
  const card = buildPlayerCard(
    inputs({
      storylines: [1, 2, 3, 4, 5].map((id) => story({ id, importance: id === 5 ? 5 : 2 })),
      relationships: [{ reporter: 'barlow', level: 'fan' }],
      events: [ev({ id: 9, data: { noteId: 31 } })],
    }),
    NOW,
  )!
  assert.equal(card.lines[0]!.kind, 'identity')
  assert.equal(card.lines[0]!.text, 'Player A (forward, Captain)')
  assert.equal(card.storylineIds.length, 3)
  assert.equal(card.storylineIds[0], 5) // highest importance first
  const refs = card.lines.map((l) => l.ref)
  assert.ok(refs.includes('deal:7'))
  assert.ok(refs.includes('relationship:7:barlow'))
  assert.ok(refs.includes('gm_note:31'))
  assert.ok(refs.includes('last_game:7'))
  const order = card.lines.map((l) => l.kind)
  assert.ok(order.indexOf('storyline') < order.indexOf('last_game'))
  assert.ok(order.indexOf('last_game') < order.indexOf('deal'))
  assert.ok(order.indexOf('deal') < order.indexOf('relationship'))
  assert.ok(order.indexOf('relationship') < order.indexOf('gm_note'))
  assert.match(renderCard(card), /Last game: Friday, November 27 \(2 days ago\)/)
})

void test('resolved or closed storylines of state kinds are never stated; recent finals outcome is', () => {
  const card = buildPlayerCard(
    inputs({
      storylines: [
        story({
          id: 1,
          kind: 'absence',
          status: 'resolved',
          ageOutAt: new Date(NOW.getTime() + 5 * DAY),
        }),
        story({ id: 2, closedByGm: true }),
        story({ id: 3, ageOutAt: new Date(NOW.getTime() - 1000) }),
      ],
    }),
    NOW,
  )!
  assert.deepEqual(card.storylineIds, [])
})

void test('claims on a card are attributed and a contradicted claim is dropped', () => {
  const claim = ev({
    id: 20,
    kind: 'claim',
    source: 'press_answer',
    trust: 'claim',
    data: { statement: 'he is on IR' },
  })
  const contradicted = ev({
    id: 21,
    kind: 'claim',
    source: 'press_answer',
    trust: 'contradicted',
    data: { statement: 'he plays defence' },
  })
  const text = renderCard(buildPlayerCard(inputs({ events: [claim, contradicted] }), NOW)!)
  assert.match(text, /Player A says he is on IR/)
  assert.doesNotMatch(text, /defence/)
})

void test('club card: latest Club Finals outcome with no age limit, then storylines', () => {
  const old = ev({
    id: 1,
    kind: 'club_finals_eliminated',
    dedupeKey: 'finals_eliminated:1:2',
    subjectPlayerIds: [],
    subjectClub: true,
    occurredAt: new Date(NOW.getTime() - 60 * DAY),
    data: { round: 2 },
  })
  const latest = ev({
    id: 2,
    kind: 'club_finals_eliminated',
    dedupeKey: 'finals_eliminated:1:3',
    subjectPlayerIds: [],
    subjectClub: true,
    occurredAt: new Date(NOW.getTime() - 17 * DAY),
    data: { round: 4 },
  })
  const arc = story({
    id: 4,
    kind: 'club_finals',
    subjectPlayerIds: [],
    subjectClub: true,
    dedupeKey: 'club_finals:1:3',
    status: 'resolved',
    ageOutAt: new Date(NOW.getTime() + DAY),
    data: { outcome: 'eliminated', round: 4 },
  })
  const gm = story({
    id: 5,
    kind: 'gm',
    title: 'Hunt a title',
    subjectPlayerIds: [],
    subjectClub: true,
  })
  const card = buildClubCard(
    { seasonLabel: 'Season 4', storylines: [arc, gm], events: [old, latest] },
    NOW,
  )
  const text = renderCard(card)
  assert.equal(card.subject.kind, 'club')
  assert.match(text, /eliminated in round 4 of Club Finals \(attempt 3\)/)
  assert.doesNotMatch(text, /round 2/)
  assert.match(text, /Hunt a title/)
  // the arc of the same attempt is not told twice
  assert.deepEqual(card.storylineIds, [5])
  const lines = card.lines.map((l) => l.kind)
  assert.ok(lines.indexOf('event') < lines.indexOf('storyline'))
})

void test('club card caps storylines at 3', () => {
  const list = [1, 2, 3, 4, 5].map((id) =>
    story({ id, kind: 'gm', title: `Story ${id}`, subjectPlayerIds: [], subjectClub: true }),
  )
  assert.equal(
    buildClubCard({ seasonLabel: null, storylines: list, events: [] }, NOW).storylineIds.length,
    3,
  )
})

void test('a 12-line card renders to at most 600 characters on a whole line', () => {
  const card = buildPlayerCard(
    inputs({
      storylines: [1, 2, 3].map((id) =>
        story({ id, kind: 'gm', title: 'T'.repeat(90), angle: 'a'.repeat(100) }),
      ),
      relationships: [
        { reporter: 'barlow', level: 'fan' },
        { reporter: 'vale', level: 'warm' },
      ],
      events: [
        ev({ id: 1, summary: 'N'.repeat(200), data: { noteId: 1 } }),
        ev({ id: 2, summary: 'M'.repeat(200), data: { noteId: 2 } }),
        ev({ id: 3, summary: 'L'.repeat(200), data: { noteId: 3 } }),
      ],
    }),
    NOW,
  )!
  assert.ok(card.lines.length >= 8)
  const text = renderCard(card)
  assert.ok(text.length <= 600)
  const kept = text.split('\n')
  for (const [i, l] of kept.entries()) assert.equal(l, card.lines[i]!.text)
})

void test('club card: a closed attempt never replaces the best Club Finals finish', () => {
  const best = ev({
    id: 1,
    kind: 'club_finals_eliminated',
    dedupeKey: 'finals_eliminated:7:1',
    subjectPlayerIds: [],
    subjectClub: true,
    occurredAt: new Date(NOW.getTime() - 16 * DAY),
    data: { attempt: 1, round: 4 },
  })
  const early = ev({
    id: 2,
    kind: 'club_finals_eliminated',
    dedupeKey: 'finals_eliminated:7:2',
    subjectPlayerIds: [],
    subjectClub: true,
    occurredAt: new Date(NOW.getTime() - 15 * DAY),
    data: { attempt: 2, round: 1 },
  })
  const closed = ev({
    id: 3,
    kind: 'club_finals_eliminated',
    dedupeKey: 'finals_closed:7:3',
    subjectPlayerIds: [],
    subjectClub: true,
    occurredAt: new Date(NOW.getTime() - 10 * DAY),
    data: { attempt: 3, round: 2, outcome: 'closed' },
  })
  const arc = story({
    id: 4,
    kind: 'club_finals',
    subjectPlayerIds: [],
    subjectClub: true,
    dedupeKey: 'club_finals:7:3',
    status: 'resolved',
    ageOutAt: new Date(NOW.getTime() + 4 * DAY),
    data: { attempt: 3, outcome: 'closed', round: 2 },
  })
  const card = buildClubCard(
    { seasonLabel: 'Season 1', storylines: [arc], events: [best, early, closed] },
    NOW,
  )
  const text = renderCard(card)
  assert.match(text, /eliminated in round 4 of Club Finals \(attempt 1\)/)
  assert.doesNotMatch(text, /attempt 2/)
  // the closed arc is its own, plain storyline line
  assert.match(text, /Club Finals closed with the run in round 2 \(attempt 3\)/)
  assert.deepEqual(card.storylineIds, [4])
})
