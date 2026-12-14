import test from 'node:test'
import assert from 'node:assert/strict'
import { GatewayIntentBits } from 'discord.js'
import type { FoSettings, NegotiationRow } from '@eanhl/db/front-office'
import { createMessageRouter as createPressMessageRouter } from '../press/gateway.ts'
import type { MessageInput } from '../press/gateway.ts'
import { config as pressConfig, setup as pressSetup } from '../press/test-fakes.ts'
import { FO_BOT_IDS, foTokenVar, loadFoConfig, type FoConfig } from './config.ts'
import type { FoDiscordOps } from './discord-ops.ts'
import {
  CLOSED_TEXT,
  FAILED_TEXT,
  MEMBERS_TEXT,
  NOT_OPEN_TEXT,
  TRIAL_TEXT,
  acceptId,
  dotId,
  accessOf,
  commandDefinitions,
  createFoMessageRouter,
  createFoRouter,
  foClientIntents,
  menuComponents,
  menuId,
  notYetId,
  routeFoCustomId,
  type FoDeps,
  type FoHandlers,
  type FoInteractionInput,
  type FoInteractionPort,
  type FoMessageHandler,
} from './gateway.ts'
import { SETTINGS_ALL_OFF, type FoServiceStore } from './store.ts'

const GUILD = '111111111111111111'
const TEST_CH = '222222222222222222'
const LIVE_CH = '333333333333333333'
const GM = '444444444444444444'
const CHEL = '555555555555555555'
const PLAYER = '666666666666666666'
const MATE = '777777777777777777'

const ENV: Record<string, string | undefined> = {
  ...Object.fromEntries(FO_BOT_IDS.map((id) => [foTokenVar(id), `SECRET-${id}`])),
  FO_GUILD_ID: GUILD,
  FO_TEST_CHANNEL_ID: TEST_CH,
  FO_LIVE_CHANNEL_ID: LIVE_CH,
  FO_GM_USER_ID: GM,
  FO_CHEL_ROLE_ID: CHEL,
  DISCORD_INTERNAL_TOKEN: 'x'.repeat(32),
  WEB_INTERNAL_URL: 'http://web:3000',
  ANTHROPIC_API_KEY: 'sk-ant-SECRET',
}
function cfg(mode: 'trial' | 'live'): FoConfig {
  const r = loadFoConfig({ ...ENV, FO_MODE: mode })
  assert.ok(r.ok)
  return r.config
}

// ── custom ids ───────────────────────────────────────────────────────────────

void test('routeFoCustomId: every front office button', () => {
  assert.deepEqual(routeFoCustomId('fo:menu:open'), { kind: 'menu', action: 'open' })
  for (const a of ['open', 'dot', 'check', 'agent']) {
    assert.deepEqual(routeFoCustomId(`fo:menu:${a}`), { kind: 'menu', action: a })
  }
  assert.deepEqual(routeFoCustomId('fo:accept:12:3:0a1b2c3d'), {
    kind: 'accept',
    talkId: 12,
    version: 3,
    hash8: '0a1b2c3d',
  })
  assert.deepEqual(routeFoCustomId('fo:notyet:12:3'), { kind: 'notyet', talkId: 12, version: 3 })
  assert.deepEqual(routeFoCustomId('fo:dot:42'), { kind: 'dot', playerId: 42 })
})

