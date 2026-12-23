import test from 'node:test'
import assert from 'node:assert/strict'
import {
  applyAddedSource,
  detectFactConflicts,
  detectNewMembers,
  factEndsAt,
  factsLiftedBy,
  proposeDiscordLinks,
  type FactEnd,
  type GameNight,
} from './facts.js'
import type { FactStatus, MemoryEvent } from '../types.js'

const DAY = 24 * 60 * 60 * 1000
// 21:00 Edmonton on 12-21: night 2026-12-21
const AT = new Date('2026-12-22T04:00:00Z')
const STICK = 5

function fact(
  over: {
    id?: number
    status?: FactStatus
    end?: FactEnd
    players?: number[]
    data?: Record<string, unknown>
    expiresAt?: Date | null
  } = {},
): MemoryEvent {
  const end = over.end ?? { type: 'games' }
  return {
    id: over.id ?? 77,
    dedupeKey: 'story:m1:5:suspended',
    kind: 'story_fact',
    source: 'chel_chat',
    trust: 'fact',
    occurredAt: AT,
    night: '2026-12-21',
    matchId: null,
    gameTitleId: null,
    subjectPlayerIds: over.players ?? [STICK],
    subjectClub: false,
    subjectReporter: null,
    summary: 'Stick Menace is suspended for one game',
    data: {
      status: over.status ?? 'suspended',
      end,
      sources: ['m1'],
      ...over.data,
    },
    importance: 4,
    expiresAt: over.expiresAt ?? null,
  }
}

/** A night with one game that ends at the night's end (empty lineup = no games). */
const night = (n: string, endedAt: string, lineup: number[]): GameNight => ({
  night: n,
  endedAt: new Date(endedAt),
  lineup: new Set(lineup),
  games: lineup.length === 0 ? [] : [{ endedAt: new Date(endedAt), lineup: new Set(lineup) }],
})

/** A night with games at the given end times (UTC), each with its lineup. */
const nightOf = (n: string, endedAt: string, games: [string, number[]][]): GameNight => ({
  night: n,
  endedAt: new Date(endedAt),
  lineup: new Set(games.flatMap(([, l]) => l)),
  games: games.map(([at, l]) => ({ endedAt: new Date(at), lineup: new Set(l) })),
})

// The real 12-21 club games ended 19:16, 19:44, 20:19, 20:35 and 21:03 Edmonton (UTC-7).
const GAMES_1221: [string, number[]][] = [
  ['2026-12-22T02:16:00Z', [9, 10]],
  ['2026-12-22T02:44:00Z', [9, 10]],
  ['2026-12-22T03:19:00Z', [9, 10]],
  ['2026-12-22T03:35:00Z', [9, 10]],
  ['2026-12-22T04:03:00Z', [9, 10]],
]
const END_1221 = '2026-12-22T05:03:00Z'

void test('games end waits for the next game night', () => {
  const quiet = [
    night('2026-12-22', '2026-12-23T13:00:00Z', []),
    night('2026-12-23', '2026-12-24T13:00:00Z', []),
    night('2026-12-24', '2026-12-25T13:00:00Z', []),
  ]
  const before = factEndsAt(fact(), quiet, new Date('2026-12-25T20:00:00Z'))
  assert.deepEqual(before, { ended: false, endedAt: null, conflictNight: null })

  const withGames = [...quiet, night('2026-12-25', '2026-12-26T05:00:00Z', [9, 10])]
  // the game night is still going: not ended yet
  assert.equal(factEndsAt(fact(), withGames, new Date('2026-12-26T04:00:00Z')).ended, false)
  const after = factEndsAt(fact(), withGames, new Date('2026-12-26T06:00:00Z'))
  assert.equal(after.ended, true)
  assert.equal(after.endedAt?.toISOString(), '2026-12-26T05:00:00.000Z')
  assert.equal(after.conflictNight, null) // he sat
  assert.deepEqual(detectFactConflicts([fact()], withGames, new Date('2026-12-26T06:00:00Z')), [])
})

