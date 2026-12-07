import assert from 'node:assert/strict'
import test from 'node:test'
import type { FoConfig } from './config.ts'
import { createReadyRuntime, readyChannel, readyMode, readyStep } from './ready-wire.ts'
import { makeFakes } from './ready-testkit.ts'

const TEST_CH = '300000000000000001'
const LIVE_CH = '300000000000000002'
const ENV = { FO_TEST_CHANNEL_ID: TEST_CH, FO_LIVE_CHANNEL_ID: LIVE_CH }

const config = (mode: 'trial' | 'live'): FoConfig =>
  ({
    mode,
    tokens: { ray: 'r', dot: 'd', bunk: 'b', hal: 'h', sully: 's' },
    guildId: '1',
    channelId: mode === 'live' ? LIVE_CH : TEST_CH,
    gmUserId: '2',
    chelRoleId: '3',
    internalToken: 'x'.repeat(20),
    webBaseUrl: 'http://web:3000',
    model: 'm',
    fastModel: 'f',
    monthlyLimitUsd: 20,
    pollIntervalMs: 15000,
  }) as FoConfig

void test('the switch is off unless exactly trial or live', () => {
  assert.equal(readyMode({}), 'off')
  assert.equal(readyMode({ READY_PING_MODE: '' }), 'off')
  assert.equal(readyMode({ READY_PING_MODE: 'on' }), 'off')
  assert.equal(readyMode({ READY_PING_MODE: 'LIVE' }), 'off')
  assert.equal(readyMode({ READY_PING_MODE: 'trial' }), 'trial')
  assert.equal(readyMode({ READY_PING_MODE: ' live ' }), 'live')
})

void test('channels: trial = the test channel; live = #chel and only when the front office is live', () => {
  assert.deepEqual(readyChannel('trial', 'trial', ENV), { ok: true, channelId: TEST_CH })
  assert.deepEqual(readyChannel('trial', 'live', ENV), { ok: true, channelId: TEST_CH })
  assert.deepEqual(readyChannel('live', 'live', ENV), { ok: true, channelId: LIVE_CH })
  assert.equal(readyChannel('live', 'trial', ENV).ok, false)
  assert.equal(readyChannel('live', 'live', { FO_TEST_CHANNEL_ID: TEST_CH }).ok, false)
  assert.equal(readyChannel('trial', 'trial', {}).ok, false)
})

void test('off: no runtime, one log line, nothing opened', async () => {
  const logs: string[] = []
  const f = makeFakes()
  const rt = await createReadyRuntime({
    env: ENV,
    config: config('trial'),
    log: (m) => logs.push(m),
    store: f.store,
    rest: f.rest,
    render: f.render,
  })
  assert.equal(rt, null)
  assert.equal(logs.length, 1)
  assert.ok(logs[0]?.includes('off'))
  // The step does nothing without a runtime.
  await readyStep(() => null).run({} as never)
  assert.equal(f.sent.length, 0)
})

void test('trial runtime posts through the step; READY_PING_MODE=live with FO_MODE=trial refuses', async () => {
  const f = makeFakes()
  const logs: string[] = []
  const rt = await createReadyRuntime({
    env: { ...ENV, READY_PING_MODE: 'trial' },
    config: config('trial'),
    log: (m) => logs.push(m),
    store: f.store,
    rest: f.rest,
    render: f.render,
    now: () => new Date('2026-12-12T23:30:00Z'),
  })
  assert.ok(rt)
  assert.equal(rt.mode, 'trial')
  const step = readyStep(() => rt)
  assert.equal(step.needs, 'talksOn')
  await step.run({} as never)
  assert.equal(f.sent.length, 1)
  assert.deepEqual(f.sent[0]?.allowed, { parse: [] })

  const bad = await createReadyRuntime({
    env: { ...ENV, READY_PING_MODE: 'live' },
    config: config('trial'),
    log: (m) => logs.push(m),
    store: f.store,
    rest: f.rest,
    render: f.render,
  })
  assert.equal(bad, null)
  assert.ok(logs.some((l) => l.includes('READY_PING_MODE=live needs FO_MODE=live')))
})
