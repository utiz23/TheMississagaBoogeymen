import test from 'node:test'
import assert from 'node:assert/strict'
import {
  ABSENT_MEMBER_TRUSTED_KINDS,
  assembleMemory,
  destinationOfWriter,
  storylineCap,
  type AlreadyGiven,
  type AssembleArgs,
} from './assemble.js'
import type { CardInputs } from './card.js'
import type { MemoryEvent, MemoryStoryline, MemoryWriter } from './types.js'

const NOW = new Date('2026-11-29T12:00:00-07:00')
const DAY = 24 * 3600 * 1000

const NAMES: Record<number, string> = {
  1: 'Player A',
  2: 'Player B',
  3: 'Player C',
  4: 'Player D',
  5: 'Player E',
  6: 'Player F',
  7: 'Player G',
  8: 'Player H',
  9: 'Player Z',
}

function story(over: Partial<MemoryStoryline>): MemoryStoryline {
  return {
    id: 1,
    dedupeKey: 's:1',
    kind: 'contract_year',
    status: 'building',
    title: 'title',
    angle: '',
    subjectPlayerIds: [1],
    subjectClub: false,
    subjectReporter: null,
    openedAt: new Date(NOW.getTime() - 3 * DAY),
    lastEventAt: new Date(NOW.getTime() - 3 * DAY),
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

function cardIn(
  id: number,
  over: Partial<CardInputs['player']> = {},
  storylines: MemoryStoryline[] = [],
): CardInputs {
  return {
    player: {
      playerId: id,
      name: NAMES[id] ?? `Player ${id}`,
      pressLevel: 'full',
      position: 'F',
      role: null,
      deal: { typeText: 'Standard', capText: '$1.0M', seasonsLeft: 2, state: 'active' },
      lastGame: { matchId: 100 + id, playedAt: new Date(NOW.getTime() - 2 * DAY) },
      ...over,
    },
    events: [],
    storylines,
    relationships: [],
  }
}

const NONE: AlreadyGiven = {
  pinnedStorylineKey: null,
  relationshipPairs: new Set(),
  clubFinalsAttempts: new Set(),
  returnPlayerIds: new Set(),
  contractPlayerIds: new Set(),
  gmNoteIds: new Set(),
}

function args(over: Partial<AssembleArgs> & { writer: MemoryWriter }): AssembleArgs {
  return {
    destination: destinationOfWriter(over.writer),
    now: NOW,
    reporter: 'barlow',
    sheetPlayerIds: new Set([1, 2, 3, 4, 5, 6, 7, 8]),
    focusPlayerIds: [1, 2, 3, 4, 5, 6, 7, 8],
    conversationPlayerId: null,
    playerCards: [1, 2, 3, 4, 5, 6, 7, 8].map((id) => cardIn(id)),
    club: { seasonLabel: null, storylines: [], events: [] },
    clubStorylines: [],
    coveredLast7d: new Map(),
    already: NONE,
    ...over,
  }
}

function allText(r: ReturnType<typeof assembleMemory>): string {
  return [...r.cards.map((c) => c.text), ...r.storylines.map((s) => s.text)].join('\n')
}

test('operator rule 2026-11-29: a member not in the game may be named by a trusted line only', () => {
  assert.deepEqual([...ABSENT_MEMBER_TRUSTED_KINDS].sort(), [
    'absence',
    'club_finals',
    'contract_year',
    'fact_conflict',
    'feud',
    'gm',
    'lore',
    'new_member',
    'return',
  ])
  assert.ok(!(ABSENT_MEMBER_TRUSTED_KINDS as readonly string[]).includes('claim_contradicted'))
})

test('an absence storyline of a member not on the sheet is told (named) to posts and nights, and listed in namedPlayers', () => {
  const absent = story({
    id: 5,
    kind: 'absence',
    subjectPlayerIds: [9],
    data: { lastNight: '2026-11-10' },
  })
  const cards = [cardIn(1), cardIn(9, {}, [absent])]
  for (const writer of ['game_post', 'night'] as const) {
    const r = assembleMemory(
      args({ writer, playerCards: cards, focusPlayerIds: [1], sheetPlayerIds: new Set([1]) }),
    )
    assert.deepEqual(r.offeredStorylineIds, [5])
    assert.match(allText(r), /Player Z has not played for/)
    assert.ok((r.namedPlayers ?? []).includes('Player Z'))
  }
  const r = assembleMemory(
    args({
      writer: 'interview',
      playerCards: cards,
      focusPlayerIds: [9],
      sheetPlayerIds: new Set(),
      conversationPlayerId: 9,
    }),
  )
  assert.deepEqual(r.offeredStorylineIds, [5])
  assert.match(r.storylines[0]!.text, /Player Z has not played for/)
})

test('a claim or data-quirk storyline about a member not in the game stays out of other writers (step 2 rules)', () => {
  const claim = story({
    id: 5,
    kind: 'claim_contradicted',
    subjectPlayerIds: [9],
    data: { statement: 'I play defence now' },
  })
  const slump = story({ id: 6, kind: 'slump', subjectPlayerIds: [9] })
  const cards = [cardIn(1), cardIn(9, {}, [claim, slump])]
  for (const writer of ['game_post', 'night', 'scrum'] as const) {
    const r = assembleMemory(
      args({
        writer,
        playerCards: cards,
        focusPlayerIds: [1],
        sheetPlayerIds: new Set([1]),
        conversationPlayerId: writer === 'scrum' ? 1 : null,
        clubStorylines: [claim, slump],
      }),
    )
    assert.ok(!allText(r).includes('Player Z'), writer)
    assert.deepEqual(
      r.blocked.filter((b) => b.storylineId === 5 || b.storylineId === 6).map((b) => b.reason),
      writer === 'scrum' ? [] : ['absent_member', 'absent_member'],
      writer,
    )
  }
  // the same claim about the conversation partner is his own business: the interview gets it
  const own = assembleMemory(
    args({
      writer: 'interview',
      playerCards: cards,
      focusPlayerIds: [9],
      sheetPlayerIds: new Set(),
      conversationPlayerId: 9,
    }),
  )
  assert.ok(own.offeredStorylineIds.includes(5))
})

test('a storyline whose subject is on the sheet passes', () => {
  const s = story({ id: 6, kind: 'contract_year', subjectPlayerIds: [2] })
  const r = assembleMemory(
    args({ writer: 'game_post', playerCards: [cardIn(1), cardIn(2, {}, [s])] }),
  )
  assert.deepEqual(r.offeredStorylineIds, [6])
})

test('a player left off the sheet never appears, not even as the second subject of a storyline', () => {
  const feud = story({
    id: 7,
    kind: 'feud',
    subjectPlayerIds: [1, 9],
    subjectReporter: 'barlow',
    data: { level: 'war' },
  })
  const out = cardIn(9, { pressLevel: 'out' }, [feud])
  const r = assembleMemory(
    args({
      writer: 'night',
      playerCards: [cardIn(1, {}, [feud]), out],
      sheetPlayerIds: new Set([1]),
      focusPlayerIds: [1, 9],
    }),
  )
  assert.ok(!allText(r).includes('Player Z'))
  assert.ok(!r.offeredStorylineIds.includes(7))
  assert.deepEqual(
    r.blocked.filter((b) => b.storylineId === 7),
    [{ storylineId: 7, reason: 'out' }],
  )
})

test('press out: a GM storyline that names an out player by text is blocked', () => {
  const gm = story({
    id: 8,
    kind: 'gm',
    subjectPlayerIds: [],
    subjectClub: true,
    title: 'Trade talk',
    angle: 'Player Z is being shopped around',
  })
  const r = assembleMemory(
    args({
      writer: 'night',
      playerCards: [cardIn(1), cardIn(9, { pressLevel: 'out' })],
      sheetPlayerIds: new Set([1]),
      focusPlayerIds: [1],
      clubStorylines: [gm],
    }),
  )
  assert.ok(!allText(r).includes('Player Z'))
  assert.deepEqual(
    r.blocked.filter((b) => b.storylineId === 8),
    [{ storylineId: 8, reason: 'out' }],
  )
})

test('a GM storyline with no known names passes and is club-wide', () => {
  const gm = story({
    id: 9,
    kind: 'gm',
    subjectPlayerIds: [],
    subjectClub: true,
    title: 'Playoff push',
    angle: 'Win the division',
  })
  const r = assembleMemory(args({ writer: 'night', clubStorylines: [gm] }))
  assert.deepEqual(r.storylines, [{ id: 9, text: 'Playoff push: Win the division' }])
})

test('go easy: critical storylines and critical GM notes stay out for an easy player', () => {
  const slump = story({ id: 10, kind: 'slump', subjectPlayerIds: [2] })
  const r = assembleMemory(
    args({
      writer: 'night',
      playerCards: [cardIn(1), cardIn(2, { pressLevel: 'easy' }, [slump])],
    }),
  )
  assert.deepEqual(r.offeredStorylineIds, [])
  assert.deepEqual(
    r.blocked.filter((b) => b.storylineId === 10),
    [{ storylineId: 10, reason: 'out' }],
  )
})

test('a feud of reporter B is dropped for reporter A, kept for B, dropped for B when the pair is already told', () => {
  const feud = story({
    id: 11,
    kind: 'feud',
    subjectPlayerIds: [1],
    subjectReporter: 'voss',
    data: { level: 'war' },
  })
  const base = { writer: 'game_post' as const, playerCards: [cardIn(1, {}, [feud])] }
  const forA = assembleMemory(args({ ...base, reporter: 'barlow' }))
  assert.deepEqual(forA.offeredStorylineIds, [])
  const forB = assembleMemory(args({ ...base, reporter: 'voss' }))
  assert.deepEqual(forB.offeredStorylineIds, [11])
  const told = assembleMemory(
    args({
      ...base,
      reporter: 'voss',
      already: { ...NONE, relationshipPairs: new Set(['1:voss']) },
    }),
  )
  assert.deepEqual(told.offeredStorylineIds, [])
  assert.deepEqual(told.blocked, [{ storylineId: 11, reason: 'duplicate' }])
})

test('caps: 7 candidate players give 4 cards for a game post, 6 for a night', () => {
  const ids = [1, 2, 3, 4, 5, 6, 7]
  const base = {
    playerCards: ids.map((id) => cardIn(id)),
    focusPlayerIds: ids,
  }
  assert.equal(assembleMemory(args({ writer: 'game_post', ...base })).cards.length, 4)
  assert.equal(assembleMemory(args({ writer: 'game_article', ...base })).cards.length, 4)
  assert.equal(assembleMemory(args({ writer: 'night', ...base })).cards.length, 6)
  assert.deepEqual(
    assembleMemory(args({ writer: 'game_post', ...base })).cards.map((c) => c.playerId),
    [1, 2, 3, 4],
  )
})

function nine(): MemoryStoryline[] {
  return [1, 2, 3, 4, 5, 6, 7, 8, 9].map((i) =>
    story({
      id: i,
      kind: 'contract_year',
      subjectPlayerIds: [(i % 8) + 1],
      importance: i <= 5 ? 3 : 4, // 6 to 9 rank higher
    }),
  )
}

test('caps: 9 storylines give 2 for a game and 5 for a night; the lowest ranked are cut', () => {
  const list = nine()
  const base = { clubStorylines: list.map((s) => ({ ...s })) }
  const game = assembleMemory(args({ writer: 'game_post', ...base }))
  assert.equal(game.storylines.length, 2)
  assert.deepEqual(game.offeredStorylineIds, [6, 7])
  const night = assembleMemory(args({ writer: 'night', ...base }))
  assert.equal(night.storylines.length, 5)
  assert.deepEqual(night.offeredStorylineIds, [6, 7, 8, 9, 1])
  assert.equal(night.blocked.filter((b) => b.reason === 'cap').length, 4)
})

test('a storyline covered 4 times loses to a fresh one of lower importance', () => {
  const stale = story({ id: 1, subjectPlayerIds: [1], importance: 4 })
  const fresh = story({ id: 2, subjectPlayerIds: [2], importance: 3 })
  const covered = new Map([[1, 4]]) // penalty 32 beats the 10-point importance edge
  const r = assembleMemory(
    args({
      writer: 'scrum',
      conversationPlayerId: 1,
      focusPlayerIds: [1],
      clubStorylines: [stale, fresh],
      coveredLast7d: covered,
    }),
  )
  // scrum only gets the partner's storylines: use a night to compare both
  const night = assembleMemory(
    args({
      writer: 'night',
      clubStorylines: [stale, fresh],
      coveredLast7d: covered,
      playerCards: [cardIn(1, {}, [stale]), cardIn(2, {}, [fresh])],
    }),
  )
  assert.deepEqual(night.offeredStorylineIds, [2, 1])
  assert.deepEqual(r.offeredStorylineIds, [1])
})

test('an ask writer gets only the partner storylines (and the GM storyline), not other players', () => {
  const mine = story({ id: 1, subjectPlayerIds: [1] })
  const other = story({ id: 2, subjectPlayerIds: [2], importance: 5 })
  const r = assembleMemory(
    args({
      writer: 'scrum',
      conversationPlayerId: 1,
      focusPlayerIds: [1],
      playerCards: [cardIn(1, {}, [mine]), cardIn(2, {}, [other])],
    }),
  )
  assert.deepEqual(r.offeredStorylineIds, [1])
  assert.equal(r.cards.length, 1)
  assert.equal(r.cards[0]!.playerId, 1)
})

test('interview: absence and return come first', () => {
  const a = story({
    id: 1,
    kind: 'contract_year',
    subjectPlayerIds: [1],
    importance: 5,
  })
  const ret = story({
    id: 2,
    kind: 'return',
    subjectPlayerIds: [1],
    importance: 2,
    data: { gapDays: 14 },
  })
  const abs = story({
    id: 3,
    kind: 'absence',
    subjectPlayerIds: [1],
    importance: 1,
    data: { lastNight: '2026-11-01' },
  })
  const r = assembleMemory(
    args({
      writer: 'interview',
      conversationPlayerId: 1,
      focusPlayerIds: [1],
      playerCards: [cardIn(1, {}, [a, ret, abs])],
    }),
  )
  assert.deepEqual(r.offeredStorylineIds, [2, 3])
})

test('reply gets one storyline', () => {
  assert.equal(storylineCap('reply'), 1)
  const s = story({ id: 1, subjectPlayerIds: [1] })
  const lore = story({
    id: 2,
    dedupeKey: 'lore:story:m1:1:sent_down',
    kind: 'lore',
    importance: 4,
    subjectPlayerIds: [1],
    title: 'Ray sent Player A down',
    data: { status: 'sent_down', summary: 'Ray sent Player A down to the farm', critical: true },
  })
  const r = assembleMemory(
    args({
      writer: 'reply',
      conversationPlayerId: 1,
      focusPlayerIds: [1],
      playerCards: [cardIn(1, {}, [s, lore])],
      club: { seasonLabel: 'Season 3', storylines: [], events: [] },
    }),
  )
  // one slot: the sent-down lore line (importance 4) wins; no club card
  assert.deepEqual(r.offeredStorylineIds, [2])
  assert.equal(r.storylines[0]!.text, "In the club's story: Ray sent Player A down to the farm")
  assert.deepEqual(r.blocked, [{ storylineId: 1, reason: 'cap' }])
  assert.equal(r.cards.length, 1)
  assert.equal(r.cards[0]!.playerId, 1)
})

test('the relationship line is omitted for askers and for pairs already told', () => {
  const withRel = (): CardInputs => ({
    ...cardIn(1),
    relationships: [{ reporter: 'voss', level: 'feud' }],
  })
  const game = assembleMemory(args({ writer: 'game_post', playerCards: [withRel()] }))
  assert.match(game.cards[0]!.text, /Talia Voss and Player A: feud/)
  const told = assembleMemory(
    args({
      writer: 'game_post',
      playerCards: [withRel()],
      already: { ...NONE, relationshipPairs: new Set(['1:voss']) },
    }),
  )
  assert.ok(!/Voss/.test(told.cards[0]!.text))
  for (const writer of ['scrum', 'interview', 'reply'] as const) {
    const ask = assembleMemory(
      args({ writer, conversationPlayerId: 1, focusPlayerIds: [1], playerCards: [withRel()] }),
    )
    assert.ok(!/Voss/.test(ask.cards[0]!.text), writer)
  }
})

test('duplicates: pinned mirror, finals attempt, return, deal line, GM note', () => {
  const pin = story({
    id: 1,
    dedupeKey: 'gm:pin:3',
    kind: 'gm',
    subjectPlayerIds: [],
    subjectClub: true,
    title: 'Pinned',
  })
  const finals = story({
    id: 2,
    dedupeKey: 'club_finals:12:3',
    kind: 'club_finals',
    subjectPlayerIds: [],
    subjectClub: true,
    data: { attempt: 3, round: 2, outcome: null },
  })
  const ret = story({ id: 3, kind: 'return', subjectPlayerIds: [1], data: { gapDays: 12 } })
  const open = story({ id: 4, kind: 'contract_year', subjectPlayerIds: [2] })
  const note: MemoryEvent = {
    id: 40,
    dedupeKey: 'gm_note:7',
    kind: 'gm_note',
    source: 'gm_note',
    trust: 'fact',
    occurredAt: new Date(NOW.getTime() - DAY),
    night: '2026-11-28',
    matchId: null,
    gameTitleId: 1,
    subjectPlayerIds: [1],
    subjectClub: false,
    subjectReporter: null,
    summary: 'Needs a rest day',
    data: { noteId: 7, critical: false },
    importance: 3,
    expiresAt: new Date(NOW.getTime() + 10 * DAY),
  }
  const cards = [{ ...cardIn(1, {}, [ret]), events: [note] }, cardIn(2, {}, [open])]
  const mk = (already: AlreadyGiven) =>
    assembleMemory(
      args({
        writer: 'night',
        playerCards: cards,
        focusPlayerIds: [1, 2],
        clubStorylines: [pin, finals],
        already,
      }),
    )
  const plain = mk(NONE)
  assert.deepEqual([...plain.offeredStorylineIds].sort(), [1, 2, 3, 4])
  assert.match(plain.cards[0]!.text, /Deal:/)
  assert.match(plain.cards[0]!.text, /GM note: Needs a rest day/)

  const dedup = mk({
    pinnedStorylineKey: 'gm:pin:3',
    relationshipPairs: new Set(),
    clubFinalsAttempts: new Set(['12:3']),
    returnPlayerIds: new Set([1]),
    contractPlayerIds: new Set([1, 2]),
    gmNoteIds: new Set([7]),
  })
  assert.deepEqual(dedup.offeredStorylineIds, [4])
  assert.deepEqual(
    dedup.blocked
      .filter((b) => b.reason === 'duplicate')
      .map((b) => b.storylineId)
      .sort(),
    [1, 2, 3],
  )
  assert.ok(!dedup.cards.some((c) => /Deal:/.test(c.text)))
  assert.ok(!allText(dedup).includes('Needs a rest day'))
})

test('the Club Finals outcome on the club card is not repeated as a storyline', () => {
  const finals = story({
    id: 2,
    dedupeKey: 'club_finals:12:3',
    kind: 'club_finals',
    status: 'resolved',
    subjectPlayerIds: [],
    subjectClub: true,
    data: { attempt: 3, round: 4, outcome: 'eliminated' },
  })
  const ev: MemoryEvent = {
    id: 50,
    dedupeKey: 'finals_eliminated:12:3',
    kind: 'club_finals_eliminated',
    source: 'club_finals',
    trust: 'fact',
    occurredAt: new Date(NOW.getTime() - 3 * DAY),
    night: '2026-11-26',
    matchId: null,
    gameTitleId: 12,
    subjectPlayerIds: [],
    subjectClub: true,
    subjectReporter: null,
    summary: 'out',
    data: { round: 4, attempt: 3 },
    importance: 4,
    expiresAt: null,
  }
  const r = assembleMemory(
    args({
      writer: 'night',
      club: { seasonLabel: 'Season 3', storylines: [finals], events: [ev] },
      clubStorylines: [finals],
    }),
  )
  assert.deepEqual(r.storylines, [])
  const club = r.cards.find((c) => c.playerId === null)
  assert.ok(club)
  assert.match(club.text, /eliminated in round 4 of Club Finals \(attempt 3\)/)
})

test('a closed Club Finals attempt is told as its own storyline; the best finish stays on the club card', () => {
  const base = {
    source: 'club_finals' as const,
    trust: 'fact' as const,
    night: '2026-11-19',
    matchId: null,
    gameTitleId: 7,
    subjectPlayerIds: [],
    subjectClub: true,
    subjectReporter: null,
    summary: 'x',
    importance: 4 as const,
    expiresAt: null,
  }
  const best: MemoryEvent = {
    ...base,
    id: 50,
    dedupeKey: 'finals_eliminated:7:1',
    kind: 'club_finals_eliminated',
    occurredAt: new Date(NOW.getTime() - 16 * DAY),
    data: { round: 4, attempt: 1 },
  }
  const closedEv: MemoryEvent = {
    ...base,
    id: 51,
    dedupeKey: 'finals_closed:7:3',
    kind: 'club_finals_eliminated',
    occurredAt: new Date(NOW.getTime() - 10 * DAY),
    data: { round: 2, attempt: 3, outcome: 'closed' },
  }
  const closed = story({
    id: 3,
    dedupeKey: 'club_finals:7:3',
    kind: 'club_finals',
    status: 'resolved',
    subjectPlayerIds: [],
    subjectClub: true,
    ageOutAt: new Date(NOW.getTime() + 4 * DAY),
    data: { attempt: 3, round: 2, outcome: 'closed' },
  })
  const r = assembleMemory(
    args({
      writer: 'night',
      club: { seasonLabel: 'Season 1', storylines: [closed], events: [best, closedEv] },
      clubStorylines: [closed],
    }),
  )
  const club = r.cards.find((c) => c.playerId === null)
  assert.ok(club)
  assert.match(club.text, /eliminated in round 4 of Club Finals \(attempt 1\)/)
  assert.deepEqual(r.storylines, [
    { id: 3, text: 'Club Finals closed with the run in round 2 (attempt 3)' },
  ])
  assert.doesNotMatch(club.text, /still alive|on a Club Finals run/)
})

function fatNote(id: number, playerId: number): MemoryEvent {
  return {
    id,
    dedupeKey: `gm_note:${id}`,
    kind: 'gm_note',
    source: 'gm_note',
    trust: 'fact',
    occurredAt: new Date(NOW.getTime() - DAY),
    night: '2026-11-28',
    matchId: null,
    gameTitleId: 1,
    subjectPlayerIds: [playerId],
    subjectClub: false,
    subjectReporter: null,
    summary: `Note ${id} ${'n'.repeat(190)}`,
    data: { noteId: id, critical: false },
    importance: 3,
    expiresAt: new Date(NOW.getTime() + 10 * DAY),
  }
}
const FINALS_WON: MemoryEvent = {
  id: 900,
  dedupeKey: 'finals_won:1:1',
  kind: 'club_finals_won',
  source: 'club_finals',
  trust: 'fact',
  occurredAt: new Date(NOW.getTime() - DAY),
  night: '2026-11-28',
  matchId: null,
  gameTitleId: 1,
  subjectPlayerIds: [],
  subjectClub: true,
  subjectReporter: null,
  summary: 'won',
  data: { attempt: 1 },
  importance: 5,
  expiresAt: null,
}
function gmLine(id: number, importance: 1 | 2 | 3 | 4 | 5): MemoryStoryline {
  return story({
    id,
    kind: 'gm',
    dedupeKey: `gm:x:${id}`,
    subjectPlayerIds: [],
    subjectClub: true,
    importance,
    title: `Storyline ${id}`,
    angle: 'y'.repeat(150),
  })
}
function fatCard(id: number): CardInputs {
  return { ...cardIn(id), events: [fatNote(id * 10, id), fatNote(id * 10 + 1, id)] }
}

test('over the char cap: club card first, then the lowest storyline, then cards; whole lines only', () => {
  let clubOnlyDropped = false
  let storylineCut = false
  for (let n = 1; n <= 4; n++) {
    const r = assembleMemory(
      args({
        writer: 'game_post', // block cap 1800, 2 storylines
        club: { seasonLabel: 'Season 3', storylines: [], events: [FINALS_WON] },
        clubStorylines: [gmLine(1, 5), gmLine(2, 4)],
        playerCards: Array.from({ length: n }, (_, i) => fatCard(i + 1)),
        focusPlayerIds: [1, 2, 3, 4].slice(0, n),
      }),
    )
    assert.ok(r.chars <= 1800, `n=${n} chars=${r.chars}`)
    const cap = r.blocked.filter((b) => b.reason === 'cap').map((b) => b.storylineId)
    const hasClub = r.cards.some((c) => c.playerId === null)
    if (cap.length > 0) assert.equal(hasClub, false) // a storyline goes only after the club card
    if (!hasClub && r.storylines.length === 2) clubOnlyDropped = true
    if (cap.length > 0) {
      storylineCut = true
      assert.ok(cap.includes(2)) // the lower ranked one goes first
      if (cap.length === 1) assert.deepEqual(r.offeredStorylineIds, [1])
    }
    for (const c of r.cards) assert.ok(c.text.length <= 600)
    for (const sl of r.storylines) assert.ok(sl.text.endsWith('y')) // never half a line
  }
  assert.ok(clubOnlyDropped, 'some size drops only the club card')
  assert.ok(storylineCut, 'some size also cuts a storyline')
})

test('over the cap with only cards left: the first (partner) card stays, later cards go', () => {
  const r = assembleMemory(
    args({
      writer: 'game_post',
      playerCards: [1, 2, 3, 4].map((id) => fatCard(id)),
      focusPlayerIds: [1, 2, 3, 4],
    }),
  )
  assert.ok(r.chars <= 1800)
  assert.equal(r.cards[0]!.playerId, 1)
  assert.ok(r.cards.length < 4)
})

test('numbers equal the numbers of all text; an empty result is empty', () => {
  const s = story({ id: 1, kind: 'return', subjectPlayerIds: [1], data: { gapDays: 14 } })
  const r = assembleMemory(args({ writer: 'night', playerCards: [cardIn(1, {}, [s])] }))
  assert.ok(r.numbers.includes(14))
  assert.deepEqual(r.numbers, [...new Set(allText(r).match(/\d+/g)!.map(Number))])
  assert.equal(r.chars, allText(r).length)

  const empty = assembleMemory(
    args({ writer: 'night', playerCards: [], focusPlayerIds: [], sheetPlayerIds: new Set() }),
  )
  assert.deepEqual(empty, {
    cards: [],
    storylines: [],
    numbers: [],
    offeredStorylineIds: [],
    blocked: [],
    namedPlayers: [],
    claimLineCount: 0,
    banter: [],
    chatQuotes: [],
    chars: 0,
  })
})

test('pure: equal args give deep-equal output', () => {
  const s = story({ id: 1, subjectPlayerIds: [1] })
  const a = () => args({ writer: 'night', playerCards: [cardIn(1, {}, [s]), cardIn(2)] })
  assert.deepEqual(assembleMemory(a()), assembleMemory(a()))
})

// ---- GM text: names of "Leave me out" players (full name, gamertag, first word, nickname) ----

const OUT = cardIn(9, { name: 'Joey Flopfish', pressLevel: 'out' })
const GM_TEXT = (text: string): MemoryStoryline =>
  story({
    id: 20,
    kind: 'gm',
    subjectPlayerIds: [],
    subjectClub: true,
    title: text,
    angle: '',
  })

test('a GM storyline naming an out player by first name, gamertag or nickname is blocked as out', () => {
  const aliases = new Map([[9, ['xX_Flop_Xx', 'big j']]])
  for (const text of [
    'Joey is away until mid-December',
    'JOEY IR',
    'Joey: Flopfish is on the shelf',
    'xx_flop_xx is gone',
    'ask about Big J soon',
  ]) {
    const r = assembleMemory(
      args({
        writer: 'night',
        playerCards: [cardIn(1), OUT],
        sheetPlayerIds: new Set([1]),
        focusPlayerIds: [1],
        clubStorylines: [GM_TEXT(text)],
        nameAliases: aliases,
      }),
    )
    assert.deepEqual(r.offeredStorylineIds, [], text)
    assert.deepEqual(r.blocked, [{ storylineId: 20, reason: 'out' }], text)
  }
})

test('a first name matches whole words only; a nickname only when the alias is known', () => {
  const r = assembleMemory(
    args({
      writer: 'night',
      playerCards: [cardIn(1), OUT],
      sheetPlayerIds: new Set([1]),
      focusPlayerIds: [1],
      clubStorylines: [GM_TEXT('Joeys fans are loud and the big jump pays')],
      nameAliases: new Map([[9, ['big j']]]),
    }),
  )
  assert.deepEqual(r.offeredStorylineIds, [20])
})

test('a GM storyline naming an ABSENT (not out) member passes and the name is listed for the fact check', () => {
  const absent = cardIn(9, { name: 'Joey Flopfish' })
  for (const writer of ['night', 'scrum'] as const) {
    const r = assembleMemory(
      args({
        writer,
        playerCards: [cardIn(1), absent],
        sheetPlayerIds: new Set([1]),
        focusPlayerIds: [1],
        conversationPlayerId: writer === 'scrum' ? 1 : null,
        clubStorylines: [GM_TEXT('Joey IR: Joey is away until mid-December')],
      }),
    )
    assert.deepEqual(r.offeredStorylineIds, [20], writer)
    assert.ok((r.namedPlayers ?? []).includes('Joey Flopfish'), writer)
  }
})

test('a GM note on a card that names an out player by first name is cut from the card', () => {
  const note: MemoryEvent = {
    id: 3,
    dedupeKey: 'gm_note:3',
    kind: 'gm_note',
    source: 'gm_note',
    trust: 'fact',
    occurredAt: new Date(NOW.getTime() - DAY),
    night: '2026-11-28',
    matchId: null,
    gameTitleId: 1,
    subjectPlayerIds: [1],
    subjectClub: false,
    subjectReporter: null,
    summary: 'Back Joey up this week',
    data: { noteId: 3 },
    importance: 3,
    expiresAt: new Date(NOW.getTime() + 10 * DAY),
  }
  const card = { ...cardIn(1), events: [note] }
  const r = assembleMemory(
    args({
      writer: 'game_post',
      playerCards: [card, OUT],
      sheetPlayerIds: new Set([1]),
      focusPlayerIds: [1],
    }),
  )
  assert.ok(!allText(r).includes('Joey'))
})

// ---- claims (memory step 2, C6) ----

const POS_EVIDENCE = { kind: 'position', claimed: 'D', played: ['F', 'F'] }

function claimStory(over: Partial<MemoryStoryline>): MemoryStoryline {
  return story({
    id: 30,
    dedupeKey: 'claim_contradicted:claim:scrum:41:0',
    kind: 'claim_contradicted',
    importance: 3,
    data: {
      statement: 'he plays defence now',
      claimKey: 'claim:scrum:41:0',
      evidence: POS_EVIDENCE,
    },
    ...over,
  })
}

function claimEvent(over: Partial<MemoryEvent>): MemoryEvent {
  return {
    id: 90,
    dedupeKey: 'claim:scrum:50:0',
    kind: 'claim',
    source: 'press_answer',
    trust: 'claim',
    occurredAt: new Date(NOW.getTime() - 2 * DAY),
    night: '2026-11-27',
    matchId: null,
    gameTitleId: 1,
    subjectPlayerIds: [1],
    subjectClub: false,
    subjectReporter: null,
    summary: 'Player A says he has been on IR',
    data: { statement: 'he has been on IR' },
    importance: 2,
    expiresAt: new Date(NOW.getTime() + 20 * DAY),
    ...over,
  }
}

test('claim_contradicted about an absent member: blocked for a game post, not offered to a scrum with another player, offered to his interview', () => {
  const s = claimStory({ subjectPlayerIds: [9] })
  const cards = [cardIn(1), cardIn(9, {}, [s])]
  const post = assembleMemory(
    args({
      writer: 'game_post',
      playerCards: cards,
      focusPlayerIds: [1],
      sheetPlayerIds: new Set([1]),
      clubStorylines: [s],
    }),
  )
  assert.deepEqual(post.blocked, [{ storylineId: 30, reason: 'absent_member' }])
  assert.equal(post.claimLineCount, 0)
  assert.ok(!allText(post).includes('Player Z'))

  const scrum = assembleMemory(
    args({
      writer: 'scrum',
      playerCards: cards,
      focusPlayerIds: [1],
      sheetPlayerIds: new Set([1]),
      conversationPlayerId: 1,
      clubStorylines: [s],
    }),
  )
  assert.deepEqual(scrum.offeredStorylineIds, [])
  assert.ok(!allText(scrum).includes('Player Z'))

  const own = assembleMemory(
    args({
      writer: 'interview',
      playerCards: cards,
      focusPlayerIds: [9],
      sheetPlayerIds: new Set(),
      conversationPlayerId: 9,
    }),
  )
  assert.deepEqual(own.offeredStorylineIds, [30])
  assert.equal(
    own.storylines[0]!.text,
    'Player Z says he plays defence now, but his last 2 games were at forward',
  )
})

test('claim_contradicted: a "go easy" subject and a "leave me out" subject are blocked', () => {
  const easy = assembleMemory(
    args({
      writer: 'game_post',
      playerCards: [cardIn(1, { pressLevel: 'easy' }, [claimStory({ subjectPlayerIds: [1] })])],
      focusPlayerIds: [1],
      sheetPlayerIds: new Set([1]),
    }),
  )
  assert.deepEqual(easy.offeredStorylineIds, [])
  assert.deepEqual(easy.blocked, [{ storylineId: 30, reason: 'out' }])
  assert.equal(easy.claimLineCount, 0)

  const out = assembleMemory(
    args({
      writer: 'game_post',
      playerCards: [
        cardIn(1),
        cardIn(9, { pressLevel: 'out' }, [claimStory({ subjectPlayerIds: [9] })]),
      ],
      focusPlayerIds: [1],
      sheetPlayerIds: new Set([1]),
      clubStorylines: [claimStory({ subjectPlayerIds: [9] })],
    }),
  )
  assert.deepEqual(out.offeredStorylineIds, [])
  assert.deepEqual(out.blocked, [{ storylineId: 30, reason: 'out' }])
  assert.ok(!allText(out).includes('Player Z'))
})

test('a claim event on an in-scene card prints once as "<Name> says ..."', () => {
  const card = { ...cardIn(1), events: [claimEvent({})] }
  const r = assembleMemory(args({ writer: 'game_post', playerCards: [card], focusPlayerIds: [1] }))
  const text = allText(r)
  assert.equal(text.split('Player A says he has been on IR').length - 1, 1)
  assert.equal(r.claimLineCount, 1)
})

test('a claim event of a member who is not in the scene reaches no other writer', () => {
  const card = { ...cardIn(9), events: [claimEvent({ subjectPlayerIds: [9] })] }
  for (const writer of ['game_post', 'night', 'scrum'] as const) {
    const r = assembleMemory(
      args({
        writer,
        playerCards: [cardIn(1), card],
        focusPlayerIds: writer === 'scrum' ? [1] : [1, 9],
        sheetPlayerIds: new Set([1]),
        conversationPlayerId: writer === 'scrum' ? 1 : null,
      }),
    )
    // even when he sits in the focus list, his claim line is not printed
    assert.ok(!allText(r).includes('says he has been on IR'), writer)
    assert.equal(r.claimLineCount, 0, writer)
  }
})

test('a gm_admin_event line that names an out player is dropped; one that does not stays', () => {
  const gmEvent = (id: number, summary: string): MemoryEvent =>
    claimEvent({
      id,
      dedupeKey: `gm_admin_event:${id}`,
      kind: 'gm_admin_event',
      source: 'gm_admin',
      trust: 'fact',
      importance: 3,
      summary,
      data: {},
    })
  const card = {
    ...cardIn(1),
    events: [gmEvent(91, 'Player A beat Joey in a bet'), gmEvent(92, 'Player A won the bet')],
  }
  const r = assembleMemory(
    args({
      writer: 'game_post',
      playerCards: [card, OUT],
      focusPlayerIds: [1],
      sheetPlayerIds: new Set([1]),
    }),
  )
  assert.ok(!allText(r).includes('Joey'))
  assert.match(allText(r), /Player A won the bet/)
  assert.equal(r.claimLineCount, 0)
})

test('claimLineCount counts says-lines and printed contradicted storylines only', () => {
  const says = claimEvent({})
  const confirmed = claimEvent({
    id: 93,
    dedupeKey: 'claim:scrum:51:0',
    trust: 'confirmed',
    data: { statement: 'his deal is up' },
    occurredAt: new Date(NOW.getTime() - 1 * DAY),
  })
  const contra = claimStory({ subjectPlayerIds: [1] })
  const withClaims = assembleMemory(
    args({
      writer: 'game_post',
      playerCards: [{ ...cardIn(1, {}, [contra]), events: [says] }],
      focusPlayerIds: [1],
    }),
  )
  assert.equal(withClaims.claimLineCount, 2)
  assert.match(allText(withClaims), /Player A says he has been on IR/)
  assert.match(allText(withClaims), /Player A says he plays defence now, but his last 2 games/)

  // a confirmed claim is plain and not a claim line
  const plain = assembleMemory(
    args({
      writer: 'game_post',
      playerCards: [{ ...cardIn(1), events: [confirmed] }],
      focusPlayerIds: [1],
    }),
  )
  assert.match(allText(plain), /Player A's deal is up/)
  assert.equal(plain.claimLineCount, 0)

  const none = assembleMemory(args({ writer: 'game_post' }))
  assert.equal(none.claimLineCount, 0)
})

// ── story editor (0099): destination, lore, banter, chat quotes ───────────────

test('destinationOfWriter: site articles, game posts and interviews are site; scrums and replies Discord', () => {
  assert.equal(destinationOfWriter('game_article'), 'site')
  assert.equal(destinationOfWriter('night'), 'site')
  assert.equal(destinationOfWriter('week'), 'site')
  // game posts are also shown on the site (/news, The Wire)
  assert.equal(destinationOfWriter('game_post'), 'site')
  // the interview article on the site prints the questions as written
  assert.equal(destinationOfWriter('interview'), 'site')
  for (const w of ['scrum', 'reply'] as const) {
    assert.equal(destinationOfWriter(w), 'discord', w)
  }
})

function chatEv(over: Partial<MemoryEvent>): MemoryEvent {
  return {
    id: 1,
    dedupeKey: 'story:m:1:banter',
    kind: 'chat_banter',
    source: 'chel_chat',
    trust: 'banter',
    occurredAt: new Date(NOW.getTime() - 60 * 60 * 1000),
    night: '2026-11-29',
    matchId: null,
    gameTitleId: null,
    subjectPlayerIds: [1],
    subjectClub: false,
    subjectReporter: null,
    summary: 'banter',
    data: {},
    importance: 1,
    expiresAt: new Date(NOW.getTime() + DAY),
    ...over,
  }
}

test('site writers get no banter and no chat quote', () => {
  const claim = chatEv({
    id: 10,
    dedupeKey: 'story:m10:1:claim',
    kind: 'claim',
    trust: 'claim',
    importance: 2,
    summary: 'Player A says he will kick the shit out of the Leafs',
    data: {
      statement: 'he will kick the shit out of the Leafs',
      sourceKind: 'chat',
      check: { kind: 'none' },
    },
  })
  const banter = [
    chatEv({
      id: 11,
      summary: 'Player A calls the bus a damn joke, 40 times',
      night: '2026-11-29',
    }),
    chatEv({
      id: 12,
      summary: 'Chat says Player A skates like a fridge',
      night: '2026-11-28',
      occurredAt: new Date(NOW.getTime() - DAY),
    }),
    chatEv({
      id: 13,
      summary: 'Older mood line one',
      night: '2026-11-28',
      occurredAt: new Date(NOW.getTime() - DAY - 60 * 60 * 1000),
    }),
    chatEv({
      id: 14,
      summary: 'Three nights ago mood',
      night: '2026-11-26',
      occurredAt: new Date(NOW.getTime() - 3 * DAY),
    }),
    // newer than every line in the window, but stored for a night 3 nights ago: the night filter
    chatEv({
      id: 15,
      summary: 'Out of window mood',
      night: '2026-11-26',
      occurredAt: new Date(NOW.getTime() - 5 * 60 * 1000),
    }),
    // tonight and the newest of all, but expired: the expiry filter
    chatEv({
      id: 16,
      summary: 'Expired mood',
      night: '2026-11-29',
      occurredAt: new Date(NOW.getTime() - 60 * 1000),
      expiresAt: new Date(NOW.getTime() - 1000),
    }),
  ]
  const card = (): CardInputs => ({ ...cardIn(1), events: [claim, ...banter] })

  // site: neither the banter nor the chat claim, no chat quotes
  for (const writer of ['game_post', 'game_article', 'night', 'week', 'interview'] as const) {
    const r = assembleMemory(
      args({ writer, playerCards: [card()], focusPlayerIds: [1], conversationPlayerId: 1 }),
    )
    const text = allText(r)
    assert.ok(text.length > 0, writer) // the card is there, only the chat lines are not
    assert.ok(!/shit|damn|fridge|mood/i.test(text), `${writer}: ${text}`)
    assert.ok(!/says/.test(text), writer)
    assert.deepEqual(r.banter ?? [], [], writer)
    assert.deepEqual(r.chatQuotes, [], writer)
    assert.equal(r.claimLineCount, 0, writer)
  }
  // the destination decides, not the writer
  const forced = assembleMemory(
    args({
      writer: 'reply',
      destination: 'site',
      conversationPlayerId: 1,
      focusPlayerIds: [1],
      playerCards: [card()],
    }),
  )
  assert.ok(!/shit|damn|fridge/i.test(allText(forced)))
  assert.deepEqual(forced.chatQuotes, [])

  // Discord: the claim as "he says", banter as mood: at most 2 lines, last 2 nights only
  const r = assembleMemory(
    args({
      writer: 'reply',
      conversationPlayerId: 1,
      focusPlayerIds: [1],
      sheetPlayerIds: new Set(),
      playerCards: [card()],
    }),
  )
  assert.match(r.cards[0]!.text, /Player A says he will kick the shit out of the Leafs/)
  assert.deepEqual(r.banter, [
    'Chat mood (banter, not fact): Player A calls the bus a damn joke, 40 times',
    'Chat mood (banter, not fact): Chat says Player A skates like a fridge',
  ])
  assert.ok(
    !/Older mood|Three nights|Out of window|Expired/.test(
      [allText(r), ...(r.banter ?? [])].join('\n'),
    ),
  )
  assert.deepEqual(r.chatQuotes, [
    'Player A says he will kick the shit out of the Leafs',
    'Player A calls the bus a damn joke, 40 times',
    'Chat says Player A skates like a fridge',
  ])
  assert.equal(r.claimLineCount, 1)
  // banter is mood: its numbers are no fact-check material
  assert.ok(!r.numbers.includes(40))
})

test('banter never names an out, easy or absent player', () => {
  const about = (id: number, ids: number[], summary: string): MemoryEvent =>
    chatEv({ id, subjectPlayerIds: ids, summary })
  const cards = [
    {
      ...cardIn(1, { name: 'Arnie Stick' }),
      events: [
        about(24, [1], 'Arnie says Zed is slow'), // names an absent member in the text
        about(23, [1], 'Arnie says Yorick is soft'), // names an "out" player in the text
        about(22, [1, 9], 'Arnie and Zed trade jabs'), // Zed is not in the scene
        about(21, [1], 'Arnie and the bus again'),
      ],
    },
    cardIn(9, { name: 'Zed Beev' }),
    cardIn(8, { name: 'Yorick Out', pressLevel: 'out' }),
  ]
  const r = assembleMemory(
    args({
      writer: 'scrum',
      conversationPlayerId: 1,
      focusPlayerIds: [1],
      sheetPlayerIds: new Set([1]),
      playerCards: cards,
    }),
  )
  assert.deepEqual(r.banter, ['Chat mood (banter, not fact): Arnie and the bus again'])
  const easy = assembleMemory(
    args({
      writer: 'scrum',
      conversationPlayerId: 1,
      focusPlayerIds: [1],
      sheetPlayerIds: new Set([1]),
      playerCards: [{ ...cardIn(1, { pressLevel: 'easy' }), events: [about(21, [1], 'x')] }],
    }),
  )
  assert.deepEqual(easy.banter ?? [], [])
})

test('lore, new-member and conflict storylines reach site writers, also about a member not on the sheet', () => {
  const lore = story({
    id: 31,
    dedupeKey: 'lore:story:m1:9:suspended',
    kind: 'lore',
    importance: 4,
    subjectPlayerIds: [9],
    title: 'Ray suspended Player Z',
    data: { status: 'suspended', summary: 'Ray suspended Player Z for one game', critical: true },
  })
  const joined = story({
    id: 32,
    dedupeKey: 'new_member:nhl27:9',
    kind: 'new_member',
    importance: 4,
    subjectPlayerIds: [9],
    data: { titleSlug: 'nhl27', name: 'Player Z', night: '2026-11-27' },
  })
  const cards = [cardIn(1), cardIn(9, {}, [lore, joined])]
  const r = assembleMemory(
    args({
      writer: 'night',
      playerCards: cards,
      focusPlayerIds: [1],
      sheetPlayerIds: new Set([1]),
    }),
  )
  assert.deepEqual(r.offeredStorylineIds.sort(), [31, 32])
  assert.match(allText(r), /In the club's story: Ray suspended Player Z for one game/)
  // a "Go easy" subject: the critical lore line stays out, the new-member line stays
  const easyCards = [cardIn(1), cardIn(9, { pressLevel: 'easy' }, [lore, joined])]
  const e = assembleMemory(
    args({
      writer: 'night',
      playerCards: easyCards,
      focusPlayerIds: [1],
      sheetPlayerIds: new Set([1]),
    }),
  )
  assert.deepEqual(e.offeredStorylineIds, [32])
  // a lore text that names an "out" player stays out
  const named = story({
    ...lore,
    id: 33,
    subjectPlayerIds: [],
    subjectClub: true,
    title: 'Ray thanked Yorick',
    data: { status: 'other', summary: 'Ray thanked Yorick' },
  })
  const o = assembleMemory(
    args({
      writer: 'night',
      playerCards: [cardIn(1), cardIn(8, { name: 'Yorick Out', pressLevel: 'out' })],
      clubStorylines: [named],
      focusPlayerIds: [1],
      sheetPlayerIds: new Set([1]),
    }),
  )
  assert.deepEqual(o.offeredStorylineIds, [])
  assert.deepEqual(o.blocked, [{ storylineId: 33, reason: 'out' }])
})
