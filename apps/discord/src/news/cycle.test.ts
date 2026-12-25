import test from 'node:test'
import assert from 'node:assert/strict'
import type {
  RelationshipRow,
  NewNewsItem,
  NewNewsStance,
  NewNewsUsage,
  NewsItemRow,
  NewsJobKind,
} from '@eanhl/db/queries'
import {
  REPORTER_IDS,
  nightQuietMs,
  REPORTERS,
  planBuzz,
  type MemberReturn,
  type MemoryForWriter,
  type MemoryStoryline,
  type NewsFactsResponse,
  type NewsGameFacts,
  type ReporterId,
} from '@eanhl/db/news'
import { FINALS_START, type ClubFinalsFacts } from '../club-finals.ts'
import { RETURN_START } from '../return-moment.ts'
import { WebhookOutcomeUnknownError } from '../webhook.ts'
import { MEMORY_START } from '../memory/format.ts'
import {
  createNewsCycleState,
  finalsKeysOf,
  NEWS_GAME_WINDOW_MS,
  NEWS_POST_SPACING_MS,
  runNewsCycle,
  tasteHitsFor,
  type NewsCycleOptions,
  type NewsDeps,
  type NewsOutgoing,
  type NewsRemoval,
  type NewsSent,
  type NewsStore,
} from './cycle.ts'
import { assignGamePosts, type ActivityKind } from './assign.ts'
import { pressForSheet } from './press-material.ts'
import type { PinnedStoryline } from '@eanhl/db/queries'
import { PINNED_START, PRESS_ROOM_START, SYSTEM_RULES, relationshipsBlock } from './prompts.ts'
import { classifyGame } from './situation.ts'
import type { NewsWebhookPayload } from './messages.ts'
import { ARTICLE_SCHEMA, FEATURE_SCHEMA, GAME_POSTS_SCHEMA, REVIEW_SCHEMA } from './outputs.ts'
import { oct12Facts, oct12Response } from './test-fixtures.ts'
import { itemRow } from '../press/test-fakes.ts'
import { NEWS_RULES_VERSION } from './rules-version.ts'
import { NewsJobError, NewsRetryableError, NewsStopError, type ModelCall } from './writer.ts'

const NOW = new Date('2026-10-24T12:00:00Z') // a Saturday
const MIN = 60_000

/** A webhook send result, as the webhook adapter returns it. */
const viaWebhook = (messageId: string): NewsSent => ({ messageId, via: 'webhook', channelId: null })

type Deletion = Awaited<ReturnType<NewsStore['listDiscordDeletions']>>[number]

/** A deleted item whose webhook message is still on Discord. */
const webhookDeletion = (id: number): Deletion => ({
  id,
  messageId: `m${String(id)}`,
  via: 'webhook',
  channelId: null,
  reporter: 'barlow',
})

type Job = {
  id: number
  kind: string
  key: string
  status: string
  attempts: number
  error: string | null
}

/**
 * A 2-3 overtime loss in 6s: buzz "normal" (overtime 2 + close 1 + the
 * sheet's milestone 2, x1.25 = 6.25), so 2 posts: Dex Mercer's recap and one more.
 */
function lossGame(matchId: number): NewsGameFacts {
  const base = oct12Response('game').facts.games[0]!
  return {
    ...base,
    matchId,
    result: 'OTL',
    overtime: true,
    scoreFor: 2,
    scoreAgainst: 3,
    context: {
      result: 'rolling',
      streakBefore: null,
      streakAfter: { kind: 'L', count: 1 },
      last10: { wins: 8, losses: 1, otl: 1 },
      margin: 'close',
      surprise: 'expected',
      night: [],
    },
  }
}

function gameResponse(matchId: number): NewsFactsResponse {
  const r = oct12Response('game')
  return { ...r, facts: { ...r.facts, games: [lossGame(matchId)] } }
}

/** The first match id from 501 whose second post is a reply to the recap (the seeded draw). */
const REPLY_GAME = (() => {
  for (let id = 501; id < 900; id++) {
    const facts = gameResponse(id).facts
    const game = facts.games[0]!
    const p = assignGamePosts({
      game,
      facts,
      situation: classifyGame(game),
      plan: planBuzz(game, facts),
      now: NOW,
      night: '2026-10-12',
      activity: [],
    })
    if (p.length === 2 && p[1]!.replyTo === 0) return id
  }
  throw new Error('no reply game')
})()

const FILLER = Array.from({ length: 300 }, () => 'hockey').join(' ')

/** Answers by schema: posts for the assigned reporter ids, a long article, a passing review. */
const goodWriter: ModelCall = async (req) => {
  const base = {
    refused: false,
    model: 'claude-opus-5-5',
    usage: { input_tokens: 1000, output_tokens: 100 },
  }
  if (req.schema === GAME_POSTS_SCHEMA) {
    const ids = [...req.user.matchAll(/\(id "(\w+)"\)/g)].map((m) => m[1])
    return {
      ...base,
      json: {
        posts: ids.map((id) => ({
          reporter: id,
          text: `The Boogeymen took 14 shots, says ${String(id)}.`,
          mentions: [],
          clubs: [],
          criticized: [],
          zeroCalled: [],
          stances: [],
          takesUsed: [],
        })),
      },
    }
  }
  if (req.schema === ARTICLE_SCHEMA) {
    return {
      ...base,
      json: {
        headline: 'A Long Night On The Ice',
        dek: 'The club skated.',
        paragraphs: [FILLER],
        summary: 'The club skated.',
        mentions: [],
        clubs: [],
        criticized: [],
        zeroCalled: [],
        stances: [],
        takesUsed: [],
      },
    }
  }
  if (req.schema === FEATURE_SCHEMA) {
    return {
      ...base,
      json: {
        headline: 'The Week In Numbers',
        dek: 'A week of hockey.',
        paragraphs: [FILLER, FILLER],
        summary: 'The week.',
        mentions: [],
        clubs: [],
        criticized: [],
        zeroCalled: [],
        stances: [],
        takesUsed: [],
        prediction: 'Someone finally beats the goalie.',
        receipt: req.user.includes("Last week's prediction: none.") ? '' : 'It did not come true.',
        receiptVerdict: req.user.includes("Last week's prediction: none.") ? 'none' : 'miss',
      },
    }
  }
  assert.equal(req.schema, REVIEW_SCHEMA)
  return { ...base, json: { ok: true, problems: [] } }
}

function harness(
  over: { candidates?: number[]; store?: Partial<NewsStore>; deps?: Partial<NewsDeps> } = {},
) {
  const events: string[] = []
  const jobs = new Map<string, Job>()
  const items = new Map<number, NewsItemRow>()
  const usage: NewNewsUsage[] = []
  const stances: NewNewsStance[] = []
  const sent: NewsWebhookPayload[] = []
  const outgoing: NewsOutgoing[] = []
  const removed: NewsRemoval[] = []
  const dry: { key: string; payload: NewsWebhookPayload }[] = []
  const writerCalls: string[] = []
  const state = {
    enabled: true,
    spend: 0,
    candidates: over.candidates ?? [],
    nights: [] as { night: string; lastEnd: Date }[],
    nightGames: {} as Record<string, number>,
    deletions: [] as Deletion[],
    disabled: [] as ReporterId[],
    triggers: [] as { itemId: number; night: string; isTest: boolean }[],
  }
  let nextJob = 1
  let nextItem = 1
  let msg = 100
  const open = (j: Job | undefined) => j === undefined || (j.status === 'failed' && j.attempts < 3)

  const store: NewsStore = {
    listDiscordDeletions: async () => state.deletions,
    markDiscordDeleted: async (id) => {
      events.push(`deleted:${String(id)}`)
      state.deletions = state.deletions.filter((d) => d.id !== id)
    },
    getNewsEnabled: async () => state.enabled,
    monthNewsSpendUsd: async () => state.spend,
    listUndeliveredNewsItems: async () =>
      [...items.values()].filter(
        (i) => i.discordStatus === 'failed' && i.discordAttempts < 3 && !i.isTest,
      ),
    newsItemReporter: async (id) => items.get(id)?.reporter ?? null,
    listGameJobCandidates: async ({ since, limit }) => {
      events.push(`candidates:${String(NOW.getTime() - since.getTime())}:${String(limit)}`)
      return state.candidates.filter((id) => open(jobs.get(`game:${String(id)}`))).slice(0, limit)
    },
    listEndedNights: async ({ now, since }) =>
      state.nights
        .filter(
          (n) =>
            now.getTime() - n.lastEnd.getTime() >= nightQuietMs(n.lastEnd) &&
            n.lastEnd.getTime() > since.getTime() &&
            open(jobs.get(`night:${n.night}`)),
        )
        .map((n) => n.night),
    countNightGames: async (nights) =>
      nights.reduce((sum, n) => sum + (state.nightGames[n] ?? 0), 0),
    claimNewsJob: async (kind, key) => {
      const k = `${kind}:${key}`
      const j = jobs.get(k)
      if (!open(j)) return null
      events.push(`claim:${k}`)
      if (j) {
        j.status = 'pending'
        j.attempts++
        return j.id
      }
      const id = nextJob++
      jobs.set(k, { id, kind, key, status: 'pending', attempts: 1, error: null })
      return id
    },
    markNewsJob: async (jobId, status, error) => {
      const j = [...jobs.values()].find((x) => x.id === jobId)!
      j.status = status
      j.error = error
      events.push(`job:${j.kind}:${j.key}:${status}`)
    },
    insertNewsItem: async (item: NewNewsItem) => {
      const id = nextItem++
      items.set(id, {
        id,
        jobId: item.jobId ?? null,
        kind: item.kind,
        reporter: item.reporter,
        matchId: item.matchId ?? null,
        night: item.night ?? null,
        weekStart: item.weekStart ?? null,
        replyTo: item.replyTo ?? null,
        slug: item.slug ?? null,
        headline: item.headline ?? null,
        dek: item.dek ?? null,
        body: item.body,
        summary: item.summary ?? null,
        mentions: item.mentions ?? [],
        facts: item.facts ?? null,
        criticized: item.criticized ?? [],
        prediction: item.prediction ?? null,
        featureKind: item.featureKind ?? null,
        receiptVerdict: item.receiptVerdict ?? null,
        zeroCalled: item.zeroCalled ?? [],
        takesUsed: item.takesUsed ?? [],
        rulesVersion: item.rulesVersion ?? null,
        sendAfter: item.sendAfter ?? null,
        isCorrection: item.isCorrection ?? false,
        isGameRecap: item.isGameRecap ?? false,
        isTest: item.isTest ?? false,
        discordStatus: item.discordStatus ?? 'pending',
        discordAttempts: 0,
        discordMessageId: null,
        discordVia: 'webhook',
        discordChannelId: null,
        lastError: null,
        deletedAt: null,
        discordDeletedAt: null,
        createdAt: NOW,
      })
      events.push(`insert:${String(id)}`)
      return id
    },
    markNewsItemPosted: async (id, messageId, via, channelId) => {
      const i = items.get(id)!
      i.discordStatus = 'posted'
      i.discordMessageId = messageId
      i.discordVia = via
      i.discordChannelId = channelId
      events.push(`posted:${String(id)}`)
    },
    markNewsItemFailed: async (id, error) => {
      const i = items.get(id)!
      i.discordStatus = 'failed'
      i.discordAttempts++
      i.lastError = error
      events.push(`item-failed:${String(id)}`)
    },
    markNewsItemSkipped: async (id, reason) => {
      items.get(id)!.discordStatus = 'skipped'
      events.push(`item-skipped:${String(id)}:${reason}`)
    },
    reporterActivity: async () => {
      const real = [...items.values()].filter((i) => !i.isTest)
      // As the query: a feature, a night recap, a game's first post (recap), or a reaction.
      const kindOf = (i: NewsItemRow): ActivityKind =>
        i.kind === 'article'
          ? i.weekStart !== null
            ? 'feature'
            : 'night'
          : i.replyTo === null &&
              !real.some((p) => p.kind === 'post' && p.matchId === i.matchId && p.id < i.id)
            ? 'recap'
            : 'reaction'
      return real.map((i) => ({
        reporter: i.reporter,
        night: i.night,
        createdAt: i.createdAt,
        kind: kindOf(i),
      }))
    },
    recentReporterPieces: async () => [],
    nightPostsForPrompt: async (night, includeTest) =>
      [...items.values()]
        .filter(
          (i) =>
            i.kind === 'post' &&
            i.night === night &&
            i.deletedAt === null &&
            (includeTest || !i.isTest),
        )
        .map((i) => ({ reporter: i.reporter, text: i.body })),
    takesUsedSince: async () => [],
    listGameArticleRetries: async () => [],
    lastFeature: async () => {
      const f = [...items.values()]
        .filter((i) => !i.isTest && i.deletedAt === null && i.featureKind !== null)
        .at(-1)
      return f ? { kind: f.featureKind!, prediction: f.prediction, weekStart: f.weekStart } : null
    },
    nightCriticized: async (night, includeTest) => [
      ...new Set(
        [...items.values()]
          .filter((i) => i.night === night && i.deletedAt === null && (includeTest || !i.isTest))
          .flatMap((i) => i.criticized),
      ),
    ],
    nightZeroCalled: async (night, includeTest) => {
      const live = [...items.values()].filter(
        (i) => i.deletedAt === null && (includeTest || !i.isTest) && i.night !== null,
      )
      const previous = live
        .map((i) => i.night!)
        .filter((n) => n < night)
        .sort()
        .at(-1)
      const names = (n: string | undefined) => [
        ...new Set(live.filter((i) => i.night === n).flatMap((i) => i.zeroCalled)),
      ]
      return { tonight: names(night), previous: previous === undefined ? [] : names(previous) }
    },
    listDisabledReporters: async () => state.disabled,
    listDueNewsItems: async (now, limit) =>
      [...items.values()]
        .filter(
          (i) =>
            i.discordStatus === 'pending' &&
            i.sendAfter !== null &&
            i.sendAfter <= now &&
            !i.isTest &&
            i.deletedAt === null &&
            // As the query: never ahead of an earlier failed post of the same job.
            ![...items.values()].some(
              (r) =>
                r.jobId !== null &&
                r.jobId === i.jobId &&
                r.id < i.id &&
                r.deletedAt === null &&
                r.sendAfter === null &&
                r.discordStatus === 'failed' &&
                r.discordAttempts < 3,
            ),
        )
        .sort((a, b) => a.sendAfter!.getTime() - b.sendAfter!.getTime() || a.id - b.id)
        .slice(0, limit),
    claimDueNewsItem: async (id) => {
      const i = items.get(id)
      if (i === undefined || i.sendAfter === null || i.discordStatus !== 'pending') return false
      i.sendAfter = null
      return true
    },
    insertStance: async (st) => {
      stances.push(st)
      return stances.length
    },
    recordNewsUsage: async (row) => void usage.push(row),
    nightHasActiveScrum: async () => false,
    nightPressMaterial: async () => ({ quotes: [], gmNotes: [] }),
    listReactionTriggersWithoutJob: async (includeTest, limit) =>
      state.triggers
        .filter(
          (t) =>
            (includeTest || !t.isTest) &&
            items.get(t.itemId)?.deletedAt === null &&
            open(jobs.get(`reaction:${String(t.itemId)}`)),
        )
        .slice(0, limit)
        .map((t) => ({
          ...t,
          matchId: items.get(t.itemId)!.matchId,
          reporter: items.get(t.itemId)!.reporter,
        })),
    getReactionItem: async (id) => {
      const i = items.get(id)
      if (i === undefined || i.deletedAt !== null) return null
      const job = [...jobs.values()].find((j) => j.id === i.jobId)
      return {
        id: i.id,
        kind: i.kind,
        reporter: i.reporter,
        matchId: i.matchId,
        night: i.night,
        headline: i.headline,
        dek: i.dek,
        body: i.body,
        isTest: i.isTest,
        isCorrection: i.isCorrection,
        jobKind: (job?.kind ?? null) as NewsJobKind | null,
        createdAt: i.createdAt,
      }
    },
    ...over.store,
  }

  const deps: NewsDeps = {
    store,
    fetchFacts: async (kind, key) => {
      events.push(`fetch:${kind}:${key}`)
      if (kind === 'game') return gameResponse(Number(key))
      const r = oct12Response(kind)
      return { ...r, facts: { ...r.facts, key } }
    },
    writer: async (req) => {
      writerCalls.push(req.purpose)
      return goodWriter(req)
    },
    send: async (m) => {
      outgoing.push(m)
      sent.push(m.payload)
      events.push(`send:${m.payload.username}`)
      return viaWebhook(`m${String(msg++)}`)
    },
    remove: async ({ id, messageId, via, channelId, reporter }) => {
      removed.push({ id, messageId, via, channelId, reporter })
      events.push(`remove:${messageId}`)
    },
    writeDryRun: async (key, payload) => {
      dry.push({ key, payload })
      events.push(`dry:${key}`)
    },
    pause: async (ms) => void events.push(`pause:${String(ms)}`),
    log: (m) => void events.push(`log:${m}`),
    now: () => NOW,
    ...over.deps,
  }
  const opts: NewsCycleOptions = {
    dryRun: false,
    siteUrl: 'https://boogeymen.app',
    monthlyLimitUsd: 10,
    state: createNewsCycleState(),
  }
  return {
    deps,
    opts,
    state,
    events,
    jobs,
    items,
    usage,
    sent,
    outgoing,
    removed,
    dry,
    writerCalls,
    stances,
  }
}

const logs = (events: string[]) => events.filter((e) => e.startsWith('log:'))

// ── Game jobs ───────────────────────────────────────────────────────────────