void test('routeFoCustomId: anything else is null', () => {
  for (const id of [
    '',
    'fo',
    'fo:',
    'fo:menu',
    'fo:menu:',
    'fo:menu:trade',
    'fo:menu:open:1',
    'fo:accept',
    'fo:accept:12',
    'fo:accept:12:3',
    'fo:accept:12:3:0a1b2c3',
    'fo:accept:12:3:0a1b2c3d4',
    'fo:accept:12:3:0A1B2C3D',
    'fo:accept:12:3:zzzzzzzz',
    'fo:accept:0:3:0a1b2c3d',
    'fo:accept:12:0:0a1b2c3d',
    'fo:accept:-1:3:0a1b2c3d',
    'fo:accept:1.5:3:0a1b2c3d',
    'fo:accept:12:3:0a1b2c3d:9',
    'fo:accept:99999999999999999999:3:0a1b2c3d',
    'fo:notyet:12',
    'fo:notyet:12:3:4',
    'fo:notyet:x:3',
    'fo:dot',
    'fo:dot:',
    'fo:dot:0',
    'fo:dot:x',
    'fo:dot:1:2',
    'fo:unknown:1',
    'press:accept:12',
    'press:talk:7',
    'press:menu:open',
    'other:menu:open',
  ]) {
    assert.equal(routeFoCustomId(id), null, id)
  }
})

void test('the id builders produce ids the router accepts (and stay inside 100 characters)', () => {
  assert.deepEqual(routeFoCustomId(menuId('dot')), { kind: 'menu', action: 'dot' })
  const a = acceptId(123456, 9, 'deadbeef')
  assert.deepEqual(routeFoCustomId(a), {
    kind: 'accept',
    talkId: 123456,
    version: 9,
    hash8: 'deadbeef',
  })
  assert.deepEqual(routeFoCustomId(notYetId(5, 2)), { kind: 'notyet', talkId: 5, version: 2 })
  assert.deepEqual(routeFoCustomId(dotId(42)), { kind: 'dot', playerId: 42 })
  assert.ok(acceptId(999999999999999, 999999, 'deadbeef').length <= 100)
})

void test('the /deal menu has four buttons with the menu ids', () => {
  const rows = menuComponents() as {
    type: number
    components: { label: string; custom_id: string }[]
  }[]
  assert.equal(rows.length, 1)
  assert.deepEqual(
    rows[0]!.components.map((c) => [c.label, c.custom_id]),
    [
      ['Open talks', 'fo:menu:open'],
      ['Ask Dot', 'fo:menu:dot'],
      ['Check my deal', 'fo:menu:check'],
      ['Talk to my agent', 'fo:menu:agent'],
    ],
  )
  // No "Trade me" (decision D9).
  assert.ok(!JSON.stringify(menuComponents()).toLowerCase().includes('trade'))
})

void test('one command, /deal, with no options; intents: Ray reads messages, the rest only Guilds', () => {
  const defs = commandDefinitions()
  assert.deepEqual(
    defs.map((d) => d.name),
    ['deal'],
  )
  assert.equal(defs[0]!.options, undefined)
  assert.deepEqual(foClientIntents('ray'), [
    GatewayIntentBits.Guilds,
    GatewayIntentBits.GuildMessages,
    GatewayIntentBits.MessageContent,
  ])
  for (const id of ['dot', 'bunk', 'hal', 'sully'] as const) {
    assert.deepEqual(foClientIntents(id), [GatewayIntentBits.Guilds], id)
  }
})

// ── access ───────────────────────────────────────────────────────────────────

void test('access: trial is the operator only; live is the Chel role or the operator; other servers never', () => {
  const who = (userId: string, roleIds: string[], guildId: string | null = GUILD) => ({
    userId,
    roleIds,
    guildId,
  })
  assert.equal(accessOf(cfg('trial'), who(GM, [])), 'ok')
  assert.equal(accessOf(cfg('trial'), who(PLAYER, [CHEL])), 'trial_gm_only')
  assert.equal(accessOf(cfg('live'), who(PLAYER, [CHEL])), 'ok')
  assert.equal(accessOf(cfg('live'), who(PLAYER, [])), 'no_role')
  assert.equal(accessOf(cfg('live'), who(GM, [])), 'ok')
  assert.equal(accessOf(cfg('live'), who(GM, [CHEL], '999999999999999999')), 'wrong_guild')
  assert.equal(accessOf(cfg('live'), who(GM, [CHEL], null)), 'wrong_guild')
})

