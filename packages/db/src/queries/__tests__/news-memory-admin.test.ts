/**
 * Bot memory, rollout step 2 (plan task C8): admin writes for claims (confirm, reject, add event,
 * switch). No real database ("not run" on a DB): SQL is pinned with the dialect, and the actions
 * run through their `...InTx` functions against a scripted fake transaction.
 *   pnpm --filter @eanhl/db build
 *   node --test packages/db/dist/queries/__tests__/news-memory-admin.test.js
 */
import test from 'node:test'
import assert from 'node:assert/strict'
import { PgDialect } from 'drizzle-orm/pg-core'
import type { Tx } from '../press-box.js'

process.env.DATABASE_URL = 'postgresql://news-test:unused@127.0.0.1:1/unused'

const q = await import('../news-memory-admin.js')
const dialect = new PgDialect()
const flat = (s: string) => s.replace(/\s+/g, ' ').trim()
const render = (s: Parameters<typeof dialect.sqlToQuery>[0]) => dialect.sqlToQuery(s)
const text = (s: Parameters<typeof dialect.sqlToQuery>[0]) => flat(render(s).sql)
const AT = new Date('2026-11-30T18:00:00Z')
const ACTOR = { playerId: 2, name: 'Silky' }

// ── Pure input checks ────────────────────────────────────────────────────────

const input = (over: Partial<Parameters<typeof q.checkMemoryEventInput>[0]> = {}) => ({
  playerIds: [7],
  text: 'Player A signed a new deal',
  importance: 3,
  expiresInDays: 30,
  ...over,
})
const code = (over: Partial<Parameters<typeof q.checkMemoryEventInput>[0]>) => {
  const r = q.checkMemoryEventInput(input(over))
  return r.ok ? 'ok' : r.code
}

void test('event input: a good input passes and the text is collapsed', () => {
  const r = q.checkMemoryEventInput(input({ text: '  Player A   signed\na deal  ' }))
  assert.deepEqual(r, { ok: true, text: 'Player A signed a deal' })
  assert.equal(code({ expiresInDays: null }), 'ok')
  assert.equal(code({ expiresInDays: 0 }), 'ok')
  assert.equal(code({ expiresInDays: 365 }), 'ok')
  assert.equal(code({ playerIds: [1, 2, 3] }), 'ok')
  assert.equal(code({ text: 'x'.repeat(240) }), 'ok')
})

void test('event input: empty or too long text is bad_text', () => {
  assert.equal(code({ text: '' }), 'bad_text')
  assert.equal(code({ text: '   \n ' }), 'bad_text')
  assert.equal(code({ text: 'x'.repeat(241) }), 'bad_text')
})

void test('event input: a crude word or slur is crude', () => {
  assert.equal(code({ text: 'Player A played like shit' }), 'crude')
  assert.equal(code({ text: 'Player A is a fucking wall' }), 'crude')
})

void test('event input: 0 or 4 players, duplicates and bad ids are bad_players', () => {
  assert.equal(code({ playerIds: [] }), 'bad_players')
  assert.equal(code({ playerIds: [1, 2, 3, 4] }), 'bad_players')
  assert.equal(code({ playerIds: [1, 1] }), 'bad_players')
  assert.equal(code({ playerIds: [0] }), 'bad_players')
  assert.equal(code({ playerIds: [-3] }), 'bad_players')
  assert.equal(code({ playerIds: [1.5] }), 'bad_players')
})

void test('event input: importance and expiry out of range are bad_input', () => {
  assert.equal(code({ importance: 6 }), 'bad_input')
  assert.equal(code({ importance: 0 }), 'bad_input')
  assert.equal(code({ importance: 2.5 }), 'bad_input')
  assert.equal(code({ expiresInDays: -1 }), 'bad_input')
  assert.equal(code({ expiresInDays: 366 }), 'bad_input')
  assert.equal(code({ expiresInDays: 1.5 }), 'bad_input')
  assert.equal(code({ expiresInDays: Number.NaN }), 'bad_input')
})

// ── SQL shapes ───────────────────────────────────────────────────────────────