void test("a fact posted before that night's games ends that night", () => {
  // Ray posts at 18:00 on 12-21; Stick sits all five games; he plays on 12-22
  const posted = fact({ data: {} })
  const early: MemoryEvent = { ...posted, occurredAt: new Date('2026-12-22T01:00:00Z') }
  const nights = [
    nightOf('2026-12-21', END_1221, GAMES_1221),
    night('2026-12-22', '2026-12-23T05:05:00Z', [STICK, 9]),
  ]
  const now = new Date('2026-12-23T06:00:00Z')
  const r = factEndsAt(early, nights, now)
  assert.equal(r.ended, true)
  assert.equal(r.endedAt?.toISOString(), new Date(END_1221).toISOString())
  assert.equal(r.conflictNight, null)
  assert.deepEqual(detectFactConflicts([early], nights, now), [])
})

void test('games before the post do not count', () => {
  // posted at 20:30 on 12-21: Stick played the first three games (before the post) only
  const at = new Date('2026-12-22T03:30:00Z')
  const games: [string, number[]][] = GAMES_1221.map(([t, l], i) => [t, i < 3 ? [STICK, ...l] : l])
  const nights = [nightOf('2026-12-21', END_1221, games)]
  const now = new Date('2026-12-22T06:00:00Z')
  const f: MemoryEvent = { ...fact(), occurredAt: at }
  const r = factEndsAt(f, nights, now)
  assert.equal(r.ended, true) // the 20:35 and 21:03 games served it
  assert.equal(r.conflictNight, null)
  assert.deepEqual(detectFactConflicts([f], nights, now), [])
  // he also played the 21:03 game: one conflict on 12-21
  const late: [string, number[]][] = games.map(([t, l], i) => [t, i === 4 ? [STICK, ...l] : l])
  const withLate = [nightOf('2026-12-21', END_1221, late)]
  assert.equal(factEndsAt(f, withLate, now).conflictNight, '2026-12-21')
  assert.deepEqual(
    detectFactConflicts([f], withLate, now).map((d) => d.dedupeKey),
    ['fact_conflict:77:2026-12-21'],
  )
})

void test('played while suspended gives one conflict', () => {
  const nights = [
    night('2026-12-22', '2026-12-23T06:00:00Z', [STICK, 9]),
    night('2026-12-23', '2026-12-24T06:00:00Z', [STICK, 9]),
  ]
  const now = new Date('2026-12-24T07:00:00Z')
  const r = factEndsAt(fact(), nights, now)
  assert.equal(r.ended, true)
  assert.equal(r.conflictNight, '2026-12-22')
  const first = detectFactConflicts([fact()], nights, now)
  assert.equal(first.length, 1)
  const d = first[0]!
  assert.equal(d.kind, 'fact_conflict')
  assert.equal(d.dedupeKey, 'fact_conflict:77:2026-12-22')
  assert.equal(d.night, '2026-12-22')
  assert.deepEqual(d.subjectPlayerIds, [STICK])
  assert.equal(d.importance, 4)
  assert.equal(d.data['factEventId'], 77)
  assert.ok(d.summary.length >= 1 && d.summary.length <= 240)
  assert.equal(d.expiresAt?.getTime(), d.occurredAt.getTime() + 7 * DAY)
  // same input again: same key (the insert dedupes)
  const again = detectFactConflicts([fact()], nights, now)
  assert.deepEqual(
    again.map((e) => e.dedupeKey),
    ['fact_conflict:77:2026-12-22'],
  )
})

void test('sat out gives no conflict', () => {
  const nights = [night('2026-12-22', '2026-12-23T06:00:00Z', [9, 10])]
  assert.deepEqual(detectFactConflicts([fact()], nights, new Date('2026-12-23T07:00:00Z')), [])
})

