import test from 'node:test'
import assert from 'node:assert/strict'
import { PgDialect } from 'drizzle-orm/pg-core'

process.env.DATABASE_URL = 'postgresql://ready-ping-test:unused@127.0.0.1:1/unused'
const { readyPingMembersQuery, winStreakFromResults, winStreakResultsQuery } =
  await import('../ready-ping.js')
const flat = (s: string) => s.replace(/\s+/g, ' ')

void test('tag list: members only, no AI goalies, with a game in the title', () => {
  const q = new PgDialect().sqlToQuery(readyPingMembersQuery(7))
  const s = flat(q.sql)
  assert.match(s, /where p\.ai_goalie_side is null and \(/)
  // The member rule of the site (a player page), not "anyone with a game".
  assert.match(s, /p\.pinned_to_roster/)
  assert.match(s, /exists \(select 1 from ea_member_season_stats e where e\.player_id = p\.id\)/)
  assert.match(
    s,
    /exists \(select 1 from historical_club_member_season_stats h where h\.player_id = p\.id\)/,
  )
  // At least one game of the title.
  assert.match(
    s,
    /and exists \(select 1 from player_match_stats s2 join matches m2 on m2\.id = s2\.match_id where s2\.player_id = p\.id and m2\.game_title_id = \$2\)/,
  )
  assert.deepEqual(q.params, [7, 7])
  // The Discord ID: sign-in first, then the manual one.
  assert.match(s, /coalesce\( ?\( ?select a\.account_id from user_player_claims c/)
})

void test('win streak: consecutive wins from the newest game, DNF skipped', () => {
  assert.equal(winStreakFromResults([]), 0)
  assert.equal(winStreakFromResults(['LOSS', 'WIN', 'WIN']), 0)
  assert.equal(winStreakFromResults(['OTL', 'WIN']), 0)
  assert.equal(winStreakFromResults(['WIN', 'WIN', 'WIN', 'LOSS', 'WIN']), 3)
  // A DNF is skipped: it neither counts nor breaks the streak.
  assert.equal(winStreakFromResults(['DNF', 'WIN', 'DNF', 'WIN', 'LOSS']), 2)
  assert.equal(winStreakFromResults(['DNF', 'DNF']), 0)
  assert.equal(winStreakFromResults(['DNF', 'LOSS', 'WIN']), 0)
})

void test('win streak query: one title, newest first, read-only select', () => {
  const q = new PgDialect().sqlToQuery(winStreakResultsQuery(7))
  const s = flat(q.sql)
  assert.match(
    s,
    /^select result from matches where game_title_id = \$1 order by played_at desc, id desc limit \d+$/,
  )
  assert.deepEqual(q.params, [7])
})
