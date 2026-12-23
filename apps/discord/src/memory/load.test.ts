import test from 'node:test'
import assert from 'node:assert/strict'
import type { CardInputs, MemoryEvent, MemoryStoryline, NewsFacts } from '@eanhl/db/news'
import { EMPTY_ALREADY } from './format.ts'
import {
  focusPlayersOf,
  guardPlayersLoader,
  loadMemoryForWriter,
  noteMemoryOffers,
  type GuardPlayer,
  type MemoryLoadDeps,
} from './load.ts'
import { oct12Facts } from '../news/test-fixtures.ts'

const NOW = new Date('2026-11-29T19:00:00Z')
const DAY = 24 * 3600 * 1000

function sheet(topSubjects: (string | null)[]): NewsFacts {
  const f = oct12Facts('game')
  return {
    ...f,
    topFacts: topSubjects.map((subject, i) => ({
      id: `f${String(i)}`,
      text: 'x',
      weight: 10 - i,
      subject,
    })),
  }
}

function story(over: Partial<MemoryStoryline>): MemoryStoryline {
  return {
    id: 1,
    dedupeKey: 's:1',
    kind: 'contract_year',
    status: 'building',
    title: 't',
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

function card(id: number, name: string, over: Partial<CardInputs['player']> = {}): CardInputs {
  return {
    player: {
      playerId: id,
      name,
      pressLevel: 'full',
      position: 'F',
      role: null,
      deal: { typeText: 'One-way', capText: '$1M', seasonsLeft: 1, state: 'contract-year' },
      lastGame: null,
      ...over,
    },
    events: [],
    storylines: [],
    relationships: [],
  }
}

interface Calls {
  names: string[]
  offers: unknown[][]
  logs: string[]
}
function deps(over: Partial<MemoryLoadDeps> = {}): { d: MemoryLoadDeps; c: Calls } {
  const c: Calls = { names: [], offers: [], logs: [] }
  const note =
    <T>(name: string, v: T) =>
    (): Promise<T> => {
      c.names.push(name)
      return Promise.resolve(v)
    }
  const d: MemoryLoadDeps = {
    getMemoryToWriters: note('switch', true),
    loadCardInputs: (ids) => {
      c.names.push('cards')
      return Promise.resolve(
        [card(1, 'Skater A'), card(2, 'Skater B'), card(3, 'Goalie G'), card(9, 'Player Z')].filter(
          (x) => ids.includes(x.player.playerId),
        ),
      )
    },
    loadClubCardInputs: note('club', { seasonLabel: null, storylines: [], events: [] }),
    listMemoryStorylines: note('stories', [] as MemoryStoryline[]),
    storylineCoverage: note('coverage', new Map<number, number>()),
    recordStorylineOffers: (rows) => {
      c.offers.push(rows)
      return Promise.resolve()
    },
    log: (m) => c.logs.push(m),
    ...over,
  }
  return { d, c }
}

const base = (facts: NewsFacts) => ({
  writer: 'game_post' as const,
  now: NOW,
  reporter: 'barlow' as const,
  facts,
  conversationPlayerId: null,
  already: EMPTY_ALREADY,
})

void test('focusPlayersOf: maps subjects to sheet ids, skips strangers, keeps rank order, caps', () => {
  const f = sheet(['Goalie G', null, 'Nobody Here', 'skater a', 'Goalie G', 'Skater B'])
  assert.deepEqual(focusPlayersOf(f, 10), [3, 1, 2])
  assert.deepEqual(focusPlayersOf(f, 2), [3, 1])
  assert.deepEqual(focusPlayersOf(sheet([]), 4), [])
})

void test('switch OFF: null and no other dep is called', async () => {
  const { d, c } = deps({
    getMemoryToWriters: () => {
      return Promise.resolve(false)
    },
  })
  const r = await loadMemoryForWriter(d, base(sheet(['Skater A'])))
  assert.equal(r, null)
  assert.deepEqual(c.names, [])
  assert.deepEqual(c.logs, [])
})

void test('switch read throws: null, logged, no exception', async () => {
  const { d, c } = deps({ getMemoryToWriters: () => Promise.reject(new Error('no table')) })
  assert.equal(await loadMemoryForWriter(d, base(sheet(['Skater A']))), null)
  assert.equal(c.logs.length, 1)
  assert.match(c.logs[0]!, /no table/)
})

void test('loadCardInputs throws: null, logged, no exception', async () => {
  const { d, c } = deps({ loadCardInputs: () => Promise.reject(new Error('db down')) })
  assert.equal(await loadMemoryForWriter(d, base(sheet(['Skater A']))), null)
  assert.match(c.logs.join('\n'), /db down/)
})

void test('any other failed read gives null: coverage, storylines, club, guard', async () => {
  for (const over of [
    { storylineCoverage: () => Promise.reject(new Error('x')) },
    { listMemoryStorylines: () => Promise.reject(new Error('x')) },
    { loadClubCardInputs: () => Promise.reject(new Error('x')) },
    { loadGuardPlayers: () => Promise.reject(new Error('x')) },
  ] as Partial<MemoryLoadDeps>[]) {
    const { d } = deps(over)
    assert.equal(await loadMemoryForWriter(d, base(sheet(['Skater A']))), null)
  }
})

void test('nothing to say: null', async () => {
  const { d } = deps({
    loadCardInputs: () => Promise.resolve([card(1, 'Skater A', { deal: null })]),
  })
  assert.equal(await loadMemoryForWriter(d, base(sheet(['Skater A']))), null)
})

void test('a focus player with a deal gets a card; the sheet already giving a deal omits it', async () => {
  const { d } = deps()
  const mem = await loadMemoryForWriter(d, base(sheet(['Skater A'])))
  assert.ok(mem)
  assert.equal(mem.cards.length, 1)
  assert.match(mem.cards[0]!.text, /Skater A/)

  // fixtures: the sheet's player lines carry `contract: null`, so mark one as already given
  const f = sheet(['Skater A'])
  const given = await loadMemoryForWriter(d, {
    ...base(f),
    already: { ...EMPTY_ALREADY, contractPlayerIds: new Set([1]) },
  })
  assert.equal(given, null, 'only the deal line was left, and the sheet already has it')
  assert.match(mem.cards[0]!.text, /deal/i)
})

void test('the loader fills returnPlayerIds and contractPlayerIds from the sheet lines', async () => {
  const f = sheet(['Skater A', 'Skater B'])
  const g = f.games[0]!
  const withLines: NewsFacts = {
    ...f,
    games: [
      {
        ...g,
        players: g.players.map((p) =>
          p.playerId === 1
            ? {
                ...p,
                returnAfterDays: 40,
                contract: {
                  type: 'one-way',
                  capText: '$1M',
                  status: 'contract year',
                  seasonsLeft: 1,
                } as unknown as NonNullable<typeof p.contract>,
              }
            : p,
        ),
      },
    ],
  }
  const stories = [
    story({
      id: 4,
      kind: 'return',
      subjectPlayerIds: [1],
      data: { gapDays: 40 },
    }),
  ]
  const { d } = deps({ listMemoryStorylines: () => Promise.resolve(stories) })
  const mem = await loadMemoryForWriter(d, base(withLines))
  // the return storyline is a duplicate of the sheet's returnAfterDays line
  assert.ok(mem)
  assert.ok(!mem.offeredStorylineIds.includes(4))
  assert.deepEqual(
    mem.blocked.filter((b) => b.storylineId === 4),
    [{ storylineId: 4, reason: 'duplicate' }],
  )
  // Skater A's deal line is also left out (the sheet has it); Skater B's stays
  assert.ok(!mem.cards.some((c) => c.playerId === 1))
  assert.ok(mem.cards.some((c) => c.playerId === 2))
})

void test('a GM storyline naming an absent member passes and names him; an out member (even by first name or nickname) is blocked', async () => {
  const gm = (id: number, title: string) =>
    story({ id, kind: 'gm', subjectPlayerIds: [], subjectClub: true, title, angle: '' })
  const guards: GuardPlayer[] = [
    { playerId: 50, name: 'Joey Flopfish', pressLevel: 'full' },
    { playerId: 51, name: 'Hank Hidden', pressLevel: 'out', aliases: ['xhank', 'the wall'] },
  ]
  const f = sheet(['Skater A'])
  const withGuard = (list: MemoryStoryline[]) =>
    deps({
      listMemoryStorylines: () => Promise.resolve(list),
      loadGuardPlayers: () => Promise.resolve(guards),
    })

  const away = await loadMemoryForWriter(
    withGuard([gm(8, 'Joey IR: Joey is away until mid-December')]).d,
    base(f),
  )
  assert.ok(away?.offeredStorylineIds.includes(8))
  assert.ok(away?.namedPlayers?.includes('Joey Flopfish'))

  for (const [id, title] of [
    [9, 'Hank is the problem'],
    [10, 'Trade talk about the Wall'],
    [11, 'XHANK to the bench'],
  ] as const) {
    const m = await loadMemoryForWriter(withGuard([gm(id, title)]).d, base(f))
    assert.ok(!m?.offeredStorylineIds.includes(id), title)
    assert.deepEqual(m?.blocked.filter((b) => b.storylineId === id) ?? [], [
      { storylineId: id, reason: 'out' },
    ])
  }
})

void test('a GM storyline naming a forbidden ("Leave me out") name is blocked as out', async () => {
  const gm = story({
    id: 9,
    kind: 'gm',
    subjectPlayerIds: [],
    subjectClub: true,
    title: 'Hidden Hank is the problem',
  })
  const { d } = deps({ listMemoryStorylines: () => Promise.resolve([gm]) })
  const mem = await loadMemoryForWriter(d, {
    ...base(sheet(['Skater A'])),
    forbiddenNames: ['Hidden Hank'],
  })
  assert.ok(!mem?.offeredStorylineIds.includes(9))
  assert.deepEqual(
    mem?.blocked.filter((b) => b.storylineId === 9),
    [{ storylineId: 9, reason: 'out' }],
  )
})

void test('an interview asker: the conversation partner card, even when not on the sheet', async () => {
  const absence = story({
    id: 5,
    kind: 'absence',
    subjectPlayerIds: [9],
    data: { lastNight: '2026-11-10' },
  })
  const { d } = deps({ listMemoryStorylines: () => Promise.resolve([absence]) })
  const mem = await loadMemoryForWriter(d, {
    ...base(sheet([])),
    writer: 'interview',
    conversationPlayerId: 9,
  })
  assert.ok(mem)
  assert.ok(mem.cards.some((c) => c.playerId === 9))
})

void test('guardPlayersLoader joins members, names and press levels', async () => {
  const load = guardPlayersLoader({
    getClubMemberIds: () => Promise.resolve([1, 2, 3]),
    loadDisplayNames: () =>
      Promise.resolve(
        new Map([
          [1, 'A'],
          [2, 'B'],
        ]),
      ),
    loadPressLevels: () =>
      Promise.resolve(
        new Map([
          [1, 'out' as const],
          [2, 'full' as const],
        ]),
      ),
  })
  assert.deepEqual(await load(), [
    { playerId: 1, name: 'A', pressLevel: 'out' },
    { playerId: 2, name: 'B', pressLevel: 'full' },
  ])
})

void test('guardPlayersLoader adds gamertag and nicknames when the read is given', async () => {
  const load = guardPlayersLoader({
    getClubMemberIds: () => Promise.resolve([1, 2]),
    loadDisplayNames: () =>
      Promise.resolve(
        new Map([
          [1, 'A'],
          [2, 'B'],
        ]),
      ),
    loadPressLevels: () => Promise.resolve(new Map()),
    loadNameAliases: () => Promise.resolve(new Map([[1, ['tagA', 'ay']]])),
  })
  assert.deepEqual(await load(), [
    { playerId: 1, name: 'A', pressLevel: 'full', aliases: ['tagA', 'ay'] },
    { playerId: 2, name: 'B', pressLevel: 'full' },
  ])
})

void test('noteMemoryOffers records the offered ids, and swallows a failing write', async () => {
  const mem = {
    cards: [],
    storylines: [{ id: 3, text: 'x' }],
    numbers: [],
    offeredStorylineIds: [3, 4],
    blocked: [],
    chars: 1,
    claimLineCount: 0,
  }
  const { d, c } = deps()
  await noteMemoryOffers(d, mem, 'night', true, NOW)
  assert.deepEqual(c.offers[0], [
    { storylineId: 3, writer: 'night', isTest: true, at: NOW },
    { storylineId: 4, writer: 'night', isTest: true, at: NOW },
  ])
  await noteMemoryOffers(d, null, 'night', false, NOW)
  assert.equal(c.offers.length, 1)

  const bad = deps({ recordStorylineOffers: () => Promise.reject(new Error('insert failed')) })
  await noteMemoryOffers(bad.d, mem, 'night', false, NOW)
  assert.match(bad.c.logs.join('\n'), /insert failed/)
})

// ── Bot memory step 2 (C11): the claim switch filter ───────────────────────────────────────────────

function claimEv(over: Partial<MemoryEvent> = {}): MemoryEvent {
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
    summary: 'Skater A says he has been on IR',
    data: { statement: 'he has been on IR' },
    importance: 2,
    expiresAt: new Date(NOW.getTime() + 20 * DAY),
    ...over,
  }
}

function claimStoryline(): MemoryStoryline {
  return story({
    id: 30,
    dedupeKey: 'claim_contradicted:claim:scrum:41:0',
    kind: 'claim_contradicted',
    importance: 3,
    data: {
      statement: 'he plays defence now',
      claimKey: 'claim:scrum:41:0',
      evidence: { kind: 'position', claimed: 'D', played: ['F', 'F'] },
    },
  })
}

type ClaimSwitches = { extract: boolean; toWriters: boolean }

/** A loader whose store hands back one claim event, one contradicted claim event and one claim storyline. */
function claimDeps(getClaimSwitches?: () => Promise<ClaimSwitches>): {
  d: MemoryLoadDeps
  c: Calls
} {
  const { d, c } = deps({
    loadCardInputs: (ids) =>
      Promise.resolve(
        [card(1, 'Skater A', { deal: null })]
          .filter((x) => ids.includes(x.player.playerId))
          .map((x) => ({
            ...x,
            events: [claimEv(), claimEv({ id: 92, dedupeKey: 'claim:x', trust: 'contradicted' })],
            storylines: [claimStoryline()],
          })),
      ),
    listMemoryStorylines: () => Promise.resolve([claimStoryline()]),
    ...(getClaimSwitches === undefined ? {} : { getClaimSwitches }),
  })
  return { d, c }
}

const allCardText = (m: { cards: { text: string }[]; storylines: { text: string }[] }): string =>
  [...m.cards.map((x) => x.text), ...m.storylines.map((x) => x.text)].join('\n')

void test('claim switch missing: no claim line and no claim_contradicted storyline reaches the writer', async () => {
  const { d } = claimDeps()
  const mem = await loadMemoryForWriter(d, base(sheet(['Skater A'])))
  const text = mem === null ? '' : allCardText(mem)
  assert.ok(!text.includes('says'))
  assert.equal(mem?.claimLineCount ?? 0, 0)
})

void test('claim switch OFF or only extract ON: claim lines stay out', async () => {
  for (const sw of [
    { extract: false, toWriters: false },
    { extract: true, toWriters: false },
  ]) {
    const { d } = claimDeps(() => Promise.resolve(sw))
    const mem = await loadMemoryForWriter(d, base(sheet(['Skater A'])))
    const text = mem === null ? '' : allCardText(mem)
    assert.ok(!text.includes('says'), JSON.stringify(sw))
    assert.equal(mem?.claimLineCount ?? 0, 0)
  }
})

void test('claim switch read throws or returns junk: fails closed, memory still loads, logged once', async () => {
  const boom = claimDeps(() => Promise.reject(new Error('no column')))
  const mem = await loadMemoryForWriter(boom.d, base(sheet(['Skater A'])))
  assert.ok(mem === null || !allCardText(mem).includes('says'))
  assert.equal(boom.c.logs.filter((l) => /no column/.test(l)).length, 1)

  const junk = claimDeps((() => Promise.resolve({ toWriters: 'yes' })) as never)
  const m2 = await loadMemoryForWriter(junk.d, base(sheet(['Skater A'])))
  assert.ok(m2 === null || !allCardText(m2).includes('says'))

  const none = claimDeps((() => Promise.resolve(undefined)) as never)
  const m3 = await loadMemoryForWriter(none.d, base(sheet(['Skater A'])))
  assert.ok(m3 === null || !allCardText(m3).includes('says'))
})

void test('claim switch ON: the claim line and the contradicted storyline reach the writer', async () => {
  const { d } = claimDeps(() => Promise.resolve({ extract: false, toWriters: true }))
  const mem = await loadMemoryForWriter(d, base(sheet(['Skater A'])))
  assert.ok(mem)
  const text = allCardText(mem)
  assert.match(text, /Skater A says he has been on IR/)
  assert.match(text, /Skater A says he plays defence now, but/)
  assert.ok(mem.claimLineCount >= 2)
})

void test('claim switch OFF: a confirmed claim stays, in the card and the club events', async () => {
  const confirmed = claimEv({
    id: 93,
    dedupeKey: 'claim:scrum:51:0',
    trust: 'confirmed',
    data: { statement: 'his deal is up' },
    summary: 'Skater A: deal is up',
  })
  const { d } = deps({
    loadCardInputs: (ids) =>
      Promise.resolve(
        [card(1, 'Skater A', { deal: null })]
          .filter((x) => ids.includes(x.player.playerId))
          .map((x) => ({ ...x, events: [claimEv(), confirmed] })),
      ),
    getClaimSwitches: () => Promise.resolve({ extract: true, toWriters: false }),
  })
  const mem = await loadMemoryForWriter(d, base(sheet(['Skater A'])))
  assert.ok(mem)
  const text = allCardText(mem)
  assert.match(text, /Skater A's deal is up/)
  assert.ok(!text.includes('says he has been on IR'))
  assert.equal(mem.claimLineCount, 0)
})

void test('claim switch OFF: a claim event and a claim storyline on the club side are removed too', async () => {
  const { d } = deps({
    loadClubCardInputs: () =>
      Promise.resolve({
        seasonLabel: null,
        storylines: [claimStoryline()],
        events: [claimEv({ subjectPlayerIds: [], subjectClub: true })],
      }),
    getClaimSwitches: () => Promise.resolve({ extract: true, toWriters: false }),
  })
  const mem = await loadMemoryForWriter(d, base(sheet(['Skater A'])))
  assert.ok(mem === null || !allCardText(mem).includes('says'))
})

void test('master switch OFF: the claim switch is never read', async () => {
  let read = 0
  const { d } = deps({
    getMemoryToWriters: () => Promise.resolve(false),
    getClaimSwitches: () => {
      read += 1
      return Promise.resolve({ extract: true, toWriters: true })
    },
  })
  assert.equal(await loadMemoryForWriter(d, base(sheet(['Skater A']))), null)
  assert.equal(read, 0)
})

// ── Story editor (0099): the destination comes from the writer ───────────────────────────────

/** A card for Skater A with a #chel chat claim and a banter line of tonight. */
function chatDeps(toWriters: boolean): { d: MemoryLoadDeps; c: Calls } {
  const chatClaim = claimEv({
    id: 95,
    dedupeKey: 'story:m95:1:claim',
    source: 'chel_chat',
    night: '2026-11-29',
    occurredAt: new Date(NOW.getTime() - 60 * 60 * 1000),
    summary: 'Skater A says he will wreck the damn Leafs',
    data: {
      statement: 'he will wreck the damn Leafs',
      sourceKind: 'chat',
      check: { kind: 'none' },
    },
  })
  const banter = claimEv({
    id: 96,
    dedupeKey: 'story:m96:1:banter',
    kind: 'chat_banter',
    source: 'chel_chat',
    trust: 'banter',
    night: '2026-11-29',
    occurredAt: new Date(NOW.getTime() - 30 * 60 * 1000),
    summary: 'Skater A calls the bus a joke',
    data: {},
    importance: 1,
  })
  return deps({
    loadCardInputs: (ids) =>
      Promise.resolve(
        [card(1, 'Skater A', { deal: null })]
          .filter((x) => ids.includes(x.player.playerId))
          .map((x) => ({ ...x, events: [chatClaim, banter] })),
      ),
    getClaimSwitches: () => Promise.resolve({ extract: true, toWriters }),
  })
}

void test('the loader gives site writers (interviews too) no chat claim and no banter; a reply and a scrum get both', async () => {
  for (const writer of ['game_post', 'game_article', 'night', 'week', 'interview'] as const) {
    const { d } = chatDeps(true)
    const mem = await loadMemoryForWriter(d, {
      ...base(sheet(['Skater A'])),
      writer,
      ...(writer === 'interview' ? { conversationPlayerId: 1 } : {}),
    })
    const text = mem === null ? '' : [allCardText(mem), ...(mem.banter ?? [])].join('\n')
    assert.ok(!/damn|bus/.test(text), `${writer}: ${text}`)
    assert.deepEqual(mem?.chatQuotes ?? [], [], writer)
  }
  const { d } = chatDeps(true)
  const mem = await loadMemoryForWriter(d, {
    ...base(sheet([])),
    writer: 'reply',
    conversationPlayerId: 1,
  })
  assert.ok(mem)
  assert.match(allCardText(mem), /Skater A says he will wreck the damn Leafs/)
  assert.deepEqual(mem.banter, ['Chat mood (banter, not fact): Skater A calls the bus a joke'])
  assert.deepEqual(mem.chatQuotes, [
    'Skater A says he will wreck the damn Leafs',
    'Skater A calls the bus a joke',
  ])
  const scrum = await loadMemoryForWriter(chatDeps(true).d, {
    ...base(sheet([])),
    writer: 'scrum',
    conversationPlayerId: 1,
  })
  assert.ok(scrum)
  assert.match(allCardText(scrum), /Skater A says he will wreck the damn Leafs/)
  assert.deepEqual(scrum.banter, ['Chat mood (banter, not fact): Skater A calls the bus a joke'])
})

void test('claim switch OFF: a chat claim stays out like a scrum claim; banter stays', async () => {
  const { d } = chatDeps(false)
  const mem = await loadMemoryForWriter(d, {
    ...base(sheet([])),
    writer: 'reply',
    conversationPlayerId: 1,
  })
  // banter alone is enough for a block
  assert.ok(mem)
  assert.ok(!allCardText(mem).includes('says'))
  assert.deepEqual(mem.chatQuotes, ['Skater A calls the bus a joke'])
})
