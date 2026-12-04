import test from 'node:test'
import assert from 'node:assert/strict'
import { foThreadName, joinOpenFoThreads, watchFoThreads } from './threads.ts'

const GUILD = '111111111111111111'
const CHAN = '222222222222222222'

void test('the thread name is "Contract talks: <site name>", cut at 100 characters', () => {
  assert.equal(foThreadName(' Player A '), 'Contract talks: Player A')
  assert.equal(foThreadName('x'.repeat(200)).length, 100)
})

function fakeFetch(
  threads: { id: string; parent_id: string }[],
  joinStatus: (id: string, n: number) => number,
) {
  const calls: string[] = []
  const counts = new Map<string, number>()
  const fetchImpl = (async (url: string, init: RequestInit) => {
    if (init.method === 'GET') {
      calls.push('list')
      return new Response(JSON.stringify({ threads }), { status: 200 })
    }
    const id = url.split('/channels/')[1]!.split('/')[0]!
    const n = (counts.get(id) ?? 0) + 1
    counts.set(id, n)
    calls.push(`join:${id}`)
    const status = joinStatus(id, n)
    return new Response(status === 429 ? JSON.stringify({ retry_after: 0.5 }) : null, { status })
  }) as unknown as typeof fetch
  return { fetchImpl, calls }
}

void test('Ray joins the active threads under the front office channel only, spaced, and logs one count line', async () => {
  const f = fakeFetch(
    [
      { id: 'T1', parent_id: CHAN },
      { id: 'T2', parent_id: '999999999999999999' },
      { id: 'T3', parent_id: CHAN },
    ],
    () => 204,
  )
  const logs: string[] = []
  const sleeps: number[] = []
  const joined = new Set<string>()
  const n = await joinOpenFoThreads({
    token: 'SECRET-TOKEN-ray',
    guildId: GUILD,
    channelId: CHAN,
    log: (m) => logs.push(m),
    fetchImpl: f.fetchImpl,
    sleep: async (ms) => void sleeps.push(ms),
    joined,
  })
  assert.equal(n, 2)
  assert.deepEqual(f.calls, ['list', 'join:T1', 'join:T3'])
  assert.deepEqual(sleeps, [600])
  assert.deepEqual(logs, ['[frontoffice] thread join: Ray is in 2 of 2 open threads'])
  // A re-check with nothing new is silent.
  logs.length = 0
  await joinOpenFoThreads({
    token: 'SECRET-TOKEN-ray',
    guildId: GUILD,
    channelId: CHAN,
    log: (m) => logs.push(m),
    fetchImpl: f.fetchImpl,
    sleep: async () => undefined,
    joined,
    tag: 'recheck: ',
  })
  assert.deepEqual(logs, [])
})

void test('a 429 on a join is retried; a thread that keeps failing is counted, logged without the token, and the pass ends', async () => {
  const f = fakeFetch(
    [
      { id: 'T1', parent_id: CHAN },
      { id: 'T2', parent_id: CHAN },
    ],
    (id, n) => (id === 'T1' ? (n < 2 ? 429 : 204) : 403),
  )
  const logs: string[] = []
  const n = await joinOpenFoThreads({
    token: 'SECRET-TOKEN-ray',
    guildId: GUILD,
    channelId: CHAN,
    log: (m) => logs.push(m),
    fetchImpl: f.fetchImpl,
    sleep: async () => undefined,
  })
  assert.equal(n, 1)
  const text = logs.join('\n')
  assert.ok(text.includes('rate limited (429)'))
  assert.ok(text.includes('thread T2: failed (Discord bot HTTP 403)'))
  assert.ok(text.includes('Ray is in 1 of 2 open threads (1 failed'))
  assert.ok(!text.includes('SECRET'))
  assert.ok(!text.includes('[press]'))
})

void test('a thread list that fails is logged once and ends the pass; it never throws', async () => {
  const logs: string[] = []
  const n = await joinOpenFoThreads({
    token: 't',
    guildId: GUILD,
    channelId: CHAN,
    log: (m) => logs.push(m),
    fetchImpl: (async () => new Response(null, { status: 500 })) as unknown as typeof fetch,
    sleep: async () => undefined,
  })
  assert.equal(n, 0)
  assert.equal(logs.length, 1)
  assert.match(
    logs[0]!,
    /^\[frontoffice\] thread join: open threads not listed \(Discord bot HTTP 500\)$/,
  )
})

void test('watchFoThreads: start-up pass, then a re-check each interval, until stopped', async () => {
  const f = fakeFetch([{ id: 'T1', parent_id: CHAN }], () => 204)
  const logs: string[] = []
  let sleeps = 0
  let stop: () => void = () => undefined
  const sleep = async (ms: number) => {
    sleeps++
    if (ms === 300_000 && sleeps > 2) stop()
  }
  stop = watchFoThreads({
    token: 't',
    guildId: GUILD,
    channelId: CHAN,
    log: (m) => logs.push(m),
    fetchImpl: f.fetchImpl,
    sleep,
  })
  await new Promise((r) => setImmediate(r))
  await new Promise((r) => setImmediate(r))
  assert.ok(f.calls.filter((c) => c === 'list').length >= 2)
  assert.equal(f.calls.filter((c) => c === 'join:T1').length, 1)
  stop()
})
