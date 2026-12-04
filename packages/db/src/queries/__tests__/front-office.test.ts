/* eslint-disable @typescript-eslint/no-non-null-assertion, @typescript-eslint/no-unnecessary-condition -- tests read loosely typed fake rows */
/**
 * Front office queries (plan task F5): settings, talks, turns, sheet, spend, do-not-sign, controls,
 * announcements. SQL is rendered and pinned; the logic runs against a fake of the seam.
 *   pnpm --filter @eanhl/db build
 *   node --test packages/db/dist/queries/__tests__/front-office.test.js
 */
import test from 'node:test'
import assert from 'node:assert/strict'
import { sql, type SQL } from 'drizzle-orm'
import { flat, makeWorld, NOW, render, talkRow } from './front-office-fake.js'

process.env.DATABASE_URL = 'postgresql://fo-test:unused@127.0.0.1:1/unused'

const q = await import('../front-office.js')
const rules = await import('../../front-office/index.js')
const text = (s: SQL) => render(s).text
const ACTOR = { playerId: null, name: 'admin' }

/** A seam that answers every statement with `rows`, or throws when `rows` is an Error. */
function stub(rows: unknown[] | Error) {
  const log: string[] = []
  const run = <T extends Record<string, unknown>>(s: SQL) => {
    log.push(text(s))
    return rows instanceof Error ? Promise.reject(rows) : Promise.resolve(rows as readonly T[])
  }
  return {
    log,
    db: {
      execute: run,
      transaction: <R>(fn: (tx: { execute: typeof run }) => Promise<R>) => fn({ execute: run }),
    },
  }
}

// ── Settings ─────────────────────────────────────────────────────────────────

void test('settings SQL reads the single row by alias', () => {
  assert.equal(
    text(q.settingsSql()),
    'select s.talks_on, s.goals_on, s.deadline_on, s.talk_cap_usd, s.month_cap_usd, s.round_cap from front_office_settings s where s.id = 1',
  )
})

void test('getFoSettings: all OFF on a read failure, a missing row, a missing column; ON only for a clear true', async () => {
  const off = q.offSettings()
  assert.deepEqual(await q.getFoSettings(stub(new Error('column missing')).db), off)
  assert.deepEqual(await q.getFoSettings(stub([]).db), off)
  assert.equal(off.talksOn || off.goalsOn || off.deadlineOn, false)
  const odd = await q.getFoSettings(
    stub([
      {
        talks_on: 't',
        goals_on: 1,
        deadline_on: 'true',
        talk_cap_usd: 'x',
        month_cap_usd: null,
        round_cap: 0,
      },
    ]).db,
  )
  assert.deepEqual([odd.talksOn, odd.goalsOn, odd.deadlineOn], [false, false, false])
  assert.deepEqual([odd.talkCapUsd, odd.monthCapUsd, odd.roundCap], [1.25, 10, 1])
  const on = await q.getFoSettings(
    stub([
      {
        talks_on: true,
        goals_on: false,
        deadline_on: true,
        talk_cap_usd: '2.50',
        month_cap_usd: '12',
        round_cap: 6,
      },
    ]).db,
  )
  assert.deepEqual(on, {
    talksOn: true,
    goalsOn: false,
    deadlineOn: true,
    talkCapUsd: 2.5,
    monthCapUsd: 12,
    roundCap: 6,
  })
})

void test('a switch is written by a fixed column name; an unknown name or a bad limit throws', () => {
  assert.match(
    text(q.setSwitchSql('goals_on', true, NOW)),
    /insert into front_office_settings \(id, "goals_on", updated_at\)/,
  )
  assert.throws(() => q.setSwitchSql('x"; drop table y; --' as never, true, NOW), RangeError)
  assert.throws(() => q.limitsSql({ roundCap: 31 }, NOW), RangeError)
  assert.throws(() => q.limitsSql({ talkCapUsd: -1 }, NOW), RangeError)
  assert.throws(() => q.limitsSql({ monthCapUsd: 1001 }, NOW), RangeError)
  assert.equal(q.limitsSql({}, NOW), null)
})

// ── Reads: private columns, aliases ──────────────────────────────────────────

