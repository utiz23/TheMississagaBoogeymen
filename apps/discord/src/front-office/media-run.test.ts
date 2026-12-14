import test from 'node:test'
import assert from 'node:assert/strict'
import type { FoSettings } from '@eanhl/db/front-office'
import type { BotMessage } from '../bot-rest.ts'
import { REPORTER_IDS } from '@eanhl/db/news'
import type { ModelCall } from '../news/writer.ts'
import type { FoMediaConfig } from './config.ts'
import { FoTargetError } from './discord-ops.ts'
import {
  MEDIA_BUSY_TEXT,
  MEDIA_CHECK_EVERY_MS,
  MEDIA_GM_ONLY_TEXT,
  MEDIA_OFF_TEXT,
  createMediaRuntime,
  createReporterSender,
  postScene,
  type MediaRuntimeDeps,
} from './media-run.ts'
import type { MediaPlayerFacts } from './media-scene.ts'
import type { MediaContractEvent, MediaNight, MediaPlayerRow, MediaStore } from './media-store.ts'

const GM = '444444444444444444'
const CH = '222222222222222222'
const ON: FoSettings = {
  talksOn: true,
  goalsOn: false,
  deadlineOn: false,
  talkCapUsd: 1,
  monthCapUsd: 10,
  roundCap: 3,
}
const MEDIA: FoMediaConfig = {
  mode: 'trial',
  channelId: CH,
  reporterTokens: { barlow: 'T-barlow', mercer: 'T-mercer', quill: 'T-quill' },
  problems: [],
}

interface World {
  players: Map<number, MediaPlayerRow & { facts: MediaPlayerFacts }>
  night: MediaNight | null
  bigMoment: string | null
  away: number[]
  nightPlayers: number[]
  events: MediaContractEvent[]
  markers: { target: string; summary: string }[]
}

const facts = (name: string, pressLevel: 'full' | 'easy' | 'out'): MediaPlayerFacts => ({
  name,
  pressLevel,
  titles: [
    { title: 'NHL 27', gamesPlayed: 60, clubGames: 118 },
    { title: 'NHL 26', gamesPlayed: 180, clubGames: 204 },
  ],
  daysSinceLastGame: 29,
  clubGamesSinceLastGame: 55,
  says: [],
  deal: null,
})

function world(): World {
  const players = new Map<number, MediaPlayerRow & { facts: MediaPlayerFacts }>()
  const add = (id: number, name: string, level: 'full' | 'easy' | 'out'): void => {
    players.set(id, { id, name, pressLevel: level, facts: facts(name, level) })
  }
  add(5, 'Joey Flopfish', 'full')
  add(7, 'Quiet Guy', 'out')
  add(8, 'Gentle Guy', 'easy')
  return {
    players,
    night: null,
    bigMoment: null,
    away: [],
    nightPlayers: [],
    events: [],
    markers: [],
  }
}

function storeOf(w: World): MediaStore {
  return {
    findPlayer: async (q) =>
      [...w.players.values()].find((p) => p.name.toLowerCase() === q.trim().toLowerCase()) ?? null,
    playerRow: async (id) => w.players.get(id) ?? null,
    playerFacts: async (id) => w.players.get(id)?.facts ?? null,
    lastNight: async () => w.night,
    nightPlayers: async () => w.nightPlayers,
    bigMoment: async () => w.bigMoment,
    awayPlayers: async () => w.away,
    contractEvents: async () => w.events,
    hasMarker: async (t) => w.markers.some((m) => m.target === t),
    recentMarkers: async (n) =>
      w.markers
        .map((m) => m.summary)
        .reverse()
        .slice(0, n),
    addMarker: async (target, summary) => void w.markers.push({ target, summary }),
    rosterNames: async () => [...w.players.values()].map((p) => p.name),
  }
}

/** A fake model: a short reporter question, a short answer, no follow-up. */
function fakeModel(): { call: ModelCall; n: () => number } {
  let n = 0
  const call: ModelCall = async (req) => {
    n++
    const reporter = req.system.includes('MEDIA SCENE RULES (REPORTER)')
    const line = req.user.includes('ONE follow-up')
      ? ''
      : reporter
        ? 'Any update you can share?'
        : 'Nothing more to add today.'
    return {
      json: { line },
      refused: false,
      model: 'test-model',
      usage: { input_tokens: 1, output_tokens: 1 },
    }
  }
  return { call, n: () => n }
}

