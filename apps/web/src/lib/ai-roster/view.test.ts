/* eslint-disable @typescript-eslint/no-non-null-assertion -- tests index fixed fixtures */
import test from 'node:test'
import assert from 'node:assert/strict'
import type { AiRosterRow, PublicContractRow } from '@eanhl/db/queries'
import {
  buildCalendarFromTitles,
  seasonIndexOf,
  type SeasonCalendar,
} from '../contracts/seasons.ts'
import type { SeasonClock } from '../contracts/view.ts'
import { AIP1_ENTRIES, aip1ForName, surnameKey, type Aip1Entry } from './aip1.ts'
import { buildAiRosterView, engineView, FARM_CLUB_LINE, NOT_READ_YET } from './view.ts'

const base = buildCalendarFromTitles([
  { id: 0, name: 'NHL 22', releaseOrder: 22, launchedAt: null },
  { id: 1, name: 'NHL 26', releaseOrder: 26, launchedAt: new Date('2025-10-01T00:00:00Z') },
  { id: 2, name: 'NHL 27', releaseOrder: 27, launchedAt: null },
])
const cal: SeasonCalendar = { seasons: base.seasons.map((s, i) => ({ ...s, id: 1000 + i })) }
const seasonId = (order: number, n: number) => 1000 + seasonIndexOf(cal, order, n)!
const clock = (order: number, n: number): SeasonClock => ({
  calendar: cal,
  currentIndex: seasonIndexOf(cal, order, n)!,
  currentLabel: `Season ${String(n)}, NHL ${String(order)}`,
})

function deal(over: Partial<PublicContractRow> = {}): PublicContractRow {
  return {
    id: 1,
    playerId: null,
    isAi: true,
    aiGoalieSide: null,
    aiSide: null,
    aiPosition: null,
    signedSeasonId: seasonId(27, 2),
    contractType: 'two-way',
    capHit: 850_000,
    lengthYears: 1,
    signedTitleId: 2,
    signedTitleName: 'NHL 27',
    signedTitleOrder: 27,
    proposedBy: 'gm',
    approvedAt: new Date('2026-11-29T20:00:00Z'),
    gamertag: 'Nagy',
    jerseyNumber: null,
    ...over,
  }
}

function row(over: Partial<AiRosterRow> = {}): AiRosterRow {
  return {
    playerId: null,
    name: 'Nagy',
    jerseyNumber: null,
    goalieSide: null,
    gamesPlayed: null,
    deal: deal(),
    ...over,
  }
}

const lehmann = row({
  playerId: 229,
  name: 'Matteo Lehmann',
  jerseyNumber: 31,
  goalieSide: 'home',
  gamesPlayed: 15,
  deal: deal({ playerId: 229, aiGoalieSide: 'home', capHit: 1_200_000, lengthYears: 3 }),
})

void test('AIP1 table: nine rows, one per surname, as the engine sent them', () => {
  assert.equal(AIP1_ENTRIES.length, 9)
  const names = AIP1_ENTRIES.map((e) => e.surname)
  assert.equal(new Set(names).size, 9)
  assert.deepEqual(names, [
    'KEITH',
    'WILSON',
    'NAGY',
    'PETROV',
    'HUBER',
    'MARTINEZ',
    'BRUNNER',
    'LEHMANN',
    'WAGNER',
  ])
  assert.deepEqual(
    AIP1_ENTRIES.map((e) => `${e.position} ${e.confidence} ${String(e.number)} ${e.side}`),
    [
      'C sure 88 home',
      'C sure 88 away',
      'RD sure 4 away',
      'RD sure 7 home',
      'LD likely 79 away',
      'RW likely 24 home',
      'LW likely null home',
      'G sure 1 home',
      'G sure 1 away',
    ],
  )
})

void test('surname match: the last word of the name, without case', () => {
  assert.equal(surnameKey('  Matteo   Lehmann '), 'lehmann')
  assert.equal(aip1ForName('Matteo Lehmann')?.surname, 'LEHMANN')
  assert.equal(aip1ForName('nagy')?.position, 'RD')
  assert.equal(aip1ForName('PETROV')?.number, 7)
  // "Jimmy Cap" gives "cap": the engine saw CAP only on other clubs, so it has no row.
  assert.equal(aip1ForName('Jimmy Cap'), null)
  assert.equal(aip1ForName('Jackson'), null)
  assert.equal(aip1ForName(''), null)
})