void test('the service column list has no override_note; the snapshot is only in the service columns', () => {
  const cols = flat(render(q.NEG_COLUMNS).text)
  assert.ok(!cols.includes('override_note'))
  assert.ok(cols.includes('n.snapshot'))
  assert.ok(!text(q.listTurnsSql(1)).includes('snapshot'))
  assert.ok(!text(q.listNoSignIdsSql(2)).includes('note'))
  assert.ok(text(q.listNoSignSql(2)).includes('ns.note'))
})

void test('every front office read qualifies its columns with a table alias (the Drizzle trap)', () => {
  const statements = [
    q.negotiationByIdSql(1, true),
    q.negotiationByThreadSql('T'),
    q.liveNegotiationSql(1, 2, 'talks'),
    q.listTurnsSql(1),
    q.spentOnRefSql('talk', 1),
    q.spentSinceSql('2026-12-01T00:00:00Z'),
    q.monthSpendSql(NOW),
    q.listNoSignSql(2),
    q.playerDealSql(1),
    q.approvedDealsSql(true),
    q.calendarSql(),
    q.settingsSql(),
    q.listNegotiationsAdminSql(10),
  ]
  for (const s of statements) {
    const t = text(s)
    // a `from <table> <alias>` for every table the statement reads
    for (const m of t.matchAll(/\b(?:from|join) (\w+)(?: (\w+))?/g)) {
      const alias = m[2]
      assert.ok(
        alias !== undefined &&
          !['where', 'on', 'order', 'left', 'join', 'limit', 'for'].includes(alias),
        `no alias for ${m[1] ?? ''} in: ${t.slice(0, 90)}`,
      )
    }
  }
})

// ── Talks and turns ──────────────────────────────────────────────────────────

void test('openTalk: a talk starts `open`; a conflict gives { ok: false, code: exists }', async () => {
  const t = text(
    q.openTalkSql(
      {
        playerId: 1,
        clubSeasonId: 2,
        origin: 'talks',
        mode: 'self',
        baseContractId: 10,
        snapshot: talkRow().snapshot as never,
        threadId: 'T',
        patience: 3,
      },
      NOW,
    ),
  )
  assert.match(
    t,
    /values \(\$1, \$2, \$3, 'open', \$4, \$5::int, \$6::jsonb, \$7, \$8, \$9::timestamptz, \$10::timestamptz\) on conflict do nothing returning id,/,
  )
  const none = await q.openTalk(
    {
      playerId: 1,
      clubSeasonId: 2,
      origin: 'talks',
      mode: 'self',
      baseContractId: 10,
      snapshot: talkRow().snapshot as never,
      threadId: 'T',
      patience: 3,
    },
    NOW,
    stub([]).db,
  )
  assert.deepEqual(none, { ok: false, code: 'exists' })
  const some = await q.openTalk(
    {
      playerId: 1,
      clubSeasonId: 2,
      origin: 'talks',
      mode: 'self',
      baseContractId: 10,
      snapshot: talkRow().snapshot as never,
      threadId: 'T',
      patience: 3,
    },
    NOW,
    stub([talkRow({ state: 'open' })]).db,
  )
  assert.equal(some.ok, true)
  if (some.ok)
    assert.deepEqual(
      [some.row.id, some.row.state, some.row.snapshot.fair.capHit],
      [1, 'open', 2_000_000],
    )
})

void test('recordTurn has no player text: the statement writes only ids, kinds and the decision', () => {
  const t = text(
    q.appendTurnSql(
      {
        negotiationId: 1,
        round: 1,
        intent: 'ask',
        decision: {
          stance: 'hold',
          offer: null,
          reasonKeys: [],
          patienceDelta: 0,
          allowedNumbers: [],
          sullyLine: 'none',
          halLine: false,
        },
      },
      NOW,
    ),
  )
  assert.match(
    t,
    /^insert into front_office_turns \(negotiation_id, round, intent, stance, decision, created_at\)/,
  )
})