void test('game: two candidates ⇒ two jobs, posts sent in order with a pause between sends, jobs done', async () => {
  const h = harness({ candidates: [REPLY_GAME, 9502] })
  const s = await runNewsCycle(h.deps, h.opts)
  assert.ok(h.events.includes(`candidates:${String(NEWS_GAME_WINDOW_MS)}:5`))
  assert.equal(NEWS_GAME_WINDOW_MS, 86_400_000)
  assert.equal(h.jobs.get(`game:${String(REPLY_GAME)}`)?.status, 'done')
  assert.equal(h.jobs.get('game:9502')?.status, 'done')
  const names = h.sent.map((p) => p.username)
  // Game 1: Mercer's recap and a seeded draw that replies to him. Game 2, same night:
  // Mercer has had his one item, so Barlow's recap and a draw.
  assert.equal(names.length, 4)
  assert.equal(names[0], 'Dex Mercer')
  assert.equal(names[2], 'Wade Barlow')
  assert.ok(!names.slice(1).includes('Dex Mercer'))
  assert.deepEqual([names[0], names[2]], ['Dex Mercer', 'Wade Barlow'])
  // A pause before every send but the first, each at least 2.1 s.
  const sendIdx = h.events.flatMap((e, i) => (e.startsWith('send:') ? [i] : []))
  for (const i of sendIdx.slice(1)) assert.match(h.events[i - 1]!, /^pause:(\d+)$/)
  for (const e of h.events.filter((x) => x.startsWith('pause:'))) {
    assert.ok(Number(e.slice(6)) >= 2100)
  }
  // The first game is claimed, written and sent before 9502 is touched.
  assert.ok(
    h.events.indexOf(`claim:game:${String(REPLY_GAME)}`) < h.events.indexOf('fetch:game:9502'),
  )
  assert.equal(s.posted, 4)

  const [first, second] = [h.items.get(1)!, h.items.get(2)!]
  assert.equal(first.night, '2026-10-12')
  assert.equal(second.night, '2026-10-12')
  assert.equal(first.matchId, REPLY_GAME)
  assert.equal(first.replyTo, null)
  assert.equal(second.replyTo, first.id)
  assert.equal(first.isTest, false)
  assert.equal(first.discordStatus, 'posted')
  assert.equal(first.discordMessageId, 'm100')
  assert.ok(h.sent[1]!.content.startsWith('↪ to Dex Mercer: '))
  // Every write and review call is recorded against its job, with a cost.
  assert.equal(h.usage.length, 4)
  assert.deepEqual(
    h.usage.map((u) => [u.jobId, u.purpose]),
    [
      [1, 'write'],
      [1, 'review'],
      [2, 'write'],
      [2, 'review'],
    ],
  )
  assert.ok(h.usage.every((u) => u.costUsd > 0 && u.inputTokens === 1000))
})

void test('game: a candidate whose claim returns null is skipped (no write, no send)', async () => {
  const h = harness({ candidates: [501, 502], store: {} })
  const claim = h.deps.store.claimNewsJob
  h.deps.store.claimNewsJob = async (kind, key, isTest) =>
    key === '501' ? null : claim(kind, key, isTest)
  await runNewsCycle(h.deps, h.opts)
  assert.equal(h.jobs.has('game:501'), false)
  assert.equal(h.jobs.get('game:502')?.status, 'done')
  assert.equal(h.sent.length, 2)
  assert.equal(h.writerCalls.length, 2)
})

void test('game: facts unavailable ⇒ no claim, retried next pass', async () => {
  const h = harness({
    candidates: [501],
    deps: {
      fetchFacts: async () => {
        throw new Error('news facts HTTP 404')
      },
    },
  })
  await runNewsCycle(h.deps, h.opts)
  assert.equal(h.jobs.size, 0)
  assert.ok(logs(h.events).some((l) => l.includes('501') && l.includes('HTTP 404')))
})

void test('game: the writer gives up ⇒ job failed with the reason, nothing stored or sent', async () => {
  const h = harness({
    candidates: [501],
    deps: {
      writer: async (req) => ({ ...(await goodWriter(req)), refused: true }),
    },
  })
  const s = await runNewsCycle(h.deps, h.opts)
  const job = h.jobs.get('game:501')!
  assert.equal(job.status, 'failed')
  assert.equal(job.error, 'refused')
  assert.equal(h.items.size, 0)
  assert.equal(h.sent.length, 0)
  assert.equal(s.jobsFailed, 1)
})

void test('game: NewsJobError (400) ⇒ job failed, the next candidate is still written', async () => {
  let n = 0
  const h = harness({
    candidates: [501, 502],
    deps: {
      writer: async (req) => {
        if (n++ === 0) throw new NewsJobError('Anthropic API rejected the request: credit balance')
        return goodWriter(req)
      },
    },
  })
  await runNewsCycle(h.deps, h.opts)
  assert.equal(h.jobs.get('game:501')?.status, 'failed')
  assert.match(h.jobs.get('game:501')?.error ?? '', /credit balance/)
  assert.equal(h.jobs.get('game:502')?.status, 'done')
})

void test('game: NewsRetryableError ⇒ job failed, writing stops for this pass (API down)', async () => {
  const h = harness({
    candidates: [501, 502],
    deps: {
      writer: async () => {
        throw new NewsRetryableError('Anthropic API unavailable: overloaded')
      },
    },
  })
  await runNewsCycle(h.deps, h.opts)
  assert.equal(h.jobs.get('game:501')?.status, 'failed')
  assert.equal(h.jobs.has('game:502'), false)
})

void test('game: a failed job is claimed again on a later pass (attempts < 3)', async () => {
  let fail = true
  const h = harness({
    candidates: [501],
    deps: {
      writer: async (req) => {
        if (fail) throw new NewsJobError('bad request')
        return goodWriter(req)
      },
    },
  })
  await runNewsCycle(h.deps, h.opts)
  fail = false
  await runNewsCycle(h.deps, h.opts)
  assert.equal(h.jobs.get('game:501')?.status, 'done')
  assert.equal(h.jobs.get('game:501')?.attempts, 2)
})

void test('game: dry run ⇒ items is_test, files written, nothing sent', async () => {
  const h = harness({ candidates: [REPLY_GAME] })
  const s = await runNewsCycle(h.deps, { ...h.opts, dryRun: true })
  assert.equal(h.sent.length, 0)
  assert.equal(h.dry.length, 2)
  assert.ok(h.dry[1]!.payload.content.startsWith('↪ to Dex Mercer: '))
  assert.ok([...h.items.values()].every((i) => i.isTest && i.discordStatus === 'skipped'))
  assert.equal(h.jobs.get(`game:${String(REPLY_GAME)}`)?.status, 'done')
  assert.equal(s.dryRun, 2)
  assert.ok(!h.events.some((e) => e.startsWith('pause:')))
})

void test('game: dry run counts its own test items for the frequency limits', async () => {
  // Two overtime losses on the same night: Dex Mercer may write only once a night.
  const h = harness({ candidates: [501, 502] })
  await runNewsCycle(h.deps, { ...h.opts, dryRun: true })
  const mercer = [...h.items.values()].filter((i) => i.reporter === 'mercer')
  assert.equal(mercer.length, 1)
})

void test('game: WebhookOutcomeUnknownError ⇒ item not marked failed and never re-sent', async () => {
  let calls = 0
  const h = harness({
    candidates: [501],
    deps: {
      send: async () => {
        calls++
        if (calls === 1)
          throw new WebhookOutcomeUnknownError(
            'Discord webhook request outcome unknown (TimeoutError)',
          )
        return viaWebhook('m9')
      },
    },
  })
  await runNewsCycle(h.deps, h.opts)
  const first = h.items.get(1)!
  assert.equal(first.discordStatus, 'pending')
  assert.equal(h.items.get(2)!.discordStatus, 'posted')
  assert.ok(!h.events.includes('item-failed:1'))
  assert.ok(logs(h.events).some((l) => l.includes('not retried')))
  await runNewsCycle(h.deps, h.opts)
  assert.equal(calls, 2)
})

void test('game: HTTP 429 ⇒ sending stops for the pass, the unsent post is kept for retry', async () => {
  let calls = 0
  const h = harness({
    candidates: [501, 502],
    deps: {
      send: async () => {
        calls++
        if (calls === 1) throw new Error('Discord webhook HTTP 429')
        return viaWebhook(`m${String(calls)}`)
      },
    },
  })
  await runNewsCycle(h.deps, h.opts)
  assert.equal(calls, 1)
  assert.equal(h.items.get(1)!.discordStatus, 'failed')
  assert.equal(h.items.get(2)!.discordStatus, 'failed')
  assert.equal(h.jobs.get('game:501')?.status, 'done')
  assert.equal(h.jobs.has('game:502'), false) // the pass ended
  // Next pass: both are re-sent (the reply keeps its prefix), then 502 is written.
  await runNewsCycle(h.deps, h.opts)
  assert.equal(h.items.get(1)!.discordStatus, 'posted')
  assert.equal(h.items.get(2)!.discordStatus, 'posted')
  assert.equal(h.jobs.get('game:502')?.status, 'done')
})

void test('undelivered: a failed send is retried; a reply keeps its "↪ to" prefix; an article keeps its link', async () => {
  const h = harness()
  const store = h.deps.store
  const a = await store.insertNewsItem({
    kind: 'post',
    reporter: 'barlow',
    body: 'First.',
    night: '2026-10-12',
  })
  await store.markNewsItemPosted(a, 'm1', 'webhook', null)
  const b = await store.insertNewsItem({
    kind: 'post',
    reporter: 'mercer',
    body: 'Second.',
    replyTo: a,
    night: '2026-10-12',
  })
  await store.markNewsItemFailed(b, 'Discord webhook HTTP 500')
  const c = await store.insertNewsItem({
    kind: 'article',
    reporter: 'quill',
    body: 'Body.',
    headline: 'Head',
    dek: 'Dek',
    slug: '2026-10-12-head',
    night: '2026-10-12',
  })
  await store.markNewsItemFailed(c, 'Discord webhook HTTP 500')
  await runNewsCycle(h.deps, h.opts)
  assert.equal(h.sent.length, 2)
  assert.equal(h.sent[0]!.content, '↪ to Wade Barlow: Second.')
  assert.ok(h.sent[1]!.content.endsWith('https://boogeymen.app/news/2026-10-12-head'))
  assert.equal(h.items.get(b)!.discordStatus, 'posted')
  assert.equal(h.items.get(c)!.discordStatus, 'posted')
})

void test('undelivered: not retried in a dry run (nothing is ever sent in test mode)', async () => {
  const h = harness()
  const b = await h.deps.store.insertNewsItem({ kind: 'post', reporter: 'barlow', body: 'X.' })
  await h.deps.store.markNewsItemFailed(b, 'Discord webhook HTTP 500')
  await runNewsCycle(h.deps, { ...h.opts, dryRun: true })
  assert.equal(h.sent.length, 0)
})

// ── Gates ───────────────────────────────────────────────────────────────────

void test('gates: disabled ⇒ only deletions run', async () => {
  const h = harness({ candidates: [501] })
  h.state.enabled = false
  h.state.deletions = [webhookDeletion(7)]
  await runNewsCycle(h.deps, h.opts)
  assert.deepEqual(
    h.events.filter((e) => !e.startsWith('log:')),
    ['remove:m7', 'deleted:7'],
  )
  assert.equal(h.writerCalls.length, 0)
})

void test('gates: spend 9.6 of 10 ⇒ no writer call, one log line across two passes', async () => {
  const h = harness({ candidates: [501] })
  h.state.spend = 9.6
  h.state.nights = [{ night: '2026-10-12', lastEnd: new Date(NOW.getTime() - 120 * MIN) }]
  h.state.nightGames['2026-10-12'] = 2
  await runNewsCycle(h.deps, h.opts)
  await runNewsCycle(h.deps, h.opts)
  assert.equal(h.writerCalls.length, 0)
  assert.equal(h.jobs.size, 0)
  assert.equal(logs(h.events).filter((l) => l.includes('limit')).length, 1)
})

void test('gates: 9.4 of 10 ⇒ writes', async () => {
  const h = harness({ candidates: [501] })
  h.state.spend = 9.4
  await runNewsCycle(h.deps, h.opts)
  assert.equal(h.jobs.get('game:501')?.status, 'done')
})

void test('gates: NewsStopError ⇒ pass ends, later jobs untouched', async () => {
  let calls = 0
  const h = harness({
    candidates: [501, 502],
    deps: {
      writer: async () => {
        calls++
        throw new NewsStopError('Anthropic API refused the key (401): invalid x-api-key')
      },
    },
  })
  h.state.nights = [{ night: '2026-10-12', lastEnd: new Date(NOW.getTime() - 120 * MIN) }]
  h.state.nightGames['2026-10-12'] = 2
  await runNewsCycle(h.deps, h.opts)
  assert.equal(h.jobs.get('game:501')?.status, 'failed')
  assert.equal(h.jobs.has('game:502'), false)
  assert.equal(h.jobs.has('night:2026-10-12'), false)
  assert.equal(calls, 1)
})

void test('gates: after NewsStopError the desk waits an hour before writing again (no attempts burned)', async () => {
  let now = NOW
  let stop = true
  const h = harness({
    candidates: [501],
    deps: {
      now: () => now,
      writer: async (req) => {
        if (stop) throw new NewsStopError('Anthropic API refused the key (401)')
        return goodWriter(req)
      },
    },
  })
  await runNewsCycle(h.deps, h.opts)
  stop = false
  now = new Date(NOW.getTime() + 30 * MIN)
  await runNewsCycle(h.deps, h.opts)
  assert.equal(h.jobs.get('game:501')?.attempts, 1)
  now = new Date(NOW.getTime() + 61 * MIN)
  await runNewsCycle(h.deps, h.opts)
  assert.equal(h.jobs.get('game:501')?.status, 'done')
})

// ── Night jobs ──────────────────────────────────────────────────────────────

void test('night: ended 59 min ago (late evening: 60 min) ⇒ no article', async () => {
  const h = harness()
  h.state.nights = [{ night: '2026-10-12', lastEnd: new Date(NOW.getTime() - 59 * MIN) }]
  h.state.nightGames['2026-10-12'] = 2
  await runNewsCycle(h.deps, h.opts)
  assert.equal(h.items.size, 0)
  assert.equal(h.writerCalls.length, 0)
})

void test('night: ended 61 min ago ⇒ one article; Discord content ends with the article link', async () => {
  const h = harness()
  h.state.nights = [{ night: '2026-10-12', lastEnd: new Date(NOW.getTime() - 61 * MIN) }]
  h.state.nightGames['2026-10-12'] = 2
  const s = await runNewsCycle(h.deps, h.opts)
  assert.equal(h.items.size, 1)
  const a = h.items.get(1)!
  assert.equal(a.kind, 'article')
  assert.equal(a.night, '2026-10-12')
  assert.equal(a.weekStart, null)
  assert.equal(a.slug, '2026-10-12-a-long-night-on-the-ice')
  assert.equal(a.headline, 'A Long Night On The Ice')
  assert.equal(a.body, FILLER)
  assert.equal(h.sent.length, 1)
  assert.ok(h.sent[0]!.content.endsWith(`https://boogeymen.app/news/${a.slug!}`))
  assert.equal(h.jobs.get('night:2026-10-12')?.status, 'done')
  assert.equal(a.discordStatus, 'posted')
  assert.equal(s.posted, 1)
})

void test('night: a night with no counted game (all DNF) is claimed and skipped, never written', async () => {
  const h = harness()
  h.state.nights = [{ night: '2026-10-13', lastEnd: new Date(NOW.getTime() - 120 * MIN) }]
  await runNewsCycle(h.deps, h.opts)
  assert.equal(h.jobs.get('night:2026-10-13')?.status, 'skipped')
  assert.equal(h.writerCalls.length, 0)
  assert.ok(!h.events.some((e) => e.startsWith('fetch:night')))
})

// ── Week job ────────────────────────────────────────────────────────────────

// Monday 2026-10-26 in Edmonton is MDT (UTC-6): 12:00 local = 18:00Z.
const MONDAY_1159 = new Date('2026-10-26T17:59:00Z')
const MONDAY_1201 = new Date('2026-10-26T18:01:00Z')
const LAST_WEEK = [
  '2026-10-19',
  '2026-10-20',
  '2026-10-21',
  '2026-10-22',
  '2026-10-23',
  '2026-10-24',
  '2026-10-25',
]

void test('week: Monday 11:59 local ⇒ nothing', async () => {
  const h = harness({ deps: { now: () => MONDAY_1159 } })
  h.state.nightGames['2026-10-22'] = 3
  await runNewsCycle(h.deps, h.opts)
  assert.equal(h.jobs.size, 0)
  assert.equal(h.writerCalls.length, 0)
})

void test('week: Monday 12:01 with a game last week ⇒ one article for the week from Monday 2026-10-19', async () => {
  let counted: string[] = []
  const h = harness({ deps: { now: () => MONDAY_1201 } })
  const count = h.deps.store.countNightGames
  h.deps.store.countNightGames = async (n) => ((counted = n), count(n))
  h.state.nightGames['2026-10-22'] = 3
  await runNewsCycle(h.deps, h.opts)
  assert.deepEqual(counted, LAST_WEEK)
  assert.ok(h.events.includes('fetch:week:2026-10-19'))
  assert.equal(h.jobs.get('week:2026-10-19')?.status, 'done')
  assert.equal(h.items.size, 1)
  const a = h.items.get(1)!
  assert.equal(a.kind, 'article')
  assert.equal(a.weekStart, '2026-10-19')
  assert.equal(a.night, null)
  assert.ok(h.sent[0]!.content.endsWith(`https://boogeymen.app/news/${a.slug!}`))
  // Written once: the next pass sees the job.
  await runNewsCycle(h.deps, h.opts)
  assert.equal(h.items.size, 1)
})