void test('an AI goalie: games and deal from the database, position with how sure from the engine', () => {
  const v = buildAiRosterView([lehmann], clock(27, 2))
  assert.equal(v.skaters.length, 0)
  const g = v.goalies[0]!
  assert.equal(g.name, 'Matteo Lehmann')
  assert.equal(g.kind, 'goalie')
  assert.equal(g.roleText, 'AI goalie')
  assert.equal(g.sideText, 'home set')
  assert.equal(g.jerseyNumber, 31)
  assert.equal(g.gamesText, '15')
  assert.equal(g.gamesNote, null)
  assert.deepEqual(g.deal, {
    typeText: '2-way deal',
    capText: '$1.2M',
    termText: '3 seasons',
    leftText: '3 seasons left',
  })
  const e = g.engine!
  assert.equal(e.position, 'G')
  assert.equal(e.confidence, 'sure')
  // The engine read 1; its remark says the site has 31.
  assert.equal(e.numberText, '#1')
  assert.equal(e.numberNote, 'site data says 31')
  assert.equal(g.gmPosition, null)
})

void test('an AI skater with no players row: games are not tracked, the GM position stays', () => {
  const v = buildAiRosterView(
    [row({ deal: deal({ aiSide: 'away', aiPosition: 'RD' }), jerseyNumber: 4 })],
    clock(27, 2),
  )
  const s = v.skaters[0]!
  assert.equal(s.roleText, 'Oregon Outlaws call-up')
  assert.equal(s.sideText, 'away set')
  assert.equal(s.gamesText, '—')
  assert.equal(s.gamesNote, 'not tracked')
  assert.equal(s.gmPosition, 'RD')
  // The GM and the engine agree: no extra note.
  assert.equal(s.positionNote, null)
  assert.deepEqual(s.deal, {
    typeText: '2-way deal',
    capText: '$850K',
    termText: '1 season',
    leftText: 'contract year',
  })
  // Same number on the site and on video: no note.
  assert.deepEqual(s.engine, {
    position: 'RD',
    confidence: 'sure',
    numberText: '#4',
    numberNote: null,
    title: 'NHL 26',
    side: 'away',
  })
})

void test('a player the engine has not read: engine is null ("not read yet")', () => {
  const v = buildAiRosterView(
    [
      row({ name: 'Jackson', deal: deal({ gamertag: 'Jackson', aiPosition: 'LD' }) }),
      row({ playerId: 231, name: 'Jimmy Cap', jerseyNumber: 20 }),
    ],
    clock(27, 2),
  )
  const [jackson, jimmy] = v.skaters
  assert.equal(jackson!.engine, null)
  assert.equal(jackson!.gmPosition, 'LD')
  assert.equal(jackson!.positionNote, 'GM says LD')
  assert.equal(jimmy!.positionNote, null)
  assert.equal(jackson!.sideText, null)
  assert.equal(jimmy!.engine, null)
  // He has a players row but no total: none recorded (not "not tracked").
  assert.equal(jimmy!.gamesNote, 'none recorded')
  assert.equal(NOT_READ_YET, 'Not read yet')
})

void test('the side comes from the site first, else from the engine', () => {
  const v = buildAiRosterView(
    [
      row({ name: 'Martinez', deal: deal({ aiSide: null }) }),
      row({ name: 'Wilson', deal: deal({ aiSide: 'away' }), jerseyNumber: 96 }),
    ],
    null,
  )
  const [martinez, wilson] = v.skaters
  assert.equal(martinez!.sideText, 'home set')
  assert.equal(wilson!.sideText, 'away set')
  // The engine's own remark on the number wins over the "site has" note.
  const e = wilson!.engine!
  assert.equal(e.numberText, '#88')
  assert.equal(e.numberNote, '2nd digit 8 or 6')
})

