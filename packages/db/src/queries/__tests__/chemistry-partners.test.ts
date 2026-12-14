/**
 * Partners block (`getPlayerPartners`, the PRT sheet on `/roster/[id]`): the pure builder with
 * fixture rows, and the SQL text. DB-free: the test reads the SQL; it does not run it. The SQL
 * was compared with hand SQL on the live database (task report).
 *
 * `../chemistry-partners.js` reaches the db client, which throws at import time without
 * DATABASE_URL. postgres.js connects lazily and nothing here queries, so a closed-port
 * placeholder is set.
 *
 * Run:
 *   pnpm --filter @eanhl/db build && \
 *   node --test packages/db/dist/queries/__tests__/chemistry-partners.test.js
 */

import test from 'node:test'
import assert from 'node:assert/strict'
import { PgDialect } from 'drizzle-orm/pg-core'

process.env.DATABASE_URL = 'postgresql://chemistry-partners-test:unused@127.0.0.1:1/unused'

const {
  buildPlayerPartners,
  partnerFromRow,
  partnerRate,
  partnersBaselineQuery,
  partnersQuery,
  PARTNERS_LIMIT,
  PARTNERS_MIN_GAMES,
} = await import('../chemistry-partners.js')

// ── The builder ─────────────────────────────────────────────────────────────────────────────

const row = (
  partnerId: number,
  games: number,
  extra: Partial<{
    wins: number
    losses: number
    otl: number
    pointsWith: number
    gamesWithout: number | null
    pointsWithout: number | null
  }> = {},
) => ({
  partnerId,
  gamertag: `P${String(partnerId)}`,
  games,
  wins: extra.wins ?? 0,
  losses: extra.losses ?? 0,
  otl: extra.otl ?? 0,
  pointsWith: extra.pointsWith ?? 0,
  gamesWithout: extra.gamesWithout === undefined ? 20 : extra.gamesWithout,
  pointsWithout: extra.pointsWithout === undefined ? 10 : extra.pointsWithout,
})

void test('the minimums and the limit are the task numbers', () => {
  assert.equal(PARTNERS_MIN_GAMES, 10)
  assert.equal(PARTNERS_LIMIT, 3)
})

void test('a partner row gets points a game with, and without only with 10+ games', () => {
  const full = partnerFromRow(
    row(2, 40, {
      wins: 25,
      losses: 12,
      otl: 3,
      pointsWith: 60,
      gamesWithout: 10,
      pointsWithout: 12,
    }),
  )
  assert.equal(full.pointsPerGameWith, 1.5)
  assert.equal(full.pointsPerGameWithout, 1.2)
  assert.deepEqual([full.wins, full.losses, full.otl], [25, 12, 3])

  const thin = partnerFromRow(row(3, 40, { gamesWithout: 9, pointsWithout: 30 }))
  assert.equal(thin.gamesWithout, 9)
  assert.equal(thin.pointsPerGameWithout, null, 'no rate under 10 games')

  // No "without" row at all (a partner in every game): zero games, no rate.
  const never = partnerFromRow(row(4, 40, { gamesWithout: null, pointsWithout: null }))
  assert.equal(never.gamesWithout, 0)
  assert.equal(never.pointsPerGameWithout, null)

  // Counts from the database can be strings.
  const str = partnerFromRow({
    partnerId: '5',
    gamertag: 'S',
    games: '12',
    wins: '6',
    losses: '5',
    otl: '1',
    pointsWith: '24',
    gamesWithout: '10',
    pointsWithout: '5',
  })
  assert.equal(str.partnerId, 5)
  assert.equal(str.pointsPerGameWith, 2)
  assert.equal(str.pointsPerGameWithout, 0.5)
})

void test('partnerRate: a rate from 10 games, not below', () => {
  assert.equal(partnerRate(9, 9), null)
  assert.equal(partnerRate(10, 10), 1)
  assert.equal(partnerRate(15, 20), 0.75)
})

void test('the block keeps the top 3 by games together, then the lower id', () => {
  const out = buildPlayerPartners({ games: 50, points: 75 }, [
    row(7, 20),
    row(2, 30),
    row(5, 20),
    row(9, 12),
    row(4, 45),
  ])
  assert.deepEqual(
    out.partners.map((p) => p.partnerId),
    [4, 2, 5],
  )
  assert.equal(out.games, 50)
  assert.equal(out.points, 75)
  assert.equal(out.pointsPerGame, 1.5)
})

