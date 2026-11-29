import test from 'node:test'
import assert from 'node:assert/strict'
import type { NewsTake } from '@eanhl/db/news'
import { oct12Response } from '../news/test-fixtures.ts'
import {
  articleProblems,
  askInterviewQuestion,
  isCutOf,
  writeInterviewArticle,
  type InterviewArticle,
  type InterviewContext,
  type OfferedAnswer,
} from './interview-asker.ts'
import { interviewModel } from './interview-fakes.ts'
import { CONTRACT_RULE, STANDOUT_RULE, judgeAnswer, type JudgeContext } from './asker.ts'
import type { Absence } from './interview-absence.ts'
import { judgeExtras } from './interview-asker.ts'

const res = oct12Response('night')
const noRecord = () => Promise.resolve()

function ctx(over: Partial<InterviewContext> = {}): InterviewContext {
  return {
    facts: res.facts,
    forbiddenNames: res.forbiddenNames,
    takes: [],
    reporter: 'pettibone',
    player: { name: 'Skater A', pressLevel: 'full' },
    topic: null,
    history: [],
    position: 1,
    ...over,
  }
}

const OFFERED: OfferedAnswer[] = [
  {
    question: 'How was the night?',
    answer: 'We got outshot badly but I kept skating hard.',
    usability: 'usable',
  },
  {
    question: 'And your season?',
    answer: 'It is fine. I want more goals, honestly.',
    usability: 'usable',
  },
  {
    question: 'Who is the best here?',
    answer: 'Me, obviously, ask anyone in the room.',
    usability: 'joke',
  },
]

const good = (over: Partial<InterviewArticle> = {}): InterviewArticle => ({
  headline: 'Skater A talks a hard night',
  dek: 'Gord Pettibone sits down with Skater A.',
  intro: ['Gord Pettibone sat down with Skater A after two losses.'],
  answers: [
    { n: 1, text: 'We got outshot badly…' },
    { n: 2, text: 'I want more goals, honestly.' },
    { n: 3, text: 'Me, obviously, ask anyone in the room.' },
  ],
  ...over,
})

void test('quote rule: an answer may only be cut, never changed, reordered or added to', () => {
  const said = 'We got outshot badly but I kept skating hard.'
  assert.equal(isCutOf(said, said), true)
  assert.equal(isCutOf('we got outshot badly', said), true)
  assert.equal(isCutOf('We got outshot… I kept skating hard', said), true)
  assert.equal(isCutOf('We got outshot... kept skating', said), true)
  assert.equal(isCutOf('We got outshot badly and I kept skating hard.', said), false) // changed word
  assert.equal(isCutOf('I kept skating hard… We got outshot', said), false) // reordered
  assert.equal(isCutOf('We got outshot badly but I kept skating very hard.', said), false) // added
  assert.equal(isCutOf('…', said), false)
})

