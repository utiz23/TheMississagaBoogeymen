import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { main } from './cli.ts'
import { createFakeModel, logged, type PromptRec } from './model.ts'
import { SimWorld } from './world.ts'
import { TASK_CARD_START, withoutTaskCard } from '../cards/task-card.ts'
import type { StoredDecision } from '../turn.ts'

/**
 * Talk v3 through the real flow (gateway, guards, turn handler, store), with the simulator's world
 * and its fake model (so this file is with the simulator: nothing outside it may import it). The
 * unit tests of the parts are in `cards/*.test.ts`.
 */

void test('the V3 simulator cases pass: the 12-05 replay, the hard limits, the fuzz, the switch back', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'fo-v3-'))
  const out: string[] = []
  const code = await main(
    ['--cases', 'V3-*', '--with-r', '--seeds', '2', '--out', dir, '--run-id', 'v3'],
    {},
    {
      out: (s) => void out.push(s),
      err: (s) => void out.push(s),
    },
  )
  assert.equal(code, 0, out.join('\n'))
  const results = JSON.parse(readFileSync(join(dir, 'v3', 'results.json'), 'utf8')) as {
    cases: { id: string; status: string }[]
  }
  // 13 scripted cases and the two replays for the real model (V3-R1, V3-R2), 2 seeds each.
  assert.equal(results.cases.length, 30)
  assert.deepEqual(
    results.cases.filter((c) => c.status !== 'pass'),
    [],
  )
  const talk = readFileSync(join(dir, 'v3', 'transcripts', 'V3-01.seed1.md'), 'utf8')
  assert.match(talk, /13 of your last 26 games were at defence/)
  assert.match(talk, /Meet your season goal/)
  assert.doesNotMatch(talk, /not an argument/)
  // Live fixes 1 (Beav's talk of 12-05): the AI turns fail as they did live, and the fixed lines
  // that speak are the neutral ones.
  // (The title of the case quotes the old lines: read the run only.)
  const beav = readFileSync(join(dir, 'v3', 'transcripts', 'V3-13.seed1.md'), 'utf8').replace(
    /^[\s\S]*?\n## Run\n/,
    '',
  )
  assert.match(beav, /\*\*Ray:\*\* (Let me look at that|I hear you), Player A/)
  assert.match(beav, /\*\*Sully:\*\* .*(I stand behind it|I am with him on it)/)
  assert.doesNotMatch(beav, /not an argument|he can check/)
  const fixed = readFileSync(join(dir, 'v3', 'transcripts', 'V3-12.seed1.md'), 'utf8')
  assert.match(fixed, /\*\*Sully:\*\* He tells me he is on a 23-game point streak/)
  assert.match(fixed, /\*\*Ray:\*\* You say 1\.9 points a game at right wing/)
})

function world(): { w: SimWorld; log: PromptRec[]; fake: ReturnType<typeof createFakeModel> } {
  const fake = createFakeModel()
  const log: PromptRec[] = []
  const w = new SimWorld({
    spec: { jitterFair: false, record: { with: [79, 53], without: [12, 5] } },
    seed: 1,
    models: {
      main: logged(fake.main, 'main', log),
      fast: logged(fake.fast, 'fast', log),
      fake,
      log,
    },
  })
  w.wire()
  return { w, log, fake }
}

