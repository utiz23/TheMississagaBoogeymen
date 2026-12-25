import test from 'node:test'
import assert from 'node:assert/strict'
import Anthropic from '@anthropic-ai/sdk'
import type { ReporterId } from '@eanhl/db/news'
import {
  NewsJobError,
  NewsRetryableError,
  NewsStopError,
  anthropicModelCall,
  budgetLeft,
  MAX_WRITES,
  checkGamePost,
  postsNamed,
  problemsPerPost,
  writeChecked,
  writePostsChecked,
  type ModelCall,
} from './writer.ts'
import { oct12Facts } from './test-fixtures.ts'
import { costUsd, type Usage } from './cost.ts'
import { checkGamePosts } from './fact-check.ts'

const USAGE: Usage = { input_tokens: 10, output_tokens: 5 }
const MODEL = 'claude-opus-5-5'

type Req = Parameters<ModelCall>[0]
type Res = Awaited<ReturnType<ModelCall>>

function fakeCall(answers: Partial<Res>[]): { call: ModelCall; reqs: Req[] } {
  const reqs: Req[] = []
  let i = 0
  const call: ModelCall = (req) => {
    reqs.push(req)
    const a = answers[i++]
    if (a === undefined) throw new Error('fake ModelCall ran out of answers')
    return Promise.resolve({ json: null, refused: false, model: MODEL, usage: USAGE, ...a })
  }
  return { call, reqs }
}

function harness() {
  const recorded: string[] = []
  return {
    recorded,
    record: (purpose: 'write' | 'review', model: string, usage: Usage) => {
      assert.equal(model, MODEL)
      assert.equal(usage, USAGE)
      recorded.push(purpose)
      return Promise.resolve()
    },
  }
}

const parse = (v: unknown): { text: string } => {
  if (typeof v !== 'object' || v === null || typeof (v as { text?: unknown }).text !== 'string') {
    throw new Error('bad shape')
  }
  return { text: (v as { text: string }).text }
}
const check = (out: { text: string }) =>
  out.text.includes('BAD')
    ? { ok: false as const, problems: ['has BAD in it'] }
    : { ok: true as const }

function args(call: ModelCall, h: ReturnType<typeof harness>) {
  return {
    call,
    system: 'SYS',
    user: 'USER',
    schema: { type: 'object' },
    parse,
    check,
    textForReview: (o: { text: string }) => o.text,
    facts: oct12Facts('game'),
    record: h.record,
  }
}

const REVIEW_OK = { json: { ok: true, problems: [] } }
const REVIEW_BAD = { json: { ok: false, problems: ['invented quote'] } }

void test('write fails the check, rewrite passes, review ok: 3 calls in order, problems in the rewrite prompt', async () => {
  const { call, reqs } = fakeCall([
    { json: { text: 'BAD one' } },
    { json: { text: 'good one' } },
    REVIEW_OK,
  ])
  const h = harness()
  const r = await writeChecked(args(call, h))
  assert.deepEqual(r, { ok: true, out: { text: 'good one' } })
  assert.deepEqual(h.recorded, ['write', 'write', 'review'])
  assert.deepEqual(
    reqs.map((q) => [q.purpose, q.effort]),
    [
      ['write', 'medium'],
      ['write', 'medium'],
      ['review', 'low'],
    ],
  )
  assert.equal(reqs[0]!.user, 'USER')
  assert.ok(reqs[1]!.user.startsWith('USER'))
  assert.ok(reqs[1]!.user.includes('has BAD in it'))
  assert.ok(reqs[2]!.user.includes('good one'))
})

void test('the review sees who the writer listed as criticised harshly (rev 2, B4)', async () => {
  const { call, reqs } = fakeCall([{ json: { text: 'good one' } }, REVIEW_OK])
  const h = harness()
  await writeChecked({ ...args(call, h), criticizedForReview: () => ['Skater A'] })
  assert.ok(
    reqs[1]!.user.includes('The writer listed these people as criticised harshly: Skater A.'),
  )
  const plain = fakeCall([{ json: { text: 'good one' } }, REVIEW_OK])
  await writeChecked(args(plain.call, harness()))
  assert.ok(plain.reqs[1]!.user.includes('criticised harshly: nobody.'))
})

