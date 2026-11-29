import test from 'node:test'
import assert from 'node:assert/strict'
import type { PressDiscordOps } from './pass.ts'
import {
  JOIN_RETRY,
  JOIN_SPACING_MS,
  joinOpenThreads,
  joinThread,
  joinThreadWithRetry,
  listActiveThreads,
  watchOpenThreads,
  withBarlowJoin,
} from './thread-join.ts'

type Call = { url: string; method: string; auth: string }

function fakeFetch(respond: (c: Call) => Response): { fetchImpl: typeof fetch; calls: Call[] } {
  const calls: Call[] = []
  const fetchImpl = ((url: string, init: RequestInit) => {
    const c = {
      url,
      method: String(init.method),
      auth: (init.headers as Record<string, string>)['Authorization'] ?? '',
    }
    calls.push(c)
    return Promise.resolve(respond(c))
  }) as unknown as typeof fetch
  return { fetchImpl, calls }
}

const API = 'https://discord.com/api/v10'

void test('joinThread: PUT thread-members/@me with the bot token; 204 is done', async () => {
  const f = fakeFetch(() => new Response(null, { status: 204 }))
  await joinThread('tok-barlow', '400000000000000001', f.fetchImpl)
  assert.deepEqual(f.calls, [
    {
      url: `${API}/channels/400000000000000001/thread-members/@me`,
      method: 'PUT',
      auth: 'Bot tok-barlow',
    },
  ])
})

void test('joinThread: an HTTP error names the status, never the token', async () => {
  const f = fakeFetch(() => new Response(null, { status: 403 }))
  await assert.rejects(joinThread('tok-secret', 't1', f.fetchImpl), (err: Error) => {
    assert.equal(err.message, 'Discord bot HTTP 403')
    assert.ok(!err.message.includes('tok-secret'))
    return true
  })
})

void test('listActiveThreads: only the threads under the press channel', async () => {
  const f = fakeFetch(() =>
    Response.json({
      threads: [
        { id: 't1', parent_id: 'press' },
        { id: 't2', parent_id: 'general' },
        { id: 't3', parent_id: 'press' },
        { parent_id: 'press' },
      ],
      members: [],
    }),
  )
  assert.deepEqual(await listActiveThreads('tok', 'guild', 'press', f.fetchImpl), ['t1', 't3'])
  assert.equal(f.calls[0]!.url, `${API}/guilds/guild/threads/active`)
  assert.equal(f.calls[0]!.method, 'GET')
})

void test('joinOpenThreads: joins each open press thread; a failed join is logged, the rest go on', async () => {
  const logs: string[] = []
  const f = fakeFetch((c) => {
    if (c.method === 'GET') {
      return Response.json({
        threads: [
          { id: 't1', parent_id: 'press' },
          { id: 't2', parent_id: 'press' },
        ],
      })
    }
    return new Response(null, { status: c.url.includes('/t1/') ? 500 : 204 })
  })
  const n = await joinOpenThreads({
    token: 'tok',
    guildId: 'g',
    channelId: 'press',
    log: (m) => logs.push(m),
    fetchImpl: f.fetchImpl,
    sleep: () => Promise.resolve(),
  })
  assert.equal(n, 1)
  assert.deepEqual(
    f.calls.filter((c) => c.method === 'PUT').map((c) => c.url),
    [`${API}/channels/t1/thread-members/@me`, `${API}/channels/t2/thread-members/@me`],
  )
  assert.deepEqual(logs, [
    '[press] thread join: thread t1: failed (Discord bot HTTP 500)',
    '[press] thread join: Barlow is in 1 of 2 open threads (1 failed after retries, next check in 5 min)',
  ])
})

void test('joinOpenThreads: the list fails → one log line, no throw', async () => {
  const logs: string[] = []
  const f = fakeFetch(() => new Response(null, { status: 401 }))
  const n = await joinOpenThreads({
    token: 'tok',
    guildId: 'g',
    channelId: 'press',
    log: (m) => logs.push(m),
    fetchImpl: f.fetchImpl,
  })
  assert.equal(n, 0)
  assert.deepEqual(logs, ['[press] thread join: open threads not listed (Discord bot HTTP 401)'])
})