void test('week: no feature yet ⇒ a trend column by Mara Quill; kind and prediction stored; Discord gets headline, dek, link (B3, B5, B7)', async () => {
  const prompts: string[] = []
  const h = harness({
    deps: {
      now: () => MONDAY_1201,
      writer: async (req) => {
        prompts.push(req.user)
        return goodWriter(req)
      },
    },
  })
  h.state.nightGames['2026-10-22'] = 3
  await runNewsCycle(h.deps, h.opts)
  const a = h.items.get(1)!
  assert.equal(a.reporter, 'quill')
  assert.equal(a.featureKind, 'trend')
  assert.equal(a.prediction, 'Someone finally beats the goalie.')
  assert.equal(a.weekStart, '2026-10-19')
  assert.deepEqual(a.criticized, [])
  // No receipt; the prediction closes the piece.
  assert.equal(a.body, [FILLER, FILLER, 'Someone finally beats the goalie.'].join('\n\n'))
  assert.ok(prompts[0]!.includes("Last week's prediction: none."))
  assert.ok(prompts[0]!.includes('"history"'))
  assert.equal(
    h.sent[0]!.content,
    `**The Week In Numbers**\nA week of hockey.\nhttps://boogeymen.app/news/${a.slug!}`,
  )
  assert.equal(h.sent[0]!.username, 'Mara Quill')
})

void test("week: the next kind after the last feature; last week's prediction goes in, the receipt opens the piece (B3, B5)", async () => {
  const prompts: string[] = []
  const h = harness({
    deps: {
      now: () => MONDAY_1201,
      writer: async (req) => {
        prompts.push(req.user)
        return goodWriter(req)
      },
    },
  })
  await h.deps.store.insertNewsItem({
    kind: 'article',
    reporter: 'pettibone',
    weekStart: '2026-10-12',
    slug: 'week-2026-10-12-notes',
    headline: 'Notes',
    body: 'x',
    featureKind: 'notes',
    prediction: 'The goalie steals one.',
  })
  h.state.nightGames['2026-10-22'] = 3
  await runNewsCycle(h.deps, h.opts)
  const a = h.items.get(2)!
  assert.equal(a.featureKind, 'bigpicture')
  assert.equal(a.reporter, 'bergstrom')
  assert.ok(prompts[0]!.includes(`Last week's prediction: "The goalie steals one."`))
  assert.ok(prompts[0]!.includes('the big picture, then the evidence'))
  assert.equal(
    a.body,
    ['It did not come true.', FILLER, FILLER, 'Someone finally beats the goalie.'].join('\n\n'),
  )
})

void test('week: after bigpicture comes Rink only when his 14-day limit allows (B3)', async () => {
  const run = async (rinkDaysAgo: number | null) => {
    const h = harness({ deps: { now: () => MONDAY_1201 } })
    await h.deps.store.insertNewsItem({
      kind: 'article',
      reporter: 'bergstrom',
      weekStart: '2026-10-12',
      slug: 'week-2026-10-12-big',
      headline: 'Big',
      body: 'x',
      featureKind: 'bigpicture',
      prediction: 'The goalie steals one.',
    })
    if (rinkDaysAgo !== null) {
      const id = await h.deps.store.insertNewsItem({
        kind: 'article',
        reporter: 'rink',
        night: '2026-10-15',
        slug: 'rink-night',
        headline: 'Rink',
        body: 'x',
      })
      h.items.get(id)!.createdAt = new Date(MONDAY_1201.getTime() - rinkDaysAgo * 86_400_000)
    }
    h.state.nightGames['2026-10-22'] = 3
    await runNewsCycle(h.deps, h.opts)
    return [...h.items.values()].at(-1)!
  }
  const allowed = await run(null)
  assert.deepEqual([allowed.featureKind, allowed.reporter], ['rink', 'rink'])
  const blocked = await run(10)
  assert.deepEqual([blocked.featureKind, blocked.reporter], ['trend', 'quill'])
})

void test('week: a prediction older than last week is not judged (spec §12.6)', async () => {
  const prompts: string[] = []
  const h = harness({
    deps: {
      now: () => MONDAY_1201,
      writer: async (req) => {
        prompts.push(req.user)
        return goodWriter(req)
      },
    },
  })
  await h.deps.store.insertNewsItem({
    kind: 'article',
    reporter: 'quill',
    weekStart: '2026-10-05',
    slug: 'week-2026-10-05-trend',
    headline: 'Trend',
    body: 'x',
    featureKind: 'trend',
    prediction: 'The goalie steals one.',
  })
  h.state.nightGames['2026-10-22'] = 3
  await runNewsCycle(h.deps, h.opts)
  assert.ok(prompts[0]!.includes("Last week's prediction: none."))
  assert.equal(h.items.get(2)!.featureKind, 'spotlight')
})

void test('week: a lastFeature error after the claim marks the job failed (I1.3)', async () => {
  const h = harness({
    deps: { now: () => MONDAY_1201 },
    store: {
      lastFeature: async () => {
        throw new Error('db down')
      },
    },
  })
  h.state.nightGames['2026-10-22'] = 3
  await runNewsCycle(h.deps, h.opts)
  assert.equal(h.jobs.get('week:2026-10-19')?.status, 'failed')
  assert.match(h.jobs.get('week:2026-10-19')?.error ?? '', /could not prepare: db down/)
})

void test('week: a week with no games ⇒ nothing', async () => {
  const h = harness({ deps: { now: () => MONDAY_1201 } })
  await runNewsCycle(h.deps, h.opts)
  assert.equal(h.jobs.size, 0)
  assert.equal(h.writerCalls.length, 0)
})

void test('week: not on a Tuesday', async () => {
  const h = harness({ deps: { now: () => new Date('2026-10-27T18:01:00Z') } })
  h.state.nightGames['2026-10-22'] = 3
  await runNewsCycle(h.deps, h.opts)
  assert.equal(h.jobs.size, 0)
})

// ── Deletions ───────────────────────────────────────────────────────────────

void test('deletions: a deleted posted item ⇒ remove(messageId) then markDiscordDeleted', async () => {
  const h = harness()
  h.state.deletions = [webhookDeletion(7), webhookDeletion(8)]
  const s = await runNewsCycle(h.deps, h.opts)
  const ev = h.events.filter((e) => /^(remove|deleted|pause):/.test(e))
  assert.deepEqual(ev, ['remove:m7', 'deleted:7', 'pause:2100', 'remove:m8', 'deleted:8'])
  assert.equal(s.deleted, 2)
})

void test('deletions: a failed Discord delete is not marked (retried next pass) and never logs the URL', async () => {
  const h = harness({
    deps: {
      remove: async () => {
        throw new Error('Discord webhook delete HTTP 500')
      },
    },
  })
  h.state.deletions = [webhookDeletion(7)]
  await runNewsCycle(h.deps, h.opts)
  assert.ok(!h.events.includes('deleted:7'))
  assert.ok(logs(h.events).some((l) => l.includes('HTTP 500')))
})

void test('deletions: run while out of money too', async () => {
  const h = harness()
  h.state.spend = 50
  h.state.deletions = [webhookDeletion(7)]
  await runNewsCycle(h.deps, h.opts)
  assert.ok(h.events.includes('deleted:7'))
})

void test('deletions: a bot message ⇒ remove gets its channel and reporter', async () => {
  const h = harness()
  h.state.deletions = [
    { id: 9, messageId: 'b9', via: 'bot', channelId: '123456789012345678', reporter: 'quill' },
  ]
  await runNewsCycle(h.deps, h.opts)
  assert.deepEqual(h.removed, [
    { id: 9, messageId: 'b9', via: 'bot', channelId: '123456789012345678', reporter: 'quill' },
  ])
  assert.ok(h.events.includes('deleted:9'))
})

// ── Bot delivery (news desk bots, Task 4) ───────────────────────────────────

void test('bots: a game recap is sent with isGameRecap, the reply without', async () => {
  const h = harness({ candidates: [REPLY_GAME] })
  await runNewsCycle(h.deps, h.opts)
  const [recap, reply] = [h.items.get(1)!, h.items.get(2)!]
  assert.equal(recap.isGameRecap, true)
  assert.equal(reply.isGameRecap, false)
  assert.deepEqual(
    h.outgoing.map((m) => [m.itemId, m.reporter, m.isGameRecap]),
    [
      [recap.id, recap.reporter, true],
      [reply.id, reply.reporter, false],
    ],
  )
})

void test('bots: markNewsItemPosted stores the via and channel that send returned', async () => {
  const h = harness({
    candidates: [REPLY_GAME],
    deps: {
      send: async (m) => ({
        messageId: `b${String(m.itemId)}`,
        via: 'bot',
        channelId: '123456789012345678',
      }),
    },
  })
  await runNewsCycle(h.deps, h.opts)
  const recap = h.items.get(1)!
  assert.equal(recap.discordMessageId, 'b1')
  assert.equal(recap.discordVia, 'bot')
  assert.equal(recap.discordChannelId, '123456789012345678')
})

void test('bots: a retried recap keeps isGameRecap; a retried correction and article do not get it', async () => {
  const h = harness()
  const recap = await h.deps.store.insertNewsItem({
    kind: 'post',
    reporter: 'mercer',
    body: 'Recap.',
    isGameRecap: true,
  })
  const correction = await h.deps.store.insertNewsItem({
    kind: 'post',
    reporter: 'barlow',
    body: 'Correction.',
    isCorrection: true,
  })
  const article = await h.deps.store.insertNewsItem({
    kind: 'article',
    reporter: 'quill',
    body: 'Body.',
    headline: 'Head',
    dek: 'Dek.',
    slug: '2026-10-12-head',
  })
  for (const id of [recap, correction, article]) {
    await h.deps.store.markNewsItemFailed(id, 'Discord webhook HTTP 500')
  }
  await runNewsCycle(h.deps, h.opts)
  assert.deepEqual(
    h.outgoing.map((m) => [m.itemId, m.reporter, m.isGameRecap]),
    [
      [recap, 'mercer', true],
      [correction, 'barlow', false],
      [article, 'quill', false],
    ],
  )
})

// ── Fix round 1 ─────────────────────────────────────────────────────────────

void test('undelivered: outcome unknown on a retry ⇒ marked skipped, never sent again', async () => {
  let calls = 0
  const h = harness({
    deps: {
      send: async () => {
        calls++
        throw new WebhookOutcomeUnknownError(
          'Discord webhook request outcome unknown (TimeoutError)',
        )
      },
    },
  })
  const b = await h.deps.store.insertNewsItem({ kind: 'post', reporter: 'barlow', body: 'X.' })
  await h.deps.store.markNewsItemFailed(b, 'Discord webhook HTTP 500')
  await runNewsCycle(h.deps, h.opts)
  assert.equal(calls, 1)
  assert.equal(h.items.get(b)!.discordStatus, 'skipped')
  assert.ok(h.events.some((e) => e.startsWith(`item-skipped:${String(b)}:outcome unknown`)))
  await runNewsCycle(h.deps, h.opts)
  assert.equal(calls, 1)
})

void test('week: a failed week job is claimed again on the next pass (still Monday ≥ 12:00)', async () => {
  let fail = true
  const h = harness({
    deps: {
      now: () => MONDAY_1201,
      writer: async (req) => {
        if (fail) throw new NewsJobError('Anthropic API rejected the request')
        return goodWriter(req)
      },
    },
  })
  h.state.nightGames['2026-10-22'] = 3
  await runNewsCycle(h.deps, h.opts)
  assert.equal(h.jobs.get('week:2026-10-19')?.status, 'failed')
  fail = false
  await runNewsCycle(h.deps, h.opts)
  assert.equal(h.jobs.get('week:2026-10-19')?.status, 'done')
  assert.equal(h.jobs.get('week:2026-10-19')?.attempts, 2)
  assert.equal(h.items.size, 1)
  // Settled: later passes do not fetch the week again.
  const fetches = h.events.filter((e) => e === 'fetch:week:2026-10-19').length
  await runNewsCycle(h.deps, h.opts)
  assert.equal(h.events.filter((e) => e === 'fetch:week:2026-10-19').length, fetches)
})

void test('gates: NewsRetryableError ⇒ no writing for 15 min; deletions and undelivered sends still run', async () => {
  let now = NOW
  let down = true
  const h = harness({
    candidates: [501],
    deps: {
      now: () => now,
      writer: async (req) => {
        if (down) throw new NewsRetryableError('Anthropic API unavailable: overloaded')
        return goodWriter(req)
      },
    },
  })
  await runNewsCycle(h.deps, h.opts)
  assert.equal(h.jobs.get('game:501')?.attempts, 1)
  down = false
  now = new Date(NOW.getTime() + 14 * MIN)
  h.state.deletions = [webhookDeletion(7)]
  const b = await h.deps.store.insertNewsItem({ kind: 'post', reporter: 'barlow', body: 'X.' })
  await h.deps.store.markNewsItemFailed(b, 'Discord webhook HTTP 500')
  await runNewsCycle(h.deps, h.opts)
  assert.equal(h.jobs.get('game:501')?.attempts, 1)
  assert.ok(h.events.includes('deleted:7'))
  assert.equal(h.items.get(b)!.discordStatus, 'posted')
  now = new Date(NOW.getTime() + 16 * MIN)
  await runNewsCycle(h.deps, h.opts)
  assert.equal(h.jobs.get('game:501')?.status, 'done')
})

// ── Final fix wave ──────────────────────────────────────────────────────────

void test('game: a DB error after the claim (activity) marks the job failed, never leaves it pending (I1.3)', async () => {
  const h = harness({
    candidates: [501],
    store: {
      reporterActivity: async () => {
        throw new Error('connection reset')
      },
    },
  })
  const s = await runNewsCycle(h.deps, h.opts)
  const job = h.jobs.get('game:501')!
  assert.equal(job.status, 'failed')
  assert.match(job.error ?? '', /could not prepare: connection reset/)
  assert.equal(s.jobsFailed, 1)
  assert.equal(h.writerCalls.length, 0)
  assert.equal(h.items.size, 0)
})

void test('game: a failed "skipped" mark after the claim marks the job failed instead (I1.3)', async () => {
  const h = harness({
    candidates: [501],
    deps: {
      fetchFacts: async () => {
        const r = gameResponse(999) // the sheet has another game
        return r
      },
    },
  })
  const mark = h.deps.store.markNewsJob
  h.deps.store.markNewsJob = async (jobId, status, error) => {
    if (status === 'skipped') throw new Error('db down')
    return mark(jobId, status, error)
  }
  await runNewsCycle(h.deps, h.opts)
  assert.equal(h.jobs.get('game:501')?.status, 'failed')
})

void test('night: a DB error after the claim (own recent pieces) marks the job failed (I1.3)', async () => {
  const h = harness({
    store: {
      recentReporterPieces: async () => {
        throw new Error('connection reset')
      },
    },
  })
  h.state.nights = [{ night: '2026-10-12', lastEnd: new Date(NOW.getTime() - 91 * MIN) }]
  h.state.nightGames['2026-10-12'] = 2
  await runNewsCycle(h.deps, h.opts)
  const job = h.jobs.get('night:2026-10-12')!
  assert.equal(job.status, 'failed')
  assert.match(job.error ?? '', /could not prepare: connection reset/)
  assert.equal(h.writerCalls.length, 0)
  // Failed under the cap: the next pass claims it again and writes it.
  h.deps.store.recentReporterPieces = async () => []
  await runNewsCycle(h.deps, h.opts)
  assert.equal(h.jobs.get('night:2026-10-12')?.status, 'done')
  assert.equal(h.jobs.get('night:2026-10-12')?.attempts, 2)
})

void test('week: after a failed facts fetch the week is not fetched again for 15 minutes (M8)', async () => {
  let now = MONDAY_1201
  let down = true
  const h = harness({
    deps: {
      now: () => now,
      fetchFacts: async (kind, key) => {
        h.events.push(`fetch:${kind}:${key}`)
        if (down) throw new Error('news facts HTTP 500')
        const r = oct12Response(kind)
        return { ...r, facts: { ...r.facts, key } }
      },
    },
  })
  h.state.nightGames['2026-10-22'] = 3
  const fetches = () => h.events.filter((e) => e === 'fetch:week:2026-10-19').length
  await runNewsCycle(h.deps, h.opts)
  assert.equal(fetches(), 1)
  assert.equal(h.jobs.size, 0)
  now = new Date(MONDAY_1201.getTime() + 5 * MIN)
  await runNewsCycle(h.deps, h.opts)
  assert.equal(fetches(), 1, 'paused: not fetched again within 15 minutes')
  down = false
  now = new Date(MONDAY_1201.getTime() + 16 * MIN)
  await runNewsCycle(h.deps, h.opts)
  assert.equal(fetches(), 2)
  assert.equal(h.jobs.get('week:2026-10-19')?.status, 'done')
})

// ── Pile-on limit (rev 2, B4) ───────────────────────────────────────────────