void test('MAX_WRITES is 3: the first write and two rewrites', () => {
  assert.equal(MAX_WRITES, 3)
})

void test('fail, fail, then pass with review ok: 4 calls, each rewrite carries the latest problems', async () => {
  const { call, reqs } = fakeCall([
    { json: { text: 'BAD one' } },
    { json: { text: 'one' } },
    REVIEW_BAD,
    { json: { text: 'good three' } },
    REVIEW_OK,
  ])
  const h = harness()
  const r = await writeChecked(args(call, h))
  assert.deepEqual(r, { ok: true, out: { text: 'good three' } })
  assert.deepEqual(h.recorded, ['write', 'write', 'review', 'write', 'review'])
  assert.equal(reqs[0]!.user, 'USER')
  assert.ok(reqs[1]!.user.includes('has BAD in it'))
  // The third write sees the review's problems, not the first check's.
  assert.ok(reqs[3]!.user.includes('invented quote'))
  assert.ok(!reqs[3]!.user.includes('has BAD in it'))
})

void test('review says not ok three times: gives up after 3 writes and 3 reviews (6 calls)', async () => {
  const { call, reqs } = fakeCall([
    { json: { text: 'one' } },
    REVIEW_BAD,
    { json: { text: 'two' } },
    REVIEW_BAD,
    { json: { text: 'three' } },
    REVIEW_BAD,
  ])
  const h = harness()
  const r = await writeChecked(args(call, h))
  assert.equal(r.ok, false)
  if (!r.ok) assert.ok(r.reason.includes('invented quote'))
  assert.deepEqual(h.recorded, ['write', 'review', 'write', 'review', 'write', 'review'])
  assert.equal(reqs.length, 6)
  assert.ok(reqs[2]!.user.includes('invented quote'))
  assert.ok(reqs[4]!.user.includes('invented quote'))
})

void test('a refusal ends at once with reason "refused"', async () => {
  const { call } = fakeCall([{ refused: true }])
  const h = harness()
  assert.deepEqual(await writeChecked(args(call, h)), { ok: false, reason: 'refused' })
  assert.deepEqual(h.recorded, ['write'])
})

void test('a refusal in the review also ends at once', async () => {
  const { call } = fakeCall([{ json: { text: 'fine' } }, { refused: true }])
  const h = harness()
  assert.deepEqual(await writeChecked(args(call, h)), { ok: false, reason: 'refused' })
  assert.deepEqual(h.recorded, ['write', 'review'])
})

void test('missing or unparsable output counts as a failed attempt', async () => {
  const { call } = fakeCall([{ json: null }, { json: { nope: 1 } }, { json: null }])
  const h = harness()
  const r = await writeChecked(args(call, h))
  assert.equal(r.ok, false)
  assert.deepEqual(h.recorded, ['write', 'write', 'write'])
})

void test('three failed checks never call the review', async () => {
  const { call, reqs } = fakeCall([
    { json: { text: 'BAD' } },
    { json: { text: 'BAD again' } },
    { json: { text: 'BAD a third time' } },
  ])
  const h = harness()
  const r = await writeChecked(args(call, h))
  assert.equal(r.ok, false)
  assert.deepEqual(h.recorded, ['write', 'write', 'write'])
  assert.equal(reqs.length, 3)
})

void test('budgetLeft keeps a 0.50 reserve', () => {
  assert.equal(budgetLeft(9.49, 10), true)
  assert.equal(budgetLeft(9.5, 10), false)
  assert.equal(budgetLeft(12, 10), false)
})

// ── anthropicModelCall ─────────────────────────────────────────────────────

function fakeClient(impl: (body: Record<string, unknown>) => unknown): {
  client: Anthropic
  bodies: Record<string, unknown>[]
} {
  const bodies: Record<string, unknown>[] = []
  const client = {
    beta: {
      messages: {
        create: (body: Record<string, unknown>) => {
          bodies.push(body)
          try {
            return Promise.resolve(impl(body))
          } catch (e) {
            return Promise.reject(e)
          }
        },
      },
    },
  } as unknown as Anthropic
  return { client, bodies }
}