interface Post {
  by: string
  channel: string
  text: string
}

function rig(w: World, over: Partial<MediaRuntimeDeps> = {}) {
  const posts: Post[] = []
  const threads: string[] = []
  const logs: string[] = []
  const model = fakeModel()
  let t = new Date('2026-12-07T12:00:00Z').getTime()
  const rt = createMediaRuntime({
    media: MEDIA,
    gmUserId: GM,
    store: storeOf(w),
    call: model.call,
    gate: async () => ({ ok: true }),
    record: async () => 0.01,
    post: (scene) =>
      postScene(
        {
          foOps: {
            send: async (bot, channel, msg: BotMessage) => {
              posts.push({ by: bot, channel, text: msg.content })
              return `m${String(posts.length)}`
            },
            thread: async (bot, channel, messageId) => {
              threads.push(`${bot}:${channel}:${messageId}`)
              return 'thread-1'
            },
          },
          reporters: {
            send: async (r, channel, msg) => {
              posts.push({ by: r, channel, text: msg.content })
              return `m${String(posts.length)}`
            },
            remember: () => undefined,
          },
          channelId: CH,
          sleep: async () => undefined,
        },
        scene,
      ),
    log: (m) => logs.push(m),
    now: () => new Date(t),
    ...over,
  })
  return {
    rt,
    posts,
    threads,
    logs,
    model,
    advance: (ms: number) => {
      t += ms
    },
    at: (iso: string) => {
      t = new Date(iso).getTime()
    },
  }
}

// ── manual ──────────────────────────────────────────────────────────────────

void test('/media: off, not the GM, Dot, a bad speaker or angle: a private note and no model call', async () => {
  const w = world()
  const off = rig(w, { media: { ...MEDIA, mode: 'off' } })
  assert.equal(await off.rt.onCommand(GM, { who: 'bunk', topic: 'x' }), MEDIA_OFF_TEXT)
  const r = rig(w)
  assert.equal(await r.rt.onCommand('999999999999999999', { who: 'bunk' }), MEDIA_GM_ONLY_TEXT)
  assert.equal(await r.rt.onCommand(GM, { who: 'dot' }), 'Dot does not take media questions.')
  assert.match(await r.rt.onCommand(GM, { who: 'gord' }), /^Pick who answers/)
  assert.match(await r.rt.onCommand(GM, { who: 'ray', angle: 'gossip' }), /^Pick an angle/)
  assert.match(await r.rt.onCommand(GM, { who: 'ray', reporter: 'voss' }), /no bot token/)
  assert.equal(r.model.n(), 0)
  assert.equal(r.posts.length, 0)
})

void test('/media reporter:halberd (retired) is refused; the automatic pick never chooses her, even as the only token', async () => {
  const all = Object.fromEntries(REPORTER_IDS.map((id) => [id, `T-${id}`]))
  const w = world()
  w.night = NIGHT
  const manual = rig(w, { media: { ...MEDIA, reporterTokens: all } })
  assert.equal(
    await manual.rt.onCommand(GM, { who: 'ray', reporter: 'halberd', topic: 'x' }),
    'That reporter is retired and does not ask questions.',
  )
  assert.equal(manual.model.n(), 0)
  assert.equal(manual.posts.length, 0)
  // Unpicked manual scenes and automatic nights, many seeds: she never posts.
  for (let i = 0; i < 40; i++) {
    const w2 = world()
    w2.night = { ...NIGHT, night: `2026-11-${String(i + 1).padStart(2, '0')}` }
    const r = rig(w2, { media: { ...MEDIA, reporterTokens: all } })
    r.at(new Date(w2.night.lastAt.getTime() + 4 * 3_600_000).toISOString())
    await r.rt.pass(ON)
    r.advance(1000 * 60 * 60)
    await r.rt.onCommand(GM, { who: 'bunk', topic: 'His return' })
    await r.rt.idle()
    assert.ok(!r.posts.some((p) => p.by === 'halberd'), `halberd posted (seed ${String(i)})`)
  }
  // Only her token set: nobody asks (no scene), nothing is posted.
  const only = rig(w, { media: { ...MEDIA, reporterTokens: { halberd: 'T-halberd' } } })
  only.at('2026-12-07T09:00:00Z')
  await only.rt.pass(ON)
  assert.equal(only.posts.length, 0)
  assert.equal(await only.rt.onCommand(GM, { who: 'bunk', topic: 'x' }), MEDIA_OFF_TEXT)
})

