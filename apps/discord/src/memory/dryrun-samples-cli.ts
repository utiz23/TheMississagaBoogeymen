/**
 * Memory dry run WITH a model: what each writer would WRITE when the memory block is on. For
 * checking the "when to use a line" rules. It writes nothing (no table, no switch, no Discord) and
 * records no offer: the database is only read, and the memory switch is forced ON in this process
 * only (`getMemoryToWriters` is replaced; `setMemoryToWriters` is never called). The review call
 * is skipped (a stub answers "ok") unless SAMPLE_REVIEW=1: the program checks (numbers, names, forbidden
 * names) still run. Every draft is printed, accepted or not.
 *
 *   DATABASE_URL=...?default_transaction_read_only=on ANTHROPIC_API_KEY=... \
 *     node dist/memory/dryrun-samples-cli.js game_post:facts-game.json game_article:facts-game.json:pettibone \
 *       night:facts-night.json:barlow scrum:facts-night.json:mercer:3 interview:facts-night.json:pettibone:5
 *
 * Claims (memory step 2): `--claims claims-drafts.json` lays the claim drafts of the C13 dry-run
 * file over the cards and storylines, in memory only. `--synthetic-contradiction PLAYER_ID` adds one
 * made-up contradicted position claim marked [SYNTHETIC]. Either flag, or `--force-claims`, forces the
 * `claims_to_writers` switch ON in this process only; without them the real switch is read.
 * Nothing is written: no event, no offer, no switch.
 *
 * Each argument is `kind:factsFile[:reporter[:playerId]]` with kind game_post, game_article,
 * night, scrum or interview. Env: NEWS_MODEL (default claude-sonnet-5-5), SAMPLE_WRITES (writes per
 * piece, default 2), SAMPLE_MAX_USD (stop above this spend, default 1.2), SAMPLE_REVIEW=1 (run the real review call). The key is read from the
 * environment only and never printed.
 */
import { readFileSync } from 'node:fs'
import Anthropic from '@anthropic-ai/sdk'
import {
  REPORTERS,
  REPORTER_IDS,
  parseNewsFactsResponse,
  planBuzz,
  type MemoryEventDraft,
  type MemoryForWriter,
  type MemoryWriter,
  type NewsFactsResponse,
  type ReporterId,
} from '@eanhl/db/news'
import { costUsd } from '../news/cost.ts'
import { assignGamePosts } from '../news/assign.ts'
import { checkArticleFacts, checkGamePosts } from '../news/fact-check.ts'
import { ARTICLE_SCHEMA, GAME_POSTS_SCHEMA, parseArticle, parseGamePosts } from '../news/outputs.ts'
import {
  buildArticleUserPrompt,
  buildGameArticleUserPrompt,
  buildGameUserPrompt,
  buildSystemPrompt,
} from '../news/prompts.ts'
import { classifyGame } from '../news/situation.ts'
import { anthropicModelCall, writeChecked, type ModelCall } from '../news/writer.ts'
import { askQuestion } from '../press/asker.ts'
import { askInterviewQuestion } from '../press/interview-asker.ts'
import { daysSinceNight, STALE_NIGHT_DAYS } from '../press/interview-absence.ts'
import { alreadyGiven } from '../press/memory.ts'
import { pressMemoryDeps } from '../press/memory-db.ts'
import {
  describeClaimsOverlay,
  dryRunDeps,
  parseClaimsDraftsText,
  reviewTextOf,
  syntheticContradiction,
} from './dryrun.ts'
import { memoryNames, memoryNumbers, memoryTrusted } from './format.ts'
import { loadMemoryForWriter } from './load.ts'

/** Flags and their values come off the command line; what is left are the `kind:file...` samples. */
const flagValue = (name: string): string | undefined => {
  const i = process.argv.indexOf(name)
  return i === -1 ? undefined : process.argv[i + 1]
}
const claimsFile = flagValue('--claims')
const syntheticRaw = flagValue('--synthetic-contradiction')
const syntheticFor = syntheticRaw === undefined ? undefined : Number.parseInt(syntheticRaw, 10)
const forceClaims =
  process.argv.includes('--force-claims') || claimsFile !== undefined || syntheticRaw !== undefined
