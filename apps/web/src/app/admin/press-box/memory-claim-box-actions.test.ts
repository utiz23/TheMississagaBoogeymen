import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import {
  CLAIM_NOTICE_OK,
  CLAIM_NOTICE_TEXT,
  addEventBox,
  claimNoticeFromQuery,
  decideClaimBox,
  setClaimSwitchBox,
  type ClaimBoxDeps,
} from './memory-claim-box-actions.ts'
import { buildClaimRows, claimCanDecide, claimEvidenceText } from './memory-data.ts'
import type { MemoryEvent } from '@eanhl/db/news'

const NOW = new Date('2026-11-30T12:00:00Z')
const ADMIN = { playerId: 2, name: 'Admin A' }

function form(fields: Record<string, string>): FormData {
  const f = new FormData()
  for (const [k, v] of Object.entries(fields)) f.set(k, v)
  return f
}

function fakes(opts: { admin?: boolean; throws?: boolean; code?: 'not_found' | 'out' } = {}) {
  const { admin = true, throws = false, code } = opts
  const calls: string[] = []
  const decided: unknown[] = []
  const added: unknown[] = []
  const switched: unknown[] = []
  const result = () =>
    code === undefined
      ? Promise.resolve({ ok: true as const, summary: 'x' })
      : Promise.resolve({ ok: false as const, code })
  const deps: ClaimBoxDeps = {
    requireAdmin: () => {
      calls.push('requireAdmin')
      return admin ? Promise.resolve(ADMIN) : Promise.reject(new Error('NEXT_REDIRECT'))
    },
    now: () => NOW,
    decideClaimWithAudit: (a) => {
      calls.push('decide')
      decided.push(a)
      return throws ? Promise.reject(new Error('relation does not exist')) : result()
    },
    addMemoryEventWithAudit: (a) => {
      calls.push('add')
      added.push(a)
      return throws ? Promise.reject(new Error('db down')) : result()
    },
    setClaimSwitchWithAudit: (a) => {
      calls.push('switch')
      switched.push(a)
      return throws ? Promise.reject(new Error('column does not exist')) : Promise.resolve()
    },
  }
  return { deps, calls, decided, added, switched }
}

const goodEvent = { player: '5', text: 'Joined the club in 2024.', importance: '3', days: '' }

void test('every action calls requireAdmin first and does nothing when it throws', async () => {
  const f = fakes({ admin: false })
  await assert.rejects(
    decideClaimBox(form({ id: '1', action: 'confirm' }), f.deps),
    /NEXT_REDIRECT/,
  )
  await assert.rejects(addEventBox(form(goodEvent), f.deps), /NEXT_REDIRECT/)
  await assert.rejects(
    setClaimSwitchBox(form({ part: 'extract', on: '1' }), f.deps),
    /NEXT_REDIRECT/,
  )
  assert.deepEqual(f.calls, ['requireAdmin', 'requireAdmin', 'requireAdmin'])
})

void test('decideClaimBox: confirm and reject call the one logged query with the actor', async () => {
  const f = fakes()
  assert.deepEqual(await decideClaimBox(form({ id: '41', action: 'confirm' }), f.deps), {
    ok: true,
    code: 'claim_confirmed',
  })
  assert.deepEqual(await decideClaimBox(form({ id: '41', action: 'reject' }), f.deps), {
    ok: true,
    code: 'claim_rejected',
  })
  assert.deepEqual(f.decided, [
    { eventId: 41, action: 'confirm', actor: ADMIN, now: NOW },
    { eventId: 41, action: 'reject', actor: ADMIN, now: NOW },
  ])
})

void test('decideClaimBox: unknown action or a non-integer id is bad_input and runs no query', async () => {
  const f = fakes()
  for (const fields of [
    {},
    { id: '1' },
    { action: 'confirm' },
    { id: '1', action: 'delete' },
    { id: '1', action: '' },
    { id: 'abc', action: 'confirm' },
    { id: '1.5', action: 'confirm' },
    { id: '-3', action: 'confirm' },
    { id: '0', action: 'confirm' },
    { id: '1e3', action: 'reject' },
    { id: '99999999999', action: 'reject' },
  ]) {
    assert.deepEqual(await decideClaimBox(form(fields), f.deps), { ok: false, code: 'bad_input' })
  }
  assert.equal(f.decided.length, 0)
})

void test('decideClaimBox: a query refusal and a query failure become fixed codes', async () => {
  const refused = fakes({ code: 'not_found' })
  assert.deepEqual(await decideClaimBox(form({ id: '1', action: 'confirm' }), refused.deps), {
    ok: false,
    code: 'not_found',
  })
  const broken = fakes({ throws: true })
  assert.deepEqual(await decideClaimBox(form({ id: '1', action: 'confirm' }), broken.deps), {
    ok: false,
    code: 'failed',
  })
})

