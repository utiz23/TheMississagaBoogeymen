/* eslint-disable @typescript-eslint/no-non-null-assertion, @typescript-eslint/no-unnecessary-condition -- tests index fixed fixtures */
import test from 'node:test'
import assert from 'node:assert/strict'
import { emptyPlayerExtras, type NewsGameFacts, type NewsPlayerLine } from '@eanhl/db/news'
import type { PublicContractRow } from '@eanhl/db/queries'
import {
  buildCalendarFromTitles,
  makeCalendar,
  seasonIndexOf,
  type CalendarSeason,
} from '../contracts/seasons.ts'
import type { SeasonClock } from '../contracts/view.ts'
import {
  applyContracts,
  buildContractNews,
  buildDealBook,
  payContrast,
  payPlace,
} from './contracts.ts'

// The calendar: NHL 22-27 as the pages build it, then NHL 27 seasons 3-5 and NHL 28 season 1.
const base = buildCalendarFromTitles([
  { id: 1, name: 'NHL 26', releaseOrder: 26, launchedAt: new Date('2025-10-01T00:00:00Z') },
  { id: 7, name: 'NHL 27', releaseOrder: 27, launchedAt: null },
])
const more: CalendarSeason[] = [3, 4, 5].map((n) => ({
  id: null,
  titleId: 7,
  titleName: 'NHL 27',
  titleOrder: 27,
  number: n,
  startsAt: new Date(`2027-0${String(n)}-01T00:00:00Z`),
  endsAt: null,
  estimated: false,
}))
const nhl28: CalendarSeason = {
  id: null,
  titleId: 8,
  titleName: 'NHL 28',
  titleOrder: 28,
  number: 1,
  startsAt: new Date('2027-09-03T00:00:00Z'),
  endsAt: null,
  estimated: false,
}
const cal = makeCalendar([...base.seasons, ...more, nhl28].map((s, i) => ({ ...s, id: 1000 + i })))
const sid = (order: number, n: number) => 1000 + seasonIndexOf(cal, order, n)!
const clockAt = (order: number, n: number): SeasonClock => ({
  calendar: cal,
  currentIndex: seasonIndexOf(cal, order, n)!,
  currentLabel: `Season ${String(n)}, NHL ${String(order)}`,
})

const APPROVED = new Date('2026-11-29T06:55:00Z')
function row(over: Partial<PublicContractRow> = {}): PublicContractRow {
  return {
    id: 1,
    playerId: 8,
    isAi: false,
    aiGoalieSide: null,
    aiSide: null,
    aiPosition: null,
    signedSeasonId: sid(27, 2),
    contractType: 'one-way',
    capHit: 1_000_000,
    lengthYears: 6,
    signedTitleId: 7,
    signedTitleName: 'NHL 27',
    signedTitleOrder: 27,
    proposedBy: 'site',
    approvedAt: APPROVED,
    gamertag: 'x',
    jerseyNumber: null,
    ...over,
  }
}

// The live payroll of 2026-11-29 (11 members), player id: cap hit.
const LIVE: [number, string, number, number][] = [
  [5, 'JoeyFlopfish', 14_450_000, 6],
  [2, 'silkyjoker85', 13_400_000, 6],
  [3, 'Stick Menace', 12_850_000, 6],
  [11, 'HenryTheBobJr', 11_000_000, 6],
  [12, 'camrazz', 8_250_000, 5],
  [13, 'joseph4577', 4_675_000, 4],
  [14, 'SCOOT BOY 42', 1_825_000, 3],
  [15, 'MrHomiecide', 1_300_000, 3],
  [16, 'Pratt2016', 900_000, 2],
  [8, 'Beev', 850_000, 1],
  [9, 'Ordinary_Samich', 850_000, 12],
]
const rows = LIVE.map(([playerId, gamertag, capHit, lengthYears], i) =>
  row({ id: i + 1, playerId, gamertag, capHit, lengthYears }),
)
const book = buildDealBook(rows, clockAt(27, 2))