const sampleArgs: string[] = []
{
  const argv = process.argv.slice(2)
  for (let i = 0; i < argv.length; i += 1) {
    const a = argv[i]!
    if (a === '--claims' || a === '--synthetic-contradiction') i += 1
    else if (a !== '--force-claims') sampleArgs.push(a)
  }
}

const KINDS = ['game_post', 'game_article', 'night', 'scrum', 'interview'] as const
type Kind = (typeof KINDS)[number]

const apiKey = process.env['ANTHROPIC_API_KEY'] ?? ''
if (apiKey === '' || (process.env['DATABASE_URL'] ?? '') === '') {
  console.error('dryrun-samples: set ANTHROPIC_API_KEY and DATABASE_URL (read only).')
  process.exit(2)
}
const model = process.env['NEWS_MODEL'] ?? 'claude-sonnet-5-5'
const writesPerPiece = Number.parseInt(process.env['SAMPLE_WRITES'] ?? '2', 10)
const withReview = process.env['SAMPLE_REVIEW'] === '1'
const maxUsd = Number.parseFloat(process.env['SAMPLE_MAX_USD'] ?? '1.2')

let spent = 0
const client = new Anthropic({ apiKey })
const real = anthropicModelCall(client, model)
const drafts: string[] = []
/** Real model for writes; a stub "ok" for reviews; stops when the spend cap is reached. */
const call: ModelCall = async (req) => {
  if (req.purpose === 'review' && !withReview) {
    return {
      json: { ok: true, problems: [] },
      refused: false,
      model,
      usage: { input_tokens: 0, output_tokens: 0 },
    }
  }
  if (spent >= maxUsd) throw new Error(`spend cap reached ($${spent.toFixed(2)})`)
  const r = await real(req)
  spent += costUsd(r.model, r.usage)
  if (req.purpose === 'write') drafts.push(JSON.stringify(r.json))
  return r
}
const record = (): Promise<void> => Promise.resolve()

const q = await import('@eanhl/db/queries')
const now = new Date()
const claimDrafts: MemoryEventDraft[] = []
if (claimsFile !== undefined) {
  let text: string
  try {
    text = readFileSync(claimsFile, 'utf8')
  } catch {
    console.error(`dryrun-samples: cannot read ${claimsFile}.`)
    process.exit(2)
  }
  const parsed = parseClaimsDraftsText(text)
  if (!parsed.ok) {
    console.error(`dryrun-samples: ${claimsFile} is not a usable claims file:`)
    for (const e of parsed.errors) console.error(`  - ${e}`)
    process.exit(2)
  }
  claimDrafts.push(...parsed.drafts)
}
if (syntheticRaw !== undefined) {
  if (syntheticFor === undefined || !Number.isSafeInteger(syntheticFor)) {
    console.error('dryrun-samples: --synthetic-contradiction needs a player id.')
    process.exit(2)
  }
  claimDrafts.push(syntheticContradiction(syntheticFor, now))
}
// Read only. The memory switch (and the claim switch when forced) is ON in this process only; the
// real switches are never written and an offer is never recorded (it fails loud).
const base = dryRunDeps(
  pressMemoryDeps((m) => {
    console.error(m)
  }),
  { drafts: claimDrafts, forceClaims },
)
console.log(
  `${describeClaimsOverlay(claimDrafts)}${forceClaims ? '; claims_to_writers forced ON in this process only' : '; claim switch read from the database'}`,
)
const pinned = await q.getPinnedStoryline().catch(() => null)

