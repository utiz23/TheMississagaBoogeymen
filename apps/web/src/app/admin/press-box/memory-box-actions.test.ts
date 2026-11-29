import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import {
  MEMORY_NOTICE_TEXT,
  memoryNoticeFromQuery,
  setMemoryBox,
  type MemorySwitchDeps,
} from './memory-box-actions.ts'
import { maskedRow, parseJournalFilters, visibleCards } from './memory-data.ts'

const NOW = new Date('2026-11-29T12:00:00Z')
const ADMIN = { playerId: 2, name: 'Admin A' }

function form(fields: Record<string, string>): FormData {
  const f = new FormData()
  for (const [k, v] of Object.entries(fields)) f.set(k, v)
  return f
}

function fakes(admin = true) {
  const calls: string[] = []
  const saved: { on: boolean; actor: string; now: Date }[] = []
  const deps: MemorySwitchDeps = {
    requireAdmin: () => {
      calls.push('requireAdmin')
      return admin ? Promise.resolve(ADMIN) : Promise.reject(new Error('NEXT_REDIRECT'))
    },
    now: () => NOW,
    setMemoryToWritersWithAudit: (a) => {
      calls.push('setMemoryToWritersWithAudit')
      saved.push({ on: a.on, actor: a.actor.name, now: a.now })
      return Promise.resolve()
    },
  }
  return { deps, calls, saved }
}

void test('a non-admin call throws before any query runs', async () => {
  const f = fakes(false)
  await assert.rejects(setMemoryBox(form({ on: '1' }), f.deps), /NEXT_REDIRECT/)
  assert.deepEqual(f.calls, ['requireAdmin'])
  assert.equal(f.saved.length, 0)
})

void test('on=1 and on=0 each call the one logged query once, with the actor', async () => {
  const f = fakes()
  assert.deepEqual(await setMemoryBox(form({ on: '1' }), f.deps), { ok: true, code: 'mem_on' })
  assert.deepEqual(await setMemoryBox(form({ on: '0' }), f.deps), { ok: true, code: 'mem_off' })
  assert.deepEqual(f.saved, [
    { on: true, actor: 'Admin A', now: NOW },
    { on: false, actor: 'Admin A', now: NOW },
  ])
  assert.deepEqual(f.calls, [
    'requireAdmin',
    'setMemoryToWritersWithAudit',
    'requireAdmin',
    'setMemoryToWritersWithAudit',
  ])
})

void test('any other value is bad_input and writes nothing', async () => {
  const f = fakes()
  for (const fields of [{}, { on: '' }, { on: 'true' }, { on: '2' }, { off: '1' }]) {
    assert.deepEqual(await setMemoryBox(form(fields), f.deps), { ok: false, code: 'bad_input' })
  }
  assert.equal(f.saved.length, 0)
})

void test('MEMORY_NOTICE_TEXT has an entry for each result code, and only known codes pass', () => {
  for (const code of ['mem_on', 'mem_off', 'bad_input']) {
    assert.ok((MEMORY_NOTICE_TEXT[code] ?? '').length > 0)
    assert.equal(memoryNoticeFromQuery(code), code)
  }
  assert.equal(memoryNoticeFromQuery('<script>'), null)
  assert.equal(memoryNoticeFromQuery(undefined), null)
  assert.match(MEMORY_NOTICE_TEXT['mem_on']!, /ON/)
  assert.match(MEMORY_NOTICE_TEXT['mem_off']!, /OFF/)
})

void test('visibleCards: an out member is a hidden row with no name', () => {
  const roster = [
    { playerId: 1, name: 'Player A', pressLevel: 'full' as const },
    { playerId: 2, name: 'Player B', pressLevel: 'out' as const },
    { playerId: 3, name: 'Player C', pressLevel: 'easy' as const },
    { playerId: 4, name: 'Player D', pressLevel: 'full' as const },
  ]
  // The live level wins over the roster's: 4 moved to out, 2 moved back to full.
  const levels = new Map([
    [2, 'full' as const],
    [4, 'out' as const],
  ])
  const rows = visibleCards(roster, levels)
  assert.deepEqual(rows, [
    { kind: 'card', playerId: 1, name: 'Player A' },
    { kind: 'card', playerId: 2, name: 'Player B' },
    { kind: 'card', playerId: 3, name: 'Player C' },
    { kind: 'hidden', playerId: 4 },
  ])
  const hidden = visibleCards(roster, new Map())[1]!
  assert.equal(hidden.kind, 'hidden')
  assert.ok(!JSON.stringify(hidden).includes('Player B'))
})

void test('maskedRow hides a row that touches an out player', () => {
  const names = new Map([
    [1, 'Player A'],
    [2, 'Player B'],
  ])
  assert.deepEqual(maskedRow([1, 2], names, new Set([2])), { masked: true, subjects: [] })
  assert.deepEqual(maskedRow([1, 9], names, new Set([2])), {
    masked: false,
    subjects: ['Player A', 'player 9'],
  })
})

void test('journal filters accept known values only', () => {
  assert.deepEqual(parseJournalFilters({ player: '12', kind: 'gm_note', trust: 'fact' }), {
    playerId: 12,
    kind: 'gm_note',
    trust: 'fact',
  })
  assert.deepEqual(parseJournalFilters({ player: '0x', kind: 'nope', trust: ['bad'] }), {
    playerId: null,
    kind: null,
    trust: null,
  })
  assert.deepEqual(parseJournalFilters({}), { playerId: null, kind: null, trust: null })
})

void test('the server action wires the switch to the admin check and the logged query; the page shows it off by default', () => {
  const actions = readFileSync(new URL('./memory-actions.ts', import.meta.url), 'utf8')
  assert.match(actions, /^'use server'/)
  assert.match(actions, /setMemoryBox\(formData, \{\s*requireAdmin/)
  assert.match(actions, /setMemoryToWritersWithAudit/)
  const page = readFileSync(
    new URL('../../../components/press-box/memory.tsx', import.meta.url),
    'utf8',
  )
  assert.match(page, /d\.switchOn \? '0' : '1'/)
})
