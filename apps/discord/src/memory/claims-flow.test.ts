import test from 'node:test'
import assert from 'node:assert/strict'
import type { MemoryEventDraft } from '@eanhl/db/news'
import type { ClaimStatementRow } from '@eanhl/db/queries'
import type { Usage } from '../news/cost.ts'
import {
  claimDrafts,
  claimGate,
  finishClaimsForAnswer,
  type ClaimAnswer,
  type ClaimFlowDeps,
  type ClaimStore,
} from './claims-flow.ts'

const USAGE: Usage = { inputTokens: 100, outputTokens: 20 } as unknown as Usage
const AT = new Date('2026-11-30T03:00:00Z')

const ANSWER: ClaimAnswer = {
  source: 'scrum',
  answerId: 41,
  playerId: 7,
  night: '2026-11-29',
  at: AT,
  reporter: 'gord_pettibone' as never,
  question: 'Where do you play now?',
  answer: 'I moved to defence last week. Been on IR for a while.',
  usability: 'usable',
  isTest: false,
  refused: false,
  forbiddenNames: ['Guest X'],
}

interface Rig {
  deps: ClaimFlowDeps
  inserted: MemoryEventDraft[][]
  markers: { source: string; answerId: number; status: string; claims: number }[]
  calls: number
  recorded: number
  logs: string[]
}

function rig(
  o: {
    json?: unknown
    throws?: boolean
    switchOn?: boolean
    spend?: number
    level?: 'full' | 'easy' | 'out'
    noOwner?: boolean
    existing?: boolean
    stored?: ClaimStatementRow[]
    noList?: boolean
    listFails?: boolean
  } = {},
): Rig {
  const r: Rig = { deps: null as never, inserted: [], markers: [], calls: 0, recorded: 0, logs: [] }
  const store: ClaimStore = {
    claimSwitchOn: () => Promise.resolve(o.switchOn ?? true),
    insertClaimEvents: (d) => {
      r.inserted.push(d)
      return Promise.resolve(
        o.existing ? { inserted: 0, existing: d.length } : { inserted: d.length, existing: 0 },
      )
    },
    markClaimRun: (a) => {
      r.markers.push(a)
      return Promise.resolve()
    },
    ...(o.noList
      ? {}
      : {
          listClaimStatements: () =>
            o.listFails
              ? Promise.reject(new Error('read failed'))
              : Promise.resolve(o.stored ?? []),
        }),
    listPressRoster: () =>
      Promise.resolve(
        o.noOwner
          ? []
          : [
              {
                playerId: 7,
                name: 'Player A',
                gamertag: 'pa',
                pressLevel: o.level ?? 'full',
                aliases: [],
              },
              {
                playerId: 8,
                name: 'Player B',
                gamertag: 'pb',
                pressLevel: 'full',
                aliases: ['Beev'],
              },
            ],
      ),
    monthNewsSpendUsd: () => Promise.resolve(o.spend ?? 0),
  }
  r.deps = {
    call: (() => {
      r.calls++
      if (o.throws) return Promise.reject(new Error('boom'))
      return Promise.resolve({
        json: o.json ?? {
          claims: [
            { statement: 'he has moved to defence', kind: 'position', position: 'D' },
            { statement: 'he has been on IR', kind: 'availability' },
          ],
        },
        refused: false,
        model: 'm',
        usage: USAGE,
      })
    }) as never,
    now: () => AT,
    log: (m) => r.logs.push(m),
    store,
    monthlyLimitUsd: 10,
    record: () => {
      r.recorded++
      return Promise.resolve()
    },
  }
  return r
}

