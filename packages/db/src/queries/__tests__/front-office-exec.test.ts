/* eslint-disable @typescript-eslint/no-non-null-assertion, @typescript-eslint/no-unnecessary-condition, @typescript-eslint/no-base-to-string -- tests read loosely typed fake rows */
/**
 * Front office execution, accept, undo and override (plan task F5). No real database: SQL is
 * rendered with the dialect and pinned, and the logic runs against an in-memory fake of the seam
 * (`front-office-fake.ts`) that honours the WHERE guards of the writes.
 *   pnpm --filter @eanhl/db build
 *   node --test packages/db/dist/queries/__tests__/front-office-exec.test.js
 */
import test from 'node:test'
import assert from 'node:assert/strict'
import { deal, flat, makeWorld, NOW, render, talkRow, type World } from './front-office-fake.js'

process.env.DATABASE_URL = 'postgresql://fo-test:unused@127.0.0.1:1/unused'

const x = await import('../front-office-exec.js')
const rules = await import('../../front-office/index.js')

const TERMS = { contractType: 'two-way', capHit: 2_100_000, seasons: 2 } as const
const USER = '111111111111111111'

/** A talk in `state`, with a real sheet (version 1, season 2) and the player's deal 10 approved. */
function world(state: string, over: Record<string, unknown> = {}, extra: Partial<World> = {}) {
  const sheet = rules.sheetOf(1, 1, TERMS, 'Season 2, NHL 27', 'Season 3, NHL 27')
  const hash = rules.sheetHash(1, 1, TERMS, 2)
  const accepted = state === 'accepted' || state === 'executed'
  return {
    hash,
    ...makeWorld({
      talk: talkRow({
        state,
        sheet_json: sheet,
        sheet_hash: hash,
        accepted_at: accepted ? NOW.toISOString() : null,
        accepted_by: accepted ? 'player' : null,
        ...over,
      }),
      contracts: [
        deal(10, { player_id: 1, cap_hit: 2_000_000, signed_season_id: 1 }),
        deal(11, { player_id: 2, cap_hit: 5_000_000, length_years: 3, signed_season_id: 2 }),
      ],
      discord: USER,
      ...extra,
    }),
  }
}

const writes = (w: World) =>
  w.log.filter((l) => /^(update|insert) /.test(l.text) && !l.text.includes('news_press_box_audit'))

// ── SQL pins ─────────────────────────────────────────────────────────────────

void test('the accept statement guards state, accept stamp, executed link, version and hash in its WHERE', () => {
  const t = flat(
    render(x.acceptSql({ talkId: 1, version: 2, hash: 'H', by: 'player', now: NOW })).text,
  )
  assert.match(
    t,
    /where n\.id = \$4 and n\.state = 'offered' and n\.accepted_at is null and n\.executed_contract_id is null and n\.sheet_version = \$5 and n\.sheet_hash = \$6 returning n\.id$/,
  )
})

void test('the executed update sets the link and the stamp in the same statement as the state', () => {
  const t = render(x.markExecutedSql(1, 9, NOW)).text
  assert.match(
    t,
    /set state = 'executed', executed_contract_id = \$1, executed_at = \$2::timestamptz/,
  )
  assert.match(t, /where n\.id = \$4 and n\.state = 'accepted' and n\.executed_contract_id is null/)
})

void test('the new deal is approved, proposed_by office, batch fo:<talk>, with the season of the talk', () => {
  const r = render(
    x.insertOfficeDealSql({
      talkId: 7,
      playerId: 2,
      clubSeasonId: 3,
      contractType: 'two-way',
      capHit: 5,
      seasons: 2,
      now: NOW,
    }),
  )
  assert.match(r.text, /'approved', 'office'/)
  assert.ok(r.params.includes('fo:7'))
  assert.match(r.text, /\(select cs\.game_title_id from club_seasons cs where cs\.id = \$5\)/)
})

