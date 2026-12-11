import assert from 'node:assert/strict'
import test from 'node:test'
import { fetchPregameLineup, parsePregameLineup } from './ready-lineup.ts'

const GOOD = {
  slots: [
    { pos: 'LW', playerId: 3, name: 'Stick', open: false },
    { pos: 'C', playerId: 2, name: 'Silky', open: false },
    { pos: 'RW', playerId: null, name: null, open: true },
    { pos: 'D', playerId: 8, name: 'Sam', open: false },
    { pos: 'D', playerId: null, name: null, open: true },
    { pos: 'G', playerId: null, name: null, open: true },
  ],
  bench: [{ playerId: 5, name: 'Joey' }],
}

const opts = (fetchImpl: typeof fetch) => ({
  webBaseUrl: 'http://web:3000/',
  token: 'secret-token',
  titleId: 7,
  playerIds: [3, 2, 8],
  fetchImpl,
})

void test('lineup route: asks the right URL with the token header and returns the slots', async () => {
  let url = ''
  let headers: HeadersInit | undefined
  const r = await fetchPregameLineup(
    opts(((u: string, init?: RequestInit) => {
      url = u
      headers = init?.headers
      return Promise.resolve(new Response(JSON.stringify(GOOD), { status: 200 }))
    }) as unknown as typeof fetch),
  )
  assert.equal(url, 'http://web:3000/internal/discord/pregame/lineup?title=7&players=3,2,8')
  assert.deepEqual(headers, { 'x-internal-token': 'secret-token' })
  assert.equal(r.slots.length, 6)
  assert.equal(r.bench[0]?.name, 'Joey')
})

void test('lineup route: fetch error, HTTP error and bad JSON all throw (the caller falls back)', async () => {
  await assert.rejects(
    fetchPregameLineup(opts((() => Promise.reject(new Error('connect refused'))) as typeof fetch)),
  )
  await assert.rejects(
    fetchPregameLineup(
      opts((() => Promise.resolve(new Response('no', { status: 503 }))) as typeof fetch),
    ),
    /HTTP 503/,
  )
  await assert.rejects(
    fetchPregameLineup(
      opts((() => Promise.resolve(new Response('<html>', { status: 200 }))) as typeof fetch),
    ),
    /bad JSON/,
  )
  await assert.rejects(
    fetchPregameLineup(
      opts((() => Promise.resolve(new Response('{"slots":1}', { status: 200 }))) as typeof fetch),
    ),
    /shape/,
  )
})

void test('lineup route: a timeout aborts the request', async () => {
  const slow = ((_u: string, init?: RequestInit) =>
    new Promise((_res, rej) => {
      init?.signal?.addEventListener('abort', () => rej(new Error('aborted')))
    })) as unknown as typeof fetch
  await assert.rejects(fetchPregameLineup({ ...opts(slow), timeoutMs: 20 }), /abort/)
})

void test('lineup parse: a slot with a wrong position is refused', () => {
  assert.throws(() =>
    parsePregameLineup({
      slots: [{ pos: 'X', playerId: null, name: null, open: true }],
      bench: [],
    }),
  )
  assert.deepEqual(parsePregameLineup({ slots: [], bench: [] }), { slots: [], bench: [] })
})