void test('a card turn: Ray reads the four cards; the turn stores the journal and what he read; Sully never sees the limits', async () => {
  const { w, log, fake } = world()
  w.addGames('A', 10, { goals: 1, assists: 1, position: 'D' }, 0)
  await w.slash()
  const open = await w.click('fo:menu:open')
  assert.equal(open.failed, false, open.text)
  const first = w.turns()[0]?.decision as StoredDecision
  assert.equal(first.journal?.event, 'opening')
  assert.deepEqual(
    first.journal?.lines.map((l) => l.who),
    ['sully', 'ray'],
  )
  assert.equal(first.ai?.by, 'model')
  assert.match(first.seen?.dossier ?? '', /# Player dossier: Player A/)
  assert.match(first.seen?.dossier ?? '', /79-53/)

  fake.script = {
    ...fake.script,
    ray: {
      reply: 'You have a point about the position. For 3 seasons I can go to $3.85M a season.',
      offers: [{ capHit: 3_850_000, seasons: 3, contractType: 'one-way' }],
      reason: 'He plays defence for the team.',
    },
  }
  const before = log.length
  await w.type('i play defence because the team needs me there, that has to count for something')
  const turn = w.turns().at(-1)?.decision as StoredDecision
  assert.equal(turn.stance, 'move')
  assert.equal(turn.offer?.capHit, 3_850_000)
  assert.equal(turn.options?.length, 2, 'code adds the second deal by the term rule')
  assert.deepEqual(
    turn.journal?.lines.map((l) => l.who),
    ['player', 'sully', 'ray'],
  )
  assert.match(turn.journal?.lines[0]?.text ?? '', /i play defence because/)
  assert.equal(turn.journal?.note, 'He plays defence for the team.')
  assert.equal(turn.ai?.by, 'model')
  assert.equal(turn.sullyCase, true)
  assert.match(turn.seen?.journal ?? '', /Turn 0 \(opening\)/)
  // What the AI read holds no limit of Ray: the dossier and the journal are safe to show.
  assert.doesNotMatch(
    `${turn.seen?.dossier ?? ''}${turn.seen?.journal ?? ''}`,
    /4,000,000|4,600,000|3,400,000|maximum|fair deal/i,
  )

  const prompts = log.slice(before)
  const ray = prompts.filter((p) => p.user.includes(TASK_CARD_START))
  assert.equal(ray.length, 1, 'ONE AI call of Ray')
  const r = ray[0]
  assert.ok(r !== undefined)
  assert.ok(r.system.startsWith('# Ray Dufresne'))
  for (const part of [
    '# Player dossier',
    '# Interaction journal',
    'Your maximum',
    'Reference move',
    '"""',
  ])
    assert.ok(r.user.includes(part), `Ray's prompt holds ${part}`)
  assert.match(r.user, /Sully: "/)
  // Sully's prompt: his card, the same dossier and journal, the job, and no limit of Ray.
  const sully = prompts.find((p) => p.system.startsWith('# Sully Price'))
  assert.ok(sully !== undefined)
  assert.match(sully.user, /# Player dossier/)
  assert.doesNotMatch(sully.user, /Your maximum|4,000,000|4,600,000|private note/)
  assert.equal(withoutTaskCard(r.user).includes('4,600,000'), false)
  // The posts: Sully, then Ray's own words with the deals under them.
  const posts = w.posts.slice(-2)
  assert.deepEqual(
    posts.map((p) => p.bot),
    ['sully', 'ray'],
  )
  assert.match(
    posts[1]?.content ?? '',
    /You have a point about the position[\s\S]*Your deals:\n1\. one-way, \$3\.85M a season, 3 seasons/,
  )
})

void test('the hard stop on AI turns parks the talk; the ladder engine stores no words', async () => {
  const { w } = world()
  w.config.maxAiTurns = 2
  await w.slash()
  await w.click('fo:menu:open')
  await w.type('why is that the number?')
  assert.equal(w.turns().filter((t) => (t.decision as StoredDecision).ai !== undefined).length, 2)
  const n = w.turns().length
  await w.type('and now?')
  assert.equal(w.turns().length, n, 'no turn after the stop')
  assert.equal(w.talk()?.sheet !== null, true, 'the last offer is on a term sheet')

  const fake = createFakeModel()
  const old = new SimWorld({
    spec: { jitterFair: false, engine: 'ladder' },
    seed: 1,
    models: { main: fake.main, fast: fake.fast, fake, log: [] },
  })
  old.wire()
  await old.slash()
  await old.click('fo:menu:open')
  await old.type('i play defence because the team needs me there, that has to count for something')
  for (const t of old.turns()) {
    const d = t.decision as StoredDecision
    assert.equal(d.journal, undefined)
    assert.equal(d.seen, undefined)
    assert.equal(d.ai, undefined)
  }
  assert.equal(fake.counts.ray, 0)
})
