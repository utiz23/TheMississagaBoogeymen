import test from 'node:test'
import assert from 'node:assert/strict'
import {
  claimDedupeKey,
  claimStorylineKey,
  type CardInputs,
  type MemoryEventDraft,
  type MemoryForWriter,
  type MemoryStoryline,
} from '@eanhl/db/news'
import { EMPTY_ALREADY } from './format.ts'
import { parseDraftsFileText } from './claims-cli.ts'
import { loadMemoryForWriter, type MemoryLoadDeps } from './load.ts'
import {
  describeClaimsOverlay,
  dryRunDeps,
  formatDryRun,
  heldBack,
  overlayClaims,
  parseClaimsDraftsText,
  reviewTextOf,
  runDryRun,
  syntheticContradiction,
  tokensOfChars,
  type DryRunPlan,
  type DryRunReport,
} from './dryrun.ts'

const plan = (writer: DryRunPlan['writer'], conv: number | null = null): DryRunPlan => ({
  writer,
  label: `${writer} sample`,
  reporter: null,
  conversationPlayerId: conv,
  already: EMPTY_ALREADY,
})
const WRITERS = [
  'game_post',
  'game_article',
  'night',
  'week',
  'scrum',
  'interview',
  'reply',
] as const

const mem = (
  text: string,
  ids: number[] = [],
  blocked: MemoryForWriter['blocked'] = [],
): MemoryForWriter => ({
  cards: [{ playerId: 1, name: 'Player A', text }],
  storylines: ids.map((id) => ({ id, text: `line ${String(id)}` })),
  numbers: [],
  offeredStorylineIds: ids,
  blocked,
  chars: text.length,
  claimLineCount: 0,
})
const story = (
  id: number,
  title: string,
  subjects: number[],
  kind = 'claim_contradicted',
): MemoryStoryline =>
  ({ id, title, kind, subjectPlayerIds: subjects }) as unknown as MemoryStoryline

function report(over: Partial<DryRunReport>): DryRunReport {
  return {
    target: 'night 2026-01-01',
    switchOn: true,
    forceOn: false,
    runs: [],
    held: [],
    activeStorylines: 0,
    ...over,
  }
}

void test('a fake night lists every writer once, with its block and size', async () => {
  const plans = WRITERS.map((w) => plan(w))
  const runs = await runDryRun(plans, (p) => Promise.resolve(mem(`Card for ${p.writer}.`)))
  const text = formatDryRun(report({ runs }))
  for (const w of WRITERS) {
    assert.equal(text.split(`WRITER ${w}:`).length - 1, 1, `${w} appears once`)
    assert.ok(text.includes(`Card for ${w}.`))
  }
  assert.match(text, /block: \d+ chars, about \d+ tokens/)
  assert.ok(text.includes('MEMORY (what the desk remembers'))
})

void test('a storyline held for an absent member shows only in the step 2 section', async () => {
  const runs = await runDryRun([plan('night'), plan('interview', 5)], (p) =>
    Promise.resolve(
      p.writer === 'night'
        ? mem('Card.', [], [{ storylineId: 9, reason: 'absent_member' }])
        : mem('Card.'),
    ),
  )
  const stories = [story(9, 'Player B has not played since 2026-11-08', [2])]
  const held = heldBack(runs, stories, new Set([1]))
  const text = formatDryRun(report({ runs, held, activeStorylines: 1 }))
  const [perWriter, step2] = text.split('BLOCKED UNTIL STEP 2')
  assert.ok(!perWriter!.includes('Player B has not played'))
  assert.ok(step2!.includes('#9 Player B has not played since 2026-11-08'))
})

void test('the loader returning nothing still lists the absent-member storylines', async () => {
  const runs = await runDryRun([plan('game_post')], () => Promise.resolve(null))
  const held = heldBack(runs, [story(3, 'Player C away', [7])], new Set([1]))
  assert.deepEqual(
    held.map((h) => [h.storylineId, h.reason]),
    [[3, 'absent_member']],
  )
  const text = formatDryRun(report({ runs, held }))
  assert.ok(text.includes('no MEMORY block'))
  assert.ok(text.includes('#3 Player C away'))
})