const REQ: Req = {
  purpose: 'write',
  system: 'S',
  user: 'U',
  schema: { type: 'object' },
  effort: 'medium',
}

void test('anthropicModelCall sends the agreed request and reads the first text block', async () => {
  const { client, bodies } = fakeClient(() => ({
    model: MODEL,
    stop_reason: 'end_turn',
    content: [{ type: 'text', text: '{"a":1}' }],
    usage: {
      input_tokens: 3,
      output_tokens: 4,
      cache_read_input_tokens: 1,
      cache_creation_input_tokens: 2,
    },
  }))
  const res = await anthropicModelCall(client, MODEL)(REQ)
  assert.deepEqual(res.json, { a: 1 })
  assert.equal(res.refused, false)
  assert.equal(res.model, MODEL)
  assert.deepEqual(res.usage, {
    input_tokens: 3,
    output_tokens: 4,
    cache_read_input_tokens: 1,
    cache_creation_input_tokens: 2,
  })
  const b = bodies[0]!
  assert.equal(b['model'], MODEL)
  assert.equal(b['max_tokens'], 16000)
  assert.deepEqual(b['betas'], ['server-side-fallback-2026-07-01'])
  assert.equal(b['fallbacks'], 'default')
  assert.deepEqual(b['system'], [{ type: 'text', text: 'S', cache_control: { type: 'ephemeral' } }])
  assert.deepEqual(b['messages'], [{ role: 'user', content: 'U' }])
  assert.deepEqual(b['output_config'], {
    effort: 'medium',
    format: { type: 'json_schema', schema: { type: 'object' } },
  })
  for (const k of ['temperature', 'top_p', 'top_k', 'thinking']) assert.ok(!(k in b), k)
})

void test('anthropicModelCall: max_tokens is 16000 unless the request sets its own maxTokens', async () => {
  const ok = () => ({
    model: MODEL,
    stop_reason: 'end_turn',
    content: [{ type: 'text', text: '{}' }],
    usage: USAGE,
  })
  const { client, bodies } = fakeClient(ok)
  const call = anthropicModelCall(client, MODEL)
  await call(REQ)
  await call({ ...REQ, maxTokens: 1800 })
  // a value that is not a whole number above 0 is ignored: the default
  for (const bad of [0, -5, 1.5, Number.NaN]) await call({ ...REQ, maxTokens: bad })
  assert.deepEqual(
    bodies.map((b) => b['max_tokens']),
    [16000, 1800, 16000, 16000, 16000, 16000],
  )
  assert.ok(!('maxTokens' in bodies[1]!))
})

void test('anthropicModelCall: refusal, max_tokens, empty and non-JSON output', async () => {
  const mk = (stop_reason: string, content: unknown[]) =>
    fakeClient(() => ({ model: MODEL, stop_reason, content, usage: USAGE })).client
  const text = [{ type: 'text', text: '{"a":1}' }]
  const refused = await anthropicModelCall(mk('refusal', []), MODEL)(REQ)
  assert.equal(refused.refused, true)
  assert.equal(refused.json, null)
  assert.equal((await anthropicModelCall(mk('max_tokens', text), MODEL)(REQ)).json, null)
  assert.equal((await anthropicModelCall(mk('end_turn', []), MODEL)(REQ)).json, null)
  assert.equal(
    (await anthropicModelCall(mk('end_turn', [{ type: 'text', text: 'not json' }]), MODEL)(REQ))
      .json,
    null,
  )
})