void test('updateNegotiation: writes only whitelisted columns; refuses executed, accepted, sheet and announce fields; skips final rows', () => {
  const ok = text(q.updateNegotiationSql(1, { patience: 2, roundsUsed: 3, state: 'frozen' }, NOW)!)
  assert.match(
    ok,
    /set "patience" = \$1, "rounds_used" = \$2, "state" = \$3, updated_at = \$4::timestamptz where n\.id = \$5 and n\.state not in \(\$6, \$7, \$8, \$9\)/,
  )
  for (const patch of [
    { executedContractId: 5 },
    { executedAt: 'x' },
    { acceptedAt: 'x' },
    { acceptedBy: 'player' },
    { sheetVersion: 3 },
    { sheet: null },
    { sheetHash: 'h' },
    { announcedAt: 'x' },
    { state: 'executed' },
    { state: 'accepted' },
    { state: 'cancelled' },
    { state: 'overridden' },
    { state: 'reversed' },
  ]) {
    assert.throws(
      () => q.updateNegotiationSql(1, patch as never, NOW),
      RangeError,
      JSON.stringify(patch),
    )
  }
  assert.equal(q.updateNegotiationSql(1, {}, NOW), null)
})

void test('updateNegotiation on a final row returns it unchanged (the update matched nothing)', async () => {
  const s = stub([])
  s.db.execute = ((query: SQL) => {
    const t = text(query)
    return Promise.resolve(t.startsWith('update') ? [] : [talkRow({ state: 'executed' })])
  }) as never
  const r = await q.updateNegotiation(1, { patience: 0 }, NOW, s.db as never)
  assert.equal(r.state, 'executed')
})

// ── The term sheet ───────────────────────────────────────────────────────────

const TERMS: { contractType: 'two-way'; capHit: number; seasons: number } = {
  contractType: 'two-way',
  capHit: 2_100_000,
  seasons: 2,
}
const sheetOf = (v: number, terms = TERMS) => rules.sheetOf(1, v, terms, 'S2', 'S3')
const hashOf = (v: number, terms = TERMS) => rules.sheetHash(1, v, terms, 2)

void test('setSheet: stores a legal new version and moves the talk to offered', async () => {
  const { w, db } = makeWorld({
    talk: talkRow({ state: 'open', sheet_version: 0, accepted_at: null, accepted_by: null }),
  })
  assert.deepEqual(
    await q.setSheet({ talkId: 1, version: 1, sheet: sheetOf(1), hash: hashOf(1) }, NOW, db),
    { ok: true },
  )
  assert.deepEqual(
    [w.talk?.state, w.talk?.sheet_version, w.talk?.sheet_hash],
    ['offered', 1, hashOf(1)],
  )
  // version 2 replaces it; version 2 again, or 1, is stale
  assert.deepEqual(
    await q.setSheet({ talkId: 1, version: 2, sheet: sheetOf(2), hash: hashOf(2) }, NOW, db),
    { ok: true },
  )
  assert.deepEqual(
    await q.setSheet({ talkId: 1, version: 2, sheet: sheetOf(2), hash: hashOf(2) }, NOW, db),
    { ok: false, code: 'stale_version' },
  )
  assert.deepEqual(
    await q.setSheet({ talkId: 1, version: 1, sheet: sheetOf(1), hash: hashOf(1) }, NOW, db),
    { ok: false, code: 'stale_version' },
  )
})

void test('setSheet refuses a wrong hash, a sheet outside the range, a sheet of another talk or a closed talk', async () => {
  const open = () =>
    makeWorld({ talk: talkRow({ state: 'open', sheet_version: 0, accepted_at: null }) })
  let { w, db } = open()
  assert.deepEqual(
    await q.setSheet({ talkId: 1, version: 1, sheet: sheetOf(1), hash: 'bad' }, NOW, db),
    { ok: false, code: 'bad_hash' },
  )
  const wild = { ...TERMS, capHit: 9_000_000 }
  assert.deepEqual(
    await q.setSheet(
      { talkId: 1, version: 1, sheet: sheetOf(1, wild), hash: hashOf(1, wild) },
      NOW,
      db,
    ),
    { ok: false, code: 'bad_sheet' },
  )
  assert.deepEqual(
    await q.setSheet(
      { talkId: 1, version: 1, sheet: rules.sheetOf(9, 1, TERMS, 'a', 'b'), hash: hashOf(1) },
      NOW,
      db,
    ),
    { ok: false, code: 'bad_sheet' },
  )
  assert.equal(w.talk?.state, 'open')
  assert.equal(w.talk?.sheet_version, 0)
  for (const state of ['frozen', 'executed', 'reversed', 'accepted']) {
    ;({ w, db } = makeWorld({ talk: talkRow({ state, sheet_version: 0 }) }))
    assert.deepEqual(
      await q.setSheet({ talkId: 1, version: 1, sheet: sheetOf(1), hash: hashOf(1) }, NOW, db),
      { ok: false, code: 'not_open' },
      state,
    )
  }
})