void test('a trusted storyline about an absent member is not held back (it may name him)', async () => {
  const runs = await runDryRun([plan('game_post')], () => Promise.resolve(null))
  assert.deepEqual(heldBack(runs, [story(3, 'Player C away', [7], 'absence')], new Set([1])), [])
})

void test('a storyline about the conversation partner is not held back', async () => {
  const runs = await runDryRun([plan('interview', 7)], () => Promise.resolve(null))
  assert.deepEqual(heldBack(runs, [story(3, 'Player C away', [7])], new Set([1])), [])
})

void test('switch OFF without --force-on says writers receive nothing and still prints the blocks', async () => {
  const runs = await runDryRun([plan('night')], () => Promise.resolve(mem('Card.')))
  const text = formatDryRun(report({ runs, switchOn: false, forceOn: false }))
  assert.ok(text.includes('switch is OFF: writers receive nothing'))
  assert.ok(text.includes('| Card.'))
  const forced = formatDryRun(report({ runs, switchOn: false, forceOn: true }))
  assert.ok(forced.includes('computed as if ON (--force-on)'))
})

void test('a failing loader is shown, not thrown', async () => {
  const runs = await runDryRun([plan('week')], () => Promise.reject(new Error('read failed')))
  assert.equal(runs[0]!.error, 'read failed')
  assert.ok(formatDryRun(report({ runs })).includes('would run without memory'))
})

void test("the harness only reads: a loader that writes would be the caller's fault, and chars/4 is the estimate", () => {
  assert.equal(tokensOfChars(400), 100)
  assert.equal(tokensOfChars(401), 101)
})

void test('a club-wide storyline (no player subject) is never held for the naming rule', async () => {
  const runs = await runDryRun([plan('game_post')], () => Promise.resolve(null))
  assert.deepEqual(heldBack(runs, [story(4, 'Club Finals closed', [])], new Set([1])), [])
})

// ── C15: claims overlay, forced switches, review byline ─────────────────────

const NOW = new Date('2026-12-01T18:00:00Z')
const DAY = 24 * 60 * 60 * 1000

const card = (
  playerId: number,
  pressLevel: CardInputs['player']['pressLevel'] = 'full',
): CardInputs => ({
  player: {
    playerId,
    name: `Player ${String(playerId)}`,
    pressLevel,
    position: 'F',
    role: null,
    deal: null,
    lastGame: null,
  },
  events: [],
  storylines: [],
  relationships: [],
})

const claimDraft = (
  playerId: number,
  index: number,
  trust: 'claim' | 'contradicted' = 'claim',
): MemoryEventDraft => {
  const occurredAt = new Date(NOW.getTime() - 2 * DAY)
  const statement = 'he plays defence now'
  return {
    dedupeKey: claimDedupeKey('scrum', 100 + playerId, index),
    kind: 'claim',
    source: 'press_answer',
    trust,
    occurredAt,
    night: '2026-11-29',
    matchId: null,
    gameTitleId: null,
    subjectPlayerIds: [playerId],
    subjectClub: false,
    subjectReporter: null,
    summary: `Player ${String(playerId)} says ${statement}`,
    data: {
      statement,
      check: { kind: 'position', group: 'D' },
      sourceKind: 'scrum',
      answerId: 100 + playerId,
      index,
      reporter: null,
      result: trust === 'contradicted' ? 'contradicted' : 'unchecked',
      checkedAt: null,
      contradictedAt: trust === 'contradicted' ? new Date(NOW.getTime() - DAY).toISOString() : null,
      evidence:
        trust === 'contradicted' ? { kind: 'position', claimed: 'D', played: ['F', 'F'] } : null,
    },
    importance: 3,
    expiresAt: new Date(occurredAt.getTime() + 30 * DAY),
  }
}

