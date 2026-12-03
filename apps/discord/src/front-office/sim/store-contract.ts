import assert from 'node:assert/strict'
import test from 'node:test'
import {
  FO_LIMITS,
  sheetHash,
  sheetOf,
  type DealTerms,
  type NegotiationRow,
} from '@eanhl/db/front-office'
import { createClock, createRng } from './clock.ts'
import { buildFixtures, discordOf, idOf } from './fixtures.ts'
import { createMemoryStore, type MemoryStore } from './memory-store.ts'

/**
 * The shared contract table of the talk store (plan task F15): the rules every implementation of
 * the store must keep, written against the store interface only. The memory store runs it in
 * `memory-store.test.ts`. The database store keeps the same rules in SQL (F5): its tests pin the
 * statements (`queries/__tests__/front-office*.test.ts`) and ran the real functions in PGlite. Pass
 * a second `make` here to run the same table against another implementation.
 */

export interface ContractWorld {
  ms: MemoryStore
  /** The terms of a legal sheet for player A (inside the range). */
  terms: DealTerms
}

export function makeContractWorld(): ContractWorld {
  const built = buildFixtures({ jitterFair: false, jitter: false }, 1)
  const clock = createClock('2026-12-10T18:00:00.000Z')
  const ms = createMemoryStore({ ...built.init, clock, rng: createRng(1) })
  return { ms, terms: { contractType: 'one-way', capHit: 3_675_000, seasons: 3 } }
}

async function openTalk(w: ContractWorld): Promise<NegotiationRow> {
  const snap = w.ms.mem.fair.get(idOf('A'))
  assert.ok(snap !== undefined)
  const base = await w.ms.store.getApprovedContract(idOf('A'))
  const r = await w.ms.store.openNegotiation({
    playerId: idOf('A'),
    clubSeasonId: w.ms.st.season.id,
    origin: 'talks',
    mode: 'self',
    baseContractId: base?.id ?? null,
    snapshot: snap,
    threadId: 't-1',
    patience: FO_LIMITS.patienceStart,
  })
  assert.ok(r.ok)
  return r.row
}

async function offer(
  w: ContractWorld,
  talk: NegotiationRow,
  terms = w.terms,
  version = 1,
): Promise<string> {
  const hash = sheetHash(talk.id, version, terms, talk.clubSeasonId)
  const set = await w.ms.store.setSheet({
    talkId: talk.id,
    version,
    sheet: sheetOf(talk.id, version, terms, 'Season 2', 'Season 4'),
    hash,
  })
  assert.ok(set.ok, JSON.stringify(set))
  return hash
}

async function accepted(w: ContractWorld): Promise<NegotiationRow> {
  const talk = await openTalk(w)
  const hash = await offer(w, talk)
  const acc = await w.ms.store.acceptSheet({
    talkId: talk.id,
    userId: discordOf('A'),
    version: 1,
    hash,
  })
  assert.ok(acc.ok)
  return talk
}

