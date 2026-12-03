import test from 'node:test'
import assert from 'node:assert/strict'
import type { FoSettings } from '@eanhl/db/front-office'
import type { MessageInput } from '../press/gateway.ts'
import { FO_BOT_IDS, foTokenVar, loadFoConfig, type FoConfig } from './config.ts'
import type { FoDiscordOps } from './discord-ops.ts'
import {
  CLOSED_TEXT,
  NOT_OPEN_TEXT,
  createFoMessageRouter,
  createFoRouter,
  goalAcceptId,
  routeFoCustomId,
  type FoDeps,
  type FoHandlers,
  type FoInteractionInput,
  type FoInteractionPort,
} from './gateway.ts'
import { SETTINGS_ALL_OFF, type FoServiceStore } from './store.ts'

// The season goal route of F10: its custom id, its own switch, and the message hook.

const GUILD = '111111111111111111'
const PLAYER = '666666666666666666'
const THREAD = '888888888888888801'
const ENV: Record<string, string | undefined> = {
  ...Object.fromEntries(FO_BOT_IDS.map((id) => [foTokenVar(id), `SECRET-${id}`])),
  FO_GUILD_ID: GUILD,
  FO_LIVE_CHANNEL_ID: '333333333333333333',
  FO_GM_USER_ID: '444444444444444444',
  FO_CHEL_ROLE_ID: '555555555555555555',
  DISCORD_INTERNAL_TOKEN: 'x'.repeat(32),
  WEB_INTERNAL_URL: 'http://web:3000',
  ANTHROPIC_API_KEY: 'sk-ant-SECRET',
  FO_MODE: 'live',
}
function cfg(): FoConfig {
  const r = loadFoConfig(ENV)
  assert.ok(r.ok)
  return r.config
}

function deps(settings: FoSettings): FoDeps {
  const store = {
    getSettings: async () => settings,
    getNegotiationByThread: async () => null,
    playerIdOfDiscordUser: async () => 1,
  } as unknown as FoServiceStore
  const ops: FoDiscordOps = {
    send: async () => 'x',
    edit: async () => undefined,
    thread: async () => 'x',
    join: async () => undefined,
  }
  return { store, ops, log: () => undefined, now: () => new Date('2026-12-04T18:00:00Z') }
}

function port() {
  const edits: string[] = []
  const p: FoInteractionPort = {
    deferReply: async () => undefined,
    editReply: async (b) => void edits.push(b.content),
    followUp: async () => undefined,
  }
  return { p, edits }
}

const press = (customId: string): FoInteractionInput => ({
  type: 'button',
  customId,
  userId: PLAYER,
  guildId: GUILD,
  roleIds: ['555555555555555555'],
})

void test('the goal Accept id round-trips and rejects anything that is not one positive id', () => {
  assert.equal(goalAcceptId(42), 'fo:goal:42')
  assert.deepEqual(routeFoCustomId('fo:goal:42'), { kind: 'goal', goalId: 42 })
  for (const bad of [
    'fo:goal',
    'fo:goal:',
    'fo:goal:0',
    'fo:goal:-1',
    'fo:goal:1:2',
    'fo:goal:abc',
    'fo:goal:01',
    'fo:goal:1e3',
  ]) {
    assert.equal(routeFoCustomId(bad), null, bad)
  }
})

void test('a goal press needs goals_on, not talks_on; the handler gets the parsed route', async () => {
  const seen: number[] = []
  const handlers: FoHandlers = {
    onMenu: async () => ({ text: 'm' }),
    onAccept: async () => ({ text: 'a' }),
    onNotYet: async () => ({ text: 'n' }),
    onGoalAccept: async (_c, r) => (seen.push(r.goalId), { text: 'goal' }),
  }
  const goalsOnly: FoSettings = { ...SETTINGS_ALL_OFF, goalsOn: true }
  const a = port()
  await createFoRouter({ deps: deps(goalsOnly), config: cfg(), handlers })(press('fo:goal:9'), a.p)
  assert.deepEqual(a.edits, ['goal'])
  assert.deepEqual(seen, [9])

  // talks_on alone does not open a goal press
  const talksOnly: FoSettings = { ...SETTINGS_ALL_OFF, talksOn: true }
  const b = port()
  await createFoRouter({ deps: deps(talksOnly), config: cfg(), handlers })(press('fo:goal:9'), b.p)
  assert.deepEqual(b.edits, [CLOSED_TEXT])
  assert.deepEqual(seen, [9])

  // and goals_on alone does not open a talk button
  const c = port()
  await createFoRouter({ deps: deps(goalsOnly), config: cfg(), handlers })(
    press('fo:menu:open'),
    c.p,
  )
  assert.deepEqual(c.edits, [CLOSED_TEXT])
})

void test('without a goal handler the press says "not open yet"', async () => {
  const goalsOnly: FoSettings = { ...SETTINGS_ALL_OFF, goalsOn: true }
  const t = port()
  await createFoRouter({ deps: deps(goalsOnly), config: cfg() })(press('fo:goal:9'), t.p)
  assert.deepEqual(t.edits, [NOT_OPEN_TEXT])
})

const MSG: MessageInput = {
  channelId: THREAD,
  guildId: GUILD,
  userId: PLAYER,
  userIsBot: false,
  isPlain: true,
  inThread: true,
  text: '2.4',
}

void test('a message in a thread that is not a talk goes to the goal hook; true ends it with no log', async () => {
  const logs: string[] = []
  const debug: string[] = []
  const seen: string[] = []
  const d = deps(SETTINGS_ALL_OFF)
  const route = createFoMessageRouter({
    deps: { ...d, log: (m) => logs.push(m) },
    config: cfg(),
    debug: (m) => debug.push(m),
    goalMessages: async (m) => (seen.push(m.text), true),
  })
  await route(MSG)
  assert.deepEqual(seen, ['2.4'])
  assert.deepEqual(debug, [])
  assert.deepEqual(logs, [])

  const none: string[] = []
  const route2 = createFoMessageRouter({
    deps: d,
    config: cfg(),
    debug: (m) => none.push(m),
    goalMessages: async () => false,
  })
  await route2(MSG)
  assert.equal(none.length, 1) // the usual "not a talk" debug line
})
