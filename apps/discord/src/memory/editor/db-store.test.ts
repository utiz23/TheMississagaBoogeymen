import test from 'node:test'
import assert from 'node:assert/strict'
import { DiscordHttpError } from '../../press/thread-join.ts'
import { config } from '../../press/test-fakes.ts'
import { discordGetJson, pressCookDeps, storyBotIds } from './db-store.ts'

const b64 = (id: string): string => Buffer.from(id).toString('base64')
const token = (id: string): string => `${b64(id)}.xxxxxx.secretpart`

void test('bot ids come from the tokens and STORY_FO_BOT_IDS', () => {
  const ids = storyBotIds(
    { barlow: token('601000000000000001'), pettibone: token('601000000000000002') },
    {
      STORY_FO_BOT_IDS: 'ray=701000000000000001,bunk=701000000000000002',
      FO_TOKEN_HAL: token('701000000000000003'),
    },
  )
  assert.deepEqual(
    [...ids.reporters.entries()],
    [
      ['601000000000000001', 'barlow'],
      ['601000000000000002', 'pettibone'],
    ],
  )
  assert.deepEqual([...ids.fo.entries()].sort(), [
    ['701000000000000001', 'ray'],
    ['701000000000000002', 'bunk'],
    ['701000000000000003', 'hal'],
  ])
})

void test('a GET error names the status only, never the token', async () => {
  const secret = token('601000000000000001')
  const seen: { url: string; auth: string }[] = []
  const fake = ((url: string, init: RequestInit) => {
    seen.push({ url, auth: String((init.headers as Record<string, string>)['Authorization']) })
    return Promise.resolve(new Response('{}', { status: 403 }))
  }) as unknown as typeof fetch
  const get = discordGetJson(secret, fake)
  await assert.rejects(get('/guilds/1/members?limit=1000'), (err: unknown) => {
    assert.ok(err instanceof DiscordHttpError)
    assert.equal(err.status, 403)
    assert.ok(!err.message.includes(secret))
    return true
  })
  assert.equal(seen[0]?.url, 'https://discord.com/api/v10/guilds/1/members?limit=1000')
  assert.equal(seen[0]?.auth, `Bot ${secret}`)

  const down = (() => Promise.reject(new TypeError('fetch failed'))) as unknown as typeof fetch
  await assert.rejects(discordGetJson(secret, down)('/x'), (err: unknown) => {
    assert.ok(err instanceof Error && !err.message.includes(secret))
    return true
  })
  const ok = (() =>
    Promise.resolve(new Response('[1,2]', { status: 200 }))) as unknown as typeof fetch
  assert.deepEqual(await discordGetJson(secret, ok)('/y'), [1, 2])
})

void test('pressCookDeps: the mode comes from STORY_EDITOR; without a Barlow token no editor is built', async () => {
  const live = config('live')
  const press = {
    call: () => Promise.reject(new Error('no model call')),
    fetchFacts: () => Promise.reject(new Error('no fact sheet')),
    log: () => undefined,
    now: () => new Date('2026-12-22T04:00:00Z'),
  }
  assert.equal(pressCookDeps(press, live, {}).mode, 'off')
  assert.equal(pressCookDeps(press, live, { STORY_EDITOR: 'log' }).mode, 'log')
  const on = pressCookDeps(press, live, { STORY_EDITOR: 'on' })
  assert.equal(on.mode, 'on')
  // config('live') has no tokens: nothing can read #chel, and no db module is touched
  assert.equal(await on.editor(), null)
  assert.equal(on.now().toISOString(), '2026-12-22T04:00:00.000Z')
})
