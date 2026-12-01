import test from 'node:test'
import assert from 'node:assert/strict'
import type { ClaimData, ClaimEvidence, MemoryEventDraft } from '@eanhl/db/news'
import type { ClaimAnswerRow, ClaimStatementRow, PressRosterEntry } from '@eanhl/db/queries'
import type { Usage } from '../news/cost.ts'
import { costUsd } from '../news/cost.ts'
import type { ModelCall } from '../news/writer.ts'
import {
  DEFAULT_MAX_USD,
  buildDraftsFile,
  estimateCallUsd,
  parseArgs,
  parseDraftsFileText,
  planApply,
  runApply,
  runDryRun,
  validateDraftsFile,
  type ApplyStore,
  type DraftsAnswer,
  type DraftsFile,
  type DryRunStore,
} from './claims-cli.ts'
import { claimDrafts, type ClaimAnswer } from './claims-flow.ts'

const NOW = new Date('2026-11-30T12:00:00Z')
const AT = new Date('2026-11-30T03:00:00Z')
const MODEL = 'claude-opus-5-5'
const USAGE: Usage = { input_tokens: 1000, output_tokens: 100 }

function answerOf(over: Partial<ClaimAnswer> = {}): ClaimAnswer {
  return {
    source: 'scrum',
    answerId: 41,
    playerId: 7,
    night: '2026-11-29',
    at: AT,
    reporter: null,
    question: 'Where do you play now?',
    answer: 'I moved to defence last week. Been on IR for a while.',
    usability: 'usable',
    isTest: false,
    refused: false,
    forbiddenNames: [],
    ...over,
  }
}

function goodDrafts(over: Partial<ClaimAnswer> = {}): MemoryEventDraft[] {
  return claimDrafts(answerOf(over), { playerId: over.playerId ?? 7, name: 'Player A' }, [
    { statement: 'he has moved to defence', check: { kind: 'position', group: 'D' } },
    { statement: 'his stick is new', check: { kind: 'none' } },
  ])
}

function goodFile(): DraftsFile {
  return buildDraftsFile({
    now: NOW,
    model: MODEL,
    calls: [{ model: MODEL, usage: USAGE }],
    answers: [{ source: 'scrum', answerId: 41, playerId: 7, status: 'done', claims: goodDrafts() }],
  })
}

/** A file as it comes back from disk: dates are text. */
const roundTrip = (f: unknown): unknown => JSON.parse(JSON.stringify(f))

function errorsOf(raw: unknown, now: Date = NOW): string[] {
  const r = validateDraftsFile(raw, now)
  assert.equal(r.ok, false)
  return r.ok ? [] : r.errors
}

// ── validateDraftsFile ───────────────────────────────────────────────────────

test('validateDraftsFile accepts a file the dry run wrote (after a JSON round trip)', () => {
  const r = validateDraftsFile(roundTrip(goodFile()), NOW)
  assert.equal(r.ok, true)
  if (!r.ok) return
  const claim = r.file.answers[0]?.claims[0]
  assert.ok(claim?.occurredAt instanceof Date)
  assert.ok(claim?.expiresAt instanceof Date)
  assert.equal(claim?.dedupeKey, 'claim:scrum:41:0')
})

test('validateDraftsFile rejects anything that is not a file object', () => {
  for (const bad of [null, 'x', 5, [], undefined])
    assert.equal(validateDraftsFile(bad, NOW).ok, false)
  assert.equal(parseDraftsFileText('{not json', NOW).ok, false)
  assert.equal(parseDraftsFileText('', NOW).ok, false)
})

function mutated(fn: (f: Record<string, any>) => void): unknown {
  const f = roundTrip(goodFile()) as Record<string, any>
  fn(f)
  return f
}

test('validateDraftsFile rejects an unknown version', () => {
  assert.match(errorsOf(mutated((f) => (f['version'] = 2))).join('\n'), /version/)
})

test('validateDraftsFile rejects a file older than 24 hours and one from the future', () => {
  const old = new Date(NOW.getTime() + 24 * 3_600_000 + 1000)
  assert.match(errorsOf(roundTrip(goodFile()), old).join('\n'), /older than 24 hours/)
  const early = new Date(NOW.getTime() - 3_600_000)
  assert.match(errorsOf(roundTrip(goodFile()), early).join('\n'), /future/)
  const ok = new Date(NOW.getTime() + 24 * 3_600_000 - 1000)
  assert.equal(validateDraftsFile(roundTrip(goodFile()), ok).ok, true)
})

