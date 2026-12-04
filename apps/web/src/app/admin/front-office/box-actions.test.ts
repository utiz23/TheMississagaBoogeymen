import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import type { ControlResult } from '@eanhl/db/queries'
import type { UndoResult } from '@eanhl/db/front-office'
import {
  FO_NOTICE_TEXT,
  addNoSignBox,
  abortTalkBox,
  clearNoSignBox,
  foNoticeFromQuery,
  freezeTalkBox,
  resumeTalkBox,
  setLimitsBox,
  setSwitchBox,
  undoTalkBox,
  reopenTalkBox,
  type FoBoxDeps,
} from './box-actions.ts'

/** Front office admin actions (plan task F13). Fakes only: no database, no network. */

const NOW = new Date('2026-12-20T18:00:00Z')
const ADMIN = { playerId: 2, name: 'Silky' }

function form(fields: Record<string, string>): FormData {
  const f = new FormData()
  for (const [k, v] of Object.entries(fields)) f.set(k, v)
  return f
}

interface Opts {
  admin?: boolean
  talk?: { playerId: number; gamertag: string; state: string } | null
  season?: number | null
  member?: boolean
  fail?: boolean
  control?: ControlResult
  undo?: UndoResult
  limits?: boolean
  cleared?: boolean
}

function fakes(o: Opts = {}) {
  const {
    admin = true,
    talk = { playerId: 8, gamertag: 'Player A', state: 'offered' },
    season = 5,
    member = true,
    fail = false,
    control = { ok: true, state: 'frozen' },
    undo = { ok: true, already: false, retiredContractId: 31, restoredContractId: 30 },
    limits = true,
    cleared = true,
  } = o
  const calls: string[] = []
  const writes: { kind: string; args: Record<string, unknown> }[] = []
  const write = <T>(kind: string, args: Record<string, unknown>, result: T): Promise<T> => {
    calls.push(kind)
    writes.push({ kind, args })
    return fail ? Promise.reject(new Error('db down')) : Promise.resolve(result)
  }
  const deps: FoBoxDeps = {
    requireAdmin: () => {
      calls.push('requireAdmin')
      return admin ? Promise.resolve(ADMIN) : Promise.reject(new Error('NEXT_REDIRECT'))
    },
    now: () => NOW,
    setSwitch: (a) => write('setSwitch', a, undefined),
    setLimits: (a) => write('setLimits', a, limits),
    findTalk: (id) => {
      calls.push(`findTalk:${String(id)}`)
      return fail ? Promise.reject(new Error('db down')) : Promise.resolve(talk)
    },
    freezeTalk: (a) => write('freezeTalk', a, control),
    resumeTalk: (a) => write('resumeTalk', a, control),
    abortTalk: (a) => write('abortTalk', a, control),
    undoTalk: (a, now) => write('undoTalk', { ...a, now }, undo),
    reopenTalk: (a) => write('reopenTalk', a, control),
    currentSeasonId: () => {
      calls.push('currentSeasonId')
      return Promise.resolve(season)
    },
    isRosterMember: (id) => {
      calls.push(`isRosterMember:${String(id)}`)
      return Promise.resolve(member)
    },
    setNoSign: (a) => write('setNoSign', a, undefined),
    clearNoSign: (a) => write('clearNoSign', a, cleared),
  }
  return { deps, calls, writes }
}

// ── the admin check comes first, always ──────────────────────────────────────

const ALL: [string, (f: FormData, d: FoBoxDeps) => Promise<unknown>, Record<string, string>][] = [
  ['setSwitch', setSwitchBox, { which: 'talks_on', on: '1' }],
  ['setLimits', setLimitsBox, { talkCapUsd: '1.25', monthCapUsd: '10', roundCap: '8' }],
  ['freeze', freezeTalkBox, { talkId: '4' }],
  ['resume', resumeTalkBox, { talkId: '4' }],
  ['abort', abortTalkBox, { talkId: '4' }],
  ['undo', undoTalkBox, { talkId: '4', confirmName: '' }],
  ['reopen', reopenTalkBox, { talkId: '4', confirmName: '' }],
  ['addNoSign', addNoSignBox, { playerId: '8', note: 'walks' }],
  ['clearNoSign', clearNoSignBox, { playerId: '8' }],
]

for (const [name, box, fields] of ALL) {
  void test(`${name}: a non-admin call throws before any query runs`, async () => {
    const f = fakes({ admin: false })
    await assert.rejects(box(form(fields), f.deps), /NEXT_REDIRECT/)
    assert.deepEqual(f.calls, ['requireAdmin'])
  })

  void test(`${name}: a database error is a fixed notice, never a thrown error or an ok`, async () => {
    const f = fakes({ fail: true })
    const r = (await box(form(fields), f.deps)) as { ok: boolean; code: string }
    assert.equal(r.ok, false)
    assert.equal(r.code, 'db_error')
  })
}