void test('claim lock: one row by id, FOR UPDATE', () => {
  const r = render(q.claimLockSql(12))
  assert.equal(
    flat(r.sql),
    'select id, kind, trust, dedupe_key, summary, subject_player_ids from news_memory_events where id = $1 for update',
  )
  assert.deepEqual(r.params, [12])
})

void test('claim decision: sets trust and merges only the decision key, guarded by kind and trust', () => {
  const decision = { by: 'Silky', at: AT.toISOString(), action: 'reject' as const }
  const r = render(q.claimDecisionSql({ eventId: 12, trust: 'rejected', decision }))
  assert.equal(
    flat(r.sql),
    "update news_memory_events set trust = $1, data = data || $2::jsonb where id = $3 and kind = 'claim' and trust in ($4, $5, $6, $7) returning id",
  )
  assert.deepEqual(r.params, [
    'rejected',
    JSON.stringify({ decision }),
    12,
    'claim',
    'contradicted',
    'confirmed',
    'rejected',
  ])
})

void test('claim storyline resolve: only the derived key of this claim, only while open', () => {
  const r = render(q.claimStorylineResolveSql('claim:scrum:5:0', AT))
  assert.equal(
    flat(r.sql),
    "update news_memory_storylines set status = 'resolved', resolved_at = $1::timestamptz, updated_at = $2::timestamptz where dedupe_key = $3 and resolved_at is null returning id",
  )
  assert.deepEqual(r.params, [
    AT.toISOString(),
    AT.toISOString(),
    'claim_contradicted:claim:scrum:5:0',
  ])
})

void test('out players query: qualified columns, only press level out', () => {
  const r = render(q.claimOutPlayersSql([7, 9]))
  assert.equal(
    flat(r.sql),
    "select p.id from players p join player_profiles pp on pp.player_id = p.id where p.id in ($1, $2) and pp.press_level = 'out'",
  )
  assert.deepEqual(r.params, [7, 9])
})

void test('event players query: skips synthetic AI goalies, "full" when there is no profile', () => {
  const r = render(q.eventPlayersSql([7, 9]))
  assert.equal(
    flat(r.sql),
    "select p.id, coalesce(pp.press_level, 'full') as press_level from players p left join player_profiles pp on pp.player_id = p.id where p.id in ($1, $2) and p.ai_goalie_side is null",
  )
})

void test('GM event insert: fixed kind, source, trust and creator; idempotent on the key', () => {
  const r = render(
    q.insertGmEventSql({
      dedupeKey: 'gm_admin:1:7',
      now: AT,
      night: '2026-11-30',
      playerIds: [7, 9],
      text: 'Player A signed',
      importance: 3,
      expiresAt: null,
    }),
  )
  assert.equal(
    flat(r.sql),
    "insert into news_memory_events (dedupe_key, kind, source, trust, occurred_at, night, subject_player_ids, subject_club, summary, data, importance, expires_at, created_by) values ($1, 'gm_admin_event', 'gm_admin', 'fact', $2::timestamptz, $3::date, array[$4, $5]::int[], false, $6, '{}'::jsonb, $7, $8::timestamptz, 'gm') on conflict (dedupe_key) do nothing returning id",
  )
  assert.deepEqual(r.params, [
    'gm_admin:1:7',
    AT.toISOString(),
    '2026-11-30',
    7,
    9,
    'Player A signed',
    3,
    null,
  ])
})

void test('claim switch SQL: one column per part, upsert of the single settings row', () => {
  assert.equal(
    text(q.claimSwitchReadSql()),
    'select claims_extract, claims_to_writers from news_memory_settings where id = 1 for update',
  )
  assert.equal(
    text(q.claimSwitchWriteSql('extract', true, AT)),
    'insert into news_memory_settings (id, "claims_extract", updated_at) values (1, $1, $2::timestamptz) on conflict (id) do update set "claims_extract" = excluded."claims_extract", updated_at = excluded.updated_at',
  )
  assert.match(text(q.claimSwitchWriteSql('to_writers', false, AT)), /"claims_to_writers"/)
  assert.doesNotMatch(text(q.claimSwitchWriteSql('to_writers', false, AT)), /to_writers = excluded/)
})