// ── interaction router ───────────────────────────────────────────────────────

function fakeStore(settings: FoSettings | Error, talk: NegotiationRow | null = null) {
  const reads = { settings: 0, thread: 0 }
  const store = {
    getSettings: async () => {
      reads.settings++
      if (settings instanceof Error) throw settings
      return settings
    },
    getNegotiationByThread: async () => {
      reads.thread++
      return talk
    },
    playerIdOfDiscordUser: async (id: string) => (id === PLAYER ? 42 : id === MATE ? 43 : null),
  } as unknown as FoServiceStore
  return { store, reads }
}

function deps(store: FoServiceStore, logs: string[]): FoDeps {
  const ops: FoDiscordOps = {
    send: async () => 'x',
    edit: async () => undefined,
    thread: async () => 'x',
    join: async () => undefined,
  }
  return { store, ops, log: (m) => logs.push(m), now: () => new Date('2026-12-04T18:00:00Z') }
}

function port() {
  const out: string[] = []
  const edits: { content: string; components?: unknown[] }[] = []
  const p: FoInteractionPort = {
    deferReply: async () => void out.push('defer'),
    editReply: async (b) => void edits.push(b),
    followUp: async (t) => void out.push(`followUp:${t}`),
  }
  return { p, out, edits }
}

const cmd = (
  userId: string,
  over: Partial<Extract<FoInteractionInput, { type: 'command' }>> = {},
): FoInteractionInput => ({
  type: 'command',
  name: 'deal',
  userId,
  guildId: GUILD,
  roleIds: [CHEL],
  ...over,
})
const btn = (customId: string, userId: string): FoInteractionInput => ({
  type: 'button',
  customId,
  userId,
  guildId: GUILD,
  roleIds: [CHEL],
})

const SWITCHED_ON: FoSettings = { ...SETTINGS_ALL_OFF, talksOn: true }

void test('/deal in live from a Chel member: deferred privately, then the four-button menu', async () => {
  const logs: string[] = []
  const { store } = fakeStore(SWITCHED_ON)
  const route = createFoRouter({ deps: deps(store, logs), config: cfg('live') })
  const t = port()
  await route(cmd(PLAYER), t.p)
  assert.deepEqual(t.out, ['defer'])
  assert.equal(t.edits.length, 1)
  assert.ok(t.edits[0]!.components !== undefined)
  assert.deepEqual(t.edits[0]!.components, menuComponents())
})

void test('/deal with talks_on OFF answers "closed" and runs no handler; a failed settings read is the same', async () => {
  for (const s of [SETTINGS_ALL_OFF, new Error('db down')]) {
    const logs: string[] = []
    const { store } = fakeStore(s)
    // getSettings never throws in the real store (it answers all OFF); a throw here is a test of
    // the router's own error path: the user gets FAILED_TEXT, not a menu.
    const route = createFoRouter({ deps: deps(store, logs), config: cfg('live') })
    const t = port()
    await route(cmd(PLAYER), t.p)
    assert.equal(t.edits.length, 1)
    assert.equal(t.edits[0]!.content, s instanceof Error ? FAILED_TEXT : CLOSED_TEXT)
    assert.equal(t.edits[0]!.components, undefined)
  }
})

void test('/deal in trial: only the operator; a player gets the trial note and no settings read', async () => {
  const logs: string[] = []
  const { store, reads } = fakeStore(SWITCHED_ON)
  const route = createFoRouter({ deps: deps(store, logs), config: cfg('trial') })
  const t = port()
  await route(cmd(PLAYER), t.p)
  assert.equal(t.edits[0]!.content, TRIAL_TEXT)
  assert.equal(reads.settings, 0)
  const g = port()
  await route(cmd(GM, { roleIds: [] }), g.p)
  assert.equal(g.edits[0]!.content.includes('front office'), true)
  assert.ok(g.edits[0]!.components !== undefined)
})

