/**
 * The AI fill-in roster read (`listAiRoster`, page `/roster/ai`): the SQL text and the row
 * mapper, DB-free. The test reads the SQL; it does not run it.
 *
 * `../ai-roster.js` reaches the db client, which throws at import time without DATABASE_URL.
 * postgres.js connects lazily and nothing here queries, so a closed-port placeholder is set.
 *
 * Run:
 *   pnpm --filter @eanhl/db build && \
 *   node --test packages/db/dist/queries/__tests__/ai-roster.test.js
 */

import test from 'node:test'
import assert from 'node:assert/strict'
import { PgDialect } from 'drizzle-orm/pg-core'

process.env.DATABASE_URL = 'postgresql://ai-roster-test:unused@127.0.0.1:1/unused'

const { aiRosterQuery, aiRosterFromRow } = await import('../ai-roster.js')

const flat = (s: string) => s.replace(/\s+/g, ' ').trim()
const query = () => {
  const q = new PgDialect().sqlToQuery(aiRosterQuery(27))
  return { text: flat(q.sql), params: q.params }
}

/** A raw row with no deal and no stats: every joined column is null. */
const bare = {
  roster_player_id: null,
  gamertag: null,
  jersey_number: null,
  ai_goalie_side: null,
  games_played: null,
  id: null,
  player_id: null,
  is_ai: null,
  ai_side: null,
  ai_position: null,
  signed_season_id: null,
  contract_type: null,
  cap_hit: null,
  length_years: null,
  signed_title_id: null,
  signed_title_name: null,
  signed_title_order: null,
  proposed_by: null,
  approved_at: null,
} as const

const deal = {
  id: '41',
  is_ai: true,
  signed_season_id: '30',
  contract_type: 'two-way',
  cap_hit: '850000',
  length_years: '1',
  signed_title_id: 3,
  signed_title_name: 'NHL 27',
  signed_title_order: '27',
  proposed_by: 'gm',
  approved_at: '2026-11-29T20:00:00Z',
} as const

void test('the list is the AI goalies plus every other approved AI deal', () => {
  const { text } = query()
  // Arm 1: every AI goalie, with or without an approved deal.
  assert.match(
    text,
    /from players g left join player_contracts gc on gc\.player_id = g\.id and gc\.status = 'approved' where g\.ai_goalie_side is not null/,
  )
  // Arm 2: approved AI deals of everybody else (an AI skater has no players row).
  assert.match(
    text,
    /from player_contracts sc left join players sp on sp\.id = sc\.player_id where sc\.status = 'approved' and sc\.is_ai and sp\.ai_goalie_side is null/,
  )
  assert.match(text, / union all /)
})

void test('no proposal, no replaced deal and no private column is read', () => {
  const { text } = query()
  assert.doesNotMatch(text, /'proposed'|'replaced'/)
  assert.doesNotMatch(text, /gm_note/)
  assert.doesNotMatch(text, /explanation/)
  assert.doesNotMatch(text, /\bwhy\b/)
  assert.doesNotMatch(text, /replaced_at/)
})

void test('games come from the precomputed all-modes total of the asked title only', () => {
  const { text, params } = query()
  assert.match(
    text,
    /left join player_game_title_stats s on s\.player_id = p\.id and s\.game_title_id = \$1 and s\.game_mode is null/,
  )
  // The title id is the only parameter, and nothing is counted on read.
  assert.deepEqual(params, [27])
  assert.doesNotMatch(text, /count\(|sum\(|group by/)
})

void test('read only: one select, goalies first, then A-Z by name', () => {
  const { text } = query()
  assert.match(text, /^select /)
  assert.doesNotMatch(text, /\b(insert|update|delete)\b/)
  assert.match(
    text,
    /order by \(p\.ai_goalie_side is null\), lower\(coalesce\(p\.gamertag, c\.ai_name\)\)$/,
  )
})

void test('row mapper: an AI goalie with a deal and a games total', () => {
  const row = aiRosterFromRow({
    ...bare,
    ...deal,
    roster_player_id: '229',
    player_id: '229',
    gamertag: 'Matteo Lehmann',
    jersey_number: '31',
    ai_goalie_side: 'home',
    games_played: '15',
  })
  assert.equal(row.playerId, 229)
  assert.equal(row.name, 'Matteo Lehmann')
  assert.equal(row.jerseyNumber, 31)
  assert.equal(row.goalieSide, 'home')
  assert.equal(row.gamesPlayed, 15)
  const d = row.deal
  assert.ok(d !== null, 'the deal is read')
  assert.equal(d.id, 41)
  assert.equal(d.playerId, 229)
  assert.equal(d.isAi, true)
  assert.equal(d.aiGoalieSide, 'home')
  assert.equal(d.capHit, 850000)
  assert.equal(d.lengthYears, 1)
  assert.equal(d.contractType, 'two-way')
  assert.equal(d.signedTitleOrder, 27)
})

void test('row mapper: an AI skater has no players row and no games total', () => {
  const row = aiRosterFromRow({
    ...bare,
    ...deal,
    gamertag: 'Nagy',
    jersey_number: 4,
    ai_side: 'away',
    ai_position: 'RD',
  })
  assert.equal(row.playerId, null)
  assert.equal(row.name, 'Nagy')
  assert.equal(row.goalieSide, null)
  assert.equal(row.gamesPlayed, null)
  const d = row.deal
  assert.ok(d !== null, 'the deal is read')
  assert.equal(d.playerId, null)
  assert.equal(d.aiSide, 'away')
  assert.equal(d.aiPosition, 'RD')
  assert.equal(d.jerseyNumber, 4)
})

void test('row mapper: an AI goalie with no approved deal keeps his row, with a null deal', () => {
  const row = aiRosterFromRow({
    ...bare,
    roster_player_id: 230,
    gamertag: 'Jonas Wagner',
    ai_goalie_side: 'away',
    games_played: 0,
  })
  assert.equal(row.playerId, 230)
  assert.equal(row.deal, null)
  assert.equal(row.gamesPlayed, 0)
  assert.equal(row.jerseyNumber, null)
})

void test('row mapper: the deal carries no private field', () => {
  const row = aiRosterFromRow({
    ...bare,
    ...deal,
    gamertag: 'Petrov',
    // A careless caller could hand these over; they must not come out.
    ...({ gm_note: 'private', why: 'private', explanation: 'private' } as object),
  })
  assert.ok(!JSON.stringify(row).includes('private'))
})
