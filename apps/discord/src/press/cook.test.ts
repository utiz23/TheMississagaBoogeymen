import test from 'node:test'
import assert from 'node:assert/strict'
import type { StoryDraft } from '@eanhl/db/news'
import type { EditorDeps } from '../memory/editor/run.ts'
import { FakeStore, NIGHT, NOW, beat, deps, item, model, sid } from '../memory/editor/run-fakes.ts'
import {
  COOK_TEXT,
  cookButtonHandler,
  cookButtonId,
  gmCookHandler,
  onCookButton,
  onGmCook,
  routeCookId,
  type CookDeps,
} from './cook.ts'
import { GM, USER_A, config } from './test-fakes.ts'

/**
 * `/gm cook` (spec 5.6): the GM runs the story editor now and gets up to 3 beats as private drafts
 * with Post and Skip. The run is the real `runStoryEditor` over the fake store, Discord and model
 * of the run tests (no database, no Discord, no network).
 */

const LIVE = config('live')

/** Three cook beats: two reporter posts and a reply. */
const THREE = {
  items: [item()],
  beats: [
    beat({ aboutSource: '', why: 'Gord on the suspension' }),
    beat({ authorId: 'barlow', aboutSource: '', replyTo: sid(2), why: 'answer Beev' }),
    beat({ authorId: 'voss', aboutSource: '', why: 'Voss on the room' }),
  ],
}

function rig(
  opts: { mode?: 'off' | 'log' | 'on'; answer?: unknown; editor?: 'none' | 'throw' } = {},
) {
  const mode = opts.mode ?? 'on'
  const store = new FakeStore()
  const m = model([opts.answer ?? THREE])
  const editorDeps: EditorDeps = deps({ store, call: m.call, mode })
  const logs: string[] = []
  let built = 0
  const cook: CookDeps = {
    mode,
    editor: () => {
      built++
      if (opts.editor === 'throw') return Promise.reject(new Error('db import failed'))
      return Promise.resolve(opts.editor === 'none' ? null : editorDeps)
    },
    getDraft: (id) => Promise.resolve(store.drafts.find((d) => d.id === id) ?? null),
    setDraftStatus: (id, from, to) => store.setDraftStatus(id, from, to),
    now: () => NOW,
    log: (l) => logs.push(l),
  }
  return { store, m, cook, logs, built: () => built }
}

interface Button {
  type: number
  style: number
  label: string
  custom_id: string
  disabled?: boolean
}
const buttonsOf = (components: unknown[]): Button[] =>
  (components as { components: Button[] }[]).flatMap((row) => row.components)

const draft = (over: Partial<StoryDraft>): StoryDraft => ({
  id: 900,
  night: NIGHT,
  origin: 'cook',
  status: 'waiting',
  author: { kind: 'reporter', id: 'pettibone' },
  body: 'Gord has notes.',
  replyToMessageId: null,
  groupKey: null,
  factToSave: null,
  why: 'a test draft',
  dmMessageId: null,
  postedMessageId: null,
  createdAt: NOW,
  ...over,
})

void test('cook: not the GM', async () => {
  const r = rig()
  const out = await onGmCook(r.cook, LIVE, USER_A, null)
  assert.equal(out.content, COOK_TEXT.gmOnly)
  assert.deepEqual(out.components, [])
  assert.equal(r.built(), 0, 'no editor is built')
  assert.equal(r.m.reqs.length, 0, 'no model call')
  assert.equal(r.store.drafts.length, 0)
})