test('validateDraftsFile rejects a draft whose kind is not claim', () => {
  const e = errorsOf(mutated((f) => (f['answers'][0].claims[0].kind = 'fact')))
  assert.match(e.join('\n'), /kind is not "claim"/)
})

test('validateDraftsFile rejects trust confirmed, rejected and fact', () => {
  for (const t of ['confirmed', 'rejected', 'fact']) {
    const e = errorsOf(mutated((f) => (f['answers'][0].claims[0].trust = t)))
    assert.match(e.join('\n'), /trust is not/)
  }
})

test('validateDraftsFile rejects a source that is not press_answer', () => {
  const e = errorsOf(mutated((f) => (f['answers'][0].claims[0].source = 'gm_admin')))
  assert.match(e.join('\n'), /source is not "press_answer"/)
})

test('validateDraftsFile rejects a statement that does not start with he or his', () => {
  const e = errorsOf(
    mutated((f) => {
      f['answers'][0].claims[1].data.statement = 'I have a new stick'
      f['answers'][0].claims[1].summary = 'Player A says I have a new stick'
    }),
  )
  assert.match(e.join('\n'), /does not start with he or his/)
})

test('validateDraftsFile rejects a statement that starts with "he says"', () => {
  for (const st of ['he says his stick is new', 'he said that he moved', 'He claims he is back']) {
    const e = errorsOf(
      mutated((f) => {
        f['answers'][0].claims[1].data.statement = st
        f['answers'][0].claims[1].summary = `Player A says ${st}`
      }),
    )
    assert.match(e.join('\n'), /starts with "he says"/, st)
  }
})

test('validateDraftsFile rejects quotation marks and a too long statement', () => {
  const q = errorsOf(
    mutated((f) => {
      f['answers'][0].claims[1].data.statement = 'his "stick" is new'
      f['answers'][0].claims[1].summary = 'Player A says his "stick" is new'
    }),
  )
  assert.match(q.join('\n'), /quotation marks/)
  const long = errorsOf(
    mutated((f) => {
      f['answers'][0].claims[1].data.statement = `he ${'x'.repeat(170)}`
    }),
  )
  assert.match(long.join('\n'), /characters/)
})

test('validateDraftsFile rejects a stray GM decision, a bad summary and a wrong dedupe key', () => {
  assert.match(
    errorsOf(
      mutated(
        (f) => (f['answers'][0].claims[0].data.decision = { by: 'x', at: 'y', action: 'confirm' }),
      ),
    ).join('\n'),
    /GM decision/,
  )
  assert.match(
    errorsOf(mutated((f) => (f['answers'][0].claims[0].summary = 'Player A is great'))).join('\n'),
    /summary does not end/,
  )
  assert.match(
    errorsOf(mutated((f) => (f['answers'][0].claims[0].dedupeKey = 'claim:scrum:99:0'))).join('\n'),
    /dedupeKey/,
  )
})

test('validateDraftsFile rejects a subject that is not the speaker alone', () => {
  assert.match(
    errorsOf(mutated((f) => (f['answers'][0].claims[0].subjectPlayerIds = [7, 8]))).join('\n'),
    /subject/,
  )
  assert.match(
    errorsOf(mutated((f) => (f['answers'][0].claims[0].subjectPlayerIds = [8]))).join('\n'),
    /subject/,
  )
  assert.match(
    errorsOf(mutated((f) => (f['answers'][0].claims[0].subjectClub = true))).join('\n'),
    /subject/,
  )
})

test('validateDraftsFile rejects trust and result that disagree, and a wrong expiry', () => {
  assert.match(
    errorsOf(mutated((f) => (f['answers'][0].claims[0].trust = 'contradicted'))).join('\n'),
    /trust and result disagree/,
  )
  assert.match(
    errorsOf(mutated((f) => (f['answers'][0].claims[0].expiresAt = '2027-01-01T00:00:00Z'))).join(
      '\n',
    ),
    /expiresAt/,
  )
})

test('validateDraftsFile accepts a contradicted draft that is consistent', () => {
  const f = mutated((g) => {
    const c = g['answers'][0].claims[0]
    c.trust = 'contradicted'
    c.data.result = 'contradicted'
    c.data.contradictedAt = NOW.toISOString()
  })
  assert.equal(validateDraftsFile(f, NOW).ok, true)
})