// ── switches ─────────────────────────────────────────────────────────────────

void test('a switch writes exactly the named switch with the actor and the time', async () => {
  const f = fakes()
  for (const which of ['talks_on', 'goals_on', 'deadline_on']) {
    for (const on of ['1', '0']) {
      const r = await setSwitchBox(form({ which, on }), f.deps)
      assert.deepEqual(r, { ok: true, code: `sw_${which}_${on === '1' ? 'on' : 'off'}` })
    }
  }
  assert.equal(f.writes.length, 6)
  assert.deepEqual(f.writes[0], {
    kind: 'setSwitch',
    args: { which: 'talks_on', on: true, actor: ADMIN, now: NOW },
  })
  assert.equal(f.writes[1]?.args.on, false)
})

void test('an unknown switch or a value that is not 0 or 1 is bad_input and writes nothing', async () => {
  const f = fakes()
  for (const fields of [
    {},
    { which: 'talks_on' },
    { on: '1' },
    { which: 'memory_on', on: '1' },
    { which: 'talks_on', on: 'true' },
    { which: 'talks_on', on: '' },
    { which: 'TALKS_ON', on: '1' },
    { which: "talks_on'; drop table x;--", on: '1' },
  ]) {
    assert.deepEqual(await setSwitchBox(form(fields), f.deps), { ok: false, code: 'bad_input' })
  }
  assert.equal(f.writes.length, 0)
})

// ── limits ───────────────────────────────────────────────────────────────────

void test('limits: valid numbers are written once', async () => {
  const f = fakes()
  const r = await setLimitsBox(
    form({ talkCapUsd: '1.25', monthCapUsd: '10', roundCap: '8' }),
    f.deps,
  )
  assert.deepEqual(r, { ok: true, code: 'limits_saved' })
  assert.deepEqual(f.writes[0]?.args, {
    talkCapUsd: 1.25,
    monthCapUsd: 10,
    roundCap: 8,
    actor: ADMIN,
    now: NOW,
  })
})

void test('limits: anything outside the database ranges or not a plain number is bad_input', async () => {
  const f = fakes()
  const ok = { talkCapUsd: '1.25', monthCapUsd: '10', roundCap: '8' }
  for (const bad of [
    { talkCapUsd: '-1' },
    { talkCapUsd: '100.01' },
    { talkCapUsd: '1.255' },
    { talkCapUsd: '1e2' },
    { talkCapUsd: '' },
    { talkCapUsd: 'abc' },
    { monthCapUsd: '1000.01' },
    { monthCapUsd: '-5' },
    { roundCap: '0' },
    { roundCap: '31' },
    { roundCap: '2.5' },
    { roundCap: '' },
  ]) {
    assert.deepEqual(await setLimitsBox(form({ ...ok, ...bad }), f.deps), {
      ok: false,
      code: 'bad_input',
    })
  }
  assert.deepEqual(await setLimitsBox(form({ monthCapUsd: '10' }), f.deps), {
    ok: false,
    code: 'bad_input',
  })
  assert.equal(f.writes.length, 0)
})

void test('limits: a missing settings row is a notice, not a success', async () => {
  const f = fakes({ limits: false })
  assert.deepEqual(
    await setLimitsBox(form({ talkCapUsd: '1', monthCapUsd: '10', roundCap: '8' }), f.deps),
    { ok: false, code: 'no_settings' },
  )
})

// ── freeze, resume, abort ────────────────────────────────────────────────────

void test('freeze, resume and abort call their query with the talk id, the actor and the time', async () => {
  const f = fakes()
  assert.deepEqual(await freezeTalkBox(form({ talkId: '4' }), f.deps), { ok: true, code: 'frozen' })
  assert.deepEqual(await resumeTalkBox(form({ talkId: '4' }), f.deps), {
    ok: true,
    code: 'resumed',
  })
  assert.deepEqual(await abortTalkBox(form({ talkId: '4' }), f.deps), { ok: true, code: 'aborted' })
  assert.deepEqual(
    f.writes.map((w) => w.kind),
    ['freezeTalk', 'resumeTalk', 'abortTalk'],
  )
  assert.deepEqual(f.writes[0]?.args, { talkId: 4, actor: ADMIN, now: NOW })
})