void test('anthropicModelCall maps SDK errors by class', async () => {
  const fail = (status: number | undefined) => {
    const { client } = fakeClient(() => {
      throw status === undefined
        ? new Anthropic.APIConnectionError({ message: 'socket closed' })
        : Anthropic.APIError.generate(
            status,
            { error: { message: `E${String(status)}` } },
            `E${String(status)}`,
            new Headers(),
          )
    })
    return anthropicModelCall(client, MODEL)(REQ)
  }
  await assert.rejects(fail(401), NewsStopError)
  await assert.rejects(fail(403), NewsStopError)
  await assert.rejects(fail(429), NewsRetryableError)
  await assert.rejects(fail(500), NewsRetryableError)
  await assert.rejects(fail(undefined), NewsRetryableError)
  await assert.rejects(
    fail(400),
    (e: unknown) => e instanceof NewsJobError && e.message.includes('E400'),
  )
})

void test('C3a fix I1: an offered take text never reaches the failure reason', async () => {
  const take = {
    id: 3,
    reporter: 'mercer' as const,
    critics: [],
    defender: null,
    playerId: 1,
    player: 'Skater A',
    take: 'He pads his points against the weakest clubs in the league.',
    spread: 'some' as const,
    dataAngle: null,
    intensity: 0,
    mild: false,
  }
  const leak = {
    json: {
      ok: false,
      problems: [
        'The post repeats take 3 word for word: "He pads his points against the weakest clubs in the league."',
        'It says he pads his points against the weakest clubs.',
      ],
    },
  }
  const { call } = fakeCall([
    { json: { text: 'one' } },
    leak,
    { json: { text: 'two' } },
    leak,
    { json: { text: 'three' } },
    leak,
  ])
  const r = await writeChecked({ ...args(call, harness()), takesForReview: [take] })
  assert.equal(r.ok, false)
  if (r.ok) return
  assert.ok(!/pads his points/i.test(r.reason), r.reason)
  assert.ok(!/weakest clubs/i.test(r.reason), r.reason)
  assert.ok(r.reason.includes('take 3'))
})

void test('maxWrites: 2 stops after two writes', async () => {
  const { call, reqs } = fakeCall([{ json: { text: 'BAD one' } }, { json: { text: 'BAD two' } }])
  const h = harness()
  const r = await writeChecked({ ...args(call, h), maxWrites: 2 })
  assert.equal(r.ok, false)
  assert.equal(reqs.length, 2)
  assert.match((r as { reason: string }).reason, /^failed after 2 writes: /)
})

void test('trusted: notes and answers reach the review; a function gets the output', async () => {
  const fixed = fakeCall([{ json: { text: 'good one' } }, REVIEW_OK])
  await writeChecked({
    ...args(fixed.call, harness()),
    trusted: { gmNotes: ['A note.'], answers: [] },
  })
  assert.match(fixed.reqs[1]!.user, /true events/)
  assert.match(fixed.reqs[1]!.user, /A note\./)

  const byOut = fakeCall([{ json: { text: 'good one' } }, REVIEW_OK])
  await writeChecked({
    ...args(byOut.call, harness()),
    trusted: (o: { text: string }) => ({ gmNotes: [`Note for ${o.text}.`], answers: [] }),
  })
  assert.match(byOut.reqs[1]!.user, /Note for good one\./)

  const none = fakeCall([{ json: { text: 'good one' } }, REVIEW_OK])
  await writeChecked(args(none.call, harness()))
  assert.ok(!none.reqs[1]!.user.includes('true events'))
  assert.ok(!none.reqs[1]!.user.includes('14.'))
})

void test('rule C (T5): a crude or slur text fails before the review; the rewrite is told without the word', async () => {
  const { call, reqs } = fakeCall([
    { json: { text: 'He called it a shitty night, in his words.' } },
    { json: { text: 'He called it a rough night.' } },
    REVIEW_OK,
  ])
  const h = harness()
  const r = await writeChecked(args(call, h))
  assert.equal(r.ok, true)
  // write, rewrite, review: the crude text never reached the review call
  assert.deepEqual(h.recorded, ['write', 'write', 'review'])
  assert.match(reqs[1]!.user, /crude language/)
  assert.doesNotMatch(reqs[1]!.user, /shit/)
})

void test('rule C (T5): a mild word is not crude', async () => {
  const { call } = fakeCall([{ json: { text: 'That was a damn fine pass.' } }, REVIEW_OK])
  const h = harness()
  const r = await writeChecked(args(call, h))
  assert.equal(r.ok, true)
  assert.deepEqual(h.recorded, ['write', 'review'])
})