void test('addEventBox: a good form calls the query once with one player', async () => {
  const f = fakes()
  assert.deepEqual(await addEventBox(form({ ...goodEvent, days: '30' }), f.deps), {
    ok: true,
    code: 'event_added',
  })
  assert.deepEqual(await addEventBox(form(goodEvent), f.deps), { ok: true, code: 'event_added' })
  assert.deepEqual(f.added, [
    {
      playerIds: [5],
      text: 'Joined the club in 2024.',
      importance: 3,
      expiresInDays: 30,
      actor: ADMIN,
      now: NOW,
    },
    {
      playerIds: [5],
      text: 'Joined the club in 2024.',
      importance: 3,
      expiresInDays: null,
      actor: ADMIN,
      now: NOW,
    },
  ])
})

void test('addEventBox rejects a missing player, bad text, a bad importance and bad days', async () => {
  const f = fakes()
  const cases: [Record<string, string>, string][] = [
    [{ ...goodEvent, player: '' }, 'bad_players'],
    [{ ...goodEvent, player: 'x' }, 'bad_players'],
    [{ text: goodEvent.text, importance: '3' }, 'bad_players'],
    [{ ...goodEvent, text: '' }, 'bad_text'],
    [{ ...goodEvent, text: '   ' }, 'bad_text'],
    [{ ...goodEvent, text: 'a'.repeat(241) }, 'bad_text'],
    [{ ...goodEvent, importance: '7' }, 'bad_input'],
    [{ ...goodEvent, importance: '0' }, 'bad_input'],
    [{ ...goodEvent, importance: '' }, 'bad_input'],
    [{ ...goodEvent, days: '366' }, 'bad_input'],
    [{ ...goodEvent, days: '-1' }, 'bad_input'],
    [{ ...goodEvent, days: '2.5' }, 'bad_input'],
  ]
  for (const [fields, code] of cases) {
    assert.deepEqual(
      await addEventBox(form(fields), f.deps),
      { ok: false, code },
      JSON.stringify(fields),
    )
  }
  assert.equal(f.added.length, 0)
  // Exactly 240 characters is fine.
  assert.equal((await addEventBox(form({ ...goodEvent, text: 'a'.repeat(240) }), f.deps)).ok, true)
})

void test('addEventBox: an "out" refusal and a failure map to fixed codes', async () => {
  assert.deepEqual(await addEventBox(form(goodEvent), fakes({ code: 'out' }).deps), {
    ok: false,
    code: 'out',
  })
  assert.deepEqual(await addEventBox(form(goodEvent), fakes({ throws: true }).deps), {
    ok: false,
    code: 'failed',
  })
})

void test('setClaimSwitchBox accepts only part extract|to_writers and on 0|1', async () => {
  const f = fakes()
  assert.deepEqual(await setClaimSwitchBox(form({ part: 'extract', on: '1' }), f.deps), {
    ok: true,
    code: 'claims_extract_on',
  })
  assert.deepEqual(await setClaimSwitchBox(form({ part: 'extract', on: '0' }), f.deps), {
    ok: true,
    code: 'claims_extract_off',
  })
  assert.deepEqual(await setClaimSwitchBox(form({ part: 'to_writers', on: '1' }), f.deps), {
    ok: true,
    code: 'claims_writers_on',
  })
  assert.deepEqual(await setClaimSwitchBox(form({ part: 'to_writers', on: '0' }), f.deps), {
    ok: true,
    code: 'claims_writers_off',
  })
  assert.equal(f.switched.length, 4)
  const before = f.switched.length
  for (const fields of [
    {},
    { part: 'extract' },
    { on: '1' },
    { part: 'master', on: '1' },
    { part: 'toWriters', on: '1' },
    { part: 'extract', on: 'true' },
    { part: 'extract', on: '2' },
    { part: 'extract', on: '' },
  ]) {
    assert.deepEqual(await setClaimSwitchBox(form(fields), f.deps), {
      ok: false,
      code: 'bad_input',
    })
  }
  assert.equal(f.switched.length, before)
})

void test('setClaimSwitchBox: migration 0092 not applied (the write throws) is a notice, not a crash', async () => {
  const f = fakes({ throws: true })
  assert.deepEqual(await setClaimSwitchBox(form({ part: 'extract', on: '1' }), f.deps), {
    ok: false,
    code: 'failed',
  })
  assert.match(CLAIM_NOTICE_TEXT['failed']!, /0092/)
})

void test('every notice code has fixed text; the text has no request field; unknown codes pass nothing', () => {
  for (const code of [
    'claim_confirmed',
    'claim_rejected',
    'event_added',
    'claims_extract_on',
    'claims_extract_off',
    'claims_writers_on',
    'claims_writers_off',
    'bad_input',
    'not_found',
    'not_a_claim',
    'bad_text',
    'crude',
    'bad_players',
    'out',
    'failed',
  ]) {
    assert.ok((CLAIM_NOTICE_TEXT[code] ?? '').length > 0, code)
    assert.equal(claimNoticeFromQuery(code), code)
    assert.ok(!/[{}$]/.test(CLAIM_NOTICE_TEXT[code]!), code)
  }
  assert.equal(claimNoticeFromQuery('<script>'), null)
  assert.equal(claimNoticeFromQuery('__proto__'), null)
  assert.equal(claimNoticeFromQuery(undefined), null)
  assert.ok(CLAIM_NOTICE_OK.has('claim_confirmed') && !CLAIM_NOTICE_OK.has('failed'))
})