void test('a refused control (wrong state, no such talk) is a notice with the matching code', async () => {
  const wrong = fakes({ control: { ok: false, code: 'wrong_state' } })
  assert.deepEqual(await freezeTalkBox(form({ talkId: '4' }), wrong.deps), {
    ok: false,
    code: 'wrong_state',
  })
  const gone = fakes({ control: { ok: false, code: 'not_found' } })
  assert.deepEqual(await abortTalkBox(form({ talkId: '4' }), gone.deps), {
    ok: false,
    code: 'not_found',
  })
})

void test('a talk id that is not a plain positive whole number is bad_input with no query', async () => {
  const f = fakes()
  for (const talkId of ['', 'x', '0', '-3', '1.5', '1e3', '12345678901', ' 4', '4 ']) {
    for (const box of [freezeTalkBox, resumeTalkBox, abortTalkBox]) {
      assert.deepEqual(await box(form({ talkId }), f.deps), { ok: false, code: 'bad_input' })
    }
    assert.deepEqual(await undoTalkBox(form({ talkId, confirmName: 'x' }), f.deps), {
      ok: false,
      code: 'bad_input',
    })
  }
  assert.deepEqual(
    f.calls.filter((c) => c !== 'requireAdmin'),
    [],
  )
})

// ── undo, and FO3 (type the name on your own deal) ───────────────────────────

void test("undo of someone else's deal needs no name and calls the undo once", async () => {
  const f = fakes({ talk: { playerId: 8, gamertag: 'Player A', state: 'executed' } })
  const r = await undoTalkBox(form({ talkId: '4', confirmName: '' }), f.deps)
  assert.deepEqual(r, { ok: true, code: 'undone' })
  assert.deepEqual(f.writes[0], {
    kind: 'undoTalk',
    args: { talkId: 4, actor: ADMIN, now: NOW },
  })
})

void test('FO3: undo of your OWN deal asks for the typed name; a wrong or empty name changes nothing', async () => {
  const own = { playerId: ADMIN.playerId, gamertag: 'Silky', state: 'executed' }
  for (const typed of ['', 'Silk', 'Player A', 'Silky Joker', '   ']) {
    const f = fakes({ talk: own })
    assert.deepEqual(await undoTalkBox(form({ talkId: '4', confirmName: typed }), f.deps), {
      ok: false,
      code: 'name_mismatch',
    })
    assert.equal(f.writes.length, 0)
  }
})

void test('FO3: the typed name matches ignoring case and extra spaces, then the undo runs', async () => {
  const own = { playerId: ADMIN.playerId, gamertag: 'Silky', state: 'executed' }
  for (const typed of ['Silky', 'silky', '  SILKY ']) {
    const f = fakes({ talk: own })
    assert.deepEqual(await undoTalkBox(form({ talkId: '4', confirmName: typed }), f.deps), {
      ok: true,
      code: 'undone',
    })
    assert.equal(f.writes.length, 1)
  }
})

void test('undo is refused when the talk is not an executed deal (nothing is undone)', async () => {
  for (const state of ['open', 'offered', 'accepted', 'cancelled', 'overridden', 'blocked']) {
    const f = fakes({ talk: { playerId: 8, gamertag: 'Player A', state } })
    assert.deepEqual(await undoTalkBox(form({ talkId: '4', confirmName: '' }), f.deps), {
      ok: false,
      code: 'not_executed',
    })
    assert.equal(f.writes.length, 0)
  }
  const f = fakes({ talk: null })
  assert.deepEqual(await undoTalkBox(form({ talkId: '4', confirmName: '' }), f.deps), {
    ok: false,
    code: 'not_found',
  })
})

void test("undo: the query's own refusals and the repeat are shown as fixed notices", async () => {
  const exec = { playerId: 8, gamertag: 'Player A', state: 'executed' }
  for (const code of ['not_found', 'not_executed', 'not_current', 'base_unavailable'] as const) {
    const f = fakes({ talk: exec, undo: { ok: false, code } })
    assert.deepEqual(await undoTalkBox(form({ talkId: '4', confirmName: '' }), f.deps), {
      ok: false,
      code,
    })
  }
  const again = fakes({
    talk: { ...exec, state: 'reversed' },
    undo: { ok: true, already: true, retiredContractId: 31, restoredContractId: 30 },
  })
  assert.deepEqual(await undoTalkBox(form({ talkId: '4', confirmName: '' }), again.deps), {
    ok: true,
    code: 'undone_already',
  })
})

// ── do not sign ──────────────────────────────────────────────────────────────

