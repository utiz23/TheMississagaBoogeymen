import test from 'node:test'
import assert from 'node:assert/strict'
import { FO_BOT_IDS, foTokenVar, loadFoConfig, type FoConfig } from './config.ts'
import { FoTargetError, createTargetCheck, restFoDiscordOps, restParentOf } from './discord-ops.ts'

const GUILD = '111111111111111111'
const TEST_CH = '222222222222222222'
const LIVE_CH = '333333333333333333'
const THREAD = '888888888888888801'
const OTHER_THREAD = '888888888888888802'

const ENV: Record<string, string | undefined> = {
  ...Object.fromEntries(FO_BOT_IDS.map((id) => [foTokenVar(id), `SECRET-TOKEN-${id}`])),
  FO_GUILD_ID: GUILD,
  FO_TEST_CHANNEL_ID: TEST_CH,
  FO_LIVE_CHANNEL_ID: LIVE_CH,
  FO_GM_USER_ID: '444444444444444444',
  DISCORD_INTERNAL_TOKEN: 'x'.repeat(32),
  WEB_INTERNAL_URL: 'http://web:3000',
  ANTHROPIC_API_KEY: 'sk-ant-SECRET',
}
function cfg(mode: 'trial' | 'live'): FoConfig {
  const r = loadFoConfig({ ...ENV, FO_MODE: mode })
  assert.ok(r.ok)
  return r.config
}

interface Req {
  url: string
  method: string
  auth: string
  body: string | null
}

/** A fetch that records requests and answers by path; nothing leaves the process. */
function fakeFetch(answer: (req: Req) => Response) {
  const reqs: Req[] = []
  const fetchImpl = (async (url: string, init: RequestInit) => {
    const req = {
      url,
      method: init.method ?? 'GET',
      auth: String((init.headers as Record<string, string>)['Authorization']),
      body: typeof init.body === 'string' ? init.body : null,
    }
    reqs.push(req)
    return answer(req)
  }) as unknown as typeof fetch
  return { fetchImpl, reqs }
}

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } })

void test('the target check: the channel passes, a thread passes only under that channel, anything else fails closed', async () => {
  let reads = 0
  const parents: Record<string, string | null> = { [THREAD]: TEST_CH, [OTHER_THREAD]: LIVE_CH }
  const { check } = createTargetCheck(TEST_CH, async (id) => {
    reads++
    if (id === 'boom') throw new Error('Discord bot HTTP 500')
    return parents[id] ?? null
  })
  await check(TEST_CH)
  assert.equal(reads, 0)
  await check(THREAD)
  await check(THREAD)
  assert.equal(reads, 1, 'a proven thread is remembered')
  await assert.rejects(check(OTHER_THREAD), FoTargetError)
  await assert.rejects(check('999999999999999999'), FoTargetError)
  await assert.rejects(check('boom'), FoTargetError)
})

void test('trial: a post goes only to the test channel or a thread under it; the live channel is refused before any request', async () => {
  const f = fakeFetch((r) => {
    if (r.method === 'GET')
      return json({ parent_id: THREAD === r.url.split('/').at(-1) ? TEST_CH : LIVE_CH })
    return json({ id: 'msg-1' })
  })
  const ops = restFoDiscordOps(cfg('trial'), () => undefined, { fetchImpl: f.fetchImpl })
  assert.equal(
    await ops.send('ray', TEST_CH, { content: 'hi', allowed_mentions: { parse: [] } }),
    'msg-1',
  )
  assert.equal(
    await ops.send('dot', THREAD, { content: 'hi', allowed_mentions: { parse: [] } }),
    'msg-1',
  )
  const before = f.reqs.length
  await assert.rejects(
    ops.send('ray', LIVE_CH, { content: 'no', allowed_mentions: { parse: [] } }),
    (e: Error) => e instanceof FoTargetError && !e.message.includes('SECRET'),
  )
  await assert.rejects(ops.edit('ray', LIVE_CH, 'm1', { content: 'no' }), FoTargetError)
  // The live channel is read once (as a thread candidate): it is not a thread, so it is refused; nothing was posted.
  assert.ok(f.reqs.slice(before).every((r) => r.method === 'GET'))
})

void test('each bot posts with its own token', async () => {
  const f = fakeFetch(() => json({ id: 'msg-1' }))
  const ops = restFoDiscordOps(cfg('trial'), () => undefined, { fetchImpl: f.fetchImpl })
  const msg = { content: 'x', allowed_mentions: { parse: [] as never[] } }
  await ops.send('ray', TEST_CH, msg)
  await ops.send('sully', TEST_CH, msg)
  assert.deepEqual(
    f.reqs.map((r) => r.auth),
    ['Bot SECRET-TOKEN-ray', 'Bot SECRET-TOKEN-sully'],
  )
})