// ── The claim rows ───────────────────────────────────────────────────────────

function claimEvent(over: Partial<MemoryEvent> & { id: number; subjects: number[] }): MemoryEvent {
  return {
    id: over.id,
    dedupeKey: `claim:scrum:${String(over.id)}:0`,
    kind: 'claim',
    source: 'press_answer',
    trust: over.trust ?? 'claim',
    occurredAt: NOW,
    night: '2026-11-29',
    matchId: null,
    gameTitleId: null,
    subjectPlayerIds: over.subjects,
    subjectClub: false,
    subjectReporter: null,
    summary: 'he plays defense now',
    data: {
      statement: 'he plays defense now',
      check: { kind: 'position', group: 'D' },
      sourceKind: 'scrum',
      answerId: 9,
      index: 0,
      reporter: null,
      result: 'contradicted',
      checkedAt: NOW.toISOString(),
      contradictedAt: NOW.toISOString(),
      evidence: { kind: 'position', claimed: 'D', played: ['F', 'F'] },
    },
    importance: 3,
    expiresAt: null,
  }
}

void test('buildClaimRows: null in is null out; a normal claim reads "<Name> says ..."', () => {
  assert.equal(buildClaimRows(null, new Map(), new Set()), null)
  assert.deepEqual(buildClaimRows([], new Map(), new Set()), [])
  const rows = buildClaimRows(
    [claimEvent({ id: 7, subjects: [1] })],
    new Map([[1, 'Player A']]),
    new Set(),
  )!
  assert.equal(rows.length, 1)
  const r = rows[0]!
  assert.equal(r.statement, 'Player A says he plays defense now')
  assert.equal(r.subject, 'Player A')
  assert.equal(r.result, 'contradicted')
  assert.equal(r.source, 'scrum')
  assert.equal(r.night, '2026-11-29')
  assert.equal(r.evidence, 'Said he plays D. Games after the claim: F, F.')
  assert.equal(r.masked, false)
  assert.equal(claimCanDecide(r), true)
})

void test('a claim about a "Leave me out" player is masked: no name, no text, no evidence, no action', () => {
  const rows = buildClaimRows(
    [claimEvent({ id: 8, subjects: [2] }), claimEvent({ id: 9, subjects: [] })],
    new Map([[2, 'Player B']]),
    new Set([2]),
  )!
  for (const r of rows) {
    assert.equal(r.masked, true)
    assert.equal(r.subject, null)
    assert.equal(r.statement, null)
    assert.equal(r.evidence, null)
    assert.equal(claimCanDecide(r), false)
    const json = JSON.stringify(r)
    assert.ok(!json.includes('Player B') && !json.includes('defense'))
  }
})

void test('claimEvidenceText covers the three checks and no evidence', () => {
  const base = claimEvent({ id: 1, subjects: [1] })
  const ev = (evidence: unknown) =>
    claimEvidenceText({ ...(base.data as Record<string, unknown>), evidence } as never)
  assert.equal(ev(null), null)
  assert.equal(
    ev({ kind: 'availability', playedBefore: 0 }),
    'No counted game in the 7 days before the claim.',
  )
  assert.equal(
    ev({ kind: 'availability', playedBefore: 2 }),
    'Played 2 counted games in the 7 days before the claim.',
  )
  assert.equal(
    ev({ kind: 'stat', stat: 'goals', claimed: 30, actual: 22 }),
    'Said 30 goals; the data shows 22.',
  )
  assert.equal(
    ev({ kind: 'position', claimed: 'G', played: [] }),
    'Said he plays G. Games after the claim: none yet.',
  )
})

void test('the server actions check the admin; the page and components wire the claim parts', () => {
  const actions = readFileSync(new URL('./memory-actions.ts', import.meta.url), 'utf8')
  assert.match(actions, /^'use server'/)
  for (const fn of ['decideClaimAction', 'addEventAction', 'setClaimSwitchAction']) {
    assert.match(actions, new RegExp(`export async function ${fn}`))
  }
  assert.match(actions, /requireAdmin: async \(\) => \{\s*const user = await requireAdmin\(\)/)
  const ui = readFileSync(
    new URL('../../../components/press-box/memory.tsx', import.meta.url),
    'utf8',
  )
  // Buttons only for a claim that is not masked; both journal rows and the Claims section.
  assert.match(ui, /claimCanDecide\(c\) && <ClaimButtons/)
  assert.match(ui, /r\.kind === 'claim' && !r\.masked/)
  assert.match(ui, /d\.claimSwitches\.extract/)
  assert.match(ui, /d\.claimSwitches\.toWriters/)
  const page = readFileSync(new URL('./memory/page.tsx', import.meta.url), 'utf8')
  assert.match(page, /await requireAdmin\(\)/)
  assert.match(page, /<ClaimsPanel d=\{d\} \/>/)
})