void test('live: no Chel role, or another server, is refused with a fixed note', async () => {
  const logs: string[] = []
  const { store } = fakeStore(SWITCHED_ON)
  const route = createFoRouter({ deps: deps(store, logs), config: cfg('live') })
  const a = port()
  await route(cmd(PLAYER, { roleIds: [] }), a.p)
  assert.equal(a.edits[0]!.content, MEMBERS_TEXT)
  const b = port()
  await route(cmd(PLAYER, { guildId: '999999999999999999' }), b.p)
  assert.equal(b.edits[0]!.content, MEMBERS_TEXT)
  assert.equal(logs.length, 2)
  assert.ok(logs.every((l) => l.startsWith('[frontoffice] interaction deal: refused')))
})

void test('buttons: menu, Accept and Not yet go to their handlers with the parsed route; the skeleton says "not open yet"', async () => {
  const logs: string[] = []
  const { store } = fakeStore(SWITCHED_ON)
  const seen: string[] = []
  const handlers: FoHandlers = {
    onMenu: async (_c, a) => (seen.push(`menu:${a}`), { text: 'm' }),
    onAccept: async (_c, r) => (
      seen.push(`accept:${String(r.talkId)}:${String(r.version)}:${r.hash8}`),
      { text: 'a' }
    ),
    onNotYet: async (_c, r) => (
      seen.push(`notyet:${String(r.talkId)}:${String(r.version)}`),
      { text: 'n' }
    ),
    onDotPick: async (_c, r) => (seen.push(`dot:${String(r.playerId)}`), { text: 'd' }),
  }
  const route = createFoRouter({ deps: deps(store, logs), config: cfg('live'), handlers })
  for (const id of ['fo:menu:dot', 'fo:accept:5:2:0a1b2c3d', 'fo:notyet:5:2', 'fo:dot:9']) {
    await route(btn(id, PLAYER), port().p)
  }
  assert.deepEqual(seen, ['menu:dot', 'accept:5:2:0a1b2c3d', 'notyet:5:2', 'dot:9'])
  const t = port()
  await createFoRouter({ deps: deps(store, logs), config: cfg('live') })(
    btn('fo:menu:open', PLAYER),
    t.p,
  )
  assert.equal(t.edits[0]!.content, NOT_OPEN_TEXT)
})

void test('an unknown command or custom id (including a press id) is ignored: no defer, no handler, one debug line each', async () => {
  const logs: string[] = []
  const debug: string[] = []
  const { store, reads } = fakeStore(SWITCHED_ON)
  const route = createFoRouter({
    deps: deps(store, logs),
    config: cfg('live'),
    debug: (m) => debug.push(m),
  })
  const t = port()
  await route(cmd(PLAYER, { name: 'scrum' }), t.p)
  await route(btn('press:accept:12', PLAYER), t.p)
  await route(btn('press:accept:12', PLAYER), t.p)
  await route(btn('fo:menu:trade', PLAYER), t.p)
  assert.deepEqual(t.out, [])
  assert.equal(reads.settings, 0)
  assert.equal(debug.length, 3)
})

void test('a handler error is logged by its message and the user gets the fixed failure text; nothing is thrown', async () => {
  const logs: string[] = []
  const { store } = fakeStore(SWITCHED_ON)
  const route = createFoRouter({
    deps: deps(store, logs),
    config: cfg('live'),
    handlers: { ...({} as FoHandlers), onMenu: () => Promise.reject(new Error('model down')) },
  })
  const t = port()
  await route(btn('fo:menu:open', PLAYER), t.p)
  assert.equal(t.edits[0]!.content, FAILED_TEXT)
  assert.deepEqual(logs, ['[frontoffice] interaction menu open: model down'])
})

// ── message router ───────────────────────────────────────────────────────────