void test('a partner under 10 games together is dropped', () => {
  const out = buildPlayerPartners({ games: 50, points: 50 }, [row(2, 9), row(3, 10)])
  assert.deepEqual(
    out.partners.map((p) => p.partnerId),
    [3],
  )
})

void test('a player under 10 counted games gets no partners', () => {
  const out = buildPlayerPartners({ games: 9, points: 9 }, [row(2, 12)])
  assert.deepEqual(out.partners, [])
  assert.equal(out.games, 9)
})

void test('no skater games: a zero baseline with no rate and no partners', () => {
  const none = buildPlayerPartners({ games: '0', points: null }, [])
  assert.deepEqual(none, { games: 0, points: 0, pointsPerGame: null, partners: [] })
  const missing = buildPlayerPartners(undefined, [])
  assert.deepEqual(missing, { games: 0, points: 0, pointsPerGame: null, partners: [] })
})

// ── The SQL text ────────────────────────────────────────────────────────────────────────────

const flat = (s: string) => s.replace(/\s+/g, ' ').trim()
const render = (q: Parameters<InstanceType<typeof PgDialect>['sqlToQuery']>[0]) => {
  const out = new PgDialect().sqlToQuery(q)
  return { text: flat(out.sql), params: out.params }
}

void test('SQL: the title, the mode, the player and the limits are parameters', () => {
  const { params } = render(partnersQuery(12, 3, '6s'))
  assert.deepEqual(params, [12, 3, '6s', 12, 10, 3])
  const noMode = render(partnersQuery(12, 3, null))
  assert.deepEqual(noMode.params, [12, 3, 12, 10, 3])
  assert.doesNotMatch(noMode.text, /game_mode/)
  assert.match(render(partnersQuery(12, 3, '6s')).text, /fm\.game_mode = \$3/)
  assert.deepEqual(render(partnersBaselineQuery(12, 3, '3s')).params, [12, 3, '3s'])
})

void test('SQL: skater rows only, no DNF game, no guest, no AI goalie', () => {
  const { text } = render(partnersQuery(12, 3, '6s'))
  assert.match(text, /fs\.is_goalie = false/)
  assert.match(text, /o\.is_goalie = false/)
  assert.match(text, /fm\.result in \('WIN', 'LOSS', 'OTL'\)/)
  assert.match(text, /p\.ai_goalie_side is null/)
  // The member condition: a guest has none of these rows.
  assert.match(text, /p\.pinned_to_roster/)
  assert.match(text, /from ea_member_season_stats e where e\.player_id = p\.id/)
  assert.match(text, /from historical_club_member_season_stats h where h\.player_id = p\.id/)
  assert.match(text, /o\.player_id <> \$4/)
  assert.match(text, /having count\(\*\) >= \$5/)
  assert.match(text, /limit \$6/)
})

void test('SQL: "without" is the focal games where the partner has no row, by alias', () => {
  const { text } = render(partnersQuery(12, 3, '6s'))
  assert.match(
    text,
    /where not exists \( select 1 from player_match_stats x where x\.match_id = f2\.game_key and x\.player_id = t\.partner_id \)/,
  )
})

void test('SQL: each column has its table alias, so the subquery cannot bind to the wrong table', () => {
  const columns = [
    'id',
    'result',
    'player_id',
    'match_id',
    'is_goalie',
    'ai_goalie_side',
    'game_title_id',
    'game_mode',
    'goals',
    'assists',
    'gamertag',
    'pinned_to_roster',
  ]
  for (const q of [partnersQuery(12, 3, '6s'), partnersBaselineQuery(12, 3, '6s')]) {
    const { text } = render(q)
    for (const column of columns) {
      // `as "gamertag"` is an output alias; every other use needs `alias.` in front.
      const stripped = text.replace(/ as "[A-Za-z]+"/g, '')
      const bare = new RegExp(`(?<![.\\w"])${column}(?![\\w"])`)
      assert.doesNotMatch(stripped, bare, `bare column ${column}`)
    }
  }
})