void test("game: the night's harsh list goes into the prompt; a repeat is rewritten; criticized is stored", async () => {
  const userPrompts: string[] = []
  let writes = 0
  const h = harness({
    candidates: [501],
    store: { nightCriticized: async () => ['Skater A'] },
    deps: {
      writer: async (req) => {
        if (req.purpose === 'review') {
          userPrompts.push(req.user)
          return goodWriter(req)
        }
        userPrompts.push(req.user)
        writes++
        const ids = [...req.user.matchAll(/\(id "(\w+)"\)/g)].map((m) => m[1])
        return {
          refused: false,
          model: 'claude-opus-5-5',
          usage: { input_tokens: 1000, output_tokens: 100 },
          json: {
            posts: ids.map((id, i) => ({
              reporter: id,
              text: `The Boogeymen took 14 shots, says ${String(id)}.`,
              mentions: [],
              clubs: [],
              // First write: post 1 piles on Skater A. Rewrite: Goalie G, once.
              criticized: writes === 1 ? ['Skater A'] : i === 0 ? ['Goalie G'] : [],
              zeroCalled: [],
              stances: [],
              takesUsed: [],
            })),
          },
        }
      },
    },
  })
  await runNewsCycle(h.deps, h.opts)
  assert.ok(userPrompts[0]!.includes('Already criticised harshly tonight: Skater A.'))
  assert.ok(
    userPrompts[1]!.includes(
      'Skater A was already criticised harshly tonight — take another angle.',
    ),
  )
  assert.ok(
    userPrompts[2]!.includes('The writer listed these people as criticised harshly: Goalie G.'),
  )
  const stored = [...h.items.values()]
  assert.deepEqual(
    stored.map((i) => i.criticized),
    [['Goalie G'], []],
  )
  assert.equal(h.jobs.get('game:501')?.status, 'done')
})

void test('game: the second post may not pile on the first post of the same game', async () => {
  const h = harness({
    candidates: [501],
    deps: {
      writer: async (req) => {
        if (req.purpose === 'review') return goodWriter(req)
        const ids = [...req.user.matchAll(/\(id "(\w+)"\)/g)].map((m) => m[1])
        return {
          refused: false,
          model: 'claude-opus-5-5',
          usage: { input_tokens: 1000, output_tokens: 100 },
          json: {
            posts: ids.map((id) => ({
              reporter: id,
              text: 'Fine.',
              mentions: [],
              clubs: [],
              criticized: ['Goalie G'],
              zeroCalled: [],
              stances: [],
              takesUsed: [],
            })),
          },
        }
      },
    },
  })
  await runNewsCycle(h.deps, h.opts)
  assert.equal(h.items.size, 0)
  const job = h.jobs.get('game:501')!
  assert.equal(job.status, 'failed')
  assert.match(job.error ?? '', /Goalie G was already criticised harshly tonight/)
})

void test('game: a review that rejects post 2 rewrites post 2 only; post 1 keeps its text (rewrite one post)', async () => {
  const writes: string[] = []
  const reviews: string[] = []
  const h = harness({
    candidates: [501],
    deps: {
      writer: async (req) => {
        const base = {
          refused: false,
          model: 'claude-opus-5-5',
          usage: { input_tokens: 1000, output_tokens: 100 },
        }
        if (req.purpose === 'review') {
          reviews.push(req.user)
          return {
            ...base,
            json:
              reviews.length === 1
                ? { ok: false, problems: ['Post 2: an invented event.'] }
                : { ok: true, problems: [] },
          }
        }
        writes.push(req.user)
        // a post rewrite asks for its posts by number; the first write for all of them
        const asked = [...req.user.matchAll(/post \d+ with reporter "(\w+)"/g)].map((m) => m[1])
        const ids =
          asked.length > 0 ? asked : [...req.user.matchAll(/\(id "(\w+)"\)/g)].map((m) => m[1])
        return {
          ...base,
          json: {
            posts: ids.map((id) => ({
              reporter: id,
              text: `The Boogeymen took 14 shots, says ${String(id)} (write ${String(writes.length)}).`,
              mentions: [],
              clubs: [],
              criticized: [],
              zeroCalled: [],
              stances: [],
              takesUsed: [],
            })),
          },
        }
      },
    },
  })
  await runNewsCycle(h.deps, h.opts)
  assert.equal(h.jobs.get('game:501')?.status, 'done')
  assert.equal(writes.length, 2)
  // the rewrite carries the whole first prompt (each post's angle and "Not about" line too)
  assert.ok(writes[1]!.startsWith(writes[0]!))
  assert.ok(writes[1]!.includes('Write again only post 2.'))
  assert.ok(writes[1]!.includes('- Post 2: an invented event.'))
  assert.ok(reviews[0]!.includes('Start each problem with the number of the post'))
  assert.ok(reviews[1]!.includes('Posts 1 passed this review before and are unchanged'))
  const stored = [...h.items.values()].map((i) => i.body)
  assert.equal(stored.length, 2)
  assert.match(stored[0]!, /\(write 1\)\.$/)
  assert.match(stored[1]!, /\(write 2\)\.$/)
})

void test("night: the article's prompt carries the night's harsh list; criticized is stored", async () => {
  const prompts: string[] = []
  const h = harness({
    store: { nightCriticized: async (night) => (night === '2026-10-12' ? ['Goalie G'] : []) },
    deps: {
      writer: async (req) => {
        prompts.push(req.user)
        const r = await goodWriter(req)
        if (req.schema === ARTICLE_SCHEMA) {
          // Written in another spelling: stored as the sheet spells it (C1.9, Q7).
          return { ...r, json: { ...(r.json as object), criticized: ['skater  A'] } }
        }
        return r
      },
    },
  })
  h.state.nights = [{ night: '2026-10-12', lastEnd: new Date(NOW.getTime() - 91 * MIN) }]
  h.state.nightGames['2026-10-12'] = 2
  await runNewsCycle(h.deps, h.opts)
  assert.ok(prompts[0]!.includes('Already criticised harshly tonight: Goalie G.'))
  assert.deepEqual(h.items.get(1)!.criticized, ['Skater A'])
})

void test('C3a.4: zeroCalled, takesUsed and stances are stored with the item', async () => {
  const thread = {
    key: 'pp-drought@2026-10-08',
    kind: 'pp-drought' as const,
    subject: null,
    since: '2026-10-08',
    status: 'open' as const,
    summary: 'No power-play goal in 3 games with a chance.',
  }
  const h = harness({
    candidates: [501],
    deps: {
      fetchFacts: async (kind, key) => {
        const r = gameResponse(Number(key))
        return { ...r, facts: { ...r.facts, threads: [thread] } }
      },
      writer: async (req) => {
        const r = await goodWriter(req)
        if (req.schema !== GAME_POSTS_SCHEMA) return r
        const posts = (r.json as { posts: Record<string, unknown>[] }).posts.map((p, i) =>
          i === 0
            ? {
                ...p,
                zeroCalled: ['skater  a'],
                stances: [{ threadKey: thread.key, stance: 'It ends this week.' }],
              }
            : p,
        )
        return { ...r, json: { posts } }
      },
    },
  })
  await runNewsCycle(h.deps, h.opts)
  assert.deepEqual(logs(h.events), [])
  const first = h.items.get(1)!
  assert.deepEqual(first.zeroCalled, ['Skater A'])
  assert.deepEqual(first.takesUsed, [])
  assert.deepEqual(h.stances, [
    {
      threadKey: thread.key,
      reporter: first.reporter,
      stance: 'It ends this week.',
      night: '2026-10-12',
      itemId: 1,
    },
  ])
})

void test("C3a.5: the night's and the previous night's zero call-outs reach the check", async () => {
  const zeroWriter: ModelCall = async (req) => {
    const r = await goodWriter(req)
    if (req.schema !== GAME_POSTS_SCHEMA) return r
    const posts = (r.json as { posts: Record<string, unknown>[] }).posts.map((p, i) =>
      i === 0 ? { ...p, zeroCalled: ['Skater A'] } : p,
    )
    return { ...r, json: { posts } }
  }
  const tonight = harness({
    candidates: [501],
    store: { nightZeroCalled: async () => ({ tonight: ['Goalie G'], previous: [] }) },
    deps: { writer: zeroWriter },
  })
  await runNewsCycle(tonight.deps, tonight.opts)
  assert.equal(tonight.jobs.get('game:501')?.status, 'failed')
  assert.match(tonight.jobs.get('game:501')!.error!, /at most one per night/)
  const lastNight = harness({
    candidates: [501],
    store: { nightZeroCalled: async () => ({ tonight: [], previous: ['Skater A'] }) },
    deps: { writer: zeroWriter },
  })
  await runNewsCycle(lastNight.deps, lastNight.opts)
  assert.match(lastNight.jobs.get('game:501')!.error!, /two nights in a row/)
})

// ── C3a.7/C3a.8: buzz post counts and big-game articles ─────────────────────

function hugeGame(matchId: number): NewsGameFacts {
  const g = lossGame(matchId)
  // overtime 2 + blowout 3 + big upset 3 + blip 2 + the milestone 2 = 12, x1.25 = 15: huge.
  return {
    ...g,
    context: { ...g.context!, margin: 'blowout', surprise: 'big upset', result: 'blip' },
  }
}

const longWriter: ModelCall = async (req) => {
  const r = await goodWriter(req)
  if (req.schema !== ARTICLE_SCHEMA) return r
  const words = req.user.includes('400 to 700 words') ? 500 : 300
  return {
    ...r,
    json: {
      ...(r.json as object),
      paragraphs: [Array.from({ length: words }, () => 'hockey').join(' ')],
    },
  }
}

void test('C3a.7: a huge game gets 6-8 posts and a game story plus a spotlight or column', async () => {
  const h = harness({
    candidates: [701],
    deps: {
      fetchFacts: async (kind, key) => {
        const r = gameResponse(Number(key))
        return { ...r, facts: { ...r.facts, games: [hugeGame(Number(key))] } }
      },
      writer: longWriter,
    },
  })
  await runNewsCycle(h.deps, h.opts)
  assert.deepEqual(logs(h.events), [])
  const posts = [...h.items.values()].filter((i) => i.kind === 'post')
  const plan = planBuzz(hugeGame(701), gameResponse(701).facts)
  assert.equal(plan.level, 'huge')
  assert.equal(posts.length, plan.posts)
  assert.ok(posts.length >= 6 && posts.length <= 8)
  assert.equal(new Set(posts.map((p) => p.reporter)).size, posts.length)
  const articles = [...h.items.values()].filter((i) => i.kind === 'article')
  assert.equal(articles.length, 2)
  for (const a of articles) {
    assert.equal(a.matchId, 701)
    assert.equal(a.night, '2026-10-12')
    assert.equal(a.weekStart, null)
    assert.ok(a.slug!.startsWith('2026-10-12-g701-'))
  }
  assert.equal(articles[0]!.featureKind, null) // the game story
  assert.ok(['spotlight', 'bigpicture'].includes(articles[1]!.featureKind ?? ''))
  assert.equal(h.jobs.get('game_article:701:game')?.status, 'done')
  assert.equal([...h.jobs.keys()].filter((k) => k.startsWith('game_article:701:')).length, 2)
  // Discord gets each article as headline, dek, link.
  assert.ok(h.sent.some((p) => p.content.includes('/news/2026-10-12-g701-')))
})

void test('C3a.8: a failed game article is written again on a later pass, posts are not', async () => {
  let fail = true
  const h = harness({
    candidates: [701],
    deps: {
      fetchFacts: async (kind, key) => {
        const r = gameResponse(Number(key))
        return { ...r, facts: { ...r.facts, games: [hugeGame(Number(key))] } }
      },
      writer: async (req) =>
        fail && req.schema === ARTICLE_SCHEMA ? goodWriter(req) : longWriter(req),
    },
  })
  await runNewsCycle(h.deps, h.opts)
  const failed = [...h.jobs.values()].filter(
    (j) => j.kind === 'game_article' && j.status === 'failed',
  )
  assert.ok(failed.length >= 1)
  const postsBefore = [...h.items.values()].filter((i) => i.kind === 'post').length
  fail = false
  h.state.candidates = []
  h.deps.store.listGameArticleRetries = async () =>
    [...h.jobs.values()]
      .filter((j) => j.kind === 'game_article' && j.status === 'failed' && j.attempts < 3)
      .map((j) => j.key)
  await runNewsCycle(h.deps, h.opts)
  assert.ok(
    [...h.jobs.values()].filter((j) => j.kind === 'game_article').every((j) => j.status === 'done'),
  )
  assert.equal([...h.items.values()].filter((i) => i.kind === 'post').length, postsBefore)
})

// ── C3a.6: reporter takes ───────────────────────────────────────────────────

const TAKE = {
  id: 7,
  reporter: 'mercer' as const,
  critics: [
    'voss',
    'barlow',
    'halberd',
    'vale',
    'quill',
    'rink',
    'pettibone',
    'bergstrom',
  ] as const,
  defender: null,
  playerId: 1,
  player: 'Skater A',
  take: 'INVENTED TAKE TEXT for a test.',
  spread: 'some' as const,
  dataAngle: 'shots per game',
  intensity: 0,
  mild: false,
}

void test('C3a.6: a due take reaches the prompt, takesUsed is stored; never in facts or Discord; not due after use', async () => {
  const prompts: string[] = []
  let used: { takeId: number; lastUsed: Date }[] = []
  const h = harness({
    candidates: [REPLY_GAME],
    store: { takesUsedSince: async () => used },
    deps: {
      fetchFacts: async (kind, key) => ({
        ...gameResponse(Number(key)),
        takes: [{ ...TAKE, critics: [...TAKE.critics] }],
      }),
      writer: async (req) => {
        if (req.purpose === 'write') prompts.push(req.user)
        const r = await goodWriter(req)
        if (req.schema !== GAME_POSTS_SCHEMA) return r
        const posts = (r.json as { posts: Record<string, unknown>[] }).posts.map((p, i) =>
          i === 1 && req.user.includes('Take 7 on') ? { ...p, takesUsed: [7] } : p,
        )
        return { ...r, json: { posts } }
      },
    },
  })
  await runNewsCycle(h.deps, h.opts)
  assert.deepEqual(logs(h.events), [])
  assert.ok(prompts[0]!.includes('Take 7 on Skater A: INVENTED TAKE TEXT'))
  const second = h.items.get(2)!
  assert.deepEqual(second.takesUsed, [7])
  for (const i of h.items.values()) assert.ok(!JSON.stringify(i.facts).includes('INVENTED TAKE'))
  for (const p of h.sent) assert.ok(!JSON.stringify(p).includes('INVENTED TAKE'))
  // Used two days ago: not due, so a later game's prompt has no take.
  used = [{ takeId: 7, lastUsed: new Date(NOW.getTime() - 2 * 86_400_000) }]
  h.state.candidates = [9701]
  const before = prompts.length
  await runNewsCycle(h.deps, h.opts)
  assert.deepEqual(logs(h.events), [])
  assert.equal(prompts.length, before + 1)
  assert.ok(!prompts.at(-1)!.includes('Take 7'), prompts.at(-1))
})

void test("C3a.3: the night article sees the night posts and each prompt the reporter's own pieces", async () => {
  const prompts: string[] = []
  const h = harness({
    candidates: [REPLY_GAME],
    store: {
      recentReporterPieces: async (r) => [
        { kind: 'post', text: `OLD PIECE BY ${r}`, night: '2026-10-05' },
      ],
    },
    deps: {
      writer: async (req) => {
        if (req.purpose === 'write') prompts.push(req.user)
        return goodWriter(req)
      },
    },
  })
  h.state.nights = [{ night: '2026-10-12', lastEnd: new Date(NOW.getTime() - 91 * MIN) }]
  h.state.nightGames['2026-10-12'] = 2
  await runNewsCycle(h.deps, h.opts)
  assert.ok(prompts[0]!.includes('OLD PIECE BY mercer'))
  const night = prompts.find((p) => p.includes('one article about the whole night'))!
  assert.ok(
    night.includes(
      "Tonight's posts, oldest first. Reuse their numbers only to draw a new conclusion:",
    ),
  )
  assert.ok(night.includes('- Dex Mercer: The Boogeymen took 14 shots, says mercer.'))
})

void test('C3b.2: every item carries the rules version: posts, night article and weekly feature', async () => {
  const h = harness({ candidates: [REPLY_GAME] })
  h.state.nights = [{ night: '2026-10-12', lastEnd: new Date(NOW.getTime() - 91 * MIN) }]
  h.state.nightGames['2026-10-12'] = 2
  await runNewsCycle(h.deps, h.opts)
  assert.ok(h.items.size >= 3)
  for (const item of h.items.values()) assert.equal(item.rulesVersion, NEWS_RULES_VERSION)
  const w = harness({ deps: { now: () => MONDAY_1201 } })
  w.state.nightGames['2026-10-22'] = 3
  await runNewsCycle(w.deps, w.opts)
  assert.equal(w.items.get(1)!.rulesVersion, NEWS_RULES_VERSION)
})

void test('C3b.3: a benched reporter writes nothing: game posts, the night article, the weekly feature', async () => {
  // Without a bench Mercer writes this game's recap and Quill the trend column.
  const base = harness({ candidates: [REPLY_GAME] })
  await runNewsCycle(base.deps, base.opts)
  assert.equal(base.items.get(1)!.reporter, 'mercer')

  const h = harness({ candidates: [REPLY_GAME] })
  h.state.disabled = ['mercer', 'quill', 'vale']
  h.state.nights = [{ night: '2026-10-12', lastEnd: new Date(NOW.getTime() - 91 * MIN) }]
  h.state.nightGames['2026-10-12'] = 2
  await runNewsCycle(h.deps, h.opts)
  assert.ok(h.items.size >= 3)
  for (const item of h.items.values()) {
    assert.ok(!['mercer', 'quill', 'vale'].includes(item.reporter), item.reporter)
  }

  const w = harness({ deps: { now: () => MONDAY_1201 } })
  w.state.disabled = ['quill']
  w.state.nightGames['2026-10-22'] = 3
  await runNewsCycle(w.deps, w.opts)
  assert.equal(w.items.get(1)!.reporter, 'voss')
  assert.equal(w.items.get(1)!.featureKind, 'spotlight')
})

