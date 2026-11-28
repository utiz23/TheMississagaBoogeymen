/**
 * The nav's Roster menu query (`listRosterMenuMembers`): it must list every
 * team member with a player page (MEMBER_CONDITION), mark who is current for
 * the asked title, and leave out the AI goalies. DB-free: the test reads the
 * SQL text, it does not run it.
 *
 * `../club-members.js` reaches the db client, which throws at import time
 * without DATABASE_URL; postgres.js connects lazily, so a closed-port
 * placeholder is set and never dialled.
 *
 * Run:
 *   pnpm --filter @eanhl/db build && \
 *   node --test packages/db/dist/queries/__tests__/roster-menu-members.test.js
 */

import test from 'node:test'
import assert from 'node:assert/strict'
import { PgDialect } from 'drizzle-orm/pg-core'

process.env.DATABASE_URL = 'postgresql://roster-menu-test:unused@127.0.0.1:1/unused'

const { rosterMenuMembersQuery, MEMBER_CONDITION } = await import('../club-members.js')

const dialect = new PgDialect()
const squash = (text: string) => text.replace(/\s+/g, ' ').trim()

void test('the menu lists every member, not only the asked title', () => {
  const { sql, params } = dialect.sqlToQuery(rosterMenuMembersQuery(27))
  const text = squash(sql)
  const member = squash(dialect.sqlToQuery(MEMBER_CONDITION).sql)
  // The WHERE clause is the shared member rule, unchanged.
  assert.ok(text.includes(`where p.ai_goalie_side is null and ${member} order by`), text)
  // The title id appears once, and only inside the is_current column.
  assert.deepEqual(params, [27])
  const whereAt = text.indexOf(' where p.ai_goalie_side')
  assert.ok(text.indexOf('e.game_title_id') < whereAt, 'title filter is in the select list')
  assert.ok(!text.slice(whereAt).includes('game_title_id = '), 'no title filter in WHERE')
})

void test('current members come first, then A-Z by gamertag', () => {
  const text = squash(dialect.sqlToQuery(rosterMenuMembersQuery(27)).sql)
  assert.match(text, /\) as is_current from players p/)
  assert.match(text, /order by is_current desc, lower\(p\.gamertag\)$/)
  assert.match(text, /p\.pinned_to_roster or exists \( select 1 from ea_member_season_stats e/)
})

void test('AI goalies stay out', () => {
  const text = squash(dialect.sqlToQuery(rosterMenuMembersQuery(27)).sql)
  assert.match(text, /where p\.ai_goalie_side is null and /)
})
