/**
 * Memory dry run: what each writer would receive as its MEMORY block. Reads only: it writes no
 * event, no offer and no switch change, and it never calls a model.
 *
 *   DATABASE_URL=... DISCORD_INTERNAL_TOKEN=... WEB_INTERNAL_URL=http://localhost:3000 \
 *     pnpm --filter @eanhl/discord memory:dryrun -- --night 2026-11-28
 *     pnpm --filter @eanhl/discord memory:dryrun -- --match 3482 [--player ID] [--reporter ID]
 *     pnpm --filter @eanhl/discord memory:dryrun -- --week 2026-11-23
 *     ... [--facts sheet.json] [--force-on]
 *
 * The fact sheet comes from the web internal route, or from a saved sheet file (`--facts`: the
 * route's JSON answer). `--player` adds the three conversation writers (scrum, interview, reply)
 * for that player id. The loader is always asked as if the switch were ON; the report says what
 * the switch really is. `--force-on` only changes the words of that banner.
 */
import { readFileSync } from 'node:fs'
import { REPORTER_IDS, parseNewsFactsResponse } from '@eanhl/db/news'
import type { NewsFactsResponse, ReporterId } from '@eanhl/db/news'
import { finalsKeysOf, relationshipStoriesFor } from '../news/cycle.ts'
import { fetchNewsFacts } from '../news/web-client.ts'
import { pairKey } from '../press/memory.ts'
import { pressMemoryDeps } from '../press/memory-db.ts'
import { formatDryRun, heldBack, runDryRun, sheetIdsOf, type DryRunPlan } from './dryrun.ts'
import { EMPTY_ALREADY } from './format.ts'
import { loadMemoryForWriter } from './load.ts'

function arg(name: string): string | undefined {
  const i = process.argv.indexOf(name)
  return i === -1 ? undefined : process.argv[i + 1]
}
const flag = (name: string): boolean => process.argv.includes(name)
const intArg = (name: string): number | undefined => {
  const v = arg(name)
  if (v === undefined) return undefined
  const n = Number.parseInt(v, 10)
  return Number.isSafeInteger(n) ? n : undefined
}

const night = arg('--night')
const matchId = intArg('--match')
const week = arg('--week')
const factsFile = arg('--facts')
const playerId = intArg('--player')
const forceOn = flag('--force-on')
const reporterArg = arg('--reporter') ?? 'barlow'
const reporter = REPORTER_IDS.find((r) => r === reporterArg)

const kind: 'game' | 'night' | 'week' | null =
  matchId !== undefined
    ? 'game'
    : night !== undefined
      ? 'night'
      : week !== undefined
        ? 'week'
        : null
if (kind === null || reporter === undefined) {
  console.error(
    'usage: memory:dryrun (--night YYYY-MM-DD | --match N | --week YYYY-MM-DD) [--facts file.json] [--player ID] [--reporter ID] [--force-on]',
  )
  process.exit(2)
}
if ((process.env['DATABASE_URL'] ?? '') === '') {
  console.error('memory:dryrun: DATABASE_URL is not set (read only; never read from .env here).')
  process.exit(2)
}
const key = String(matchId ?? night ?? week)

async function sheet(): Promise<NewsFactsResponse> {
  if (factsFile !== undefined)
    return parseNewsFactsResponse(JSON.parse(readFileSync(factsFile, 'utf8')))
  const token = process.env['DISCORD_INTERNAL_TOKEN'] ?? ''
  const webBaseUrl = (process.env['WEB_INTERNAL_URL'] ?? '').replace(/\/+$/, '')
  if (token === '' || webBaseUrl === '') {
    console.error(
      'memory:dryrun: set WEB_INTERNAL_URL and DISCORD_INTERNAL_TOKEN, or pass --facts.',
    )
    process.exit(2)
  }
  return fetchNewsFacts({ webBaseUrl, token, kind: kind!, key })
}