export function storeContract(name: string, make: () => ContractWorld): void {
  void test(`${name}: one talk per player per club season`, async () => {
    const w = make()
    await openTalk(w)
    const snapshot = w.ms.mem.fair.get(idOf('A'))
    assert.ok(snapshot !== undefined)
    const again = await w.ms.store.openNegotiation({
      playerId: idOf('A'),
      clubSeasonId: w.ms.st.season.id,
      origin: 'talks',
      mode: 'self',
      baseContractId: null,
      snapshot,
      threadId: 't-2',
      patience: 3,
    })
    assert.deepEqual(again, { ok: false, code: 'exists' })
  })

  void test(`${name}: a sheet needs its own hash and a legal sheet; a version only goes up`, async () => {
    const w = make()
    const talk = await openTalk(w)
    const bad = await w.ms.store.setSheet({
      talkId: talk.id,
      version: 1,
      sheet: sheetOf(talk.id, 1, w.terms, 'a', 'b'),
      hash: 'f'.repeat(64),
    })
    assert.deepEqual(bad, { ok: false, code: 'bad_hash' })
    const wild = { ...w.terms, capHit: 9_000_000 }
    const out = await w.ms.store.setSheet({
      talkId: talk.id,
      version: 1,
      sheet: sheetOf(talk.id, 1, wild, 'a', 'b'),
      hash: sheetHash(talk.id, 1, wild, talk.clubSeasonId),
    })
    assert.deepEqual(out, { ok: false, code: 'bad_sheet' })
    await offer(w, talk)
    const old = await w.ms.store.setSheet({
      talkId: talk.id,
      version: 1,
      sheet: sheetOf(talk.id, 1, w.terms, 'a', 'b'),
      hash: sheetHash(talk.id, 1, w.terms, talk.clubSeasonId),
    })
    assert.deepEqual(old, { ok: false, code: 'stale_version' })
  })

  void test(`${name}: Accept is for the talk's player, the current version and hash only`, async () => {
    const w = make()
    const talk = await openTalk(w)
    const hash = await offer(w, talk)
    const user = discordOf('A')
    assert.deepEqual(
      await w.ms.store.acceptSheet({ talkId: talk.id, userId: discordOf('B'), version: 1, hash }),
      { ok: false, code: 'wrong_user' },
    )
    assert.deepEqual(
      await w.ms.store.acceptSheet({ talkId: talk.id, userId: user, version: 2, hash }),
      { ok: false, code: 'stale_sheet' },
    )
    assert.deepEqual(
      await w.ms.store.acceptSheet({
        talkId: talk.id,
        userId: user,
        version: 1,
        hash: 'a'.repeat(64),
      }),
      { ok: false, code: 'stale_sheet' },
    )
    assert.equal((await w.ms.store.getNegotiation(talk.id))?.state, 'offered')
    assert.deepEqual(
      await w.ms.store.acceptSheet({ talkId: talk.id, userId: user, version: 1, hash }),
      { ok: true, already: false },
    )
    assert.deepEqual(
      await w.ms.store.acceptSheet({ talkId: talk.id, userId: user, version: 1, hash }),
      { ok: true, already: true },
    )
  })

  void test(`${name}: execution happens once; a second call is already_done`, async () => {
    const w = make()
    const talk = await accepted(w)
    const first = await w.ms.store.executeAgreedDeal(talk.id, 'player')
    assert.equal(first.status, 'executed')
    const second = await w.ms.store.executeAgreedDeal(talk.id, 'player')
    assert.equal(second.status, 'already_done')
    assert.equal(w.ms.st.dealsWritten.length, 1)
    const row = await w.ms.store.getNegotiation(talk.id)
    assert.equal(row?.state, 'executed')
    assert.notEqual(row.executedContractId, null)
    assert.notEqual(row.executedAt, null)
    const now = await w.ms.store.getApprovedContract(idOf('A'))
    assert.equal(now?.capHit, w.terms.capHit)
    assert.equal(
      w.ms.mem.contracts.filter((c) => c.playerId === idOf('A') && c.status === 'approved').length,
      1,
    )
  })

  void test(`${name}: a talk that is not accepted, or accepted by someone else, does not execute`, async () => {
    const w = make()
    const talk = await openTalk(w)
    await offer(w, talk)
    assert.equal((await w.ms.store.executeAgreedDeal(talk.id, 'player')).status, 'not_accepted')
    const w2 = make()
    const t2 = await accepted(w2)
    assert.equal(
      (await w2.ms.store.executeAgreedDeal(t2.id, 'sully_default')).status,
      'not_accepted',
    )
    assert.equal(w2.ms.st.dealsWritten.length, 0)
  })

  void test(`${name}: a changed base deal is stale and writes nothing`, async () => {
    const w = make()
    const talk = await accepted(w)
    // the approved deal is replaced by an edit that does not touch the talk (the site's own form)
    const old = w.ms.mem.contracts.find((c) => c.playerId === idOf('A') && c.status === 'approved')
    assert.ok(old !== undefined)
    old.status = 'superseded'
    w.ms.mem.contracts.push({ ...old, id: 9999, status: 'approved', capHit: 3_900_000 })
    const r = await w.ms.store.executeAgreedDeal(talk.id, 'player')
    assert.equal(r.status, 'blocked_stale')
    assert.equal(w.ms.st.dealsWritten.length, 0)
  })

  void test(`${name}: the cap is checked again at execution`, async () => {
    const w = make()
    const talk = await accepted(w)
    const b = w.ms.mem.contracts.find((c) => c.playerId === idOf('B') && c.status === 'approved')
    assert.ok(b !== undefined)
    b.capHit += 30_000_000
    const r = await w.ms.store.executeAgreedDeal(talk.id, 'player')
    assert.equal(r.status, 'blocked_cap')
    assert.equal(w.ms.st.dealsWritten.length, 0)
  })

  void test(`${name}: the guarded update never sets accepted, executed or a final state`, async () => {
    const w = make()
    const talk = await openTalk(w)
    await assert.rejects(w.ms.store.updateNegotiation(talk.id, { state: 'executed' }))
    await assert.rejects(w.ms.store.updateNegotiation(talk.id, { state: 'accepted' }))
    await assert.rejects(w.ms.store.updateNegotiation(talk.id, { acceptedBy: 'player' } as never))
    const ok = await w.ms.store.updateNegotiation(talk.id, { patience: 2 })
    assert.equal(ok.patience, 2)
  })

  void test(`${name}: a goal is closed once and a closed goal never changes`, async () => {
    const w = make()
    const g = await w.ms.store.insertGoal({
      playerId: idOf('A'),
      clubSeasonId: w.ms.st.season.id,
      setter: 'ray',
      kind: 'points_pg',
      spec: {},
      threadId: null,
    })
    await w.ms.store.updateGoal(g.id, { status: 'active', fromAt: '2026-12-01T00:00:00.000Z' })
    const at = '2026-12-10T00:00:00.000Z'
    assert.deepEqual(
      await w.ms.store.applyGoalChecks([{ id: g.id, status: 'met', result: null, checkedAt: at }]),
      [g.id],
    )
    assert.deepEqual(
      await w.ms.store.applyGoalChecks([
        { id: g.id, status: 'missed', result: null, checkedAt: at },
      ]),
      [],
    )
    const after = await w.ms.store.updateGoal(g.id, { status: 'active' })
    assert.equal(after.status, 'met')
  })

  void test(`${name}: an executed talk is claimed for announcement once`, async () => {
    const w = make()
    const talk = await accepted(w)
    await w.ms.store.executeAgreedDeal(talk.id, 'player')
    const [a, b] = await Promise.all([
      w.ms.announce.claimAnnouncements(10),
      w.ms.announce.claimAnnouncements(10),
    ])
    assert.equal(a.length + b.length, 1)
    assert.deepEqual(await w.ms.announce.claimAnnouncements(10), [])
  })

  void test(`${name}: an Undo makes the earlier deal approved again and the talk reversed, once`, async () => {
    const w = make()
    const talk = await accepted(w)
    await w.ms.store.executeAgreedDeal(talk.id, 'player')
    assert.deepEqual(w.ms.admin.undo(talk.id), { ok: true })
    assert.equal((await w.ms.store.getApprovedContract(idOf('A')))?.capHit, 3_500_000)
    assert.equal((await w.ms.store.getNegotiation(talk.id))?.state, 'reversed')
    // the old sheet cannot make a deal any more
    assert.equal((await w.ms.store.executeAgreedDeal(talk.id, 'player')).status, 'not_accepted')
    assert.equal(w.ms.st.dealsWritten.length, 1)
  })

  void test(`${name}: a settings read that fails means every switch is OFF`, async () => {
    const w = make()
    w.ms.mem.settingsFail = true
    const s = await w.ms.store.getSettings()
    assert.equal(s.talksOn || s.goalsOn || s.deadlineOn, false)
  })
}
