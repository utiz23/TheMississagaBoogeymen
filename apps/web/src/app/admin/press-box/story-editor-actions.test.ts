import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import type { LinkProposal } from '@eanhl/db/news'
import {
  STORY_EDITOR_NOTICE_TEXT,
  confirmDiscordLinkBox,
  storyEditorNoticeFromQuery,
  undoEditorItemBox,
  type StoryEditorActionDeps,
  type StoryEditorStateLike,
} from './memory/story-editor-box.ts'

const NOW = new Date('2026-12-23T05:00:00Z')
const ADMIN = { playerId: 2, name: 'Silky' }
const SNOWFLAKE = '123456789012345678'
const OTHER = '223456789012345678'

function form(fields: Record<string, string>): FormData {
  const f = new FormData()
  for (const [k, v] of Object.entries(fields)) f.set(k, v)
  return f
}

const proposal = (playerId: number, discordUserId: string): LinkProposal => ({
  playerId,
  discordUserId,
  discordName: `user${String(playerId)}`,
  at: '2026-12-22T04:00:00.000Z',
})

/** Fake deps that record every call; `admin: false` makes the admin check throw (a redirect). */
function fakes(
  opts: {
    admin?: boolean
    undoResult?: boolean
    lockFree?: boolean
    /** The player's Discord id now (null = not linked). */
    playerHas?: string | null
    /** The player who has the Discord id now (null = nobody). */
    userOwner?: number | null
  } = {},
) {
  const {
    admin = true,
    undoResult = true,
    lockFree = true,
    playerHas = null,
    userOwner = null,
  } = opts
  const calls: string[] = []
  const expired: { id: number; actor: string; now: Date }[] = []
  const links: { playerId: number; id: string | null }[] = []
  const saved: StoryEditorStateLike[] = []
  let state: StoryEditorStateLike = {
    cursorMessageId: '999',
    knownMemberIds: [2, 4],
    nightKey: '2026-12-22',
    nightSpendUsd: 0.12,
    linkProposals: [proposal(7, SNOWFLAKE), proposal(8, OTHER)],
  }
  const deps: StoryEditorActionDeps = {
    requireAdmin: () => {
      calls.push('requireAdmin')
      return admin ? Promise.resolve(ADMIN) : Promise.reject(new Error('NEXT_REDIRECT'))
    },
    now: () => NOW,
    expireMemoryEventWithAudit: (id, actor, now) => {
      calls.push('expireMemoryEventWithAudit')
      expired.push({ id, actor, now })
      return Promise.resolve(undoResult)
    },
    withEditorRunLock: async (fn) => {
      calls.push('withEditorRunLock')
      if (!lockFree) return { ran: false }
      return { ran: true, value: await fn() }
    },
    getEditorState: () => {
      calls.push('getEditorState')
      return Promise.resolve(state)
    },
    saveEditorState: (s) => {
      calls.push('saveEditorState')
      saved.push(s)
      state = s
      return Promise.resolve()
    },
    setPlayerDiscordUserId: (playerId, id) => {
      calls.push('setPlayerDiscordUserId')
      links.push({ playerId, id })
      return Promise.resolve()
    },
    getPlayerDiscordUserId: () => {
      calls.push('getPlayerDiscordUserId')
      return Promise.resolve(playerHas)
    },
    getPlayerForDiscordUser: () => {
      calls.push('getPlayerForDiscordUser')
      return Promise.resolve(userOwner === null ? null : { playerId: userOwner })
    },
    // The real dep is DISCORD_USER_ID_RE.test (the queries package can not load without a database).
    isDiscordUserId: (id) => /^[0-9]{17,20}$/.test(id),
  }
  return { deps, calls, expired, links, saved }
}