const line = (
  over: Partial<NewsPlayerLine> & Pick<NewsPlayerLine, 'playerId' | 'name'>,
): NewsPlayerLine => {
  const goals = over.goals ?? 0
  const assists = over.assists ?? 0
  return {
    position: 'F',
    isGoalie: false,
    shots: 3,
    hits: 1,
    pim: 0,
    saves: null,
    goalsAgainst: null,
    savePct: null,
    star: null,
    ...emptyPlayerExtras(),
    ...over,
    goals,
    assists,
    points: goals + assists,
  }
}
const norm = (points: number, label: 'typical' | 'big for him' | 'quiet for him' = 'typical') => ({
  games: 30,
  perGame: { goals: 0.5, assists: 0.5, points, shots: 3, hits: 1 },
  last10: { goals: 0.5, assists: 0.5, points },
  labels: {
    goals: 'typical',
    assists: 'typical',
    points: label,
    shots: 'typical',
    hits: 'typical',
  } as const,
})
const game = (over: Partial<NewsGameFacts> = {}): NewsGameFacts =>
  ({
    matchId: 3480,
    endedEarly: false,
    players: [],
    aiGoalie: null,
    ...over,
  }) as unknown as NewsGameFacts

void test('payroll: 11 live member deals, the top 3 are top pay, under the median is low pay (the live numbers)', () => {
  assert.equal(book.payroll.length, 11)
  assert.equal(book.median, 4_675_000)
  const at = (id: number) => payPlace(book, book.byPlayer.get(id)!)
  assert.deepEqual(at(2), { payRank: 2, payrollSize: 11, pay: 'top pay' })
  assert.deepEqual(at(3), { payRank: 3, payrollSize: 11, pay: 'top pay' })
  assert.equal(at(11).pay, 'mid pay')
  // The median itself is mid pay; under it is low pay.
  assert.equal(at(13).pay, 'mid pay')
  assert.equal(at(14).pay, 'low pay')
  // A tie shares the better rank: both 850K deals rank 10.
  assert.equal(at(8).payRank, 10)
  assert.equal(at(9).payRank, 10)
  assert.equal(at(9).pay, 'low pay')
})

void test('payroll: a small payroll has no tiers; AI players and free agents are not on it', () => {
  const small = buildDealBook(rows.slice(0, 5), clockAt(27, 2))
  assert.equal(small.median, null)
  assert.equal(payPlace(small, small.byPlayer.get(5)!).pay, null)
  const ai = row({ id: 90, playerId: 84, isAi: true, gamertag: 'Jimmy Cap', capHit: 20_000_000 })
  const free = row({
    id: 91,
    playerId: 17,
    gamertag: 'Gone',
    lengthYears: 1,
    signedSeasonId: sid(26, 1),
  })
  const b = buildDealBook([...rows, ai, free], clockAt(27, 2))
  assert.equal(b.payroll.length, 11)
  assert.equal(payPlace(b, b.byPlayer.get(84)!).pay, null)
  assert.equal(payPlace(b, b.byPlayer.get(17)!).pay, null)
})

void test('contrast: top pay + quiet or scoreless-for-a-scorer night; low pay only with a big night', () => {
  const g = game()
  const scoreless = line({ playerId: 2, name: 'Silky', position: 'D', norm: norm(1.3) })
  assert.equal(payContrast('top pay', scoreless, g), 'top pay, quiet night')
  // A player who rarely scores is not "quiet" with 0 points and a typical label.
  assert.equal(payContrast('top pay', line({ playerId: 2, name: 'S', norm: norm(0.4) }), g), null)
  const label = line({ playerId: 2, name: 'S', goals: 1, norm: norm(2, 'quiet for him') })
  assert.equal(payContrast('top pay', label, g), 'top pay, quiet night')
  const big = line({
    playerId: 3,
    name: 'Stick',
    goals: 3,
    assists: 3,
    norm: norm(2.2, 'big for him'),
  })
  assert.equal(payContrast('top pay', big, g), 'top pay, big night')
  assert.equal(payContrast('low pay', big, g), 'low pay, big night')
  assert.equal(payContrast('low pay', scoreless, g), null)
  assert.equal(payContrast('mid pay', big, g), null)
  assert.equal(payContrast(null, big, g), null)
  // 3 points without a norm still counts as big.
  assert.equal(
    payContrast('low pay', line({ playerId: 8, name: 'B', goals: 1, assists: 2 }), g),
    'low pay, big night',
  )
  // No verdict from a game that ended early.
  assert.equal(payContrast('top pay', scoreless, game({ endedEarly: true })), null)
})

void test('contrast: goalies - a rough night is under 85% on 10+ shots, a big one 92%+ on 15+', () => {
  const g = game()
  const goalie = (saves: number, ga: number, pct: number) =>
    line({
      playerId: 9,
      name: 'Wall',
      position: 'G',
      isGoalie: true,
      saves,
      goalsAgainst: ga,
      savePct: pct,
    })
  assert.equal(payContrast('top pay', goalie(14, 5, 73.7), g), 'top pay, quiet night')
  assert.equal(payContrast('top pay', goalie(8, 3, 72.7), g), 'top pay, quiet night')
  assert.equal(payContrast('top pay', goalie(6, 2, 75), g), null) // 8 shots only
  assert.equal(payContrast('top pay', goalie(20, 1, 95.2), g), 'top pay, big night')
  assert.equal(payContrast('low pay', goalie(20, 1, 95.2), g), 'low pay, big night')
  assert.equal(payContrast('top pay', goalie(10, 0, 100), g), null) // 10 shots: not big
})