// ── Actions against a scripted fake transaction ──────────────────────────────

type Step = { match: RegExp; rows: unknown[] }

function fakeTx(script: Step[]) {
  const statements: string[] = []
  const audits: Record<string, unknown>[] = []
  const tx = {
    execute: (query: Parameters<typeof dialect.sqlToQuery>[0]) => {
      const t = text(query)
      statements.push(t)
      return Promise.resolve(script.find((s) => s.match.test(t))?.rows ?? [])
    },
    insert: () => ({
      values: (v: Record<string, unknown>) => {
        statements.push('AUDIT')
        audits.push(v)
        return Promise.resolve()
      },
    }),
  }
  return { tx: tx as unknown as Tx, statements, audits }
}

const LOCK = /from news_memory_events where id = \$1 for update/
const OUT_PLAYERS = /from players p join player_profiles pp .* pp\.press_level = 'out'/
const DECISION = /^update news_memory_events set trust/
const RESOLVE = /^update news_memory_storylines/

const claimRow = (over: Record<string, unknown> = {}) => ({
  id: '12',
  kind: 'claim',
  trust: 'claim',
  dedupe_key: 'claim:scrum:5:0',
  summary: 'Player A says he plays defence now',
  subject_player_ids: [7],
  ...over,
})

void test('decide: reject locks, sets trust, resolves the storyline, writes the audit, in that order', async () => {
  const f = fakeTx([
    { match: LOCK, rows: [claimRow()] },
    { match: DECISION, rows: [{ id: 12 }] },
  ])
  const r = await q.decideClaimInTx(f.tx, { eventId: 12, action: 'reject', actor: ACTOR, now: AT })
  assert.deepEqual(r, {
    ok: true,
    summary: 'rejected claim 12: Player A says he plays defence now',
  })
  const lock = f.statements.findIndex((s) => LOCK.test(s))
  const decision = f.statements.findIndex((s) => DECISION.test(s))
  const resolve = f.statements.findIndex((s) => RESOLVE.test(s))
  const audit = f.statements.indexOf('AUDIT')
  assert.ok(
    lock === 0 && decision > lock && resolve > decision && audit > resolve,
    f.statements.join(' | '),
  )
  assert.equal(f.audits.length, 1)
  assert.equal(f.audits[0]!['kind'], 'memory_claim_reject')
  assert.equal(f.audits[0]!['target'], 'claim 12')
  assert.equal(f.audits[0]!['actorName'], 'Silky')
  assert.equal(f.audits[0]!['actorPlayerId'], 2)
})

void test('decide: confirm sets confirmed and audits memory_claim_confirm', async () => {
  const f = fakeTx([
    { match: LOCK, rows: [claimRow({ trust: 'contradicted' })] },
    { match: DECISION, rows: [{ id: 12 }] },
  ])
  const r = await q.decideClaimInTx(f.tx, { eventId: 12, action: 'confirm', actor: ACTOR, now: AT })
  assert.equal(r.ok, true)
  assert.equal(f.audits[0]!['kind'], 'memory_claim_confirm')
  assert.ok(
    f.statements.some((s) => RESOLVE.test(s)),
    'storyline resolved on a confirm too',
  )
})

void test('decide: the GM may change his mind (a rejected claim can be confirmed)', async () => {
  for (const trust of ['claim', 'contradicted', 'confirmed', 'rejected']) {
    const f = fakeTx([
      { match: LOCK, rows: [claimRow({ trust })] },
      { match: DECISION, rows: [{ id: 12 }] },
    ])
    const r = await q.decideClaimInTx(f.tx, {
      eventId: 12,
      action: 'confirm',
      actor: ACTOR,
      now: AT,
    })
    assert.equal(r.ok, true, trust)
  }
})

void test('decide: no row is not_found and nothing is written', async () => {
  const f = fakeTx([])
  const r = await q.decideClaimInTx(f.tx, { eventId: 99, action: 'confirm', actor: ACTOR, now: AT })
  assert.deepEqual(r, { ok: false, code: 'not_found' })
  assert.deepEqual(f.statements, [f.statements[0]])
  assert.equal(f.audits.length, 0)
})