void test('C3b.3: every reporter off ⇒ nothing is written, one log line across passes; one back on ⇒ writes', async () => {
  const h = harness({ candidates: [REPLY_GAME] })
  h.state.disabled = [...REPORTER_IDS]
  await runNewsCycle(h.deps, h.opts)
  await runNewsCycle(h.deps, h.opts)
  assert.equal(h.items.size, 0)
  assert.equal(h.writerCalls.length, 0)
  assert.equal(h.jobs.size, 0)
  assert.equal(logs(h.events).filter((l) => l.includes('every reporter is switched off')).length, 1)
  h.state.disabled = REPORTER_IDS.filter((r) => r !== 'barlow')
  await runNewsCycle(h.deps, h.opts)
  assert.ok(h.items.size > 0)
  assert.ok([...h.items.values()].every((i) => i.reporter === 'barlow'))
})

void test('C3b.3: the switch cannot be read ⇒ nothing is written this pass', async () => {
  const h = harness({
    candidates: [REPLY_GAME],
    store: {
      listDisabledReporters: async () => {
        throw new Error('db down')
      },
    },
  })
  await runNewsCycle(h.deps, h.opts)
  assert.equal(h.items.size, 0)
  assert.equal(h.writerCalls.length, 0)
  assert.ok(logs(h.events).some((l) => l.includes('switches could not be read')))
})

// ── C3b.4: big-game posts are sent a few minutes apart ──────────────────────

const hugeHarness = (clock: { t: Date }, extra: Partial<NewsDeps> = {}) =>
  harness({
    candidates: [701],
    deps: {
      now: () => clock.t,
      fetchFacts: async (kind, key) => {
        const r = gameResponse(Number(key))
        return { ...r, facts: { ...r.facts, games: [hugeGame(Number(key))] } }
      },
      writer: longWriter,
      ...extra,
    },
  })

void test('C3b.4: a huge game sends the recap now; the other posts wait 3 minutes apart', async () => {
  assert.equal(NEWS_POST_SPACING_MS, 3 * 60_000)
  const clock = { t: NOW }
  const h = hugeHarness(clock)
  await runNewsCycle(h.deps, h.opts)
  const posts = [...h.items.values()].filter((i) => i.kind === 'post')
  assert.ok(posts.length >= 6)
  assert.equal(posts[0]!.sendAfter, null)
  assert.equal(posts[0]!.discordStatus, 'posted')
  posts.slice(1).forEach((p, i) => {
    assert.equal(p.sendAfter?.getTime(), NOW.getTime() + (i + 1) * NEWS_POST_SPACING_MS)
    assert.equal(p.discordStatus, 'pending')
  })
  // Only the recap and the two articles went out; the job is done (the writing is finished).
  const postNames = h.sent.filter((p) => !p.content.includes('/news/')).map((p) => p.username)
  assert.deepEqual(postNames, [REPORTERS[posts[0]!.reporter].name])
  assert.equal(h.jobs.get('game:701')?.status, 'done')
})

void test('C3b.4: later passes send the posts whose time has come, in order, never twice', async () => {
  const clock = { t: NOW }
  const h = hugeHarness(clock)
  await runNewsCycle(h.deps, h.opts)
  const posts = [...h.items.values()].filter((i) => i.kind === 'post')
  const before = h.sent.length
  // 1 minute later: nothing is due.
  clock.t = new Date(NOW.getTime() + 60_000)
  await runNewsCycle(h.deps, h.opts)
  assert.equal(h.sent.length, before)
  // 7 minutes later: posts 2 and 3 (due at +3 and +6 minutes) go out, oldest first.
  clock.t = new Date(NOW.getTime() + 7 * 60_000)
  await runNewsCycle(h.deps, h.opts)
  assert.deepEqual(
    h.sent.slice(before).map((p) => p.username),
    [posts[1]!, posts[2]!].map((p) => REPORTERS[p.reporter].name),
  )
  assert.equal(posts[1]!.discordStatus, 'posted')
  assert.equal(posts[2]!.discordStatus, 'posted')
  assert.equal(posts[3]!.discordStatus, 'pending')
  // The same pass again sends nothing twice.
  await runNewsCycle(h.deps, h.opts)
  assert.equal(h.sent.length, before + 2)
  // All of them, once the last is due.
  clock.t = new Date(NOW.getTime() + 25 * 60_000)
  await runNewsCycle(h.deps, h.opts)
  assert.ok(posts.every((p) => p.discordStatus === 'posted'))
  assert.equal(h.sent.length, before + posts.length - 1)
})

void test('C3b.4: due posts still go out when the money limit is reached or a pass has nothing else to do', async () => {
  const clock = { t: NOW }
  const h = hugeHarness(clock)
  await runNewsCycle(h.deps, h.opts)
  const before = h.sent.length
  h.state.spend = 9.8
  h.state.candidates = []
  clock.t = new Date(NOW.getTime() + 10 * 60_000)
  await runNewsCycle(h.deps, h.opts)
  assert.ok(h.sent.length > before)
})

void test('C3b.4: a deleted or switched-off desk sends no waiting posts; a deleted post is never sent', async () => {
  const clock = { t: NOW }
  const h = hugeHarness(clock)
  await runNewsCycle(h.deps, h.opts)
  const posts = [...h.items.values()].filter((i) => i.kind === 'post')
  const before = h.sent.length
  clock.t = new Date(NOW.getTime() + 25 * 60_000)
  h.state.enabled = false
  await runNewsCycle(h.deps, h.opts)
  assert.equal(h.sent.length, before)
  h.state.enabled = true
  posts[1]!.deletedAt = NOW
  await runNewsCycle(h.deps, h.opts)
  assert.equal(posts[1]!.discordStatus, 'pending')
  assert.equal(h.sent.length, before + posts.length - 2)
})

void test('C3b.4: an unknown send outcome is not sent again; a normal game and a dry run are not spaced', async () => {
  const clock = { t: NOW }
  let calls = 0
  const h = hugeHarness(clock, {
    send: async ({ payload }) => {
      calls++
      // Calls 1-3: the recap and the two articles of the first pass. 4: the first waiting post.
      if (calls === 4) throw new WebhookOutcomeUnknownError('timeout after the request left')
      return viaWebhook(`m${String(calls)}`)
    },
  })
  await runNewsCycle(h.deps, h.opts)
  clock.t = new Date(NOW.getTime() + 25 * 60_000)
  await runNewsCycle(h.deps, h.opts)
  const afterFirst = calls
  await runNewsCycle(h.deps, h.opts)
  assert.equal(calls, afterFirst, 'the unknown one is claimed and never retried')

  const normal = harness({ candidates: [REPLY_GAME] })
  await runNewsCycle(normal.deps, normal.opts)
  assert.ok([...normal.items.values()].every((i) => i.sendAfter === null))
  assert.ok([...normal.items.values()].every((i) => i.discordStatus === 'posted'))

  const dry = hugeHarness({ t: NOW })
  dry.opts.dryRun = true
  await runNewsCycle(dry.deps, dry.opts)
  assert.ok([...dry.items.values()].every((i) => i.sendAfter === null))
})

void test('I2: a Discord 429 after the posts of a big game does not lose its articles', async () => {
  const clock = { t: NOW }
  let calls = 0
  const h = hugeHarness(clock, {
    send: async () => {
      calls++
      if (calls === 1) throw new Error('Discord webhook HTTP 429')
      return viaWebhook(`m${String(calls)}`)
    },
  })
  await runNewsCycle(h.deps, h.opts)
  // The articles were still written (one job each, done) ...
  const articles = [...h.items.values()].filter((i) => i.kind === 'article')
  assert.equal(articles.length, 2)
  assert.equal(h.jobs.get('game_article:701:game')?.status, 'done')
  assert.equal(h.jobs.get('game:701')?.status, 'done')
  // ... but nothing more was sent into the rate limit, and the pass stopped.
  assert.equal(calls, 1)
  assert.ok(articles.every((a) => a.discordStatus === 'failed'))
  // The next pass sends the failed recap and articles from the undelivered list.
  await runNewsCycle(h.deps, h.opts)
  assert.ok(articles.every((a) => a.discordStatus === 'posted'))
  assert.equal([...h.items.values()].filter((i) => i.kind === 'article').length, 2)
})

void test('I3: the game prompt lists only the takes offered to a post, not every due take', async () => {
  const prompts: string[] = []
  const h = harness({
    candidates: [REPLY_GAME],
    deps: {
      fetchFacts: async (kind, key) => ({
        ...gameResponse(Number(key)),
        // Two due takes with the same critics; a game gives at most one take an angle.
        takes: [
          { ...TAKE, critics: [...TAKE.critics] },
          {
            ...TAKE,
            id: 8,
            playerId: 2,
            player: 'Skater B',
            take: 'SECOND INVENTED TAKE.',
            critics: [...TAKE.critics],
          },
        ],
      }),
      writer: async (req) => {
        if (req.purpose === 'write') prompts.push(req.user)
        return goodWriter(req)
      },
    },
  })
  await runNewsCycle(h.deps, h.opts)
  assert.ok(prompts[0]!.includes('Take 7 on Skater A: INVENTED TAKE TEXT'))
  assert.ok(!prompts[0]!.includes('Take 8'), 'a take no post was offered stays out of the prompt')
  assert.ok(!prompts[0]!.includes('SECOND INVENTED TAKE'))
})

void test('I4: an article or feature is offered a take only when the writer is a critic, not the defender', async () => {
  const run = async (take: Record<string, unknown>) => {
    const prompts: string[] = []
    const h = harness({
      deps: {
        now: () => MONDAY_1201,
        fetchFacts: async (kind, key) => {
          const r = oct12Response(kind)
          return { ...r, facts: { ...r.facts, key }, takes: [take as never] }
        },
        writer: async (req) => {
          if (req.purpose === 'write') prompts.push(req.user)
          return goodWriter(req)
        },
      },
    })
    h.state.nightGames['2026-10-22'] = 3
    await runNewsCycle(h.deps, h.opts)
    assert.equal(h.items.get(1)!.reporter, 'quill') // the trend column
    return prompts[0]!
  }
  // Quill is only the defender: no take in his prompt.
  const asDefender = await run({
    ...TAKE,
    reporter: 'voss',
    critics: ['barlow'],
    defender: 'quill',
  })
  assert.ok(!asDefender.includes('Take 7'), 'a defender is not offered the take')
  // Quill is a critic: the take is offered.
  const asCritic = await run({ ...TAKE, reporter: 'voss', critics: ['quill'], defender: null })
  assert.ok(asCritic.includes('Take 7 on Skater A'))
})

const correctionRow = (over: Partial<NewNewsItem> = {}): NewNewsItem => ({
  kind: 'post',
  reporter: 'mercer',
  night: '2026-10-12',
  body: 'Correction: an earlier post from Dex Mercer had a wrong fact and was removed.',
  mentions: [],
  facts: null,
  isCorrection: true,
  isTest: false,
  ...over,
})

void test('fix: a held post more than 30 minutes late is dropped, never sent; a correction is not', async () => {
  const clock = { t: NOW }
  const h = hugeHarness(clock)
  await runNewsCycle(h.deps, h.opts)
  const posts = [...h.items.values()].filter((i) => i.kind === 'post')
  const before = h.sent.length
  const corrId = await h.deps.store.insertNewsItem(
    correctionRow({ sendAfter: new Date(NOW.getTime() - 2 * 3600_000) }),
  )
  clock.t = new Date(NOW.getTime() + 70 * 60_000)
  await runNewsCycle(h.deps, h.opts)
  // Only the correction went out; the waiting posts were dropped and stay on the site.
  assert.equal(h.sent.length, before + 1)
  assert.equal(h.items.get(corrId)!.discordStatus, 'posted')
  for (const p of posts.slice(1)) {
    assert.equal(p.discordStatus, 'skipped')
    assert.ok(h.events.includes(`item-skipped:${String(p.id)}:held too long: not sent`))
    assert.equal(p.deletedAt, null)
  }
  // 20 minutes late is still sent.
  const c2 = { t: NOW }
  const h3 = hugeHarness(c2)
  await runNewsCycle(h3.deps, h3.opts)
  const b3 = h3.sent.length
  c2.t = new Date(NOW.getTime() + 20 * 60_000)
  await runNewsCycle(h3.deps, h3.opts)
  assert.ok(h3.sent.length > b3)
})

void test('fix: in a dry run a due correction is written to a file and marked skipped, not left pending', async () => {
  const h = harness()
  h.opts.dryRun = true
  const id = await h.deps.store.insertNewsItem(correctionRow({ sendAfter: NOW }))
  await runNewsCycle(h.deps, h.opts)
  assert.equal(h.items.get(id)!.discordStatus, 'skipped')
  assert.ok(h.dry.some((d) => d.key === `news-${String(id)}`))
  assert.equal(h.sent.length, 0)
})

void test('fix: an unknown send outcome on a due post is marked skipped, never left pending', async () => {
  const clock = { t: NOW }
  let calls = 0
  const h = hugeHarness(clock, {
    send: async () => {
      calls++
      if (calls === 4) throw new WebhookOutcomeUnknownError('timeout after the request left')
      return viaWebhook(`m${String(calls)}`)
    },
  })
  await runNewsCycle(h.deps, h.opts)
  clock.t = new Date(NOW.getTime() + 20 * 60_000)
  await runNewsCycle(h.deps, h.opts)
  const posts = [...h.items.values()].filter((i) => i.kind === 'post')
  const unknown = posts.filter((p) => p.discordStatus === 'skipped')
  assert.equal(unknown.length, 1)
  assert.ok(
    h.events.includes(`item-skipped:${String(unknown[0]!.id)}:outcome unknown — check the channel`),
  )
  assert.ok(posts.every((p) => p.discordStatus !== 'pending'))
})

void test("fix: a game's later posts never overtake its recap while the recap is a failed send", async () => {
  const clock = { t: NOW }
  let calls = 0
  const names: string[] = []
  const h = hugeHarness(clock, {
    send: async ({ payload }) => {
      calls++
      if (calls === 1) throw new Error('Discord webhook HTTP 500') // the recap fails
      if (!payload.content.includes('/news/')) names.push(payload.username)
      return viaWebhook(`m${String(calls)}`)
    },
  })
  await runNewsCycle(h.deps, h.opts)
  const posts = [...h.items.values()].filter((i) => i.kind === 'post')
  assert.equal(posts[0]!.discordStatus, 'failed')
  clock.t = new Date(NOW.getTime() + 10 * 60_000)
  await runNewsCycle(h.deps, h.opts)
  // The recap was retried in that pass; the due posts waited behind it.
  assert.equal(posts[0]!.discordStatus, 'posted')
  assert.equal(posts[1]!.discordStatus, 'pending')
  await runNewsCycle(h.deps, h.opts)
  assert.equal(posts[1]!.discordStatus, 'posted')
  assert.equal(names[0], REPORTERS[posts[0]!.reporter].name)
})

// ── Scrum quotes and GM notes in the night recap (news desk bots) ───────────

const PRESS_NIGHT = '2026-10-12'

function pressNight(h: ReturnType<typeof harness>): void {
  h.state.nights = [{ night: PRESS_NIGHT, lastEnd: new Date(NOW.getTime() - 91 * MIN) }]
  h.state.nightGames[PRESS_NIGHT] = 2
}

void test('press: an open scrum holds the night; 30 minutes later it is written even if still open', async () => {
  let clock = NOW
  const asked: [string, boolean][] = []
  const h = harness({
    store: {
      nightHasActiveScrum: async (night, includeTest) => {
        asked.push([night, includeTest])
        return true
      },
    },
    deps: { now: () => clock },
  })
  pressNight(h)
  await runNewsCycle(h.deps, h.opts)
  assert.equal(h.items.size, 0)
  assert.equal(h.writerCalls.length, 0)
  assert.ok(!h.events.includes(`claim:night:${PRESS_NIGHT}`))
  assert.deepEqual(asked[0], [PRESS_NIGHT, false])
  assert.ok(
    logs(h.events).includes(
      `log:night ${PRESS_NIGHT}: a scrum is open — the recap waits (at most 30 minutes)`,
    ),
  )
  clock = new Date(NOW.getTime() + 29 * MIN)
  await runNewsCycle(h.deps, h.opts)
  assert.equal(h.items.size, 0)
  clock = new Date(NOW.getTime() + 30 * MIN)
  await runNewsCycle(h.deps, h.opts)
  assert.equal(h.items.size, 1)
  assert.equal(h.jobs.get(`night:${PRESS_NIGHT}`)?.status, 'done')
})

void test('press: when the scrum ends before 30 minutes, the night is written on the next pass', async () => {
  let clock = NOW
  let open = true
  const h = harness({
    store: { nightHasActiveScrum: async () => open },
    deps: { now: () => clock },
  })
  pressNight(h)
  await runNewsCycle(h.deps, h.opts)
  assert.equal(h.items.size, 0)
  open = false
  clock = new Date(NOW.getTime() + 10 * MIN)
  await runNewsCycle(h.deps, h.opts)
  assert.equal(h.items.size, 1)
  assert.equal(h.opts.state.nightWaitSince.size, 0)
})

const QUOTE_12 = {
  answerId: 12,
  playerId: 1,
  name: 'Skater A',
  question: 'What went wrong?',
  answer: 'We got outworked, plain and simple.',
  usability: 'usable' as const,
  reporter: 'mercer' as const,
}
/** A drop-in who is not on the sheet's people: never offered. */
const QUOTE_13 = {
  answerId: 13,
  playerId: 77,
  name: 'Drop In',
  question: 'Your first game?',
  answer: 'Loved every minute.',
  usability: 'usable' as const,
  reporter: 'mercer' as const,
}
const pressMaterial = async () => ({
  quotes: [QUOTE_12, QUOTE_13],
  gmNotes: [
    {
      id: 5,
      playerId: 1,
      playerName: 'Skater A',
      note: 'Skater A broke his stick.',
      matchId: null,
      critical: false,
    },
    // Skater B is at press level "easy": a critical note about them is dropped.
    {
      id: 6,
      playerId: 2,
      playerName: 'Skater B',
      note: 'Skater B took a lazy penalty.',
      matchId: null,
      critical: true,
    },
    // Not on the sheet: dropped.
    {
      id: 7,
      playerId: 77,
      playerName: 'Drop In',
      note: 'Drop In was loud.',
      matchId: null,
      critical: false,
    },
    {
      id: 8,
      playerId: null,
      playerName: null,
      note: 'The lights went out in the second.',
      matchId: null,
      critical: false,
    },
  ],
})