void test('do not sign: needs a running season and a team member; the note is trimmed, a blank note is null', async () => {
  const f = fakes()
  assert.deepEqual(
    await addNoSignBox(form({ playerId: '8', note: '  walks in free agency  ' }), f.deps),
    {
      ok: true,
      code: 'no_sign_added',
    },
  )
  assert.deepEqual(f.writes[0]?.args, {
    playerId: 8,
    clubSeasonId: 5,
    note: 'walks in free agency',
    actor: ADMIN,
    now: NOW,
  })
  await addNoSignBox(form({ playerId: '8', note: '   ' }), f.deps)
  assert.equal(f.writes[1]?.args.note, null)
  await addNoSignBox(form({ playerId: '8' }), f.deps)
  assert.equal(f.writes[2]?.args.note, null)

  const noSeason = fakes({ season: null })
  assert.deepEqual(await addNoSignBox(form({ playerId: '8' }), noSeason.deps), {
    ok: false,
    code: 'no_season',
  })
  const guest = fakes({ member: false })
  assert.deepEqual(await addNoSignBox(form({ playerId: '8' }), guest.deps), {
    ok: false,
    code: 'not_member',
  })
  assert.equal(noSeason.writes.length + guest.writes.length, 0)
})

void test('do not sign: a bad player id or a note over 500 characters is bad_input with no query', async () => {
  const f = fakes()
  for (const fields of [
    { playerId: '' },
    { playerId: 'x' },
    { playerId: '0' },
    { playerId: '8', note: 'x'.repeat(501) },
  ]) {
    assert.deepEqual(await addNoSignBox(form(fields), f.deps), { ok: false, code: 'bad_input' })
  }
  assert.deepEqual(
    f.calls.filter((c) => c !== 'requireAdmin'),
    [],
  )
  assert.equal(
    (await addNoSignBox(form({ playerId: '8', note: 'x'.repeat(500) }), f.deps)).ok,
    true,
  )
})

void test('clear do not sign: removes the flag of the running season; nothing to remove is a notice', async () => {
  const f = fakes()
  assert.deepEqual(await clearNoSignBox(form({ playerId: '8' }), f.deps), {
    ok: true,
    code: 'no_sign_cleared',
  })
  assert.deepEqual(f.writes[0]?.args, { playerId: 8, clubSeasonId: 5, actor: ADMIN, now: NOW })
  const none = fakes({ cleared: false })
  assert.deepEqual(await clearNoSignBox(form({ playerId: '8' }), none.deps), {
    ok: false,
    code: 'no_sign_missing',
  })
  assert.deepEqual(await clearNoSignBox(form({ playerId: 'x' }), f.deps), {
    ok: false,
    code: 'bad_input',
  })
})

// ── reopen talks (and FO3 on your own player) ────────────────────────────────

void test('reopen: only a reversed or overridden talk; the query gets the talk id, the actor and the time', async () => {
  for (const state of ['reversed', 'overridden']) {
    const f = fakes({
      talk: { playerId: 8, gamertag: 'Player A', state },
      control: { ok: true, state: 'cancelled' },
    })
    assert.deepEqual(await reopenTalkBox(form({ talkId: '4' }), f.deps), {
      ok: true,
      code: 'reopened',
    })
    assert.deepEqual(f.writes, [
      { kind: 'reopenTalk', args: { talkId: 4, actor: ADMIN, now: NOW } },
    ])
  }
  for (const state of ['open', 'offered', 'accepted', 'executed', 'cancelled', 'frozen', 'ended']) {
    const f = fakes({ talk: { playerId: 8, gamertag: 'Player A', state } })
    assert.deepEqual(await reopenTalkBox(form({ talkId: '4' }), f.deps), {
      ok: false,
      code: 'wrong_state',
    })
    assert.deepEqual(f.writes, [], state)
  }
  const gone = fakes({ talk: null })
  assert.deepEqual(await reopenTalkBox(form({ talkId: '4' }), gone.deps), {
    ok: false,
    code: 'not_found',
  })
  const refused = fakes({
    talk: { playerId: 8, gamertag: 'Player A', state: 'reversed' },
    control: { ok: false, code: 'wrong_state' },
  })
  assert.deepEqual(await reopenTalkBox(form({ talkId: '4' }), refused.deps), {
    ok: false,
    code: 'wrong_state',
  })
})

