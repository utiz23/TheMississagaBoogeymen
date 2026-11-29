import test from 'node:test'
import assert from 'node:assert/strict'
import {
  absenceLines,
  absenceNote,
  daysSinceNight,
  loadAbsence,
  nightKeyOf,
  nowWordProblems,
  type Absence,
} from './interview-absence.ts'

const OLD: Absence = {
  night: '2026-11-08',
  days: 21,
  club: { games: 31, wins: 17, losses: 12, otl: 2 },
}

void test('night key: nights run 6 am to 6 am Edmonton time; days since counts nights', () => {
  // 2026-11-29 02:05 Edmonton (09:05 UTC) is still the night of 11-28.
  assert.equal(nightKeyOf(new Date('2026-11-29T09:05:00.000Z')), '2026-11-28')
  assert.equal(nightKeyOf(new Date('2026-11-29T14:00:00.000Z')), '2026-11-29')
  assert.equal(daysSinceNight('2026-11-08', new Date('2026-11-29T14:00:00.000Z')), 21)
  assert.equal(daysSinceNight('2026-11-08', new Date('2026-11-29T09:05:00.000Z')), 20)
  assert.equal(daysSinceNight('2026-10-12', new Date('2026-10-13T03:00:00.000Z')), 0)
})

void test('loadAbsence: null for a fresh night (7 days or less), the club since for an old one', async () => {
  let reads = 0
  const st = {
    clubResultsAfterNight: () => {
      reads++
      return Promise.resolve({ games: 31, wins: 17, losses: 12, otl: 2 })
    },
  }
  const now = new Date('2026-11-29T14:00:00.000Z')
  assert.equal(await loadAbsence(st, '2026-11-22', now), null) // 7 days: still fresh
  assert.equal(reads, 0)
  const a = await loadAbsence(st, '2026-11-08', now)
  assert.deepEqual(a, OLD)
  assert.equal(reads, 1)
  // A failed count does not stop the interview: the absence stays, without the club part.
  const broken = { clubResultsAfterNight: () => Promise.reject(new Error('db down')) }
  assert.deepEqual(await loadAbsence(broken, '2026-11-08', now), { ...OLD, club: null })
})

void test('the time check: the note says how long ago, the club since; the prompt lines ban "tonight"', () => {
  const note = absenceNote(OLD, 'Joey Flopfish')
  assert.match(note, /Sunday, November 8, was 21 days ago/)
  assert.match(note, /It is not tonight/)
  assert.match(note, /31 games \(17-12-2\)/)
  assert.doesNotMatch(absenceNote({ ...OLD, club: null }, 'Joey Flopfish'), /Since then/)
  const lines = absenceLines(OLD, 'Joey Flopfish').join('\n')
  assert.match(lines, /absence or a return/)
  assert.match(lines, /never call it "tonight"/)
})

void test('now-words: an old night never talks in the present; a fresh night is not checked', () => {
  assert.equal(nowWordProblems('Tonight you scored four.', null).length, 0)
  for (const t of [
    'Tonight you scored four.',
    "Tonight's sheet says otherwise.",
    'Last night was loud.',
    'You were the story yesterday.',
    'A big week, this week.',
  ]) {
    assert.equal(nowWordProblems(t, OLD).length, 1, t)
  }
  assert.deepEqual(nowWordProblems('Your last game was three weeks back.', OLD), [])
})