void test('a thread starts only on a message of the configured channel; the new thread is then a valid target', async () => {
  const f = fakeFetch((r) =>
    r.url.includes('/threads') ? json({ id: THREAD }) : json({ id: 'msg-1' }),
  )
  const ops = restFoDiscordOps(cfg('live'), () => undefined, { fetchImpl: f.fetchImpl })
  await assert.rejects(ops.thread('ray', TEST_CH, 'm1', 'Contract talks: A'), FoTargetError)
  assert.equal(f.reqs.length, 0)
  assert.equal(await ops.thread('ray', LIVE_CH, 'm1', 'Contract talks: A'), THREAD)
  const before = f.reqs.length
  await ops.send('dot', THREAD, { content: 'x', allowed_mentions: { parse: [] } })
  // No parent read was needed: the thread was remembered when it started.
  assert.equal(f.reqs.length, before + 1)
  assert.equal(f.reqs.at(-1)!.method, 'POST')
})

void test('join: a 429 is retried with the wait Discord gave, bounded; the log line says frontoffice', async () => {
  let n = 0
  const waits: number[] = []
  const logs: string[] = []
  const f = fakeFetch(() => {
    n++
    return n < 3 ? json({ retry_after: 1.5 }, 429) : new Response(null, { status: 204 })
  })
  const ops = restFoDiscordOps(cfg('trial'), (m) => logs.push(m), {
    fetchImpl: f.fetchImpl,
    sleep: async (ms) => void waits.push(ms),
  })
  await ops.join('ray', THREAD)
  assert.equal(n, 3)
  assert.deepEqual(waits, [1500, 1500])
  assert.ok(logs.every((l) => l.startsWith('[frontoffice]')))
  // A non-429 error throws at once.
  const bad = restFoDiscordOps(cfg('trial'), () => undefined, {
    fetchImpl: fakeFetch(() => json({}, 403)).fetchImpl,
    sleep: async () => undefined,
  })
  await assert.rejects(bad.join('ray', THREAD), /HTTP 403/)
})

void test('restParentOf reads parent_id; an HTTP error names the status only, never the token', async () => {
  const ok = restParentOf(
    'SECRET-TOKEN-ray',
    fakeFetch(() => json({ parent_id: TEST_CH })).fetchImpl,
  )
  assert.equal(await ok(THREAD), TEST_CH)
  const none = restParentOf('SECRET-TOKEN-ray', fakeFetch(() => json({ id: TEST_CH })).fetchImpl)
  assert.equal(await none(TEST_CH), null)
  const bad = restParentOf('SECRET-TOKEN-ray', fakeFetch(() => json({}, 404)).fetchImpl)
  await assert.rejects(bad(THREAD), (e: Error) => e.message === 'Discord bot HTTP 404')
  const down = restParentOf('SECRET-TOKEN-ray', (async () => {
    throw new TypeError('fetch failed SECRET-TOKEN-ray')
  }) as unknown as typeof fetch)
  await assert.rejects(down(THREAD), (e: Error) => !e.message.includes('SECRET'))
})

void test('typing: only the configured channel or a thread under it, with the bot own token; a refused target sends nothing and never throws (FIX-G)', async () => {
  const f = fakeFetch((r) => {
    if (r.method === 'GET')
      return json({ parent_id: THREAD === r.url.split('/').at(-1) ? TEST_CH : LIVE_CH })
    return new Response(null, { status: 204 })
  })
  const logs: string[] = []
  const ops = restFoDiscordOps(cfg('trial'), (m) => logs.push(m), { fetchImpl: f.fetchImpl })
  assert.ok(ops.typing !== undefined)
  await ops.typing('ray', THREAD)
  await ops.typing('sully', TEST_CH)
  const posts = f.reqs.filter((r) => r.method === 'POST')
  assert.deepEqual(
    posts.map((r) => [r.url.split('/api/v10')[1], r.auth]),
    [
      [`/channels/${THREAD}/typing`, 'Bot SECRET-TOKEN-ray'],
      [`/channels/${TEST_CH}/typing`, 'Bot SECRET-TOKEN-sully'],
    ],
  )
  const before = f.reqs.filter((r) => r.method === 'POST').length
  await ops.typing('ray', LIVE_CH)
  await ops.typing('ray', OTHER_THREAD)
  assert.equal(
    f.reqs.filter((r) => r.method === 'POST').length,
    before,
    'nothing sent outside the channel',
  )
  assert.ok(!logs.join('\n').includes('SECRET'))
})
