import test from 'node:test'
import assert from 'node:assert/strict'
import { numbersOfText, renderCard, renderEventLine, renderStorylineLine } from './render.js'
import type { MemoryCard } from './card.js'
import type { MemoryEvent, MemoryStoryline } from './types.js'

const NOW = new Date('2026-11-29T12:00:00-07:00')
const NAMES = new Map<number, string>([[7, 'Player A']])

function ev(over: Partial<MemoryEvent>): MemoryEvent {
  return {
    id: 1,
    dedupeKey: 'k',
    kind: 'absence_started',
    source: 'game_data',
    trust: 'fact',
    occurredAt: new Date('2026-11-08T20:00:00-07:00'),
    night: '2026-11-08',
    matchId: 100,
    gameTitleId: 1,
    subjectPlayerIds: [7],
    subjectClub: false,
    subjectReporter: null,
    summary: 'summary text',
    data: {},
    importance: 3,
    expiresAt: null,
    ...over,
  }
}

function story(over: Partial<MemoryStoryline>): MemoryStoryline {
  return {
    id: 1,
    dedupeKey: 's',
    kind: 'absence',
    status: 'building',
    title: 'title',
    angle: '',
    subjectPlayerIds: [7],
    subjectClub: false,
    subjectReporter: null,
    openedAt: new Date('2026-11-08T20:00:00-07:00'),
    lastEventAt: new Date('2026-11-08T20:00:00-07:00'),
    ageOutAt: null,
    importance: 3,
    data: {},
    eventIds: [],
    resolvedAt: null,
    closedByGm: false,
    gmPriority: 0,
    ...over,
  }
}

void test('absence line counts days fresh against now', () => {
  const e = ev({ data: { lastNight: '2026-11-08' } })
  assert.match(
    renderEventLine(e, NAMES, NOW) ?? '',
    /^Player A has not played for 21 days \(last game Sunday, November 8\)$/,
  )
  const later = new Date('2026-12-01T12:00:00-07:00')
  assert.match(renderEventLine(e, NAMES, later) ?? '', /for 23 days/)
  assert.match(
    renderStorylineLine(story({ data: { lastNight: '2026-11-08' } }), NAMES, later),
    /for 23 days/,
  )
})

void test('trust table: fact and confirmed plain, claim attributed, contradicted and rejected null', () => {
  const base = {
    kind: 'claim' as const,
    source: 'press_answer' as const,
    data: { statement: 'he moved to defence' },
  }
  assert.equal(
    renderEventLine(ev({ ...base, trust: 'claim' }), NAMES, NOW),
    'Player A says he moved to defence',
  )
  assert.equal(renderEventLine(ev({ ...base, trust: 'contradicted' }), NAMES, NOW), null)
  assert.equal(renderEventLine(ev({ ...base, trust: 'rejected' }), NAMES, NOW), null)
  // a claim with no statement or no name is never turned into plain text
  assert.equal(renderEventLine(ev({ kind: 'claim', trust: 'claim', data: {} }), NAMES, NOW), null)
  assert.equal(
    renderEventLine(ev({ ...base, trust: 'claim', subjectPlayerIds: [] }), NAMES, NOW),
    null,
  )
  // fact and confirmed render as plain text (never "says")
  const fact = ev({ kind: 'return_game', trust: 'fact', data: { gapDays: 14 } })
  assert.equal(renderEventLine(fact, NAMES, NOW), 'Player A is back after 14 days away')
  const confirmed = ev({ kind: 'return_game', trust: 'confirmed', data: { gapDays: 14 } })
  assert.equal(renderEventLine(confirmed, NAMES, NOW), 'Player A is back after 14 days away')
  // a claim kind with a fact/confirmed trust is plain (the GM confirmed it)
  const ok = renderEventLine(
    ev({ kind: 'claim', trust: 'confirmed', summary: 'Player A plays defence' }),
    NAMES,
    NOW,
  )
  assert.equal(ok, 'Player A plays defence')
})

void test('a claim storyline is attributed and says the data disagrees', () => {
  const s = story({ kind: 'claim_contradicted', data: { statement: 'he is a defenceman' } })
  const text = renderStorylineLine(s, NAMES, NOW)
  assert.equal(text, 'Player A says he is a defenceman, but the data says otherwise')
})