void test('applyContracts: a deal on a member line, none for a guest or a member without one, per-point text', () => {
  const players = [
    line({ playerId: 2, name: 'Silky', position: 'D', norm: norm(1.3) }),
    line({ playerId: 8, name: 'Beev', goals: 2, assists: 2, norm: norm(1, 'big for him') }),
    line({ playerId: 777, name: 'Guest' }),
    line({ playerId: 55, name: 'NoDeal' }),
  ]
  const [out] = applyContracts([game({ players })], book)
  const [silky, beev, guest, none] = out!.players
  assert.equal(silky!.contract?.capText, '$13.4M')
  assert.equal(silky!.contract?.typeText, 'One-way')
  assert.equal(silky!.contract?.seasons, 6)
  assert.equal(silky!.contract?.termText, '6 seasons')
  assert.equal(silky!.contract?.status, 'signed')
  assert.equal(silky!.contract?.contrast, 'top pay, quiet night')
  assert.equal(silky!.contract?.perPoint, null) // 0 points
  assert.equal(silky!.contract?.approvedNight, '2026-11-28')
  assert.equal(beev!.contract?.capText, '$850K')
  assert.equal(beev!.contract?.seasons, 1)
  assert.equal(beev!.contract?.seasonsLeft, 1)
  assert.equal(beev!.contract?.status, 'contract year')
  assert.equal(beev!.contract?.contrast, 'low pay, big night')
  assert.equal(beev!.contract?.perPoint, '$213K')
  assert.equal(guest!.contract, null)
  assert.equal(none!.contract, null)
})

void test('applyContracts: an AI goalie line gets its deal, no pay place; a free agent has no tier or contrast', () => {
  const lehmann = row({
    id: 74,
    playerId: 99,
    isAi: true,
    aiGoalieSide: 'home' as never,
    gamertag: 'Matteo Lehmann',
    capHit: 2_700_000,
  })
  const gone = row({
    id: 75,
    playerId: 17,
    gamertag: 'Gone',
    lengthYears: 1,
    signedSeasonId: sid(26, 1),
    capHit: 9_000_000,
  })
  const b = buildDealBook([...rows, lehmann, gone], clockAt(27, 2))
  const [out] = applyContracts(
    [
      game({
        players: [line({ playerId: 17, name: 'Gone', goals: 3, norm: norm(1, 'big for him') })],
        aiGoalie: {
          name: 'Matteo Lehmann',
          saves: 12,
          shotsAgainst: 16,
          goalsAgainst: 4,
          savePct: 75,
          label: null,
        },
      }),
    ],
    b,
  )
  assert.equal(out!.aiGoalie?.contract?.capText, '$2.7M')
  assert.equal(out!.aiGoalie?.contract?.pay, null)
  assert.equal(out!.aiGoalie?.contract?.contrast, null)
  const free = out!.players[0]!.contract!
  assert.equal(free.status, 'free agent')
  assert.equal(free.seasonsLeft, 0)
  assert.equal(free.pay, null)
  assert.equal(free.contrast, null)
  assert.equal(free.perPoint, null)
})

const nameOf = (id: number) => LIVE.find((l) => l[0] === id)?.[1] ?? null
const baseNews = {
  book,
  clock: clockAt(27, 2),
  nameOf,
  lastPlayedAt: new Date('2026-11-29T07:35:00Z'),
  previousPlayedAt: new Date('2026-11-29T06:45:00Z'),
  titleFirstNight: false,
  titleOrder: 27,
}

void test('contract news: the 11 backfilled deals after the previous game are one front-office set', () => {
  const n = buildContractNews(baseNews)
  assert.equal(n.signings.length, 11)
  assert.equal(n.frontOffice, true)
  assert.equal(n.signings[0]!.name, 'JoeyFlopfish')
  assert.equal(n.signings[0]!.capText, '$14.45M')
  assert.deepEqual(n.ranDown, [])
  // Before the approvals: no news. After the sheet's last game: no news either.
  assert.deepEqual(
    buildContractNews({ ...baseNews, previousPlayedAt: new Date('2026-11-29T07:00:00Z') }).signings,
    [],
  )
  assert.deepEqual(
    buildContractNews({ ...baseNews, lastPlayedAt: new Date('2026-11-29T06:40:00Z') }).signings,
    [],
  )
})