test('validateDraftsFile rejects empty, duplicate, oversized and inconsistent answers', () => {
  assert.match(errorsOf(mutated((f) => (f['answers'] = []))).join('\n'), /no answers/)
  assert.match(
    errorsOf(mutated((f) => f['answers'].push(structuredClone(f['answers'][0])))).join('\n'),
    /twice/,
  )
  assert.match(
    errorsOf(mutated((f) => (f['answers'][0].source = 'reply'))).join('\n'),
    /source is not "scrum" or "interview"/,
  )
  assert.match(errorsOf(mutated((f) => (f['answers'][0].status = 'failed'))).join('\n'), /status/)
  assert.match(
    errorsOf(mutated((f) => (f['answers'][0].status = 'skipped'))).join('\n'),
    /skipped answer holds claims/,
  )
  assert.match(
    errorsOf(
      mutated((f) => {
        const c = f['answers'][0].claims[0]
        f['answers'][0].claims = [c, c, c, c]
      }),
    ).join('\n'),
    /more than 3 claims/,
  )
})

test('validateDraftsFile rejects bad totals and a runaway cost', () => {
  assert.match(errorsOf(mutated((f) => (f['costUsd'] = 99))).join('\n'), /costUsd/)
  assert.match(errorsOf(mutated((f) => (f['usage'].input_tokens = -1))).join('\n'), /usage/)
  assert.match(errorsOf(mutated((f) => delete f['usage'])).join('\n'), /usage/)
})

test('validateDraftsFile builds new objects: a stray field is not carried over', () => {
  const f = mutated((g) => {
    g['answers'][0].claims[0].extraField = 'x'
    g['answers'][0].claims[0].data.extraField = 'y'
  })
  const r = validateDraftsFile(f, NOW)
  assert.equal(r.ok, true)
  if (!r.ok) return
  const c = r.file.answers[0]?.claims[0] as unknown as Record<string, unknown>
  assert.equal('extraField' in c, false)
  assert.equal('extraField' in (c['data'] as object), false)
})

// ── buildDraftsFile ──────────────────────────────────────────────────────────

test('buildDraftsFile totals match the sum of the calls', () => {
  const calls = [
    { model: MODEL, usage: { input_tokens: 1000, output_tokens: 100 } },
    {
      model: 'claude-sonnet-5-5',
      usage: {
        input_tokens: 500,
        output_tokens: 50,
        cache_read_input_tokens: 200,
        cache_creation_input_tokens: 10,
      },
    },
  ]
  const f = buildDraftsFile({ now: NOW, model: MODEL, calls, answers: [] })
  assert.deepEqual(f.usage, {
    input_tokens: 1500,
    output_tokens: 150,
    cache_read_input_tokens: 200,
    cache_creation_input_tokens: 10,
  })
  assert.equal(f.calls, 2)
  const sum = calls.reduce((s, c) => s + costUsd(c.model, c.usage), 0)
  assert.ok(Math.abs(f.costUsd - sum) < 1e-6)
  assert.equal(f.generatedAt, NOW.toISOString())
  assert.equal(f.version, 1)
})

// ── runDryRun ────────────────────────────────────────────────────────────────

const ROSTER: PressRosterEntry[] = [
  { playerId: 7, name: 'Player A', gamertag: 'pa', pressLevel: 'full', aliases: [] },
  { playerId: 8, name: 'Player B', gamertag: 'pb', pressLevel: 'full', aliases: ['Beev'] },
  { playerId: 9, name: 'Player C', gamertag: 'pc', pressLevel: 'out', aliases: [] },
]

function row(over: Partial<ClaimAnswerRow> = {}): ClaimAnswerRow {
  return {
    source: 'scrum',
    answerId: 41,
    playerId: 7,
    night: '2026-11-29',
    at: AT,
    reporter: null,
    question: 'Where do you play now?',
    answer: 'I moved to defence last week. Been on IR for a while.',
    ...over,
  }
}

interface DryRig {
  calls: number
  logs: string[]
  deps: Parameters<typeof runDryRun>[0]
  evidenceCalls: number
}