void test('/media for a "Leave me out" player, or Hal off a big moment: refused, nothing written', async () => {
  const w = world()
  const r = rig(w)
  assert.match(
    await r.rt.onCommand(GM, { who: 'bunk', player: 'Quiet Guy', angle: 'availability' }),
    /left out/,
  )
  assert.match(await r.rt.onCommand(GM, { who: 'hal', topic: 'x' }), /big moment/)
  assert.match(await r.rt.onCommand(GM, { who: 'sully' }), /name the player/)
  assert.match(await r.rt.onCommand(GM, { who: 'ray', player: 'Nobody' }), /No single player/)
  await r.rt.idle()
  assert.equal(r.model.n(), 0)
  assert.equal(r.posts.length, 0)
  assert.equal(w.markers.length, 0)
})

void test('/media Joey + Bunk + Barlow: the question in the channel, a thread by Bunk on it, the answer in the thread; a marker', async () => {
  const w = world()
  const r = rig(w)
  const reply = await r.rt.onCommand(GM, {
    who: 'bunk',
    reporter: 'barlow',
    player: 'joey flopfish',
    angle: 'availability',
    topic: 'His return from LTIR, and is he injury prone now?',
  })
  assert.equal(
    reply,
    'Scene started: Wade Barlow asks Bunk McAllister. It posts in the test channel in a minute or two.',
  )
  assert.equal(await r.rt.onCommand(GM, { who: 'ray' }), MEDIA_BUSY_TEXT)
  await r.rt.idle()
  assert.deepEqual(
    r.posts.map((p) => [p.by, p.channel]),
    [
      ['barlow', CH],
      ['bunk', 'thread-1'],
    ],
  )
  assert.deepEqual(r.threads, [`bunk:${CH}:m1`])
  assert.equal(w.markers.length, 1)
  assert.match(w.markers[0]?.target ?? '', /^manual:/)
  assert.ok(!(w.markers[0]?.summary ?? '').includes('Joey'), 'a marker names no player')
  assert.ok(r.logs.every((l) => !l.includes('Any update') && !l.includes('Nothing more')))
})

// ── automatic ───────────────────────────────────────────────────────────────

const NIGHT: MediaNight = {
  night: '2026-12-06',
  lastAt: new Date('2026-12-07T05:00:00Z'),
  games: 3,
  wins: 2,
  losses: 1,
  otl: 0,
  goalsFor: 11,
  goalsAgainst: 7,
}

void test('automatic: off, or talks_on OFF, or the night too fresh or too old: nothing', async () => {
  const w = world()
  w.night = NIGHT
  const off = rig(w, { media: { ...MEDIA, mode: 'off' } })
  off.at('2026-12-07T10:00:00Z')
  await off.rt.pass(ON)
  const r = rig(w)
  r.at('2026-12-07T10:00:00Z')
  await r.rt.pass({ ...ON, talksOn: false })
  r.at('2026-12-07T06:00:00Z') // one hour after the last game
  await r.rt.pass(ON)
  r.at('2026-12-08T06:00:00Z') // 25 hours after
  r.advance(MEDIA_CHECK_EVERY_MS)
  await r.rt.pass(ON)
  assert.equal(off.posts.length + r.posts.length, 0)
  assert.equal(w.markers.length, 0)
})

