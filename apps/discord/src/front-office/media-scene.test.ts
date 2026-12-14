import test from 'node:test'
import assert from 'node:assert/strict'
import { REPORTER_IDS } from '@eanhl/db/news'
import {
  MEDIA_ANGLES,
  MEDIA_SPEAKERS,
  allowedSceneNumbers,
  answerProblems,
  answerTemplate,
  factsForSpeaker,
  planScene,
  questionProblems,
  questionTemplate,
  sceneTitle,
  type MediaFacts,
  type SceneRequest,
} from './media-scene.ts'

const JOEY: MediaFacts = {
  player: {
    name: 'Joey Flopfish',
    pressLevel: 'full',
    titles: [
      { title: 'NHL 27', gamesPlayed: 60, clubGames: 118 },
      { title: 'NHL 26', gamesPlayed: 180, clubGames: 240 },
    ],
    daysSinceLastGame: 29,
    clubGamesSinceLastGame: 55,
    says: ['he has been on IR for a couple months'],
    deal: { typeText: 'One-way', capText: '$4.25M', termText: '3 seasons', seasons: 3 },
  },
  night: null,
  bigMoment: null,
  contractEvent: null,
}

const req = (over: Partial<SceneRequest> = {}): SceneRequest => ({
  who: 'bunk',
  angle: 'availability',
  reporter: 'barlow',
  brief: 'Joey is on LTIR since October; ask when he is back and if he is injury prone now.',
  facts: JOEY,
  seed: 1,
  ...over,
})

void test('the speakers are Ray, Bunk, Sully and Hal: never Dot', () => {
  assert.deepEqual([...MEDIA_SPEAKERS], ['ray', 'bunk', 'sully', 'hal'])
  assert.deepEqual(planScene(req({ who: 'dot' as never })), { ok: false, why: 'dot_never' })
})

void test('a "Leave me out" player is refused before anything is written; "Go easy" is allowed', () => {
  const out = { ...JOEY, player: { ...JOEY.player!, pressLevel: 'out' as const } }
  assert.deepEqual(planScene(req({ facts: out })), { ok: false, why: 'press_out' })
  const easy = { ...JOEY, player: { ...JOEY.player!, pressLevel: 'easy' as const } }
  assert.equal(planScene(req({ facts: easy })).ok, true)
})

void test('Hal speaks only on a big moment; Sully needs a client; a player angle needs a player', () => {
  assert.deepEqual(planScene(req({ who: 'hal' })), { ok: false, why: 'hal_big_moments_only' })
  assert.equal(planScene(req({ who: 'hal', angle: 'big_moment' })).ok, true)
  const noPlayer = { ...JOEY, player: null }
  assert.deepEqual(planScene(req({ who: 'sully', angle: 'open', facts: noPlayer })), {
    ok: false,
    why: 'sully_needs_client',
  })
  for (const angle of ['availability', 'contract', 'rumour'] as const) {
    assert.deepEqual(planScene(req({ who: 'ray', angle, facts: noPlayer })), {
      ok: false,
      why: 'needs_player',
    })
  }
  assert.deepEqual(planScene(req({ reporter: 'nobody' as never })), {
    ok: false,
    why: 'unknown_reporter',
  })
})

void test('a retired reporter (June Halberd) never asks: refused before any model call', () => {
  assert.deepEqual(planScene(req({ reporter: 'halberd' })), {
    ok: false,
    why: 'retired_reporter',
  })
  for (const r of REPORTER_IDS.filter((id) => id !== 'halberd'))
    assert.equal(planScene(req({ reporter: r })).ok, true, r)
})

void test('Bunk and Hal never see money; Hal sees no number at all', () => {
  const bunk = factsForSpeaker('bunk', JOEY)
  assert.equal(bunk.player?.deal, null)
  assert.deepEqual(bunk.player?.titles, JOEY.player?.titles)
  const hal = factsForSpeaker('hal', JOEY)
  assert.equal(hal.player?.deal, null)
  assert.deepEqual(hal.player?.titles, [])
  assert.equal(hal.player?.daysSinceLastGame, null)
  assert.deepEqual(allowedSceneNumbers(hal), [])
  assert.deepEqual(factsForSpeaker('ray', JOEY), JOEY)
})

void test('the allowed numbers are the numbers of the facts and nothing else', () => {
  const n = allowedSceneNumbers(JOEY)
  for (const v of [60, 118, 180, 240, 29, 55, 3, 4_250_000, 4.25])
    assert.ok(n.includes(v), String(v))
  assert.ok(!n.includes(2026))
})