// ── Spend ────────────────────────────────────────────────────────────────────

void test('recordSpend: append-only insert; kinds, refs and amounts are checked first', () => {
  const r = render(q.recordSpendSql({ kind: 'talk', refId: 4, usd: 0.123456789 }, NOW))
  assert.match(
    r.text,
    /^insert into front_office_spend \(kind, ref_id, usd, at\) values \(\$1, \$2::bigint, \$3::numeric, \$4::timestamptz\)$/,
  )
  assert.equal(r.params[2], '0.123457')
  assert.throws(() => q.recordSpendSql({ kind: 'talk', refId: null, usd: 1 }, NOW), RangeError)
  assert.throws(() => q.recordSpendSql({ kind: 'goal', refId: null, usd: 1 }, NOW), RangeError)
  assert.throws(() => q.recordSpendSql({ kind: 'dot', refId: null, usd: -0.01 }, NOW), RangeError)
  assert.throws(
    () => q.recordSpendSql({ kind: 'dot', refId: null, usd: Number.NaN }, NOW),
    RangeError,
  )
  assert.throws(
    () => q.recordSpendSql({ kind: 'bogus' as never, refId: null, usd: 1 }, NOW),
    RangeError,
  )
  assert.doesNotThrow(() => q.recordSpendSql({ kind: 'dot', refId: null, usd: 0 }, NOW))
})

void test('the usage row of the same call goes to news_ai_usage with purpose write or review only', async () => {
  const usage = {
    purpose: 'write',
    model: 'm',
    inputTokens: 10,
    outputTokens: 5,
    cacheReadTokens: 0,
    cacheWriteTokens: 0,
    costUsd: 0.0123,
  } as const
  assert.match(
    text(q.recordNewsUsageSql(usage, NOW)),
    /^insert into news_ai_usage \(purpose, model, input_tokens, output_tokens, cache_read_tokens, cache_write_tokens, cost_usd, created_at\)/,
  )
  assert.throws(() => q.recordNewsUsageSql({ ...usage, purpose: 'dot' as never }, NOW), RangeError)
  assert.throws(() => q.recordNewsUsageSql({ ...usage, inputTokens: 1.5 }, NOW), RangeError)
  const s = stub([])
  await q.recordSpendAndUsage({ kind: 'dot', refId: null, usage }, NOW, s.db as never)
  assert.equal(s.log.length, 2)
  assert.ok(s.log[0]?.includes('front_office_spend') && s.log[1]?.includes('news_ai_usage'))
})

void test('spend reads sum by kind and ref, since an instant, and by the Edmonton month', () => {
  assert.match(text(q.spentOnRefSql('talk', 3)), /where s\.kind = \$1 and s\.ref_id = \$2::bigint/)
  assert.match(text(q.spentSinceSql('2026-12-01T00:00:00Z')), /where s\.at >= \$1::timestamptz/)
  assert.match(
    text(q.monthSpendSql(NOW)),
    /date_trunc\('month', \$1::timestamptz at time zone 'America\/Edmonton'\) at time zone 'America\/Edmonton'/,
  )
})

// ── Do not sign ──────────────────────────────────────────────────────────────

void test('do-not-sign: upsert per player and club season, a blank note is null, a long note throws', () => {
  const r = render(q.setNoSignSql({ playerId: 2, clubSeasonId: 3, note: '   ' }, NOW))
  assert.match(
    r.text,
    /on conflict \(player_id, club_season_id\) do update set note = excluded\.note/,
  )
  assert.equal(r.params[2], null)
  assert.equal(
    render(q.setNoSignSql({ playerId: 2, clubSeasonId: 3, note: ' let him go ' }, NOW)).params[2],
    'let him go',
  )
  assert.throws(
    () => q.setNoSignSql({ playerId: 2, clubSeasonId: 3, note: 'x'.repeat(501) }, NOW),
    RangeError,
  )
  assert.match(
    text(q.clearNoSignSql(2, 3)),
    /^delete from front_office_no_sign where player_id = \$1 and club_season_id = \$2 returning id$/,
  )
})