void test('decide: a row that is not a claim is not_a_claim and nothing is written', async () => {
  for (const row of [
    claimRow({ kind: 'gm_note', trust: 'fact' }),
    claimRow({ kind: 'absence_started', trust: 'fact' }),
    claimRow({ kind: 'claim', trust: 'fact' }),
  ]) {
    const f = fakeTx([{ match: LOCK, rows: [row] }])
    const r = await q.decideClaimInTx(f.tx, {
      eventId: 12,
      action: 'reject',
      actor: ACTOR,
      now: AT,
    })
    assert.deepEqual(r, { ok: false, code: 'not_a_claim' })
    assert.equal(f.statements.length, 1, 'only the lock ran')
    assert.equal(f.audits.length, 0)
  }
})

void test('decide: the audit line for a "Leave me out" player holds the id only, not the claim text', async () => {
  const f = fakeTx([
    { match: LOCK, rows: [claimRow()] },
    { match: OUT_PLAYERS, rows: [{ id: 7 }] },
    { match: DECISION, rows: [{ id: 12 }] },
  ])
  const r = await q.decideClaimInTx(f.tx, { eventId: 12, action: 'reject', actor: ACTOR, now: AT })
  assert.deepEqual(r, { ok: true, summary: 'rejected claim 12' })
  assert.equal(f.audits[0]!['summary'], 'rejected claim 12')
  assert.doesNotMatch(String(f.audits[0]!['summary']), /defence/)
  assert.doesNotMatch(String(f.audits[0]!['target']), /defence/)
})

void test('decide: a claim with no subject player is treated as "out" (no text in the audit)', async () => {
  const f = fakeTx([
    { match: LOCK, rows: [claimRow({ subject_player_ids: [] })] },
    { match: DECISION, rows: [{ id: 12 }] },
  ])
  const r = await q.decideClaimInTx(f.tx, { eventId: 12, action: 'confirm', actor: ACTOR, now: AT })
  assert.deepEqual(r, { ok: true, summary: 'confirmed claim 12' })
})

void test('decide: when the guarded update touches no row, no storyline or audit is written', async () => {
  const f = fakeTx([{ match: LOCK, rows: [claimRow()] }])
  const r = await q.decideClaimInTx(f.tx, { eventId: 12, action: 'reject', actor: ACTOR, now: AT })
  assert.deepEqual(r, { ok: false, code: 'not_a_claim' })
  assert.ok(!f.statements.some((s) => RESOLVE.test(s)))
  assert.equal(f.audits.length, 0)
})

void test('decide: bigint ids as strings from the driver are read as numbers', async () => {
  const f = fakeTx([
    { match: LOCK, rows: [claimRow({ id: '12', subject_player_ids: ['7'] })] },
    { match: DECISION, rows: [{ id: '12' }] },
  ])
  const r = await q.decideClaimInTx(f.tx, { eventId: 12, action: 'confirm', actor: ACTOR, now: AT })
  assert.equal(r.ok, true)
  assert.equal(f.audits[0]!['target'], 'claim 12')
})

const EVENT_PLAYERS =
  /^select p\.id, coalesce\(pp\.press_level, 'full'\) as press_level from players p/
const ROSTER_OUT = /^select \* from \(.*\) r where r\.press_level = 'out'$/
const INSERT_EVENT = /^insert into news_memory_events/

const eventArgs = (over: Record<string, unknown> = {}) => ({
  playerIds: [7],
  text: 'Player A signed a new deal',
  importance: 3 as const,
  expiresInDays: 30 as number | null,
  actor: ACTOR,
  now: AT,
  ...over,
})

