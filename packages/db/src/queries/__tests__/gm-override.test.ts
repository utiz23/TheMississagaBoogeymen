 
/**
 * The override hook of the GM edit (front office step 1, task F13): the GM edit closes the
 * player's open talks in the same transaction, never half-writes, and never breaks the edit before
 * migration 0093 is on live. No real database: a fake seam plus a fake savepoint.
 *   pnpm --filter @eanhl/db build
 *   node --test packages/db/dist/queries/__tests__/gm-override.test.js
 */
import test from 'node:test'
import assert from 'node:assert/strict'
import { makeWorld, NOW, talkRow } from './front-office-fake.js'
import type { FoTx } from '../front-office.js'

process.env.DATABASE_URL = 'postgresql://fo-test:unused@127.0.0.1:1/unused'

const g = await import('../gm-override.js')
const { readFileSync } = await import('node:fs')

const ACTOR = { playerId: 2, name: 'Admin A' }

/** A savepoint seam over a fake tx: runs the callback, rethrows (the real one rolls back to the savepoint). */
const savepointOf =
  (tx: FoTx) =>
  <R>(fn: (t: FoTx) => Promise<R>): Promise<R> =>
    fn(tx)

class PgError extends Error {
  constructor(
    public code: string,
    msg = 'pg error',
  ) {
    super(msg)
  }
}

void test('an open talk is closed in the given transaction; the note is stored and never audited', async () => {
  const { w, db } = makeWorld({ talk: talkRow({ state: 'offered' }) })
  const closed = await db.transaction((tx) =>
    g.closeTalksOnGmEdit(savepointOf(tx), 1, { note: 'PRIVATE-REASON', now: NOW, actor: ACTOR }),
  )
  assert.deepEqual(closed, [1])
  assert.equal(w.talk?.state, 'overridden')
  assert.ok(w.log.some((l) => l.params.includes('PRIVATE-REASON')))
  assert.ok(!w.audits.some((a) => JSON.stringify(a).includes('PRIVATE-REASON')))
  assert.ok(w.audits.some((a) => a.kind === 'fo_override'))
})

void test('a player with no open talk: nothing closed, no error', async () => {
  const { w, db } = makeWorld({ talk: talkRow({ state: 'executed' }) })
  const closed = await db.transaction((tx) =>
    g.closeTalksOnGmEdit(savepointOf(tx), 1, { note: null, now: NOW, actor: ACTOR }),
  )
  assert.deepEqual(closed, [])
  assert.equal(w.talk?.state, 'executed')
})

void test('migration 0093 not applied (undefined table or column): the edit goes on, nothing is closed', async () => {
  for (const code of ['42P01', '42703']) {
    const sp = () => Promise.reject(new PgError(code))
    assert.deepEqual(await g.closeTalksOnGmEdit(sp, 1, { note: null, now: NOW, actor: ACTOR }), [])
  }
  // the driver may wrap the error: the code sits on `cause`
  const wrapped = () =>
    Promise.reject(new Error('Failed query', { cause: new PgError('42P01', 'relation missing') }))
  assert.deepEqual(
    await g.closeTalksOnGmEdit(wrapped, 1, { note: null, now: NOW, actor: ACTOR }),
    [],
  )
})

void test('a deadlock, a lost lock wait or a serialization failure is a retryable error, never swallowed', async () => {
  for (const code of ['40P01', '55P03', '40001']) {
    const sp = () => Promise.reject(new PgError(code))
    await assert.rejects(
      g.closeTalksOnGmEdit(sp, 1, { note: null, now: NOW, actor: ACTOR }),
      (e: unknown) => e instanceof g.GmEditRetryableError && e.retryable,
    )
  }
  const wrapped = () =>
    Promise.reject(new Error('Failed query', { cause: new PgError('40P01', 'deadlock detected') }))
  await assert.rejects(
    g.closeTalksOnGmEdit(wrapped, 1, { note: null, now: NOW, actor: ACTOR }),
    g.GmEditRetryableError,
  )
})

void test('any other database error is rethrown unchanged (the GM edit rolls back: fail closed)', async () => {
  const boom = new PgError('23505', 'unique violation')
  await assert.rejects(
    g.closeTalksOnGmEdit(() => Promise.reject(boom), 1, { note: null, now: NOW, actor: ACTOR }),
    (e: unknown) => e === boom,
  )
  const plain = new Error('connection lost')
  await assert.rejects(
    g.closeTalksOnGmEdit(() => Promise.reject(plain), 1, { note: null, now: NOW, actor: ACTOR }),
    (e: unknown) => e === plain,
  )
})

void test('the retryable error message holds no private value and no SQL', () => {
  const e = new g.GmEditRetryableError()
  assert.equal(e.retryable, true)
  assert.match(e.message, /Try again/)
  assert.ok(!/select|update|talk/i.test(e.message))
})

void test('saveGmContract takes the execution lock first, runs the hook in a savepoint after the new deal, in the same transaction', () => {
  const src = readFileSync(new URL('../../../src/queries/contracts.ts', import.meta.url), 'utf8')
  const start = src.indexOf('export async function saveGmContract')
  const body = src.slice(start, src.indexOf('export async function approveAllContractProposals'))
  const lock = body.indexOf('execLockSql()')
  const retire = body.indexOf("retire(tx, args.playerId, 'approved'")
  const insert = body.indexOf('.insert(playerContracts)')
  const hook = body.indexOf('closeTalksOnGmEdit(')
  assert.ok(lock > 0 && lock < retire, 'the execution lock comes before the first contract write')
  assert.ok(insert > retire && hook > insert, 'the hook runs after the new deal is written')
  assert.match(body, /db\.transaction\(async \(tx\) =>/)
  assert.match(body, /tx\.transaction\(/, 'the hook runs in a savepoint of the same transaction')
})
