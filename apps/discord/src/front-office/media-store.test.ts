import test from 'node:test'
import assert from 'node:assert/strict'
import { MEDIA_MARKER_KIND, createMediaStore, dealOf, renderSql } from './media-store.ts'
import type { SqlRunner } from './store.ts'

interface Rec {
  text: string
  values: unknown[]
}

/** A fake runner: records each query and answers with the first matching canned rows. */
function fakeSql(answers: [RegExp, Record<string, unknown>[]][]): { sql: SqlRunner; recs: Rec[] } {
  const recs: Rec[] = []
  const sql: SqlRunner = (strings, ...values) => {
    const text = strings.join('$?')
    recs.push({ text, values })
    const hit = answers.find(([re]) => re.test(text))
    return Promise.resolve(hit === undefined ? [] : hit[1])
  }
  return { sql, recs }
}

const NOW = new Date('2026-12-07T18:00:00Z')

const JOEY_ANSWERS: [RegExp, Record<string, unknown>[]][] = [
  [/from players p[\s\S]*p\.id = /, [{ id: 5, name: 'Joey Flopfish', press_level: 'full' }]],
  [
    /player_game_title_stats/,
    [
      { title: 'NHL 27', games_played: 60, club_games: '118' },
      { title: 'NHL 26', games_played: 180, club_games: '204' },
    ],
  ],
  [/with last as/, [{ last_at: '2026-11-09T00:41:32Z', since: '55' }]],
  [
    /data->>'statement'/,
    [{ statement: 'he has been on IR for a couple months' }, { statement: 'he missed 12 games' }],
  ],
  [/player_contracts/, [{ contract_type: 'one-way', cap_hit: 4_250_000, length_years: 3 }]],
]

void test('playerFacts: titles, days and games since his last game, his own availability claims (no digits), his public deal', async () => {
  const { sql } = fakeSql(JOEY_ANSWERS)
  const store = createMediaStore({ sql, audit: () => Promise.resolve() })
  const f = await store.playerFacts(5, NOW)
  assert.deepEqual(f, {
    name: 'Joey Flopfish',
    pressLevel: 'full',
    titles: [
      { title: 'NHL 27', gamesPlayed: 60, clubGames: 118 },
      { title: 'NHL 26', gamesPlayed: 180, clubGames: 204 },
    ],
    daysSinceLastGame: 28,
    clubGamesSinceLastGame: 55,
    says: ['he has been on IR for a couple months'],
    deal: { typeText: 'One-way', capText: '$4.25M', termText: '3 seasons', seasons: 3 },
  })
})

void test('an unknown press level reads as "out" (fail closed); an AI goalie or unknown player is null', async () => {
  const { sql } = fakeSql([[/from players p/, [{ id: 9, name: 'X', press_level: 'weird' }]]])
  const store = createMediaStore({ sql, audit: () => Promise.resolve() })
  assert.equal((await store.playerRow(9))?.pressLevel, 'out')
  const none = createMediaStore({ sql: fakeSql([]).sql, audit: () => Promise.resolve() })
  assert.equal(await none.playerFacts(9, NOW), null)
  assert.equal(await none.findPlayer('  '), null)
})

void test('findPlayer: two matches is no match (never a guess)', async () => {
  const two = fakeSql([
    [
      /from players p/,
      [
        { id: 1, name: 'A', press_level: 'full' },
        { id: 2, name: 'A', press_level: 'full' },
      ],
    ],
  ])
  assert.equal(
    await createMediaStore({ sql: two.sql, audit: () => Promise.resolve() }).findPlayer('a'),
    null,
  )
})

void test('contract events: signed (talks), deadline (default), talks ended', async () => {
  const { sql, recs } = fakeSql([
    [
      /front_office_negotiations/,
      [
        { player_id: 3, origin: 'talks', state: 'executed', at: '2026-12-07T01:00:00Z' },
        { player_id: 4, origin: 'default', state: 'executed', at: '2026-12-07T00:00:00Z' },
        { player_id: 6, origin: 'talks', state: 'ended', at: '2026-12-06T23:00:00Z' },
      ],
    ],
  ])
  const store = createMediaStore({ sql, audit: () => Promise.resolve() })
  const ev = await store.contractEvents(new Date('2026-12-06T00:00:00Z'))
  assert.deepEqual(
    ev.map((e) => [e.playerId, e.kind]),
    [
      [3, 'signed'],
      [4, 'deadline'],
      [6, 'talks_ended'],
    ],
  )
  // Only state, origin, player and time are read from the talk table.
  assert.doesNotMatch(recs[0]?.text ?? '', /snapshot|override|note|offer|reason|ceiling/i)
})

void test('markers: a scene marker is an audit row of kind fo_media_scene; nothing else is written', async () => {
  const written: { kind: string; target: string; summary: string }[] = []
  const { sql, recs } = fakeSql([[/news_press_box_audit/, [{ hit: 1 }]]])
  const store = createMediaStore({
    sql,
    audit: (e) => {
      written.push(e)
      return Promise.resolve()
    },
  })
  assert.equal(await store.hasMarker('night:2026-12-06'), true)
  await store.addMarker('night:2026-12-06', 'scene night bunk availability')
  assert.deepEqual(written, [
    {
      kind: MEDIA_MARKER_KIND,
      target: 'night:2026-12-06',
      summary: 'scene night bunk availability',
    },
  ])
  assert.deepEqual(recs[0]?.values, [MEDIA_MARKER_KIND, 'night:2026-12-06'])
})

void test('every query of the store is a read: no insert, update, delete or DDL, and no private column', async () => {
  const { sql, recs } = fakeSql(JOEY_ANSWERS)
  const store = createMediaStore({ sql, audit: () => Promise.resolve() })
  await store.findPlayer('Joey Flopfish')
  await store.playerFacts(5, NOW)
  await store.lastNight()
  await store.nightPlayers('2026-12-06')
  await store.bigMoment('2026-12-06')
  await store.awayPlayers(NOW)
  await store.contractEvents(NOW)
  await store.hasMarker('x')
  await store.recentMarkers(3)
  await store.rosterNames()
  assert.ok(recs.length >= 12)
  for (const r of recs) {
    assert.match(r.text.trim(), /^(select|with)\b/i)
    assert.doesNotMatch(r.text, /\b(insert|update|delete|truncate|alter|drop|create)\b/i)
    assert.doesNotMatch(
      r.text,
      /\b(snapshot|override_note|gm_note|explanation|why|ceiling|no_sign)\b/i,
    )
  }
})

void test('the deal words are the site words', () => {
  assert.deepEqual(dealOf({ contract_type: 'two-way', cap_hit: 850_000, length_years: 1 }), {
    typeText: '2-way deal',
    capText: '$850K',
    termText: '1 season',
    seasons: 1,
  })
})

void test('renderSql (the dry run): values become SQL literals, quotes are doubled', () => {
  const strings = Object.assign(['select ', ' as a, ', ' as b, ', '::timestamptz as c'], {
    raw: [],
  }) as unknown as TemplateStringsArray
  assert.equal(
    renderSql(strings, [5, "O'Neil", '2026-12-07T00:00:00.000Z']),
    "select 5 as a, 'O''Neil' as b, '2026-12-07T00:00:00.000Z'::timestamptz as c",
  )
})