void test('retire touches only an approved row; restore only a replaced row; reverse only an executed talk', () => {
  assert.match(render(x.retireDealSql(7, NOW)).text, /where c\.id = \$2 and c\.status = 'approved'/)
  assert.match(
    render(x.restoreDealSql(7, NOW)).text,
    /where c\.id = \$2 and c\.status = 'replaced'/,
  )
  assert.match(render(x.reverseTalkSql(7, NOW)).text, /where n\.id = \$2 and n\.state = 'executed'/)
})

void test('the locks: advisory lock, talk row, the player deal and the payroll are FOR UPDATE', () => {
  assert.match(render(x.execLockSql()).text, /pg_advisory_xact_lock/)
  assert.match(render(x.playerApprovedDealLockSql(1)).text, /for update of c$/)
  assert.match(render(x.dealsByIdSql([1, 2])).text, /for update of c$/)
})

void test('the override hook closes only live states and never writes the note to an audit line', () => {
  const r = render(x.overrideCloseSql(1, 'secret', NOW))
  assert.match(r.text, /n\.state in \(\$4, \$5, \$6, \$7, \$8, \$9\)/)
  assert.deepEqual(r.params.slice(3), ['open', 'offered', 'accepted', 'parked', 'frozen', 'idle'])
})

void test('the deadline test is computed from the stored season end minus the lead (24 h)', () => {
  const r = render(x.deadlineDueSql(2, NOW))
  assert.match(r.text, /cs\.ends_at - make_interval\(hours => \$2::int\)/)
  assert.deepEqual(r.params, [NOW.toISOString(), 24, 2])
})

// ── Execution ────────────────────────────────────────────────────────────────

void test('first execute writes the new deal; a second call writes nothing and answers already_done', async () => {
  const { w, db } = world('accepted')
  const first = await x.executeAgreedDeal({ talkId: 1, acceptedBy: 'player' }, NOW, db)
  assert.equal(first.status, 'executed')
  assert.equal(w.talk?.state, 'executed')
  assert.equal(w.talk?.executed_contract_id, 100)
  assert.equal(w.contracts.find((c) => c.id === 10)?.status, 'replaced')
  const nu = w.contracts.find((c) => c.id === 100)
  assert.deepEqual([nu?.status, nu?.batch, nu?.cap_hit], ['approved', 'fo:1', 2_100_000])
  const before = writes(w).length
  const second = await x.executeAgreedDeal({ talkId: 1, acceptedBy: 'player' }, NOW, db)
  assert.deepEqual(second, { status: 'already_done', contractId: 100 })
  assert.equal(writes(w).length, before, 'the second call wrote nothing')
  assert.equal(w.contracts.filter((c) => String(c.batch ?? '').startsWith('fo:')).length, 1)
})

void test('execute takes the advisory lock first, then locks the talk, in one transaction', async () => {
  const { w, db } = world('accepted')
  await x.executeAgreedDeal({ talkId: 1 }, NOW, db)
  assert.match(w.log[0]?.text ?? '', /pg_advisory_xact_lock/)
  assert.match(
    w.log[1]?.text ?? '',
    /from front_office_negotiations n where n\.id = \$1 for update of n/,
  )
  assert.equal(new Set(w.log.map((l) => l.tx)).size, 1)
  assert.deepEqual(w.txs, [{ id: 1, outcome: 'commit' }])
})

void test('a talk that is not accepted does not execute (offered, frozen, reversed, unknown id)', async () => {
  for (const state of ['open', 'offered', 'frozen', 'reversed', 'blocked', 'cancelled']) {
    const { w, db } = world(state)
    assert.deepEqual(
      await x.executeAgreedDeal({ talkId: 1 }, NOW, db),
      { status: 'not_accepted' },
      state,
    )
    assert.equal(writes(w).length, 0, state)
  }
  const { db } = makeWorld({ talk: null })
  assert.deepEqual(await x.executeAgreedDeal({ talkId: 9 }, NOW, db), { status: 'not_accepted' })
})

