import test from 'node:test'
import assert from 'node:assert/strict'
import type { DraftStatus, MemoryEventDraft, PressLevel, StoryDraft } from '@eanhl/db/news'
import type { ListDraftsArgs } from '@eanhl/db/queries'
import type { StoryMessage } from '../memory/editor/post-reporter.ts'
import type { EditorRosterEntry } from '../memory/editor/run.ts'
import { FO_BOT_IDS, foTokenVar, loadFoConfig, type FoBotId, type FoConfig } from './config.ts'
import type { FoDiscordOps } from './discord-ops.ts'
import {
  MEMBERS_TEXT,
  createFoRouter,
  routeFoCustomId,
  type FoDeps,
  type FoInteractionPort,
} from './gateway.ts'
import { SETTINGS_ALL_OFF, type FoServiceStore } from './store.ts'
import {
  STORY_EXPIRED_TEXT,
  STORY_EDITOR_OFF_TEXT,
  STORY_TRIAL_TEXT,
  STORY_GM_ONLY_TEXT,
  foStoryDraftPass,
  onFoStoryButton,
  restDmOperator,
  storyButtonHandler,
  storyButtonId,
  storyDmText,
} from './story-drafts.ts'

const GM = '444444444444444444'
const OTHER = '666666666666666666'
// 21:00 Edmonton on 2026-12-22: night 2026-12-22, it ends 2026-12-23 06:00 Edmonton (13:00Z).
const NOW = new Date('2026-12-23T04:00:00Z')
const AFTER_NIGHT = new Date('2026-12-23T13:00:01Z')

function draft(p: Partial<StoryDraft> = {}): StoryDraft {
  return {
    id: 7,
    night: '2026-12-22',
    origin: 'tap',
    status: 'waiting',
    author: { kind: 'fo', id: 'ray' },
    body: 'Stick is suspended one more game. The front office has spoken.',
    replyToMessageId: null,
    groupKey: null,
    factToSave: null,
    why: 'Stick played 6 games while suspended',
    dmMessageId: null,
    postedMessageId: null,
    createdAt: new Date('2026-12-23T03:00:00Z'),
    ...p,
  }
}

/** The roster: Stick (5) plays; Beev (9) is on "Leave me out". */
const ROSTER: EditorRosterEntry[] = [
  { playerId: 5, name: 'Stick', gamertag: 'StickHandler', nicknames: [], pressLevel: 'full' },
  {
    playerId: 9,
    name: 'Beev',
    gamertag: 'BeevTheBear',
    nicknames: ['the bear'],
    pressLevel: 'out',
  },
]
const LEVELS = new Map<number, PressLevel>([
  [5, 'full'],
  [9, 'out'],
])

const FACT: MemoryEventDraft = {
  dedupeKey: 'story_fact:stick:suspended:2026-12-22b',
  kind: 'story_fact',
  source: 'chel_chat',
  trust: 'fact',
  occurredAt: new Date('2026-12-23T03:00:00Z'),
  night: '2026-12-22',
  matchId: null,
  gameTitleId: null,
  subjectPlayerIds: [5],
  subjectClub: false,
  subjectReporter: null,
  summary: 'Stick is suspended one more game',
  data: { status: 'suspended' },
  importance: 4,
  expiresAt: null,
}

/** The draft table in memory, with the same compare-and-set as `setDraftStatus`. */
function fakeDrafts(rows: StoryDraft[]) {
  const byId = new Map(rows.map((r) => [r.id, { ...r }]))
  /** Writes that throw once each (a lost connection), by the target status of the move. */
  const failNext: DraftStatus[] = []
  return {
    byId,
    failNext,
    getDraft: async (id: number): Promise<StoryDraft | null> => {
      await Promise.resolve()
      const d = byId.get(id)
      return d === undefined ? null : { ...d }
    },
    listDrafts: async (a: ListDraftsArgs): Promise<StoryDraft[]> => {
      await Promise.resolve()
      return [...byId.values()]
        .filter(
          (d) =>
            a.statuses.includes(d.status) &&
            (a.authorKind === undefined || d.author.kind === a.authorKind),
        )
        .map((d) => ({ ...d }))
    },
    setDraftStatus: async (
      id: number,
      from: DraftStatus[],
      to: DraftStatus,
      extra: { dmMessageId?: string; postedMessageId?: string } = {},
    ): Promise<boolean> => {
      await Promise.resolve()
      const fail = failNext.indexOf(to)
      if (fail >= 0 && from.includes(to)) {
        failNext.splice(fail, 1)
        throw new Error('connection lost')
      }
      const d = byId.get(id)
      if (d === undefined || !from.includes(d.status)) return false
      d.status = to
      if (extra.dmMessageId !== undefined) d.dmMessageId = extra.dmMessageId
      if (extra.postedMessageId !== undefined) d.postedMessageId = extra.postedMessageId
      return true
    },
  }
}

