import test from 'node:test'
import assert from 'node:assert/strict'
import type { FoSettings } from '@eanhl/db/front-office'
import { FO_BOT_IDS, foTokenVar } from './config.ts'
import { runFoService, switchesOn, type ServiceDeps } from './service.ts'
import { SETTINGS_ALL_OFF, type FoServiceStore } from './store.ts'

const GOOD_ENV: Record<string, string | undefined> = {
  ...Object.fromEntries(FO_BOT_IDS.map((id) => [foTokenVar(id), `SECRET-${id}`])),
  FO_GUILD_ID: '111111111111111111',
  FO_TEST_CHANNEL_ID: '222222222222222222',
  FO_GM_USER_ID: '444444444444444444',
  DISCORD_INTERNAL_TOKEN: 'x'.repeat(32),
  WEB_INTERNAL_URL: 'http://web:3000',
  ANTHROPIC_API_KEY: 'sk-ant-SECRET',
}

const ON: FoSettings = { ...SETTINGS_ALL_OFF, talksOn: true }

interface Rig {
  deps: ServiceDeps
  logs: string[]
  calls: { loadStore: number; startDiscord: number; sleeps: number[] }
  /** The settings the next polls read, in order; the last one repeats. */
  settings: (FoSettings | Error)[]
}

function rig(
  env: Record<string, string | undefined>,
  ticks: number,
  over: Partial<ServiceDeps> = {},
): Rig {
  const logs: string[] = []
  const calls = { loadStore: 0, startDiscord: 0, sleeps: [] as number[] }
  const r: Rig = { deps: null as never, logs, calls, settings: [SETTINGS_ALL_OFF] }
  let reads = 0
  let remaining = ticks
  r.deps = {
    env,
    log: (m) => logs.push(m),
    sleep: (ms) => {
      calls.sleeps.push(ms)
      remaining--
      return Promise.resolve()
    },
    shouldStop: () => remaining <= 0,
    now: () => 0,
    loadStore: async (_c, onErr) => {
      calls.loadStore++
      return {
        getSettings: async () => {
          const s = r.settings[Math.min(reads++, r.settings.length - 1)]!
          if (s instanceof Error) {
            onErr(s.name)
            return { ...SETTINGS_ALL_OFF }
          }
          return s
        },
      } as unknown as FoServiceStore
    },
    startDiscord: async () => {
      calls.startDiscord++
    },
    ...over,
  }
  return r
}

void test('tokens missing: one line naming the variables, then idle; no store, no Discord', async () => {
  const env = { ...GOOD_ENV, FO_TOKEN_RAY: undefined, FO_TOKEN_SULLY: '' }
  const r = rig(env, 3)
  await runFoService(r.deps)
  assert.equal(r.logs.length, 2)
  assert.match(
    r.logs[0]!,
    /^\[frontoffice\] not running: FO_TOKEN_RAY is unset; FO_TOKEN_SULLY is unset$/,
  )
  assert.match(r.logs[1]!, /idle/)
  assert.equal(r.calls.loadStore, 0)
  assert.equal(r.calls.startDiscord, 0)
  assert.ok(r.calls.sleeps.length >= 1)
  assert.ok(!r.logs.join('\n').includes('SECRET'))
})

void test('an empty environment idles too (the compose default before the apps exist)', async () => {
  const r = rig({}, 2)
  await runFoService(r.deps)
  assert.match(r.logs[0]!, /not running: FO_TOKEN_RAY is unset/)
  assert.equal(r.calls.loadStore, 0)
  assert.equal(r.calls.startDiscord, 0)
})

void test('all switches OFF: ready line, one OFF line (not one per poll), nobody logs in', async () => {
  const r = rig(GOOD_ENV, 4)
  await runFoService(r.deps)
  assert.equal(r.calls.loadStore, 1)
  assert.equal(r.calls.startDiscord, 0)
  assert.equal(r.logs.filter((l) => l.includes('switches all OFF')).length, 1)
  assert.match(r.logs[0]!, /ready \(trial\) in the test channel/)
  assert.equal(r.calls.sleeps.length, 4)
  assert.deepEqual(r.calls.sleeps, [15000, 15000, 15000, 15000])
})