void test('a different site number with no engine remark is said plainly', () => {
  const e = engineView(aip1ForName('Petrov')!, 17)
  assert.equal(e.numberText, '#7')
  assert.equal(e.numberNote, 'the site has #17')
  assert.equal(engineView(aip1ForName('Petrov')!, 7).numberNote, null)
  assert.equal(engineView(aip1ForName('Petrov')!).numberNote, null)
})

void test('a number the engine could not read', () => {
  const e = engineView(aip1ForName('Brunner')!)
  assert.equal(e.numberText, 'Not readable')
  assert.equal(e.numberNote, null)
  assert.equal(e.confidence, 'likely')
})

void test('no season clock: the deal still shows type, cap hit and length', () => {
  const v = buildAiRosterView([lehmann], null)
  assert.deepEqual(v.goalies[0]!.deal, {
    typeText: '2-way deal',
    capText: '$1.2M',
    termText: '3 seasons',
    leftText: null,
  })
})

void test('no approved deal: the player still shows, with a null deal', () => {
  const v = buildAiRosterView(
    [row({ playerId: 230, name: 'Jonas Wagner', goalieSide: 'away', gamesPlayed: 0, deal: null })],
    clock(27, 2),
  )
  const g = v.goalies[0]!
  assert.equal(g.deal, null)
  assert.equal(g.gamesText, '0')
  assert.equal(g.sideText, 'away set')
  assert.equal(g.engine?.numberNote, null)
})

void test('a deal that ran out reads "free agent"', () => {
  const v = buildAiRosterView(
    [row({ deal: deal({ signedSeasonId: seasonId(26, 1) }) })],
    clock(27, 2),
  )
  assert.equal(v.skaters[0]!.deal?.leftText, 'free agent')
})

void test('engine rows that match nobody on the site go to the video-only list', () => {
  const v = buildAiRosterView([lehmann, row()], clock(27, 2))
  assert.deepEqual(
    v.videoOnly.map((x) => x.name),
    ['Keith', 'Wilson', 'Petrov', 'Huber', 'Martinez', 'Brunner', 'Wagner'],
  )
  assert.equal(v.videoOnly[0]!.engine.position, 'C')
  // Every engine row is shown once: on a site player or in the video-only list.
  assert.equal(v.goalies.length + v.skaters.length + v.videoOnly.length, AIP1_ENTRIES.length)
})

void test('the engine table is an input: another table gives another page', () => {
  const custom: Aip1Entry[] = [
    {
      surname: 'nagy',
      position: 'LD',
      confidence: 'likely',
      faceoffsSeen: '1',
      gamesSeen: '1',
      number: null,
      numberNote: 'not readable',
      title: 'NHL 27',
      side: 'home',
    },
  ]
  const v = buildAiRosterView([row()], null, custom)
  const e = v.skaters[0]!.engine!
  assert.equal(e.position, 'LD')
  assert.equal(e.confidence, 'likely')
  assert.equal(v.videoOnly.length, 0)
  // The GM gave another position than the engine read: both show.
  const clash = buildAiRosterView([row({ deal: deal({ aiPosition: 'RD' }) })], null, custom)
  assert.equal(clash.skaters[0]!.positionNote, 'GM says RD')
  assert.equal(buildAiRosterView([row()], null, []).skaters[0]!.engine, null)
})

void test('order is kept, keys are unique, and a view holds no link data', () => {
  const v = buildAiRosterView(
    [lehmann, row({ name: 'Lee' }), row({ name: 'Lee' }), row({ name: 'Nagy' })],
    clock(27, 2),
  )
  assert.deepEqual(
    v.skaters.map((s) => s.name),
    ['Lee', 'Lee', 'Nagy'],
  )
  const keys = [...v.goalies, ...v.skaters, ...v.videoOnly].map((x) => x.key)
  assert.equal(new Set(keys).size, keys.length)
  for (const x of [...v.goalies, ...v.skaters]) {
    assert.ok(!('playerId' in x), 'no player id, so no player link')
    assert.ok(!('href' in x))
  }
})

void test('the lore line', () => {
  assert.equal(FARM_CLUB_LINE, "The Oregon Outlaws are the Boogeymen's farm club.")
})
