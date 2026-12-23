import test from 'node:test'
import assert from 'node:assert/strict'
import type { LinkProposal, MemoryEvent, StoryDraft } from '@eanhl/db/news'
import {
  STORY_EDITOR_MISSING_TEXT,
  STORY_EDITOR_READ_FAILED_TEXT,
  STORY_EDITOR_NIGHTS,
  STORY_EDITOR_NAMES_FAILED_TEXT,
  leftOutNames,
  loadStoryEditor,
  loadStoryEditorSection,
  type StoryEditorSectionReads,
  withStoryEditor,
  type StoryEditorReads,
} from './story-editor-data.ts'

// 2026-12-23 05:00 UTC = 2026-12-22 22:00 Edmonton: night 2026-12-22.
const NOW = new Date('2026-12-23T05:00:00Z')
const NOBODY = { ids: new Set<number>(), names: [] as string[] }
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
    loadStoryEditor(NOW, NOBODY, reads({ listDrafts: missingTable })),
  )
  assert.deepEqual(out.storyEditor, { ok: false, note: STORY_EDITOR_MISSING_TEXT })
  assert.equal(
    STORY_EDITOR_MISSING_TEXT,
    'Story editor tables not found (migration 0099 not applied).',
  )
  const { storyEditor: _s, ...rest } = out
  assert.deepEqual(rest, page)
  // The state table missing too: the same note.
  const s = await loadStoryEditor(NOW, NOBODY, reads({ getEditorState: missingTable }))
  assert.deepEqual(s, { ok: false, note: STORY_EDITOR_MISSING_TEXT })
})