const THREAD = '888888888888888801'
const MSG: MessageInput = {
  channelId: THREAD,
  guildId: GUILD,
  userId: PLAYER,
  userIsBot: false,
  isPlain: true,
  inThread: true,
  text: 'I want 5 million',
  messageId: 'm1',
}

function talkRow(over: Partial<NegotiationRow> = {}): NegotiationRow {
  return {
    id: 7,
    playerId: 42,
    clubSeasonId: 3,
    origin: 'talks',
    state: 'open',
    mode: 'self',
    baseContractId: 100,
    snapshot: {
      fair: { contractType: 'two-way', capHit: 2_000_000, seasons: 2, value: 1 },
      ruleVersion: 'v',
      inputs: null,
      at: '2026-12-04T18:00:00.000Z',
    },
    patience: 3,
    roundsUsed: 0,
    threadId: THREAD,
    openedAt: '2026-12-04T18:00:00.000Z',
    lastPlayerAt: null,
    sheetVersion: 0,
    sheet: null,
    sheetHash: null,
    acceptedAt: null,
    acceptedBy: null,
    executedContractId: null,
    executedAt: null,
    announcedAt: null,
    endedReason: null,
    ...over,
  }
}

function msgRig(settings: FoSettings, talk: NegotiationRow | null) {
  const logs: string[] = []
  const debug: string[] = []
  const handled: { text: string; userId: string; talkId: number }[] = []
  const { store, reads } = fakeStore(settings, talk)
  const handler: FoMessageHandler = async (_d, _c, m) => {
    handled.push({ text: m.text, userId: m.userId, talkId: m.talk.id })
  }
  const route = createFoMessageRouter({
    deps: deps(store, logs),
    config: cfg('live'),
    handler,
    debug: (m) => debug.push(m),
  })
  return { route, logs, debug, handled, reads }
}

void test("the player's message in his own open talk reaches the handler, with the text, once", async () => {
  const r = msgRig(SWITCHED_ON, talkRow())
  await r.route(MSG)
  assert.deepEqual(r.handled, [{ text: 'I want 5 million', userId: PLAYER, talkId: 7 }])
  assert.deepEqual(r.logs, [])
})

void test('a frozen talk: the router calls onFrozen once per message, never the turn handler, and logs only the thread and the reason', async () => {
  const logs: string[] = []
  const noted: number[] = []
  const handled: number[] = []
  const { store } = fakeStore(SWITCHED_ON, talkRow({ state: 'frozen' }))
  const route = createFoMessageRouter({
    deps: deps(store, logs),
    config: cfg('live'),
    handler: async (_d, _c, m) => void handled.push(m.talk.id),
    onFrozen: async (t) => void noted.push(t.id),
  })
  await route(MSG)
  assert.deepEqual(noted, [7])
  assert.deepEqual(handled, [])
  assert.deepEqual(logs, [`[frontoffice] ignored message: thread ${THREAD}: frozen`])
  // a teammate's message in a frozen talk gets no note
  await route({ ...MSG, userId: MATE })
  assert.deepEqual(noted, [7])
})

void test("a teammate's message is ignored: no handler, one log line with the thread and the reason, no text, no sender", async () => {
  const r = msgRig(SWITCHED_ON, talkRow())
  await r.route({ ...MSG, userId: MATE, text: 'give him 20M SECRET-WORDS' })
  assert.deepEqual(r.handled, [])
  assert.deepEqual(r.logs, [`[frontoffice] ignored message: thread ${THREAD}: not_the_player`])
  assert.ok(!r.logs.join('').includes('SECRET-WORDS'))
  assert.ok(!r.logs.join('').includes(MATE))
})

void test('a guest (no linked player) is ignored the same way', async () => {
  const r = msgRig(SWITCHED_ON, talkRow())
  await r.route({ ...MSG, userId: '999999999999999999' })
  assert.deepEqual(r.handled, [])
  assert.match(r.logs[0]!, /not_the_player$/)
})

