import test from 'node:test'
import assert from 'node:assert/strict'
import type { ReporterId } from '@eanhl/db/news'
import { ownTextKey, readChelSince, type ReadDeps } from './read.ts'

const CHANNEL = '900'

// Snowflakes in order: a bigger number is a later message.
const sid = (n: number): string => String(1_000_000_000_000_000_000n + BigInt(n))

function raw(
  n: number,
  author: { id: string; bot?: boolean },
  content: string,
  extra: Record<string, unknown> = {},
): Record<string, unknown> {
  return {
    id: sid(n),
    channel_id: CHANNEL,
    guild_id: '1',
    type: 0,
    author,
    content,
    timestamp: new Date(Date.UTC(2026, 11, 22, 3, 0, n)).toISOString(),
    mentions: [],
    mention_roles: [],
    ...extra,
  }
}

const MEMBER = { id: '501' }
const BEEV = { id: '502' }
const GORD = { id: '601', bot: true }
const RAY = { id: '701', bot: true }
const SPED = { id: '801', bot: true }
const STRANGER_BOT = { id: '802', bot: true }
const STRANGER = { id: '503' }

function deps(
  pages: (path: string) => unknown,
  own: string[] = [],
): ReadDeps & { paths: string[] } {
  const paths: string[] = []
  return {
    paths,
    fetchJson: (path) => {
      paths.push(path)
      return Promise.resolve(pages(path))
    },
    memberByDiscordId: new Map([
      ['501', 2],
      ['502', 7],
    ]),
    botIds: {
      reporters: new Map<string, ReporterId>([['601', 'pettibone']]),
      fo: new Map([['701', 'ray']]),
      others: new Set(['801']),
    },
    ownMessageIds: new Set(own),
  }
}

/** Discord's answer to `after=<id>`: the next `limit` messages, newest first. */
function history(all: Record<string, unknown>[]): (path: string) => unknown {
  return (path) => {
    const u = new URL(`https://x${path}`)
    const limit = Number(u.searchParams.get('limit'))
    const after = u.searchParams.get('after')
    const byId = (m: Record<string, unknown>): bigint => BigInt(m['id'] as string)
    const sorted = [...all].sort((a, b) => (byId(a) < byId(b) ? -1 : 1))
    const page =
      after === null
        ? sorted.slice(-limit)
        : sorted.filter((m) => byId(m) > BigInt(after)).slice(0, limit)
    return page.reverse()
  }
}

void test('pages until max', async () => {
  const all = Array.from({ length: 250 }, (_, i) => raw(i + 1, MEMBER, `line ${String(i + 1)}`))
  const d = deps(history(all))
  const out = await readChelSince(d, CHANNEL, sid(0), 150)
  assert.equal(out.messages.length, 150)
  // oldest first, no gap, no repeat
  assert.deepEqual(
    out.messages.map((m) => m.id),
    Array.from({ length: 150 }, (_, i) => sid(i + 1)),
  )
  assert.equal(out.lastId, sid(150))
  assert.equal(d.paths.length, 2)
  assert.equal(d.paths[0], `/channels/${CHANNEL}/messages?after=${sid(0)}&limit=100`)
  assert.equal(d.paths[1], `/channels/${CHANNEL}/messages?after=${sid(100)}&limit=100`)
})

void test('pages stop at the end of the channel', async () => {
  const all = Array.from({ length: 130 }, (_, i) => raw(i + 1, MEMBER, `line ${String(i + 1)}`))
  const d = deps(history(all))
  const out = await readChelSince(d, CHANNEL, sid(0), 500)
  assert.equal(out.messages.length, 130)
  assert.equal(out.lastId, sid(130))
  assert.equal(d.paths.length, 2)
})

void test('nothing new keeps the cursor', async () => {
  const d = deps(() => [])
  const out = await readChelSince(d, CHANNEL, sid(5), 100)
  assert.deepEqual(out, { messages: [], lastId: sid(5) })
})