void test('overlayClaims puts a claim on the right card and none on an unrelated one', () => {
  const out = overlayClaims([card(1), card(2)], [], [claimDraft(1, 0)], NOW)
  assert.equal(out.inputs[0]!.events.length, 1)
  const e = out.inputs[0]!.events[0]!
  assert.equal(e.kind, 'claim')
  assert.equal(e.trust, 'claim')
  assert.ok(e.id < 0, 'synthetic negative id')
  assert.equal(out.inputs[1]!.events.length, 0)
  assert.equal(out.stories.length, 0, 'a plain claim adds no storyline')
})

void test('overlayClaims does not change the inputs it was given', () => {
  const inputs = [card(1)]
  overlayClaims(inputs, [], [claimDraft(1, 0)], NOW)
  assert.equal(inputs[0]!.events.length, 0)
})

void test('a contradicted draft makes one storyline with a negative id and the C6 key', () => {
  const d = claimDraft(1, 0, 'contradicted')
  const out = overlayClaims([card(1)], [], [d], NOW)
  assert.equal(out.stories.length, 1)
  const s = out.stories[0]!
  assert.ok(s.id < 0)
  assert.equal(s.kind, 'claim_contradicted')
  assert.equal(s.dedupeKey, claimStorylineKey(d.dedupeKey))
  assert.deepEqual(s.subjectPlayerIds, [1])
  assert.equal(s.closedByGm, false)
  assert.equal(s.resolvedAt, null)
  assert.deepEqual(s.eventIds, [out.inputs[0]!.events[0]!.id])
  // the same storyline sits on the subject's card input, and on no other
  assert.deepEqual(
    out.inputs[0]!.storylines.map((x) => x.id),
    [s.id],
  )
})

void test('a draft about a player whose card says out is dropped (event and storyline)', () => {
  const out = overlayClaims(
    [card(1, 'out')],
    [],
    [claimDraft(1, 0), claimDraft(1, 1, 'contradicted')],
    NOW,
  )
  assert.equal(out.inputs[0]!.events.length, 0)
  assert.equal(out.inputs[0]!.storylines.length, 0)
  assert.equal(out.stories.length, 0)
})

void test('with no drafts overlayClaims returns its inputs unchanged', () => {
  const inputs = [card(1)]
  const stories = [story(5, 'x', [1])]
  const out = overlayClaims(inputs, stories, [], NOW)
  assert.equal(out.inputs, inputs)
  assert.equal(out.stories, stories)
})

void test('overlayClaims skips a draft already stored (same key) and gives stable ids', () => {
  const d = claimDraft(1, 0, 'contradicted')
  const first = overlayClaims([card(1)], [], [d], NOW)
  const again = overlayClaims(first.inputs, first.stories, [d], NOW)
  assert.equal(again.inputs[0]!.events.length, 1)
  assert.equal(again.stories.length, 1)
  // deterministic: the cards call and the storylines call of one loader run agree on ids
  const a = overlayClaims([card(1)], [], [d], NOW)
  const b = overlayClaims([], [], [d], NOW)
  assert.equal(a.stories[0]!.id, b.stories[0]!.id)
})

void test('a contradicted storyline for a player with no card input is still listed (the loader loads his card later)', () => {
  const out = overlayClaims([], [], [claimDraft(7, 0, 'contradicted')], NOW)
  assert.equal(out.stories.length, 1)
  assert.deepEqual(out.stories[0]!.subjectPlayerIds, [7])
})

