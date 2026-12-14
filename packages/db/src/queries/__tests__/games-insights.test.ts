/**
 * Games page club insights: the SQL text of the two reads and the row mappers. DB-free: the test
 * reads the SQL; it does not run it. `../games-insights.js` reaches the db client, which throws at
 * import time without DATABASE_URL; postgres.js connects lazily, so a closed-port placeholder is set.
 *
 * Run:
 *   pnpm --filter @eanhl/db build && \
 *   node --test packages/db/dist/queries/__tests__/games-insights.test.js
 */

import test from 'node:test'
import assert from 'node:assert/strict'
import { PgDialect } from 'drizzle-orm/pg-core'

process.env.DATABASE_URL = 'postgresql://games-insights-test:unused@127.0.0.1:1/unused'

const {
  insightPlayerGamesQuery,
  insightClubGamesQuery,
  insightPlayerGameFromRow,
  insightClubGameFromRow,
} = await import('../games-insights.js')

const flat = (s: string) => s.replace(/\s+/g, ' ').trim()
const render = (q: ReturnType<typeof insightPlayerGamesQuery>) => {
  const r = new PgDialect().sqlToQuery(q)
  return { text: flat(r.sql), params: r.params }
}
const playerQuery = () => render(insightPlayerGamesQuery({ gameTitleId: 3, gameMode: '6s' }))
const clubQuery = () => render(insightClubGamesQuery({ gameTitleId: 3, gameMode: '6s' }))

void test('player SQL: DNF, goalies, AI goalies and non-members are left out', () => {
  const { text, params } = playerQuery()
  assert.ok(text.includes("m.result <> 'DNF'"))
  assert.ok(text.includes('not s.is_goalie'))
  assert.ok(text.includes('p.ai_goalie_side is null'))
  assert.ok(text.includes('ea_member_season_stats'), 'MEMBER_CONDITION is applied')
  assert.ok(text.includes('m.game_title_id = $1'))
  assert.ok(text.includes('m.game_mode = $2'))
  assert.ok(text.endsWith('order by m.played_at, m.id, p.id'))
  assert.deepEqual(params, [3, '6s'])
})

void test('player SQL: mode 3s is a parameter', () => {
  const { params } = render(insightPlayerGamesQuery({ gameTitleId: 7, gameMode: '3s' }))
  assert.deepEqual(params, [7, '3s'])
})

void test('club SQL: DNF out, title and mode are parameters, oldest first', () => {
  const { text, params } = clubQuery()
  assert.ok(text.includes("m.result <> 'DNF'"))
  assert.ok(text.includes('m.game_title_id = $1'))
  assert.ok(text.includes('m.game_mode = $2'))
  assert.ok(text.endsWith('order by m.played_at, m.id'))
  assert.deepEqual(params, [3, '6s'])
})

void test('SQL: every column is qualified with m, s or p (no bare columns)', () => {
  for (const { text } of [playerQuery(), clubQuery()]) {
    for (const col of [
      'result',
      'game_mode',
      'game_title_id',
      'played_at',
      'goals',
      'is_goalie',
      'ai_goalie_side',
      'pp_goals',
      'pp_opportunities',
    ]) {
      const bare = new RegExp(`(?<![\\w."])${col}(?![\\w"])`, 'g')
      for (const mt of text.matchAll(bare)) {
        // Allowed: preceded by an alias dot, an `as "..."` alias or a quoted name.
        const before = text.slice(Math.max(0, (mt.index ?? 0) - 2), mt.index)
        assert.ok(before.endsWith('.'), `bare column "${col}" in: ${text}`)
      }
    }
  }
})

void test('player row mapper: strings become numbers, dates become ISO text', () => {
  const g = insightPlayerGameFromRow({
    playerId: '5',
    name: 'Stick',
    matchId: '900',
    playedAt: new Date('2026-12-01T03:00:00Z'),
    opponentName: 'Rivals',
    goals: '1',
    assists: '2',
    shots: '3',
    hits: '4',
    takeawaysInt: '6',
    giveaways: '1',
    plusMinus: '-2',
  })
  assert.deepEqual(g, {
    playerId: 5,
    name: 'Stick',
    matchId: 900,
    playedAt: '2026-12-01T03:00:00.000Z',
    opponentName: 'Rivals',
    goals: 1,
    assists: 2,
    shots: 3,
    hits: 4,
    takeawaysInt: 6,
    giveaways: 1,
    plusMinus: -2,
  })
})

void test('the SQL sums takeaways and interceptions into takeawaysInt', () => {
  assert.ok(playerQuery().text.includes('(s.takeaways + s.interceptions) as "takeawaysInt"'))
})

void test('club row mapper: strings become numbers', () => {
  const g = insightClubGameFromRow({
    matchId: '10',
    playedAt: '2026-12-02T00:00:00Z',
    opponentName: 'X',
    result: 'OTL',
    scoreFor: '2',
    scoreAgainst: '3',
    shotsFor: '30',
    shotsAgainst: '25',
    hitsFor: '40',
    ppGoals: '1',
    ppOpportunities: '4',
  })
  assert.equal(g.matchId, 10)
  assert.equal(g.result, 'OTL')
  assert.equal(g.shotsFor, 30)
  assert.equal(g.ppOpportunities, 4)
  assert.equal(g.playedAt, '2026-12-02T00:00:00Z')
})
