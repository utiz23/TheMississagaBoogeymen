import test from 'node:test'
import assert from 'node:assert/strict'
import type { LinkProposal, MemoryEvent, StoryDraft } from '@eanhl/db/news'
import {
  STORY_EDITOR_MISSING_TEXT,
  STORY_EDITOR_READ_FAILED_TEXT,
  STORY_EDITOR_NIGHTS,
  loadStoryEditor,
  withStoryEditor,
  type StoryEditorReads,
} from './story-editor-data.ts'

// 2026-12-23 05:00 UTC = 2026-12-22 22:00 Edmonton: night 2026-12-22.
const NOW = new Date('2026-12-23T05:00:00Z')
const LINK = 'https://discord.com/channels/111111111111111111/222222222222222222/333333333333333333'

function event(id: number, over: Partial<MemoryEvent> = {}): MemoryEvent {
  return {
    id,
    dedupeKey: `k${String(id)}`,
    kind: 'story_fact',
    source: 'chel_chat',
    trust: 'fact',
    occurredAt: new Date('2026-12-23T03:00:00Z'),
    night: '2026-12-22',
    matchId: null,
    gameTitleId: null,
    subjectPlayerIds: [4],
    subjectClub: false,
    subjectReporter: null,
    summary: 'Stick is suspended for 2 games.',
    data: { status: 'suspended', why: 'Ray said so in #chel.', link: LINK },
    importance: 3,
    expiresAt: null,
    ...over,
  } as MemoryEvent
}

function draft(id: number, over: Partial<StoryDraft> = {}): StoryDraft {
  return {
    id,
    night: '2026-12-22',
    origin: 'auto',
    status: 'posted',
    author: { kind: 'reporter', id: 'barlow' },
    body: 'Stick sits two.',
    replyToMessageId: null,
    groupKey: null,
    factToSave: null,
    why: 'news',
    dmMessageId: null,
    postedMessageId: '444',
    createdAt: new Date('2026-12-23T03:10:00Z'),
    ...over,
  } as StoryDraft
}

function reads(over: Partial<StoryEditorReads> = {}): StoryEditorReads {
  return {
    listEditorItems: () => Promise.resolve([]),
    listDrafts: () => Promise.resolve([]),
    getEditorState: () => Promise.resolve({ linkProposals: [] as LinkProposal[] }),
    loadDisplayNames: (ids) =>
      Promise.resolve(new Map(ids.map((id) => [id, `P${String(id)}`] as [number, string]))),
    ...over,
  }
}

const missingTable = () => {
  // Drizzle wraps the driver error; the Postgres code is on the cause.
  const cause = Object.assign(new Error('relation "news_story_drafts" does not exist'), {
    code: '42P01',
  })
  return Promise.reject(Object.assign(new Error('Failed query: select ...'), { cause }))
}

void test('story editor reads: a missing table shows the note and the rest of the page is kept', async () => {
  const page = { tablesReady: true, switchOn: true, journal: [{ id: 1 }], cards: null }
  const out = await withStoryEditor(page, () =>
    loadStoryEditor(NOW, new Set(), reads({ listDrafts: missingTable })),
  )
  assert.deepEqual(out.storyEditor, { ok: false, note: STORY_EDITOR_MISSING_TEXT })
  assert.equal(
    STORY_EDITOR_MISSING_TEXT,
    'Story editor tables not found (migration 0099 not applied).',
  )
  const { storyEditor: _s, ...rest } = out
  assert.deepEqual(rest, page)
  // The state table missing too: the same note.
  const s = await loadStoryEditor(NOW, new Set(), reads({ getEditorState: missingTable }))
  assert.deepEqual(s, { ok: false, note: STORY_EDITOR_MISSING_TEXT })
})

void test('story editor reads: any other read error is a short note, never a throw', async () => {
  const s = await loadStoryEditor(
    NOW,
    new Set(),
    reads({ listEditorItems: () => Promise.reject(new Error('connection reset')) }),
  )
  assert.deepEqual(s, { ok: false, note: STORY_EDITOR_READ_FAILED_TEXT })
  // Even a loader that throws leaves the page whole.
  const page = { a: 1 }
  const out = await withStoryEditor(page, () => Promise.reject(new Error('boom')))
  assert.deepEqual(out, { a: 1, storyEditor: { ok: false, note: STORY_EDITOR_READ_FAILED_TEXT } })
})

void test('story editor reads: items, posts, drafts and proposals for the last 7 nights', async () => {
  let since: number | null = null
  const s = await loadStoryEditor(
    NOW,
    new Set([9]),
    reads({
      listEditorItems: (n) => {
        since = n
        return Promise.resolve([
          event(1),
          // Undone already: listed, but no Undo.
          event(2, { expiresAt: new Date('2026-12-23T04:00:00Z') }),
          // About a player on Leave me out: no names, no text, no link.
          event(3, { subjectPlayerIds: [9] }),
          // A link that is not a Discord message link is dropped.
          event(4, { data: { why: 'x', link: 'javascript:alert(1)' } }),
        ])
      },
      listDrafts: () =>
        Promise.resolve([
          draft(10),
          draft(11, {
            status: 'waiting',
            author: { kind: 'fo', id: 'ray' },
            why: 'trade talk',
            // Newer: first in the list (newest first).
            createdAt: new Date('2026-12-23T04:30:00Z'),
          }),
          draft(12, { status: 'logged' }),
          // Older than the 7 nights: not shown.
          draft(13, { night: '2026-12-10' }),
        ]),
      getEditorState: () =>
        Promise.resolve({
          linkProposals: [
            {
              playerId: 7,
              discordUserId: '123456789012345678',
              discordName: 'faf',
              at: '2026-12-22T04:00:00.000Z',
            },
          ],
        }),
    }),
  )
  assert.equal(STORY_EDITOR_NIGHTS, 7)
  assert.equal(since, STORY_EDITOR_NIGHTS - 1)
  assert.ok(s.ok)
  if (!s.ok) return
  assert.deepEqual(s.nights, { from: '2026-12-16', to: '2026-12-22' })
  const [i1, i2, i3, i4] = s.items
  assert.deepEqual(
    [i1!.kind, i1!.status, i1!.summary, i1!.why, i1!.link, i1!.expired, i1!.subjects],
    [
      'story_fact',
      'suspended',
      'Stick is suspended for 2 games.',
      'Ray said so in #chel.',
      LINK,
      false,
      ['P4'],
    ],
  )
  assert.equal(i2!.expired, true)
  assert.deepEqual(
    [i3!.masked, i3!.summary, i3!.why, i3!.link, i3!.subjects],
    [true, null, null, null, []],
  )
  assert.equal(i4!.link, null)
  assert.deepEqual(
    s.posts.map((p) => [p.id, p.author]),
    [[10, 'Wade Barlow']],
  )
  assert.deepEqual(
    s.drafts.map((d) => [d.id, d.status, d.author, d.why]),
    [
      [11, 'waiting', 'Ray (front office)', 'trade talk'],
      [12, 'logged', 'Wade Barlow', 'news'],
    ],
  )
  assert.deepEqual(
    s.proposals.map((p) => [p.playerId, p.playerName, p.discordUserId, p.discordName]),
    [[7, 'P7', '123456789012345678', 'faf']],
  )
})