void test('undo calls requireAdmin first', async () => {
  const f = fakes()
  await undoEditorItemBox(form({ id: '41' }), f.deps)
  assert.equal(f.calls[0], 'requireAdmin')
  // A failed admin check changes nothing.
  const g = fakes({ admin: false })
  await assert.rejects(undoEditorItemBox(form({ id: '41' }), g.deps), /NEXT_REDIRECT/)
  assert.deepEqual(g.calls, ['requireAdmin'])
  assert.equal(g.expired.length, 0)
})

void test('undo expires the event', async () => {
  const f = fakes()
  assert.deepEqual(await undoEditorItemBox(form({ id: '41' }), f.deps), {
    ok: true,
    code: 'se_undone',
  })
  assert.deepEqual(f.expired, [{ id: 41, actor: 'Silky', now: NOW }])
  // Already undone, or not an editor item: the query writes nothing and says so.
  const g = fakes({ undoResult: false })
  assert.deepEqual(await undoEditorItemBox(form({ id: '41' }), g.deps), {
    ok: false,
    code: 'se_undo_gone',
  })
  // A bad id never reaches the query.
  const h = fakes()
  for (const bad of ['0', '-3', 'abc', '4.5', '012', '1; drop', '']) {
    assert.deepEqual(await undoEditorItemBox(form({ id: bad }), h.deps), {
      ok: false,
      code: 'bad_input',
    })
  }
  assert.deepEqual(await undoEditorItemBox(form({}), h.deps), { ok: false, code: 'bad_input' })
  assert.equal(h.expired.length, 0)
})

void test('confirm saves the link after requireAdmin', async () => {
  const f = fakes()
  const r = await confirmDiscordLinkBox(form({ playerId: '7', discordUserId: SNOWFLAKE }), f.deps)
  assert.deepEqual(r, { ok: true, code: 'se_linked' })
  assert.equal(f.calls[0], 'requireAdmin')
  assert.ok(f.calls.indexOf('setPlayerDiscordUserId') > 0)
  assert.deepEqual(f.links, [{ playerId: 7, id: SNOWFLAKE }])
  // The proposal is gone from the state; the rest of the state is kept as it was.
  assert.equal(f.saved.length, 1)
  assert.deepEqual(
    f.saved[0]!.linkProposals.map((p) => p.playerId),
    [8],
  )
  assert.equal(f.saved[0]!.cursorMessageId, '999')
  assert.deepEqual(f.saved[0]!.knownMemberIds, [2, 4])
  assert.equal(f.saved[0]!.nightSpendUsd, 0.12)
  // The state is read and saved under the editor's run lock (no run can overwrite it between).
  assert.deepEqual(f.calls, [
    'requireAdmin',
    'withEditorRunLock',
    'getEditorState',
    'getPlayerDiscordUserId',
    'getPlayerForDiscordUser',
    'setPlayerDiscordUserId',
    'saveEditorState',
  ])
})

void test('confirm: a proposal that is not in the state, a busy editor or bad fields write nothing', async () => {
  // Not proposed (or already confirmed): no link write.
  const f = fakes()
  assert.deepEqual(
    await confirmDiscordLinkBox(form({ playerId: '7', discordUserId: OTHER }), f.deps),
    { ok: false, code: 'se_link_gone' },
  )
  assert.equal(f.links.length, 0)
  assert.equal(f.saved.length, 0)
  // An editor run holds the lock: nothing changes, try again.
  const g = fakes({ lockFree: false })
  assert.deepEqual(
    await confirmDiscordLinkBox(form({ playerId: '7', discordUserId: SNOWFLAKE }), g.deps),
    { ok: false, code: 'se_busy' },
  )
  assert.equal(g.links.length, 0)
  assert.equal(g.saved.length, 0)
  // Bad fields never reach a query.
  const h = fakes()
  for (const bad of [
    { playerId: '0', discordUserId: SNOWFLAKE },
    { playerId: 'x', discordUserId: SNOWFLAKE },
    { playerId: '7', discordUserId: '12345' },
    { playerId: '7', discordUserId: `${SNOWFLAKE}a` },
    { playerId: '7' },
    { discordUserId: SNOWFLAKE },
  ]) {
    assert.deepEqual(await confirmDiscordLinkBox(form(bad), h.deps), {
      ok: false,
      code: 'bad_input',
    })
  }
  assert.deepEqual(
    h.calls.filter((c) => c !== 'requireAdmin'),
    [],
  )
})