function dryRig(
  rows: ClaimAnswerRow[],
  o: {
    json?: unknown
    fail?: boolean
    maxUsd?: number
    spend?: number
    evidence?: Map<number, ClaimEvidence>
    evidenceThrows?: boolean
  } = {},
): DryRig {
  const r: DryRig = { calls: 0, logs: [], deps: null as never, evidenceCalls: 0 }
  const call: ModelCall = () => {
    r.calls++
    if (o.fail) return Promise.reject(new Error('boom'))
    return Promise.resolve({
      json: o.json ?? {
        claims: [
          { statement: 'he has moved to defence', kind: 'position', position: 'D' },
          { statement: 'his stick is new', kind: 'none' },
        ],
      },
      refused: false,
      model: MODEL,
      usage: USAGE,
    })
  }
  const store: DryRunStore = {
    listAnswersToMine: () => Promise.resolve(rows),
    listPressRoster: () => Promise.resolve(ROSTER),
    monthNewsSpendUsd: () => Promise.resolve(o.spend ?? 0),
    loadClaimEvidence: (claims) => {
      r.evidenceCalls++
      if (o.evidenceThrows) return Promise.reject(new Error('db down'))
      return Promise.resolve(
        o.evidence ??
          new Map(claims.map((c) => [c.id, { gamesAfter: [], gamesBefore: [], totals: null }])),
      )
    },
  }
  r.deps = {
    call,
    now: () => NOW,
    log: (m) => r.logs.push(m),
    store,
    model: MODEL,
    monthlyLimitUsd: 20,
    maxUsd: o.maxUsd ?? DEFAULT_MAX_USD,
  }
  return r
}

test('dry run: one call per usable answer, drafts for the speaker, totals and costs filled', async () => {
  const r = dryRig([row(), row({ answerId: 42, playerId: 8, answer: 'We play fast. He won two.' })])
  const rep = await runDryRun(r.deps, { since: null, limit: 100 })
  assert.equal(r.calls, 2)
  assert.equal(rep.file.calls, 2)
  assert.equal(rep.file.answers.length, 2)
  assert.equal(rep.file.answers[0]?.claims.length, 2)
  assert.equal(rep.file.answers[0]?.claims[0]?.trust, 'claim')
  assert.deepEqual(rep.file.answers[0]?.claims[0]?.subjectPlayerIds, [7])
  assert.equal(rep.file.usage.input_tokens, 2000)
  assert.ok(Math.abs(rep.actualUsd - 2 * costUsd(MODEL, USAGE)) < 1e-6)
  assert.ok(rep.estimatedUsd > 0)
  assert.equal(rep.estimatedUsd, 2 * estimateCallUsd(MODEL))
  assert.equal(rep.lines.length, 4)
  assert.match(rep.lines[0] as string, /scrum answer 41/)
  // The file it wrote passes the apply gate.
  assert.equal(validateDraftsFile(roundTrip(rep.file), NOW).ok, true)
})

test('dry run: the same claim text for one player from a later answer is dropped, indexes stay 0, 1, ...', async () => {
  const r = dryRig([
    row(),
    row({ answerId: 43, reporter: null }),
    row({ answerId: 44, playerId: 8 }),
  ])
  const rep = await runDryRun(r.deps, { since: null, limit: 100 })
  assert.equal(r.calls, 3)
  assert.deepEqual(
    rep.file.answers.map((a) => a.claims.length),
    [2, 0, 2],
  )
  assert.equal(rep.file.answers[1]?.status, 'done')
  assert.equal(rep.duplicates, 2)
  assert.equal(rep.lines.length, 4)
  // Another player may have the same text.
  assert.deepEqual(rep.file.answers[2]?.claims[0]?.subjectPlayerIds, [8])
  assert.equal(validateDraftsFile(roundTrip(rep.file), NOW).ok, true)
})

test('dry run: a partly duplicate answer keeps the new claim at index 0 (the file stays valid)', async () => {
  const r = dryRig([row(), row({ answerId: 43 })])
  let n = 0
  const first = r.deps.call
  r.deps.call = (req) => {
    n++
    if (n === 2) {
      return Promise.resolve({
        json: {
          claims: [
            { statement: 'He has moved to defence.', kind: 'position', position: 'D' },
            { statement: 'his skates are new', kind: 'none' },
          ],
        },
        refused: false,
        model: MODEL,
        usage: USAGE,
      })
    }
    return first(req)
  }
  const rep = await runDryRun(r.deps, { since: null, limit: 100 })
  const second = rep.file.answers[1]
  assert.deepEqual(
    second?.claims.map((c) => c.dedupeKey),
    ['claim:scrum:43:0'],
  )
  assert.equal((second?.claims[0]?.data as unknown as ClaimData).statement, 'his skates are new')
  assert.equal(validateDraftsFile(roundTrip(rep.file), NOW).ok, true)
})

test('dry run: same gates as the live flow (crude, "out", no roster entry: no call, skipped)', async () => {
  const r = dryRig([
    row({ answerId: 1, answer: 'fuck yeah I moved to defence' }),
    row({ answerId: 2, playerId: 9 }),
    row({ answerId: 3, playerId: 99 }),
  ])
  const rep = await runDryRun(r.deps, { since: null, limit: 100 })
  assert.equal(r.calls, 0)
  assert.equal(rep.skipped, 3)
  assert.deepEqual(
    rep.file.answers.map((a) => a.status),
    ['skipped', 'skipped', 'skipped'],
  )
  assert.equal(rep.file.calls, 0)
  assert.equal(rep.file.costUsd, 0)
})