void test('syntheticContradiction is clearly marked and is a contradicted position claim', () => {
  const d = syntheticContradiction(3, NOW)
  assert.equal(d.trust, 'contradicted')
  assert.deepEqual(d.subjectPlayerIds, [3])
  assert.ok(d.summary.includes('[SYNTHETIC]'))
  assert.ok(String(d.data['statement']).includes('[SYNTHETIC]'))
  assert.match(String(d.data['statement']), /^he /)
  const out = overlayClaims([card(3)], [], [d], NOW)
  assert.equal(out.stories.length, 1)
  assert.ok(out.stories[0]!.title.includes('[SYNTHETIC]'))
})

void test('the review text of an article starts with the byline, as the live cycle writes it', () => {
  const text = reviewTextOf('pettibone', { headline: 'H', dek: 'D', paragraphs: ['P1', 'P2'] })
  assert.ok(text.startsWith('By Gord Pettibone\n\n'))
  assert.equal(text, 'By Gord Pettibone\n\nH\n\nD\n\nP1\n\nP2')
})

void test('describeClaimsOverlay says what was added and marks synthetic claims', () => {
  assert.equal(describeClaimsOverlay([]), 'claims overlay: none')
  const line = describeClaimsOverlay([claimDraft(1, 0), syntheticContradiction(2, NOW)])
  assert.ok(line.includes('2 claim'))
  assert.ok(line.includes('1 contradicted'))
  assert.ok(line.includes('1 synthetic'))
})

// the drafts file of the C13 dry run: one answer, one claim
function draftsFileText(generatedAt: string, claim: MemoryEventDraft): string {
  return JSON.stringify({
    version: 1,
    generatedAt,
    model: 'claude-sonnet-5-5',
    usage: {
      input_tokens: 10,
      output_tokens: 5,
      cache_read_input_tokens: 0,
      cache_creation_input_tokens: 0,
    },
    calls: 1,
    costUsd: 0.01,
    answers: [{ source: 'scrum', answerId: 101, playerId: 1, status: 'done', claims: [claim] }],
  })
}

void test('parseClaimsDraftsText reads the C13 file, even when it is older than a day', () => {
  const claim = claimDraft(1, 0)
  const text = draftsFileText(NOW.toISOString(), claim)
  // the apply gate would refuse this file three days later; the harness reads it anyway
  assert.equal(parseDraftsFileText(text, new Date(NOW.getTime() + 3 * DAY)).ok, false)
  const r = parseClaimsDraftsText(text)
  assert.ok(r.ok)
  if (r.ok) {
    assert.equal(r.drafts.length, 1)
    assert.equal(r.drafts[0]!.dedupeKey, claim.dedupeKey)
    assert.ok(r.drafts[0]!.occurredAt instanceof Date)
  }
})

void test('parseClaimsDraftsText refuses junk with a reason, never throws', () => {
  assert.equal(parseClaimsDraftsText('not json').ok, false)
  assert.equal(parseClaimsDraftsText('{}').ok, false)
})

// ── forced switches and read-only guarantees ────────────────────────────────

function fakeDeps(calls: string[]): MemoryLoadDeps {
  return {
    getMemoryToWriters: () => {
      calls.push('getMemoryToWriters')
      return Promise.resolve(false)
    },
    getClaimSwitches: () => {
      calls.push('getClaimSwitches')
      return Promise.resolve({ extract: false, toWriters: false })
    },
    loadCardInputs: (ids) => {
      calls.push('loadCardInputs')
      return Promise.resolve(ids.map((id) => card(id)))
    },
    loadClubCardInputs: () => Promise.reject(new Error('unused')),
    listMemoryStorylines: () => {
      calls.push('listMemoryStorylines')
      return Promise.resolve([])
    },
    storylineCoverage: () => Promise.resolve(new Map()),
    recordStorylineOffers: () => {
      calls.push('WRITE recordStorylineOffers')
      return Promise.resolve()
    },
    log: () => {},
  }
}