void test('first run without a cursor reads the last 100 only', async () => {
  const all = Array.from({ length: 250 }, (_, i) => raw(i + 1, MEMBER, `line ${String(i + 1)}`))
  const d = deps(history(all))
  const out = await readChelSince(d, CHANNEL, null, 500)
  assert.deepEqual(d.paths, [`/channels/${CHANNEL}/messages?limit=100`])
  assert.equal(out.messages.length, 100)
  assert.equal(out.messages[0]?.id, sid(151))
  assert.equal(out.lastId, sid(250))
})

void test('authors are classified', async () => {
  const all = [
    raw(1, MEMBER, 'I am on IR'),
    raw(2, GORD, 'Stick Menace is suspended'),
    raw(3, RAY, 'Erb is reinstated'),
    raw(4, SPED, '/spin result'),
    raw(5, STRANGER_BOT, 'a bot we do not know'),
    raw(6, STRANGER, 'who is this'),
  ]
  const out = await readChelSince(deps(history(all)), CHANNEL, sid(0), 100)
  const by = out.messages.map((m) => [m.authorKind, m.playerId, m.reporter, m.fo])
  assert.deepEqual(by, [
    ['member', 2, null, null],
    ['reporter', null, 'pettibone', null],
    ['fo', null, null, 'ray'],
    ['other_bot', null, null, null],
    ['other_bot', null, null, null],
    ['other', null, null, null],
  ])
})

void test('own posts are marked own', async () => {
  const all = [raw(1, GORD, 'my own wire'), raw(2, MEMBER, 'a reply')]
  const out = await readChelSince(deps(history(all), [sid(1)]), CHANNEL, sid(0), 100)
  assert.deepEqual(
    out.messages.map((m) => m.own),
    [true, false],
  )
})

void test('text has the embeds, the reply target and readable mentions', async () => {
  const all = [
    raw(1, RAY, 'Front office:', {
      embeds: [
        {
          title: 'Suspension',
          description: 'Stick Menace is out one game',
          fields: [{ name: 'Until', value: 'next game night' }],
        },
      ],
    }),
    raw(2, BEEV, 'ask <@501> and <@!601> and <@&42>, not <@999>', {
      type: 19,
      message_reference: { message_id: sid(1) },
      mentions: [{ id: '501' }, { id: '601' }, { id: '999' }],
    }),
  ]
  const out = await readChelSince(deps(history(all)), CHANNEL, sid(0), 100)
  const [ray, beev] = out.messages
  assert.match(ray!.text, /Front office:/)
  assert.match(ray!.text, /Suspension/)
  assert.match(ray!.text, /Stick Menace is out one game/)
  assert.match(ray!.text, /Until: next game night/)
  assert.equal(beev!.replyToId, sid(1))
  assert.equal(beev!.playerId, 7)
  assert.doesNotMatch(beev!.text, /<@/)
  assert.match(beev!.text, /@\[player 2\]/)
  assert.match(beev!.text, /@\[reporter pettibone\]/)
  assert.match(beev!.text, /@\[a role\]/)
  assert.match(beev!.text, /@\[someone\]/)
  assert.equal(beev!.at.toISOString(), new Date(Date.UTC(2026, 11, 22, 3, 0, 2)).toISOString())
})

void test('system and empty messages are skipped but move the cursor', async () => {
  const all = [
    raw(1, MEMBER, 'real line'),
    raw(2, MEMBER, '', { type: 7 }), // a member joined
    raw(3, MEMBER, ''), // an image only
  ]
  const out = await readChelSince(deps(history(all)), CHANNEL, sid(0), 100)
  assert.deepEqual(
    out.messages.map((m) => m.id),
    [sid(1)],
  )
  assert.equal(out.lastId, sid(3))
})

void test('a bot message with the text of a stored draft is own, even without its message id', async () => {
  const body = 'Gord has notes on the suspension.'
  const page = [
    raw(1, GORD, `${body}\n`), // a reporter bot: own
    raw(2, RAY, body), // a front-office bot: own
    raw(3, MEMBER, body), // a member who quotes it: not own
    raw(4, GORD, 'Another Gord line.'), // other text: not own
  ]
  const d = { ...deps(() => [...page].reverse()), ownTexts: new Set([ownTextKey(body)]) }
  const r = await readChelSince(d, CHANNEL, null, 100)
  assert.deepEqual(
    r.messages.map((m) => m.own),
    [true, true, false, false],
  )
})