void test('talks_on OFF, a frozen talk and a closed talk are ignored with their reason', async () => {
  const off = msgRig(SETTINGS_ALL_OFF, talkRow())
  await off.route(MSG)
  const frozen = msgRig(SWITCHED_ON, talkRow({ state: 'frozen' }))
  await frozen.route(MSG)
  const ended = msgRig(SWITCHED_ON, talkRow({ state: 'ended' }))
  await ended.route(MSG)
  for (const r of [off, frozen, ended]) assert.deepEqual(r.handled, [])
  assert.match(off.logs[0]!, /switch_off$/)
  assert.match(frozen.logs[0]!, /frozen$/)
  assert.match(ended.logs[0]!, /wrong_state$/)
})

void test('a thread that is not a talk is ignored with a debug line only, and no settings read', async () => {
  const r = msgRig(SWITCHED_ON, null)
  await r.route(MSG)
  assert.deepEqual(r.handled, [])
  assert.deepEqual(r.logs, [])
  assert.deepEqual(r.debug, [`[frontoffice] ignored message: thread ${THREAD}: not_a_talk`])
  assert.equal(r.reads.settings, 0)
})

void test('bots, other servers, outside a thread, non-plain and empty messages are dropped before any read', async () => {
  const r = msgRig(SWITCHED_ON, talkRow())
  await r.route({ ...MSG, userIsBot: true })
  await r.route({ ...MSG, guildId: '999999999999999999' })
  await r.route({ ...MSG, guildId: null })
  await r.route({ ...MSG, inThread: false })
  await r.route({ ...MSG, isPlain: false })
  await r.route({ ...MSG, text: '  \n ' })
  assert.deepEqual(r.handled, [])
  assert.equal(r.reads.thread, 0)
  assert.deepEqual(r.logs, [])
})

void test('rate: the seventh message of a minute is dropped', async () => {
  const r = msgRig(SWITCHED_ON, talkRow())
  for (let i = 0; i < 7; i++) await r.route(MSG)
  assert.equal(r.handled.length, 6)
  assert.match(r.logs.at(-1)!, /rate$/)
})

void test('one turn at a time: a message that arrives while a turn runs is dropped with a "busy" line', async () => {
  const logs: string[] = []
  const { store } = fakeStore(SWITCHED_ON, talkRow())
  let release: () => void = () => undefined
  let started = 0
  const route = createFoMessageRouter({
    deps: deps(store, logs),
    config: cfg('live'),
    handler: () =>
      new Promise<void>((resolve) => {
        started++
        release = resolve
      }),
  })
  const first = route(MSG)
  await new Promise((r) => setImmediate(r))
  await route(MSG)
  assert.equal(started, 1)
  assert.deepEqual(logs, [`[frontoffice] ignored message: thread ${THREAD}: busy`])
  release()
  await first
})

void test('a store or handler error is logged by message and never thrown', async () => {
  const logs: string[] = []
  const route = createFoMessageRouter({
    deps: deps(
      {
        getNegotiationByThread: () => Promise.reject(new Error('db down')),
      } as unknown as FoServiceStore,
      logs,
    ),
    config: cfg('live'),
  })
  await route(MSG)
  assert.deepEqual(logs, ['[frontoffice] message: db down'])
  const logs2: string[] = []
  const { store } = fakeStore(SWITCHED_ON, talkRow())
  const route2 = createFoMessageRouter({
    deps: deps(store, logs2),
    config: cfg('live'),
    handler: () => Promise.reject(new Error('turn failed')),
  })
  await route2(MSG)
  assert.deepEqual(logs2, ['[frontoffice] message: turn failed'])
})