void test('anthropicModelCall: a request may name its own model (the story editor)', async () => {
  const { client, bodies } = fakeClient((body) => ({
    model: body['model'],
    stop_reason: 'end_turn',
    content: [{ type: 'text', text: '{}' }],
    usage: USAGE,
  }))
  const call = anthropicModelCall(client, MODEL)
  await call(REQ)
  await call({ ...REQ, model: 'claude-sonnet-5-5' })
  await call({ ...REQ, model: '  ' })
  assert.deepEqual(
    bodies.map((b) => b['model']),
    [MODEL, 'claude-sonnet-5-5', MODEL],
  )
})

// ── Game posts: rewrite only the post at fault ──────────────────────────────────────────────────

/**
 * Task 2026-12-24 rewrite one post: a game's posts where the program check or the review faults
 * one post rewrite that post only; the others keep their accepted text.
 */

type Post = { reporter: ReporterId; text: string; criticized: string[] }

const ORDER: ReporterId[] = [
  'mercer',
  'vale',
  'pettibone',
  'barlow',
  'voss',
  'bergstrom',
  'rink',
  'mercer',
]
const NOT_ABOUT = '7. As Rink, angle "own": Not about Skater A, Skater B: other posts have them.'
const USER = `Write exactly 8 posts.\n${NOT_ABOUT}`

/** About 280 characters, as a real post. */
const postBody = (i: number, tag = 'first') =>
  `Post text number ${String(i + 1)} (${tag}). ` + 'The Boogeymen skated hard all night. '.repeat(7)

/** Usage from the request and the answer, about 4 characters a token (for the cost test). */
const postsUsage = (req: Req, json: unknown): Usage => ({
  input_tokens: Math.ceil((req.system.length + req.user.length) / 4),
  output_tokens: Math.ceil(JSON.stringify(json ?? '').length / 4),
})

/**
 * A fake model. A write answers the posts the prompt asks for: the whole set, or for a post
 * rewrite only the posts it names ("post 3 with reporter ..."). `writeText(i, round)` gives the
 * text of post i in that write; `review(round)` the review's answer.
 */
function fakeModel(opts: {
  writeText?: (i: number, round: number) => string
  review: (round: number, user: string) => { ok: boolean; problems: string[] } | null
  writeJson?: (round: number) => unknown
}) {
  const reqs: Req[] = []
  let writes = 0
  let reviews = 0
  const call: ModelCall = (req) => {
    reqs.push(req)
    let json: unknown
    if (req.purpose === 'write') {
      const round = writes++
      const asked = [...req.user.matchAll(/post (\d+) with reporter "(\w+)"/g)].map(
        (m) => Number.parseInt(m[1]!, 10) - 1,
      )
      const idx = asked.length > 0 ? asked : ORDER.map((_, i) => i)
      json = opts.writeJson?.(round) ?? {
        posts: idx.map((i) => ({
          reporter: ORDER[i],
          text: (
            opts.writeText ?? ((k, r) => postBody(k, r === 0 ? 'first' : `round ${String(r)}`))
          )(i, round),
          criticized: [],
        })),
      }
    } else {
      json = opts.review(reviews++, req.user)
    }
    return Promise.resolve({ json, refused: false, model: MODEL, usage: postsUsage(req, json) })
  }
  return { call, reqs }
}

const postsParse = (v: unknown, reporters: readonly ReporterId[]): { posts: Post[] } => {
  const posts = (v as { posts?: Post[] }).posts
  if (!Array.isArray(posts) || posts.length !== reporters.length) throw new Error('bad count')
  posts.forEach((p, i) => {
    if (p.reporter !== reporters[i]) throw new Error('wrong reporter')
  })
  return { posts }
}