async function memoryFor(
  writer: MemoryWriter,
  res: NewsFactsResponse,
  reporter: ReporterId | null,
  conversationPlayerId: number | null,
): Promise<MemoryForWriter | null> {
  return loadMemoryForWriter(base, {
    writer,
    now,
    reporter,
    facts: res.facts,
    conversationPlayerId,
    forbiddenNames: res.forbiddenNames,
    already: alreadyGiven({
      pinnedStorylineKey: pinned === null ? null : `gm:pin:${String(pinned.id)}`,
    }),
  })
}

const extra = (mem: MemoryForWriter | null) => ({
  extraNumbers: memoryNumbers(mem),
  ...(memoryNames(mem).length === 0 ? {} : { extraNames: memoryNames(mem) }),
})
const trustedOf = (mem: MemoryForWriter | null) => ({
  gmNotes: memoryTrusted(mem),
  answers: [],
})
const DESK = { criticizedTonight: [], zeroCalledTonight: [], zeroCalledPrevious: [], ownRecent: {} }
const system = (): string => buildSystemPrompt(Object.values(REPORTERS))

function show(title: string, mem: MemoryForWriter | null, text: string, accepted: string): void {
  console.log(`\n${'='.repeat(78)}\n${title}  [${accepted}]`)
  if (mem === null) console.log('memory: none')
  else {
    console.log(
      `memory offered: ${String(mem.cards.length)} cards, ${String(mem.storylines.length)} storylines`,
    )
    for (const c of mem.cards) console.log(`  card | ${c.text.replace(/\n/g, ' / ')}`)
    for (const s of mem.storylines) console.log(`  story| ${s.text}`)
  }
  console.log('---\n' + text)
}

