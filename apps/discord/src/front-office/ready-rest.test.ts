import assert from 'node:assert/strict'
import test from 'node:test'
import { createReadyRest } from './ready-rest.ts'
import { MENTION_RE, buildCardPost, buildPing, readyAllowedMentions } from './ready-text.ts'

const CHANNEL = '200000000000000001'
const TOKENS = { bunk: 'bunk-secret-token', ray: 'ray-secret-token' }

interface Seen {
  url: string
  method: string
  auth: string | null
  json: Record<string, unknown> | null
}

/** A fake Discord: records every request, answers like the API. */
function fakeFetch(seen: Seen[], overrides?: { reactionsStatus?: number }): typeof fetch {
  return (async (input: URL | RequestInfo, init?: RequestInit) => {
    const url = String(input)
    const headers = new Headers(init?.headers)
    let json: Record<string, unknown> | null = null
    if (typeof init?.body === 'string') json = JSON.parse(init.body) as Record<string, unknown>
    else if (init?.body instanceof FormData) {
      json = JSON.parse(init.body.get('payload_json') as string) as Record<string, unknown>
    }
    seen.push({ url, method: init?.method ?? 'GET', auth: headers.get('authorization'), json })
    if (url.includes('/reactions/') && (init?.method ?? 'GET') === 'GET') {
      return new Response(JSON.stringify([{ id: '1' }, { id: '2' }, { nope: 1 }]), {
        status: overrides?.reactionsStatus ?? 200,
      })
    }
    if (init?.method === 'PUT') return new Response(null, { status: 204 })
    return new Response(JSON.stringify({ id: '555' }), { status: 200 })
  }) as typeof fetch
}

const trialFacts = {
  mode: 'trial' as const,
  bot: 'bunk' as const,
  weekday: 6,
  members: [
    { name: 'Silky', discordUserId: '100000000000000001' },
    { name: 'Stick', discordUserId: '100000000000000002' },
  ],
  finals: null,
  enough: 5,
  ymd: '2026-12-12',
  streak: 0,
}

void test('NO-PING RULE at the wire: a trial ping and a trial card carry allowed_mentions parse [] and no mention', async () => {
  const seen: Seen[] = []
  const rest = createReadyRest({
    tokens: TOKENS,
    channelId: CHANNEL,
    mode: 'trial',
    fetchImpl: fakeFetch(seen),
  })
  const ping = buildPing(trialFacts)
  await rest.send('bunk', ping.content, ping.allowedMentions)
  // Even a caller that passes user ids cannot ping in trial: the wire field is forced.
  await rest.send('bunk', 'plain text', { parse: [], users: ['100000000000000001'] })
  await rest.sendImage(
    'bunk',
    'card',
    { parse: [], users: ['100000000000000001'] },
    new Uint8Array([1]),
    '9',
  )
  assert.equal(seen.length, 3)
  for (const s of seen) {
    assert.deepEqual(s.json?.['allowed_mentions'], { parse: [] })
    assert.equal(MENTION_RE.test(String(s.json?.['content'])), false)
    assert.ok(s.url.includes(`/channels/${CHANNEL}/messages`))
  }
})

void test('trial refuses a text that holds a mention, before anything is sent', async () => {
  const seen: Seen[] = []
  const rest = createReadyRest({
    tokens: TOKENS,
    channelId: CHANNEL,
    mode: 'trial',
    fetchImpl: fakeFetch(seen),
  })
  for (const bad of [
    'hi <@100000000000000001>',
    'hi <@!100000000000000001>',
    '@everyone',
    '@here',
    '<@&100000000000000001>',
  ]) {
    await assert.rejects(rest.send('bunk', bad, { parse: [] }), /must not hold a mention/)
    await assert.rejects(
      rest.sendImage('bunk', bad, { parse: [] }, new Uint8Array([1]), '9'),
      /must not hold a mention/,
    )
  }
  assert.equal(seen.length, 0)
})

void test('trial text builder never writes a mention, even for a hostile name', () => {
  const p = buildPing({
    ...trialFacts,
    members: [
      { name: '<@100000000000000001>', discordUserId: '100000000000000001' },
      { name: '@everyone', discordUserId: '100000000000000002' },
    ],
  })
  assert.equal(MENTION_RE.test(p.content), false)
  assert.deepEqual(p.allowedMentions, { parse: [] })
  assert.equal(p.pinged.length, 0)
  const card = buildCardPost('trial', ['@here', '<@&5>'])
  assert.equal(MENTION_RE.test(card.content), false)
})

void test('live ping sends explicit allowed_mentions with only the tagged users', async () => {
  const seen: Seen[] = []
  const rest = createReadyRest({
    tokens: TOKENS,
    channelId: CHANNEL,
    mode: 'live',
    fetchImpl: fakeFetch(seen),
  })
  const ping = buildPing({ ...trialFacts, mode: 'live' })
  await rest.send('bunk', ping.content, ping.allowedMentions)
  assert.deepEqual(seen[0]?.json?.['allowed_mentions'], {
    parse: [],
    users: ['100000000000000001', '100000000000000002'],
  })
  assert.ok(String(seen[0]?.json?.['content']).includes('<@100000000000000001>'))
})

void test('allowed mentions: trial is always nobody', () => {
  assert.deepEqual(readyAllowedMentions('trial', ['1', '2']), { parse: [] })
  assert.deepEqual(readyAllowedMentions('live', []), { parse: [] })
  assert.deepEqual(readyAllowedMentions('live', ['1']), { parse: [], users: ['1'] })
})

void test('the rest layer uses one channel and the right bot token', async () => {
  const seen: Seen[] = []
  const rest = createReadyRest({
    tokens: TOKENS,
    channelId: CHANNEL,
    mode: 'live',
    fetchImpl: fakeFetch(seen),
  })
  await rest.send('ray', 'x', { parse: [] })
  await rest.react('bunk', '555', '✅')
  const users = await rest.reactors('bunk', '555', '❌')
  assert.deepEqual(users, ['1', '2'])
  assert.equal(seen[0]?.auth, 'Bot ray-secret-token')
  assert.equal(seen[1]?.auth, 'Bot bunk-secret-token')
  assert.equal(seen[1]?.method, 'PUT')
  assert.ok(seen[1]?.url.endsWith(`/channels/${CHANNEL}/messages/555/reactions/%E2%9C%85/@me`))
  assert.ok(
    seen[2]?.url.includes(`/channels/${CHANNEL}/messages/555/reactions/%E2%9D%8C?limit=100`),
  )
  for (const s of seen) assert.ok(s.url.includes(`/channels/${CHANNEL}/`))
})

void test('a deleted message has no reactors; other errors name the status only', async () => {
  const gone = createReadyRest({
    tokens: TOKENS,
    channelId: CHANNEL,
    mode: 'live',
    fetchImpl: fakeFetch([], { reactionsStatus: 404 }),
  })
  assert.deepEqual(await gone.reactors('bunk', '1', '✅'), [])
  const broken = createReadyRest({
    tokens: TOKENS,
    channelId: CHANNEL,
    mode: 'live',
    fetchImpl: fakeFetch([], { reactionsStatus: 500 }),
  })
  await assert.rejects(broken.reactors('bunk', '1', '✅'), (e: Error) => {
    assert.equal(e.message, 'Discord bot HTTP 500')
    assert.ok(!e.message.includes('secret'))
    return true
  })
})