void test('story editor reads: any other read error is a short note, never a throw', async () => {
  const s = await loadStoryEditor(
    NOW,
    NOBODY,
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
    { ids: new Set([9]), names: [] },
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

void test('story editor reads: a draft or item that names a player on Leave me out is masked', async () => {
  // Player 9 (display name "Beev", gamertag "beevster_77", nickname "the wall") is on Leave me out.
  const out = {
    ids: new Set([9]),
    names: leftOutNames({
      outIds: new Set([9]),
      roster: [
        { playerId: 9, name: 'Beev', gamertag: 'beevster_77', aliases: ['the wall'] },
        { playerId: 4, name: 'Stick', gamertag: 'stick44', aliases: [] },
      ],
      aliases: [{ alias: 'beevo', playerId: 9 }],
      displayNames: new Map([[9, 'Beev']]),
    }),
  }
  assert.deepEqual(out.names.sort(), ['Beev', 'beevo', 'beevster_77', 'the wall'])
  const s = await loadStoryEditor(
    NOW,
    out,
    reads({
      listEditorItems: () =>
        Promise.resolve([
          // Subject is Stick (4), but the summary names Beev: masked.
          event(1, { summary: 'Stick and BEEV were both benched.' }),
          // Only the why names a nickname: masked.
          event(2, { data: { why: 'The Wall said so.', link: LINK } }),
          // "Beevers" is not the word "Beev": not masked.
          event(3, { summary: 'Beevers is a new name.' }),
        ]),
      listDrafts: () =>
        Promise.resolve([
          // No fact to save (no subjects): masked because the body names him.
          draft(10, { factToSave: null, body: 'Word is beev is on IR until the new year.' }),
          draft(11, {
            status: 'waiting',
            factToSave: null,
            body: 'Trade talk tonight.',
            why: 'beevster_77 asked',
          }),
          draft(12, { factToSave: null, body: 'Stick sits two.' }),
        ]),
    }),
  )
  assert.ok(s.ok)
  if (!s.ok) return
  assert.deepEqual(
    s.items.map((i) => [i.id, i.masked, i.summary === null, i.why === null, i.link === null]),
    [
      [1, true, true, true, true],
      [2, true, true, true, true],
      [3, false, false, false, false],
    ],
  )
  assert.deepEqual(s.items[0]!.subjects, [])
  assert.deepEqual(
    s.posts.map((p) => [p.id, p.masked, p.body]),
    [
      [10, true, null],
      [12, false, 'Stick sits two.'],
    ].sort((a, b) => Number(b[0]) - Number(a[0])),
  )
  assert.deepEqual(
    s.drafts.map((d) => [d.id, d.masked, d.body, d.why]),
    [[11, true, null, null]],
  )
})

// ── Fix round 2: the Leave me out reads fail closed ─────────────────────────

const ROSTER = [
  { playerId: 9, name: 'Beev', gamertag: 'beevster_77', pressLevel: 'out' as const, aliases: [] },
  { playerId: 4, name: 'Stick', gamertag: 'stick44', pressLevel: 'full' as const, aliases: [] },
]

function sectionReads(over: Partial<StoryEditorSectionReads> = {}): StoryEditorSectionReads {
  return {
    ...reads({
      listDrafts: () =>
        Promise.resolve([draft(10, { factToSave: null, body: 'Word is Beev is on IR.' })]),
    }),
    pressLevels: () => Promise.resolve(new Map()),
    pressRoster: () => Promise.resolve(ROSTER),
    listAliases: () => Promise.resolve([{ alias: 'the wall', playerId: 9 }]),
    ...over,
  }
}

void test('story editor section: names read OK -> rows built and the left-out name masked', async () => {
  const s = await loadStoryEditorSection(NOW, sectionReads())
  assert.ok(s.ok)
  if (!s.ok) return
  assert.deepEqual(
    s.posts.map((p) => [p.id, p.masked, p.body]),
    [[10, true, null]],
  )
})

void test('story editor section: any Leave me out read that fails hides the list; the page is kept', async () => {
  const boom = () => Promise.reject(new Error('read failed'))
  const cases: [string, Partial<StoryEditorSectionReads>][] = [
    ['press levels', { pressLevels: boom }],
    ['roster', { pressRoster: boom }],
    ['aliases', { listAliases: boom }],
    ['display names', { loadDisplayNames: boom }],
  ]
  for (const [name, over] of cases) {
    const page = { tablesReady: true, journal: [{ id: 1 }], claims: null }
    const out = await withStoryEditor(page, () => loadStoryEditorSection(NOW, sectionReads(over)))
    assert.deepEqual(out.storyEditor, { ok: false, note: STORY_EDITOR_NAMES_FAILED_TEXT }, name)
    const { storyEditor: _s, ...rest } = out
    assert.deepEqual(rest, page, name)
  }
  assert.match(STORY_EDITOR_NAMES_FAILED_TEXT, /Leave me out/)
})

void test('story editor reads: a name in _italics_ or *bold* is still masked', async () => {
  const out = { ids: new Set([9]), names: ['Beev', 'beevster_77'] }
  const s = await loadStoryEditor(
    NOW,
    out,
    reads({
      listDrafts: () =>
        Promise.resolve([
          draft(10, { factToSave: null, body: '_Beev_ is back.' }),
          draft(11, { factToSave: null, body: 'Ask *beev* about it.' }),
          draft(12, { factToSave: null, body: '**beevster_77** said no.' }),
          draft(13, { factToSave: null, body: 'Beevers is someone else.' }),
        ]),
    }),
  )
  assert.ok(s.ok)
  if (!s.ok) return
  assert.deepEqual(
    s.posts.map((p) => [p.id, p.masked]).sort((a, b) => Number(a[0]) - Number(b[0])),
    [
      [10, true],
      [11, true],
      [12, true],
      [13, false],
    ],
  )
})

void test('story editor reads: no link proposal for a player on Leave me out', async () => {
  const proposal = (playerId: number, discordName: string): LinkProposal => ({
    playerId,
    discordUserId: `12345678901234567${String(playerId)}`,
    discordName,
    at: '2026-12-22T04:00:00.000Z',
  })
  const s = await loadStoryEditor(
    NOW,
    { ids: new Set([9]), names: ['Beev'] },
    reads({
      getEditorState: () =>
        Promise.resolve({
          // 9 opted out after the proposal; 8's Discord name is an out name.
          linkProposals: [proposal(9, 'faf'), proposal(8, 'beev'), proposal(7, 'stick')],
        }),
    }),
  )
  assert.ok(s.ok)
  if (!s.ok) return
  assert.deepEqual(
    s.proposals.map((p) => p.playerId),
    [7],
  )
})
