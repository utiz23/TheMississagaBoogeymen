import { loadNameAliases } from '../press/memory-db.ts'
import {
  claimNewsJob,
  countNightGames,
  getLatestGame,
  getNewsEnabled,
  getNightCallRow,
  getPinnedStoryline,
  insertNewsItem,
  lastFeature,
  listAdminNewsItems,
  listDiscordDeletions,
  listEndedNights,
  listGameJobCandidates,
  listUndeliveredNewsItems,
  markDiscordDeleted,
  markNewsItemFailed,
  markNewsItemPosted,
  markNewsItemSkipped,
  markNewsJob,
  monthNewsSpendUsd,
  nightCriticized,
  recentReporterPieces,
  nightPostsForPrompt,
  takesUsedSince,
  listGameArticleRetries,
  recordNewsUsage,
  reporterActivity,
  nightZeroCalled,
  insertStance,
  listDisabledReporters,
  refreshReporterOverrides,
  listDueNewsItems,
  claimDueNewsItem,
  nightHasActiveScrum,
  nightPressMaterial,
  listReactionTriggersWithoutJob,
  getReactionItem,
  listRelationships,
  getConfirmedBackground,
  addRelationshipPoints,
  getClubFinalsBadges,
  getClubMemberIds,
  getClaimSwitches,
  getMemoryToWriters,
  listMemoryStorylines,
  loadCardInputs,
  loadClubCardInputs,
  loadDisplayNames,
  loadPressLevels,
  recordStorylineOffers,
  storylineCoverage,
} from '@eanhl/db/queries'
import type { WriterFact } from '@eanhl/db/queries'
import { REPORTER_IDS, type ReporterId } from '@eanhl/db/news'
import {
  guardPlayersLoader,
  loadMemoryForWriter,
  noteMemoryOffers,
  type MemoryLoadDeps,
} from '../memory/load.ts'
import { finalsKeysOf, type NewsStore } from './cycle.ts'
import { nightCallMode } from '../config.ts'
import { createEndedNightsLister, createNightCall } from '../night-call.ts'
import { returnsFromDb } from '../memory/pass.ts'

/**
 * A reply is the second post of the same game job, so its target is among the
 * newest items. Only used when a failed reply is retried.
 */
const REPLY_LOOKUP_LIMIT = 50

const isReporter = (r: string): r is ReporterId => (REPORTER_IDS as readonly string[]).includes(r)

/** Bot memory (step 1): the loader's reads, all from the Task 8 queries. */
const memoryDeps: MemoryLoadDeps = {
  getMemoryToWriters,
  getClaimSwitches,
  loadCardInputs,
  loadClubCardInputs,
  listMemoryStorylines,
  storylineCoverage,
  recordStorylineOffers,
  // The GM-text name scan must know every member, so a storyline naming an out or absent one is blocked.
  loadGuardPlayers: guardPlayersLoader({
    getClubMemberIds,
    loadDisplayNames,
    loadPressLevels,
    loadNameAliases,
  }),
  log: (m) => console.log(`[news] ${m}`),
}

/**
 * The call check (task night-call-check): with `NIGHT_CALL_CHECK=on` the ended-nights list uses the
 * call rule, the same answer as the night card. Any other value: exactly the clock rule, nothing new
 * is read.
 */
const listEndedNightsWithCall = createEndedNightsLister({
  mode: nightCallMode(process.env),
  call: createNightCall({
    port: { readRow: getNightCallRow, latestGame: getLatestGame },
    log: (m) => console.log(`[news] ${m}`),
    compare: false,
  }),
  list: listEndedNights,
})

export const newsDbStore: NewsStore = {
  listDiscordDeletions,
  markDiscordDeleted,
  getNewsEnabled,
  monthNewsSpendUsd,
  listUndeliveredNewsItems,
  newsItemReporter: async (id) =>
    (await listAdminNewsItems(REPLY_LOOKUP_LIMIT)).find((i) => i.id === id)?.reporter ?? null,
  listGameJobCandidates,
  listEndedNights: listEndedNightsWithCall,
  countNightGames,
  claimNewsJob,
  markNewsJob,
  insertNewsItem,
  markNewsItemPosted,
  markNewsItemFailed,
  markNewsItemSkipped,
  reporterActivity: async (args) =>
    (await reporterActivity(args)).flatMap((a) =>
      isReporter(a.reporter)
        ? [
            {
              ...a,
              reporter: a.reporter,
              replyTo: a.replyTo !== null && isReporter(a.replyTo) ? a.replyTo : null,
            },
          ]
        : [],
    ),
  recentReporterPieces,
  nightPostsForPrompt: async (night, includeTest) =>
    (await nightPostsForPrompt(night, includeTest)).map((p) => ({
      reporter: p.reporter,
      text: p.text,
    })),
  takesUsedSince,
  listGameArticleRetries,
  recordNewsUsage,
  lastFeature,
  nightCriticized,
  nightZeroCalled,
  insertStance,
  listDisabledReporters,
  // Press Box L4: the reporter character overrides (migration 0087); a failed read keeps the last character.
  refreshCharacter: () => refreshReporterOverrides({ maxAgeMs: 0 }),
  listDueNewsItems,
  claimDueNewsItem,
  nightHasActiveScrum,
  nightPressMaterial,
  listReactionTriggersWithoutJob,
  getReactionItem,
  // T5, T9: reporter relationships (migration 0078); a missing table is caught by the caller.
  listRelationships: (args) => listRelationships({ now: args.now, playerIds: args.playerIds }),
  addRelationshipPoints,
  // Club Finals (CF2): CF1's stored state of games (migration 0083); a failure is caught by the caller.
  clubFinalsOf: (matchIds) => getClubFinalsBadges(matchIds),
  // A member back after a long absence (2026-12-06): the memory detector's returns; a failure is caught by the caller.
  returnsOf: returnsFromDb,
  // Press Box L3: the pinned storyline (migration 0085); a failure is caught by the caller.
  getPinnedStoryline,
  // Bot memory (step 1, migration 0091): a failure (or the switch OFF) means no memory; the loader never throws.
  loadMemory: async (args) => {
    const { finalsAttempts, ...already } = args.already
    // The sheet knows the attempt number, not the title: the loader reads every active storyline
    // once, and this set (shared by reference) is filled from that same read before it is used.
    const clubFinalsAttempts = new Set<string>()
    const deps: MemoryLoadDeps = {
      ...memoryDeps,
      listMemoryStorylines: async (a) => {
        const stories = await memoryDeps.listMemoryStorylines(a)
        for (const k of finalsKeysOf(stories, finalsAttempts)) clubFinalsAttempts.add(k)
        return stories
      },
    }
    return loadMemoryForWriter(deps, {
      writer: args.writer,
      now: args.now,
      reporter: args.reporter,
      facts: args.facts,
      conversationPlayerId: null,
      forbiddenNames: args.forbiddenNames,
      already: { ...already, clubFinalsAttempts },
    })
  },
  noteMemoryOffers: (args) =>
    noteMemoryOffers(memoryDeps, args.mem, args.writer, args.isTest, args.at),
  // Task background-b2: confirmed background facts (migration 0082); a failure is caught by the caller.
  listConfirmedBackground: async (playerIds) => {
    const out: { playerId: number; facts: WriterFact[] }[] = []
    for (const playerId of playerIds) {
      out.push({ playerId, facts: (await getConfirmedBackground({ playerId }, null)).own })
    }
    return out
  },
}
