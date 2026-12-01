/**
 * Bot memory, rollout step 2 (plan task C7): SQL shapes and pure helpers of the claim queries.
 * No real database: SQL is rendered with the dialect, and the async paths run against a fake
 * executor.
 *   pnpm --filter @eanhl/db build
 *   node --test packages/db/dist/queries/__tests__/news-memory-claims.test.js
 */
import test from 'node:test'
import assert from 'node:assert/strict'
import { PgDialect } from 'drizzle-orm/pg-core'
import type { ClaimTrustUpdate } from '../../news/memory/index.js'

process.env.DATABASE_URL = 'postgresql://news-test:unused@127.0.0.1:1/unused'

const q = await import('../news-memory-claims.js')
const { db } = await import('../../client.js')
const dialect = new PgDialect()
const flat = (s: string) => s.replace(/\s+/g, ' ').trim()
const render = (s: Parameters<typeof dialect.sqlToQuery>[0]) => dialect.sqlToQuery(s)
const text = (s: Parameters<typeof dialect.sqlToQuery>[0]) => flat(render(s).sql)
const NOW = new Date('2026-11-29T18:00:00Z')

/** Runs `fn` with the given members of `db` replaced; restores them after. */
async function withDb<T>(patch: Record<string, unknown>, fn: () => Promise<T>): Promise<T> {
  const target = db as unknown as Record<string, unknown>
  const saved = Object.fromEntries(Object.keys(patch).map((k) => [k, target[k]]))
  Object.assign(target, patch)
  try {
    return await fn()
  } finally {
    Object.assign(target, saved)
  }
}

const boom = () => {
  throw new Error('the database was called')
}

// ── Switches ─────────────────────────────────────────────────────────────────

void test('claim switches SQL reads both columns of the single settings row', () => {
  assert.equal(
    text(q.claimSwitchesSql()),
    'select claims_extract, claims_to_writers from news_memory_settings where id = 1',
  )
})

void test('getClaimSwitches: both false on a missing row, a missing column or an error; true only on a clear true', async () => {
  const none = await withDb({ execute: () => Promise.resolve([]) }, () => q.getClaimSwitches())
  assert.deepEqual(none, { extract: false, toWriters: false })
  const err = await withDb({ execute: () => Promise.reject(new Error('column missing')) }, () =>
    q.getClaimSwitches(),
  )
  assert.deepEqual(err, { extract: false, toWriters: false })
  const odd = await withDb(
    { execute: () => Promise.resolve([{ claims_extract: 't', claims_to_writers: null }]) },
    () => q.getClaimSwitches(),
  )
  assert.deepEqual(odd, { extract: false, toWriters: false })
  const mixed = await withDb(
    { execute: () => Promise.resolve([{ claims_extract: true, claims_to_writers: false }]) },
    () => q.getClaimSwitches(),
  )
  assert.deepEqual(mixed, { extract: true, toWriters: false })
})

// ── Open claims ──────────────────────────────────────────────────────────────

void test('loadOpenClaims asks for kind claim, trust claim or contradicted, not expired, newest first, limit 500', async () => {
  let built = ''
  let params: unknown[] = []
  const chain = {
    from: () => chain,
    where: (w: unknown) => {
      const r = render(w as Parameters<typeof dialect.sqlToQuery>[0])
      built = flat(r.sql)
      params = r.params
      return chain
    },
    orderBy: () => chain,
    limit: (n: number) => {
      params.push(`limit:${n}`)
      return Promise.resolve([])
    },
  }
  const r = await withDb({ select: () => chain }, () => q.loadOpenClaims(NOW))
  assert.deepEqual(r, [])
  assert.match(built, /"kind" in \(\$\d+\)/)
  assert.match(built, /"trust" in \(\$\d+, \$\d+\)/)
  assert.match(built, /"expires_at" is null or "news_memory_events"\."expires_at" > /)
  assert.ok(params.includes('claim'))
  assert.ok(params.includes('contradicted'))
  assert.ok(!params.includes('confirmed') && !params.includes('rejected'))
  assert.ok(params.includes('limit:500'))
})

// ── Evidence ─────────────────────────────────────────────────────────────────

const CLAIMS = [
  { id: 11, playerId: 7, claimAt: new Date('2026-11-20T12:00:00Z') },
  { id: 12, playerId: 9, claimAt: new Date('2026-11-21T12:00:00Z') },
]