function rig(rows: StoryDraft[], now = NOW) {
  const store = fakeDrafts(rows)
  const posts: { bot: FoBotId; body: StoryMessage }[] = []
  const dms: { content: string; components: unknown[] }[] = []
  const facts: MemoryEventDraft[] = []
  const logs: string[] = []
  const sleeps: number[] = []
  const deps = {
    foLive: true,
    listDrafts: store.listDrafts,
    setDraftStatus: store.setDraftStatus,
    loadPressLevels: () => Promise.resolve(new Map(LEVELS)),
    roster: () => Promise.resolve(ROSTER),
    sleep: (ms: number) => {
      sleeps.push(ms)
      return Promise.resolve()
    },
    postAs: async (bot: FoBotId, body: StoryMessage): Promise<string> => {
      await Promise.resolve()
      posts.push({ bot, body })
      return `80000000000000000${String(posts.length)}`
    },
    dmOperator: async (content: string, components: unknown[]): Promise<string> => {
      await Promise.resolve()
      dms.push({ content, components })
      return `70000000000000000${String(dms.length)}`
    },
    saveFact: async (e: MemoryEventDraft): Promise<void> => {
      await Promise.resolve()
      facts.push(e)
    },
    now: () => now,
    log: (m: string) => {
      logs.push(m)
    },
  }
  return { store, posts, dms, facts, logs, sleeps, deps }
}

/** The button deps with the reply captured. */
function buttonRig(rows: StoryDraft[]) {
  const store = fakeDrafts(rows)
  const replies: string[] = []
  const deps = {
    mode: 'on' as const,
    foLive: true,
    getDraft: store.getDraft,
    setDraftStatus: store.setDraftStatus,
    reply: async (text: string): Promise<void> => {
      await Promise.resolve()
      replies.push(text)
    },
  }
  return { store, replies, deps }
}

void test('a waiting draft gets one DM, never two', async () => {
  const r = rig([draft({ id: 7 }), draft({ id: 8, author: { kind: 'reporter', id: 'barlow' } })])
  assert.equal(await foStoryDraftPass(r.deps), 2)
  assert.equal(await foStoryDraftPass(r.deps), 0)
  assert.equal(r.dms.length, 2)
  const first = r.dms[0]
  assert.ok(first !== undefined)
  assert.ok(first.content.includes(draft().body))
  assert.ok(first.content.includes(draft().why))
  assert.ok(first.content.includes('Expires at 06:00'))
  assert.deepEqual(first.components, [
    {
      type: 1,
      components: [
        { type: 2, style: 3, label: 'Post', custom_id: 'fo:story:post:7' },
        { type: 2, style: 2, label: 'Skip', custom_id: 'fo:story:skip:7' },
      ],
    },
  ])
  assert.equal(r.store.byId.get(7)?.dmMessageId, '700000000000000001')
  assert.equal(r.store.byId.get(7)?.status, 'waiting')
  assert.equal(r.store.byId.get(8)?.dmMessageId, '700000000000000002')
  // Nothing was posted: a waiting draft waits for the click.
  assert.equal(r.posts.length, 0)
})

void test('a failed DM is never sent again', async () => {
  const r = rig([draft({ id: 7 })])
  const failing = { ...r.deps, dmOperator: () => Promise.reject(new Error('Discord bot HTTP 403')) }
  assert.equal(await foStoryDraftPass(failing), 0)
  assert.ok(r.logs.some((l) => l.includes('draft 7') && l.includes('HTTP 403')))
  assert.equal(await foStoryDraftPass(r.deps), 0)
  assert.equal(r.dms.length, 0)
  assert.equal(r.store.byId.get(7)?.status, 'waiting')
})

void test('an expired waiting draft gets no DM', async () => {
  const r = rig([draft({ id: 7 })], AFTER_NIGHT)
  assert.equal(await foStoryDraftPass(r.deps), 0)
  assert.equal(r.dms.length, 0)
  assert.equal(r.store.byId.get(7)?.status, 'expired')
})

