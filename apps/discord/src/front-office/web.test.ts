import test from 'node:test'
import assert from 'node:assert/strict'
import { createFoWebClient, parseCapSheet, parseSnapshot } from './web.ts'

const SNAP = {
  fair: { contractType: 'one-way', capHit: 4_000_000, seasons: 3, value: 0.4 },
  ruleVersion: 'contracts-v2.1',
  inputs: { noHistory: false },
  at: '2026-12-04T18:00:00.000Z',
}

const SHEET = {
  currentIndex: 5,
  currentLabel: 'Season 2, NHL 27',
  cap: 104_000_000,
  payroll: 84_250_000,
  capSpace: 19_750_000,
  payrollBySeason: [
    { k: 0, label: 'Season 2, NHL 27', payroll: 84_250_000, space: 19_750_000 },
    { k: 1, label: null, payroll: 70_000_000, space: 34_000_000 },
  ],
  deals: [
    {
      ownerKey: 'p5',
      playerId: 5,
      name: 'Player A',
      isAi: false,
      contractType: 'one-way',
      capHit: 4_000_000,
      lengthYears: 3,
      signedIndex: 4,
      yearsLeft: 2,
      gm_note: 'PRIVATE',
    },
    {
      ownerKey: 'ai:lehmann',
      playerId: null,
      name: 'Lehmann',
      isAi: true,
      contractType: 'two-way',
      capHit: 900_000,
      lengthYears: 1,
      signedIndex: 5,
      yearsLeft: 1,
    },
  ],
}

const reply = (status: number, body?: unknown): Response =>
  new Response(body === undefined ? null : JSON.stringify(body), { status })

function client(res: Response | Error, seen: { url?: string; token?: string | null } = {}) {
  const f: typeof fetch = async (url, init) => {
    seen.url = typeof url === 'string' ? url : url instanceof URL ? url.href : url.url
    seen.token = new Headers(init?.headers).get('x-internal-token')
    if (res instanceof Error) throw res
    return res
  }
  return createFoWebClient({ webBaseUrl: 'http://web:3000', token: 'tok-secret-1234567' }, f)
}

void test('fair deal: a good answer is the snapshot; the token goes in the header only', async () => {
  const seen: { url?: string; token?: string | null } = {}
  const r = await client(reply(200, SNAP), seen).fairDeal(42)
  assert.equal(r.status, 'ok')
  assert.equal(seen.url, 'http://web:3000/internal/front-office/fair-deal/42')
  assert.equal(seen.token, 'tok-secret-1234567')
  assert.ok(!seen.url.includes('tok-secret'))
})

void test('fair deal: 404 is none; 503, a network error, a bad shape and a bad id are unavailable (never "no history")', async () => {
  assert.deepEqual(await client(reply(404)).fairDeal(42), { status: 'none' })
  assert.deepEqual(await client(reply(503)).fairDeal(42), { status: 'unavailable' })
  assert.deepEqual(await client(reply(500)).fairDeal(42), { status: 'unavailable' })
  assert.deepEqual(await client(new Error('ECONNREFUSED')).fairDeal(42), { status: 'unavailable' })
  assert.deepEqual(await client(reply(200, { fair: {} })).fairDeal(42), { status: 'unavailable' })
  assert.deepEqual(await client(reply(200, SNAP)).fairDeal(0), { status: 'unavailable' })
  assert.deepEqual(await client(reply(200, SNAP)).fairDeal(1.5), { status: 'unavailable' })
})

void test('cap sheet: parsed field by field, a private field does not ride along', async () => {
  const r = await client(reply(200, SHEET)).capSheet()
  assert.ok(r.status === 'ok')
  assert.equal(r.sheet.deals.length, 2)
  assert.equal(r.sheet.payrollBySeason[1]?.label, null)
  assert.ok(!JSON.stringify(r.sheet).includes('PRIVATE'))
})

void test('cap sheet: 404, 503, a network error and a broken body are unavailable (never payroll 0)', async () => {
  for (const res of [reply(404), reply(503), new Error('x'), reply(200, { cap: 1 }), reply(200)]) {
    assert.deepEqual(await client(res).capSheet(), { status: 'unavailable' })
  }
})

void test('parsers refuse a wrong type', () => {
  assert.equal(parseSnapshot(null), null)
  assert.equal(
    parseSnapshot({ ...SNAP, fair: { ...SNAP.fair, contractType: 'entry-level' } }),
    null,
  )
  assert.equal(parseCapSheet({ ...SHEET, deals: [{ name: 'x' }] }), null)
  assert.equal(parseCapSheet({ ...SHEET, payrollBySeason: 'no' }), null)
})