const q = await import('@eanhl/db/queries')
const res = await sheet()
const now = new Date()
const base = pressMemoryDeps((m) => console.error(m))
// Read only: the switch is read for the banner; the loader is asked as if it were ON; offers are
// never recorded (the loader does not record; this guard makes a mistake loud).
const switchOn = await q.getMemoryToWriters().catch(() => false)

const finalsAttemptsOfSheet = new Set<number>()
if (res.facts.kind === 'game' || res.facts.kind === 'night') {
  try {
    const badges = await q.getClubFinalsBadges(res.facts.games.map((g) => g.matchId))
    for (const b of badges.values()) finalsAttemptsOfSheet.add(b.attempt)
  } catch {
    // no Club Finals tables: nothing is already given
  }
}
let pinned: { id: number } | null = null
try {
  pinned = await q.getPinnedStoryline()
} catch {
  pinned = null
}
const sheetIds = sheetIdsOf(res.facts)
const rels = await q
  .listRelationships({ now, playerIds: [...sheetIds] })
  .catch(() => [] as Awaited<ReturnType<typeof q.listRelationships>>)

const finalsKeys = new Set<string>() // filled from the storyline read below (shared, read after)
const already = (pairs: string[]): DryRunPlan['already'] => ({
  ...EMPTY_ALREADY,
  pinnedStorylineKey: pinned === null ? null : `gm:pin:${String(pinned.id)}`,
  relationshipPairs: new Set(pairs),
  clubFinalsAttempts: finalsKeys,
})
const relPairs = (rep: ReporterId): string[] =>
  relationshipStoriesFor(rels, res.facts, rep).flatMap((r) => {
    const p = res.facts.people.find((x) => x.name === r.player)
    return p === undefined ? [] : [pairKey(p.playerId, rep)]
  })

const plans: DryRunPlan[] = []
if (kind === 'game') {
  plans.push({
    writer: 'game_post',
    label: `match ${key} (several reporters)`,
    reporter: null,
    conversationPlayerId: null,
    already: already([]),
  })
  plans.push({
    writer: 'game_article',
    label: `match ${key}, ${reporter}`,
    reporter,
    conversationPlayerId: null,
    already: already(relPairs(reporter)),
  })
} else {
  plans.push({
    writer: kind,
    label: `${kind} ${key}, ${reporter}`,
    reporter,
    conversationPlayerId: null,
    already: already(relPairs(reporter)),
  })
}
if (playerId !== undefined) {
  for (const w of ['scrum', 'interview', 'reply'] as const) {
    plans.push({
      writer: w,
      label: `player ${String(playerId)}, ${reporter}`,
      reporter,
      conversationPlayerId: playerId,
      already: already([pairKey(playerId, reporter)]),
    })
  }
}

let stories: Awaited<ReturnType<typeof q.listMemoryStorylines>> = []
const runs = await runDryRun(plans, (plan) => {
  const deps = {
    ...base,
    getMemoryToWriters: () => Promise.resolve(true),
    recordStorylineOffers: () => Promise.reject(new Error('dry run: nothing is recorded')),
    // The sheet knows the attempt number, not the title: fill the stored keys from the same read.
    listMemoryStorylines: async (a: Parameters<typeof q.listMemoryStorylines>[0]) => {
      const s = await q.listMemoryStorylines(a)
      stories = s
      for (const k of finalsKeysOf(s, finalsAttemptsOfSheet)) finalsKeys.add(k)
      return s
    },
  }
  return loadMemoryForWriter(deps, {
    writer: plan.writer,
    now,
    reporter: plan.reporter,
    facts: res.facts,
    conversationPlayerId: plan.conversationPlayerId,
    forbiddenNames: res.forbiddenNames,
    already: plan.already,
  })
})

console.log(
  formatDryRun({
    target: `${kind} ${key}`,
    switchOn,
    forceOn,
    runs,
    held: heldBack(runs, stories, sheetIds),
    activeStorylines: stories.length,
  }),
)
process.exit(0)
