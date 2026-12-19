import test from 'node:test'
import assert from 'node:assert/strict'
import { fetchGameResult, fetchNightCard, fetchUnlock } from './web-client.ts'

void test('sends the token header and parses the contract', async () => {
  let header: string | null = null
  const fake = (async (_u: URL | string, init?: RequestInit) => {
    header = new Headers(init?.headers).get('x-internal-token')
    return new Response('{"bad": true}', { status: 200 })
  }) as typeof fetch
  await assert.rejects(
    fetchGameResult({ webBaseUrl: 'http://web:3000', token: 't'.repeat(32), matchId: 1 }, fake),
    /discord contract/,
  )
  assert.equal(header, 't'.repeat(32))
})

void test('non-2xx is an error naming only the status', async () => {
  const fake = (async () => new Response('nope', { status: 404 })) as typeof fetch
  await assert.rejects(
    fetchGameResult({ webBaseUrl: 'http://web:3000', token: 't'.repeat(32), matchId: 1 }, fake),
    /game data HTTP 404/,
  )
})

void test('fetchUnlock: token header, data route, contract-parsed', async () => {
  let url = ''
  const fake = (async (u: URL | string) => {
    url = String(u)
    return new Response('{"bad":1}', { status: 200 })
  }) as typeof fetch
  await assert.rejects(
    fetchUnlock({ webBaseUrl: 'http://web:3000', token: 't'.repeat(32), eventId: 9 }, fake),
    /discord contract/,
  )
  assert.equal(url, 'http://web:3000/internal/discord/unlock/9/data')
})

void test('fetchNightCard: token header, data route, soFar flag, contract-parsed', async () => {
  const seen: { url: string; header: string | null }[] = []
  const fake = (async (u: URL | string, init?: RequestInit) => {
    seen.push({ url: String(u), header: new Headers(init?.headers).get('x-internal-token') })
    return new Response('{"bad":1}', { status: 200 })
  }) as typeof fetch
  const base = { webBaseUrl: 'http://web:3000', token: 't'.repeat(32), night: '2026-12-18' }
  await assert.rejects(fetchNightCard({ ...base, soFar: false }, fake), /discord night contract/)
  await assert.rejects(fetchNightCard({ ...base, soFar: true }, fake), /discord night contract/)
  assert.deepEqual(
    seen.map((s) => s.url),
    [
      'http://web:3000/internal/discord/night/2026-12-18/data',
      'http://web:3000/internal/discord/night/2026-12-18/data?soFar=1',
    ],
  )
  assert.ok(seen.every((s) => s.header === 't'.repeat(32)))
})

void test('fetchNightCard: a 404 is an error (a retry), never a skip', async () => {
  const fake = (async () => new Response('nope', { status: 404 })) as typeof fetch
  await assert.rejects(
    fetchNightCard(
      { webBaseUrl: 'http://web:3000', token: 't'.repeat(32), night: '2026-12-18', soFar: false },
      fake,
    ),
    /night data HTTP 404/,
  )
})