test('dry run: a failed call is not in the file, and its cost is still counted', async () => {
  const r = dryRig([row()], { json: 'not an object' })
  const rep = await runDryRun(r.deps, { since: null, limit: 100 })
  assert.deepEqual(rep.failed, [41])
  assert.equal(rep.file.answers.length, 0)
  assert.equal(rep.file.calls, 1)
  assert.ok(rep.actualUsd > 0)
  const t = dryRig([row()], { fail: true })
  const rep2 = await runDryRun(t.deps, { since: null, limit: 100 })
  assert.deepEqual(rep2.failed, [41])
  assert.equal(rep2.file.answers.length, 0)
})

test('dry run: an answer with no claim is "done" with 0 claims', async () => {
  const r = dryRig([row()], { json: { claims: [] } })
  const rep = await runDryRun(r.deps, { since: null, limit: 100 })
  assert.equal(rep.file.answers[0]?.status, 'done')
  assert.equal(rep.file.answers[0]?.claims.length, 0)
  assert.equal(r.evidenceCalls, 0)
})

test('dry run: the spend cap stops the calls, the rest is reported as not run', async () => {
  const one = costUsd(MODEL, USAGE)
  const perCall = estimateCallUsd(MODEL)
  const rows = [1, 2, 3, 4].map((i) => row({ answerId: i }))
  // Cap fits exactly two estimated calls after the first actual spend.
  const r = dryRig(rows, { maxUsd: one + perCall + 0.0001 })
  const rep = await runDryRun(r.deps, { since: null, limit: 100 })
  assert.equal(rep.stoppedBy, 'cap')
  assert.equal(r.calls, 2)
  assert.equal(rep.notRun, 2)
  assert.ok(rep.actualUsd <= one + perCall + 0.0001)
})

test('dry run: a cap below one call makes no call at all', async () => {
  const r = dryRig([row()], { maxUsd: 0.0001 })
  const rep = await runDryRun(r.deps, { since: null, limit: 100 })
  assert.equal(r.calls, 0)
  assert.equal(rep.stoppedBy, 'cap')
  assert.equal(rep.notRun, 1)
})

test('dry run: the month budget (80% of the limit) stops the calls', async () => {
  const r = dryRig([row()], { spend: 16 })
  const rep = await runDryRun(r.deps, { since: null, limit: 100 })
  assert.equal(r.calls, 0)
  assert.equal(rep.stoppedBy, 'budget')
})

test('dry run: a claim the data already contradicts is written contradicted', async () => {
  const game = (id: number) => ({
    matchId: id,
    playedAt: new Date(AT.getTime() + id * 3_600_000),
    position: 'center',
  })
  // The speaker says "defence" and played centre in both games after the claim.
  const ev = new Map<number, ClaimEvidence>([
    [1, { gamesAfter: [game(1), game(2)], gamesBefore: [], totals: null }],
    [2, { gamesAfter: [game(1), game(2)], gamesBefore: [], totals: null }],
  ])
  const r = dryRig([row()], { evidence: ev })
  const rep = await runDryRun(r.deps, { since: null, limit: 100 })
  const [pos, none] = rep.file.answers[0]?.claims ?? []
  assert.equal(pos?.trust, 'contradicted')
  const d = pos?.data as unknown as ClaimData
  assert.equal(d.result, 'contradicted')
  assert.equal(d.contradictedAt, NOW.toISOString())
  assert.equal(none?.trust, 'claim')
  assert.equal(validateDraftsFile(roundTrip(rep.file), NOW).ok, true)
})

test('dry run: an evidence read that fails leaves the claims unchecked', async () => {
  const r = dryRig([row()], { evidenceThrows: true })
  const rep = await runDryRun(r.deps, { since: null, limit: 100 })
  assert.equal(
    rep.file.answers[0]?.claims.every((c) => c.trust === 'claim'),
    true,
  )
  assert.ok(r.logs.some((l) => /first check not done/.test(l)))
})

test('dry run: the store type has no write method (it cannot write)', async () => {
  const r = dryRig([row()])
  const names = Object.keys(r.deps.store).sort()
  assert.deepEqual(names, [
    'listAnswersToMine',
    'listPressRoster',
    'loadClaimEvidence',
    'monthNewsSpendUsd',
  ])
})

// ── planApply and runApply ───────────────────────────────────────────────────