function opsWithThread(): { ops: PressDiscordOps; started: string[] } {
  const started: string[] = []
  const ops: PressDiscordOps = {
    send: () => Promise.resolve('m'),
    edit: () => Promise.resolve(),
    remove: () => Promise.resolve(),
    thread: (r, _c, messageId) => {
      started.push(`${r}:${messageId}`)
      return Promise.resolve(`thread-of-${messageId}`)
    },
    dm: () => Promise.resolve(),
  }
  return { ops, started }
}

void test('withBarlowJoin: Barlow joins a thread another reporter starts; not his own', async () => {
  const { ops, started } = opsWithThread()
  const joined: string[] = []
  const wrapped = withBarlowJoin(
    ops,
    (id) => {
      joined.push(id)
      return Promise.resolve()
    },
    () => undefined,
  )
  assert.equal(await wrapped.thread('voss', 'press', 'msg-1', 'Voss — A'), 'thread-of-msg-1')
  assert.equal(await wrapped.thread('barlow', 'press', 'msg-2', 'Barlow — A'), 'thread-of-msg-2')
  assert.deepEqual(started, ['voss:msg-1', 'barlow:msg-2'])
  assert.deepEqual(joined, ['thread-of-msg-1'])
})

void test('withBarlowJoin: a failed join is logged; the thread id still comes back', async () => {
  const { ops } = opsWithThread()
  const logs: string[] = []
  const wrapped = withBarlowJoin(
    ops,
    () => Promise.reject(new Error('Discord bot HTTP 403')),
    (m) => logs.push(m),
  )
  assert.equal(await wrapped.thread('mercer', 'press', 'm9', 'x'), 'thread-of-m9')
  assert.deepEqual(logs, [
    '[press] thread join: thread thread-of-m9: failed (Discord bot HTTP 403)',
  ])
})

// --- 429 retry, spacing, periodic re-check ---

const noLog = (): void => undefined

void test('joinThreadWithRetry: a 429 with retry_after waits that long, then joins', async () => {
  const waits: number[] = []
  let n = 0
  const f = fakeFetch(() =>
    ++n === 1
      ? Response.json({ retry_after: 1.5 }, { status: 429 })
      : new Response(null, { status: 204 }),
  )
  await joinThreadWithRetry({
    token: 't',
    threadId: 'x',
    fetchImpl: f.fetchImpl,
    sleep: (ms) => (waits.push(ms), Promise.resolve()),
    log: noLog,
  })
  assert.deepEqual(waits, [1500])
  assert.equal(f.calls.length, 2)
})

void test('joinThreadWithRetry: a second 429 without retry_after backs off longer', async () => {
  const waits: number[] = []
  let n = 0
  const f = fakeFetch(() =>
    ++n <= 2 ? new Response(null, { status: 429 }) : new Response(null, { status: 204 }),
  )
  await joinThreadWithRetry({
    token: 't',
    threadId: 'x',
    fetchImpl: f.fetchImpl,
    sleep: (ms) => (waits.push(ms), Promise.resolve()),
    log: noLog,
  })
  assert.deepEqual(waits, [JOIN_RETRY.firstBackoffMs, JOIN_RETRY.firstBackoffMs * 2])
})

void test('joinThreadWithRetry: a huge retry_after is capped; endless 429 stops after maxAttempts', async () => {
  const waits: number[] = []
  const logs: string[] = []
  const f = fakeFetch(() => Response.json({ retry_after: 9999 }, { status: 429 }))
  await assert.rejects(
    joinThreadWithRetry({
      token: 't',
      threadId: 'x',
      fetchImpl: f.fetchImpl,
      sleep: (ms) => (waits.push(ms), Promise.resolve()),
      log: (m) => logs.push(m),
    }),
    /Discord bot HTTP 429/,
  )
  assert.equal(f.calls.length, JOIN_RETRY.maxAttempts)
  assert.deepEqual(waits, Array<number>(JOIN_RETRY.maxAttempts - 1).fill(JOIN_RETRY.maxWaitMs))
  assert.equal(
    logs[0],
    '[press] thread join: thread x: rate limited (429), retry 1 of 3 in 30000 ms',
  )
})