void test('the DM text: who, the body, its why and the end', () => {
  const text = storyDmText(draft({ author: { kind: 'reporter', id: 'barlow' } }))
  assert.ok(text.includes('Wade Barlow'))
  assert.ok(text.includes('Why: Stick played 6 games while suspended'))
  assert.ok(text.endsWith('Expires at 06:00.'))
  // A long draft is cut to Discord's 2000 characters; the end line stays.
  const long = storyDmText(draft({ body: 'x'.repeat(2000), why: 'y'.repeat(300) }))
  assert.ok([...long].length <= 2000)
  assert.ok(long.endsWith('Expires at 06:00.'))
})

void test('front-office drafts post as their bot', async () => {
  const r = rig([
    draft({ id: 1, status: 'queued', origin: 'auto', author: { kind: 'fo', id: 'ray' } }),
    draft({ id: 2, status: 'approved', author: { kind: 'fo', id: 'bunk' }, factToSave: FACT }),
    draft({ id: 3, status: 'queued', author: { kind: 'reporter', id: 'barlow' } }),
    draft({ id: 4, status: 'logged', author: { kind: 'fo', id: 'hal' } }),
  ])
  assert.equal(await foStoryDraftPass(r.deps), 2)
  assert.deepEqual(
    r.posts.map((p) => p.bot),
    ['ray', 'bunk'],
  )
  assert.deepEqual(r.posts[0]?.body.allowed_mentions, { parse: [] })
  assert.deepEqual(r.facts, [FACT])
  assert.equal(r.store.byId.get(1)?.status, 'posted')
  assert.equal(r.store.byId.get(2)?.postedMessageId, '800000000000000002')
  // The reporter draft is the news service's; the logged one is never picked.
  assert.equal(r.store.byId.get(3)?.status, 'queued')
  assert.equal(r.store.byId.get(4)?.status, 'logged')
})

void test('Post by someone else is refused', async () => {
  const b = buttonRig([draft({ id: 7 })])
  await onFoStoryButton(b.deps, 'post', 7, OTHER, GM, NOW)
  await onFoStoryButton(b.deps, 'skip', 7, OTHER, GM, NOW)
  assert.deepEqual(b.replies, [STORY_GM_ONLY_TEXT, STORY_GM_ONLY_TEXT])
  assert.equal(STORY_GM_ONLY_TEXT, 'GM only.')
  assert.equal(b.store.byId.get(7)?.status, 'waiting')
})

void test('Post approves a waiting draft', async () => {
  const b = buttonRig([draft({ id: 7 })])
  await onFoStoryButton(b.deps, 'post', 7, GM, GM, NOW)
  assert.equal(b.store.byId.get(7)?.status, 'approved')
  assert.match(b.replies[0] ?? '', /Approved/)
  // A second click finds it approved: no change.
  await onFoStoryButton(b.deps, 'post', 7, GM, GM, NOW)
  assert.equal(b.store.byId.get(7)?.status, 'approved')
  assert.match(b.replies[1] ?? '', /already/)
})

void test('Post after expiry says expired', async () => {
  const b = buttonRig([draft({ id: 7 })])
  await onFoStoryButton(b.deps, 'post', 7, GM, GM, AFTER_NIGHT)
  assert.deepEqual(b.replies, [STORY_EXPIRED_TEXT])
  assert.match(STORY_EXPIRED_TEXT, /expired/)
  assert.equal(b.store.byId.get(7)?.status, 'expired')
})

void test('Skip marks skipped', async () => {
  const b = buttonRig([draft({ id: 7 })])
  await onFoStoryButton(b.deps, 'skip', 7, GM, GM, NOW)
  assert.equal(b.store.byId.get(7)?.status, 'skipped')
  assert.match(b.replies[0] ?? '', /Skipped/)
  // Post after Skip changes nothing.
  await onFoStoryButton(b.deps, 'post', 7, GM, GM, NOW)
  assert.equal(b.store.byId.get(7)?.status, 'skipped')
})