void test('claim games SQL: one query for all claims, active title, counted games, 7-day lookback, qualified columns', () => {
  const r = render(q.claimGamesSql(CLAIMS, 7))
  const s = flat(r.sql)
  assert.match(s, /from \(values \(\$1::bigint, \$2::int, \$3::timestamptz\), \(\$4::bigint/)
  assert.match(s, /as c\(claim_id, player_id, claim_at\)/)
  assert.match(s, /join player_match_stats s on s\.player_id = c\.player_id/)
  assert.match(s, /join matches m on m\.id = s\.match_id/)
  assert.match(s, /m\.game_title_id = \(select g\.id from game_titles g where g\.is_active/)
  assert.match(s, /m\.result <> 'DNF'/)
  assert.match(s, /m\.played_at >= c\.claim_at - make_interval\(days => \$7::int\)/)
  assert.match(s, /order by c\.claim_id, m\.played_at, m\.id$/)
  assert.deepEqual(r.params.slice(0, 3), [11, 7, '2026-11-20T12:00:00.000Z'])
  assert.equal(r.params[6], 7)
  assert.doesNotMatch(s, /position = \$|\bdata\b/)
})

void test('claim totals SQL: sums goals and assists up to the claim time, grouped by claim', () => {
  const r = render(q.claimTotalsSql(CLAIMS))
  const s = flat(r.sql)
  assert.match(
    s,
    /coalesce\(sum\(s\.goals\), 0\) as goals, coalesce\(sum\(s\.assists\), 0\) as assists/,
  )
  assert.match(s, /m\.game_title_id = \(select g\.id from game_titles g where g\.is_active/)
  assert.match(s, /m\.result <> 'DNF'/)
  assert.match(s, /m\.played_at <= c\.claim_at/)
  assert.match(s, /group by c\.claim_id$/)
})

void test('loadClaimEvidence with an empty list returns an empty map without a query', async () => {
  const r = await withDb({ execute: boom, select: boom, transaction: boom }, () =>
    q.loadClaimEvidence([]),
  )
  assert.equal(r.size, 0)
})

void test('loadClaimEvidence runs exactly two queries (games, totals) for any number of claims', async () => {
  const seen: string[] = []
  const execute = (s: Parameters<typeof dialect.sqlToQuery>[0]) => {
    const t = text(s)
    seen.push(t)
    if (t.includes('group by c.claim_id')) {
      return Promise.resolve([{ claim_id: '11', games: '2', goals: '5', assists: '3' }])
    }
    return Promise.resolve([
      { claim_id: '11', match_id: '100', played_at: '2026-11-21T00:00:00Z', position: 'center' },
    ])
  }
  const r = await withDb({ execute }, () => q.loadClaimEvidence(CLAIMS))
  assert.equal(seen.length, 2)
  assert.equal(r.size, 2)
  assert.equal(r.get(11)?.gamesAfter.length, 1)
  assert.deepEqual(r.get(11)?.totals, { goals: 5, assists: 3, points: 8 })
  assert.equal(r.get(12)?.totals, null)
})

void test('buildClaimEvidence splits games at the claim time: a game exactly at claimAt is after', () => {
  const claimAt = new Date('2026-11-20T12:00:00Z')
  const claims = [{ id: 1, playerId: 7, claimAt }]
  const row = (match: number, at: string, position: string | null) => ({
    claim_id: 1,
    match_id: match,
    played_at: at,
    position,
  })
  const ev = q
    .buildClaimEvidence(
      claims,
      [
        // out of order on purpose; the helper sorts oldest first
        row(5, '2026-11-22T00:00:00Z', 'goalie'),
        row(3, '2026-11-20T12:00:00Z', 'center'), // exactly at claimAt: after
        row(2, '2026-11-20T11:59:59Z', 'center'), // one second before: before
        row(1, '2026-11-13T12:00:00Z', 'defenseMen'), // exactly 7 days before: before
        row(0, '2026-11-13T11:59:59Z', 'defenseMen'), // older than the window: dropped
      ],
      [],
    )
    .get(1)
  assert.deepEqual(
    ev?.gamesAfter.map((g) => g.matchId),
    [3, 5],
  )
  assert.deepEqual(
    ev?.gamesBefore.map((g) => g.matchId),
    [1, 2],
  )
  assert.equal(ev?.gamesAfter[0]?.playedAt.toISOString(), '2026-11-20T12:00:00.000Z')
  assert.equal(ev?.gamesAfter[1]?.position, 'goalie')
  assert.equal(ev?.totals, null)
})

void test('buildClaimEvidence: a claim with no rows gets empty evidence; rows of another claim are ignored; zero-game totals stay null', () => {
  const claims = [
    { id: 1, playerId: 7, claimAt: new Date('2026-11-20T12:00:00Z') },
    { id: 2, playerId: 8, claimAt: new Date('2026-11-20T12:00:00Z') },
  ]
  const m = q.buildClaimEvidence(
    claims,
    [{ claim_id: 99, match_id: 1, played_at: '2026-11-21T00:00:00Z', position: 'center' }],
    [
      { claim_id: '2', games: '0', goals: '0', assists: '0' },
      { claim_id: '1', games: '4', goals: '10', assists: '2' },
    ],
  )
  assert.deepEqual(m.get(2), { gamesAfter: [], gamesBefore: [], totals: null })
  assert.deepEqual(m.get(1)?.totals, { goals: 10, assists: 2, points: 12 })
  assert.equal(m.size, 2)
})

// ── Check writes ─────────────────────────────────────────────────────────────

const update = (over: Partial<ClaimTrustUpdate> = {}): ClaimTrustUpdate => ({
  id: 42,
  trust: 'contradicted',
  patch: { result: 'contradicted', checkedAt: '2026-11-29T18:00:00.000Z' },
  ...over,
})

void test('applyClaimChecks SQL: sets trust and merges the patch, guarded so a GM decision is never touched', () => {
  const r = render(q.applyClaimChecksSql(update()))
  const s = flat(r.sql)
  assert.equal(
    s,
    "update news_memory_events set trust = $1, data = data || $2::jsonb where id = $3 and kind = 'claim' and trust in ('claim', 'contradicted') returning id",
  )
  assert.equal(r.params[0], 'contradicted')
  assert.deepEqual(JSON.parse(String(r.params[1])), {
    result: 'contradicted',
    checkedAt: '2026-11-29T18:00:00.000Z',
  })
  assert.equal(r.params[2], 42)
  assert.doesNotMatch(s, /confirmed|rejected/)
})

void test('applyClaimChecks: empty list is 0 without a database call; changed rows are counted per update', async () => {
  assert.equal(await withDb({ execute: boom, transaction: boom }, () => q.applyClaimChecks([])), 0)
  const tx = {
    execute: (s: Parameters<typeof dialect.sqlToQuery>[0]) => {
      // id 43 was decided by the GM in the meantime: the guard matches no row
      return Promise.resolve(render(s).params.includes(43) ? [] : [{ id: 1 }])
    },
  }
  const transaction = (fn: (t: typeof tx) => Promise<number>) => fn(tx)
  const n = await withDb({ transaction }, () =>
    q.applyClaimChecks([update(), update({ id: 43 }), update({ id: 44, trust: 'claim' })]),
  )
  assert.equal(n, 2)
})

// ── Answers to mine ──────────────────────────────────────────────────────────

void test('listAnswersToMine SQL: both answer tables, usable, not test, known player, anti-join on the run markers', () => {
  const r = render(q.listAnswersToMineSql({ since: null, limit: 25 }))
  const s = flat(r.sql)
  assert.match(s, /from news_scrum_answers a/)
  assert.match(s, /from news_interview_answers a join news_interviews i on i\.id = a\.interview_id/)
  assert.equal((s.match(/a\.usability = 'usable'/g) ?? []).length, 2)
  assert.equal((s.match(/a\.is_test = false/g) ?? []).length, 2)
  assert.equal((s.match(/a\.player_id is not null/g) ?? []).length, 2)
  assert.equal((s.match(/not exists \( select 1 from news_memory_claim_runs r/g) ?? []).length, 2)
  assert.match(s, /r\.source = \$1 and r\.answer_id = a\.id/)
  assert.match(s, /r\.status in \('done', 'skipped'\)/)
  assert.match(s, /r\.status = 'failed' and r\.attempts >= \$\d+::int/)
  assert.match(s, /order by mined\.at, mined\.source, mined\.answer_id limit \$\d+$/)
  assert.doesNotMatch(s, /created_at >=/)
  assert.deepEqual(
    r.params.filter((p) => p === 'scrum' || p === 'interview'),
    ['scrum', 'interview'],
  )
  assert.ok(r.params.includes(3)) // MEMORY_LIMITS.claimRunMaxAttempts
  assert.equal(r.params.at(-1), 25)
})

void test('listAnswersToMine SQL: `since` filters both tables', () => {
  const r = render(q.listAnswersToMineSql({ since: NOW, limit: 5 }))
  const s = flat(r.sql)
  assert.equal((s.match(/a\.created_at >= \$\d+::timestamptz/g) ?? []).length, 2)
  assert.equal(r.params.filter((p) => p === NOW.toISOString()).length, 2)
})

void test('listAnswersToMine maps rows; a limit of 0 does not query', async () => {
  assert.deepEqual(
    await withDb({ execute: boom }, () => q.listAnswersToMine({ since: null, limit: 0 })),
    [],
  )
  const rows = [
    {
      source: 'interview',
      answer_id: '9',
      player_id: 2,
      night: '2026-11-28',
      at: '2026-11-29T01:00:00Z',
      reporter: 'mara',
      question: 'Q?',
      answer: 'A.',
    },
  ]
  const r = await withDb({ execute: () => Promise.resolve(rows) }, () =>
    q.listAnswersToMine({ since: null, limit: 10 }),
  )
  assert.equal(r.length, 1)
  assert.equal(r[0]?.answerId, 9)
  assert.equal(r[0]?.playerId, 2)
  assert.equal(r[0]?.at.toISOString(), '2026-11-29T01:00:00.000Z')
  assert.equal(r[0]?.source, 'interview')
})

// ── Run markers ──────────────────────────────────────────────────────────────

void test('markClaimRun SQL: ON CONFLICT (source, answer_id), CASE keeps done and skipped, failed adds 1', () => {
  const r = render(q.markClaimRunSql({ source: 'scrum', answerId: 5, status: 'failed', claims: 0 }))
  const s = flat(r.sql)
  assert.match(
    s,
    /^insert into news_memory_claim_runs \(source, answer_id, status, attempts, claims\)/,
  )
  assert.match(s, /values \(\$1, \$2, \$3, 1, \$4\)/)
  assert.match(s, /on conflict \(source, answer_id\) do update set/)
  const final = `"news_memory_claim_runs"."status" in ('done', 'skipped')`
  assert.match(
    s,
    new RegExp(
      `status = case when ${final.replace(/[()"]/g, '\\$&')} then "news_memory_claim_runs"."status" else excluded.status end`,
    ),
  )
  assert.match(
    s,
    /attempts = case when .* then "news_memory_claim_runs"\."attempts" when excluded\.status = 'failed' then "news_memory_claim_runs"\."attempts" \+ 1 else "news_memory_claim_runs"\."attempts" end/,
  )
  assert.match(
    s,
    /claims = case when .* then "news_memory_claim_runs"\."claims" else excluded\.claims end/,
  )
  assert.match(
    s,
    /updated_at = case when .* then "news_memory_claim_runs"\."updated_at" else now\(\) end$/,
  )
  assert.deepEqual(r.params, ['scrum', 5, 'failed', 0])
})

void test('markClaimRun executes one statement and never reads first', async () => {
  const seen: string[] = []
  await withDb(
    {
      execute: (s: Parameters<typeof dialect.sqlToQuery>[0]) => {
        seen.push(text(s))
        return Promise.resolve([])
      },
    },
    () => q.markClaimRun({ source: 'reply', answerId: 8, status: 'done', claims: 2 }),
  )
  assert.equal(seen.length, 1)
  assert.match(seen[0] ?? '', /on conflict \(source, answer_id\)/)
})

// ── Claims a player already has ──────────────────────────────────────────────

void test('listClaimStatements SQL: claim events of the players, not expired, qualified columns, read only', () => {
  const r = render(q.listClaimStatementsSql([7, 8], NOW))
  const t = flat(r.sql)
  assert.match(
    t,
    /^select s\.player_id, e\.data->>'statement' as statement from news_memory_events e/,
  )
  assert.match(t, /cross join lateral unnest\(e\.subject_player_ids\) as s\(player_id\)/)
  assert.match(t, /e\.kind = 'claim'/)
  assert.match(t, /s\.player_id = any\(array\[\$1::int, \$2::int\]::int\[\]\)/)
  assert.match(t, /\(e\.expires_at is null or e\.expires_at > \$3::timestamptz\)/)
  assert.deepEqual(r.params, [7, 8, NOW.toISOString()])
  assert.doesNotMatch(t, /\b(insert|update|delete)\b/i)
  // No trust filter: a GM-rejected claim still counts as "the player has this claim".
  assert.doesNotMatch(t, /trust/)
})

void test('listClaimStatements maps rows; an empty player list does not query', async () => {
  assert.deepEqual(await withDb({ execute: boom }, () => q.listClaimStatements([], NOW)), [])
  const out = await withDb(
    {
      execute: () =>
        Promise.resolve([
          { player_id: '7', statement: 'he just puts pucks in deep' },
          { player_id: 8, statement: 'he has been on IR' },
        ]),
    },
    () => q.listClaimStatements([7, 8], NOW),
  )
  assert.deepEqual(out, [
    { playerId: 7, statement: 'he just puts pucks in deep' },
    { playerId: 8, statement: 'he has been on IR' },
  ])
})
