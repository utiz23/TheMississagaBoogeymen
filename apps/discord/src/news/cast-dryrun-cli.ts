/**
 * Cast v2 dry run (task 2026-11-29-press-cast-v2-reporters): what the reporters WRITE for real
 * fact sheets, for a side-by-side of the old and the new voices. Run it once from a checkout of
 * `main` (before) and once from the cast-v2 branch (after) with the same inputs and the same
 * spend counter. READ ONLY: no database, no Discord. Every request but a GET is refused, except
 * the model calls (POST to api.anthropic.com). Nothing is posted and nothing is stored.
 *
 *   pnpm --filter @eanhl/discord build
 *   ANTHROPIC_API_KEY_FILE=... node dist/news/cast-dryrun-cli.js --out /abs/outside/repo.txt \
 *     game:/abs/facts-game-1.json scrum:/abs/facts-game-1.json:12 seven-oh:/abs/facts-game-1.json \
 *     reply:/abs/facts-game-1.json:/abs/exchange.json
 *
 * Samples:
 * - `game:<facts>`: the game's posts with the whole live cast (the "historic" plan), as the news
 *   cycle writes them: one write and a review, then only the posts at fault written again.
 * - `scrum:<facts>:<playerId>`: the first scrum question of each live scrum reporter to the player.
 * - `seven-oh:<facts>`: the bible's 7-0 test night made from the sheet's first game (A 4 G 1 A,
 *   B 4 A, C 12 hits, the goalie 28 saves), then its posts as `game`.
 * - `reply:<facts>:<exchange.json>`: a reporter's answer to a member's message. The JSON is
 *   `{ "reporter", "post", "member", "reply", "kind"?: "reply" | "addressed", "pressLevel"? }`.
 *
 * Env: ANTHROPIC_API_KEY or ANTHROPIC_API_KEY_FILE (never printed); NEWS_MODEL (default
 * claude-opus-5-5, the live model); CAST_DRYRUN_MAX_USD (the hard stop for the whole task,
 * default 15); CAST_DRYRUN_SPENT_USD (what earlier runs spent, default 0); CAST_DRYRUN_RESERVE_USD
 * (no call starts when spent + this would pass the stop, default 0.6). `--fake` answers every call
 * with an empty stub: no key, no cost (a test of the plumbing only).
 *
 * The output file holds members' names and chat text: it must be outside the repo.
 */
import { appendFileSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
import Anthropic from '@anthropic-ai/sdk'
import {
  REPORTERS,
  REPORTER_IDS,
  RETIRED_REPORTER_IDS,
  parseNewsFactsResponse,
  type NewsFactsResponse,
  type NewsGameFacts,
  type ReporterId,
} from '@eanhl/db/news'
import { outPathProblem } from '../memory/editor/dryrun.ts'
import { askQuestion } from '../press/asker.ts'
import { writeWireReply } from '../press/wire-replies.ts'
import { assignGamePosts, samePointFacts } from './assign.ts'
import { costUsd } from './cost.ts'
import { GAME_POSTS_SCHEMA, parseGamePosts } from './outputs.ts'
import { buildGameUserPrompt, buildSystemPrompt } from './prompts.ts'
import { classifyGame } from './situation.ts'
import { anthropicModelCall, checkGamePost, writePostsChecked, type ModelCall } from './writer.ts'

const fail = (m: string): never => {
  console.error(`cast-dryrun: ${m}`)
  process.exit(2)
}
/** A bad sample: it fails alone, the run goes on and its output is kept. */
const bad = (m: string): never => {
  throw new Error(m)
}
const argv = process.argv.slice(2)
const flag = (name: string): string | undefined => {
  const i = argv.indexOf(name)
  return i === -1 ? undefined : argv[i + 1]
}
const fake = argv.includes('--fake')
const verbose = argv.includes('--verbose')
const outArg = flag('--out') ?? fail('--out <file outside the repo> is required')
const outProblem = outPathProblem(outArg, process.cwd(), dirname(fileURLToPath(import.meta.url)))
if (outProblem !== null) fail(outProblem)
const samples = argv.filter((a, i) => !a.startsWith('--') && argv[i - 1] !== '--out')

const env = process.env
const model = env['NEWS_MODEL']?.trim() || 'claude-opus-5-5'
const maxUsd = Number.parseFloat(env['CAST_DRYRUN_MAX_USD'] ?? '15')
const reserveUsd = Number.parseFloat(env['CAST_DRYRUN_RESERVE_USD'] ?? '0.6')
const spentBefore = Number.parseFloat(env['CAST_DRYRUN_SPENT_USD'] ?? '0')
if (![maxUsd, reserveUsd, spentBefore].every(Number.isFinite)) fail('bad spend numbers')

/** GET only, except the model calls. Discord and the web app get nothing but GET. */
function guardedFetch(inner: typeof fetch): typeof fetch {
  return ((input: string | URL | Request, init?: RequestInit) => {
    const url = new URL(input instanceof Request ? input.url : String(input))
    const method = (init?.method ?? (input instanceof Request ? input.method : 'GET')).toUpperCase()
    if (method !== 'GET' && !(method === 'POST' && url.hostname === 'api.anthropic.com')) {
      return Promise.reject(new Error(`cast dry run: ${method} to ${url.hostname} refused`))
    }
    return inner(input, init)
  }) as typeof fetch
}
const safeFetch = guardedFetch(globalThis.fetch.bind(globalThis))
globalThis.fetch = safeFetch

let spent = spentBefore
let calls = 0
const real: ModelCall | null = fake
  ? null
  : (() => {
      const key =
        env['ANTHROPIC_API_KEY']?.trim() ||
        (env['ANTHROPIC_API_KEY_FILE']
          ? readFileSync(env['ANTHROPIC_API_KEY_FILE'], 'utf8').trim()
          : '')
      if (key === '') fail('set ANTHROPIC_API_KEY or ANTHROPIC_API_KEY_FILE')
      return anthropicModelCall(new Anthropic({ apiKey: key, fetch: safeFetch }), model)
    })()

/** Each call is counted from its usage; no call starts when it could pass the hard stop. */
const call: ModelCall = async (req) => {
  if (real === null) {
    return { json: {}, refused: false, model, usage: { input_tokens: 0, output_tokens: 0 } }
  }
  if (spent + reserveUsd > maxUsd) {
    throw new Error(`hard stop: spent $${spent.toFixed(4)}, a call could pass $${String(maxUsd)}`)
  }
  const r = await real(req)
  const c = costUsd(r.model, r.usage)
  spent += c
  calls += 1
  say(
    `cost: call ${String(calls)} ${req.purpose} ${r.model}: in ${String(r.usage.input_tokens)} out ${String(r.usage.output_tokens)} cache-read ${String(r.usage.cache_read_input_tokens ?? 0)} cache-write ${String(r.usage.cache_creation_input_tokens ?? 0)} $${c.toFixed(4)} (total $${spent.toFixed(4)})`,
  )
  // --verbose: each write's posts and each review's verdict (a rejected draft still shows its points).
  if (verbose && r.json !== null) {
    const j = r.json as {
      posts?: { reporter?: string; text?: string }[]
      ok?: boolean
      problems?: string[]
    }
    if (req.purpose === 'write' && !Array.isArray(j.posts)) say('    draft: no posts in the answer')
    if (req.purpose === 'write' && Array.isArray(j.posts)) {
      for (const p of j.posts) say(`    draft [${String(p.reporter)}] ${String(p.text)}`)
    } else if (req.purpose === 'review') {
      say(`    review ok=${String(j.ok)} ${(j.problems ?? []).join(' | ')}`)
    }
  }
  return r
}
const record = (): Promise<void> => Promise.resolve()

const LIVE: readonly ReporterId[] = REPORTER_IDS.filter((r) => !RETIRED_REPORTER_IDS.includes(r))
const out: string[] = [
  `cast dry run, ${fake ? 'FAKE model (no calls)' : model}, ${new Date().toISOString()}`,
  `voices: ${LIVE.map((r) => `${r}=${String(REPORTERS[r].voice.length)}`).join(' ')}`,
]
// The file is written as the run goes (mode 600), so a run that stops keeps its output and its costs.
writeFileSync(outArg, out.join('\n') + '\n', { mode: 0o600 })
const say = (s: string): void => {
  out.push(s)
  appendFileSync(outArg, s + '\n')
}
const load = (file: string): NewsFactsResponse =>
  parseNewsFactsResponse(JSON.parse(readFileSync(file, 'utf8')))

/** The bible's 7-0 test night from a real 6s game (made-up numbers, marked as a test). */
function sevenOh(res: NewsFactsResponse): NewsFactsResponse {
  const r = structuredClone(res)
  const g = r.facts.games[0] ?? bad('no game on the sheet')
  const skaters = g.players.filter((p) => !p.isGoalie)
  const goalie = g.players.find((p) => p.isGoalie)
  const [a, b, c, d] = skaters
  if (a === undefined || b === undefined || c === undefined || d === undefined) {
    throw new Error('the 7-0 night needs 4 skaters')
  }
  if (goalie === undefined && g.aiGoalie === null) {
    throw new Error('the 7-0 night needs a goalie (a member or the AI goalie)')
  }
  const line = (
    p: NewsGameFacts['players'][number],
    goals: number,
    assists: number,
    hits: number,
  ) => Object.assign(p, { goals, assists, points: goals + assists, hits, shots: goals + 2 })
  line(a, 4, 1, 2)
  line(b, 0, 4, 1)
  line(c, 1, 0, 12)
  line(d, 2, 1, 3)
  for (const p of skaters.slice(4)) line(p, 0, 1, 1)
  for (const p of g.players)
    Object.assign(p, { norm: null, bests: [], firsts: [], approaching: [] })
  // The goalie: 28 saves, a shutout (a member goalie, else the AI goalie's line).
  if (goalie !== undefined) Object.assign(goalie, { saves: 28, goalsAgainst: 0, savePct: 100 })
  else if (g.aiGoalie !== null) {
    Object.assign(g.aiGoalie, { saves: 28, shotsAgainst: 28, goalsAgainst: 0, savePct: 100 })
  }
  Object.assign(g, {
    gameMode: '6s',
    result: 'WIN',
    overtime: false,
    scoreFor: 7,
    scoreAgainst: 0,
    endedEarly: false,
    periods: [
      { period: 1, goalsFor: 3, goalsAgainst: 0 },
      { period: 2, goalsFor: 2, goalsAgainst: 0 },
      { period: 3, goalsFor: 2, goalsAgainst: 0 },
    ],
    labels: null,
    patterns: [],
    teamNotes: [],
    newRecords: [],
    context: null,
  })
  if (g.team !== null) Object.assign(g.team, { shotsAgainst: 28, hitsFor: 40, hitsAgainst: 15 })
  r.facts.games = [g]
  r.facts.topFacts = []
  return r
}

async function gamePosts(res: NewsFactsResponse, label: string): Promise<void> {
  const { facts, forbiddenNames } = res
  const game = facts.games[0] ?? bad('no game on the sheet')
  const posts = assignGamePosts({
    game,
    facts,
    situation: classifyGame(game),
    plan: { level: 'historic', posts: LIVE.length },
    now: new Date(),
    night: facts.key,
    activity: [],
    takes: [],
  })
  const order = posts.map((p) => p.reporter)
  // Task 2026-12-24 rewrite one post: as the news cycle, a post at fault is written again alone.
  const used = { write: 0, review: 0 }
  const r = await writePostsChecked({
    call,
    system: buildSystemPrompt(Object.values(REPORTERS)),
    user: buildGameUserPrompt({ facts, posts }),
    schema: GAME_POSTS_SCHEMA,
    order,
    parse: (v, reporters) => parseGamePosts(v, reporters),
    check: (all, i) => {
      const c = checkGamePost(all, i, facts, forbiddenNames, [], {
        replies: posts.map((p) => p.replyTo !== null),
        zeroCalledTonight: [],
        zeroCalledPrevious: [],
        offeredTakes: posts.map(() => []),
      })
      // --verbose: the program check's problems, post by post
      if (verbose && !c.ok) say(`    check post ${String(i + 1)}: ${c.problems.join(' | ')}`)
      return c
    },
    facts,
    record: (purpose) => {
      used[purpose] += 1
      return Promise.resolve()
    },
  })
  say(
    `\n=== ${label}: match ${String(game.matchId)} ${game.result} ${String(game.scoreFor)}-${String(game.scoreAgainst)} (${game.gameMode ?? '?'})`,
  )
  say(
    `plan: ${posts.map((p) => `${p.reporter}/${p.angle}${p.replyTo === null ? '' : `>${String(p.replyTo + 1)}`}`).join(', ')}`,
  )
  // Angle rule task (12-24): each post's fact and the facts listed with it only.
  const owned = samePointFacts(facts, posts)
  const text = (id: string) => facts.topFacts.find((f) => f.id === id)?.text ?? id
  posts.forEach((p, i) => {
    const also = owned[i]!.map(text)
    say(
      `  fact ${String(i + 1)} ${p.reporter}: ${p.factId === null ? '(none: own point)' : text(p.factId)}${also.length === 0 ? '' : ` | also: ${also.join(' / ')}`}`,
    )
  })
  say(`writes ${String(used.write)}, reviews ${String(used.review)}`)
  if (r.ok) for (const p of r.out.posts) say(`[${p.reporter}] ${p.text}`)
  else say(`NOT ACCEPTED: ${r.reason}`)
}

async function scrum(res: NewsFactsResponse, playerId: number): Promise<void> {
  const person = res.facts.people.find((p) => p.playerId === playerId)
  if (person === undefined) bad(`player ${String(playerId)} is not on the sheet`)
  say(`\n=== scrum questions to player ${String(playerId)} (${res.facts.key})`)
  for (const reporter of LIVE.filter((r) => r !== 'rink')) {
    let why = ''
    const q = await askQuestion(
      call,
      {
        facts: res.facts,
        forbiddenNames: res.forbiddenNames,
        reporter,
        heat: 'normal',
        player: { name: person!.name, pressLevel: 'full' },
        gmNotes: [],
        takes: [],
        history: [],
        questionNumber: 1,
      },
      record,
      { onFail: (w) => (why = w), fallback: () => 'FALLBACK' },
    )
    say(`[${reporter}] ${q}${why === '' ? '' : `  (fallback: ${why})`}`)
  }
}

async function reply(res: NewsFactsResponse, file: string): Promise<void> {
  const x = JSON.parse(readFileSync(file, 'utf8')) as {
    reporter: ReporterId
    post: string
    member: string
    reply: string
    kind?: 'reply' | 'addressed'
    pressLevel?: 'full' | 'easy'
  }
  if (!LIVE.includes(x.reporter)) bad(`${file}: reporter must be a live reporter`)
  let why = ''
  const text = await writeWireReply(
    call,
    {
      facts: res.facts,
      forbiddenNames: res.forbiddenNames,
      reporter: x.reporter,
      post: x.post,
      member: { name: x.member, pressLevel: x.pressLevel ?? 'full' },
      reply: x.reply,
      kind: x.kind ?? 'reply',
    },
    record,
    (w) => (why = w),
  )
  say(`\n=== reply by ${x.reporter} to ${x.member} (${file.split('/').pop() ?? file})`)
  say(`member: ${x.reply}`)
  say(`[${x.reporter}] ${text ?? `NO ANSWER${why === '' ? '' : ` (${why})`}`}`)
}

for (const s of samples) {
  const [kind, file, extra] = s.split(':')
  if (file === undefined) fail(`bad sample: ${s}`)
  try {
    if (kind === 'game') await gamePosts(load(file!), 'game posts')
    else if (kind === 'seven-oh') await gamePosts(sevenOh(load(file!)), 'TEST NIGHT 7-0 (made up)')
    else if (kind === 'scrum') await scrum(load(file!), Number.parseInt(extra ?? '', 10))
    else if (kind === 'reply') await reply(load(file!), extra ?? bad(`${s}: no exchange file`))
    else bad(`unknown sample kind: ${s}`)
  } catch (e) {
    say(`\n=== ${s} FAILED: ${e instanceof Error ? e.message : String(e)}`)
    if (e instanceof Error && e.message.startsWith('hard stop')) break
  }
}
say(
  `this run $${(spent - spentBefore).toFixed(4)} in ${String(calls)} calls; task total $${spent.toFixed(4)} (stop $${String(maxUsd)})`,
)
console.log(
  `wrote ${outArg}; this run $${(spent - spentBefore).toFixed(4)}; task total $${spent.toFixed(4)}`,
)
process.exit(0)