function fileOf(answers: DraftsAnswer[]): DraftsFile {
  return buildDraftsFile({
    now: NOW,
    model: MODEL,
    calls: [{ model: MODEL, usage: USAGE }],
    answers,
  })
}

const A41: DraftsAnswer = {
  source: 'scrum',
  answerId: 41,
  playerId: 7,
  status: 'done',
  claims: goodDrafts(),
}
const A42: DraftsAnswer = {
  source: 'interview',
  answerId: 42,
  playerId: 8,
  status: 'done',
  claims: goodDrafts({ source: 'interview', answerId: 42, playerId: 8 }),
}
const A43: DraftsAnswer = {
  source: 'scrum',
  answerId: 43,
  playerId: 8,
  status: 'skipped',
  claims: [],
}

test('planApply skips an answer that already has a marker', () => {
  const plan = planApply(
    fileOf([A41, A42]),
    [{ source: 'interview', answerId: 42, playerId: 8 }],
    ROSTER,
  )
  assert.equal(plan[0]?.action, 'skip')
  assert.match(plan[0]?.reason ?? '', /marker/)
  assert.equal(plan[1]?.action, 'apply')
})

test('planApply skips an answer whose speaker is now "out", off the roster, or another player', () => {
  const pend = [
    { source: 'scrum', answerId: 41, playerId: 7 },
    { source: 'interview', answerId: 42, playerId: 8 },
  ]
  const out = planApply(fileOf([A41, A42]), pend, [
    { playerId: 7, pressLevel: 'out' },
    { playerId: 8, pressLevel: 'easy' },
  ])
  assert.equal(out[0]?.action, 'skip')
  assert.match(out[0]?.reason ?? '', /Leave me out/)
  assert.equal(out[1]?.action, 'apply')
  const gone = planApply(fileOf([A41]), pend, [])
  assert.match(gone[0]?.reason ?? '', /roster/)
  const other = planApply(fileOf([A41]), [{ source: 'scrum', answerId: 41, playerId: 8 }], ROSTER)
  assert.match(other[0]?.reason ?? '', /another player/)
})

interface ApplyRig {
  store: ApplyStore
  inserted: MemoryEventDraft[][]
  markers: { source: string; answerId: number; status: string; claims: number }[]
  usage: Parameters<ApplyStore['recordNewsUsage']>[0][]
  order: string[]
}

function applyRig(
  pending: ClaimAnswerRow[],
  o: {
    roster?: PressRosterEntry[]
    failInsertFor?: number
    failUsage?: boolean
    stored?: ClaimStatementRow[]
    failList?: boolean
  } = {},
): ApplyRig {
  const r: ApplyRig = { store: null as never, inserted: [], markers: [], usage: [], order: [] }
  r.store = {
    listAnswersToMine: () => Promise.resolve(pending),
    listPressRoster: () => Promise.resolve(o.roster ?? ROSTER),
    listClaimStatements: () =>
      o.failList ? Promise.reject(new Error('read failed')) : Promise.resolve(o.stored ?? []),
    insertClaimEvents: (d) => {
      if (d[0] && (d[0].data as unknown as ClaimData).answerId === o.failInsertFor) {
        return Promise.reject(new Error('insert failed'))
      }
      r.inserted.push(d)
      r.order.push('insert')
      return Promise.resolve({ inserted: d.length, existing: 0 })
    },
    markClaimRun: (a) => {
      r.markers.push(a)
      r.order.push('marker')
      return Promise.resolve()
    },
    recordNewsUsage: (u) => {
      if (o.failUsage) return Promise.reject(new Error('usage failed'))
      r.usage.push(u)
      r.order.push('usage')
      return Promise.resolve()
    },
  }
  return r
}

const PENDING = [
  row({ source: 'scrum', answerId: 41, playerId: 7 }),
  row({ source: 'interview', answerId: 42, playerId: 8 }),
  row({ source: 'scrum', answerId: 43, playerId: 8 }),
]