void test('setNoSign and clearNoSign audit in the same transaction; clearing a missing flag returns false', async () => {
  const s = stub([])
  await q.setNoSign(
    { playerId: 2, clubSeasonId: 3, note: 'n', actor: ACTOR, now: NOW },
    s.db as never,
  )
  assert.equal(s.log.length, 2)
  assert.ok(s.log[1]?.includes('news_press_box_audit'))
  assert.equal(
    await q.clearNoSign({ playerId: 2, clubSeasonId: 3, actor: ACTOR, now: NOW }, s.db as never),
    false,
  )
  const s2 = stub([{ id: 1 }])
  assert.equal(
    await q.clearNoSign({ playerId: 2, clubSeasonId: 3, actor: ACTOR, now: NOW }, s2.db as never),
    true,
  )
  assert.equal(s2.log.length, 2)
})

void test('the audit line takes only fo_* kinds and never the private values it is not given', () => {
  assert.throws(
    () => q.auditSql(ACTOR, { kind: 'memory_switch', target: 't', summary: 's' }, NOW),
    RangeError,
  )
  assert.throws(
    () => q.auditSql(ACTOR, { kind: 'fo_x; drop', target: 't', summary: 's' }, NOW),
    RangeError,
  )
  assert.doesNotThrow(() =>
    q.auditSql(ACTOR, { kind: 'fo_freeze', target: 't', summary: 's' }, NOW),
  )
})

void test('the audit read-back takes only fo_* kinds and returns when and the target, newest first', async () => {
  assert.throws(() => q.auditSinceSql('memory_switch', NOW.toISOString()), RangeError)
  const t = text(q.auditSinceSql('fo_send_down', NOW.toISOString()))
  assert.match(t, /^select a\.at, a\.target from news_press_box_audit a where a\.kind = /)
  assert.match(t, /and a\.at >= \S+::timestamptz order by a\.at desc, a\.id desc$/)
  const s = stub([{ at: new Date('2026-12-01T05:00:00Z'), target: 'player:7' }])
  assert.deepEqual(await q.listFoAuditSince('fo_send_down', NOW.toISOString(), s.db as never), [
    { at: '2026-12-01T05:00:00.000Z', target: 'player:7' },
  ])
})

// ── The operator's controls ──────────────────────────────────────────────────

void test('freeze, resume and abort: allowed states, the resume state comes from the row, each audits', async () => {
  const states: [string, Record<string, unknown>][] = [
    ['open', {}],
    ['offered', {}],
    ['parked', {}],
    ['idle', {}],
  ]
  for (const [s] of states) {
    const { w, db } = makeWorld({ talk: talkRow({ state: s }) })
    assert.deepEqual(
      await q.freezeTalk({ talkId: 1, actor: ACTOR, now: NOW }, db),
      { ok: true, state: 'frozen' },
      s,
    )
    assert.equal(w.audits.at(-1)?.kind, 'fo_freeze')
  }
  for (const s of ['accepted', 'executed', 'frozen', 'ended']) {
    const { db } = makeWorld({ talk: talkRow({ state: s }) })
    assert.deepEqual(
      await q.freezeTalk({ talkId: 1, actor: ACTOR, now: NOW }, db),
      { ok: false, code: 'wrong_state' },
      s,
    )
  }
  const withSheet = makeWorld({
    talk: talkRow({ state: 'frozen', sheet_version: 2, sheet_json: sheetOf(2) }),
  })
  assert.deepEqual(await q.resumeTalk({ talkId: 1, actor: ACTOR, now: NOW }, withSheet.db), {
    ok: true,
    state: 'offered',
  })
  const noSheet = makeWorld({
    talk: talkRow({ state: 'frozen', sheet_version: 0, sheet_json: null }),
  })
  assert.deepEqual(await q.resumeTalk({ talkId: 1, actor: ACTOR, now: NOW }, noSheet.db), {
    ok: true,
    state: 'open',
  })
  const notFrozen = makeWorld({ talk: talkRow({ state: 'open' }) })
  assert.deepEqual(await q.resumeTalk({ talkId: 1, actor: ACTOR, now: NOW }, notFrozen.db), {
    ok: false,
    code: 'wrong_state',
  })
  assert.deepEqual(await q.freezeTalk({ talkId: 9, actor: ACTOR }, makeWorld({ talk: null }).db), {
    ok: false,
    code: 'not_found',
  })
})