void test('acceptedBy must match the row (Sully cannot execute a player accept and the reverse)', async () => {
  const { w, db } = world('accepted')
  assert.deepEqual(await x.executeAgreedDeal({ talkId: 1, acceptedBy: 'sully_default' }, NOW, db), {
    status: 'not_accepted',
  })
  assert.equal(writes(w).length, 0)
})

void test('a changed approved deal gives blocked_stale and writes no contract', async () => {
  const { w, db } = world('accepted')
  w.contracts.find((c) => c.id === 10)!.status = 'replaced'
  w.contracts.push(deal(20, { player_id: 1, cap_hit: 2_200_000, signed_season_id: 2 }))
  assert.deepEqual(await x.executeAgreedDeal({ talkId: 1 }, NOW, db), { status: 'blocked_stale' })
  assert.equal(w.talk?.state, 'blocked_stale')
  assert.equal(w.contracts.filter((c) => c.batch !== undefined && c.batch !== null).length, 0)
})

void test('a player who has no deal now but had one when the talk opened is stale too', async () => {
  const { w, db } = world('accepted')
  w.contracts = w.contracts.filter((c) => c.id !== 10)
  assert.deepEqual(await x.executeAgreedDeal({ talkId: 1 }, NOW, db), { status: 'blocked_stale' })
})

void test('a new club season since the talk opened gives blocked_stale', async () => {
  const { w, db } = world('accepted', { club_season_id: 1 })
  assert.deepEqual(await x.executeAgreedDeal({ talkId: 1 }, NOW, db), { status: 'blocked_stale' })
  assert.equal(w.talk?.state, 'blocked_stale')
})

void test('the cap is checked again on the locked rows: over the cap gives blocked_cap and no deal', async () => {
  const { w, db } = world('accepted')
  w.contracts.push(
    deal(30, { player_id: 3, cap_hit: 20_000_000, length_years: 5, signed_season_id: 2 }),
  )
  for (let i = 0; i < 4; i++)
    w.contracts.push(
      deal(40 + i, {
        player_id: null,
        ai_name: `AI ${String(i)}`,
        is_ai: true,
        cap_hit: 20_000_000,
        length_years: 5,
        signed_season_id: 2,
      }),
    )
  const r = await x.executeAgreedDeal({ talkId: 1 }, NOW, db)
  assert.equal(r.status, 'blocked_cap')
  assert.equal(w.talk?.state, 'blocked')
  assert.equal(
    w.contracts.some((c) => c.batch === 'fo:1'),
    false,
  )
  assert.equal(w.contracts.find((c) => c.id === 10)?.status, 'approved', 'the old deal stays')
})

void test('a sheet outside the range, with a wrong hash or no sheet gives blocked_range and no deal', async () => {
  const wild = rules.sheetOf(1, 1, { ...TERMS, capHit: 9_000_000 }, 'a', 'b')
  let { w, db } = world('accepted', {
    sheet_json: wild,
    sheet_hash: rules.sheetHash(1, 1, wild.terms, 2),
  })
  assert.deepEqual(await x.executeAgreedDeal({ talkId: 1 }, NOW, db), {
    status: 'blocked_range',
    code: 'out_of_range',
  })
  ;({ w, db } = world('accepted', { sheet_hash: 'f'.repeat(64) }))
  assert.deepEqual(await x.executeAgreedDeal({ talkId: 1 }, NOW, db), {
    status: 'blocked_range',
    code: 'bad_hash',
  })
  ;({ w, db } = world('accepted', { sheet_json: null, sheet_hash: null }))
  assert.deepEqual(await x.executeAgreedDeal({ talkId: 1 }, NOW, db), {
    status: 'blocked_range',
    code: 'no_sheet',
  })
  assert.equal(
    w.contracts.some((c) => c.batch === 'fo:1'),
    false,
  )
})