void test('the story buttons route, also from a DM', async () => {
  assert.equal(storyButtonId('post', 12), 'fo:story:post:12')
  assert.deepEqual(routeFoCustomId('fo:story:post:12'), {
    kind: 'story',
    action: 'post',
    draftId: 12,
  })
  assert.deepEqual(routeFoCustomId('fo:story:skip:3'), {
    kind: 'story',
    action: 'skip',
    draftId: 3,
  })
  for (const id of ['fo:story:post', 'fo:story:send:1', 'fo:story:post:0', 'fo:story:post:1:2']) {
    assert.equal(routeFoCustomId(id), null, id)
  }

  // The router: a DM has no guild and talks may be OFF; the handler checks the GM itself.
  const env: Record<string, string | undefined> = {
    ...Object.fromEntries(FO_BOT_IDS.map((id) => [foTokenVar(id), `SECRET-${id}`])),
    FO_GUILD_ID: '111111111111111111',
    FO_TEST_CHANNEL_ID: '222222222222222222',
    FO_LIVE_CHANNEL_ID: '333333333333333333',
    FO_GM_USER_ID: GM,
    FO_CHEL_ROLE_ID: '555555555555555555',
    DISCORD_INTERNAL_TOKEN: 'x'.repeat(32),
    WEB_INTERNAL_URL: 'http://web:3000',
    ANTHROPIC_API_KEY: 'sk-ant-SECRET',
    FO_MODE: 'live',
  }
  const loaded = loadFoConfig(env)
  assert.ok(loaded.ok)
  const config: FoConfig = loaded.config
  const deps: FoDeps = {
    store: { getSettings: () => Promise.resolve(SETTINGS_ALL_OFF) } as unknown as FoServiceStore,
    ops: {} as FoDiscordOps,
    log: () => undefined,
    now: () => NOW,
  }
  const b = buttonRig([draft({ id: 7 })])
  const handler = storyButtonHandler({
    mode: 'on',
    foLive: true,
    getDraft: b.store.getDraft,
    setDraftStatus: b.store.setDraftStatus,
  })
  const route = createFoRouter({ deps, config, handlers: { ...noHandlers(), onStory: handler } })
  const edits: string[] = []
  const port: FoInteractionPort = {
    deferReply: () => Promise.resolve(),
    editReply: (body) => {
      edits.push(body.content)
      return Promise.resolve()
    },
    followUp: () => Promise.resolve(),
  }
  const dm = { type: 'button' as const, guildId: null, roleIds: [] }
  await route({ ...dm, customId: 'fo:story:post:7', userId: OTHER }, port)
  assert.deepEqual(edits, [STORY_GM_ONLY_TEXT])
  assert.equal(b.store.byId.get(7)?.status, 'waiting')
  await route({ ...dm, customId: 'fo:story:post:7', userId: GM }, port)
  assert.equal(b.store.byId.get(7)?.status, 'approved')
  // Any other button from a DM is still refused.
  await route({ ...dm, customId: 'fo:menu:open', userId: GM }, port)
  assert.equal(edits.at(-1), MEMBERS_TEXT)
})

function noHandlers() {
  const no = () => Promise.resolve({ text: 'no' })
  return { onMenu: no, onAccept: no, onNotYet: no }
}

void test('the DM to the operator: open the channel, then one message with buttons', async () => {
  const calls: { url: string; body: unknown }[] = []
  const fakeFetch = (async (url: string, init: { body: string | null }) => {
    await Promise.resolve()
    calls.push({ url, body: init.body === null ? null : JSON.parse(init.body) })
    const id = url.endsWith('/users/@me/channels') ? '600000000000000001' : '600000000000000002'
    return new Response(JSON.stringify({ id }), { status: 200 })
  }) as unknown as typeof fetch
  const dm = restDmOperator('TOKEN', GM, fakeFetch)
  const components = [{ type: 1, components: [] }]
  assert.equal(await dm('hello', components), '600000000000000002')
  assert.deepEqual(calls, [
    { url: 'https://discord.com/api/v10/users/@me/channels', body: { recipient_id: GM } },
    {
      url: 'https://discord.com/api/v10/channels/600000000000000001/messages',
      body: { content: 'hello', allowed_mentions: { parse: [] }, components },
    },
  ])
})

void test('the DM id write is retried', async () => {
  const r = rig([draft({ id: 7 })])
  // The first waiting → waiting (the DM id) write throws; the second works.
  r.store.failNext.push('waiting')
  assert.equal(await foStoryDraftPass(r.deps), 1)
  assert.equal(r.store.byId.get(7)?.dmMessageId, '700000000000000001')
  assert.equal(r.sleeps.length, 1)
  // The next pass finds the id: no second DM.
  assert.equal(await foStoryDraftPass(r.deps), 0)
  assert.equal(r.dms.length, 1)
})

void test('a left-out player gets no DM and no post', async () => {
  const r = rig([
    draft({ id: 1, body: 'Beev is done with this club.' }),
    draft({ id: 2, factToSave: { ...FACT, subjectPlayerIds: [9] } }),
    draft({ id: 3, status: 'queued', origin: 'auto', body: 'the bear sits. Ray' }),
    draft({ id: 4 }),
  ])
  assert.equal(await foStoryDraftPass(r.deps), 1)
  assert.equal(r.posts.length, 0)
  assert.equal(r.dms.length, 1)
  assert.ok(r.dms[0]?.components.length === 1)
  for (const id of [1, 2, 3]) assert.equal(r.store.byId.get(id)?.status, 'skipped')
  assert.equal(r.store.byId.get(4)?.dmMessageId, '700000000000000001')
  assert.equal(r.logs.filter((l) => l.startsWith('[story] skipped: left out')).length, 3)
})