void test('dryRunDeps forces the master switch and claim lines ON in the process only', async () => {
  const calls: string[] = []
  const deps = dryRunDeps(fakeDeps(calls), { drafts: [], forceClaims: true })
  assert.equal(await deps.getMemoryToWriters(), true)
  assert.deepEqual(await deps.getClaimSwitches?.(), { extract: false, toWriters: true })
  assert.ok(!calls.includes('getMemoryToWriters'), 'the real switch is not even read')
  assert.ok(!calls.includes('getClaimSwitches'))
})

void test('dryRunDeps without force reads the real claim switch (OFF stays OFF)', async () => {
  const calls: string[] = []
  const deps = dryRunDeps(fakeDeps(calls), { drafts: [], forceClaims: false })
  assert.deepEqual(await deps.getClaimSwitches?.(), { extract: false, toWriters: false })
  assert.ok(calls.includes('getClaimSwitches'))
})

void test('dryRunDeps never records an offer: the call fails loud and the fake sees no write', async () => {
  const calls: string[] = []
  const deps = dryRunDeps(fakeDeps(calls), { drafts: [], forceClaims: true })
  await assert.rejects(() => deps.recordStorylineOffers([]), /nothing is recorded/)
  assert.ok(!calls.some((c) => c.startsWith('WRITE')))
})

void test('dryRunDeps overlays the claims on the cards and storylines the loader reads', async () => {
  const calls: string[] = []
  const deps = dryRunDeps(fakeDeps(calls), {
    drafts: [claimDraft(1, 0), claimDraft(2, 0, 'contradicted')],
    forceClaims: true,
  })
  const cards = await deps.loadCardInputs([1, 2, 3], NOW)
  assert.equal(cards.find((c) => c.player.playerId === 1)!.events.length, 1)
  assert.equal(cards.find((c) => c.player.playerId === 3)!.events.length, 0)
  const all = await deps.listMemoryStorylines({ now: NOW, activeOnly: true })
  assert.equal(all.length, 1)
  assert.equal(all[0]!.kind, 'claim_contradicted')
  // a read limited to other players does not return it
  assert.equal(
    (await deps.listMemoryStorylines({ now: NOW, activeOnly: true, playerIds: [9] })).length,
    0,
  )
})

void test('through the real loader: forced claim lines reach the interview block; without force they do not', async () => {
  const facts = { people: [], topFacts: [], games: [] } as unknown as Parameters<
    typeof loadMemoryForWriter
  >[1]['facts']
  const ask = async (forceClaims: boolean): Promise<string> => {
    const deps = dryRunDeps(fakeDeps([]), {
      drafts: [claimDraft(1, 0), claimDraft(1, 1, 'contradicted')],
      forceClaims,
    })
    const mem = await loadMemoryForWriter(
      {
        ...deps,
        loadClubCardInputs: () => Promise.resolve({ events: [], storylines: [] }) as never,
      },
      {
        writer: 'interview',
        now: NOW,
        reporter: null,
        facts,
        conversationPlayerId: 1,
        already: EMPTY_ALREADY,
      },
    )
    return JSON.stringify(mem)
  }
  const on = await ask(true)
  assert.ok(on.includes('Player 1 says he plays defence now'), on)
  assert.ok(on.includes('but his last 2 games were at forward'), on)
  assert.equal(await ask(false), 'null')
})

void test('the harness source has no write path: no insert, no switch setter, no offer record', async () => {
  const { readFileSync } = await import('node:fs')
  for (const f of ['dryrun.ts', 'dryrun-cli.ts', 'dryrun-samples-cli.ts']) {
    const src = readFileSync(new URL(f, import.meta.url), 'utf8')
    // comments may name them; code may not call them
    const code = src
      .split('\n')
      .filter((l) => !/^\s*(\/\/|\*|\/\*)/.test(l))
      .join('\n')
    for (const bad of [
      'setMemoryToWriters(',
      'setClaimSwitch',
      'insertMemoryEvents',
      'markClaimRun',
      'recordNewsUsage',
      'insertClaimEvents',
    ]) {
      assert.ok(!code.includes(bad), `${f} must not use ${bad}`)
    }
  }
})