void test('a good question passes; a number not in the facts, a copy of the brief, "we" or no question mark fail', () => {
  const r = req()
  const ok =
    'Bunk, Joey Flopfish has 60 games this season against 180 last year. When is he back, and is he injury prone now?'
  assert.deepEqual(questionProblems(ok, r, []), [])
  const codes = (t: string): string[] => questionProblems(t, r, []).map((p) => p.code)
  assert.ok(
    codes('Bunk, Joey Flopfish has 61 games. When is he back?').includes('number_not_allowed'),
  )
  assert.ok(
    codes('Bunk, ask when he is back and if he is injury prone now?').includes('brief_echo'),
  )
  assert.ok(codes('Bunk, when do we get Joey Flopfish back?').includes('outside_media'))
  assert.ok(codes('Bunk, Joey Flopfish is out.').includes('not_a_question'))
  assert.ok(codes('Bunk, did his knee surgery go well?').includes('health'))
  assert.ok(codes('Bunk, IR is a play-along word, so is he back?').includes('play_along'))
  assert.ok(codes('Bunk, is that a play along thing, is he back?').includes('play_along'))
  assert.ok(codes('Bunk, does Gord Pettibone have it right?').includes('name_not_allowed'))
})

void test('a mild word is allowed only for the reporters with mild language', () => {
  const t = 'Bunk, where the hell is Joey Flopfish?'
  assert.ok(questionProblems(t, req({ reporter: 'barlow' }), []).some((p) => p.code === 'mild'))
  assert.deepEqual(questionProblems(t, req({ reporter: 'mercer' }), []), [])
})

void test('a rumour must be labelled as a rumour, and the answer may not confirm it', () => {
  const r = req({ who: 'ray', angle: 'rumour' })
  const codes = (t: string): string[] => questionProblems(t, r, []).map((p) => p.code)
  assert.ok(codes('Ray, Joey Flopfish wants a trade. Why?').includes('rumour_unlabelled'))
  assert.deepEqual(codes('Ray, word is Joey Flopfish wants more ice time. Any truth to it?'), [])
  const a = (t: string): string[] => answerProblems(t, r).map((p) => p.code)
  assert.ok(a("Yes, that's true. He asked for more ice time.").includes('rumour_confirmed'))
  assert.ok(a('I can confirm he asked.').includes('rumour_confirmed'))
  assert.deepEqual(a("I won't confirm a rumour. He knows where he stands with us."), [])
})

void test('Bunk never talks money, even a public deal; Ray may say the deal on the facts', () => {
  const bunk = req({ who: 'bunk', angle: 'contract' })
  assert.ok(
    answerProblems('He earned that $4.25M deal.', bunk).some((p) => p.code === 'bunk_money'),
  )
  const ray = req({
    who: 'ray',
    angle: 'contract',
    facts: { ...JOEY, contractEvent: 'signed' },
  })
  assert.deepEqual(
    answerProblems('He is a One-way deal at $4.25M for 3 seasons. We wanted him here.', ray),
    [],
  )
  assert.ok(
    answerProblems('We offered $5M first.', ray).some((p) => p.code === 'money_not_allowed'),
  )
})

void test('the answer is clean, names nobody else and carries no private word', () => {
  const r = req()
  const a = (t: string): string[] => answerProblems(t, r).map((p) => p.code)
  assert.ok(a('Damn right he is back soon.').includes('mild'))
  assert.ok(a('Ask Mercer, not me.').includes('name_not_allowed'))
  assert.ok(a('His valuation is my business.').includes('private_word'))
  assert.ok(a('Other players are in talks with us too.').includes('private_state'))
})

void test('every template passes the checks, for every speaker, angle, reporter and level', () => {
  const facts: MediaFacts = {
    ...JOEY,
    night: { games: 3, wins: 2, losses: 1, otl: 0, goalsFor: 11, goalsAgainst: 7 },
    bigMoment: 'won a Club Finals round',
    contractEvent: 'signed',
  }
  let n = 0
  for (const who of MEDIA_SPEAKERS) {
    for (const angle of MEDIA_ANGLES) {
      for (const reporter of REPORTER_IDS) {
        for (const level of ['full', 'easy'] as const) {
          const r = req({
            who,
            angle,
            reporter,
            facts: { ...facts, player: { ...facts.player!, pressLevel: level } },
          })
          if (!planScene(r).ok) continue
          const q = questionTemplate(r)
          assert.deepEqual(
            questionProblems(q, r, []),
            [],
            `${who}/${angle}/${reporter}/${level}: ${q}`,
          )
          const a = answerTemplate(r)
          assert.deepEqual(answerProblems(a, r), [], `${who}/${angle}/${level}: ${a}`)
          n++
        }
      }
    }
  }
  assert.ok(n > 100)
})

void test('the thread title names the reporter and the speaker, never the player', () => {
  assert.equal(sceneTitle(req()), 'Media: Wade Barlow and Bunk McAllister')
})