void test('off-limits events never render', () => {
  assert.equal(
    renderEventLine(
      ev({ kind: 'claim', trust: 'claim', data: { statement: 'secret', offLimits: true } }),
      NAMES,
      NOW,
    ),
    null,
  )
  assert.equal(
    renderEventLine(ev({ kind: 'gm_note', data: { offLimits: true } }), NAMES, NOW),
    null,
  )
})

void test('other kinds render from data', () => {
  assert.equal(
    renderEventLine(ev({ kind: 'contract_year' }), NAMES, NOW),
    'Player A is in the last season of his deal',
  )
  const elim = ev({
    kind: 'club_finals_eliminated',
    dedupeKey: 'finals_eliminated:1:3',
    subjectPlayerIds: [],
    subjectClub: true,
    data: { round: 4 },
  })
  assert.equal(
    renderEventLine(elim, NAMES, NOW),
    'The club was eliminated in round 4 of Club Finals (attempt 3)',
  )
  const feud = ev({ kind: 'feud_started', subjectReporter: 'barlow', data: { level: 'feud' } })
  assert.equal(
    renderEventLine(feud, NAMES, NOW),
    'Wade Barlow and Player A are not on speaking terms',
  )
  const war = ev({ kind: 'feud_started', subjectReporter: 'barlow', data: { level: 'war' } })
  assert.equal(renderEventLine(war, NAMES, NOW), 'Wade Barlow and Player A are at open war')
  assert.equal(
    renderEventLine(ev({ kind: 'gm_note', summary: 'Rest him' }), NAMES, NOW),
    'Rest him',
  )
  const fs = story({ kind: 'feud', subjectReporter: 'barlow', data: { level: 'war' } })
  assert.equal(renderStorylineLine(fs, NAMES, NOW), 'Wade Barlow and Player A are at open war')
  const gm = story({ kind: 'gm', title: 'Hot streak', angle: 'Ride it' })
  assert.equal(renderStorylineLine(gm, NAMES, NOW), 'Hot streak: Ride it')
})

void test('a name that was not given is never printed', () => {
  assert.equal(renderEventLine(ev({ subjectPlayerIds: [99] }), NAMES, NOW), null)
  assert.doesNotMatch(renderStorylineLine(story({ subjectPlayerIds: [99] }), NAMES, NOW), /Player/)
})

void test('renderCard cuts whole lines to 600 characters', () => {
  const lines = Array.from({ length: 12 }, (_, i) => ({
    kind: 'storyline' as const,
    text: `Line ${i} ${'x'.repeat(80)}.`,
    ref: `storyline:${i}`,
  }))
  const card: MemoryCard = { subject: { kind: 'club' }, lines, storylineIds: [] }
  const text = renderCard(card)
  assert.ok(text.length <= 600)
  const kept = text.split('\n')
  assert.ok(kept.length < 12)
  for (const [i, l] of kept.entries()) assert.equal(l, lines[i]!.text)
  const short: MemoryCard = {
    subject: { kind: 'club' },
    lines: lines.slice(0, 2),
    storylineIds: [],
  }
  assert.equal(renderCard(short).split('\n').length, 2)
})

void test('numbersOfText', () => {
  assert.deepEqual(numbersOfText('21 days, attempt 3'), [21, 3])
  assert.deepEqual(numbersOfText('3 and 3 and 12'), [3, 12])
  assert.deepEqual(numbersOfText('no digits'), [])
})

void test('a closed Club Finals attempt is said plainly, never as alive or eliminated', () => {
  const closed = ev({
    kind: 'club_finals_eliminated',
    dedupeKey: 'finals_closed:1:3',
    subjectPlayerIds: [],
    subjectClub: true,
    data: { attempt: 3, round: 2, outcome: 'closed' },
  })
  assert.equal(
    renderEventLine(closed, NAMES, NOW),
    'Club Finals closed with the run in round 2 (attempt 3)',
  )
  const s = story({
    kind: 'club_finals',
    status: 'resolved',
    subjectPlayerIds: [],
    subjectClub: true,
    dedupeKey: 'club_finals:1:3',
    data: { attempt: 3, round: 2, outcome: 'closed' },
  })
  const text = renderStorylineLine(s, NAMES, NOW)
  assert.equal(text, 'Club Finals closed with the run in round 2 (attempt 3)')
  assert.doesNotMatch(text, /alive|run on|eliminated/i)
})