void test('joinThreadWithRetry: a non-429 error is not retried', async () => {
  const f = fakeFetch(() => new Response(null, { status: 500 }))
  await assert.rejects(
    joinThreadWithRetry({
      token: 't',
      threadId: 'x',
      fetchImpl: f.fetchImpl,
      sleep: () => Promise.resolve(),
    }),
    /Discord bot HTTP 500/,
  )
  assert.equal(f.calls.length, 1)
})

void test('joinOpenThreads: joins are spaced and a 429 is retried; the count line is full', async () => {
  const waits: number[] = []
  const logs: string[] = []
  const seen = new Map<string, number>()
  const f = fakeFetch((c) => {
    if (c.method === 'GET') {
      return Response.json({
        threads: ['a', 'b', 'c'].map((id) => ({ id, parent_id: 'press' })),
      })
    }
    const k = (seen.get(c.url) ?? 0) + 1
    seen.set(c.url, k)
    return c.url.includes('/b/') && k === 1
      ? Response.json({ retry_after: 2 }, { status: 429 })
      : new Response(null, { status: 204 })
  })
  const n = await joinOpenThreads({
    token: 't',
    guildId: 'g',
    channelId: 'press',
    log: (m) => logs.push(m),
    fetchImpl: f.fetchImpl,
    sleep: (ms) => (waits.push(ms), Promise.resolve()),
  })
  assert.equal(n, 3)
  // spacing before b, the 429 wait, spacing before c
  assert.deepEqual(waits, [JOIN_SPACING_MS, 2000, JOIN_SPACING_MS])
  assert.deepEqual(logs, [
    '[press] thread join: thread b: rate limited (429), retry 1 of 3 in 2000 ms',
    '[press] thread join: Barlow is in 3 of 3 open threads',
  ])
})

void test('watchOpenThreads: the re-check joins a thread missed at start-up, then stays quiet', async () => {
  const logs: string[] = []
  const failFirst = new Set(['t2'])
  let sleeps = 0
  let stop: () => void = () => undefined
  const f = fakeFetch((c) => {
    if (c.method === 'GET') {
      return Response.json({ threads: ['t1', 't2'].map((id) => ({ id, parent_id: 'press' })) })
    }
    if (c.url.includes('/t2/') && failFirst.delete('t2')) return new Response(null, { status: 500 })
    return new Response(null, { status: 204 })
  })
  let release: () => void = () => undefined
  const done = new Promise<void>((r) => (release = r))
  const sleep = (ms: number): Promise<void> => {
    if (ms !== 300_000) return Promise.resolve()
    sleeps++
    if (sleeps === 3) {
      stop()
      release()
    }
    return Promise.resolve()
  }
  stop = watchOpenThreads({
    token: 't',
    guildId: 'g',
    channelId: 'press',
    log: (m) => logs.push(m),
    fetchImpl: f.fetchImpl,
    sleep,
  })
  await done
  assert.deepEqual(logs, [
    '[press] thread join: thread t2: failed (Discord bot HTTP 500)',
    '[press] thread join: Barlow is in 1 of 2 open threads (1 failed after retries, next check in 5 min)',
    '[press] thread join: recheck: Barlow is in 2 of 2 open threads',
  ])
  // t1 joined once only; t2 twice (failed, then ok)
  const puts = f.calls.filter((c) => c.method === 'PUT').map((c) => c.url.split('/')[6])
  assert.deepEqual(puts, ['t1', 't2', 't2'])
})