void test('a failure after the contract insert rolls the whole transaction back', async () => {
  const { w, db } = world('accepted')
  w.contracts.push(deal(99, { player_id: 7, status: 'replaced', batch: 'fo:1' })) // the unique index would refuse a second fo:1
  await assert.rejects(() => x.executeAgreedDeal({ talkId: 1 }, NOW, db))
  assert.deepEqual(w.txs, [{ id: 1, outcome: 'rollback' }])
  assert.equal(w.talk?.state, 'accepted')
  assert.equal(
    w.contracts.find((c) => c.id === 10)?.status,
    'approved',
    'the retire was rolled back',
  )
})

// ── Accept ───────────────────────────────────────────────────────────────────

void test('acceptSheet: the talk player, the current version and hash, state offered: accepted', async () => {
  const { w, db, hash } = world('offered')
  assert.deepEqual(await x.acceptSheet({ talkId: 1, userId: USER, version: 1, hash }, NOW, db), {
    ok: true,
    already: false,
  })
  assert.deepEqual([w.talk?.state, w.talk?.accepted_by], ['accepted', 'player'])
})

void test('acceptSheet: a wrong user, an old version, a wrong hash and a wrong state change nothing', async () => {
  const cases: [
    string,
    Record<string, unknown>,
    { userId?: string; version?: number; hash?: string },
    string,
  ][] = [
    ['offered', {}, { userId: '222222222222222222' }, 'wrong_user'],
    ['offered', {}, { userId: 'not-a-snowflake' }, 'wrong_user'],
    ['offered', {}, { version: 2 }, 'stale_sheet'],
    ['offered', {}, { hash: 'a'.repeat(64) }, 'stale_sheet'],
    ['open', {}, {}, 'wrong_state'],
    ['frozen', {}, {}, 'wrong_state'],
    ['reversed', {}, {}, 'wrong_state'],
    ['offered', { origin: 'default' }, {}, 'wrong_origin'],
  ]
  for (const [state, over, a, code] of cases) {
    const { w, db, hash } = world(state, over)
    const res = await x.acceptSheet(
      { talkId: 1, userId: a.userId ?? USER, version: a.version ?? 1, hash: a.hash ?? hash },
      NOW,
      db,
    )
    assert.deepEqual(res, { ok: false, code }, `${state} ${code}`)
    assert.equal(writes(w).length, 0, `${state} ${code} wrote`)
  }
})

void test('acceptSheet: a second press is `already`, also after execution', async () => {
  const { db, hash, w } = world('accepted')
  assert.deepEqual(await x.acceptSheet({ talkId: 1, userId: USER, version: 1, hash }, NOW, db), {
    ok: true,
    already: true,
  })
  w.talk!.state = 'executed'
  assert.deepEqual(await x.acceptSheet({ talkId: 1, userId: USER, version: 1, hash }, NOW, db), {
    ok: true,
    already: true,
  })
})

void test('acceptDefault: only a default row, only at or after the deadline, once', async () => {
  let { w, db } = world('offered', { origin: 'default' }, { due: false })
  assert.deepEqual(await x.acceptDefault(1, NOW, db), { ok: false, code: 'before_deadline' })
  assert.equal(writes(w).length, 0)
  ;({ w, db } = world('offered', { origin: 'default' }, { due: true }))
  assert.deepEqual(await x.acceptDefault(1, NOW, db), { ok: true, already: false })
  assert.equal(w.talk?.accepted_by, 'sully_default')
  assert.deepEqual(await x.acceptDefault(1, NOW, db), { ok: true, already: true })
  ;({ w, db } = world('offered', { origin: 'talks' }, { due: true }))
  assert.deepEqual(await x.acceptDefault(1, NOW, db), { ok: false, code: 'wrong_origin' })
  assert.equal(writes(w).length, 0)
})

// ── Undo ─────────────────────────────────────────────────────────────────────

