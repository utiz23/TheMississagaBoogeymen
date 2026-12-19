/**
 * SQL-shape pins for the night card queries, and the migration against the Drizzle table. No database.
 *   pnpm --filter @eanhl/db build
 *   node --test packages/db/dist/queries/__tests__/discord-night-posts.test.js
 * (The db test glob does not reach this folder: run the file by name.)
 */
import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { PgDialect } from 'drizzle-orm/pg-core'
import { getTableConfig } from 'drizzle-orm/pg-core'

process.env.DATABASE_URL = 'postgresql://discord-night-posts-test:unused@127.0.0.1:1/unused'

const q = await import('../discord-night-posts.js')
const { discordNightPosts, DISCORD_NIGHT_KINDS, DISCORD_NIGHT_STATUSES } =
  await import('../../schema/index.js')
const dialect = new PgDialect()
const flat = (s: string) => s.replace(/\s+/g, ' ')
const shape = (s: Parameters<PgDialect['sqlToQuery']>[0]) => {
  const out = dialect.sqlToQuery(s)
  return { sql: flat(out.sql), params: out.params }
}

void test('candidates: active title, a counted game, after since, no auto row or a failed one under the cap', () => {
  const { sql, params } = shape(
    q.discordNightCandidatesSql({ since: new Date('2026-12-18T20:00:00Z') }),
  )
  assert.match(sql, /join game_titles g on g\.id = m\.game_title_id and g\.is_active/)
  assert.match(sql, /count\(\*\) filter \(where m\.result <> 'DNF'\) > 0/)
  assert.match(sql, /having max\(m\.played_at\) > \$\d+::timestamptz/)
  assert.ok(params.includes('2026-12-18T20:00:00.000Z'))
  assert.ok(params.every((p) => !(p instanceof Date)))
  // One auto row per night AND last counted game: a night with more games after an early card is back.
  assert.match(
    sql,
    /left join discord_night_posts a on a\.kind = 'auto' and a\.night = n\.night and a\.covers_until = n\.last_counted_end/,
  )
  assert.match(sql, /max\(m\.played_at\) filter \(where m\.result <> 'DNF'\) as last_counted_end/)
  assert.match(sql, /where a\.id is null or \( ?a\.status = 'failed' and a\.attempts < 3 ?\)/)
  // The night key is the news desk's rule: America/Edmonton, minus 6 hours.
  assert.match(sql, /at time zone 'America\/Edmonton'\) - interval '6 hours'\)::date/)
  // The article wait reads only the real (non-test) night job.
  assert.match(
    sql,
    /j\.kind = 'night' and j\.job_key = to_char\(n\.night, 'YYYY-MM-DD'\) and not j\.is_test/,
  )
  // A posted manual card that already covers the last counted game ends the auto card.
  assert.match(
    sql,
    /mp\.kind = 'manual' and mp\.status = 'posted' and mp\.night = n\.night and mp\.covers_until >= n\.last_counted_end/,
  )
})

void test('candidates: every table is aliased (no unqualified column binds to the wrong table)', () => {
  const { sql } = shape(q.discordNightCandidatesSql({ since: new Date(0) }))
  // The correlated subqueries use their own aliases j and mp and refer to n.
  assert.match(sql, /from news_jobs j/)
  assert.match(sql, /from discord_night_posts mp/)
  assert.doesNotMatch(sql, /\bfrom news_jobs where\b/)
})

void test('claim auto: insert pending, or flip only a failed row under the cap', () => {
  const { sql, params } = shape(q.claimNightAutoSql('2026-12-18', '2026-12-19T05:00:00.000Z'))
  assert.match(
    sql,
    /insert into discord_night_posts \(night, kind, status, attempts, covers_until\) values \(\$1::date, 'auto', 'pending', 1, \$2::timestamptz\)/,
  )
  assert.deepEqual(params, ['2026-12-18', '2026-12-19T05:00:00.000Z'])
  assert.match(sql, /on conflict \(night, covers_until\) where kind = 'auto' do update/)
  assert.match(sql, /attempts = discord_night_posts\.attempts \+ 1/)
  assert.match(
    sql,
    /where discord_night_posts\.status = 'failed' and discord_night_posts\.attempts < 3/,
  )
  assert.match(sql, /returning id/)
})