void test('the skeleton handler answers nothing and logs the thread only', async () => {
  const logs: string[] = []
  const { store } = fakeStore(SWITCHED_ON, talkRow())
  const route = createFoMessageRouter({ deps: deps(store, logs), config: cfg('live') })
  await route(MSG)
  assert.equal(logs.length, 1)
  assert.ok(logs[0]!.includes(THREAD))
  assert.ok(!logs[0]!.includes('5 million'))
})

// ── press isolation (design 11, rule 3) ──────────────────────────────────────

void test('isolation: a message in a press thread is not routed to the front office', async () => {
  // The press thread id is unknown to the front office store (no talk has it).
  const r = msgRig(SWITCHED_ON, null)
  await r.route({ ...MSG, channelId: 'press-thread-1' })
  assert.deepEqual(r.handled, [])
})

void test('isolation: a message in a front office thread is not answered by the press router (real press handler)', async () => {
  const t = pressSetup()
  const route = createPressMessageRouter({
    deps: t.deps,
    config: pressConfig('live'),
    log: (m) => t.logs.push(m),
  })
  // The press config's guild; a front office talk thread id the press store has never seen.
  await route({
    channelId: THREAD,
    guildId: pressConfig('live').guildId,
    userId: PLAYER,
    userIsBot: false,
    isPlain: true,
    inThread: true,
    text: 'I want 5 million',
    messageId: 'm1',
  })
  assert.deepEqual(t.sent, [])
  assert.deepEqual(t.edits, [])
  assert.deepEqual(t.dms, [])
  assert.deepEqual(t.threads, [])
  assert.deepEqual(t.modelCalls, [])
})

// ── /media (task press-fo-media) ─────────────────────────────────────────────

void test('/media is registered only when media scenes are on; its options: who (4 choices, no Dot), topic, reporter, player, angle', () => {
  assert.deepEqual(
    commandDefinitions({ media: false }).map((d) => d.name),
    ['deal'],
  )
  const defs = commandDefinitions({ media: true })
  assert.deepEqual(
    defs.map((d) => d.name),
    ['deal', 'media'],
  )
  const media = defs[1]!
  const opts = (media.options ?? []) as {
    name: string
    required?: boolean
    choices?: { value: string }[]
  }[]
  assert.deepEqual(
    opts.map((o) => [o.name, o.required === true]),
    [
      ['who', true],
      ['topic', true],
      ['reporter', false],
      ['player', false],
      ['angle', false],
    ],
  )
  assert.deepEqual(
    opts[0]!.choices!.map((c) => c.value),
    ['ray', 'bunk', 'sully', 'hal'],
  )
  // The nine reporters minus the retired one (June Halberd): she is not offered.
  assert.equal(opts[2]!.choices!.length, 8)
  assert.ok(!opts[2]!.choices!.some((c) => c.value === 'halberd'))
})

void test('/media goes to its handler with its options, whatever the talks switch; no handler = "not open yet"', async () => {
  const seen: unknown[] = []
  const handlers: FoHandlers = {
    onMenu: async () => ({ text: 'menu' }),
    onAccept: async () => ({ text: 'a' }),
    onNotYet: async () => ({ text: 'n' }),
    onMedia: async (ctx, o) => {
      seen.push([ctx.userId, o])
      return { text: 'Scene started.' }
    },
  }
  const logs: string[] = []
  const { store } = fakeStore(SETTINGS_ALL_OFF)
  const route = createFoRouter({ deps: deps(store, logs), config: cfg('live'), handlers })
  const t = port()
  await route(cmd(GM, { name: 'media', options: { who: 'bunk', topic: 'His return' } }), t.p)
  assert.equal(t.edits[0]!.content, 'Scene started.')
  assert.deepEqual(seen, [[GM, { who: 'bunk', topic: 'His return' }]])
  const bare = createFoRouter({ deps: deps(store, logs), config: cfg('live') })
  const u = port()
  await bare(cmd(GM, { name: 'media', options: {} }), u.p)
  assert.equal(u.edits[0]!.content, NOT_OPEN_TEXT)
})