void test('automatic: one scene per night, three hours after the last game; never twice (marker)', async () => {
  const w = world()
  w.night = NIGHT
  const r = rig(w)
  r.at('2026-12-07T09:00:00Z')
  await r.rt.pass(ON)
  assert.equal(w.markers.length, 1)
  assert.equal(w.markers[0]?.target, 'night:2026-12-06')
  const n = r.posts.length
  assert.ok(n >= 2)
  r.advance(MEDIA_CHECK_EVERY_MS)
  await r.rt.pass(ON)
  r.advance(MEDIA_CHECK_EVERY_MS)
  await r.rt.pass(ON)
  assert.equal(r.posts.length, n)
  assert.equal(w.markers.length, 1)
})

void test('automatic: a Club Finals moment of the night is Hal', async () => {
  const w = world()
  w.night = NIGHT
  w.bigMoment = 'won a Club Finals round'
  const r = rig(w)
  r.at('2026-12-07T09:00:00Z')
  await r.rt.pass(ON)
  assert.ok(r.posts.some((p) => p.by === 'hal'))
  assert.match(w.markers[0]?.summary ?? '', /asks hal, angle big_moment/)
})

void test('automatic: an away member at "Leave me out" is never picked; the next angle is used', async () => {
  const w = world()
  w.night = NIGHT
  w.away = [7]
  w.nightPlayers = [7]
  for (let i = 0; i < 5; i++) {
    w.markers = []
    w.night = { ...NIGHT, night: `2026-12-0${String(i + 1)}` }
    const r = rig(w)
    r.at('2026-12-07T09:00:00Z')
    await r.rt.pass(ON)
    assert.match(w.markers[0]?.summary ?? '', /angle night/, 'only the night angle is left')
    assert.ok(r.posts.every((p) => !p.text.includes('Quiet Guy')))
  }
})

void test('automatic: never the angle of the last scene twice in a row', async () => {
  const w = world()
  w.night = NIGHT
  w.away = [5]
  w.nightPlayers = [5]
  w.markers = [
    {
      target: 'night:2026-12-05',
      summary: 'scene night: barlow asks bunk, angle availability, 2 posts',
    },
  ]
  const r = rig(w)
  r.at('2026-12-07T09:00:00Z')
  await r.rt.pass(ON)
  assert.doesNotMatch(w.markers[1]?.summary ?? '', /angle availability/)
})

void test('automatic: a contract event is a Ray scene; every player "Leave me out" spends the day with no post', async () => {
  const w = world()
  w.events = [{ playerId: 5, kind: 'signed', at: new Date('2026-12-07T10:00:00Z') }]
  const r = rig(w)
  r.at('2026-12-07T11:00:00Z')
  await r.rt.pass(ON)
  assert.equal(w.markers[0]?.target, 'contract:2026-12-07')
  assert.match(w.markers[0]?.summary ?? '', /asks ray, angle contract/)
  assert.ok(r.posts.some((p) => p.by === 'ray'))

  const w2 = world()
  w2.events = [{ playerId: 7, kind: 'signed', at: new Date('2026-12-07T10:00:00Z') }]
  const r2 = rig(w2)
  r2.at('2026-12-07T11:00:00Z')
  await r2.rt.pass(ON)
  assert.equal(r2.posts.length, 0)
  assert.equal(w2.markers[0]?.target, 'contract:2026-12-07')
  assert.equal(r2.model.n(), 0)
})

// ── the reporters' sender ───────────────────────────────────────────────────

void test("the reporters' sender: the media channel or a thread under it; any other target throws before a send", async () => {
  const sent: string[] = []
  const fetchImpl = (async (url: string) => {
    sent.push(url)
    return new Response(JSON.stringify({ id: 'msg-1' }), { status: 200 })
  }) as unknown as typeof fetch
  const s = createReporterSender({
    tokens: { barlow: 'T' },
    channelId: CH,
    parentOf: async (id) => (id === 'thread-ok' ? CH : '999'),
    fetchImpl,
  })
  const msg = { content: 'x', allowed_mentions: { parse: [] } }
  await s.send('barlow', CH, msg)
  await s.send('barlow', 'thread-ok', msg)
  await assert.rejects(s.send('barlow', 'elsewhere', msg), FoTargetError)
  await assert.rejects(s.send('mercer', CH, msg), /no token/)
  assert.equal(sent.length, 2)
})