void test('FO3: reopening your OWN player asks for the typed name; a wrong or empty name changes nothing', async () => {
  const own = { playerId: ADMIN.playerId, gamertag: 'Silky Joker', state: 'overridden' }
  for (const typed of ['', 'Someone Else', null]) {
    const f = fakes({ talk: own })
    const fields: Record<string, string> = { talkId: '4' }
    if (typed !== null) fields.confirmName = typed
    assert.deepEqual(await reopenTalkBox(form(fields), f.deps), {
      ok: false,
      code: 'name_mismatch',
    })
    assert.deepEqual(f.writes, [])
  }
  const f = fakes({ talk: own, control: { ok: true, state: 'cancelled' } })
  assert.deepEqual(
    await reopenTalkBox(form({ talkId: '4', confirmName: '  silky   JOKER ' }), f.deps),
    {
      ok: true,
      code: 'reopened',
    },
  )
  assert.equal(f.writes.length, 1)
})

// ── notice texts ─────────────────────────────────────────────────────────────

void test('every notice code has a fixed text and only known codes pass the query filter', () => {
  const codes = Object.keys(FO_NOTICE_TEXT)
  assert.ok(codes.length >= 20)
  for (const code of codes) {
    assert.ok((FO_NOTICE_TEXT[code] ?? '').length > 10, code)
    assert.equal(foNoticeFromQuery(code), code)
  }
  for (const code of [
    'sw_talks_on_on',
    'sw_goals_on_off',
    'sw_deadline_on_on',
    'frozen',
    'resumed',
    'aborted',
    'undone',
    'undone_already',
    'reopened',
    'limits_saved',
    'no_sign_added',
    'no_sign_cleared',
    'name_mismatch',
    'db_error',
    'bad_input',
    'wrong_state',
    'not_executed',
  ]) {
    assert.ok(codes.includes(code), `missing text for ${code}`)
  }
  assert.equal(foNoticeFromQuery('<script>alert(1)</script>'), null)
  assert.equal(foNoticeFromQuery('constructor'), null)
  assert.equal(foNoticeFromQuery('__proto__'), null)
  assert.equal(foNoticeFromQuery(undefined), null)
})

void test('notice texts hold nothing from the request: they are constants with no placeholders', () => {
  for (const text of Object.values(FO_NOTICE_TEXT)) {
    assert.ok(!/\$\{|\{\w+\}|%s/.test(text))
  }
})

// ── wiring ───────────────────────────────────────────────────────────────────

void test('the server action file is a use-server file that wires every box to the real admin check and the real queries', () => {
  const src = readFileSync(new URL('./actions.ts', import.meta.url), 'utf8')
  assert.match(src, /^'use server'/)
  assert.match(src, /requireAdmin/)
  for (const q of [
    'setFoSwitch',
    'setFoLimits',
    'freezeTalk',
    'resumeTalk',
    'abortTalk',
    'undoOfficeDeal',
    'reopenTalk',
    'setNoSign',
    'clearNoSign',
  ]) {
    assert.match(src, new RegExp(`\\b${q}\\b`), q)
  }
  for (const box of [
    'setSwitchBox',
    'setLimitsBox',
    'freezeTalkBox',
    'resumeTalkBox',
    'abortTalkBox',
    'undoTalkBox',
    'reopenTalkBox',
    'addNoSignBox',
    'clearNoSignBox',
  ]) {
    assert.match(src, new RegExp(`${box}\\(formData, deps\\)`), box)
  }
  // a use-server file exports only async functions
  for (const line of src.split('\n').filter((l) => l.startsWith('export '))) {
    assert.match(line, /^export async function \w+Action\(formData: FormData\): Promise<void>/)
  }
})

void test('the page and its parts never read or show the talk snapshot (a private value)', () => {
  const files = [
    './page.tsx',
    './reads.ts',
    './data.ts',
    './actions.ts',
    './box-actions.ts',
    '../../../components/front-office/switches.tsx',
    '../../../components/front-office/talks.tsx',
    '../../../components/front-office/no-sign.tsx',
  ]
  for (const f of files) {
    const src = readFileSync(new URL(f, import.meta.url), 'utf8')
    assert.ok(!/snapshot/i.test(src), `${f} mentions the snapshot`)
  }
})

void test('FO3: the site name confirms too (the gamertag differs)', async () => {
  const own = {
    playerId: ADMIN.playerId,
    gamertag: 'silkyjoker85',
    name: 'Silky',
    state: 'executed',
  }
  for (const typed of ['Silky', 'silkyjoker85']) {
    const f = fakes({ talk: own })
    assert.deepEqual(await undoTalkBox(form({ talkId: '4', confirmName: typed }), f.deps), {
      ok: true,
      code: 'undone',
    })
  }
  const f = fakes({ talk: own })
  assert.deepEqual(await undoTalkBox(form({ talkId: '4', confirmName: 'Silk' }), f.deps), {
    ok: false,
    code: 'name_mismatch',
  })
})
