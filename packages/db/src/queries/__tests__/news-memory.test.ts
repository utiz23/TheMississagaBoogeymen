/**
 * Bot memory, rollout step 1 (task memory-s1-queries): SQL shapes of the journal, storyline,
 * offer, switch and source reads and writes. No real database: SQL is rendered with the dialect,
 * and the few async paths run against a fake executor.
 *   pnpm --filter @eanhl/db build
 *   node --test packages/db/dist/queries/__tests__/news-memory.test.js
 */
import test from 'node:test'
import assert from 'node:assert/strict'
import { PgDialect } from 'drizzle-orm/pg-core'
import type { MemoryEventDraft, StorylineDraft } from '../../news/memory/index.js'
import type { ClubSeasonRow } from '../contract-history.js'

process.env.DATABASE_URL = 'postgresql://news-test:unused@127.0.0.1:1/unused'

const q = await import('../news-memory.js')
const src = await import('../news-memory-sources.js')
const { db } = await import('../../client.js')
const dialect = new PgDialect()
const flat = (s: string) => s.replace(/\s+/g, ' ').trim()
const render = (s: Parameters<typeof dialect.sqlToQuery>[0]) => dialect.sqlToQuery(s)
const text = (s: Parameters<typeof dialect.sqlToQuery>[0]) => flat(render(s).sql)
const NOW = new Date('2026-11-29T18:00:00Z')

const event = (over: Partial<MemoryEventDraft> = {}): MemoryEventDraft => ({
  dedupeKey: 'absence_started:7:100',
  kind: 'absence_started',
  source: 'game_data',
  trust: 'fact',
  occurredAt: new Date('2026-11-10T03:00:00Z'),
  night: '2026-11-09',
  matchId: 100,
  gameTitleId: 3,
  subjectPlayerIds: [7],
  subjectClub: false,
  subjectReporter: null,
  summary: 'Player A has not played since 2026-11-09',
  data: { daysAway: 20 },
  importance: 3,
  expiresAt: null,
  ...over,
})

const storyline = (over: Partial<StorylineDraft> = {}): StorylineDraft => ({
  dedupeKey: 'absence:7:100',
  kind: 'absence',
  status: 'building',
  title: 'Player A is away',
  angle: '',
  subjectPlayerIds: [7],
  subjectClub: false,
  subjectReporter: null,
  openedAt: new Date('2026-11-10T03:00:00Z'),
  lastEventAt: new Date('2026-11-10T03:00:00Z'),
  ageOutAt: null,
  importance: 3,
  data: {},
  eventKeys: ['absence_started:7:100', 'unknown:key'],
  ...over,
})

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

// ── Journal events ───────────────────────────────────────────────────────────

void test('insertMemoryEvents SQL is ON CONFLICT (dedupe_key) DO NOTHING, never an update', () => {
  const s = flat(q.insertMemoryEventsQuery([event()]).toSQL().sql)
  assert.match(s, /on conflict \("dedupe_key"\) do nothing/i)
  assert.doesNotMatch(s, /do update/i)
  assert.match(s, /^insert into "news_memory_events"/)
  assert.match(s, /returning "id"/)
})

void test('insertMemoryEvents([]) does not call the database', async () => {
  const boom = () => {
    throw new Error('the database was called')
  }
  const r = await withDb({ insert: boom, execute: boom, transaction: boom }, () =>
    q.insertMemoryEvents([]),
  )
  assert.deepEqual(r, { inserted: 0, existing: 0 })
})

void test('insertMemoryEvents counts new and existing rows from RETURNING', async () => {
  // Two drafts, one id back: one was new, one already stored.
  const fake = () => ({
    values: () => ({
      onConflictDoNothing: () => ({ returning: () => Promise.resolve([{ id: 5 }]) }),
    }),
  })
  const r = await withDb({ insert: fake }, () =>
    q.insertMemoryEvents([event(), event({ dedupeKey: 'absence_started:8:101' })]),
  )
  assert.deepEqual(r, { inserted: 1, existing: 1 })
})

