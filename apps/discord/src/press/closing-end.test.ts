import test from 'node:test'
import assert from 'node:assert/strict'
import { INTERVIEW_END_SENTENCE, SCRUM_END_SENTENCE, withFixedEnd } from './closing-end.ts'

void test('a model last line always ends with the fixed sentence, once', () => {
  assert.equal(
    withFixedEnd('Good luck out there.', 'scrum'),
    `Good luck out there. ${SCRUM_END_SENTENCE}`,
  )
  assert.equal(
    withFixedEnd('Good luck out there', 'scrum'),
    `Good luck out there. ${SCRUM_END_SENTENCE}`,
  )
  assert.equal(
    withFixedEnd('Thanks, Joey!', 'interview'),
    `Thanks, Joey! ${INTERVIEW_END_SENTENCE}`,
  )
  assert.equal(
    withFixedEnd(`Thanks. ${SCRUM_END_SENTENCE}`, 'scrum'),
    `Thanks. ${SCRUM_END_SENTENCE}`,
  )
  assert.equal(withFixedEnd('  ', 'interview'), INTERVIEW_END_SENTENCE)
})

void test('a line that already says it is over gets no second sentence', () => {
  assert.equal(
    withFixedEnd('Good talk. That is the interview.', 'interview'),
    'Good talk. That is the interview.',
  )
  assert.equal(withFixedEnd('And that is a wrap. Thanks!', 'scrum'), 'And that is a wrap. Thanks!')
  assert.equal(withFixedEnd("That's all I had, Joey.", 'scrum'), "That's all I had, Joey.")
})
