import test from 'node:test'
import assert from 'node:assert/strict'
import { createRouter, type InteractionInput, type InteractionPort } from './gateway.ts'
import { loadPressConfig } from './config.ts'
import { TEXT } from './interactions.ts'
import {
  onRecapCommand,
  recapCommand,
  recapPlan,
  withRecapCommand,
  type RecapPort,
} from './recap.ts'
import { RECAP_TEXT } from '../night-rules.ts'
import { GM, USER_A, config } from './test-fakes.ts'

const MIN = 60_000
const END = new Date('2026-12-19T05:00:00Z')
const NOW = new Date(END.getTime() + 30 * MIN)
const OUTSIDER = '200000000000000099'

function port(over: Partial<RecapPort> = {}) {
  const requests: [string, string][] = []
  const p: RecapPort = {
    getPlayerForDiscordUser: async (id) => (id === USER_A ? { playerId: 2, name: 'Silky' } : null),
    snapshot: async () => ({
      night: '2026-12-18',
      lastGameEndedAt: END.toISOString(),
      manualOpen: false,
      lastPostedAt: null,
    }),
    request: async (night, by) => (requests.push([night, by]), 41),
    ...over,
  }
  return { p, requests }
}
const cfg = (nightCard: boolean | undefined) =>
  nightCard === undefined ? { gmUserId: GM } : { gmUserId: GM, nightCard }

void test('a linked member gets the private answer and one request row for the latest night', async () => {
  const { p, requests } = port()
  const r = await onRecapCommand(p, cfg(true), USER_A, NOW)
  assert.deepEqual(r, { kind: 'ephemeral', text: 'The night card posts in about a minute.' })
  assert.equal(RECAP_TEXT.ok, 'The night card posts in about a minute.')
  assert.deepEqual(requests, [['2026-12-18', USER_A]])
})

void test('the GM may ask without a linked player; an outsider may not (the same people as /scrum)', async () => {
  const a = port()
  const gm = await onRecapCommand(a.p, cfg(true), GM, NOW)
  assert.deepEqual(gm, { kind: 'ephemeral', text: RECAP_TEXT.ok })
  const b = port()
  const out = await onRecapCommand(b.p, cfg(true), OUTSIDER, NOW)
  assert.deepEqual(out, { kind: 'ephemeral', text: TEXT.link })
  assert.deepEqual(b.requests, [])
})

void test('refusals are private and write nothing: no game in 24 h, a request waits, a card posted in 10 min', async () => {
  const old = port({
    snapshot: async () => ({
      night: '2026-12-17',
      lastGameEndedAt: new Date(END.getTime() - 30 * 60 * MIN).toISOString(),
      manualOpen: false,
      lastPostedAt: null,
    }),
  })
  assert.deepEqual(await onRecapCommand(old.p, cfg(true), USER_A, NOW), {
    kind: 'ephemeral',
    text: RECAP_TEXT.noGame,
  })
  const waiting = port({
    snapshot: async () => ({
      night: '2026-12-18',
      lastGameEndedAt: END.toISOString(),
      manualOpen: true,
      lastPostedAt: null,
    }),
  })
  assert.deepEqual(await onRecapCommand(waiting.p, cfg(true), USER_A, NOW), {
    kind: 'ephemeral',
    text: RECAP_TEXT.waiting,
  })
  const cool = port({
    snapshot: async () => ({
      night: '2026-12-18',
      lastGameEndedAt: END.toISOString(),
      manualOpen: false,
      lastPostedAt: new Date(NOW.getTime() - 5 * MIN).toISOString(),
    }),
  })
  assert.deepEqual(await onRecapCommand(cool.p, cfg(true), USER_A, NOW), {
    kind: 'ephemeral',
    text: RECAP_TEXT.cooldown,
  })
  for (const x of [old, waiting, cool]) assert.deepEqual(x.requests, [])
})

void test('losing the race for the one open request answers like a waiting request', async () => {
  const { p } = port({ request: async () => null })
  assert.deepEqual(await onRecapCommand(p, cfg(true), USER_A, NOW), {
    kind: 'ephemeral',
    text: RECAP_TEXT.waiting,
  })
})

void test('the command: registered only while the switch is on', () => {
  const base = [{ name: 'scrum', description: 'x' }]
  assert.deepEqual(
    withRecapCommand(base, true).map((d) => d.name),
    ['scrum', 'recap'],
  )
  assert.deepEqual(
    withRecapCommand(base, false).map((d) => d.name),
    ['scrum'],
  )
  // No duplicate, and a stale one is dropped when the switch goes off.
  assert.equal(
    withRecapCommand(withRecapCommand(base, true), true).filter((d) => d.name === 'recap').length,
    1,
  )
  assert.equal(
    withRecapCommand(withRecapCommand(base, true), false).some((d) => d.name === 'recap'),
    false,
  )
  assert.equal(recapCommand().name, 'recap')
  assert.equal(recapCommand().options, undefined)
})