void test('a status that keeps him in the lineup gives no conflict', () => {
  const nights = [night('2026-12-22', '2026-12-23T06:00:00Z', [STICK])]
  assert.deepEqual(
    detectFactConflicts([fact({ status: 'captain', end: { type: 'open' } })], nights, AT),
    [],
  )
})

void test('date end ends on the date in Edmonton', () => {
  const f = fact({ status: 'injured', end: { type: 'date', date: '2027-01-01' } })
  assert.equal(factEndsAt(f, [], new Date('2027-01-01T06:59:59Z')).ended, false)
  const r = factEndsAt(f, [], new Date('2027-01-01T07:00:00Z'))
  assert.equal(r.ended, true)
  assert.equal(r.endedAt?.toISOString(), '2027-01-01T07:00:00.000Z')
})

void test('a date fact gives one conflict per night he played inside it', () => {
  const f = fact({ status: 'injured', end: { type: 'date', date: '2026-12-25' } })
  const nights = [
    night('2026-12-22', '2026-12-23T06:00:00Z', [STICK]),
    night('2026-12-23', '2026-12-24T06:00:00Z', [9]),
    night('2026-12-24', '2026-12-25T06:00:00Z', [STICK]),
    night('2026-12-25', '2026-12-26T06:00:00Z', [STICK]), // after the end
  ]
  assert.deepEqual(
    detectFactConflicts([f], nights, new Date('2026-12-26T07:00:00Z')).map((d) => d.night),
    ['2026-12-22', '2026-12-24'],
  )
})

void test('open fact ages out after 30 days without a new source', () => {
  const f = fact({ status: 'sent_down', end: { type: 'open' } })
  assert.equal(factEndsAt(f, [], new Date(AT.getTime() + 29 * DAY)).ended, false)
  const r = factEndsAt(f, [], new Date(AT.getTime() + 30 * DAY))
  assert.equal(r.ended, true)
  assert.equal(r.endedAt?.getTime(), AT.getTime() + 30 * DAY)
  // a new source on day 10 moves the age-out to day 40
  const fresh = fact({
    status: 'sent_down',
    end: { type: 'open' },
    data: { lastSourceAt: new Date(AT.getTime() + 10 * DAY).toISOString() },
  })
  assert.equal(factEndsAt(fresh, [], new Date(AT.getTime() + 30 * DAY)).ended, false)
})

void test('an undone fact is ended', () => {
  const undoneAt = new Date('2026-12-22T05:00:00Z')
  const r = factEndsAt(fact({ expiresAt: undoneAt }), [], new Date('2026-12-22T06:00:00Z'))
  assert.equal(r.ended, true)
  assert.equal(r.endedAt?.getTime(), undoneAt.getTime())
})

void test('an added source keeps the end; an open fact gets a new age-out', () => {
  const at = new Date(AT.getTime() + 5 * DAY)
  const games = applyAddedSource(fact(), 'm9', at)
  assert.deepEqual(games.data['sources'], ['m1', 'm9'])
  assert.deepEqual(games.data['end'], { type: 'games' })
  assert.equal(games.expiresAt, null)
  const open = applyAddedSource(fact({ end: { type: 'open' } }), 'm9', at)
  assert.equal(open.expiresAt?.getTime(), at.getTime() + 30 * DAY)
  assert.equal(open.data['lastSourceAt'], at.toISOString())
  const dated = applyAddedSource(
    fact({ end: { type: 'date', date: '2027-01-01' }, expiresAt: new Date('2027-01-01T07:00Z') }),
    'm9',
    at,
  )
  assert.equal(dated.expiresAt?.toISOString(), '2027-01-01T07:00:00.000Z')
  // the same source twice is kept once
  assert.deepEqual(applyAddedSource(fact(), 'm1', at).data['sources'], ['m1'])
})