void test('abort: live and stalled talks only; it frees the slot and keeps the deal', async () => {
  for (const s of [
    'open',
    'offered',
    'accepted',
    'frozen',
    'parked',
    'idle',
    'ended',
    'blocked',
    'blocked_stale',
  ]) {
    const { w, db } = makeWorld({ talk: talkRow({ state: s }) })
    assert.deepEqual(
      await q.abortTalk({ talkId: 1, actor: ACTOR, now: NOW }, db),
      { ok: true, state: 'cancelled' },
      s,
    )
    assert.equal(w.audits.at(-1)?.kind, 'fo_abort')
  }
  // executed (Undo first), cancelled (already free), reversed and overridden (only Reopen frees them)
  for (const s of ['executed', 'cancelled', 'reversed', 'overridden']) {
    const { w, db } = makeWorld({ talk: talkRow({ state: s }) })
    assert.deepEqual(
      await q.abortTalk({ talkId: 1, actor: ACTOR, now: NOW }, db),
      { ok: false, code: 'wrong_state' },
      s,
    )
    assert.equal(w.talk?.state, s)
  }
})

void test('reopen: only reversed or overridden; the talk is cancelled, the reason is kept and tagged, one fo_reopen audit', async () => {
  for (const s of ['reversed', 'overridden']) {
    const { w, db } = makeWorld({
      talk: talkRow({ state: s, ended_reason: 'undone by the operator' }),
    })
    assert.deepEqual(
      await q.reopenTalk({ talkId: 1, actor: ACTOR, now: NOW }, db),
      { ok: true, state: 'cancelled' },
      s,
    )
    assert.equal(w.talk?.state, 'cancelled')
    assert.equal(w.talk?.ended_reason, 'undone by the operator (reopened by the operator)')
    assert.equal(w.audits.length, 1)
    assert.deepEqual(w.audits[0], {
      kind: 'fo_reopen',
      target: 'talk 1',
      summary: 'Talk 1 reopened',
    })
  }
  for (const s of [
    'open',
    'offered',
    'accepted',
    'executed',
    'ended',
    'parked',
    'frozen',
    'cancelled',
    'blocked',
    'blocked_stale',
    'idle',
  ]) {
    const { w, db } = makeWorld({ talk: talkRow({ state: s }) })
    assert.deepEqual(
      await q.reopenTalk({ talkId: 1, actor: ACTOR, now: NOW }, db),
      { ok: false, code: 'wrong_state' },
      s,
    )
    assert.equal(w.talk?.state, s)
    assert.equal(w.audits.length, 0, s)
  }
  assert.deepEqual(await q.reopenTalk({ talkId: 9, actor: ACTOR }, makeWorld({ talk: null }).db), {
    ok: false,
    code: 'not_found',
  })
})

void test('reopen: a second press changes nothing; a long reason is cut so the suffix fits the 300-char CHECK', async () => {
  const { w, db } = makeWorld({
    talk: talkRow({ state: 'overridden', ended_reason: 'x'.repeat(300) }),
  })
  assert.equal((await q.reopenTalk({ talkId: 1, actor: ACTOR, now: NOW }, db)).ok, true)
  assert.equal(String(w.talk?.ended_reason).length, 300)
  assert.ok(String(w.talk?.ended_reason).endsWith(' (reopened by the operator)'))
  assert.deepEqual(await q.reopenTalk({ talkId: 1, actor: ACTOR, now: NOW }, db), {
    ok: false,
    code: 'wrong_state',
  })
  assert.equal(w.audits.length, 1)
})

void test('reopen SQL: guarded by state in the WHERE, keeps the reason inside 300 chars, touches nothing else', () => {
  const r = render(q.reopenTalkSql(7, NOW))
  assert.equal(
    r.text,
    "update front_office_negotiations as n set state = 'cancelled', ended_reason = left(coalesce(n.ended_reason, ''), $1::int) || $2::text, updated_at = $3::timestamptz where n.id = $4 and n.state in ('reversed', 'overridden') returning n.id",
  )
  assert.deepEqual(r.params, [273, ' (reopened by the operator)', NOW.toISOString(), 7])
})