test('apply writes exactly the rows of the file, the markers and ONE spend row (last)', async () => {
  const rig = applyRig(PENDING)
  const file = fileOf([A41, A42, A43])
  const rep = await runApply({ store: rig.store, log: () => undefined, now: () => NOW }, file)
  assert.equal(rep.refused, false)
  assert.equal(rep.applied, 3)
  assert.deepEqual(
    rig.inserted.flat().map((d) => d.dedupeKey),
    ['claim:scrum:41:0', 'claim:scrum:41:1', 'claim:interview:42:0', 'claim:interview:42:1'],
  )
  assert.deepEqual(rig.inserted[0], A41.claims)
  assert.deepEqual(
    rig.markers.map((m) => `${m.source}:${String(m.answerId)}:${m.status}:${String(m.claims)}`),
    ['scrum:41:done:2', 'interview:42:done:2', 'scrum:43:skipped:0'],
  )
  assert.equal(rig.usage.length, 1)
  assert.equal(rig.usage[0]?.purpose, 'write')
  assert.equal(rig.usage[0]?.jobId, null)
  assert.equal(rig.usage[0]?.inputTokens, file.usage.input_tokens)
  assert.equal(rig.usage[0]?.costUsd, file.costUsd)
  assert.equal(rig.order.at(-1), 'usage')
  assert.equal(rep.usageRecorded, true)
})

test('apply writes a "done" marker with 0 claims without inserting', async () => {
  const rig = applyRig(PENDING)
  const empty: DraftsAnswer = { ...A41, claims: [] }
  await runApply({ store: rig.store, log: () => undefined, now: () => NOW }, fileOf([empty]))
  assert.equal(rig.inserted.length, 0)
  assert.deepEqual(
    rig.markers.map((m) => m.status),
    ['done'],
  )
})

test('apply skips an answer that already has a marker or whose speaker is now "out"', async () => {
  const rig = applyRig([PENDING[1] as ClaimAnswerRow], {
    roster: [
      { playerId: 7, name: 'Player A', gamertag: 'pa', pressLevel: 'out', aliases: [] },
      { playerId: 8, name: 'Player B', gamertag: 'pb', pressLevel: 'full', aliases: [] },
    ],
  })
  const rep = await runApply(
    { store: rig.store, log: () => undefined, now: () => NOW },
    fileOf([A41, A42]),
  )
  assert.equal(rep.applied, 1)
  assert.deepEqual(
    rig.markers.map((m) => m.answerId),
    [42],
  )
  assert.deepEqual(
    rig.inserted.flat().map((d) => d.dedupeKey),
    ['claim:interview:42:0', 'claim:interview:42:1'],
  )
})

test('apply refuses and writes nothing when every answer already has a marker (second apply)', async () => {
  const rig = applyRig([]) // nothing pending: all are marked
  const rep = await runApply(
    { store: rig.store, log: () => undefined, now: () => NOW },
    fileOf([A41, A42]),
  )
  assert.equal(rep.refused, true)
  assert.equal(rig.inserted.length, 0)
  assert.equal(rig.markers.length, 0)
  assert.equal(rig.usage.length, 0)
})

test('apply: a failed insert leaves that answer without a marker and writes no spend row', async () => {
  const rig = applyRig(PENDING, { failInsertFor: 41 })
  const rep = await runApply(
    { store: rig.store, log: () => undefined, now: () => NOW },
    fileOf([A41, A42]),
  )
  assert.equal(rep.failures.length, 1)
  assert.match(rep.failures[0] as string, /scrum answer 41/)
  assert.deepEqual(
    rig.markers.map((m) => m.answerId),
    [42],
  )
  assert.equal(rig.usage.length, 0)
  assert.equal(rep.usageRecorded, false)
})

test('apply: a failed spend row is reported', async () => {
  const rig = applyRig(PENDING, { failUsage: true })
  const rep = await runApply(
    { store: rig.store, log: () => undefined, now: () => NOW },
    fileOf([A41]),
  )
  assert.equal(rep.usageRecorded, false)
  assert.match(rep.failures.join('\n'), /spend row/)
})

test('apply never calls the claims_extract switch or a model: the store has neither', () => {
  const rig = applyRig(PENDING)
  assert.deepEqual(Object.keys(rig.store).sort(), [
    'insertClaimEvents',
    'listAnswersToMine',
    'listClaimStatements',
    'listPressRoster',
    'markClaimRun',
    'recordNewsUsage',
  ])
})

test('apply skips a draft whose text the player already has, and still writes the marker', async () => {
  const rig = applyRig(PENDING, {
    // Different case, spacing and a trailing period: the same claim.
    stored: [{ playerId: 7, statement: ' He  has moved to DEFENCE. ' }],
  })
  const rep = await runApply(
    { store: rig.store, log: () => undefined, now: () => NOW },
    fileOf([A41]),
  )
  assert.deepEqual(
    rig.inserted.flat().map((d) => d.dedupeKey),
    ['claim:scrum:41:1'],
  )
  assert.equal(rep.claimsDuplicate, 1)
  assert.equal(rep.claimsInserted, 1)
  assert.deepEqual(
    rig.markers.map((m) => `${m.status}:${String(m.claims)}`),
    ['done:1'],
  )
  assert.equal(rep.usageRecorded, true)
})