function quotingWriter(
  answerId: number,
  quote: string,
  calls: { purpose: string; user: string }[],
): ModelCall {
  return async (req) => {
    calls.push({ purpose: req.purpose, user: req.user })
    const r = await goodWriter(req)
    if (req.schema !== ARTICLE_SCHEMA) return r
    return {
      ...r,
      json: {
        ...(r.json as object),
        paragraphs: [`"${quote}," Skater A said. ${FILLER}`],
        mentions: ['Skater A'],
        quotes: [{ answerId, text: quote }],
      },
    }
  }
}

void test('press: the night prompt has the PRESS ROOM with the offered answers; the review sees the notes as true events', async () => {
  const calls: { purpose: string; user: string }[] = []
  const h = harness({
    store: { nightPressMaterial: pressMaterial },
    deps: { writer: quotingWriter(12, 'We got outworked', calls) },
  })
  pressNight(h)
  await runNewsCycle(h.deps, h.opts)
  assert.equal(h.jobs.get(`night:${PRESS_NIGHT}`)?.status, 'done')
  const write = calls.find((c) => c.purpose === 'write')!.user
  assert.ok(write.includes(PRESS_ROOM_START))
  assert.ok(write.includes('answerId 12'))
  assert.ok(write.includes('We got outworked, plain and simple.'))
  // A player who is not on the sheet's people is not offered at all.
  assert.ok(!write.includes('answerId 13'))
  assert.ok(!write.includes('Loved every minute.'))
  assert.ok(write.includes('Skater A broke his stick.'))
  assert.ok(write.includes('The lights went out in the second.'))
  assert.ok(!write.includes('lazy penalty'))
  assert.ok(!write.includes('Drop In was loud.'))
  const review = calls.find((c) => c.purpose === 'review')!.user
  assert.ok(review.includes('true events'))
  assert.ok(review.includes('Skater A broke his stick.'))
  assert.ok(review.includes('We got outworked, plain and simple.'))
  assert.ok(!review.includes('Loved every minute.'))
  assert.ok(h.items.get(1)!.body.startsWith('"We got outworked," Skater A said.'))
})

void test('press: a quote of an answer that was not offered fails the check', async () => {
  const calls: { purpose: string; user: string }[] = []
  const h = harness({
    store: { nightPressMaterial: pressMaterial },
    deps: { writer: quotingWriter(13, 'Loved every minute', calls) },
  })
  pressNight(h)
  await runNewsCycle(h.deps, h.opts)
  assert.equal(h.items.size, 0)
  const job = h.jobs.get(`night:${PRESS_NIGHT}`)!
  assert.equal(job.status, 'failed')
  assert.match(job.error ?? '', /Quote 13 is not one of the offered answers/)
  assert.ok(calls.every((c) => c.purpose === 'write'))
})

void test('press: a night without press material keeps its prompt and its review unchanged', async () => {
  const calls: { purpose: string; user: string }[] = []
  const h = harness({
    deps: {
      writer: async (req) => {
        calls.push({ purpose: req.purpose, user: req.user })
        return goodWriter(req)
      },
    },
  })
  pressNight(h)
  await runNewsCycle(h.deps, h.opts)
  assert.ok(!calls.find((c) => c.purpose === 'write')!.user.includes(PRESS_ROOM_START))
  const review = calls.find((c) => c.purpose === 'review')!.user
  assert.ok(!review.includes('true events'))
  assert.ok(review.includes('1. An invented quote from a teammate or an opponent.'))
})

void test('press: GM notes are matched to the sheet by player id, not by display name', () => {
  const facts = oct12Response('night').facts
  const note = (id: number, playerId: number | null, playerName: string | null) => ({
    id,
    playerId,
    playerName,
    note: `Note ${String(id)}.`,
    matchId: null,
    critical: false,
  })
  const kept = pressForSheet(
    {
      quotes: [],
      gmNotes: [
        // Same display name as a sheet player, but another player: dropped.
        note(1, 50, 'Skater A'),
        // A sheet player whose display name is spelled differently: kept.
        note(2, 1, 'Skater Alpha'),
        note(3, null, null),
      ],
    },
    facts,
  )
  assert.deepEqual(
    kept.gmNotes.map((n) => n.id),
    [2, 3],
  )
})

// ── Fan reactions (news desk bots) ──────────────────────────────────────────

/** An original item the fans reacted to, with a trigger. */
function reacted(
  h: ReturnType<typeof harness>,
  id: number,
  over: Partial<NewsItemRow> = {},
  isTest = false,
): void {
  h.items.set(id, itemRow({ id, matchId: 501, night: '2026-10-12', isTest, ...over }))
  h.state.triggers.push({ itemId: id, night: '2026-10-12', isTest })
}

void test('reactions: one reply post to the reacted item, by another reporter, sent with the reply prefix', async () => {
  const h = harness()
  reacted(h, 500, { reporter: 'barlow' })
  const s = await runNewsCycle(h.deps, h.opts)
  assert.ok(h.events.includes('fetch:game:501'))
  assert.equal(h.jobs.get('reaction:500')?.status, 'done')
  const written = [...h.items.values()].filter((i) => i.id !== 500)
  assert.equal(written.length, 1)
  const f = written[0]!
  assert.equal(f.kind, 'post')
  assert.equal(f.replyTo, 500)
  assert.equal(f.matchId, 501)
  assert.equal(f.night, '2026-10-12')
  assert.equal(f.isGameRecap, false)
  assert.equal(f.isTest, false)
  assert.equal(f.rulesVersion, NEWS_RULES_VERSION)
  assert.notEqual(f.reporter, 'barlow')
  assert.notEqual(f.reporter, 'rink')
  assert.equal(f.discordStatus, 'posted')
  assert.ok(h.sent[0]!.content.startsWith('↪ to Wade Barlow: '))
  assert.equal(h.outgoing[0]!.isGameRecap, false)
  assert.deepEqual(
    h.usage.map((u) => [u.jobId, u.purpose]),
    [
      [1, 'write'],
      [1, 'review'],
    ],
  )
  assert.equal(s.posted, 1)
})

void test('reactions: never the original reporter, never rink, never a switched-off reporter', async () => {
  for (const original of REPORTER_IDS) {
    for (let id = 600; id < 606; id++) {
      const h = harness()
      h.state.disabled = ['halberd']
      reacted(h, id, { reporter: original })
      await runNewsCycle(h.deps, h.opts)
      const f = [...h.items.values()].find((i) => i.replyTo === id)
      assert.ok(f, `a follow-up to ${original}`)
      assert.ok(!['rink', 'halberd', original].includes(f.reporter), `${original} -> ${f.reporter}`)
    }
  }
})

void test('reactions: at 80% of the monthly limit the pass does nothing', async () => {
  const h = harness()
  reacted(h, 500)
  h.state.spend = 8 // of 10
  await runNewsCycle(h.deps, h.opts)
  assert.ok(!h.events.some((e) => e.startsWith('claim:reaction') || e.startsWith('fetch:')))
  assert.deepEqual(h.writerCalls, [])
})

void test("reactions: a trigger runs only when its test flag is the cycle's dry run", async () => {
  const live = harness()
  reacted(live, 500, {}, true)
  await runNewsCycle(live.deps, live.opts)
  assert.equal(live.jobs.get('reaction:500'), undefined)

  const dry = harness()
  reacted(dry, 500, {}, false)
  reacted(dry, 501, {}, true)
  await runNewsCycle(dry.deps, { ...dry.opts, dryRun: true })
  assert.equal(dry.jobs.get('reaction:500'), undefined)
  assert.equal(dry.jobs.get('reaction:501')?.status, 'done')
  const f = [...dry.items.values()].find((i) => i.replyTo === 501)!
  assert.equal(f.isTest, true)
  assert.equal(dry.sent.length, 0)
  assert.equal(dry.dry.length, 1)
})

void test('reactions: a night article is followed up from its night sheet (headline and dek)', async () => {
  const h = harness()
  reacted(h, 500, {
    kind: 'article',
    matchId: null,
    reporter: 'quill',
    headline: 'Net gain',
    dek: 'A night of saves.',
  })
  const prompts: string[] = []
  const writer = h.deps.writer
  h.deps.writer = async (req) => {
    if (req.purpose === 'write') prompts.push(req.user)
    return writer(req)
  }
  await runNewsCycle(h.deps, h.opts)
  assert.ok(h.events.includes('fetch:night:2026-10-12'), JSON.stringify(logs(h.events)))
  assert.equal(h.jobs.get('reaction:500')?.status, 'done', JSON.stringify(logs(h.events)))
  assert.ok(prompts[0]!.includes('"Net gain — A night of saves."'))
  const f = [...h.items.values()].find((i) => i.replyTo === 500)!
  assert.equal(f.matchId, null)
  assert.equal(f.night, '2026-10-12')
})

void test('reactions: no follow-up to a correction or to a follow-up (job skipped)', async () => {
  const h = harness()
  reacted(h, 500, { isCorrection: true })
  h.jobs.set('reaction:400', {
    id: 77,
    kind: 'reaction',
    key: '400',
    status: 'done',
    attempts: 1,
    error: null,
  })
  reacted(h, 501, { jobId: 77 })
  await runNewsCycle(h.deps, h.opts)
  assert.equal(h.jobs.get('reaction:500')?.status, 'skipped')
  assert.equal(h.jobs.get('reaction:501')?.status, 'skipped')
  assert.deepEqual(h.writerCalls, [])
})

void test('reactions: a fact sheet fetch failure leaves the trigger for the next pass', async () => {
  const h = harness({
    deps: {
      fetchFacts: async () => {
        throw new Error('web 503')
      },
    },
  })
  reacted(h, 500)
  await runNewsCycle(h.deps, h.opts)
  assert.equal(h.jobs.get('reaction:500'), undefined)
  assert.ok(logs(h.events).some((e) => e.includes('reaction 500: facts unavailable')))
})

void test('reactions: the pass runs after the night articles', async () => {
  const h = harness()
  h.state.nights = [{ night: '2026-10-12', lastEnd: new Date(NOW.getTime() - 120 * MIN) }]
  h.state.nightGames = { '2026-10-12': 1 }
  reacted(h, 500)
  await runNewsCycle(h.deps, h.opts)
  const night = h.events.indexOf('claim:night:2026-10-12')
  const reaction = h.events.indexOf('claim:reaction:500')
  assert.ok(night >= 0 && reaction > night)
})

// ── T5, T9: relationships in the night recap and the weekly column ─────────

type StoryLevel = 'simmering' | 'feud' | 'war' | 'warm' | 'fan' | 'glazing'
const relRow = (playerId: number, reporter: ReporterId, level: StoryLevel): RelationshipRow => ({
  playerId,
  name: `Player ${String(playerId)}`,
  reporter,
  points:
    level === 'war'
      ? -11
      : level === 'feud'
        ? -6
        : level === 'simmering'
          ? -3
          : level === 'glazing'
            ? 11
            : level === 'fan'
              ? 6
              : 3,
  level,
  lastEventAt: NOW,
})
const everyReporter = (playerId: number, level: StoryLevel): RelationshipRow[] =>
  Object.keys(REPORTERS).map((r) => relRow(playerId, r as ReporterId, level))

async function relationshipRun(rows: RelationshipRow[]) {
  const prompts: string[] = []
  const reviews: string[] = []
  const asked: unknown[] = []
  const h = harness({
    store: {
      listRelationships: async (args) => {
        asked.push(args)
        return rows
      },
    },
    deps: {
      writer: async (req) => {
        if (req.purpose === 'write') prompts.push(req.user)
        else reviews.push(req.user)
        return goodWriter(req)
      },
    },
  })
  pressNight(h)
  await runNewsCycle(h.deps, h.opts)
  assert.equal(h.jobs.get(`night:${PRESS_NIGHT}`)?.status, 'done')
  return { prompts, reviews, asked, reporter: h.items.get(1)!.reporter }
}