void test('cook: three drafts with buttons', async () => {
  const r = rig()
  const out = await onGmCook(r.cook, LIVE, GM, null)
  const cooked = r.store.drafts.filter((d) => d.origin === 'cook')
  assert.equal(cooked.length, 3)
  assert.ok(cooked.every((d) => d.status === 'waiting'))
  // one line per draft: the author, the text and the why
  for (const name of ['Gord Pettibone', 'Wade Barlow', 'Talia Voss']) {
    assert.match(out.content, new RegExp(name))
  }
  for (const d of cooked) {
    assert.ok(out.content.includes(d.body), 'the text is shown')
    assert.ok(out.content.includes(d.why), 'the why is shown')
  }
  assert.match(out.content, /a reply in #chel/)
  assert.ok(out.content.length <= 2000)
  // a Post and a Skip for each draft, nothing else
  const ids = buttonsOf(out.components).map((b) => b.custom_id)
  assert.deepEqual(
    ids,
    cooked.flatMap((d) => [cookButtonId('post', d.id), cookButtonId('skip', d.id)]),
  )
  assert.ok(buttonsOf(out.components).every((b) => b.disabled !== true))
})

void test('cook: direction reaches the model', async () => {
  const r = rig()
  await onGmCook(r.cook, LIVE, GM, '  make Gord go after Stick  ')
  assert.ok(r.m.reqs.length > 0)
  assert.ok(r.m.reqs.some((q) => q.user.includes('make Gord go after Stick')))
})

void test('cook: a direction longer than 300 characters is cut to 300', async () => {
  const r = rig()
  await onGmCook(r.cook, LIVE, GM, `steer ${'x'.repeat(400)}`)
  const sent = r.m.reqs.map((q) => q.user).find((u) => u.includes('steer '))
  assert.ok(sent !== undefined)
  assert.ok(sent.includes(`steer ${'x'.repeat(294)}`))
  assert.ok(!sent.includes(`steer ${'x'.repeat(295)}`))
})

void test('cook: Post approves, Skip skips', async () => {
  const r = rig()
  await onGmCook(r.cook, LIVE, GM, null)
  const [a, b] = r.store.drafts.filter((d) => d.origin === 'cook')
  assert.ok(a !== undefined && b !== undefined)
  assert.equal(await onCookButton(r.cook, 'post', a.id, GM, LIVE), COOK_TEXT.approved)
  assert.equal(a.status, 'approved')
  assert.equal(await onCookButton(r.cook, 'skip', b.id, GM, LIVE), COOK_TEXT.skipped)
  assert.equal(b.status, 'skipped')
  // a second click finds it handled and changes nothing
  assert.match(await onCookButton(r.cook, 'skip', a.id, GM, LIVE), /already handled/)
  assert.equal(a.status, 'approved')
})

void test('cook: a click by someone else is GM only and changes nothing', async () => {
  const r = rig()
  r.store.drafts.push(draft({ id: 900 }))
  assert.equal(await onCookButton(r.cook, 'post', 900, USER_A, LIVE), COOK_TEXT.gmOnly)
  assert.equal(r.store.drafts[0]?.status, 'waiting')
})

void test('cook: an expired, handled or unknown draft says so', async () => {
  const r = rig()
  // night 12-19 ended at 06:00 on 12-20; NOW is the evening of 12-21
  r.store.drafts.push(draft({ id: 901, night: '2026-12-19' }))
  r.store.drafts.push(draft({ id: 902, status: 'expired' }))
  r.store.drafts.push(draft({ id: 903, status: 'posted' }))
  r.store.drafts.push(draft({ id: 904, origin: 'auto' }))
  assert.equal(await onCookButton(r.cook, 'post', 901, GM, LIVE), COOK_TEXT.expired)
  assert.equal(r.store.drafts.find((d) => d.id === 901)?.status, 'expired')
  assert.equal(await onCookButton(r.cook, 'post', 902, GM, LIVE), COOK_TEXT.expired)
  assert.match(await onCookButton(r.cook, 'post', 903, GM, LIVE), /already handled/)
  assert.equal(await onCookButton(r.cook, 'post', 904, GM, LIVE), COOK_TEXT.gone)
  assert.equal(r.store.drafts.find((d) => d.id === 904)?.status, 'waiting')
  assert.equal(await onCookButton(r.cook, 'post', 999, GM, LIVE), COOK_TEXT.gone)
})

void test('cook: off mode answers off', async () => {
  const r = rig({ mode: 'off' })
  const out = await onGmCook(r.cook, LIVE, GM, 'anything')
  assert.equal(out.content, COOK_TEXT.off)
  assert.deepEqual(out.components, [])
  assert.equal(r.built(), 0)
  assert.equal(r.m.reqs.length, 0)
  // a button of an earlier cook does nothing either
  r.store.drafts.push(draft({ id: 905 }))
  assert.equal(await onCookButton(r.cook, 'post', 905, GM, LIVE), COOK_TEXT.off)
  assert.equal(r.store.drafts.find((d) => d.id === 905)?.status, 'waiting')
})

void test('cook: log mode runs, saves, and says nothing will post (no buttons)', async () => {
  const r = rig({ mode: 'log' })
  const out = await onGmCook(r.cook, LIVE, GM, null)
  assert.ok(
    r.store.events.some((e) => e.kind === 'story_fact'),
    'the items are saved',
  )
  const cooked = r.store.drafts.filter((d) => d.origin === 'cook')
  assert.equal(cooked.length, 3)
  assert.ok(cooked.every((d) => d.status === 'logged'))
  assert.match(out.content, /log mode: nothing will post/)
  for (const d of cooked) assert.ok(out.content.includes(d.body))
  assert.deepEqual(out.components, [])
})

void test('cook: trial mode does not run (the editor reads #chel)', async () => {
  const r = rig()
  const out = await onGmCook(r.cook, config('trial'), GM, null)
  assert.equal(out.content, COOK_TEXT.trial)
  assert.equal(r.built(), 0)
  assert.equal(r.m.reqs.length, 0)
})

void test('cook: no Barlow token, or a setup failure, is a short reply', async () => {
  const none = rig({ editor: 'none' })
  assert.equal((await onGmCook(none.cook, LIVE, GM, null)).content, COOK_TEXT.noReader)
  const broken = rig({ editor: 'throw' })
  const out = await onGmCook(broken.cook, LIVE, GM, null)
  assert.equal(out.content, COOK_TEXT.failed)
  assert.deepEqual(out.components, [])
  assert.ok(
    broken.logs.some((l) => l.startsWith('[press] cook:') && l.includes('db import failed')),
  )
})

void test('cook: a run that drafts nothing says why', async () => {
  const r = rig({ answer: { items: [], beats: [] } })
  const out = await onGmCook(r.cook, LIVE, GM, null)
  assert.match(out.content, /^No drafts/)
  assert.deepEqual(out.components, [])
  // another run holds the lock
  const busy = rig()
  busy.store.lockHeld = true
  assert.match((await onGmCook(busy.cook, LIVE, GM, null)).content, /busy/)
})

void test('cook: only this run’s cook drafts are listed', async () => {
  const r = rig()
  r.store.drafts.push(draft({ id: 950, body: 'an older cook draft' }))
  const out = await onGmCook(r.cook, LIVE, GM, null)
  assert.ok(!out.content.includes('an older cook draft'))
  assert.ok(!buttonsOf(out.components).some((b) => b.custom_id.endsWith(':950')))
})

void test('cook: button ids round-trip, anything else is null', () => {
  assert.equal(cookButtonId('post', 12), 'press:cook:post:12')
  assert.deepEqual(routeCookId('press:cook:post:12'), { action: 'post', id: 12 })
  assert.deepEqual(routeCookId('press:cook:skip:7'), { action: 'skip', id: 7 })
  for (const id of [
    'press:cook:post',
    'press:cook:post:0',
    'press:cook:post:x',
    'press:cook:send:1',
    'press:cook:post:1:2',
    'fo:story:post:1',
  ]) {
    assert.equal(routeCookId(id), null, id)
  }
})

void test('cook: the router handlers without the editor say it is not set up (GM) or GM only', async () => {
  assert.deepEqual(await gmCookHandler(undefined, LIVE, GM, null), {
    kind: 'ephemeral',
    text: COOK_TEXT.notWired,
  })
  assert.deepEqual(await gmCookHandler(undefined, LIVE, USER_A, null), {
    kind: 'ephemeral',
    text: COOK_TEXT.gmOnly,
  })
  assert.deepEqual(await cookButtonHandler(undefined, LIVE, 'post', 5, GM), {
    kind: 'ephemeral',
    text: COOK_TEXT.notWired,
  })
  // with the editor: the reply carries the buttons
  const r = rig()
  const out = await gmCookHandler(r.cook, LIVE, GM, null)
  assert.equal(out.kind, 'ephemeral')
  assert.equal(out.components?.length, 3)
})