void test('a failed settings read counts as OFF and is logged once, by error name', async () => {
  const r = rig(GOOD_ENV, 3)
  r.settings = [new Error('connection refused to secret-host')]
  await runFoService(r.deps)
  assert.equal(r.calls.startDiscord, 0)
  const lines = r.logs.filter((l) => l.includes('unreadable'))
  assert.equal(lines.length, 1)
  assert.match(lines[0]!, /settings unreadable \(Error\)/)
  assert.ok(!r.logs.join('\n').includes('secret-host'))
})

void test('the database cannot open: one line, idle, no Discord', async () => {
  const r = rig(GOOD_ENV, 2, {
    loadStore: () => Promise.reject(new Error('DATABASE_URL environment variable is required')),
  })
  await runFoService(r.deps)
  assert.match(r.logs[0]!, /not running: the database is not available/)
  assert.equal(r.calls.startDiscord, 0)
})

void test('the first poll with a switch ON starts Discord once; later polls do not start it again', async () => {
  const r = rig(GOOD_ENV, 4)
  r.settings = [SETTINGS_ALL_OFF, ON, ON, ON]
  await runFoService(r.deps)
  assert.equal(r.calls.startDiscord, 1)
  assert.ok(r.logs.some((l) => l.includes('switches ON: talks')))
  assert.ok(r.logs.some((l) => l.includes('started (trial), 5 bots')))
})

void test('any one switch is enough to start; a switch going OFF later keeps the bots and says so', async () => {
  const r = rig(GOOD_ENV, 4)
  r.settings = [{ ...SETTINGS_ALL_OFF, deadlineOn: true }, SETTINGS_ALL_OFF, SETTINGS_ALL_OFF]
  await runFoService(r.deps)
  assert.equal(r.calls.startDiscord, 1)
  assert.ok(r.logs.some((l) => l.includes('the bots stay logged in and refuse all work')))
})

void test('a failed start is logged and retried on the next poll', async () => {
  let n = 0
  const r = rig(GOOD_ENV, 3, {
    startDiscord: async () => {
      n++
      if (n === 1) throw new Error('boom')
    },
  })
  r.settings = [ON]
  await runFoService(r.deps)
  assert.equal(n, 2)
  assert.ok(r.logs.some((l) => l.includes('start failed, will retry: boom')))
})

void test('steps run only with their own switch ON, a failing step does not stop the poll', async () => {
  const ran: string[] = []
  const r = rig(GOOD_ENV, 2, {
    steps: [
      { name: 'goals', needs: 'goalsOn', run: async () => void ran.push('goals') },
      { name: 'talks', needs: 'talksOn', run: async () => void ran.push('talks') },
      {
        name: 'bad',
        needs: 'talksOn',
        run: () => Promise.reject(new Error('step down')),
      },
    ],
  })
  r.settings = [ON]
  await runFoService(r.deps)
  assert.deepEqual(ran, ['talks', 'talks'])
  assert.ok(r.logs.some((l) => l.includes('step bad: step down')))
})

void test('no step runs while Discord is not started or the settings are unreadable', async () => {
  const ran: string[] = []
  const steps = [{ name: 's', needs: 'talksOn' as const, run: async () => void ran.push('s') }]
  const off = rig(GOOD_ENV, 2, { steps })
  await runFoService(off.deps)
  const broken = rig(GOOD_ENV, 2, { steps })
  broken.settings = [new Error('x')]
  await runFoService(broken.deps)
  assert.deepEqual(ran, [])
})

void test('switchesOn names the switches that are ON', () => {
  assert.equal(switchesOn(SETTINGS_ALL_OFF), 'none')
  assert.equal(switchesOn({ ...ON, goalsOn: true }), 'talks, goals')
  assert.equal(switchesOn({ ...SETTINGS_ALL_OFF, deadlineOn: true }), 'deadline')
})