// ---- claim rendering (memory step 2, C6) ----

const claimStory = (data: Record<string, unknown>): MemoryStoryline =>
  story({ kind: 'claim_contradicted', data: { statement: 'he plays defence now', ...data } })

void test('claim_contradicted: position, every later game at one other group', () => {
  const s = claimStory({ evidence: { kind: 'position', claimed: 'D', played: ['F', 'F', 'F'] } })
  assert.equal(
    renderStorylineLine(s, NAMES, NOW),
    'Player A says he plays defence now, but his last 3 games were at forward',
  )
  const g = claimStory({ evidence: { kind: 'position', claimed: 'F', played: ['G', 'G'] } })
  assert.equal(
    renderStorylineLine(g, NAMES, NOW),
    'Player A says he plays defence now, but his last 2 games were at goal',
  )
  const d = claimStory({ evidence: { kind: 'position', claimed: 'F', played: ['D', 'D'] } })
  assert.match(renderStorylineLine(d, NAMES, NOW), /but his last 2 games were at defence$/)
})

void test('claim_contradicted: position, mixed later games', () => {
  const s = claimStory({ evidence: { kind: 'position', claimed: 'D', played: ['F', 'G', 'F'] } })
  assert.equal(
    renderStorylineLine(s, NAMES, NOW),
    'Player A says he plays defence now, but none of his last 3 games was at defence',
  )
})

void test('claim_contradicted: availability and stat evidence', () => {
  const a = claimStory({
    statement: 'he has been out for two weeks',
    evidence: { kind: 'availability', playedBefore: 4 },
  })
  assert.equal(
    renderStorylineLine(a, NAMES, NOW),
    'Player A says he has been out for two weeks, but he played 4 games in the week before',
  )
  const one = claimStory({ evidence: { kind: 'availability', playedBefore: 1 } })
  assert.match(renderStorylineLine(one, NAMES, NOW), /but he played 1 game in the week before$/)
  const st = claimStory({
    statement: 'he has 30 goals',
    evidence: { kind: 'stat', stat: 'goals', claimed: 30, actual: 12 },
  })
  assert.equal(
    renderStorylineLine(st, NAMES, NOW),
    'Player A says he has 30 goals, but the data shows 12 goals',
  )
  const pts = claimStory({
    statement: 'he has 50 points',
    evidence: { kind: 'stat', stat: 'points', claimed: 50, actual: 1 },
  })
  assert.match(renderStorylineLine(pts, NAMES, NOW), /but the data shows 1 point$/)
})

void test('claim_contradicted: no or bad evidence keeps the step-1 fallback; digits come from data only', () => {
  assert.equal(
    renderStorylineLine(claimStory({ evidence: null }), NAMES, NOW),
    'Player A says he plays defence now, but the data says otherwise',
  )
  assert.equal(
    renderStorylineLine(claimStory({ evidence: { kind: 'position', claimed: 'X' } }), NAMES, NOW),
    'Player A says he plays defence now, but the data says otherwise',
  )
  const text = renderStorylineLine(
    claimStory({ evidence: { kind: 'stat', stat: 'assists', claimed: 30, actual: 12 } }),
    NAMES,
    NOW,
  )
  assert.deepEqual(numbersOfText(text), [12])
})

void test('claim_contradicted: a long statement is cut, never the data clause', () => {
  const long = `he ${'plays all over the ice '.repeat(10)}`.trim()
  const text = renderStorylineLine(
    claimStory({
      statement: long,
      evidence: { kind: 'position', claimed: 'D', played: ['F', 'F'] },
    }),
    NAMES,
    NOW,
  )
  assert.ok(text.length <= 200)
  assert.match(text, /^Player A says he plays all over/)
  assert.match(text, /, but his last 2 games were at forward$/)
})