/** The program check of post i: BAD fails; criticising one an earlier post criticised fails. */
const postsCheck = (all: readonly Post[], i: number) => {
  const p = all[i]!
  const problems: string[] = []
  if (p.text.includes('BAD')) problems.push(`post ${String(i + 1)} has BAD`)
  const earlier = all.slice(0, i).flatMap((q) => q.criticized)
  for (const c of p.criticized) if (earlier.includes(c)) problems.push(`${c} piled on`)
  return problems.length === 0 ? { ok: true as const } : { ok: false as const, problems }
}

function postsArgs(call: ModelCall) {
  const recorded: string[] = []
  return {
    recorded,
    a: {
      call,
      system: 'SYS',
      user: USER,
      schema: { type: 'object' },
      order: ORDER,
      parse: postsParse,
      check: postsCheck,
      facts: oct12Facts('game'),
      record: (purpose: 'write' | 'review') => {
        recorded.push(purpose)
        return Promise.resolve()
      },
    },
  }
}

const POSTS_OK = { ok: true, problems: [] }

void test('a review that rejects post 3 rewrites post 3 only; the other posts keep their text', async () => {
  const { call, reqs } = fakeModel({
    review: (r) =>
      r === 0 ? { ok: false, problems: ['Post 3: "skated hard" is an invented event.'] } : POSTS_OK,
  })
  const { a, recorded } = postsArgs(call)
  const r = await writePostsChecked(a)
  assert.equal(r.ok, true)
  if (!r.ok) return
  assert.deepEqual(recorded, ['write', 'review', 'write', 'review'])
  const texts = r.out.posts.map((p) => p.text)
  texts.forEach((t, i) =>
    assert.equal(t, i === 2 ? postBody(2, 'round 1') : postBody(i), `post ${i + 1}`),
  )
  // the rewrite: the first prompt (its "Not about" line too), the 7 kept posts, post 3 alone
  const fix = reqs[2]!.user
  assert.ok(fix.startsWith(USER))
  assert.ok(fix.includes(NOT_ABOUT))
  for (const i of [0, 1, 3, 4, 5, 6, 7]) assert.ok(fix.includes(postBody(i)), `kept post ${i + 1}`)
  assert.ok(fix.includes('Write again only post 3.'))
  assert.ok(fix.includes(`Post 3 (Gord Pettibone), rejected text: ${postBody(2)}`))
  assert.ok(fix.includes('- Post 3: "skated hard" is an invented event.'))
  assert.ok(fix.includes('exactly 1 post, in this order: post 3 with reporter "pettibone".'))
  // the first review asks for post numbers; the second says which posts are unchanged
  assert.ok(reqs[1]!.user.includes('Start each problem with the number of the post'))
  assert.ok(reqs[1]!.user.includes(`Post 3 (Gord Pettibone): ${postBody(2)}`))
  assert.ok(!reqs[1]!.user.includes('passed this review before'))
  assert.ok(
    reqs[3]!.user.includes(
      'Posts 1, 2, 4, 5, 6, 7, 8 passed this review before and are unchanged; posts 3 are new.',
    ),
  )
})

void test('the program check faults post 5 only: post 5 is rewritten before any review', async () => {
  const { call, reqs } = fakeModel({
    writeText: (i, r) =>
      r === 0 && i === 4 ? 'BAD text' : postBody(i, r === 0 ? 'first' : 'fixed'),
    review: () => POSTS_OK,
  })
  const { a, recorded } = postsArgs(call)
  const r = await writePostsChecked(a)
  assert.equal(r.ok, true)
  assert.deepEqual(recorded, ['write', 'write', 'review'])
  assert.ok(reqs[1]!.user.includes('Write again only post 5.'))
  assert.ok(reqs[1]!.user.includes('- post 5 has BAD'))
  if (r.ok) assert.equal(r.out.posts[4]!.text, postBody(4, 'fixed'))
  // no post passed a review yet: the review checks all 8 as new
  assert.ok(!reqs[2]!.user.includes('passed this review before'))
})

void test('the pile-on limit counts earlier posts: the later post is the one at fault', () => {
  const posts: Post[] = ORDER.slice(0, 3).map((reporter, i) => ({
    reporter,
    text: postBody(i),
    criticized: i === 0 || i === 2 ? ['Skater A'] : [],
  }))
  assert.deepEqual([...problemsPerPost(posts, postsCheck).entries()], [[2, ['Skater A piled on']]])
})

