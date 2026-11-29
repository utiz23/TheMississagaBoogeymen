import test from 'node:test'
import assert from 'node:assert/strict'
import { importGmNotes, type GmNoteInput } from './import-gm-notes.js'

const NOW = new Date('2026-11-20T18:00:00Z')
const never = (): boolean => false

function note(over: Partial<GmNoteInput> = {}): GmNoteInput {
  return {
    id: 5,
    playerId: 11,
    matchId: 700,
    night: '2026-11-18',
    note: 'Player A is a fan of the other team.',
    critical: false,
    status: 'active',
    isTest: false,
    createdAt: new Date('2026-11-19T04:00:00Z'),
    ...over,
  }
}

void test('an active note becomes a gm_note event', () => {
  const [e] = importGmNotes([note()], NOW, never)
  assert.ok(e)
  assert.equal(e.dedupeKey, 'gm_note:5')
  assert.equal(e.kind, 'gm_note')
  assert.equal(e.source, 'gm_note')
  assert.equal(e.trust, 'fact')
  assert.equal(e.importance, 3)
  assert.deepEqual(e.subjectPlayerIds, [11])
  assert.equal(e.subjectClub, false)
  assert.equal(e.summary, 'Player A is a fan of the other team.')
  assert.equal(e.night, '2026-11-18')
  assert.equal(e.matchId, 700)
  assert.deepEqual(e.data, { critical: false, matchId: 700, noteId: 5 })
})

void test('refused, cancelled and test notes give nothing', () => {
  const ev = importGmNotes(
    [
      note({ status: 'refused' }),
      note({ id: 6, status: 'cancelled' }),
      note({ id: 7, isTest: true }),
    ],
    NOW,
    never,
  )
  assert.deepEqual(ev, [])
})

void test('a crude note gives nothing', () => {
  assert.deepEqual(
    importGmNotes([note()], NOW, () => true),
    [],
  )
})

void test('a club-wide note has subjectClub true and no player', () => {
  const [e] = importGmNotes([note({ playerId: null })], NOW, never)
  assert.ok(e)
  assert.equal(e.subjectClub, true)
  assert.deepEqual(e.subjectPlayerIds, [])
})

void test('expiresAt is exactly 30 days after createdAt', () => {
  const [e] = importGmNotes([note()], NOW, never)
  assert.equal(e!.expiresAt!.getTime(), note().createdAt.getTime() + 30 * 24 * 60 * 60 * 1000)
})

void test('critical is carried in data', () => {
  const [e] = importGmNotes([note({ critical: true })], NOW, never)
  assert.equal(e!.data['critical'], true)
})

void test('a 400-char note is cut to 240', () => {
  const [e] = importGmNotes([note({ note: 'x'.repeat(400) })], NOW, never)
  assert.equal(e!.summary.length, 240)
})

void test('a note that already expired gives nothing', () => {
  const old = note({ createdAt: new Date('2026-10-01T04:00:00Z') })
  assert.deepEqual(importGmNotes([old], NOW, never), [])
})

void test('the crude check sees the note text', () => {
  const seen: string[] = []
  importGmNotes([note()], NOW, (t) => (seen.push(t), false))
  assert.deepEqual(seen, ['Player A is a fan of the other team.'])
})
