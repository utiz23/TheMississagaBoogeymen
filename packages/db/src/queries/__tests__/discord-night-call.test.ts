/**
 * SQL-shape pins for the call check queries, and migration 0096 against the Drizzle table. No database.
 *   pnpm --filter @eanhl/db build
 *   node --test packages/db/dist/queries/__tests__/discord-night-call.test.js
 * (The db test glob does not reach this folder: run the file by name.)
 */
import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { PgDialect, getTableConfig } from 'drizzle-orm/pg-core'

process.env.DATABASE_URL = 'postgresql://discord-night-call-test:unused@127.0.0.1:1/unused'

const q = await import('../discord-night-call.js')
const { discordNightCall, DISCORD_NIGHT_CALL_STATES } = await import('../../schema/index.js')
const dialect = new PgDialect()
const flat = (s: string) => s.replace(/\s+/g, ' ')
const shape = (s: Parameters<PgDialect['sqlToQuery']>[0]) => {
  const out = dialect.sqlToQuery(s)
  return { sql: flat(out.sql), params: out.params }
}

void test('read: one row by its fixed id, only the four columns', () => {
  const { sql } = shape(q.getNightCallRowSql())
  assert.match(
    sql,
    /select c\.match_id, c\.state, c\.since, c\.refreshed_at from discord_night_call c where c\.id = 1/,
  )
})

void test('write: one upsert on the fixed id; since is kept when the game and state are unchanged, except for left', () => {
  const { sql, params } = shape(
    q.upsertNightCallSql({
      matchId: 42,
      state: 'left',
      since: new Date('2026-12-20T03:30:00Z'),
      at: new Date('2026-12-20T03:31:00Z'),
    }),
  )
  assert.match(
    sql,
    /insert into discord_night_call as c \(id, match_id, state, since, refreshed_at\) values \(1, /,
  )
  assert.match(sql, /on conflict \(id\) do update set/)
  assert.match(
    sql,
    /since = case when c\.match_id = excluded\.match_id and c\.state = excluded\.state and c\.state <> 'left' then c\.since else excluded\.since end/,
  )
  assert.match(sql, /refreshed_at = excluded\.refreshed_at/)
  assert.deepEqual(params, [42, 'left', '2026-12-20T03:30:00.000Z', '2026-12-20T03:31:00.000Z'])
})

void test('latest game: active title, any result, newest first, the news desk night key', () => {
  const { sql } = shape(q.latestGameSql())
  assert.match(sql, /join game_titles g on g\.id = m\.game_title_id and g\.is_active/)
  assert.match(sql, /order by m\.played_at desc, m\.id desc limit 1/)
  assert.match(sql, /at time zone 'America\/Edmonton'\) - interval '6 hours'\)::date/)
  assert.doesNotMatch(sql, /result/, 'a DNF counts: the same game as the night clock')
})

void test('linked players: humans only, sign-in id first then the manual id, every table aliased', () => {
  const { sql, params } = shape(q.callGameUserIdsSql(77))
  assert.match(sql, /p\.ai_goalie_side is null/)
  assert.match(sql, /pms\.match_id = \$1/)
  assert.deepEqual(params, [77])
  assert.match(sql, /coalesce\( ?\(select a\.account_id from user_player_claims c join accounts a/)
  assert.match(sql, /c\.player_id = p\.id/)
  assert.match(sql, /\) as discord_user_id/)
})

void test('migration 0096 matches the Drizzle table: one row (primary key + check), states, no extra columns', () => {
  const mig = readFileSync(
    new URL('../../../migrations/0096_discord_night_call.sql', import.meta.url),
    'utf8',
  )
  const cfg = getTableConfig(discordNightCall)
  assert.equal(cfg.name, 'discord_night_call')
  assert.deepEqual(
    cfg.columns.map((c) => c.name),
    ['id', 'match_id', 'state', 'since', 'refreshed_at'],
  )
  for (const c of cfg.columns) assert.ok(mig.includes(`"${c.name}"`), c.name)
  assert.match(mig, /CREATE TABLE IF NOT EXISTS "discord_night_call"/)
  assert.match(mig, /"id" smallint PRIMARY KEY DEFAULT 1 NOT NULL/)
  assert.match(mig, /CONSTRAINT "discord_night_call_single_row"\s+CHECK \("id" = 1\)/)
  for (const s of DISCORD_NIGHT_CALL_STATES) assert.ok(mig.includes(`'${s}'`), s)
  assert.deepEqual([...DISCORD_NIGHT_CALL_STATES], ['in_call', 'left', 'unknown'])
  assert.deepEqual(cfg.checks.map((c) => c.name).sort(), [
    'discord_night_call_single_row',
    'discord_night_call_state_check',
  ])
  assert.doesNotMatch(mig.replace(/^--.*$/gm, ''), /GRANT|DROP|ALTER|DELETE|UPDATE/i)
})