void test('switch off ⇒ no command and no answer: the plan is null', () => {
  const input: InteractionInput = {
    type: 'command',
    name: 'recap',
    subcommand: null,
    userId: USER_A,
    options: {},
  }
  const { p } = port()
  for (const on of [false, undefined]) {
    assert.equal(
      recapPlan(input, cfg(on), p, () => NOW),
      null,
    )
  }
  assert.equal(
    recapPlan(input, cfg(true), undefined, () => NOW),
    null,
  )
  assert.notEqual(
    recapPlan(input, cfg(true), p, () => NOW),
    null,
  )
  // Other commands and other kinds are not /recap.
  assert.equal(
    recapPlan({ ...input, name: 'scrum' }, cfg(true), p, () => NOW),
    null,
  )
  assert.equal(
    recapPlan({ ...input, subcommand: 'x' }, cfg(true), p, () => NOW),
    null,
  )
  assert.equal(
    recapPlan(
      { type: 'button', customId: 'press:talk:1', userId: USER_A },
      cfg(true),
      p,
      () => NOW,
    ),
    null,
  )
})

void test('the switch comes from DISCORD_NIGHT_CARD, exactly 1', () => {
  const env = (v: string | undefined) => {
    const e: Record<string, string> = {
      PRESS_GUILD_ID: '300000000000000001',
      PRESS_GM_USER_ID: GM,
      PRESS_TEST_CHANNEL_ID: '300000000000000002',
      ANTHROPIC_API_KEY: 'k',
      DISCORD_INTERNAL_TOKEN: 'x'.repeat(32),
      WEB_INTERNAL_URL: 'http://web:3000',
    }
    for (const id of [
      'BARLOW',
      'VOSS',
      'MERCER',
      'HALBERD',
      'VALE',
      'QUILL',
      'RINK',
      'PETTIBONE',
      'BERGSTROM',
    ]) {
      e[`PRESS_TOKEN_${id}`] = 't'
    }
    if (v !== undefined) e['DISCORD_NIGHT_CARD'] = v
    return e
  }
  for (const v of [undefined, '', '0', 'true', 'yes']) {
    const r = loadPressConfig(env(v))
    assert.ok(r.ok, JSON.stringify(r))
    assert.equal(r.config.nightCard, false, String(v))
  }
  const on = loadPressConfig(env('1'))
  assert.ok(on.ok && on.config.nightCard === true)
})

// ── Through the router ─────────────────────────────────────────────────────────────────────────

function fakeInteraction() {
  const calls: unknown[][] = []
  const rec =
    (name: string) =>
    async (...args: unknown[]) => {
      calls.push([name, ...args])
    }
  const ip: InteractionPort = {
    deferReply: rec('deferReply'),
    deferUpdate: rec('deferUpdate'),
    reply: rec('reply'),
    editReply: rec('editReply'),
    deleteReply: rec('deleteReply'),
    followUp: rec('followUp'),
    showModal: rec('showModal'),
  }
  return { calls, ip }
}

void test('router: /recap defers privately, then edits in the answer; a refusal is private too', async () => {
  const { p, requests } = port()
  const route = createRouter({
    deps: { now: () => NOW } as never,
    config: { ...config('live'), nightCard: true },
    log: () => undefined,
    debug: () => undefined,
    recap: p,
  })
  const input: InteractionInput = {
    type: 'command',
    name: 'recap',
    subcommand: null,
    userId: USER_A,
    options: {},
  }
  const a = fakeInteraction()
  await route(input, a.ip)
  assert.deepEqual(a.calls, [['deferReply'], ['editReply', { content: RECAP_TEXT.ok }]])
  assert.equal(requests.length, 1)
  const b = fakeInteraction()
  await route({ ...input, userId: OUTSIDER }, b.ip)
  assert.deepEqual(b.calls, [['deferReply'], ['editReply', { content: TEXT.link }]])
  assert.equal(requests.length, 1)
})

void test('router: switch off ⇒ /recap is not handled at all (nothing is written)', async () => {
  const { p, requests } = port()
  const route = createRouter({
    deps: { now: () => NOW } as never,
    config: config('live'),
    log: () => undefined,
    debug: () => undefined,
    recap: p,
  })
  const a = fakeInteraction()
  await route(
    { type: 'command', name: 'recap', subcommand: null, userId: USER_A, options: {} },
    a.ip,
  )
  assert.deepEqual(requests, [])
  assert.ok(!a.calls.some((c) => c[0] === 'editReply' && JSON.stringify(c).includes('night card')))
})
