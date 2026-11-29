import test from 'node:test'
import assert from 'node:assert/strict'
import type { NewsFacts } from '@eanhl/db/news'
import {
  INTERVIEW_MAX_EITHER_OR,
  eitherOrCount,
  eitherOrProblems,
  followUpNumberProblems,
  isEitherOr,
  numberBundles,
  shapeLines,
} from './interview-shape.ts'

/** The two facts interview 7 mixed up: a 3-game goal streak, and one game's shots (16 for, 21 against). */
const facts = {
  games: [
    {
      matchId: 3417,
      scoreFor: 5,
      scoreAgainst: 2,
      team: { shotsFor: 16, shotsAgainst: 21 },
      players: [
        {
          name: 'Joey Flopfish',
          goals: 2,
          shots: 5,
          streaks: [{ kind: 'goal-streak', length: 3 }],
          seasonTotals: { goals: 30, assists: 59, points: 89, games: 60 },
        },
      ],
    },
  ],
  records: [{ stat: 'goals', value: 628, title: 'NHL 23' }],
} as unknown as NewsFacts

void test('either-or: a question mark sentence with "or", or "whether ... or"', () => {
  assert.equal(
    isEitherOr('Was that proof of nerve, or twelve misses dressed up as pressure?'),
    true,
  )
  assert.equal(isEitherOr('Tell me whether it was skill or luck.'), true)
  assert.equal(isEitherOr('Take me back to that third goal. What did you see?'), false)
  assert.equal(isEitherOr('How did the move to defence change your game?'), false)
  assert.equal(isEitherOr('For a record chase, what is next?'), false) // "for" is not "or"
})

void test('either-or cap: the third either-or question is a problem; an open one never is', () => {
  const two = [
    { question: 'Skill, or luck?' },
    { question: 'Proof or a hot hand?' },
    { question: 'How did you feel?' },
  ]
  assert.equal(eitherOrCount(two), INTERVIEW_MAX_EITHER_OR)
  assert.equal(eitherOrProblems('Real, or a museum piece?', two).length, 1)
  assert.deepEqual(eitherOrProblems('What changed when you moved back?', two), [])
  assert.deepEqual(eitherOrProblems('Real, or a museum piece?', two.slice(0, 1)), [])
})

void test('shape lines: the budget, "must NOT" at the cap, a callback only with an earlier answer', () => {
  const asked = [
    { question: 'Skill, or luck?', answer: null },
    { question: 'Proof or a hot hand?', answer: null },
  ]
  const full = shapeLines(asked, 3).join('\n')
  assert.match(full, /so far: 2/)
  assert.match(full, /must NOT be an either-or/)
  const first = shapeLines([], 1).join('\n')
  assert.match(first, /so far: 0/)
  assert.doesNotMatch(first, /callback/)
  const answered = [
    { question: 'q', answer: 'a', usability: 'usable' as const },
    { question: 'q2', answer: 'a2', usability: 'usable' as const },
    { question: 'q3', answer: 'a3', usability: 'usable' as const },
    { question: 'q4', answer: 'a4', usability: 'usable' as const },
    { question: 'q5', answer: 'a5', usability: 'usable' as const },
  ]
  assert.match(shapeLines(answered, 5).join('\n'), /callback/)
})

void test('number bundles: each object of the sheet is one fact', () => {
  const b = numberBundles(facts)
  assert.ok(b.some((s) => s.has(16) && s.has(21)))
  assert.ok(b.some((s) => s.has(30) && s.has(59) && s.has(89) && s.has(60)))
  assert.ok(!b.some((s) => s.has(3) && s.has(21)))
})

void test("follow-up numbers: interview 7 mixed a 3-game goal streak with one game's 21 to 16 shots", () => {
  const mixed =
    "Three games counts as 'that many' now, Joey? Brady Budo HC out-shot the club 21 to 16 in that game."
  assert.match(followUpNumberProblems(mixed, 'its real proof', facts).join(' '), /different facts/)
  // One fact, restated whole: fine.
  assert.deepEqual(
    followUpNumberProblems('The club was out-shot 21 to 16 in that game. Why?', 'proof', facts),
    [],
  )
  assert.deepEqual(
    followUpNumberProblems('30 goals and 59 assists in 60 games: which are you?', 'x', facts),
    [],
  )
  // One number alone is always one fact; his own numbers never count against the follow-up.
  assert.deepEqual(followUpNumberProblems('Goals in three straight games: real?', 'x', facts), [])
  assert.deepEqual(
    followUpNumberProblems(
      'You said 11 games. Three games is that many?',
      'it is an 11 game run',
      facts,
    ),
    [],
  )
})