test('apply: a stored claim of ANOTHER player does not block the draft', async () => {
  const rig = applyRig(PENDING, { stored: [{ playerId: 8, statement: 'he has moved to defence' }] })
  const rep = await runApply(
    { store: rig.store, log: () => undefined, now: () => NOW },
    fileOf([A41]),
  )
  assert.equal(rep.claimsDuplicate, 0)
  assert.equal(rig.inserted.flat().length, 2)
})

test('apply: the same text twice in one file (two answers, one player) is written once', async () => {
  const dup = goodDrafts({ source: 'scrum', answerId: 43, playerId: 7 })
  const a43: DraftsAnswer = {
    source: 'scrum',
    answerId: 43,
    playerId: 7,
    status: 'done',
    claims: dup,
  }
  const rig = applyRig([
    row({ source: 'scrum', answerId: 41, playerId: 7 }),
    row({ source: 'scrum', answerId: 43, playerId: 7 }),
  ])
  const rep = await runApply(
    { store: rig.store, log: () => undefined, now: () => NOW },
    fileOf([A41, a43]),
  )
  assert.deepEqual(
    rig.inserted.flat().map((d) => d.dedupeKey),
    ['claim:scrum:41:0', 'claim:scrum:41:1'],
  )
  assert.equal(rep.claimsDuplicate, 2)
  // Both answers are still marked done; the second one holds 0 claims.
  assert.deepEqual(
    rig.markers.map((m) => `${String(m.answerId)}:${m.status}:${String(m.claims)}`),
    ['41:done:2', '43:done:0'],
  )
})

test('apply: when the stored claims cannot be read, nothing is written', async () => {
  const rig = applyRig(PENDING, { failList: true })
  const rep = await runApply(
    { store: rig.store, log: () => undefined, now: () => NOW },
    fileOf([A41]),
  )
  assert.equal(rep.refused, true)
  assert.match(rep.failures.join('\n'), /could not read the claims already stored/)
  assert.equal(rig.inserted.length, 0)
  assert.equal(rig.markers.length, 0)
  assert.equal(rig.usage.length, 0)
})

// ── parseArgs ────────────────────────────────────────────────────────────────

test('parseArgs: dry run defaults and a safe spend cap', () => {
  const r = parseArgs([])
  assert.equal(r.ok, true)
  if (!r.ok || r.args.mode !== 'dry') return
  assert.equal(r.args.maxUsd, DEFAULT_MAX_USD)
  assert.equal(r.args.limit, 100)
  assert.equal(r.args.out, 'claims-drafts.json')
  assert.equal(r.args.since, null)
  assert.equal(r.args.force, false)
})

test('parseArgs: values, and the leading -- of pnpm is ignored', () => {
  const r = parseArgs([
    '--',
    '--since',
    '2026-11-01',
    '--limit',
    '10',
    '--max-usd',
    '0.5',
    '--out',
    'x.json',
  ])
  assert.equal(r.ok, true)
  if (!r.ok || r.args.mode !== 'dry') return
  assert.equal(r.args.since?.toISOString(), '2026-11-01T00:00:00.000Z')
  assert.equal(r.args.limit, 10)
  assert.equal(r.args.maxUsd, 0.5)
  assert.equal(r.args.out, 'x.json')
})

test('parseArgs: refuses bad values and unknown flags', () => {
  for (const argv of [
    ['--since', 'yesterday'],
    ['--since', '2026-13-45'],
    ['--limit', '0'],
    ['--limit', '9999'],
    ['--limit', 'ten'],
    ['--max-usd', '0'],
    ['--max-usd', '-1'],
    ['--max-usd', '50'],
    ['--max-usd', 'NaN'],
    ['--out'],
    ['--wat'],
    ['--from', 'f.json'],
  ]) {
    assert.equal(parseArgs(argv).ok, false, argv.join(' '))
  }
})

test('parseArgs: --apply needs --from and takes no dry-run flag', () => {
  const ok = parseArgs(['--apply', '--from', 'f.json'])
  assert.deepEqual(ok, { ok: true, args: { mode: 'apply', from: 'f.json' } })
  assert.equal(parseArgs(['--apply']).ok, false)
  assert.equal(parseArgs(['--apply', '--from', 'f.json', '--limit', '5']).ok, false)
  assert.equal(parseArgs(['--apply', '--from', 'f.json', '--max-usd', '1']).ok, false)
  assert.equal(parseArgs(['--apply', '--from', 'f.json', '--out', 'x']).ok, false)
})