void test('claimDrafts: exact event fields', () => {
  const drafts = claimDrafts(ANSWER, { playerId: 7, name: 'Player A' }, [
    { statement: 'he has moved to defence', check: { kind: 'position', group: 'D' } },
    { statement: 'he has new gear', check: { kind: 'none' } },
  ])
  assert.equal(drafts.length, 2)
  const d = drafts[0]!
  assert.equal(d.kind, 'claim')
  assert.equal(d.source, 'press_answer')
  assert.equal(d.trust, 'claim')
  assert.equal(d.dedupeKey, 'claim:scrum:41:0')
  assert.equal(drafts[1]!.dedupeKey, 'claim:scrum:41:1')
  assert.equal(d.occurredAt, AT)
  assert.equal(d.night, '2026-11-29')
  assert.deepEqual(d.subjectPlayerIds, [7])
  assert.equal(d.subjectClub, false)
  assert.equal(d.subjectReporter, null)
  assert.equal(d.matchId, null)
  assert.equal(d.gameTitleId, null)
  assert.equal(d.summary, 'Player A says he has moved to defence')
  assert.equal(d.importance, 3)
  assert.equal(drafts[1]!.importance, 2)
  assert.equal(d.expiresAt!.getTime(), AT.getTime() + 30 * 86400_000)
  assert.deepEqual(d.data, {
    statement: 'he has moved to defence',
    check: { kind: 'position', group: 'D' },
    sourceKind: 'scrum',
    answerId: 41,
    index: 0,
    reporter: 'gord_pettibone',
    result: 'unchecked',
    checkedAt: null,
    contradictedAt: null,
    evidence: null,
  })
})

void test('claimDrafts: summary cut to 240', () => {
  const [d] = claimDrafts(ANSWER, { playerId: 7, name: 'Player A' }, [
    { statement: 'he ' + 'x'.repeat(157), check: { kind: 'none' } },
  ])
  assert.ok(d!.summary.length <= 240)
})

void test('claimGate', () => {
  const full = { pressLevel: 'full' as const }
  assert.equal(claimGate(ANSWER, full), 'ok')
  assert.equal(claimGate({ ...ANSWER, usability: 'joke' }, full), 'ineligible')
  assert.equal(claimGate({ ...ANSWER, usability: 'unusable' }, full), 'ineligible')
  assert.equal(claimGate({ ...ANSWER, isTest: true }, full), 'ineligible')
  assert.equal(claimGate({ ...ANSWER, refused: true }, full), 'ineligible')
  assert.equal(claimGate({ ...ANSWER, playerId: null }, full), 'ineligible')
  assert.equal(claimGate({ ...ANSWER, answer: 'what the fuck' }, full), 'skip')
  assert.equal(claimGate(ANSWER, { pressLevel: 'out' }), 'skip')
  assert.equal(claimGate(ANSWER, undefined), 'skip')
  assert.equal(claimGate(ANSWER, { pressLevel: 'easy' }), 'ok')
})

void test('usable answer: events inserted, marker done, cost recorded', async () => {
  const r = rig()
  const out = await finishClaimsForAnswer(r.deps, ANSWER)
  assert.deepEqual(out, { claims: 2 })
  assert.equal(r.calls, 1)
  assert.equal(r.recorded, 1)
  assert.equal(r.inserted[0]?.length, 2)
  assert.deepEqual(r.markers, [{ source: 'scrum', answerId: 41, status: 'done', claims: 2 }])
})

void test('zero claims: marker done with 0, nothing inserted', async () => {
  const r = rig({ json: { claims: [] } })
  const out = await finishClaimsForAnswer(r.deps, ANSWER)
  assert.deepEqual(out, { claims: 0 })
  assert.equal(r.inserted.length, 0)
  assert.deepEqual(r.markers, [{ source: 'scrum', answerId: 41, status: 'done', claims: 0 }])
})

void test('no call and no marker for joke, unusable, test, refused, no player id', async () => {
  for (const a of [
    { ...ANSWER, usability: 'joke' as const },
    { ...ANSWER, usability: 'unusable' as const },
    { ...ANSWER, isTest: true },
    { ...ANSWER, refused: true },
    { ...ANSWER, playerId: null },
  ]) {
    const r = rig()
    assert.equal(await finishClaimsForAnswer(r.deps, a), null)
    assert.equal(r.calls, 0)
    assert.equal(r.markers.length, 0)
    assert.equal(r.inserted.length, 0)
  }
})

void test('crude answer: no call, marker skipped', async () => {
  const r = rig()
  assert.equal(
    await finishClaimsForAnswer(r.deps, { ...ANSWER, answer: 'fuck this, I play D' }),
    null,
  )
  assert.equal(r.calls, 0)
  assert.deepEqual(r.markers, [{ source: 'scrum', answerId: 41, status: 'skipped', claims: 0 }])
})