void test('checkGamePost: the same problems as checkGamePosts, each with its post, repeats kept', () => {
  const facts = oct12Facts('game')
  const post = (text: string, criticized: string[] = [], zeroCalled: string[] = []) => ({
    reporter: 'mercer' as const,
    text,
    mentions: [],
    clubs: [],
    criticized,
    zeroCalled,
  })
  const posts = [
    post('Skater A had a quiet one, 174 shots.', ['Skater A']),
    post('The Boogeymen took 14 shots.'),
    post('Skater A again, 174 shots.', ['Skater A']),
    post('Zero from Goalie G, 174 times.', [], ['Goalie G']),
    post('Zero again from Goalie G.', [], ['Goalie G']),
  ]
  const ctx = {
    replies: [false, true, false, true, false],
    zeroCalledTonight: [],
    offeredTakes: posts.map(() => []),
  }
  const whole = checkGamePosts(posts, facts, [], ['Goalie G'], ctx)
  const per = posts.map((_, i) => checkGamePost(posts, i, facts, [], ['Goalie G'], ctx))
  const union = [...new Set(per.flatMap((r) => (r.ok ? [] : r.problems)))]
  assert.equal(whole.ok, false)
  assert.deepEqual(union.sort(), (whole.ok ? [] : whole.problems).sort())
  // post 3 has the "174" problem of post 1 too: the whole list holds it once, per post twice
  const p174 = per.map((r) => !r.ok && r.problems.some((x) => x.includes('174')))
  assert.deepEqual(p174, [true, false, true, true, false])
  assert.equal(per[1]!.ok, true)
})

void test('every post at fault: the whole set is written again, as before', async () => {
  const { call, reqs } = fakeModel({
    writeText: (i, r) => (r === 0 ? `BAD ${String(i)}` : postBody(i)),
    review: () => POSTS_OK,
  })
  const { a, recorded } = postsArgs(call)
  const r = await writePostsChecked(a)
  assert.equal(r.ok, true)
  assert.deepEqual(recorded, ['write', 'write', 'review'])
  assert.ok(reqs[1]!.user.includes('Your previous attempt was rejected for these problems.'))
  assert.ok(!reqs[1]!.user.includes('Write again only'))
})

void test('a review problem without a post number goes to the post with the words it quotes', async () => {
  const { call, reqs } = fakeModel({
    writeText: (i, r) =>
      r === 0 && i === 5 ? `${postBody(i)} The sheet says so.` : postBody(i, `${r}`),
    review: (r) =>
      r === 0 ? { ok: false, problems: ['"The sheet says so" names the sheet.'] } : POSTS_OK,
  })
  const r = await writePostsChecked(postsArgs(call).a)
  assert.equal(r.ok, true)
  assert.ok(reqs[2]!.user.includes('Write again only post 6.'))
})

void test('a first review problem that names no post and quotes nothing: the whole set again', async () => {
  const { call, reqs } = fakeModel({
    review: (r) =>
      r === 0 ? { ok: false, problems: ['Two posts make the same point.'] } : POSTS_OK,
  })
  const r = await writePostsChecked(postsArgs(call).a)
  assert.equal(r.ok, true)
  assert.ok(reqs[2]!.user.includes('Your previous attempt was rejected for these problems.'))
})

void test('post 3 still fails after its rewrites: the game fails after 3 writes and 3 reviews', async () => {
  const { call } = fakeModel({
    review: () => ({ ok: false, problems: ['Post 3: an invented event.'] }),
  })
  const { a, recorded } = postsArgs(call)
  const r = await writePostsChecked(a)
  assert.equal(MAX_WRITES, 3)
  assert.deepEqual(recorded, ['write', 'review', 'write', 'review', 'write', 'review'])
  assert.deepEqual(r, { ok: false, reason: 'failed after 3 writes: Post 3: an invented event.' })
})

