import test from 'node:test'
import assert from 'node:assert/strict'
import { triggerTyping } from './bot-rest.ts'
import { createTypingGate, withTyping, withTypingVia } from './typing.ts'

const TOKEN = 'secret-token'

interface Seen {
  url: string
  method: string
  auth: string | null
}

/** A fake fetch that records each call; `status` is the answer (204 = Discord's typing answer). */
function typingFetch(status = 204, events?: string[]): { fake: typeof fetch; calls: Seen[] } {
  const calls: Seen[] = []
  const fake = ((url: URL | string, init?: RequestInit) => {
    calls.push({
      url: String(url),
      method: init?.method ?? '',
      auth: new Headers(init?.headers).get('Authorization'),
    })
    events?.push('typing')
    return Promise.resolve(new Response(null, { status }))
  }) as typeof fetch
  return { fake, calls }
}

void test('triggerTyping posts to /channels/{id}/typing as the bot', async () => {
  const { fake, calls } = typingFetch()
  await triggerTyping(TOKEN, '123456', fake)
  assert.equal(calls.length, 1)
  const [first] = calls
  assert.ok(first !== undefined)
  assert.equal(first.url, 'https://discord.com/api/v10/channels/123456/typing')
  assert.equal(first.method, 'POST')
  assert.equal(first.auth, `Bot ${TOKEN}`)
})

void test('triggerTyping never throws: an HTTP error and a network error are logged without the token', async () => {
  const logs: string[] = []
  const { fake } = typingFetch(403)
  await triggerTyping(TOKEN, '1', fake, (m) => logs.push(m))
  const boom = (() => Promise.reject(new TypeError('fetch failed'))) as unknown as typeof fetch
  await triggerTyping(TOKEN, '1', boom, (m) => logs.push(m))
  assert.equal(logs.length, 2)
  assert.match(logs[0] ?? '', /403/)
  assert.ok(!logs.join('\n').includes(TOKEN))
})

void test('withTyping: typing starts before the work, repeats on a slow call, stops after the reply', async (t) => {
  t.mock.timers.enable({ apis: ['setInterval'] })
  const events: string[] = []
  const { fake } = typingFetch(204, events)
  let release: (v: string) => void = () => undefined
  const work = new Promise<string>((r) => {
    release = r
  })
  const run = withTyping(
    () => {
      events.push('model start')
      return work.then((v) => {
        events.push('reply')
        return v
      })
    },
    { token: TOKEN, channelId: '55', everyMs: 8000, fetchImpl: fake },
  )
  assert.deepEqual(events, ['typing', 'model start'], 'typing is sent before the model call')
  t.mock.timers.tick(8000)
  t.mock.timers.tick(8000)
  await Promise.resolve()
  assert.equal(events.filter((e) => e === 'typing').length, 3, 'repeats every 8 s on a slow call')
  release('done')
  assert.equal(await run, 'done')
  t.mock.timers.tick(30_000)
  assert.equal(events.filter((e) => e === 'typing').length, 3, 'no typing after the reply')
})

void test('withTyping: a failing typing call never stops the work', async (t) => {
  t.mock.timers.enable({ apis: ['setInterval'] })
  const logs: string[] = []
  const { fake } = typingFetch(500)
  const out = await withTyping(() => Promise.resolve('reply'), {
    token: TOKEN,
    channelId: '55',
    fetchImpl: fake,
    log: (m) => logs.push(m),
  })
  assert.equal(out, 'reply')
  const boom = (() => {
    throw new Error('sync failure')
  }) as unknown as typeof fetch
  assert.equal(
    await withTyping(() => Promise.resolve('again'), {
      token: TOKEN,
      channelId: '55',
      fetchImpl: boom,
    }),
    'again',
  )
})

void test('withTyping: the work failing still stops the typing and rethrows', async (t) => {
  t.mock.timers.enable({ apis: ['setInterval'] })
  const { fake, calls } = typingFetch()
  await assert.rejects(
    withTyping(() => Promise.reject(new Error('model fell over')), {
      token: TOKEN,
      channelId: '5',
      fetchImpl: fake,
    }),
    /model fell over/,
  )
  t.mock.timers.tick(60_000)
  assert.equal(calls.length, 1)
})

void test('withTypingVia and the gate: the gate types only once started, and stop is final', async (t) => {
  t.mock.timers.enable({ apis: ['setInterval'] })
  let n = 0
  const trigger = (): Promise<void> => {
    n += 1
    return Promise.resolve()
  }
  const gate = createTypingGate(trigger, 8000)
  t.mock.timers.tick(20_000)
  assert.equal(n, 0, 'nothing before start')
  gate.start()
  gate.start()
  assert.equal(n, 1, 'start is idempotent')
  t.mock.timers.tick(8000)
  assert.equal(n, 2)
  gate.stop()
  t.mock.timers.tick(30_000)
  assert.equal(n, 2)
  await withTypingVia(
    () => Promise.resolve(1),
    () => Promise.reject(new Error('x')),
  )
})