void test("relationships: the night recap gets the writing reporter's feud only at feud level; a simmer, Go easy and other reporters add nothing", async () => {
  const feud = await relationshipRun(everyReporter(1, 'feud'))
  const name = REPORTERS[feud.reporter].name
  assert.match(feud.prompts[0]!, new RegExp(`${name} and Skater A are not on speaking terms`))
  // Only the writing reporter's own feud: one line, not nine.
  assert.equal((feud.prompts[0]!.match(/not on speaking terms/g) ?? []).length, 1)
  // The review sees it as the reporter's own view, not as a fact.
  assert.match(feud.reviews[0]!, /own view; the text may say so as that view/)

  const war = await relationshipRun(everyReporter(1, 'war'))
  assert.match(war.prompts[0]!, /at open war/)

  const simmer = await relationshipRun(everyReporter(1, 'simmering'))
  assert.doesNotMatch(simmer.prompts[0]!, /speaking terms|open war|Relationships \(/)
  const warm = await relationshipRun(everyReporter(1, 'warm'))
  assert.doesNotMatch(warm.prompts[0]!, /bandwagon|glazing|Relationships \(/)

  // "Go easy" (Skater B): a stored feud is never used.
  const easy = await relationshipRun(everyReporter(2, 'war'))
  assert.doesNotMatch(easy.prompts[0]!, /speaking terms|open war|Relationships \(/)
  // Nothing about a relationship when there is none.
  const none = await relationshipRun([])
  assert.doesNotMatch(none.prompts[0]!, /Relationships \(/)
})

void test('relationships: a fan or glazing storyline reaches the recap as the reporter\'s view, tone only; "Go easy" may be glazed', async () => {
  const fan = await relationshipRun(everyReporter(1, 'fan'))
  const name = REPORTERS[fan.reporter].name
  assert.match(
    fan.prompts[0]!,
    new RegExp(`${name} is a fan of Skater A and on Skater A's bandwagon`),
  )
  assert.equal((fan.prompts[0]!.match(/bandwagon/g) ?? []).length, 1)
  assert.match(fan.prompts[0]!, /praise is tone only, no new or bigger number/)
  assert.match(fan.reviews[0]!, /own view; the text may say so as that view/)
  assert.match(fan.reviews[0]!, /no new or bigger number/)

  const glaze = await relationshipRun(everyReporter(1, 'glazing'))
  assert.match(glaze.prompts[0]!, /is glazing Skater A: nothing Skater A does is wrong/)

  // Skater B is "Go easy": the favour side is used, the feud side is not.
  const easyGlaze = await relationshipRun(everyReporter(2, 'glazing'))
  assert.match(easyGlaze.prompts[0]!, /is glazing Skater B/)
  // Every player on the sheet is read (Go easy included): the favour side needs them.
  const asked = easyGlaze.asked[0] as { playerIds: number[] }
  assert.ok(asked.playerIds.includes(1) && asked.playerIds.includes(2))
})

void test('relationships: a read that throws never stops the recap', async () => {
  const h = harness({
    store: {
      listRelationships: async () => {
        throw new Error('relation "news_press_relationships" does not exist')
      },
    },
  })
  pressNight(h)
  await runNewsCycle(h.deps, h.opts)
  assert.equal(h.jobs.get(`night:${PRESS_NIGHT}`)?.status, 'done')
})

void test('relationships: the weekly column gets the storyline at feud level and at fan level', async () => {
  for (const [level, text] of [
    ['feud', /are not on speaking terms/],
    ['fan', /is a fan of Skater A/],
  ] as const) {
    const prompts: string[] = []
    const h = harness({
      store: { listRelationships: async () => everyReporter(1, level) },
      deps: {
        now: () => MONDAY_1201,
        writer: async (req) => {
          if (req.purpose === 'write') prompts.push(req.user)
          return goodWriter(req)
        },
      },
    })
    h.state.nightGames['2026-10-22'] = 3
    await runNewsCycle(h.deps, h.opts)
    const name = REPORTERS[h.items.get(1)!.reporter].name
    assert.match(prompts[0]!, new RegExp(name))
    assert.match(prompts[0]!, text)
  }
})

// ── T9: a big night in a reporter's taste ──────────────────────────────────

/** The night sheet with one big night for Skater A (3 goals, 4 points, 9 shots, 7 hits). */
function bigNightFetch(lineOver: Record<string, number | null>) {
  return async (kind: 'game' | 'night' | 'week', key: string) => {
    const r = oct12Response(kind)
    const games = r.facts.games.map((g, i) =>
      i === 0
        ? {
            ...g,
            players: g.players.map((p) => (p.playerId === 1 ? { ...p, ...lineOver } : p)),
          }
        : g,
    )
    return { ...r, facts: { ...r.facts, key, games } }
  }
}

void test('taste: a big night adds one scaled point per reporter whose taste it matches, once per recap, never in a dry run', async () => {
  const run = async (dryRun: boolean, lineOver: Record<string, number | null>) => {
    const added: { playerId: number; reporter: ReporterId; points: number }[] = []
    const h = harness({
      store: {
        addRelationshipPoints: async (a) => {
          added.push({ playerId: a.playerId, reporter: a.reporter, points: a.points })
        },
      },
      deps: { fetchFacts: bigNightFetch(lineOver) },
    })
    pressNight(h)
    h.opts.dryRun = dryRun
    await runNewsCycle(h.deps, h.opts)
    return added
  }
  const big = { goals: 3, points: 4, shots: 9, hits: 7 }
  const added = await run(false, big)
  // Vale (goals 3+, points 4+), Bergstrom (shots 8+, hits 6+): one point each, scaled by disposition.
  const byReporter = new Map(added.map((a) => [a.reporter, a.points]))
  assert.equal(byReporter.get('vale'), 1.5)
  assert.equal(byReporter.get('bergstrom'), 1.25)
  assert.equal(byReporter.get('barlow'), 1)
  assert.equal(byReporter.get('pettibone'), undefined) // points 5+ needed
  assert.equal(added.filter((a) => a.reporter === 'vale').length, 1)
  assert.ok(added.every((a) => a.playerId === 1))
  // A quiet night, and a dry run, add nothing.
  assert.deepEqual(await run(false, { goals: 0, points: 0, shots: 1, hits: 0, assists: 0 }), [])
  assert.deepEqual(await run(true, big), [])
})

void test('taste: a write that fails never stops the recap; Father Rink glazes, never goes below neutral', async () => {
  const h = harness({
    store: {
      addRelationshipPoints: async () => {
        throw new Error('relation "news_press_relationships" does not exist')
      },
    },
    deps: { fetchFacts: bigNightFetch({ goals: 3, points: 4, shots: 9, hits: 7 }) },
  })
  pressNight(h)
  await runNewsCycle(h.deps, h.opts)
  assert.equal(h.jobs.get(`night:${PRESS_NIGHT}`)?.status, 'done')
  assert.ok(h.items.size > 0)
  // Pure: Rink's taste matches a 31-save night and the step is positive.
  const hits = tasteHitsFor(
    {
      ...oct12Facts('night'),
      games: [
        {
          ...oct12Facts('night').games[0]!,
          players: oct12Facts('night').games[0]!.players.map((p) =>
            p.playerId === 3 ? { ...p, saves: 31 } : p,
          ),
        },
      ],
    },
    ['rink'],
  )
  assert.deepEqual(hits, [{ playerId: 3, reporter: 'rink' }])
})

void test('relationships and crude lines: the writing rules say it, and the rules version moved', () => {
  const all = SYSTEM_RULES.join('\n')
  assert.match(all, /Never quote, paraphrase or hint at profanity, a slur, or a crude/)
  assert.match(all, /The reporters never use profanity themselves/)
  assert.match(all, /A relationship stays professional and about hockey/)
  assert.match(all, /never as a fact about the player/)
  assert.match(all, /A request without a relationship has none/)
  // T9: praise is tone, never invention.
  assert.match(
    all,
    /the praise is tone only: every number, stat and play still comes from the fact sheet/,
  )
  assert.match(all, /never invent or inflate one/)
  assert.ok(NEWS_RULES_VERSION >= '2026-11-14.2', NEWS_RULES_VERSION)
  // The block is empty for a reporter who is not in the request.
  assert.equal(
    relationshipsBlock([{ reporter: 'quill', player: 'Skater A', level: 'feud' }], ['voss']),
    null,
  )
})

// ── Club Finals (CF2): weight, facts for the writers, numbers ───────────────

const FINALS_ROUND_WON: ClubFinalsFacts = {
  attempt: 3,
  round: 1,
  gameInRound: 5,
  roundWinsAfter: 4,
  roundLossesAfter: 1,
  attemptWinsAfter: 4,
  attemptLossesAfter: 1,
  isFinal: false,
  roundWon: true,
  eliminated: false,
  finalWon: false,
}
/** Attempt 18 (a number on no sheet), the 7th game of the final, lost: eliminated. */
const FINALS_ELIMINATED: ClubFinalsFacts = {
  attempt: 18,
  round: 4,
  gameInRound: 7,
  roundWinsAfter: 3,
  roundLossesAfter: 4,
  attemptWinsAfter: 22,
  attemptLossesAfter: 13,
  isFinal: true,
  roundWon: false,
  eliminated: true,
  finalWon: false,
}
const FINALS_NORMAL: ClubFinalsFacts = {
  ...FINALS_ROUND_WON,
  round: 2,
  gameInRound: 2,
  roundWinsAfter: 1,
  roundLossesAfter: 1,
  roundWon: false,
}

function finalsHarness(
  state: ClubFinalsFacts | null,
  deps: Partial<NewsDeps> = {},
  moreStore: Partial<NewsStore> = {},
) {
  const asked: (readonly number[])[] = []
  const h = harness({
    candidates: [701],
    store: {
      ...moreStore,
      clubFinalsOf: async (ids) => {
        asked.push(ids)
        return new Map(state === null ? [] : ids.map((id) => [id, state]))
      },
    },
    deps: { writer: longWriter, ...deps },
  })
  return { h, asked }
}

const gameItems = (h: ReturnType<typeof harness>) => ({
  posts: [...h.items.values()].filter((i) => i.kind === 'post'),
  articles: [...h.items.values()].filter((i) => i.kind === 'article'),
})

void test('CF2: with no Club Finals state the game is written as before (normal: 2 posts, no article)', async () => {
  const { h } = finalsHarness(null)
  await runNewsCycle(h.deps, h.opts)
  const { posts, articles } = gameItems(h)
  assert.equal(planBuzz(lossGame(701), gameResponse(701).facts).level, 'normal')
  assert.equal(posts.length, 2)
  assert.equal(articles.length, 0)
})

void test('CF2: an ordinary Club Finals game stays normal but the writers get its round, game and series', async () => {
  const users: string[] = []
  const { h, asked } = finalsHarness(FINALS_NORMAL, {
    writer: async (req) => {
      users.push(req.user)
      return longWriter(req)
    },
  })
  await runNewsCycle(h.deps, h.opts)
  assert.deepEqual(asked, [[701]])
  const { posts, articles } = gameItems(h)
  assert.equal(posts.length, 2)
  assert.equal(articles.length, 0)
  const prompt = users.find((u) => u.includes('Write exactly 2 posts'))!
  assert.ok(prompt.includes(FINALS_START))
  assert.ok(prompt.includes('Game 2 of Round 2 in Attempt 3 of the Club Finals'))
  assert.ok(prompt.includes('Series after this game: 1 win and 1 loss for the Boogeymen (1–1)'))
})

void test('CF2: a round won is always covered big: 3-5 posts and a game story', async () => {
  const { h } = finalsHarness(FINALS_ROUND_WON)
  await runNewsCycle(h.deps, h.opts)
  assert.deepEqual(logs(h.events), [])
  const { posts, articles } = gameItems(h)
  assert.ok(posts.length >= 3 && posts.length <= 5)
  assert.equal(articles.length, 1)
  assert.equal(articles[0]!.featureKind, null) // the game story
  assert.equal(h.jobs.get('game_article:701:game')?.status, 'done')
  assert.equal(h.jobs.get('game:701')?.status, 'done')
})

void test('CF2: a game of the final gets the bigger piece: 6-8 posts, a game story and a feature-length article', async () => {
  const prompts: string[] = []
  const { h } = finalsHarness(FINALS_ELIMINATED, {
    writer: async (req) => {
      prompts.push(req.user)
      // The writer states the stored numbers only: the final, game 7, attempt 18, series 3-4.
      if (req.schema === GAME_POSTS_SCHEMA) {
        const r = await longWriter(req)
        const j = r.json as { posts: { text: string }[] }
        return {
          ...r,
          json: {
            posts: j.posts.map((p) => ({
              ...p,
              text: 'Game 7 of the final in attempt 18. The series ended 3–4.',
            })),
          },
        }
      }
      return longWriter(req)
    },
  })
  await runNewsCycle(h.deps, h.opts)
  assert.deepEqual(logs(h.events), [])
  const { posts, articles } = gameItems(h)
  assert.ok(posts.length >= 6 && posts.length <= 8)
  assert.equal(articles.length, 2)
  assert.ok(['spotlight', 'bigpicture'].includes(articles[1]!.featureKind ?? ''))
  assert.ok(posts.every((p) => p.body.includes('attempt 18')))
  // Every request of the game carries the block, with the elimination and the run record.
  const articlePrompts = prompts.filter((u) => u.includes('article format from the reporter notes'))
  assert.equal(articlePrompts.length, 2)
  for (const u of [prompts[0]!, ...articlePrompts]) {
    assert.ok(u.includes(FINALS_START))
    assert.ok(u.includes('Game 7 of The Final in Attempt 18'))
    assert.ok(u.includes('eliminated'))
    assert.ok(u.includes('22 wins and 13 losses'))
  }
})

void test('CF2: the same text fails the number check when the game has no Club Finals state', async () => {
  const { h } = finalsHarness(null, {
    writer: async (req) => {
      if (req.schema === GAME_POSTS_SCHEMA) {
        const r = await longWriter(req)
        const j = r.json as { posts: { text: string }[] }
        return {
          ...r,
          json: {
            posts: j.posts.map((p) => ({
              ...p,
              text: 'Game 7 of the final in attempt 18. The series ended 3–4.',
            })),
          },
        }
      }
      return longWriter(req)
    },
  })
  await runNewsCycle(h.deps, h.opts)
  assert.equal(h.jobs.get('game:701')?.status, 'failed')
  assert.match(h.jobs.get('game:701')?.error ?? '', /is not on the fact sheet/)
})

void test('CF2: the review gets the Club Finals facts as true desk notes', async () => {
  const reviews: string[] = []
  const { h } = finalsHarness(FINALS_ROUND_WON, {
    writer: async (req) => {
      if (req.schema === REVIEW_SCHEMA) reviews.push(req.user)
      return longWriter(req)
    },
  })
  await runNewsCycle(h.deps, h.opts)
  assert.ok(reviews.length >= 1)
  assert.ok(reviews.every((u) => u.includes('Club tracker: Game 5 of Round 1 in Attempt 3')))
})

void test('CF2: a read error is logged and the game is written as before', async () => {
  const h = harness({
    candidates: [701],
    store: {
      clubFinalsOf: async () => {
        throw new Error('relation does not exist')
      },
    },
    deps: { writer: longWriter },
  })
  await runNewsCycle(h.deps, h.opts)
  assert.ok(logs(h.events).some((l) => l.includes('Club Finals state not read, none used')))
  assert.equal(h.jobs.get('game:701')?.status, 'done')
  assert.equal(gameItems(h).posts.length, 2)
})

void test('CF2: a failed big-game article retried later keeps its Club Finals weight and facts', async () => {
  const users: string[] = []
  let failArticles = true
  const { h } = finalsHarness(FINALS_ROUND_WON, {
    writer: async (req) => {
      if (req.schema === ARTICLE_SCHEMA) {
        users.push(req.user)
        if (failArticles) {
          const r = await goodWriter(req) // 300 words, a game story needs 200-350: use a tiny body
          return { ...r, json: { ...(r.json as object), paragraphs: ['Too short.'] } }
        }
      }
      return longWriter(req)
    },
  })
  await runNewsCycle(h.deps, h.opts)
  assert.equal(h.jobs.get('game_article:701:game')?.status, 'failed')
  failArticles = false
  h.state.candidates = []
  h.deps.store.listGameArticleRetries = async () => ['701:game']
  users.length = 0
  await runNewsCycle(h.deps, h.opts)
  assert.equal(h.jobs.get('game_article:701:game')?.status, 'done')
  assert.ok(users[0]!.includes(FINALS_START))
})

void test('CF2: a night recap names each Club Finals game by its opponent and may use their numbers', async () => {
  const users: string[] = []
  const byMatch = new Map<number, ClubFinalsFacts>([[90002, FINALS_ELIMINATED]])
  const h = harness({
    store: {
      clubFinalsOf: async (ids) =>
        new Map(ids.flatMap((id) => (byMatch.has(id) ? [[id, byMatch.get(id)!] as const] : []))),
    },
    deps: {
      writer: async (req) => {
        users.push(req.user)
        const r = await goodWriter(req)
        if (req.schema !== ARTICLE_SCHEMA) return r
        // The recap states the stored attempt number, which is on no sheet.
        return {
          ...r,
          json: { ...(r.json as object), paragraphs: [`${FILLER} It was attempt 18.`] },
        }
      },
    },
  })
  h.state.nights = [{ night: '2026-10-12', lastEnd: new Date(NOW.getTime() - 91 * MIN) }]
  h.state.nightGames['2026-10-12'] = 2
  await runNewsCycle(h.deps, h.opts)
  assert.equal(h.jobs.get('night:2026-10-12')?.status, 'done')
  const prompt = users.find((u) => u.includes('whole night'))!
  assert.ok(prompt.includes(FINALS_START))
  assert.ok(
    prompt.includes('The game against WestKent Creamers: Game 7 of The Final in Attempt 18'),
  )
  assert.ok(!prompt.includes('The game against Shake N Bake'))
})

// ── A long-absence return is a Big event (operator, 2026-12-06) ─────────────

/** The memory detector's return of the sheet's player 1 (live game 3447 shape: 36 nights, 48 club games). */
const RETURN_FOUND = (matchId: number, over: Partial<MemberReturn> = {}): MemberReturn => ({
  playerId: 1,
  name: 'Skater A',
  matchId,
  playedAt: new Date('2026-10-12T20:00:00Z'),
  previousMatchId: 3394,
  gapDays: 36,
  clubGamesMissed: 48,
  long: true,
  ...over,
})

function returnHarness(
  found: (matchId: number) => MemberReturn[],
  deps: Partial<NewsDeps> = {},
  moreStore: Partial<NewsStore> = {},
) {
  const asked: (readonly number[])[] = []
  const h = harness({
    candidates: [701],
    store: {
      ...moreStore,
      returnsOf: async (ids) => {
        asked.push(ids)
        return new Map(ids.map((id) => [id, found(id)] as const).filter(([, r]) => r.length > 0))
      },
    },
    deps: { writer: longWriter, ...deps },
  })
  return { h, asked }
}

void test('return: a long-absence return makes a normal game big: 3-5 posts and a game story, and the writers get the facts', async () => {
  const users: string[] = []
  const { h, asked } = returnHarness((id) => [RETURN_FOUND(id)], {
    writer: async (req) => {
      users.push(req.user)
      return longWriter(req)
    },
  })
  await runNewsCycle(h.deps, h.opts)
  assert.deepEqual(logs(h.events), [])
  assert.deepEqual(asked[0], [701])
  const { posts, articles } = gameItems(h)
  assert.ok(posts.length >= 3 && posts.length <= 5)
  assert.equal(articles.length, 1)
  assert.equal(articles[0]!.featureKind, null) // the game story
  const facts =
    'Skater A is back after a long absence. He missed 48 club games and had been out for 36 days.'
  const prompts = users.filter((u) => u.includes(RETURN_START))
  assert.equal(prompts.length, 2) // the posts request and the game story request
  assert.ok(prompts.every((u) => u.includes(facts)))
})

void test('return: a short gap changes nothing (normal: 2 posts, no article, no return block)', async () => {
  const users: string[] = []
  const { h } = returnHarness(
    (id) => [RETURN_FOUND(id, { long: false, gapDays: 12, clubGamesMissed: 5 })],
    {
      writer: async (req) => {
        users.push(req.user)
        return longWriter(req)
      },
    },
  )
  await runNewsCycle(h.deps, h.opts)
  const { posts, articles } = gameItems(h)
  assert.equal(posts.length, 2)
  assert.equal(articles.length, 0)
  assert.ok(users.every((u) => !u.includes(RETURN_START)))
})

void test('return: a return of a player who is not on the sheet (guest, AI goalie) changes nothing', async () => {
  const { h } = returnHarness((id) => [RETURN_FOUND(id, { playerId: 4242, name: 'Guest' })])
  await runNewsCycle(h.deps, h.opts)
  const { posts, articles } = gameItems(h)
  assert.equal(posts.length, 2)
  assert.equal(articles.length, 0)
})

void test('return: the stored numbers (48 games, 36 days) pass the number check; without the return the same text fails', async () => {
  const writer: ModelCall = async (req) => {
    if (req.schema === GAME_POSTS_SCHEMA) {
      const r = await longWriter(req)
      const j = r.json as { posts: { text: string }[] }
      return {
        ...r,
        json: {
          posts: j.posts.map((p) => ({
            ...p,
            text: 'Skater A is back after 36 days and 48 club games.',
          })),
        },
      }
    }
    return longWriter(req)
  }
  const withReturn = returnHarness((id) => [RETURN_FOUND(id)], { writer })
  await runNewsCycle(withReturn.h.deps, withReturn.h.opts)
  assert.equal(withReturn.h.jobs.get('game:701')?.status, 'done')
  const without = returnHarness(() => [], { writer })
  await runNewsCycle(without.h.deps, without.h.opts)
  assert.equal(without.h.jobs.get('game:701')?.status, 'failed')
  assert.match(without.h.jobs.get('game:701')?.error ?? '', /is not on the fact sheet/)
})

void test('return: the review gets the return as a true desk note', async () => {
  const reviews: string[] = []
  const { h } = returnHarness((id) => [RETURN_FOUND(id)], {
    writer: async (req) => {
      if (req.schema === REVIEW_SCHEMA) reviews.push(req.user)
      return longWriter(req)
    },
  })
  await runNewsCycle(h.deps, h.opts)
  assert.ok(reviews.length >= 1)
  assert.ok(
    reviews.every((u) =>
      u.includes('Club tracker: Skater A is back after a long absence. He missed 48 club games'),
    ),
  )
})

void test('return: a Club Finals huge game stays huge and the writers get both blocks', async () => {
  const users: string[] = []
  const h = harness({
    candidates: [701],
    store: {
      clubFinalsOf: async (ids) => new Map(ids.map((id) => [id, FINALS_ELIMINATED] as const)),
      returnsOf: async (ids) => new Map(ids.map((id) => [id, [RETURN_FOUND(id)]] as const)),
    },
    deps: {
      writer: async (req) => {
        users.push(req.user)
        if (req.schema === GAME_POSTS_SCHEMA) {
          const r = await longWriter(req)
          const j = r.json as { posts: { text: string }[] }
          return {
            ...r,
            json: {
              posts: j.posts.map((p) => ({ ...p, text: 'Game 7 of the final in attempt 18.' })),
            },
          }
        }
        return longWriter(req)
      },
    },
  })
  await runNewsCycle(h.deps, h.opts)
  const { posts, articles } = gameItems(h)
  assert.ok(posts.length >= 6 && posts.length <= 8)
  assert.equal(articles.length, 2)
  assert.ok(users[0]!.includes(FINALS_START))
  assert.ok(users[0]!.includes(RETURN_START))
})

void test('return: a read error is logged and the game is written as before', async () => {
  const h = harness({
    candidates: [701],
    store: {
      returnsOf: async () => {
        throw new Error('relation does not exist')
      },
    },
    deps: { writer: longWriter },
  })
  await runNewsCycle(h.deps, h.opts)
  assert.ok(logs(h.events).some((l) => l.includes('return state not read, none used')))
  assert.equal(h.jobs.get('game:701')?.status, 'done')
  assert.equal(gameItems(h).posts.length, 2)
})

void test('return: a failed big-game article retried later keeps its return weight and facts', async () => {
  const users: string[] = []
  let failArticles = true
  const { h } = returnHarness((id) => [RETURN_FOUND(id)], {
    writer: async (req) => {
      if (req.schema === ARTICLE_SCHEMA) {
        users.push(req.user)
        if (failArticles) {
          const r = await goodWriter(req)
          return { ...r, json: { ...(r.json as object), paragraphs: ['Too short.'] } }
        }
      }
      return longWriter(req)
    },
  })
  await runNewsCycle(h.deps, h.opts)
  assert.equal(h.jobs.get('game_article:701:game')?.status, 'failed')
  failArticles = false
  h.state.candidates = []
  h.deps.store.listGameArticleRetries = async () => ['701:game']
  users.length = 0
  await runNewsCycle(h.deps, h.opts)
  assert.equal(h.jobs.get('game_article:701:game')?.status, 'done')
  assert.ok(users[0]!.includes(RETURN_START))
})

void test('return: a night recap names each return game by its opponent and may use the numbers', async () => {
  const users: string[] = []
  const h = harness({
    store: {
      returnsOf: async (ids) =>
        new Map(ids.filter((id) => id === 90002).map((id) => [id, [RETURN_FOUND(id)]] as const)),
    },
    deps: {
      writer: async (req) => {
        users.push(req.user)
        const r = await goodWriter(req)
        if (req.schema !== ARTICLE_SCHEMA) return r
        return {
          ...r,
          json: { ...(r.json as object), paragraphs: [`${FILLER} He missed 48 club games.`] },
        }
      },
    },
  })
  h.state.nights = [{ night: '2026-10-12', lastEnd: new Date(NOW.getTime() - 91 * MIN) }]
  h.state.nightGames['2026-10-12'] = 2
  await runNewsCycle(h.deps, h.opts)
  assert.equal(h.jobs.get('night:2026-10-12')?.status, 'done')
  const prompt = users.find((u) => u.includes('whole night'))!
  assert.ok(prompt.includes(RETURN_START))
  assert.ok(
    prompt.includes('The game against WestKent Creamers: Skater A is back after a long absence'),
  )
  assert.ok(!prompt.includes('The game against Shake N Bake: Skater A is back'))
})

void test('return: the memory loader is told the return is already in the prompt', async () => {
  const m = memoryStore(MEM)
  const { h } = returnHarness((id) => [RETURN_FOUND(id)], {}, m.store)
  await runNewsCycle(h.deps, h.opts)
  assert.deepEqual([...m.asks[0]!.already.returnPlayerIds], [1])
})

// ── Press Box L3: the pinned storyline is a suggested angle ─────────────────

const PINNED: PinnedStoryline = {
  id: 4,
  title: 'The hits gap',
  angle: 'Say the team is getting pushed around',
  stances: [
    { reporter: 'pettibone', stance: 'Getting pushed around every night.' },
    { reporter: 'vale', stance: 'They hit 23 times last night.' },
  ],
}

void test('L3: a pinned storyline reaches the game prompt beside the Club Finals block, with no number from a stance', async () => {
  const users: string[] = []
  const { h } = finalsHarness(FINALS_NORMAL, {
    writer: async (req) => {
      users.push(req.user)
      return longWriter(req)
    },
  })
  h.deps.store.getPinnedStoryline = async () => PINNED
  await runNewsCycle(h.deps, h.opts)
  assert.equal(h.jobs.get('game:701')?.status, 'done')
  const prompt = users.find((u) => u.includes('Write exactly 2 posts'))!
  assert.ok(prompt.includes(PINNED_START))
  assert.ok(prompt.includes('Storyline: The hits gap.'))
  assert.ok(prompt.includes('Suggested angle: Say the team is getting pushed around'))
  assert.ok(prompt.includes('Pettibone') || prompt.includes('Gord Pettibone'))
  // The Club Finals block (an existing input) is still there; the pin replaces nothing.
  assert.ok(prompt.includes(FINALS_START))
  assert.ok(prompt.indexOf(FINALS_START) < prompt.indexOf(PINNED_START))
  // A stance with a digit is left out: its number is not on this sheet.
  assert.ok(!prompt.includes('They hit 23 times'))
})

void test('L3: nothing pinned (or a store without the read) ⇒ the game is written as before, no block', async () => {
  for (const reader of [undefined, async () => null]) {
    const users: string[] = []
    const { h } = finalsHarness(null, {
      writer: async (req) => {
        users.push(req.user)
        return longWriter(req)
      },
    })
    if (reader !== undefined) h.deps.store.getPinnedStoryline = reader
    await runNewsCycle(h.deps, h.opts)
    assert.equal(h.jobs.get('game:701')?.status, 'done')
    assert.ok(users.every((u) => !u.includes(PINNED_START)))
  }
})

void test('L3: a failed read of the pinned storyline is logged; the posts are still written without it', async () => {
  const users: string[] = []
  const { h } = finalsHarness(null, {
    writer: async (req) => {
      users.push(req.user)
      return longWriter(req)
    },
  })
  h.deps.store.getPinnedStoryline = async () => {
    throw new Error('relation "news_storylines" does not exist')
  }
  await runNewsCycle(h.deps, h.opts)
  assert.equal(h.jobs.get('game:701')?.status, 'done')
  assert.ok(users.every((u) => !u.includes(PINNED_START)))
  assert.ok(logs(h.events).some((l) => l.includes('pinned storyline not read, none used')))
})

void test('L3: the night recap prompt carries the pinned storyline too', async () => {
  const users: string[] = []
  const h = harness({
    store: { getPinnedStoryline: async () => PINNED },
    deps: {
      writer: async (req) => {
        users.push(req.user)
        return goodWriter(req)
      },
    },
  })
  h.state.nights = [{ night: '2026-10-12', lastEnd: new Date(NOW.getTime() - 91 * MIN) }]
  h.state.nightGames['2026-10-12'] = 2
  await runNewsCycle(h.deps, h.opts)
  assert.equal(h.jobs.get('night:2026-10-12')?.status, 'done')
  const prompt = users.find((u) => u.includes('whole night'))!
  assert.ok(prompt.includes(PINNED_START))
  assert.ok(prompt.includes('Storyline: The hits gap.'))
})

// ── Bot memory step 1 (Task 11): news writers read the MEMORY block ─────────────────────────────────

type MemoryAsk = Parameters<NonNullable<NewsStore['loadMemory']>>[0]
type OfferNote = Parameters<NonNullable<NewsStore['noteMemoryOffers']>>[0]

const MEM_LINE = 'Player A: back after 21 days away.'
const MEM: MemoryForWriter = {
  cards: [{ playerId: 1, name: 'Player A', text: MEM_LINE }],
  storylines: [{ id: 7, text: 'Player A is in a contract year.' }],
  numbers: [21],
  offeredStorylineIds: [7],
  blocked: [],
  chars: 80,
  claimLineCount: 0,
}

/** A store with the memory reads wired to fakes; records every ask and every offer note. */
function memoryStore(result: MemoryForWriter | null | Error) {
  const asks: MemoryAsk[] = []
  const notes: OfferNote[] = []
  const store: Partial<NewsStore> = {
    loadMemory: async (args) => {
      asks.push(args)
      if (result instanceof Error) throw result
      return result
    },
    noteMemoryOffers: async (args) => void notes.push(args),
  }
  return { asks, notes, store }
}

void test('memory OFF: a store with no memory reads and one that returns null give identical prompts (game, night, week, game article)', async () => {
  const runAll = async (store: Partial<NewsStore>) => {
    const users: string[] = []
    const writer: ModelCall = async (req) => {
      users.push(req.user)
      return longWriter(req)
    }
    // A big game: posts and two articles.
    const big = harness({
      candidates: [701],
      store,
      deps: {
        fetchFacts: async (kind, key) => {
          const r = gameResponse(Number(key))
          return { ...r, facts: { ...r.facts, games: [hugeGame(Number(key))] } }
        },
        writer,
      },
    })
    await runNewsCycle(big.deps, big.opts)
    const night = harness({ store, deps: { writer } })
    night.state.nights = [{ night: '2026-10-12', lastEnd: new Date(NOW.getTime() - 91 * MIN) }]
    night.state.nightGames['2026-10-12'] = 2
    await runNewsCycle(night.deps, night.opts)
    const week = harness({ store, deps: { now: () => MONDAY_1201, writer } })
    week.state.nightGames['2026-10-22'] = 3
    await runNewsCycle(week.deps, week.opts)
    return users
  }
  const without = await runAll({})
  const nullMem = memoryStore(null)
  const withNull = await runAll(nullMem.store)
  assert.ok(without.length >= 8) // posts, 2 articles, night, week and their review calls
  assert.deepEqual(withNull, without)
  assert.ok(without.every((u) => !u.includes(MEMORY_START)))
  // All four writers asked; none was recorded as offered (nothing was given).
  assert.deepEqual([...new Set(nullMem.asks.map((a) => a.writer))].sort(), [
    'game_article',
    'game_post',
    'night',
    'week',
  ])
  assert.equal(nullMem.notes.length, 0)
})

void test('memory ON: the game post prompt has the block once; the offer is noted once with isTest false', async () => {
  const users: string[] = []
  const m = memoryStore(MEM)
  const { h } = finalsHarness(
    null,
    {
      writer: async (req) => {
        users.push(req.user)
        return longWriter(req)
      },
    },
    m.store,
  )
  await runNewsCycle(h.deps, h.opts)
  assert.equal(h.jobs.get('game:701')?.status, 'done')
  const prompt = users.find((u) => u.includes('Write exactly 2 posts'))!
  assert.equal(prompt.split(MEMORY_START).length - 1, 1)
  assert.ok(prompt.includes(MEM_LINE))
  assert.equal(m.asks.length, 1)
  assert.equal(m.asks[0]!.writer, 'game_post')
  assert.equal(m.notes.length, 1)
  assert.equal(m.notes[0]!.writer, 'game_post')
  assert.equal(m.notes[0]!.isTest, false)
  assert.equal(m.notes[0]!.mem, MEM)
})

void test('memory ON in a dry run: the offer is noted as a test', async () => {
  const m = memoryStore(MEM)
  const { h } = finalsHarness(null, {}, m.store)
  await runNewsCycle(h.deps, { ...h.opts, dryRun: true })
  assert.equal(m.notes.length, 1)
  assert.equal(m.notes[0]!.isTest, true)
})

void test('memory: the writer gets the pinned key, the Club Finals attempt and the sheet forbidden names', async () => {
  const m = memoryStore(MEM)
  const { h } = finalsHarness(
    FINALS_NORMAL,
    {
      fetchFacts: async (kind, key) => ({
        ...gameResponse(Number(key)),
        forbiddenNames: ['Hidden Hank'],
      }),
    },
    { ...m.store, getPinnedStoryline: async () => PINNED },
  )
  await runNewsCycle(h.deps, h.opts)
  const ask = m.asks[0]!
  assert.deepEqual(ask.forbiddenNames, ['Hidden Hank'])
  assert.equal(ask.already.pinnedStorylineKey, 'gm:pin:4')
  assert.deepEqual([...ask.already.finalsAttempts], [3])
  assert.equal(ask.facts.key, '2026-10-12')
})

void test('memory: a failing read is logged and the posts are still written, as without memory', async () => {
  const users: string[] = []
  const m = memoryStore(new Error('relation "news_memory_events" does not exist'))
  const { h } = finalsHarness(
    null,
    {
      writer: async (req) => {
        users.push(req.user)
        return longWriter(req)
      },
    },
    m.store,
  )
  await runNewsCycle(h.deps, h.opts)
  assert.equal(h.jobs.get('game:701')?.status, 'done')
  assert.ok(users.every((u) => !u.includes(MEMORY_START)))
  assert.ok(logs(h.events).some((l) => l.includes('memory not read, none used')))
  assert.equal(m.notes.length, 0)
})

void test('memory: a throwing offer note is logged and never fails the job', async () => {
  const m = memoryStore(MEM)
  m.store.noteMemoryOffers = async () => {
    throw new Error('insert failed')
  }
  const { h } = finalsHarness(null, {}, m.store)
  await runNewsCycle(h.deps, h.opts)
  assert.equal(h.jobs.get('game:701')?.status, 'done')
  assert.ok(logs(h.events).some((l) => l.includes('memory offers not recorded')))
})

void test('memory: a number only the memory holds passes the fact check, and the review sees the lines as trusted', async () => {
  const reviews: string[] = []
  const withMem = (mem: MemoryForWriter | null) => {
    const m = memoryStore(mem)
    return finalsHarness(
      null,
      {
        writer: async (req) => {
          if (req.schema === REVIEW_SCHEMA) reviews.push(req.user)
          if (req.schema !== GAME_POSTS_SCHEMA) return longWriter(req)
          const r = await longWriter(req)
          const json = r.json as { posts: { text: string }[] }
          return {
            ...r,
            json: {
              posts: json.posts.map((p) => ({ ...p, text: 'Skater A was back after 21 days.' })),
            },
          }
        },
      },
      m.store,
    ).h
  }
  const off = withMem(null)
  await runNewsCycle(off.deps, off.opts)
  assert.equal(off.jobs.get('game:701')?.status, 'failed') // 21 is on no sheet
  const on = withMem(MEM)
  await runNewsCycle(on.deps, on.opts)
  assert.equal(on.jobs.get('game:701')?.status, 'done')
  assert.ok(reviews.some((r) => r.includes(MEM_LINE)))
  assert.ok(reviews.some((r) => r.includes('Player A is in a contract year.')))
})

void test('memory: the night recap and the weekly feature get the block and note their offers', async () => {
  const users: string[] = []
  const writer: ModelCall = async (req) => {
    users.push(req.user)
    return goodWriter(req)
  }
  const m = memoryStore(MEM)
  const night = harness({ store: m.store, deps: { writer } })
  night.state.nights = [{ night: '2026-10-12', lastEnd: new Date(NOW.getTime() - 91 * MIN) }]
  night.state.nightGames['2026-10-12'] = 2
  await runNewsCycle(night.deps, night.opts)
  const week = harness({ store: m.store, deps: { now: () => MONDAY_1201, writer } })
  week.state.nightGames['2026-10-22'] = 3
  await runNewsCycle(week.deps, week.opts)
  const nightPrompt = users.find((u) => u.includes('whole night'))!
  const weekPrompt = users.find((u) => u.includes('in-depth feature'))!
  for (const p of [nightPrompt, weekPrompt]) {
    assert.equal(p.split(MEMORY_START).length - 1, 1)
    assert.ok(p.includes(MEM_LINE))
  }
  assert.deepEqual(m.notes.map((n) => n.writer).sort(), ['night', 'week'])
  assert.ok(m.notes.every((n) => !n.isTest))
})

void test('memory: a big game gives the game article writers the block, one note per article job', async () => {
  const users: string[] = []
  const m = memoryStore(MEM)
  const h = harness({
    candidates: [701],
    store: m.store,
    deps: {
      fetchFacts: async (kind, key) => {
        const r = gameResponse(Number(key))
        return { ...r, facts: { ...r.facts, games: [hugeGame(Number(key))] } }
      },
      writer: async (req) => {
        users.push(req.user)
        return longWriter(req)
      },
    },
  })
  await runNewsCycle(h.deps, h.opts)
  const articlePrompts = users.filter(
    (u) => u.includes('Task: write') && u.includes('as ') && u.includes('article format'),
  )
  assert.equal(articlePrompts.length, 2)
  assert.ok(articlePrompts.every((p) => p.includes(MEMORY_START)))
  assert.deepEqual(m.notes.map((n) => n.writer).sort(), [
    'game_article',
    'game_article',
    'game_post',
  ])
})

void test('memory: finalsKeysOf maps sheet attempt numbers to the stored title:attempt keys', () => {
  const story = (dedupeKey: string, kind = 'club_finals'): MemoryStoryline =>
    ({ dedupeKey, kind, data: {} }) as unknown as MemoryStoryline
  const keys = finalsKeysOf(
    [story('club_finals:9:3'), story('club_finals:9:2'), story('gm:pin:3', 'gm')],
    new Set([3]),
  )
  assert.deepEqual([...keys], ['9:3'])
  assert.deepEqual([...finalsKeysOf([], new Set([3]))], [])
})