void test('undo: the office deal is retired, the replaced deal is approved again, the talk is reversed', async () => {
  const { w, db } = world('accepted')
  const done = await x.executeAgreedDeal({ talkId: 1 }, NOW, db)
  assert.equal(done.status, 'executed')
  const u = await x.undoOfficeDeal({ talkId: 1, actor: { playerId: null, name: 'admin' } }, NOW, db)
  assert.deepEqual(u, { ok: true, already: false, retiredContractId: 100, restoredContractId: 10 })
  assert.equal(w.contracts.find((c) => c.id === 100)?.status, 'replaced')
  assert.equal(w.contracts.find((c) => c.id === 10)?.status, 'approved')
  assert.equal(w.talk?.state, 'reversed')
  // a second Undo writes nothing
  const before = writes(w).length
  assert.deepEqual(
    await x.undoOfficeDeal({ talkId: 1, actor: { playerId: null, name: 'admin' } }, NOW, db),
    { ok: true, already: true, retiredContractId: 100, restoredContractId: 10 },
  )
  assert.equal(writes(w).length, before)
})

void test('undo then a second Accept or Execute on the old sheet cannot make a deal', async () => {
  const { w, db, hash } = world('accepted')
  await x.executeAgreedDeal({ talkId: 1 }, NOW, db)
  await x.undoOfficeDeal({ talkId: 1, actor: { playerId: null, name: 'admin' } }, NOW, db)
  assert.deepEqual(await x.acceptSheet({ talkId: 1, userId: USER, version: 1, hash }, NOW, db), {
    ok: false,
    code: 'wrong_state',
  })
  assert.deepEqual(await x.executeAgreedDeal({ talkId: 1 }, NOW, db), { status: 'not_accepted' })
  assert.equal(w.contracts.filter((c) => c.batch === 'fo:1').length, 1)
})

void test('undo is refused when the talk is not executed or the office deal is no longer current', async () => {
  const a = world('offered')
  assert.deepEqual(
    await x.undoOfficeDeal({ talkId: 1, actor: { playerId: null, name: 'a' } }, NOW, a.db),
    { ok: false, code: 'not_executed' },
  )
  const b = world('accepted')
  await x.executeAgreedDeal({ talkId: 1 }, NOW, b.db)
  b.w.contracts.find((c) => c.id === 100)!.status = 'replaced' // the operator set another deal since
  assert.deepEqual(
    await x.undoOfficeDeal({ talkId: 1, actor: { playerId: null, name: 'a' } }, NOW, b.db),
    { ok: false, code: 'not_current' },
  )
  const c = world('accepted')
  await x.executeAgreedDeal({ talkId: 1 }, NOW, c.db)
  c.w.contracts.find((k) => k.id === 10)!.status = 'proposed'
  assert.deepEqual(
    await x.undoOfficeDeal({ talkId: 1, actor: { playerId: null, name: 'a' } }, NOW, c.db),
    { ok: false, code: 'base_unavailable' },
  )
  assert.equal(c.w.talk?.state, 'executed')
})

// ── Override hook ────────────────────────────────────────────────────────────

void test('the override hook closes a live talk inside the given transaction and keeps the note out of the audit', async () => {
  const { w, db } = world('offered')
  const closed = await db.transaction((tx) =>
    x.overrideCloseTalk(tx, 1, { note: 'PRIVATE-REASON', now: NOW }),
  )
  assert.deepEqual(closed, [1])
  assert.equal(w.talk?.state, 'overridden')
  assert.ok(
    w.log.some((l) => l.params.includes('PRIVATE-REASON')),
    'the note is stored',
  )
  assert.ok(
    !w.audits.some((a) => JSON.stringify(a).includes('PRIVATE-REASON')),
    'the note is not audited',
  )
  assert.deepEqual(await x.executeAgreedDeal({ talkId: 1 }, NOW, db), { status: 'not_accepted' })
})

void test('the override hook leaves a final talk alone and returns no id', async () => {
  const { w, db } = world('executed')
  assert.deepEqual(await db.transaction((tx) => x.overrideCloseTalk(tx, 1, {})), [])
  assert.equal(w.talk?.state, 'executed')
})