void test('request manual: one open manual row; a second request inserts nothing', () => {
  const { sql, params } = shape(q.requestManualNightSql('2026-12-18', '123456789012345678'))
  assert.match(
    sql,
    /values \(\$1::date, 'manual', 'requested', 0, \$2\) on conflict \(kind\) where kind = 'manual' and status in \('requested', 'pending'\) do nothing returning id/,
  )
  assert.deepEqual(params, ['2026-12-18', '123456789012345678'])
})

void test('claim manual: only a requested row flips to pending', () => {
  const { sql, params } = shape(q.claimManualNightSql(7, '2026-12-19T05:00:00.000Z'))
  assert.match(sql, /set status = 'pending', attempts = discord_night_posts\.attempts \+ 1/)
  assert.match(sql, /covers_until = \$1::timestamptz/)
  assert.match(
    sql,
    /where discord_night_posts\.id = \$2 and discord_night_posts\.status = 'requested' returning id/,
  )
  assert.deepEqual(params, ['2026-12-19T05:00:00.000Z', 7])
})

void test('superseded cards: only posted AUTO cards of an earlier game, never manual, not deleted twice', () => {
  const { sql, params } = shape(
    q.listSupersededAutoCardsSql('2026-12-18', '2026-12-19T05:00:00.000Z'),
  )
  assert.match(sql, /where p\.kind = 'auto' and p\.status = 'posted' and p\.night = \$1::date/)
  assert.match(sql, /p\.covers_until < \$2::timestamptz/)
  assert.match(sql, /p\.deleted_at is null and p\.discord_message_id is not null/)
  assert.doesNotMatch(sql, /'manual'/)
  assert.deepEqual(params, ['2026-12-18', '2026-12-19T05:00:00.000Z'])
})

void test('requested list: manual rows still waiting, oldest first', () => {
  const { sql } = shape(q.listRequestedNightPostsSql())
  assert.match(sql, /where p\.kind = 'manual' and p\.status = 'requested' order by p\.id/)
})

void test('stale manual rows: requested expires, pending is "outcome unknown" and never retried', () => {
  const { sql, params } = shape(
    q.settleStaleManualNightSql({
      requestedBefore: new Date('2026-12-19T01:00:00Z'),
      pendingBefore: new Date('2026-12-19T02:00:00Z'),
    }),
  )
  assert.match(sql, /set status = 'skipped'/)
  assert.match(sql, /when 'requested' then 'request expired' else 'outcome unknown, not retried'/)
  assert.match(sql, /discord_night_posts\.kind = 'manual'/)
  assert.match(sql, /status = 'requested' and discord_night_posts\.created_at < \$1::timestamptz/)
  assert.match(sql, /status = 'pending' and discord_night_posts\.updated_at < \$2::timestamptz/)
  assert.deepEqual(params, ['2026-12-19T01:00:00.000Z', '2026-12-19T02:00:00.000Z'])
})

void test('latest counted night: the latest counted game of the active title, its night, the last end of that night', () => {
  const { sql } = shape(q.latestCountedNightSql())
  assert.match(sql, /where m\.result <> 'DNF' order by m\.played_at desc, m\.id desc limit 1/)
  assert.match(sql, /join game_titles g2 on g2\.id = m2\.game_title_id and g2\.is_active/)
  assert.match(sql, /select max\(m2\.played_at\)/)
})

void test("night article: the real night job's article, not deleted, not a test", () => {
  const { sql, params } = shape(q.nightArticleSlugSql('2026-12-18'))
  assert.match(sql, /join news_jobs j on j\.id = i\.job_id/)
  assert.match(sql, /j\.kind = 'night' and j\.job_key = \$1 and not j\.is_test/)
  assert.match(
    sql,
    /i\.kind = 'article' and not i\.is_test and i\.deleted_at is null and i\.slug is not null/,
  )
  assert.deepEqual(params, ['2026-12-18'])
})