void test('confirm: a player who already has a Discord id is never overwritten', async () => {
  const f = fakes({ playerHas: '323456789012345678' })
  assert.deepEqual(
    await confirmDiscordLinkBox(form({ playerId: '7', discordUserId: SNOWFLAKE }), f.deps),
    { ok: false, code: 'se_link_gone' },
  )
  assert.equal(f.links.length, 0)
  // The stale proposal is dropped; the other player's proposal stays.
  assert.equal(f.saved.length, 1)
  assert.deepEqual(
    f.saved[0]!.linkProposals.map((p) => p.playerId),
    [8],
  )
})

void test('confirm: a Discord user already linked to a player is never linked twice', async () => {
  const f = fakes({ userOwner: 12 })
  assert.deepEqual(
    await confirmDiscordLinkBox(form({ playerId: '7', discordUserId: SNOWFLAKE }), f.deps),
    { ok: false, code: 'se_link_gone' },
  )
  assert.equal(f.links.length, 0)
  assert.equal(f.saved.length, 1)
  assert.deepEqual(
    f.saved[0]!.linkProposals.map((p) => p.discordUserId),
    [OTHER],
  )
})

void test('a non-admin cannot confirm', async () => {
  const f = fakes({ admin: false })
  await assert.rejects(
    confirmDiscordLinkBox(form({ playerId: '7', discordUserId: SNOWFLAKE }), f.deps),
    /NEXT_REDIRECT/,
  )
  assert.deepEqual(f.calls, ['requireAdmin'])
  assert.equal(f.links.length, 0)
  assert.equal(f.saved.length, 0)
})

void test('structure: each box starts with the admin check; the server actions only call them', () => {
  const source = readFileSync(new URL('./memory/story-editor-box.ts', import.meta.url), 'utf8')
  const bodies = [...source.matchAll(/export async function (\w+)\([^)]*\)[^{]*\{\n([^\n]*)\n/g)]
  assert.deepEqual(
    bodies.map((m) => m[1]),
    ['undoEditorItemBox', 'confirmDiscordLinkBox'],
  )
  for (const m of bodies) assert.match(m[2]!, /await deps\.requireAdmin\(\)/, m[1])
  const actions = readFileSync(new URL('./story-editor-actions.ts', import.meta.url), 'utf8')
  assert.match(actions, /^'use server'/)
  assert.match(actions, /export async function undoEditorItemAction\(formData: FormData\)/)
  assert.match(actions, /export async function confirmDiscordLinkAction\(formData: FormData\)/)
  for (const fn of ['undoEditorItemBox', 'confirmDiscordLinkBox']) {
    assert.match(actions, new RegExp(`await ${fn}\\(`))
  }
  assert.match(actions, /revalidatePath\(/)
  // The Discord id rule is the exported one.
  assert.match(actions, /isDiscordUserId: \(id\) => DISCORD_USER_ID_RE\.test\(id\)/)
  assert.doesNotMatch(source, /17,20/)
})

void test('notice codes: fixed text only, unknown codes ignored', () => {
  for (const code of ['se_undone', 'se_undo_gone', 'se_linked', 'se_link_gone', 'se_busy']) {
    assert.equal(storyEditorNoticeFromQuery(code), code)
    assert.ok(STORY_EDITOR_NOTICE_TEXT[code]!.length > 3)
  }
  assert.equal(storyEditorNoticeFromQuery('<script>'), null)
  assert.equal(storyEditorNoticeFromQuery('constructor'), null)
  assert.equal(storyEditorNoticeFromQuery(undefined), null)
})