void test('a failed press-level read sends no DM and no post', async () => {
  const r = rig([draft({ id: 7 }), draft({ id: 8, status: 'queued', origin: 'auto' })])
  const failing = { ...r.deps, roster: () => Promise.reject(new Error('db down')) }
  assert.equal(await foStoryDraftPass(failing), 0)
  assert.equal(r.dms.length, 0)
  assert.equal(r.posts.length, 0)
  assert.equal(r.store.byId.get(7)?.dmMessageId, null)
  assert.equal(r.store.byId.get(8)?.status, 'queued')
  assert.ok(r.logs.some((l) => l.includes('db down')))
})

void test('an expired click on a swept draft says expired', async () => {
  // The editor run already moved it to expired (its night ended).
  const b = buttonRig([draft({ id: 7, status: 'expired' })])
  await onFoStoryButton(b.deps, 'post', 7, GM, GM, NOW)
  await onFoStoryButton(b.deps, 'skip', 7, GM, GM, NOW)
  assert.deepEqual(b.replies, [STORY_EXPIRED_TEXT, STORY_EXPIRED_TEXT])
  assert.equal(b.store.byId.get(7)?.status, 'expired')
})

void test('cook drafts get no DM', async () => {
  // The GM gets those in the private /gm cook reply.
  const r = rig([draft({ id: 7, origin: 'cook' }), draft({ id: 8, origin: 'tap' })])
  assert.equal(await foStoryDraftPass(r.deps), 1)
  assert.equal(r.dms.length, 1)
  assert.ok(r.dms[0]?.content.includes('Story draft 8'))
  assert.equal(r.store.byId.get(7)?.dmMessageId, null)
  assert.equal(r.store.byId.get(7)?.status, 'waiting')
})

void test('no draft to send, no press-level read', async () => {
  const r = rig([
    draft({ id: 7, dmMessageId: '700000000000000009' }),
    draft({ id: 8, status: 'posted' }),
  ])
  let reads = 0
  const counted = {
    ...r.deps,
    loadPressLevels: () => {
      reads++
      return Promise.resolve(new Map(LEVELS))
    },
  }
  assert.equal(await foStoryDraftPass(counted), 0)
  assert.equal(reads, 0)
})

void test('a click changes nothing when the story editor is off or in log mode', async () => {
  for (const mode of ['off', 'log'] as const) {
    const b = buttonRig([draft({ id: 7 })])
    await onFoStoryButton({ ...b.deps, mode }, 'post', 7, GM, GM, NOW)
    await onFoStoryButton({ ...b.deps, mode }, 'skip', 7, GM, GM, NOW)
    assert.deepEqual(b.replies, [STORY_EDITOR_OFF_TEXT, STORY_EDITOR_OFF_TEXT])
    assert.equal(b.store.byId.get(7)?.status, 'waiting')
  }
})

void test('a trial front office posts no story draft and saves no fact', async () => {
  const r = rig([
    draft({ id: 1, status: 'queued', origin: 'auto', factToSave: FACT }),
    draft({ id: 2, status: 'approved' }),
    draft({ id: 3 }),
  ])
  assert.equal(await foStoryDraftPass({ ...r.deps, foLive: false }), 1)
  assert.equal(r.posts.length, 0)
  assert.deepEqual(r.facts, [])
  assert.equal(r.store.byId.get(1)?.status, 'queued')
  assert.equal(r.store.byId.get(2)?.status, 'approved')
})

void test('a trial front office does not approve its own draft; a reporter draft still works', async () => {
  const b = buttonRig([
    draft({ id: 7 }),
    draft({ id: 8, author: { kind: 'reporter', id: 'barlow' } }),
  ])
  await onFoStoryButton({ ...b.deps, foLive: false }, 'post', 7, GM, GM, NOW)
  await onFoStoryButton({ ...b.deps, foLive: false }, 'post', 8, GM, GM, NOW)
  assert.equal(b.replies[0], STORY_TRIAL_TEXT)
  assert.equal(b.store.byId.get(7)?.status, 'waiting')
  assert.equal(b.store.byId.get(8)?.status, 'approved')
})