void test('owner out or unknown: no call, marker skipped', async () => {
  for (const o of [{ level: 'out' as const }, { noOwner: true }]) {
    const r = rig(o)
    assert.equal(await finishClaimsForAnswer(r.deps, ANSWER), null)
    assert.equal(r.calls, 0)
    assert.deepEqual(r.markers, [{ source: 'scrum', answerId: 41, status: 'skipped', claims: 0 }])
  }
})

void test('switch off: no call, no marker', async () => {
  const r = rig({ switchOn: false })
  assert.equal(await finishClaimsForAnswer(r.deps, ANSWER), null)
  assert.equal(r.calls, 0)
  assert.equal(r.markers.length, 0)
})

void test('budget spent: no call, no marker, logged', async () => {
  const r = rig({ spend: 9 })
  assert.equal(await finishClaimsForAnswer(r.deps, ANSWER), null)
  assert.equal(r.calls, 0)
  assert.equal(r.markers.length, 0)
  assert.ok(r.logs.some((l) => l.includes('extras budget spent')))
})

void test('call throws: marker failed, no events, null, no throw', async () => {
  const r = rig({ throws: true })
  assert.equal(await finishClaimsForAnswer(r.deps, ANSWER), null)
  assert.equal(r.inserted.length, 0)
  assert.deepEqual(r.markers, [{ source: 'scrum', answerId: 41, status: 'failed', claims: 0 }])
})

void test('same answer twice: second insert adds no new rows', async () => {
  const r = rig({ existing: true })
  const out = await finishClaimsForAnswer(r.deps, ANSWER)
  assert.deepEqual(out, { claims: 0 })
})

void test('a teammate or forbidden name in a claim is dropped', async () => {
  const r = rig({
    json: {
      claims: [
        { statement: 'he plays with Beev', kind: 'none' },
        { statement: 'he plays with Guest X', kind: 'none' },
        { statement: 'he plays centre', kind: 'none' },
      ],
    },
  })
  const out = await finishClaimsForAnswer(r.deps, ANSWER)
  assert.deepEqual(out, { claims: 1 })
})

void test('store failure never throws', async () => {
  const r = rig()
  r.deps.store.insertClaimEvents = () => Promise.reject(new Error('db down'))
  assert.equal(await finishClaimsForAnswer(r.deps, ANSWER), null)
  assert.equal(r.markers.at(-1)?.status, 'failed')
})

// ── C17: one claim text per player ───────────────────────────────────────────

void test('flow: a claim the player already has (other answer, other case) is not stored; the other one is', async () => {
  const r = rig({ stored: [{ playerId: 7, statement: 'He has moved to defence.' }] })
  const out = await finishClaimsForAnswer(r.deps, ANSWER)
  assert.deepEqual(out, { claims: 1 })
  assert.equal(r.inserted.length, 1)
  assert.deepEqual(
    r.inserted[0]?.map((d) => d.dedupeKey),
    ['claim:scrum:41:1'],
  )
  assert.deepEqual(r.markers, [{ source: 'scrum', answerId: 41, status: 'done', claims: 1 }])
})

void test('flow: when every claim is a duplicate nothing is inserted, but the answer is marked done', async () => {
  const r = rig({
    stored: [
      { playerId: 7, statement: 'he has moved to defence' },
      { playerId: 7, statement: 'he has been on IR' },
    ],
  })
  const out = await finishClaimsForAnswer(r.deps, ANSWER)
  assert.deepEqual(out, { claims: 0 })
  assert.equal(r.inserted.length, 0)
  assert.deepEqual(r.markers, [{ source: 'scrum', answerId: 41, status: 'done', claims: 0 }])
})

void test('flow: a stored claim of another player does not block', async () => {
  const r = rig({ stored: [{ playerId: 8, statement: 'he has moved to defence' }] })
  const out = await finishClaimsForAnswer(r.deps, ANSWER)
  assert.deepEqual(out, { claims: 2 })
})

void test('flow: a store without the lookup (an old fake) still stores the claims', async () => {
  const r = rig({ noList: true })
  assert.deepEqual(await finishClaimsForAnswer(r.deps, ANSWER), { claims: 2 })
})

void test('flow: a failed lookup marks the answer failed and stores nothing (retried later)', async () => {
  const r = rig({ listFails: true })
  assert.equal(await finishClaimsForAnswer(r.deps, ANSWER), null)
  assert.equal(r.inserted.length, 0)
  assert.deepEqual(
    r.markers.map((m) => m.status),
    ['failed'],
  )
})