void test('cancelUnstartedTalk: only a new open talk with no thread, round or sheet; it frees the slot and audits once', async () => {
  const fresh = {
    state: 'open',
    thread_id: null,
    rounds_used: 0,
    sheet_version: 0,
    accepted_at: null,
  }
  const { w, db } = makeWorld({ talk: talkRow(fresh) })
  assert.equal(await q.cancelUnstartedTalk({ talkId: 1, reason: 'thread failed' }, NOW, db), true)
  assert.equal(w.talk?.state, 'cancelled')
  assert.equal(w.talk?.ended_reason, 'thread failed')
  assert.deepEqual(w.audits, [
    {
      kind: 'fo_open_cancelled',
      target: 'talk 1',
      summary: 'Talk 1 cancelled: the thread did not start',
    },
  ])
  for (const over of [
    { thread_id: 'T1' },
    { rounds_used: 1 },
    { sheet_version: 1 },
    { state: 'offered' },
    { state: 'executed' },
  ]) {
    const x = makeWorld({ talk: talkRow({ ...fresh, ...over }) })
    assert.equal(await q.cancelUnstartedTalk({ talkId: 1, reason: 'r' }, NOW, x.db), false)
    assert.equal(x.w.talk?.state, over.state ?? 'open')
    assert.equal(x.w.audits.length, 0)
  }
})

// ── Announcements ────────────────────────────────────────────────────────────

void test('the announcement claim is ONE statement: executed, not yet announced, oldest first, skip locked, no snapshot', () => {
  const t = text(q.claimAnnouncementsSql(5, NOW))
  assert.ok(
    t.startsWith(
      'with claimed as ( update front_office_negotiations as n set announced_at = $1::timestamptz',
    ),
  )
  assert.match(
    t,
    /where q\.state = 'executed' and q\.announced_at is null order by q\.executed_at, q\.id limit \$3 for update skip locked\)/,
  )
  assert.match(t, /returning n\.id, n\.player_id/)
  assert.ok(!t.includes('snapshot') && !t.includes('override_note') && !t.includes('sheet_'))
})

void test('claimAnnouncements maps the row, drops nothing private in, and a zero limit makes no call', async () => {
  assert.deepEqual(await q.claimAnnouncements(0, NOW, stub(new Error('called')).db as never), [])
  const row = {
    id: '3',
    player_id: 1,
    club_season_id: 2,
    origin: 'talks',
    mode: 'self',
    executed_contract_id: 100,
    executed_at: '2026-12-20 18:00:00+00',
    accepted_by: 'player',
    thread_id: 'T',
    announced_at: NOW.toISOString(),
    contract_type: 'two-way',
    cap_hit: 2_100_000,
    length_years: 2,
    signed_season_id: 2,
    gamertag: 'PlayerA',
    name: 'Site Name',
    press_level: 'weird',
  }
  const [a] = await q.claimAnnouncements(5, NOW, stub([row]).db as never)
  assert.deepEqual(a?.deal, {
    contractType: 'two-way',
    capHit: 2_100_000,
    lengthYears: 2,
    signedSeasonId: 2,
  })
  assert.equal(a?.pressLevel, 'out', 'an unknown press level reads as out')
  assert.equal(a?.name, 'Site Name', 'the site display name rides along')
  assert.equal(a?.gamertag, 'PlayerA')
  const [b] = await q.claimAnnouncements(5, NOW, stub([{ ...row, name: '  ' }]).db as never)
  assert.equal(b?.name, 'PlayerA', 'a blank name falls back to the gamertag')
  assert.equal(a?.executedAt, '2026-12-20T18:00:00.000Z')
  assert.ok(!('snapshot' in (a ?? {})))
})

void test('the admin list carries the override note but no snapshot', async () => {
  const [a] = await q.listNegotiationsAdmin(
    10,
    stub([{ ...talkRow(), override_note: 'why', gamertag: 'PlayerA', name: 'Site Name' }])
      .db as never,
  )
  assert.equal(a?.overrideNote, 'why')
  assert.equal(a?.name, 'Site Name')
  assert.equal(a?.gamertag, 'PlayerA')
  assert.ok(!('snapshot' in (a ?? {})))
})

// ── Players and deals ────────────────────────────────────────────────────────

const DISPLAY_NAME_TEXT = "coalesce(nullif(btrim(pp.player_name), ''), p.gamertag)"