void test('listMemoryEvents SQL: players overlap, expiry filter, newest first, limit', () => {
  const b = q
    .listMemoryEventsQuery({
      playerIds: [7, 9],
      kinds: ['absence_started'],
      trust: ['fact', 'confirmed'],
      since: new Date('2026-11-01T00:00:00Z'),
      now: NOW,
      limit: 12,
    })
    .toSQL()
  const s = flat(b.sql)
  assert.match(s, /"subject_player_ids" && array\[\$\d+, \$\d+\]::int\[\]/)
  assert.match(s, /"kind" in \(/)
  assert.match(s, /"trust" in \(/)
  assert.match(s, /"occurred_at" >= /)
  assert.match(s, /"expires_at" is null or "news_memory_events"\."expires_at" > /)
  assert.match(
    s,
    /order by "news_memory_events"\."occurred_at" desc, "news_memory_events"\."id" desc limit \$\d+/,
  )
})

void test('listMemoryEvents with includeExpired has no expiry filter; empty lists are empty answers', async () => {
  const s = flat(q.listMemoryEventsQuery({ now: NOW, limit: 5, includeExpired: true }).toSQL().sql)
  assert.doesNotMatch(s.slice(s.indexOf(' from ')), /expires_at/)
  const boom = () => {
    throw new Error('the database was called')
  }
  const r = await withDb({ select: boom }, async () => [
    await q.listMemoryEvents({ playerIds: [], now: NOW, limit: 5 }),
    await q.listMemoryEvents({ kinds: [], now: NOW, limit: 5 }),
  ])
  assert.deepEqual(r, [[], []])
})

// ── Storylines ───────────────────────────────────────────────────────────────

void test('storyline upsert refreshes the derived columns and never the GM columns', () => {
  const b = q.storylineUpsertQuery(db, [storyline()], new Map([['absence_started:7:100', 41]]), NOW)
  const built = b.toSQL()
  const s = flat(built.sql)
  const set = /do update set (.*?) where /i.exec(s)?.[1] ?? ''
  for (const col of ['last_event_at', 'status', 'age_out_at', 'data', 'event_ids', 'updated_at']) {
    assert.match(set, new RegExp(`"${col}" = `), col)
  }
  assert.doesNotMatch(set, /closed_by_gm|gm_priority|opened_at|created_at/)
  assert.match(s, /on conflict \("dedupe_key"\) do update/i)
  // A GM-closed row is not touched at all, and the name is qualified (a bare name is ambiguous).
  assert.match(s, /where not "news_memory_storylines"\."closed_by_gm"/)
  // Known event keys become ids; the unknown key is skipped.
  assert.ok(built.params.includes('{41}'))
})

void test('the mirrored GM pin is inserted with priority 2; other kinds with 0', () => {
  const gm = q
    .storylineUpsertQuery(db, [storyline({ kind: 'gm', dedupeKey: 'gm:pin:3' })], new Map(), NOW)
    .toSQL()
  const other = q.storylineUpsertQuery(db, [storyline()], new Map(), NOW).toSQL()
  assert.ok(gm.params.includes(2))
  assert.ok(!other.params.includes(2))
  assert.doesNotMatch(flat(gm.sql), /do update set .*"gm_priority" =/i)
})

void test('storyline resolve only touches an open, not GM-closed row', () => {
  const s = text(
    q.storylineResolveSql({
      dedupeKey: 'absence:7:100',
      resolvedAt: NOW,
      ageOutAt: new Date('2026-12-06T18:00:00Z'),
    }),
  )
  assert.match(s, /where dedupe_key = \$\d+ and not closed_by_gm and status <> 'resolved'/)
  assert.match(s, /set status = 'resolved', resolved_at = /)
})

void test('applyStorylinePlan with an empty plan does not call the database', async () => {
  const boom = () => {
    throw new Error('the database was called')
  }
  const r = await withDb({ transaction: boom }, () =>
    q.applyStorylinePlan({ upserts: [], resolve: [] }, new Map(), NOW),
  )
  assert.deepEqual(r, { upserted: 0, resolved: 0 })
})

void test('applyStorylinePlan runs upserts and resolves in one transaction and counts rows', async () => {
  const statements: string[] = []
  const tx = {
    insert: () => ({
      values: (rows: unknown[]) => ({
        onConflictDoUpdate: () => ({
          returning: () => {
            statements.push(`upsert ${String(rows.length)}`)
            return Promise.resolve(rows.map((_, i) => ({ id: i + 1 })))
          },
        }),
      }),
    }),
    execute: (query: Parameters<typeof dialect.sqlToQuery>[0]) => {
      statements.push(text(query))
      return Promise.resolve([{ id: 9 }])
    },
  }
  let transactions = 0
  const r = await withDb(
    {
      transaction: (cb: (t: unknown) => Promise<unknown>) => {
        transactions += 1
        return cb(tx)
      },
    },
    () =>
      q.applyStorylinePlan(
        {
          // The same key twice: one row in the statement.
          upserts: [storyline(), storyline({ title: 'Player A is still away' })],
          resolve: [{ dedupeKey: 'feud:7:vale', resolvedAt: NOW, ageOutAt: null }],
        },
        new Map(),
        NOW,
      ),
  )
  assert.deepEqual(r, { upserted: 1, resolved: 1 })
  assert.equal(transactions, 1)
  assert.equal(statements[0], 'upsert 1')
  assert.match(statements[1] ?? '', /^update news_memory_storylines/)
})

void test('listMemoryStorylines activeOnly: not GM-closed, and not aged out', () => {
  const b = q.listMemoryStorylinesQuery({ now: NOW, activeOnly: true, playerIds: [7] }).toSQL()
  const s = flat(b.sql)
  assert.match(s, /"closed_by_gm" = \$1/)
  assert.equal(b.params[0], false)
  assert.match(s, /"age_out_at" is null or "news_memory_storylines"\."age_out_at" > \$2/)
  assert.equal(b.params[1], NOW.toISOString())
  assert.match(s, /"subject_player_ids" && array\[/)
  const all = flat(q.listMemoryStorylinesQuery({ now: NOW, activeOnly: false }).toSQL().sql)
  assert.doesNotMatch(all.slice(all.indexOf(' from ')), /closed_by_gm|age_out_at/)
})

// ── Offers ───────────────────────────────────────────────────────────────────

void test('coverage counts non-test offers inside the window only', () => {
  const s = text(q.storylineCoverageSql(NOW, 7))
  assert.match(s, /where not is_test/)
  assert.match(s, /offered_at > \$1::timestamptz - make_interval\(days => \$2\)/)
  assert.match(s, /group by storyline_id/)
})

void test('storylineCoverage maps the rows; recordStorylineOffers([]) is a no-op', async () => {
  const map = await withDb(
    { execute: () => Promise.resolve([{ storyline_id: '4', offers: '3' }]) },
    () => q.storylineCoverage(NOW),
  )
  assert.deepEqual([...map], [[4, 3]])
  const boom = () => {
    throw new Error('the database was called')
  }
  await withDb({ insert: boom }, () => q.recordStorylineOffers([]))
})

// ── The master switch ────────────────────────────────────────────────────────

void test('getMemoryToWriters is false on an error, a missing row and an OFF row; true only on ON', async () => {
  const run = (execute: () => Promise<unknown>) => withDb({ execute }, () => q.getMemoryToWriters())
  assert.equal(await run(() => Promise.reject(new Error('relation does not exist'))), false)
  assert.equal(await run(() => Promise.resolve([])), false)
  assert.equal(await run(() => Promise.resolve([{ to_writers: false }])), false)
  assert.equal(await run(() => Promise.resolve([{ to_writers: true }])), true)
})

void test('the switch write and its audit line share one transaction', async () => {
  const statements: string[] = []
  const audits: Record<string, unknown>[] = []
  const tx = {
    execute: (query: Parameters<typeof dialect.sqlToQuery>[0]) => {
      const t = text(query)
      statements.push(t)
      return Promise.resolve(/^select/.test(t) ? [{ to_writers: false }] : [])
    },
    insert: () => ({
      values: (v: Record<string, unknown>) => {
        statements.push('AUDIT')
        audits.push(v)
        return Promise.resolve()
      },
    }),
  }
  let committed = false
  await withDb(
    {
      transaction: async (cb: (t: unknown) => Promise<unknown>) => {
        const r = await cb(tx)
        committed = true
        return r
      },
    },
    () =>
      q.setMemoryToWritersWithAudit({ on: true, actor: { playerId: 2, name: 'Silky' }, now: NOW }),
  )
  assert.equal(committed, true)
  assert.match(statements[0] ?? '', /^select to_writers from news_memory_settings where id = 1/)
  assert.match(
    statements[1] ?? '',
    /^insert into news_memory_settings \(id, to_writers, updated_at\)/,
  )
  assert.match(statements[1] ?? '', /on conflict \(id\) do update/)
  assert.equal(statements[2], 'AUDIT')
  assert.equal(audits[0]?.['kind'], 'memory_switch')
  assert.equal(audits[0]?.['summary'], 'off -> on')
})

// ── Sources: SQL shapes ──────────────────────────────────────────────────────

void test('absence source: members only, no AI goalie, not pinned, no AI deal, counted games', () => {
  const s = text(src.memberGamesSql(3, new Date('2026-09-04T00:00:00Z'), NOW))
  assert.match(s, /p\.pinned_to_roster\s+or p\.ai_goalie_side is not null/) // MEMBER_CONDITION
  assert.match(s, /and p\.ai_goalie_side is null/)
  assert.match(s, /and not p\.pinned_to_roster/)
  assert.match(s, /c\.player_id = p\.id and c\.is_ai and c\.status = 'approved'/)
  assert.match(s, /m\.result <> 'DNF'/)
  assert.match(s, /m\.game_title_id = \$\d+/)
  assert.match(s, /join player_match_stats s on s\.player_id = p\.id/)
})

void test('club games and the active title use the counted-game and active-title rules', () => {
  const s = text(src.clubGamesSql(3, null, NOW))
  assert.match(s, /m\.result <> 'DNF'/)
  assert.doesNotMatch(s, />= /)
  assert.match(text(src.activeTitleSql()), /where g\.is_active/)
})

void test('club card events: the best Club Finals finish is read across all seasons of the title', () => {
  const args = src.clubFinishEventsArgs(3, NOW)
  assert.equal(args.since, undefined) // no season-start lower bound
  assert.deepEqual(args.kinds, ['club_finals_eliminated', 'club_finals_won'])
  assert.deepEqual(args.trust, ['fact', 'confirmed'])
  const s = flat(q.listMemoryEventsQuery(args).toSQL().sql)
  assert.match(s, /"game_title_id" = \$\d+/)
  assert.match(s, /"subject_club" = \$\d+/)
  assert.doesNotMatch(s, /"occurred_at" >= /)
})

void test('club card events: season events and finish events merge by id, newest first, no repeats', () => {
  const ev = (id: number, at: string) =>
    ({ id, occurredAt: new Date(at) }) as unknown as Parameters<
      typeof src.mergeClubCardEvents
    >[0][number]
  const merged = src.mergeClubCardEvents(
    [ev(5, '2026-11-25T00:00:00Z'), ev(3, '2026-11-20T00:00:00Z')],
    [ev(3, '2026-11-20T00:00:00Z'), ev(1, '2026-11-12T00:00:00Z')],
  )
  assert.deepEqual(
    merged.map((e) => e.id),
    [5, 3, 1],
  )
})

void test('open feuds: the newest feud event per pair decides, by row id', () => {
  const s = text(src.openFeudsSql())
  assert.match(s, /distinct on \(e\.subject_player_ids\[1\], e\.subject_reporter\)/)
  assert.match(s, /order by e\.subject_player_ids\[1\], e\.subject_reporter, e\.id desc/)
  assert.match(s, /where kind = 'feud_started'/)
})

void test('card reads qualify every column and are read-only', () => {
  for (const s of [
    text(src.cardIdentitySql([7, 9])),
    text(src.lastGamesSql(3, [7, 9])),
    text(src.gmNotesSql(NOW)),
    text(src.clubFinalsAttemptsSql(NOW)),
    text(src.clubFinalsGamesSql(NOW)),
  ]) {
    assert.doesNotMatch(s, /\b(insert|update|delete|truncate|drop|alter)\b/i, s)
  }
  assert.match(text(src.lastGamesSql(3, [7])), /distinct on \(s\.player_id\)/)
})

void test('club finals attempts carry the end of the club season holding the last game', () => {
  const s = text(src.clubFinalsAttemptsSql(NOW))
  assert.match(s, /from club_seasons s/)
  assert.match(s, /s\.game_title_id = a\.game_title_id and s\.starts_at <= a\.ended_at/)
  assert.match(s, /s\.ends_at is null or s\.ends_at > a\.ended_at/)
  assert.match(s, /as season_ends_at/)
})

// ── Sources: pure helpers ────────────────────────────────────────────────────

const season = (id: number, number: number, start: string, end: string | null): ClubSeasonRow => ({
  id,
  gameTitleId: 3,
  titleName: 'NHL 27',
  titleOrder: 27,
  number,
  startsAt: new Date(start),
  endsAt: end === null ? null : new Date(end),
  estimated: false,
})
const SEASONS = [
  season(1, 1, '2026-09-04T00:00:00Z', '2026-11-19T00:00:00Z'),
  season(2, 2, '2026-11-19T00:00:00Z', null),
]

void test('the running season is the latest that has started; the window starts one season back', () => {
  assert.equal(src.currentSeasonPlace(SEASONS, NOW), 1)
  assert.equal(src.currentSeasonPlace(SEASONS, new Date('2026-08-01T00:00:00Z')), null)
  assert.equal(src.absenceWindowStart(SEASONS, 3, NOW).toISOString(), '2026-09-04T00:00:00.000Z')
  // Season 1 only: its own start. No seasons for the title: 70 days back.
  assert.equal(
    src.absenceWindowStart(SEASONS, 3, new Date('2026-10-01T00:00:00Z')).toISOString(),
    '2026-09-04T00:00:00.000Z',
  )
  assert.equal(
    src.absenceWindowStart([], 3, NOW).toISOString(),
    new Date(NOW.getTime() - 70 * 86_400_000).toISOString(),
  )
})

void test('position groups: goalie, defence, forward, none', () => {
  assert.equal(src.positionGroup('goalie'), 'G')
  assert.equal(src.positionGroup('defenseMen'), 'D')
  assert.equal(src.positionGroup('center'), 'F')
  assert.equal(src.positionGroup('leftWing'), 'F')
  assert.equal(src.positionGroup(null), null)
  assert.equal(src.positionGroup(' '), null)
})

void test('press levels and card inputs for an empty list do not touch the database', async () => {
  const boom = () => {
    throw new Error('the database was called')
  }
  const r = await withDb({ execute: boom, select: boom }, async () => [
    (await src.loadPressLevels([])).size,
    (await src.loadCardInputs([], NOW)).length,
    (await src.loadDisplayNames([])).size,
  ])
  assert.deepEqual(r, [0, 0, 0])
})

void test('press levels: every requested id gets an entry, default full', async () => {
  const levels = await withDb(
    { execute: () => Promise.resolve([{ player_id: '7', press_level: 'out' }]) },
    () => src.loadPressLevels([7, 8]),
  )
  assert.deepEqual(
    [...levels],
    [
      [7, 'out'],
      [8, 'full'],
    ],
  )
})