void test('add event: writes one gm_admin_event and one audit line, expiry = now + days', async () => {
  const f = fakeTx([
    { match: EVENT_PLAYERS, rows: [{ id: 7, press_level: 'full' }] },
    { match: INSERT_EVENT, rows: [{ id: '40' }] },
  ])
  const r = await q.addMemoryEventInTx(f.tx, eventArgs())
  assert.equal(r.ok, true)
  assert.equal(f.audits.length, 1)
  assert.equal(f.audits[0]!['kind'], 'memory_event_add')
  assert.equal(f.audits[0]!['target'], 'event 40')
  const insert = f.statements.findIndex((s) => INSERT_EVENT.test(s))
  assert.ok(insert > -1 && f.statements.indexOf('AUDIT') > insert)
  assert.ok(f.statements[insert]!.includes("'gm_admin_event', 'gm_admin', 'fact'"))
})

void test('add event: the key is gm_admin:<epoch ms>:<first player id>, expiry null stays null', async () => {
  const seen: { params: unknown[] }[] = []
  const f = fakeTx([
    {
      match: EVENT_PLAYERS,
      rows: [
        { id: 9, press_level: 'full' },
        { id: 7, press_level: 'light' },
      ],
    },
    { match: INSERT_EVENT, rows: [{ id: 41 }] },
  ])
  const original = f.tx.execute.bind(f.tx)
  ;(f.tx as unknown as { execute: unknown }).execute = (query: Parameters<typeof original>[0]) => {
    seen.push({ params: dialect.sqlToQuery(query as never).params })
    return original(query)
  }
  const r = await q.addMemoryEventInTx(f.tx, eventArgs({ playerIds: [9, 7], expiresInDays: null }))
  assert.equal(r.ok, true)
  const params = seen.find((s) => s.params[0] === `gm_admin:${String(AT.getTime())}:9`)?.params
  assert.ok(params, 'insert params found')
  assert.equal(params[2], '2026-11-30')
  assert.equal(params.at(-1), null)
})

void test('add event: expiresInDays 30 is now + 30 days', async () => {
  const seen: unknown[][] = []
  const f = fakeTx([
    { match: EVENT_PLAYERS, rows: [{ id: 7, press_level: 'full' }] },
    { match: INSERT_EVENT, rows: [{ id: 41 }] },
  ])
  const original = f.tx.execute.bind(f.tx)
  ;(f.tx as unknown as { execute: unknown }).execute = (query: Parameters<typeof original>[0]) => {
    seen.push(dialect.sqlToQuery(query as never).params)
    return original(query)
  }
  await q.addMemoryEventInTx(f.tx, eventArgs())
  const params = seen.find((p) => typeof p[0] === 'string' && String(p[0]).startsWith('gm_admin:'))
  assert.equal(params?.at(-1), new Date('2026-12-30T18:00:00Z').toISOString())
})

void test('add event: a bad input writes nothing and does not even read the database', async () => {
  for (const [over, expected] of [
    [{ text: '' }, 'bad_text'],
    [{ text: 'Player A is a bitch' }, 'crude'],
    [{ playerIds: [] }, 'bad_players'],
    [{ playerIds: [1, 2, 3, 4] }, 'bad_players'],
    [{ importance: 6 }, 'bad_input'],
    [{ expiresInDays: 366 }, 'bad_input'],
  ] as const) {
    const f = fakeTx([])
    const r = await q.addMemoryEventInTx(f.tx, eventArgs(over))
    assert.deepEqual(r, { ok: false, code: expected })
    assert.equal(f.statements.length, 0)
    assert.equal(f.audits.length, 0)
  }
})

void test('add event: an unknown or synthetic player is bad_players', async () => {
  const f = fakeTx([{ match: EVENT_PLAYERS, rows: [{ id: 7, press_level: 'full' }] }])
  const r = await q.addMemoryEventInTx(f.tx, eventArgs({ playerIds: [7, 8] }))
  assert.deepEqual(r, { ok: false, code: 'bad_players' })
  assert.ok(!f.statements.some((s) => INSERT_EVENT.test(s)))
  assert.equal(f.audits.length, 0)
})

void test('add event: a "Leave me out" player is out and nothing is written', async () => {
  const f = fakeTx([
    {
      match: EVENT_PLAYERS,
      rows: [
        { id: 7, press_level: 'full' },
        { id: 8, press_level: 'out' },
      ],
    },
  ])
  const r = await q.addMemoryEventInTx(f.tx, eventArgs({ playerIds: [7, 8] }))
  assert.deepEqual(r, { ok: false, code: 'out' })
  assert.ok(!f.statements.some((s) => INSERT_EVENT.test(s)))
  assert.equal(f.audits.length, 0)
})