void test('card reads: games of the active title in play order; players join every position and mode', () => {
  const games = shape(q.listNightCardGamesSql('2026-12-18'))
  assert.match(games.sql, /join game_titles g on g\.id = m\.game_title_id and g\.is_active/)
  assert.match(
    games.sql,
    /to_char\(\(\(m\.played_at at time zone 'America\/Edmonton'\) - interval '6 hours'\)::date, 'YYYY-MM-DD'\) = \$1/,
  )
  assert.match(games.sql, /order by m\.played_at, m\.id$/)
  const players = shape(q.listNightCardPlayersSql([11, 12, 13]))
  assert.match(players.sql, /from player_match_stats pms join players p on p\.id = pms\.player_id/)
  assert.match(
    players.sql,
    /pms\.match_id in \(\$1, \$2, \$3\) group by pms\.player_id, p\.gamertag, p\.ai_goalie_side/,
  )
  // The AI-goalie flag comes along (the builder drops those rows); the SQL does not filter on it.
  assert.match(players.sql, /\(p\.ai_goalie_side is not null\) as ai_goalie/)
  assert.doesNotMatch(players.sql, /ai_goalie_side is null/)
  // No position or match-type filter: every position and both modes count.
  assert.doesNotMatch(players.sql, /position|is_goalie|game_mode/)
})

// ── The migration agrees with the Drizzle table ─────────────────────────────────────────────────

const sqlText = readFileSync(
  new URL('../../../migrations/0095_discord_night_posts.sql', import.meta.url),
  'utf8',
)
const code = sqlText
  .split('\n')
  .filter((l) => !l.trimStart().startsWith('--'))
  .join('\n')

void test('migration 0095: every column of the Drizzle table is in the CREATE TABLE', () => {
  const m = /CREATE TABLE IF NOT EXISTS "discord_night_posts" \(([\s\S]*?)\n\);/.exec(code)
  assert.ok(m !== null, 'no CREATE TABLE')
  const block = m[1]!
  const cfg = getTableConfig(discordNightPosts)
  assert.equal(cfg.name, 'discord_night_posts')
  for (const c of cfg.columns) assert.match(block, new RegExp(`"${c.name}" `), `column ${c.name}`)
  assert.match(block, /"id" bigserial PRIMARY KEY NOT NULL/)
  assert.match(block, /"night" date NOT NULL/)
  assert.match(block, /"attempts" integer DEFAULT 0 NOT NULL/)
})

void test('migration 0095: the CHECK lists equal the constants', () => {
  const list = (v: readonly string[]) => v.map((x) => `'${x}'`).join(', ')
  assert.ok(code.includes(`CHECK ("kind" IN (${list(DISCORD_NIGHT_KINDS)}))`))
  assert.ok(code.includes(`CHECK ("status" IN (${list(DISCORD_NIGHT_STATUSES)}))`))
})

void test('migration 0095: the two limits are partial unique indexes, the same as the Drizzle table', () => {
  assert.match(
    code,
    /CREATE UNIQUE INDEX IF NOT EXISTS "discord_night_posts_auto_night_uniq"\s+ON "discord_night_posts" \("night", "covers_until"\)\s+WHERE "kind" = 'auto';/,
  )
  assert.match(
    code,
    /CREATE UNIQUE INDEX IF NOT EXISTS "discord_night_posts_manual_open_uniq"\s+ON "discord_night_posts" \("kind"\)\s+WHERE "kind" = 'manual' AND "status" IN \('requested', 'pending'\);/,
  )
  const names = getTableConfig(discordNightPosts).indexes.map((i) => i.config.name)
  assert.ok(names.includes('discord_night_posts_auto_night_uniq'))
  assert.ok(names.includes('discord_night_posts_manual_open_uniq'))
})

void test('migration 0095: idempotent, one transaction, adds only', () => {
  assert.match(code, /^\s*BEGIN;/m)
  assert.match(code, /^\s*COMMIT;/m)
  assert.doesNotMatch(code, /\b(DROP|DELETE|TRUNCATE|UPDATE|INSERT)\b/i)
  assert.doesNotMatch(code, /\bGRANT\b/i)
  for (const stmt of code.match(/CREATE (UNIQUE )?(TABLE|INDEX)[^\n]*/g) ?? []) {
    assert.match(stmt, /IF NOT EXISTS/, stmt)
  }
})