void test('article check: answers by number, in order, at least 3, cut only; the intro quotes nobody', () => {
  const c = ctx()
  assert.deepEqual(articleProblems(good(), c, OFFERED), [])
  const marked = good({
    answers: [...good().answers.slice(0, 2), { n: 3, text: 'Me… ask anyone…' }],
  })
  assert.deepEqual(articleProblems(marked, c, OFFERED), [])
  // A cut without "…" hides that words were taken out: refused.
  const unmarked = good({
    answers: [...good().answers.slice(0, 2), { n: 3, text: 'Me, ask anyone.' }],
  })
  assert.match(
    articleProblems(unmarked, c, OFFERED).join(' '),
    /Answer 3 is not the player's words/,
  )
  const added = good({
    answers: [{ n: 1, text: 'We got outshot badly, sadly.' }, ...good().answers.slice(1)],
  })
  assert.match(articleProblems(added, c, OFFERED).join(' '), /Answer 1 is not the player's words/)
  const few = good({ answers: good().answers.slice(0, 2) })
  assert.match(articleProblems(few, c, OFFERED).join(' '), /Print at least 3 answers/)
  const order = good({ answers: [...good().answers].reverse() })
  assert.match(articleProblems(order, c, OFFERED).join(' '), /in interview order/)
  const unknown = good({ answers: [...good().answers, { n: 9, text: 'Made up.' }] })
  assert.match(
    articleProblems(unknown, c, OFFERED).join(' '),
    /Answer 9 is not one of the listed answers/,
  )
  const quoting = good({ intro: ['Skater A says "I kept skating hard" after the night.'] })
  assert.match(articleProblems(quoting, c, OFFERED).join(' '), /The intro quotes nobody/)
  const qa = good({ intro: ['Q: is this the intro?'] })
  assert.match(articleProblems(qa, c, OFFERED).join(' '), /starts with "Q:" or "A:"/)
})

void test('article check: numbers from the sheet only, one teammate named, no forbidden name, no strong word', () => {
  const c = ctx()
  // 7 is on no sheet line (the fixture keeps 4 and 7 off the sheet).
  const number = good({ intro: ['Gord Pettibone sat down with Skater A after 7 losses.'] })
  assert.ok(articleProblems(number, c, OFFERED).some((p) => /7/.test(p)))
  const teammate = good({ intro: ['Gord Pettibone sat down with Skater A and Skater B.'] })
  assert.match(articleProblems(teammate, c, OFFERED).join(' '), /names Skater B/)
  const forbidden = good({ dek: 'Skater A and Hidden Hank talk.' })
  assert.match(articleProblems(forbidden, c, OFFERED).join(' '), /not on the fact sheet/)
  const swearing = [
    { ...OFFERED[0]!, answer: 'We got fucking outshot badly.' },
    ...OFFERED.slice(1),
  ]
  const strong = good({
    answers: [{ n: 1, text: 'We got fucking outshot badly.' }, ...good().answers.slice(1)],
  })
  assert.match(articleProblems(strong, c, swearing).join(' '), /never prints/)
  const cutOut = good({
    answers: [{ n: 1, text: 'We got… outshot badly.' }, ...good().answers.slice(1)],
  })
  assert.deepEqual(articleProblems(cutOut, c, swearing), [])
})

void test('article writer: a changed answer is sent back for a rewrite; the review sees the jokes marked', async () => {
  const bad = good({
    answers: [{ n: 1, text: 'We outworked them all night.' }, ...good().answers.slice(1)],
  })
  const m = interviewModel({ articles: [bad, good()] })
  const out = await writeInterviewArticle(m.call, ctx(), OFFERED, noRecord)
  assert.equal(out.ok, true)
  const writes = m.reqs.filter((r) => r.purpose === 'write')
  assert.equal(writes.length, 2)
  assert.match(writes[1]!.user, /Answer 1 is not the player's words/)
  const review = m.reqs.find((r) => r.purpose === 'review')!
  assert.match(review.user, /Me, obviously, ask anyone in the room\./)
  assert.match(review.user, /\(a JOKE: never state it as fact\)/)
  assert.match(review.user, /Paragraphs that start with "A:" are the player's answers/)
})

void test('article writer: gives up after 3 writes (no article, no throw)', async () => {
  const bad = good({ answers: good().answers.slice(0, 1) })
  const m = interviewModel({ articles: [bad, bad, bad] })
  const out = await writeInterviewArticle(m.call, ctx(), OFFERED, noRecord)
  assert.equal(out.ok, false)
  assert.equal(m.reqs.filter((r) => r.purpose === 'write').length, 3)
})

void test('question writer: "Go easy" gets no takes and the no-criticism review rule; the topic is in the prompt', async () => {
  const take: NewsTake = {
    id: 1,
    reporter: 'pettibone',
    critics: [],
    defender: null,
    playerId: 2,
    player: 'Skater B',
    take: 'Skater B floats on the backcheck.',
    spread: 'some',
    dataAngle: null,
    intensity: 0,
    mild: true,
  }
  const m = interviewModel({ questions: ['What has been working for you?'] })
  const q = await askInterviewQuestion(
    m.call,
    ctx({ player: { name: 'Skater B', pressLevel: 'easy' }, takes: [take], topic: 'his faceoffs' }),
    noRecord,
  )
  assert.equal(q, 'What has been working for you?')
  const write = m.reqs.find((r) => r.purpose === 'write')!
  assert.doesNotMatch(write.user, /floats on the backcheck/)
  assert.match(write.user, /press level "easy": no criticism at all/)
  assert.match(write.user, /his faceoffs/)
  assert.match(write.system, /INTERVIEW RULES/)
  assert.match(write.system, /Hockey only/)
  // Task single-game-records: a standout leads (after the desk's topic).
  assert.ok(write.system.includes(STANDOUT_RULE))
  // Task contracts-b: the contract rule follows it.
  assert.ok(write.system.includes(CONTRACT_RULE))
  const review = m.reqs.find((r) => r.purpose === 'review')!
  assert.match(review.user, /any criticism of Skater B, even mild, is a problem/)
})

void test('question writer: a number off the sheet or a second teammate fails the check; null after 4 writes', async () => {
  const m = interviewModel({
    questions: [
      'Seven shots, Skater A — why 7?',
      'What about Skater B and you?',
      'Why 7 again?',
      'Skater B says hi?',
    ],
  })
  assert.equal(await askInterviewQuestion(m.call, ctx(), noRecord), null)
  assert.equal(m.reqs.filter((r) => r.purpose === 'write').length, 4)
  assert.equal(m.reqs.filter((r) => r.purpose === 'review').length, 0)
})

void test('question writer: the desk topic is a private brief - a question that repeats it or reads as an instruction is refused; null after 4 writes', async () => {
  const topic = 'Ask him about his disaterous game on defense and put the heat on him.'
  const m = interviewModel({
    questions: [
      'Skater A, ask him about his disaterous game on defense?',
      'Tell me about his disaterous game on defense tonight?',
      'Put the heat on yourself: what happened?',
      'Why did Skater A struggle on defense?',
    ],
  })
  assert.equal(await askInterviewQuestion(m.call, ctx({ topic }), noRecord), null)
  assert.equal(m.reqs.filter((r) => r.purpose === 'write').length, 4)
  // The brief reached the writer as fenced data, with the brief rule.
  const write = m.reqs.find((r) => r.purpose === 'write')!
  assert.match(write.user, /private brief/)
  assert.match(
    write.user,
    /"""\nAsk him about his disaterous game on defense and put the heat on him\.\n"""/,
  )
})

void test("question writer: a question written in the reporter's own words from the topic passes; no topic = no brief check", async () => {
  const topic = 'Ask him about his disaterous game on defense and put the heat on him.'
  const m = interviewModel({
    questions: ['Skater A, the back end leaked tonight. What went wrong for you out there?'],
  })
  assert.equal(
    await askInterviewQuestion(m.call, ctx({ topic }), noRecord),
    'Skater A, the back end leaked tonight. What went wrong for you out there?',
  )
  const review = m.reqs.find((r) => r.purpose === 'review')!
  assert.match(review.user, /private brief/)
  const m2 = interviewModel({ questions: ['Ask him why he sat?'] })
  // No topic: this writer's other checks are unchanged (no brief rule at all).
  assert.equal(
    await askInterviewQuestion(m2.call, ctx({ topic: null }), noRecord),
    'Ask him why he sat?',
  )
})

void test('article check: the headline, dek and intro never repeat the desk topic (a private brief)', () => {
  const c = ctx({ topic: 'the corner battles and the third period collapse that followed' })
  const ok = good()
  assert.deepEqual(
    articleProblems(ok, c, OFFERED).filter((p) => /private brief/.test(p)),
    [],
  )
  const bad = {
    ...ok,
    dek: 'The corner battles and the third period collapse, he says.',
  }
  assert.match(
    articleProblems(bad, c, OFFERED).join(' '),
    /The dek repeats the desk's private brief/,
  )
})

void test('question writer: a desk topic is question 1, and later questions leave it alone (operator 2026-11-21)', async () => {
  const first = interviewModel({ questions: ['What has been working for you?'] })
  await askInterviewQuestion(
    first.call,
    ctx({ topic: 'the 52 penalty minutes', position: 1 }),
    noRecord,
  )
  const w1 = first.reqs.find((r) => r.purpose === 'write')
  assert.ok(w1)
  assert.match(w1.user, /This is question 1: ask about the topic now/)
  assert.match(w1.system, /question 1 is about the topic/)

  const later = interviewModel({ questions: ['What has been working for you?'] })
  await askInterviewQuestion(
    later.call,
    ctx({ topic: 'the 52 penalty minutes', position: 3 }),
    noRecord,
  )
  const w3 = later.reqs.find((r) => r.purpose === 'write')
  assert.ok(w3)
  assert.match(w3.user, /do not ask about it again/)
  assert.doesNotMatch(w3.user, /This is question 1/)

  const none = interviewModel({ questions: ['What has been working for you?'] })
  await askInterviewQuestion(none.call, ctx({ topic: null, position: 1 }), noRecord)
  const w0 = none.reqs.find((r) => r.purpose === 'write')
  assert.ok(w0)
  assert.match(w0.user, /The desk set no topic for this interview/)
  assert.doesNotMatch(w0.user, /This is question 1|do not ask about it again/)
})

// ── Task interview-quality ──────────────────────────────────────────────────

/** Skater A's last game was 21 days ago; the club played 7 games since (3-3-1). */
const OLD_NIGHT: Absence = {
  night: '2026-10-12',
  days: 21,
  club: { games: 7, wins: 3, losses: 3, otl: 1 },
}

void test('old night: the prompt carries the time check and frames an absence; "tonight" is refused', async () => {
  const m = interviewModel({
    questions: [
      'Tonight you took 14 shots. What was that about?',
      'You are back after 21 days, Skater A. What has changed?',
    ],
  })
  const q = await askInterviewQuestion(m.call, ctx({ absence: OLD_NIGHT }), noRecord)
  assert.equal(q, 'You are back after 21 days, Skater A. What has changed?')
  const writes = m.reqs.filter((r) => r.purpose === 'write')
  assert.equal(writes.length, 2)
  const first = writes[0]!.user
  assert.match(first, /Time check:/)
  assert.match(first, /was 21 days ago/)
  assert.match(first, /the club played 7 games \(3-3-1\)/)
  assert.match(first, /Frame this interview as an absence or a return/)
  assert.doesNotMatch(first, /The night: /)
  assert.match(first, /The night on the sheet: .*21 days ago \(not tonight\)/)
  // The rewrite names the problem.
  assert.match(writes[1]!.user, /says "Tonight", but the night on the sheet was 21 days ago/)
  // The reviewer gets the time check as a trusted desk note.
  const review = m.reqs.find((r) => r.purpose === 'review')!
  assert.match(review.user, /was 21 days ago/)
  // The rules carry the order change.
  assert.match(writes[0]!.system, /2a\. A time check/)
})

void test('old night: the time check numbers are allowed (7 games is on no sheet line), a fresh night is unchanged', async () => {
  const m = interviewModel({ questions: ['The club played 7 games since your last one. Ready?'] })
  assert.equal(
    await askInterviewQuestion(m.call, ctx({ absence: OLD_NIGHT }), noRecord),
    'The club played 7 games since your last one. Ready?',
  )
  const fresh = interviewModel({ questions: ['The club played 7 games. Ready?'] })
  assert.equal(await askInterviewQuestion(fresh.call, ctx(), noRecord), null)
  const w = fresh.reqs.find((r) => r.purpose === 'write')!
  assert.doesNotMatch(w.user, /Time check/)
  assert.match(w.user, /The night: /)
})

void test('either-or cap: the third "X or Y?" is sent back; the prompt tells the budget and a shape', async () => {
  const history = [
    { question: 'Was it skill, or luck?', answer: 'skill', usability: 'usable' as const },
    { question: 'Real proof or a hot hand?', answer: 'proof', usability: 'usable' as const },
  ]
  const m = interviewModel({
    questions: [
      'Is the record chase alive, or a museum piece?',
      'Take me back to the last time you felt locked in. What changed?',
    ],
  })
  const q = await askInterviewQuestion(m.call, ctx({ history, position: 3 }), noRecord)
  assert.equal(q, 'Take me back to the last time you felt locked in. What changed?')
  const writes = m.reqs.filter((r) => r.purpose === 'write')
  assert.match(writes[0]!.user, /Either-or questions \("X or Y\?"\) so far: 2/)
  assert.match(writes[0]!.user, /This question must NOT be an either-or/)
  assert.match(writes[0]!.user, /A shape to try for this question:/)
  assert.match(writes[0]!.user, /Read his last answer first/)
  assert.match(writes[1]!.user, /already asked 2/)
  assert.match(writes[0]!.system, /At most TWO either-or questions/)
  assert.match(writes[0]!.system, /Follow his story/)
})

void test('follow-up: numbers of two facts are sent back, one fact passes; an old night bans "tonight"', async () => {
  // Fixture: game 1 has 14 shots for, 29 against (team line) and a 2-6 score.
  const base: JudgeContext = {
    facts: res.facts,
    forbiddenNames: res.forbiddenNames,
    reporter: 'pettibone',
    heat: 'normal',
    player: { name: 'Skater A', pressLevel: 'full' },
    gmNotes: [],
    takes: [],
    history: [{ question: 'Real proof?', answer: null }],
    questionNumber: 1,
    answer: 'its real proof, we find those open shots',
    followUpAllowed: true,
    followUpMode: 'chased',
  }
  const judged = (followUp: string) => ({
    usability: 'usable',
    chase: 'strong',
    followUp,
    quality: 'ok',
    closing: 'Fair enough.',
  })
  const extras = (absence: Absence | null) =>
    judgeExtras({
      facts: res.facts,
      name: 'Skater A',
      answer: base.answer,
      history: base.history,
      absence,
    })
  // 29 shots against (game 1) and 16 shots against (game 2) are on the sheet, but they are two facts.
  const m = interviewModel({
    judgements: [
      judged('You had 29 shots against in one game and 16 in the other. Why?'),
      judged('You were out-shot 29 to 14 in that game. What did you see?'),
    ],
  })
  const out = await judgeAnswer(m.call, { ...base, ...extras(null) }, noRecord)
  assert.equal(out.followUp, 'You were out-shot 29 to 14 in that game. What did you see?')
  assert.match(
    m.reqs.filter((r) => r.purpose === 'write')[1]!.user,
    /puts numbers of different facts together/,
  )
  const guide = m.reqs.find((r) => r.purpose === 'write')!.user
  assert.match(guide, /Interview follow-up rules:/)
  assert.match(guide, /never join the numbers of two different facts/)
  const review = m.reqs.find((r) => r.purpose === 'review')!
  assert.match(review.user, /must not join the numbers of two different facts/)

  const old = interviewModel({
    judgements: [judged('Tonight you took 14 shots. Why?'), judged('Why did you take 14 shots?')],
  })
  const out2 = await judgeAnswer(old.call, { ...base, ...extras(OLD_NIGHT) }, noRecord)
  assert.equal(out2.followUp, 'Why did you take 14 shots?')
  const w = old.reqs.filter((r) => r.purpose === 'write')
  assert.match(w[0]!.user, /was 21 days ago/)
  assert.match(w[1]!.user, /says "Tonight"/)
})