void test('add event: a text that names a "Leave me out" player is out', async () => {
  const f = fakeTx([
    { match: EVENT_PLAYERS, rows: [{ id: 7, press_level: 'full' }] },
    { match: ROSTER_OUT, rows: [{ name: 'Quiet Guy', gamertag: 'quietguy77', aliases: ['QG'] }] },
  ])
  const r = await q.addMemoryEventInTx(
    f.tx,
    eventArgs({ text: 'Player A beat Quiet Guy at darts' }),
  )
  assert.deepEqual(r, { ok: false, code: 'out' })
  assert.ok(!f.statements.some((s) => INSERT_EVENT.test(s)))
  assert.equal(f.audits.length, 0)
})

void test('add event: an insert that writes no row (same key twice) gives no audit line', async () => {
  const f = fakeTx([{ match: EVENT_PLAYERS, rows: [{ id: 7, press_level: 'full' }] }])
  const r = await q.addMemoryEventInTx(f.tx, eventArgs())
  assert.deepEqual(r, { ok: false, code: 'bad_input' })
  assert.equal(f.audits.length, 0)
})

void test('switch: reads the old value, upserts the one column, audits "extract off -> on"', async () => {
  const f = fakeTx([
    { match: /^select claims_extract/, rows: [{ claims_extract: false, claims_to_writers: true }] },
  ])
  await q.setClaimSwitchInTx(f.tx, { part: 'extract', on: true, actor: ACTOR, now: AT })
  assert.equal(f.audits.length, 1)
  assert.equal(f.audits[0]!['kind'], 'memory_claims_switch')
  assert.equal(f.audits[0]!['summary'], 'extract off -> on')
  const read = f.statements.findIndex((s) => /^select claims_extract/.test(s))
  const write = f.statements.findIndex((s) => /^insert into news_memory_settings/.test(s))
  assert.ok(read === 0 && write > read && f.statements.indexOf('AUDIT') > write)
  assert.match(f.statements[write]!, /"claims_extract"/)
})

void test('switch: to_writers reads its own column; a missing settings row counts as off', async () => {
  const on = fakeTx([
    { match: /^select claims_extract/, rows: [{ claims_extract: false, claims_to_writers: true }] },
  ])
  await q.setClaimSwitchInTx(on.tx, { part: 'to_writers', on: false, actor: ACTOR, now: AT })
  assert.equal(on.audits[0]!['summary'], 'to_writers on -> off')
  const none = fakeTx([])
  await q.setClaimSwitchInTx(none.tx, { part: 'to_writers', on: true, actor: ACTOR, now: AT })
  assert.equal(none.audits[0]!['summary'], 'to_writers off -> on')
})

void test('switch: an unknown part throws before any write', async () => {
  const f = fakeTx([])
  await assert.rejects(
    q.setClaimSwitchInTx(f.tx, {
      part: 'drop table' as 'extract',
      on: true,
      actor: ACTOR,
      now: AT,
    }),
  )
  assert.equal(f.statements.length, 0)
})

void test('public writers run inside db.transaction (one transaction each)', async () => {
  const { db } = await import('../../client.js')
  let opened = 0
  const f = fakeTx([
    { match: LOCK, rows: [claimRow()] },
    { match: DECISION, rows: [{ id: 12 }] },
  ])
  const original = db.transaction
  ;(db as unknown as { transaction: unknown }).transaction = (cb: (tx: unknown) => unknown) => {
    opened += 1
    return cb(f.tx)
  }
  try {
    await q.decideClaimWithAudit({ eventId: 12, action: 'reject', actor: ACTOR, now: AT })
    await q.setClaimSwitchWithAudit({ part: 'extract', on: true, actor: ACTOR, now: AT })
    await q.addMemoryEventWithAudit({ ...eventArgs(), playerIds: [] })
  } finally {
    ;(db as unknown as { transaction: unknown }).transaction = original
  }
  assert.equal(opened, 3)
})