void test('an unusable rewrite answer keeps the post at fault with its problems', async () => {
  const { call, reqs } = fakeModel({
    writeJson: (round) => (round === 1 ? { posts: [] } : undefined),
    review: (r) => (r === 0 ? { ok: false, problems: ['Post 2: a wrong stat.'] } : POSTS_OK),
  })
  const { a, recorded } = postsArgs(call)
  const r = await writePostsChecked(a)
  assert.equal(r.ok, true)
  assert.deepEqual(recorded, ['write', 'review', 'write', 'write', 'review'])
  assert.ok(reqs[3]!.user.includes('Write again only post 2.'))
  assert.ok(reqs[3]!.user.includes('- Post 2: a wrong stat.'))
  assert.ok(reqs[3]!.user.includes('- bad count'))
})

void test('cost per game stays at or under the whole-set rewrite worst case', async () => {
  const reject = () => ({ ok: false, problems: ['Post 3: an invented event.'] })
  const spend = (reqs: Req[], answers: unknown[]) =>
    reqs.reduce((s, q, i) => s + costUsd(MODEL, postsUsage(q, answers[i])), 0)

  // today: the whole set, 3 writes and 3 reviews
  const old = fakeModel({ review: reject })
  const oldAnswers: unknown[] = []
  const oldCall: ModelCall = async (req) => {
    const res = await old.call(req)
    oldAnswers.push(res.json)
    return res
  }
  await writeChecked({
    call: oldCall,
    system: 'SYS',
    user: USER,
    schema: { type: 'object' },
    parse: (v) => postsParse(v, ORDER),
    check: (o) => {
      const problems = o.posts.flatMap((_, i) => {
        const r = postsCheck(o.posts, i)
        return r.ok ? [] : r.problems
      })
      return problems.length === 0 ? { ok: true as const } : { ok: false as const, problems }
    },
    textForReview: (o) => o.posts.map((p) => p.text).join('\n\n'),
    facts: oct12Facts('game'),
    record: () => Promise.resolve(),
  })

  const now = fakeModel({ review: reject })
  const nowAnswers: unknown[] = []
  const nowCall: ModelCall = async (req) => {
    const res = await now.call(req)
    nowAnswers.push(res.json)
    return res
  }
  await writePostsChecked({ ...postsArgs(nowCall).a })
  assert.equal(now.reqs.length, old.reqs.length)
  assert.ok(
    spend(now.reqs, nowAnswers) <= spend(old.reqs, oldAnswers),
    `${spend(now.reqs, nowAnswers)} > ${spend(old.reqs, oldAnswers)}`,
  )
})

void test('postsNamed reads the post numbers at the start of a problem', () => {
  assert.deepEqual(postsNamed('Post 3: a wrong stat.', 8), [2])
  assert.deepEqual(postsNamed('Post 3 (Gord Pettibone): a wrong stat.', 8), [2])
  assert.deepEqual(postsNamed('**Posts 2 and 5** make the same point.', 8), [1, 4])
  assert.deepEqual(postsNamed('posts 4, 6 & 7: same point', 8), [3, 5, 6])
  assert.deepEqual(postsNamed('Post 9: out of range', 8), [])
  assert.deepEqual(postsNamed('Post 3 and post 5 make the same point.', 8), [2, 4])
  assert.deepEqual(postsNamed('Posts 2-4 repeat the score.', 8), [1, 2, 3])
  assert.deepEqual(postsNamed('Posts 6\u20138: same lesson', 8), [5, 6, 7])
  assert.deepEqual(postsNamed('Post 3 repeats the point of post 6.', 8), [2, 5])
  assert.deepEqual(postsNamed('Posts 2-9: out of range', 8), [])
  assert.deepEqual(postsNamed('The recap posted 3 goals wrong.', 8), [])
  assert.deepEqual(postsNamed('The recap names post 3.', 8), [])
})

void test('a refusal ends at once', async () => {
  const call: ModelCall = () =>
    Promise.resolve({
      json: null,
      refused: true,
      model: MODEL,
      usage: { input_tokens: 1, output_tokens: 1 },
    })
  assert.deepEqual(await writePostsChecked(postsArgs(call).a), { ok: false, reason: 'refused' })
})