void test('a confirmed claim reads as plain text; trust claim stays attributed', () => {
  const confirmed = (statement: string): string | null =>
    renderEventLine(ev({ kind: 'claim', trust: 'confirmed', data: { statement } }), NAMES, NOW)
  assert.equal(confirmed('he has moved to defence'), 'Player A has moved to defence')
  assert.equal(confirmed('his deal is up'), "Player A's deal is up")
  assert.equal(confirmed('the line is hot'), 'Player A: the line is hot')
  assert.equal(
    renderEventLine(
      ev({ kind: 'claim', trust: 'claim', data: { statement: 'he has moved to defence' } }),
      NAMES,
      NOW,
    ),
    'Player A says he has moved to defence',
  )
  for (const trust of ['contradicted', 'rejected'] as const) {
    assert.equal(
      renderEventLine(
        ev({ kind: 'claim', trust, data: { statement: 'he has moved to defence' } }),
        NAMES,
        NOW,
      ),
      null,
    )
  }
})

// ── story editor (0099) ──────────────────────────────────────────────────────

void test("a lore line says it is the club's story", () => {
  const lore = story({
    kind: 'lore',
    dedupeKey: 'lore:story:m1:7:suspended',
    title: 'Ray suspended Player A for one game',
    data: { status: 'suspended', summary: 'Ray suspended Player A for one game' },
  })
  const line = renderStorylineLine(lore, NAMES, NOW)
  assert.ok(line.startsWith("In the club's story:"), line)
  assert.equal(line, "In the club's story: Ray suspended Player A for one game")
  // no summary in data: the title
  const bare = renderStorylineLine({ ...lore, data: { status: 'suspended' } }, NAMES, NOW)
  assert.equal(bare, "In the club's story: Ray suspended Player A for one game")

  const conflict = story({
    kind: 'fact_conflict',
    dedupeKey: 'fact_conflict:77:2026-11-22',
    data: { status: 'suspended', night: '2026-11-22', factEventId: 77, critical: true },
  })
  assert.equal(
    renderStorylineLine(conflict, NAMES, NOW),
    "In the club's story: Player A was suspended but played on Sunday, November 22",
  )

  const joined = story({
    kind: 'new_member',
    dedupeKey: 'new_member:nhl27:7',
    openedAt: new Date('2026-11-27T20:00:00-07:00'),
    data: { titleSlug: 'nhl27', name: 'Player A', night: '2026-11-27' },
  })
  assert.equal(
    renderStorylineLine(joined, NAMES, NOW),
    'Player A is new to the club: joined on Friday, November 27',
  )
})

void test('story editor events: a fact is in-story, banter is never a plain line, a chat claim is attributed', () => {
  const fact = ev({
    kind: 'story_fact',
    source: 'chel_chat',
    summary: 'Ray suspended Player A for one game',
    data: { status: 'suspended' },
  })
  assert.equal(
    renderEventLine(fact, NAMES, NOW),
    "In the club's story: Ray suspended Player A for one game",
  )
  const banter = ev({
    kind: 'chat_banter',
    source: 'chel_chat',
    trust: 'banter',
    summary: 'Player A says the bus is for losers',
  })
  assert.equal(renderEventLine(banter, NAMES, NOW), null)
  const chatClaim = ev({
    kind: 'claim',
    source: 'chel_chat',
    trust: 'claim',
    summary: 'Player A says he is on IR until the new year',
    data: {
      statement: 'he is on IR until the new year',
      sourceKind: 'chat',
      check: { kind: 'none' },
    },
  })
  assert.equal(
    renderEventLine(chatClaim, NAMES, NOW),
    'Player A says he is on IR until the new year',
  )
  // a conflict event on a card: in-story too, with the night label, not the summary's ISO date
  const conflict = ev({
    kind: 'fact_conflict',
    summary: "Played on 2026-11-22 while suspended in the club's story: Ray suspended Player A",
    data: { factEventId: 77, status: 'suspended', night: '2026-11-22', playerIds: [7] },
  })
  const line = renderEventLine(conflict, NAMES, NOW)!
  assert.equal(
    line,
    "In the club's story: Player A was suspended but played on Sunday, November 22",
  )
  assert.deepEqual(numbersOfText(line), [22])
})