for (const arg of sampleArgs) {
  const [kindRaw, file, reporterRaw, playerRaw] = arg.split(':')
  const kind = KINDS.find((k) => k === kindRaw)
  const reporter = REPORTER_IDS.find((r) => r === reporterRaw) ?? 'barlow'
  if (kind === undefined || file === undefined) {
    console.error(`bad sample: ${arg}`)
    continue
  }
  const res = parseNewsFactsResponse(JSON.parse(readFileSync(file, 'utf8')))
  const { facts, forbiddenNames } = res
  const before = spent
  drafts.length = 0
  try {
    if (kind === 'game_post' && facts.kind === 'game') {
      const game = facts.games[0]
      if (game === undefined) throw new Error('no game on the sheet')
      const mem = await memoryFor('game_post', res, null, null)
      const plan = planBuzz(game, facts)
      const posts = assignGamePosts({
        game,
        facts,
        situation: classifyGame(game),
        plan,
        now,
        night: facts.key,
        activity: [],
        takes: [],
      })
      const order = posts.map((p) => p.reporter)
      const r = await writeChecked({
        call,
        system: system(),
        user: buildGameUserPrompt({
          facts,
          posts,
          ctx: { ...DESK, ...(mem ? { memory: mem } : {}) },
        }),
        schema: GAME_POSTS_SCHEMA,
        parse: (v) => parseGamePosts(v, order),
        check: (out) =>
          checkGamePosts(out.posts, facts, forbiddenNames, [], {
            replies: posts.map((p) => p.replyTo !== null),
            zeroCalledTonight: [],
            zeroCalledPrevious: [],
            offeredTakes: posts.map(() => []),
            ...extra(mem),
          }),
        textForReview: (out) => out.posts.map((p) => p.text).join('\n'),
        criticizedForReview: (out) => [...new Set(out.posts.flatMap((p) => p.criticized))],
        trusted: trustedOf(mem),
        maxWrites: writesPerPiece,
        facts,
        record,
      })
      const text = r.ok
        ? r.out.posts.map((p) => `${REPORTERS[p.reporter].name}: ${p.text}`).join('\n\n')
        : `NOT ACCEPTED: ${r.reason}\nlast draft: ${drafts[drafts.length - 1] ?? ''}`
      show(`game_post match ${String(game.matchId)}`, mem, text, r.ok ? 'accepted' : 'not accepted')
    } else if (
      (kind === 'game_article' || kind === 'night') &&
      (facts.kind === 'game' || facts.kind === 'night')
    ) {
      const mem = await memoryFor(kind === 'night' ? 'night' : 'game_article', res, reporter, null)
      const rep = REPORTERS[reporter]
      const ctx = { ...DESK, ...(mem ? { memory: mem } : {}) }
      const user =
        kind === 'night'
          ? buildArticleUserPrompt({ facts, reporter: rep, ctx })
          : buildGameArticleUserPrompt({ facts, reporter: rep, kind: 'game', ctx })
      const r = await writeChecked({
        call,
        system: system(),
        user,
        schema: ARTICLE_SCHEMA,
        parse: parseArticle,
        check: (x) =>
          checkArticleFacts(x, facts, forbiddenNames, [], {
            reporter,
            ...(kind === 'game_article' ? { length: 'game-story' as const } : {}),
            zeroCalledTonight: [],
            zeroCalledPrevious: [],
            offeredTakes: [],
            ...extra(mem),
          }),
        textForReview: (x) => reviewTextOf(reporter, x),
        criticizedForReview: (x) => x.criticized,
        trusted: trustedOf(mem),
        maxWrites: writesPerPiece,
        facts,
        record,
      })
      const text = r.ok
        ? [r.out.headline, r.out.dek, ...r.out.paragraphs].join('\n\n')
        : `NOT ACCEPTED: ${r.reason}\nlast draft: ${drafts[drafts.length - 1] ?? ''}`
      show(`${kind} ${facts.key}, ${reporter}`, mem, text, r.ok ? 'accepted' : 'not accepted')
    } else if (kind === 'scrum' || kind === 'interview') {
      const playerId = Number.parseInt(playerRaw ?? '', 10)
      const person = facts.people.find((p) => p.playerId === playerId)
      const name =
        person?.name ??
        (await q
          .loadDisplayNames([playerId])
          .then((m) => m.get(playerId) ?? `player ${String(playerId)}`))
      const mem = await memoryFor(kind, res, reporter, playerId)
      const player = { name: name ?? `player ${String(playerId)}`, pressLevel: 'full' as const }
      let fails = ''
      const text =
        kind === 'scrum'
          ? await askQuestion(
              call,
              {
                facts,
                forbiddenNames,
                reporter,
                heat: 'normal',
                player,
                gmNotes: [],
                takes: [],
                history: [],
                questionNumber: 1,
                ...(mem ? { memory: mem } : {}),
              },
              record,
              { onFail: (w) => (fails = w), fallback: () => 'FALLBACK' },
            )
          : await askInterviewQuestion(
              call,
              {
                facts,
                forbiddenNames,
                takes: [],
                reporter,
                player,
                topic: null,
                history: [],
                position: 1,
                ...(daysSinceNight(facts.key, now) > STALE_NIGHT_DAYS
                  ? {
                      absence: {
                        night: facts.key,
                        days: daysSinceNight(facts.key, now),
                        club: null,
                      },
                    }
                  : {}),
                ...(mem ? { memory: mem } : {}),
              },
              record,
            ).then((t) => {
              if (t === null) fails = 'no question (checks failed)'
              return t ?? 'NO QUESTION'
            })
      show(
        `${kind} to ${player.name}, ${reporter}`,
        mem,
        text,
        fails === '' ? 'accepted' : `fallback: ${fails}`,
      )
      if (fails !== '') console.log(`drafts: ${drafts.join(' | ')}`)
    } else {
      console.error(`sample ${arg}: the facts file does not fit the kind`)
    }
  } catch (e) {
    console.error(`sample ${arg} failed: ${e instanceof Error ? e.message : String(e)}`)
  }
  console.log(`cost of this piece: $${(spent - before).toFixed(3)} (total $${spent.toFixed(3)})`)
}
console.log(`\nTOTAL SPEND $${spent.toFixed(3)} on ${model}`)
process.exit(0)