void test('every front office read of a player names him by the site display name', () => {
  for (const t of [
    text(q.playerSql(sql`p.id = ${1}`)),
    text(q.claimAnnouncementsSql(5, NOW)),
    text(q.listNegotiationsAdminSql(10)),
  ]) {
    assert.ok(t.includes(`${DISPLAY_NAME_TEXT} as name`), t)
    assert.match(t, /left join player_profiles pp on pp\.player_id = p\.id/)
  }
})

void test('a player read never returns an AI goalie, and the Discord id is validated', async () => {
  assert.match(text(q.playerSql(sql`p.id = ${1}`)), /where p\.ai_goalie_side is null and/)
  const bad = q.playerFromRow({
    id: 1,
    gamertag: 'A',
    discord_user_id: 'abc',
    press_level: null,
    is_member: true,
  })
  assert.equal(bad.discordId, null)
  assert.equal(bad.pressLevel, 'out')
  assert.equal(bad.name, 'A', 'no profile name: the gamertag')
  assert.equal(
    q.playerFromRow({
      id: 3,
      gamertag: 'gt_3',
      name: 'Site Three',
      discord_user_id: null,
      press_level: 'full',
      is_member: true,
    }).name,
    'Site Three',
  )
  assert.equal(
    q.playerFromRow({
      id: 4,
      gamertag: 'gt_4',
      name: '   ',
      discord_user_id: null,
      press_level: 'full',
      is_member: true,
    }).name,
    'gt_4',
  )
  const good = q.playerFromRow({
    id: '2',
    gamertag: 'B',
    discord_user_id: '123456789012345678',
    press_level: 'easy',
    is_member: false,
  })
  assert.deepEqual(
    [good.id, good.discordId, good.pressLevel, good.isMember],
    [2, '123456789012345678', 'easy', false],
  )
  assert.equal(await q.getFoPlayerByDiscordId('nope', stub(new Error('called')).db as never), null)
})

void test('the payroll rows are the approved deals; a deal with no season in the calendar throws', () => {
  assert.match(
    text(q.approvedDealsSql(true)),
    /where c\.status = 'approved' and .*order by c\.id for update of c$/,
  )
  assert.ok(!text(q.approvedDealsSql(false)).includes('for update'))
  const cal = [{ id: 1, titleId: 1, titleName: 'NHL 27', number: 1, startsAt: NOW, endsAt: null }]
  const rows = [
    {
      id: 1,
      player_id: 5,
      ai_name: null,
      is_ai: false,
      contract_type: 'two-way',
      cap_hit: '1000000',
      length_years: '2',
      signed_season_id: 1,
    },
    {
      id: 2,
      player_id: null,
      ai_name: 'AI Bob',
      is_ai: true,
      contract_type: 'one-way',
      cap_hit: 3_000_000,
      length_years: 1,
      signed_season_id: 1,
    },
  ]
  assert.deepEqual(q.capDealsFrom(rows, cal), [
    { ownerKey: 'p:5', capHit: 1_000_000, lengthYears: 2, signedIndex: 0 },
    { ownerKey: 'ai:ai bob', capHit: 3_000_000, lengthYears: 1, signedIndex: 0 },
  ])
  assert.throws(() => q.capDealsFrom([{ ...rows[0]!, signed_season_id: null }], cal))
  assert.throws(() => q.capDealsFrom([{ ...rows[0]!, signed_season_id: 99 }], cal))
})

void test('the current season is the latest that has started; labels follow the web app', () => {
  const cal = [
    {
      id: 1,
      titleId: 1,
      titleName: 'NHL 27',
      number: 1,
      startsAt: new Date('2026-10-01T00:00:00Z'),
      endsAt: new Date('2026-12-10T00:00:00Z'),
    },
    {
      id: 2,
      titleId: 1,
      titleName: 'NHL 27',
      number: 2,
      startsAt: new Date('2026-12-10T00:00:00Z'),
      endsAt: null,
    },
  ]
  assert.equal(q.currentPlace(cal, new Date('2026-09-01T00:00:00Z')), null)
  assert.equal(q.currentPlace(cal, NOW), 1)
  assert.deepEqual(q.foSeasonOf(cal, 1), {
    id: 2,
    label: 'Season 2, NHL 27',
    index: 1,
    startsAt: '2026-12-10T00:00:00.000Z',
    endsAt: null,
  })
  assert.equal(q.foSeasonOf(cal, 5), null)
})