void test('a reinstatement lifts the open suspension of the same player', () => {
  const susp = fact({ id: 1 })
  const other = fact({ id: 2, players: [9] })
  const capt = fact({ id: 3, status: 'captain', end: { type: 'open' }, players: [9] })
  const lifted = factsLiftedBy({ status: 'reinstated', subjectPlayerIds: [STICK] }, [
    susp,
    other,
    capt,
  ])
  assert.deepEqual(lifted, [1])
  // a new captain lifts the old captain
  assert.deepEqual(factsLiftedBy({ status: 'captain', subjectPlayerIds: [STICK] }, [capt]), [3])
})

void test('one clear name match proposes a link', () => {
  const now = new Date('2026-12-23T04:00:00Z')
  const r = proposeDiscordLinks(
    [
      { playerId: 300, gamertag: 'fafafooey99' },
      { playerId: 301, gamertag: 'Someone_Else' },
    ],
    [
      { discordUserId: 'd1', names: ['FaFaFooey', 'faf'] },
      { discordUserId: 'd2', names: ['nobody'] },
    ],
    new Set(),
    now,
  )
  assert.deepEqual(r, [
    { playerId: 300, discordUserId: 'd1', discordName: 'FaFaFooey', at: now.toISOString() },
  ])
})

void test('two matches propose nothing', () => {
  const now = new Date('2026-12-23T04:00:00Z')
  // one member, two players
  assert.deepEqual(
    proposeDiscordLinks(
      [
        { playerId: 300, gamertag: 'Beev' },
        { playerId: 301, gamertag: 'beev_2' },
      ],
      [{ discordUserId: 'd1', names: ['beev'] }],
      new Set(),
      now,
    ),
    [],
  )
  // two members, one player
  assert.deepEqual(
    proposeDiscordLinks(
      [{ playerId: 300, gamertag: 'Beev' }],
      [
        { discordUserId: 'd1', names: ['beev'] },
        { discordUserId: 'd2', names: ['Beev-7'] },
      ],
      new Set(),
      now,
    ),
    [],
  )
})

void test('a linked id is never proposed', () => {
  assert.deepEqual(
    proposeDiscordLinks(
      [{ playerId: 300, gamertag: 'fafafooey99' }],
      [{ discordUserId: 'd1', names: ['FaFaFooey'] }],
      new Set(['d1']),
      new Date('2026-12-23T04:00:00Z'),
    ),
    [],
  )
})

void test('new member once', () => {
  const now = new Date('2026-12-23T04:00:00Z')
  const names = new Map([[300, 'fafafooey99']])
  const opts = { titleSlug: 'nhl27', gameTitleId: 3, chelRole: null }
  const first = detectNewMembers([1, 2], [1, 2, 300], now, names, opts)
  assert.equal(first.length, 1)
  const d = first[0]!
  assert.equal(d.kind, 'member_joined')
  assert.equal(d.dedupeKey, 'member_joined:nhl27:300')
  assert.deepEqual(d.subjectPlayerIds, [300])
  assert.equal(d.gameTitleId, 3)
  assert.equal(d.importance, 4)
  assert.equal(d.data['chelRole'], null)
  assert.equal(d.expiresAt?.getTime(), now.getTime() + 7 * DAY)
  assert.ok(d.summary.includes('fafafooey99'))
  assert.deepEqual(detectNewMembers([1, 2, 300], [1, 2, 300], now, names, opts), [])
})

void test('new member says the Chel role when roles are visible', () => {
  const now = new Date('2026-12-23T04:00:00Z')
  const opts = { titleSlug: 'nhl27', gameTitleId: 3, chelRole: new Map([[300, true]]) }
  const r = detectNewMembers([1], [1, 300, 301], now, new Map(), opts)
  assert.deepEqual(
    r.map((d) => d.data['chelRole']),
    [true, false],
  )
})

void test('the first run with no known members gives no new member', () => {
  const now = new Date('2026-12-23T04:00:00Z')
  const opts = { titleSlug: 'nhl27', gameTitleId: 3, chelRole: null }
  assert.deepEqual(detectNewMembers([], [1, 2, 300], now, new Map(), opts), [])
})