void test('contract news: one deal is one signing; a name the sheet may not write is left out; no earlier game = within a week', () => {
  const one = buildDealBook(
    [
      row({
        id: 1,
        playerId: 8,
        gamertag: 'Beev',
        capHit: 850_000,
        lengthYears: 1,
        contractType: 'two-way',
      }),
    ],
    clockAt(27, 2),
  )
  const n = buildContractNews({ ...baseNews, book: one })
  assert.equal(n.frontOffice, false)
  assert.deepEqual(n.signings, [
    {
      name: 'Beev',
      kind: 'member',
      typeText: '2-way deal',
      capText: '$850K',
      seasons: 1,
      termText: '1 season',
      status: 'contract year',
    },
  ])
  // Press level "out": the loader's nameOf gives null.
  assert.deepEqual(buildContractNews({ ...baseNews, book: one, nameOf: () => null }).signings, [])
  // No earlier game: the last 7 days count.
  assert.equal(
    buildContractNews({ ...baseNews, book: one, previousPlayedAt: null }).signings.length,
    1,
  )
  assert.equal(
    buildContractNews({
      ...baseNews,
      book: one,
      previousPlayedAt: null,
      lastPlayedAt: new Date('2026-12-20T00:00:00Z'),
    }).signings.length,
    0,
  )
})

void test('contract news: AI deals are named as AI (a goalie, a call-up); never as a member', () => {
  const b = buildDealBook(
    [
      row({
        id: 1,
        playerId: 99,
        isAi: true,
        aiGoalieSide: 'home' as never,
        gamertag: 'Matteo Lehmann',
        capHit: 2_700_000,
      }),
      row({
        id: 2,
        playerId: null,
        isAi: true,
        gamertag: 'Martinez',
        contractType: 'two-way',
        capHit: 850_000,
        lengthYears: 1,
      }),
    ],
    clockAt(27, 2),
  )
  const n = buildContractNews({ ...baseNews, book: b })
  assert.deepEqual(
    n.signings.map((d) => [d.name, d.kind]),
    [
      ['Matteo Lehmann', 'ai goalie'],
      ['Martinez', 'call-up'],
    ],
  )
})

void test('contract news: on the first night of NHL 28 the deals that ran down are listed (members only)', () => {
  // Signed Season 4 NHL 27: 1 season ends with Season 4; 2 seasons end with Season 5; 3 seasons run into NHL 28.
  const s4 = sid(27, 4)
  const b = buildDealBook(
    [
      row({
        id: 1,
        playerId: 8,
        gamertag: 'Beev',
        signedSeasonId: s4,
        lengthYears: 1,
        contractType: 'two-way',
        capHit: 850_000,
      }),
      row({
        id: 2,
        playerId: 9,
        gamertag: 'Ordinary_Samich',
        signedSeasonId: s4,
        lengthYears: 2,
        contractType: 'entry-level',
        capHit: 850_000,
      }),
      row({
        id: 3,
        playerId: 5,
        gamertag: 'JoeyFlopfish',
        signedSeasonId: s4,
        lengthYears: 3,
        capHit: 14_450_000,
      }),
      row({
        id: 4,
        playerId: null,
        isAi: true,
        gamertag: 'Martinez',
        signedSeasonId: s4,
        lengthYears: 1,
        capHit: 850_000,
      }),
    ],
    clockAt(28, 1),
  )
  const first = buildContractNews({
    ...baseNews,
    book: b,
    clock: clockAt(28, 1),
    titleFirstNight: true,
    titleOrder: 28,
    lastPlayedAt: new Date('2027-09-04T03:00:00Z'),
    previousPlayedAt: new Date('2027-08-30T03:00:00Z'),
  })
  assert.deepEqual(
    first.ranDown.map((d) => [d.name, d.status]),
    [
      ['Beev', 'free agent'],
      ['Ordinary_Samich', 'free agent'],
    ],
  )
  // Joey (3 seasons) is not a free agent; Martinez (AI) is never listed; not the first night: nothing.
  const later = buildContractNews({
    ...baseNews,
    book: b,
    clock: clockAt(28, 1),
    titleFirstNight: false,
    titleOrder: 28,
    lastPlayedAt: new Date('2027-09-04T03:00:00Z'),
  })
  assert.deepEqual(later.ranDown, [])
})
