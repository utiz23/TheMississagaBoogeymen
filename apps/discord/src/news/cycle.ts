import {
  GAME_ARTICLE_KINDS,
  REPORTERS,
  mulberry32,
  weightedPick,
  TAKE_REUSE_DAYS,
  dueTakes,
  eventPoints,
  matchesTaste,
  nightsOfWeek,
  planBuzz,
  REPORTER_IDS,
  takeCritics,
  type AlreadyGiven,
  type BuzzPlan,
  type GameArticleKind,
  type MemoryForWriter,
  type MemoryStoryline,
  type MemoryWriter,
  type NewsTake,
  type NewsFacts,
  type NewsFactsResponse,
  type FeatureKind,
  type NewsGameFacts,
  type ReporterId,
  type RelLevel,
  clubFinalsAttempt,
} from '@eanhl/db/news'
import type {
  RelationshipRow,
  NewNewsItem,
  NewNewsStance,
  NewNewsUsage,
  NewsItemRow,
  NewsJobKind,
  NewsMention,
  PinnedStoryline,
  PressNote,
  PressQuote,
  ReactionItem,
  ReactionTriggerToRun,
} from '@eanhl/db/queries'
// rules.ts imports only '@eanhl/db/news' (no discord.js), so the news container may use it.
import { PRESS_NIGHT_WAIT_MS, extrasBudgetLeft } from '../press/rules.ts'
import { memoryNames, memoryNumbers, memoryTrusted } from '../memory/format.ts'
import { pinnedForSheet } from './pinned.ts'
import { pressForSheet, quoteSpeaker } from './press-material.ts'
import { WebhookOutcomeUnknownError } from '../webhook.ts'
import {
  assignFeature,
  assignGameArticles,
  assignGamePosts,
  assignNightRecap,
  isAllowed,
  pairWeight,
  predictionToJudge,
  recentPairs,
  withRetired,
  type PostAssignment,
  type Activity,
  type ActivityKind,
} from './assign.ts'
import { NEWS_RULES_VERSION } from './rules-version.ts'
import { costUsd } from './cost.ts'
import {
  checkArticleFacts,
  checkFeatureFacts,
  checkGamePosts,
  type CheckResult,
} from './fact-check.ts'
import {
  articleSlug,
  buildArticlePayload,
  buildNewsPostPayload,
  payloadForItem,
  type NewsWebhookPayload,
} from './messages.ts'
import {
  ARTICLE_SCHEMA,
  FEATURE_SCHEMA,
  GAME_POSTS_SCHEMA,
  criticizedAsOnSheet,
  zeroCalledAsOnSheet,
  parseArticle,
  parseFeature,
  featureBody,
  parseGamePosts,
  GAME_ARTICLE_FEATURE_KIND,
  stancesToStore,
  type Article,
  type GamePost,
} from './outputs.ts'
import {
  OWN_RECENT_PIECES,
  buildArticleUserPrompt,
  buildFeatureUserPrompt,
  buildGameArticleUserPrompt,
  buildGameUserPrompt,
  buildReactionUserPrompt,
  buildSystemPrompt,
  reactionItemText,
  type DeskContext,
  type BackgroundLine,
  type RelationshipStory,
  relationshipSentence,
  type NightPost,
  type OwnPiece,
  type TrustedMaterial,
} from './prompts.ts'
import { classifyGame } from './situation.ts'
import {
  applyFinalsFloor,
  finalsNumbers,
  finalsTrusted,
  type ClubFinalsFacts,
} from '../club-finals.ts'
import {
  applyReturnFloor,
  returnNumbers,
  returnsOnSheet,
  returnTrusted,
  type ReturnFacts,
  type ReturnsOf,
} from '../return-moment.ts'
import {
  NewsRetryableError,
  NewsStopError,
  budgetLeft,
  checkGamePost,
  writeChecked,
  writePostsChecked,
  type ModelCall,
} from './writer.ts'

/** Games that ended within this window may still get posts. */
export const NEWS_GAME_WINDOW_MS = 86_400_000
/** At most this many games are written per pass, oldest first. */
export const NEWS_GAME_LIMIT = 5
/** Discord allows ~30 messages a minute per channel, by webhook or as a bot. */
export const NEWS_GAP_MS = 2100
/** Nights older than this are never written up (e.g. after a long outage). */
export const NIGHT_SINCE_MS = 3 * 86_400_000
/** After the API refuses the key, write nothing for this long (so attempts are not burned every pass). */
export const STOP_PAUSE_MS = 3_600_000
/** After the API is unavailable (rate limit, outage), write nothing for this long, so 3 tries span 30+ min. */
export const RETRYABLE_PAUSE_MS = 900_000
/** After a week's facts fetch fails, that week is not fetched again for this long (Mondays run every pass). */
export const WEEK_FETCH_PAUSE_MS = 900_000

/** At most this many fan follow-ups per pass (the press allows 2 a night). */
const REACTION_LIMIT = 5

const DELETE_LIMIT = 20
const UNDELIVERED_LIMIT = 10
const DUE_LIMIT = 20

/**
 * A big, huge or historic game's posts after the recap go to Discord this far
 * apart (C3b.4, spec §12.18-6), so a busy night does not flood the channel.
 */
export const NEWS_POST_SPACING_MS = 3 * 60_000

/** A waiting post later than this is dropped, not sent late (it stays on the site). */
export const HELD_POST_MAX_AGE_MS = 30 * 60_000
const ACTIVITY_MS = 14 * 86_400_000

type Kind = NewsJobKind

const SPACED_LEVELS: readonly BuzzPlan['level'][] = ['big', 'huge', 'historic']

/** What one news writer asks the memory loader. */
export interface MemoryAsk {
  writer: MemoryWriter
  now: Date
  /** The writing reporter (night, week, game article); null for a game's posts (several reporters). */
  reporter: ReporterId | null
  facts: NewsFacts
  /** The sheet response's own "Leave me out" names: a GM storyline naming one is blocked. */
  forbiddenNames: readonly string[]
  /**
   * What the writer's own prompt already says. The sheet carries no title id, so Club Finals
   * attempts come as plain attempt numbers; the store turns them into the stored `title:attempt` keys.
   */
  already: Omit<AlreadyGiven, 'clubFinalsAttempts'> & { finalsAttempts: ReadonlySet<number> }
}

/**
 * The stored `title:attempt` keys of the Club Finals storylines whose attempt number is one of
 * `attempts` (the sheet knows the attempt, not the title). Pure.
 */
export function finalsKeysOf(
  stories: readonly Pick<MemoryStoryline, 'kind' | 'dedupeKey' | 'data'>[],
  attempts: ReadonlySet<number>,
): Set<string> {
  const out = new Set<string>()
  for (const s of stories) {
    if (s.kind !== 'club_finals') continue
    const attempt = clubFinalsAttempt(s)
    const titleId = s.dedupeKey.split(':')[1]
    if (attempt !== null && titleId !== undefined && attempts.has(attempt)) {
      out.add(`${titleId}:${String(attempt)}`)
    }
  }
  return out
}

/** The numbers of two optional sets together, or null when both are empty or absent. */
function unionNumbers(
  a: ReadonlySet<number> | null,
  b: ReadonlySet<number> | null,
): ReadonlySet<number> | null {
  const all = new Set([...(a ?? []), ...(b ?? [])])
  return all.size === 0 ? null : all
}

/** The memory block's numbers together with the Club Finals numbers, or undefined when there are none. */
function extraNumbersOf(
  finals: ReadonlySet<number> | null,
  mem: MemoryForWriter | null,
): ReadonlySet<number> | undefined {
  const fromMemory = memoryNumbers(mem)
  if (finals === null && fromMemory.size === 0) return undefined
  return new Set([...(finals ?? []), ...fromMemory])
}

/** `{ extraNumbers }` for a check, or nothing (the check is then exactly what it was). */
function extraNumbersField(
  finals: ReadonlySet<number> | null,
  mem: MemoryForWriter | null,
): { extraNumbers?: ReadonlySet<number>; extraNames?: readonly string[] } {
  const n = extraNumbersOf(finals, mem)
  const names = memoryNames(mem)
  return {
    ...(n === undefined ? {} : { extraNumbers: n }),
    ...(names.length === 0 ? {} : { extraNames: names }),
  }
}

/** What a writer's prompt gives anyway, for the memory de-duplication. */
function alreadyGiven(parts: {
  facts: NewsFacts
  pinned?: PinnedStoryline | null
  rels?: readonly RelationshipStory[]
  finalsAttempts?: readonly number[]
  /** Players whose return the writer's prompt already tells (the memory must not repeat it). */
  returnPlayerIds?: readonly number[]
  gmNotes?: readonly PressNote[]
}): MemoryAsk['already'] {
  const idOf = new Map(parts.facts.people.map((p) => [p.name, p.playerId]))
  return {
    pinnedStorylineKey:
      parts.pinned === undefined || parts.pinned === null
        ? null
        : `gm:pin:${String(parts.pinned.id)}`,
    relationshipPairs: new Set(
      (parts.rels ?? []).flatMap((r) => {
        const id = idOf.get(r.player)
        return id === undefined ? [] : [`${String(id)}:${r.reporter}`]
      }),
    ),
    finalsAttempts: new Set(parts.finalsAttempts ?? []),
    returnPlayerIds: new Set(parts.returnPlayerIds ?? []),
    contractPlayerIds: new Set<number>(),
    gmNoteIds: new Set((parts.gmNotes ?? []).map((n) => n.id)),
  }
}

/** The news queries the cycle uses (packages/db/src/queries/news.ts), plus one lookup. */
export interface NewsStore {
  listDiscordDeletions(limit: number): Promise<NewsRemoval[]>
  markDiscordDeleted(id: number): Promise<void>
  getNewsEnabled(): Promise<boolean>
  monthNewsSpendUsd(now: Date): Promise<number>
  listUndeliveredNewsItems(limit: number): Promise<NewsItemRow[]>
  /** The reporter of item `id` (for a reply's "↪ to" prefix on a retry), or null when unknown. */
  newsItemReporter(id: number): Promise<ReporterId | null>
  listGameJobCandidates(args: { since: Date; limit: number }): Promise<number[]>
  /** Nights that are over: by the clock rule (`nightQuietMs`), or the night card's call rule while NIGHT_CALL_CHECK is `on`. */
  listEndedNights(args: { now: Date; since: Date }): Promise<string[]>
  countNightGames(nights: string[]): Promise<number>
  claimNewsJob(kind: Kind, key: string, isTest: boolean): Promise<number | null>
  markNewsJob(
    jobId: number,
    status: 'done' | 'failed' | 'skipped',
    error: string | null,
  ): Promise<void>
  insertNewsItem(item: NewNewsItem): Promise<number>
  markNewsItemPosted(
    id: number,
    messageId: string | null,
    via: 'webhook' | 'bot',
    channelId: string | null,
  ): Promise<void>
  markNewsItemFailed(id: number, error: string): Promise<void>
  markNewsItemSkipped(id: number, reason: string): Promise<void>
  /** Real items since `since`, each with what it was (recap, reaction, night, feature). */
  reporterActivity(args: { since: Date }): Promise<Activity>
  /** The reporter's last pieces, posts and articles, newest first (C3a.3). */
  recentReporterPieces(
    reporter: ReporterId,
    limit: number,
    includeTest: boolean,
  ): Promise<OwnPiece[]>
  /** The night's posts, oldest first (the night article's prompt, C3a.3). */
  nightPostsForPrompt(night: string, includeTest: boolean): Promise<NightPost[]>
  /** When each take was last voiced since `since` (C3a.6). */
  takesUsedSince(since: Date, includeTest: boolean): Promise<{ takeId: number; lastUsed: Date }[]>
  /** Failed big-game article jobs under the cap (C3a.8): `<matchId>:<kind>`. */
  listGameArticleRetries(args: { since: Date; limit: number }): Promise<string[]>
  recordNewsUsage(row: NewNewsUsage): Promise<void>
  /** The newest real, not deleted weekly feature, or null (rev 2, B5). */
  lastFeature(): Promise<LastFeature | null>
  /** Names the night's items criticised harshly so far (not deleted; test items only when asked). */
  nightCriticized(night: string, includeTest: boolean): Promise<string[]>
  /** Zero call-outs of the night and of the previous night with items (C3a). */
  nightZeroCalled(
    night: string,
    includeTest: boolean,
  ): Promise<{ tonight: string[]; previous: string[] }>
  /** Stores a stance on a thread (C3a.4); the item that took it. */
  insertStance(stance: NewNewsStance): Promise<number>
  /** Items whose `send_after` has come, oldest first (C3b.4). */
  listDueNewsItems(now: Date, limit: number): Promise<NewsItemRow[]>
  /** Takes a waiting item for sending (clears `send_after`); false when another pass took it. */
  claimDueNewsItem(id: number): Promise<boolean>
  /** The reporters switched off on /admin/news (C3b.3); a reporter without a row is on. */
  listDisabledReporters(): Promise<ReporterId[]>
  /**
   * Press Box L4: reads the reporter character overrides into the process (never throws; a failed
   * read keeps the last character). Optional: a store without it writes with the code characters.
   */
  refreshCharacter?(): Promise<boolean>
  /** A scrum of the night is live (someone is being asked, or was just pinged): the recap waits. */
  nightHasActiveScrum(night: string, includeTest: boolean): Promise<boolean>
  /** The night's usable and joke scrum answers and its active GM notes, oldest first. */
  nightPressMaterial(
    night: string,
    includeTest: boolean,
  ): Promise<{ quotes: PressQuote[]; gmNotes: PressNote[] }>
  /** Fan-reaction triggers with no job, or a failed one under the cap; test ones only when asked. */
  listReactionTriggersWithoutJob(
    includeTest: boolean,
    limit: number,
  ): Promise<ReactionTriggerToRun[]>
  /** A not deleted item as its fan follow-up needs it, or null. */
  getReactionItem(id: number): Promise<ReactionItem | null>
  /**
   * T5, T9: the relationships of these players off neutral now. Optional: a store without it (or
   * a database that has no relationship table yet) means no storylines.
   */
  listRelationships?(args: { now: Date; playerIds: readonly number[] }): Promise<RelationshipRow[]>
  /**
   * Task background-b2: the CONFIRMED background facts (own facts only) of these players. Optional:
   * a store without it (or a database with no background table yet) means no background. Never a
   * proposed or rejected fact; nothing for a "Leave me out" player.
   */
  listConfirmedBackground?(
    playerIds: readonly number[],
  ): Promise<{ playerId: number; facts: { part: string; text: string }[] }[]>
  /**
   * Club Finals (CF2): CF1's stored state of these games (by match id). Optional: a store without it
   * (or a database with no Club Finals table yet) means no Club Finals facts and no extra weight.
   */
  clubFinalsOf?(matchIds: readonly number[]): Promise<Map<number, ClubFinalsFacts>>
  /**
   * A member's return after a long absence (operator, 2026-12-06): the memory detector's returns of
   * these games (by match id). Optional: a store without it means no return facts and no extra weight.
   */
  returnsOf?: ReturnsOf
  /**
   * Press Box L3: the storyline the GM pinned (never a closed or unpinned one), or null. Optional: a
   * store without it (or a database with no storyline table yet) means no suggested angle.
   */
  getPinnedStoryline?(): Promise<PinnedStoryline | null>
  /**
   * Bot memory (step 1): what the desk remembers for this writer, or null (master switch OFF, a
   * failed read, nothing to say). Optional: a store without it means no memory, and the writer works
   * exactly as before. `already` names what the writer's own prompt gives anyway (de-duplication).
   */
  loadMemory?(args: MemoryAsk): Promise<MemoryForWriter | null>
  /** Bot memory: records which storylines a writer was offered (the freshness penalty reads it). */
  noteMemoryOffers?(args: {
    mem: MemoryForWriter
    writer: MemoryWriter
    isTest: boolean
    at: Date
  }): Promise<void>
  /**
   * T9: adds signed relationship points (a big night in a reporter's taste). Optional like the read;
   * a failure is logged and never stops the recap.
   */
  addRelationshipPoints?(args: {
    playerId: number
    reporter: ReporterId
    points: number
    at: Date
  }): Promise<void>
}

/** One stored item on its way to Discord. */
export interface NewsOutgoing {
  itemId: number
  reporter: ReporterId
  payload: NewsWebhookPayload
  /** A game's first post: as a bot it carries the "Talk to the press" button. */
  isGameRecap: boolean
}

/** Where a sent item went: stored on the item, so its delete goes the same way. */
export interface NewsSent {
  messageId: string | null
  via: 'webhook' | 'bot'
  /** The bot's channel; null for a webhook message. */
  channelId: string | null
}

/** A deleted item's Discord message (`listDiscordDeletions`). */
export interface NewsRemoval {
  /** The deleted item (for the log line). */
  id: number
  messageId: string
  via: 'webhook' | 'bot'
  channelId: string | null
  reporter: ReporterId
}

export interface NewsDeps {
  store: NewsStore
  /** The fact sheet from the web app's internal route. Any error (404 included) ⇒ retry next pass. */
  fetchFacts(kind: 'game' | 'night' | 'week', key: string): Promise<NewsFactsResponse>
  /** The Claude call (Task 5's `anthropicModelCall`). */
  writer: ModelCall
  /**
   * Post one item: by webhook, or as the reporter's bot when PRESS_MODE=live.
   * WebhookOutcomeUnknownError = the message may exist; the item is never sent again.
   */
  send(msg: NewsOutgoing): Promise<NewsSent>
  /** Delete one message the way it was sent (`via`). Resolving marks it deleted. */
  remove(d: NewsRemoval): Promise<void>
  writeDryRun(key: string, payload: NewsWebhookPayload): Promise<void>
  pause(ms: number): Promise<void>
  log(message: string): void
  now(): Date
}

/** In-memory state that lives as long as the process (one per service). */
export interface NewsCycleState {
  /** UTC 'YYYY-MM' whose money-limit stop was already logged. */
  budgetLoggedMonth: string | null
  /** Epoch ms: no writing before this (set when the API refuses the key or is unavailable). */
  pausedUntil: number
  /** Items written in test mode: reporterActivity counts real items only. */
  testActivity: Activity
  /** Week keys whose job is done, skipped, capped or in flight: not fetched again by this process. */
  settledWeeks: Set<string>
  /** Week key -> epoch ms: after a failed facts fetch, that week is not fetched again before this. */
  weekFetchPausedUntil: Map<string, number>
  /** The last feature written in test mode: lastFeature reads real items only. */
  testLastFeature: LastFeature | null
  /** True after "every reporter is switched off" was logged; reset when one is switched on. */
  allOffLogged: boolean
  /**
   * Night -> epoch ms when its recap first waited for an open scrum. In memory
   * only: a restart starts the 30-minute wait again.
   */
  nightWaitSince: Map<string, number>
}

export interface LastFeature {
  kind: FeatureKind
  prediction: string | null
  weekStart: string | null
}

export function createNewsCycleState(): NewsCycleState {
  return {
    budgetLoggedMonth: null,
    pausedUntil: 0,
    testActivity: [],
    settledWeeks: new Set(),
    weekFetchPausedUntil: new Map(),
    testLastFeature: null,
    allOffLogged: false,
    nightWaitSince: new Map(),
  }
}

export interface NewsCycleOptions {
  dryRun: boolean
  siteUrl: string
  monthlyLimitUsd: number
  state: NewsCycleState
}

export interface NewsSummary {
  deleted: number
  posted: number
  failed: number
  dryRun: number
  jobsDone: number
  jobsFailed: number
  jobsSkipped: number
}

const message = (err: unknown) => (err instanceof Error ? err.message : String(err))
/** Discord's rate limit: stop sending this pass instead of sending into it. */
const rateLimited = (err: unknown) => /HTTP 429\b/.test(message(err))

/**
 * The writers' system prompt: the rules, then each reporter's character (the code definition with the
 * admin's overrides on top, Press Box L4), then the locked rules. Built per call so an edit made on
 * the Reporters page reaches the next piece; the text is identical until an edit is saved.
 */
const systemPrompt = (): string => buildSystemPrompt(Object.values(REPORTERS))

/** The review's view of the press material: the notes as lines, the answers by player. */
function trustedOf(press: {
  quotes: readonly PressQuote[]
  gmNotes: readonly PressNote[]
}): TrustedMaterial {
  return {
    gmNotes: press.gmNotes.map((n) =>
      n.playerName === null ? n.note : `About ${n.playerName}: ${n.note}`,
    ),
    answers: press.quotes.map((q) => ({
      player: quoteSpeaker(q),
      question: q.question,
      answer: q.answer,
      usability: q.usability,
      reporter: q.reporter,
    })),
  }
}

/**
 * T5, T9: the relationships the recap or the column may use as a storyline: the writing reporter's
 * feuds ("feud" and "open war") and favour ("fan" and "glazing") with players on the sheet. A "Go easy"
 * player never gets the feud side (nothing about a feud is used for them) but may be a fan or glazed;
 * "Leave me out" players are never on the sheet. The simmering and warm levels are tone in questions
 * only, never a storyline. At most 2.
 */
export function relationshipStoriesFor(
  rows: readonly RelationshipRow[],
  facts: NewsFacts,
  reporter: ReporterId,
): RelationshipStory[] {
  const people = new Map(facts.people.map((p) => [p.playerId, p]))
  const storyLevel = (level: RelLevel): RelationshipStory['level'] | null =>
    level === 'feud' || level === 'war' || level === 'fan' || level === 'glazing' ? level : null
  return rows
    .filter((r) => r.reporter === reporter && people.has(r.playerId))
    .flatMap((r) => {
      const person = people.get(r.playerId)!
      const level = storyLevel(r.level)
      if (level === null) return []
      if ((level === 'feud' || level === 'war') && person.pressLevel !== 'full') return []
      return [{ reporter, player: person.name, level }]
    })
    .slice(0, 2)
}

/** The review's view of a relationship storyline: the reporter's own view, not a fact about the player. */
function relationshipTrusted(rels: readonly RelationshipStory[]): TrustedMaterial['gmNotes'] {
  return rels.map(
    (f) =>
      `About ${f.player}: ${relationshipSentence(f)} (${REPORTERS[f.reporter].name}'s own view; the text may say so as that view, in one short line, with no detail of what was said and no new or bigger number)`,
  )
}

/** The review's view of a confirmed background line: an admin-approved fact, never a player's words. */
function backgroundTrusted(lines: readonly BackgroundLine[]): TrustedMaterial['gmNotes'] {
  return lines.map(
    (l) =>
      `About ${l.player}: ${l.text} (confirmed club background; the text may state it in its own words as hockey context, never as a quote or as the player's words)`,
  )
}

/** At most this many background lines per player and in all go to one night recap. */
export const BACKGROUND_PER_PLAYER = 2
export const BACKGROUND_PER_RECAP = 10

/**
 * The confirmed background for a night sheet: only players on the sheet, never a line with a digit
 * (the recap's number check would refuse it), a few per player, a few in all. Pure.
 */
export function backgroundForSheet(
  rows: readonly { playerId: number; facts: readonly { part: string; text: string }[] }[],
  facts: NewsFacts,
): BackgroundLine[] {
  const names = new Map(facts.people.map((p) => [p.playerId, p.name]))
  const out: BackgroundLine[] = []
  for (const r of rows) {
    const name = names.get(r.playerId)
    if (name === undefined) continue
    let n = 0
    for (const f of r.facts) {
      if (n >= BACKGROUND_PER_PLAYER || out.length >= BACKGROUND_PER_RECAP) break
      if (/\d/.test(f.text)) continue
      out.push({ player: name, text: f.text })
      n++
    }
  }
  return out
}

/** The recap's trusted material for the review: the press material, the relationship storylines and the confirmed background. */
function trustedWithRelationships(
  press: { quotes: readonly PressQuote[]; gmNotes: readonly PressNote[] } | undefined,
  rels: readonly RelationshipStory[],
  background: readonly BackgroundLine[] = [],
  finals: readonly string[] = [],
): TrustedMaterial | undefined {
  if (press === undefined && rels.length === 0 && background.length === 0 && finals.length === 0) {
    return undefined
  }
  const base: TrustedMaterial =
    press === undefined ? { gmNotes: [], answers: [] } : trustedOf(press)
  return rels.length === 0 && background.length === 0 && finals.length === 0
    ? base
    : {
        gmNotes: [
          ...base.gmNotes,
          ...relationshipTrusted(rels),
          ...backgroundTrusted(background),
          ...finals,
        ],
        answers: base.answers,
      }
}

/**
 * T9: the players of a night sheet who had a big night in a reporter's taste, per reporter: one hit
 * per player and reporter however many games of the night match. Only people on the sheet (members,
 * "Go easy" included: a hit is favour, never a feud). Pure; the caller writes the points.
 */
export function tasteHitsFor(
  facts: NewsFacts,
  reporters: readonly ReporterId[],
): { playerId: number; reporter: ReporterId }[] {
  const people = new Set(facts.people.map((p) => p.playerId))
  const out: { playerId: number; reporter: ReporterId }[] = []
  for (const reporter of reporters) {
    const hit = new Set<number>()
    for (const g of facts.games) {
      for (const line of g.players) {
        if (!people.has(line.playerId) || hit.has(line.playerId)) continue
        if (matchesTaste(reporter, line)) {
          hit.add(line.playerId)
          out.push({ playerId: line.playerId, reporter })
        }
      }
    }
  }
  return out
}

/** The people an item names, as stored: sheet names only, one entry per player. */
function mentionsOf(names: string[], facts: NewsFacts): NewsMention[] {
  const out: NewsMention[] = []
  for (const n of names) {
    const p = facts.people.find((x) => x.name === n)
    if (p && !out.some((m) => m.playerId === p.playerId)) {
      out.push({ name: p.name, playerId: p.playerId })
    }
  }
  return out
}

const EDMONTON = new Intl.DateTimeFormat('en-US', {
  timeZone: 'America/Edmonton',
  weekday: 'short',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  hourCycle: 'h23',
})

/** Wall clock in America/Edmonton: the date, the weekday and the hour. */
function edmontonClock(now: Date): { day: string; weekday: string; hour: number } {
  const p: Record<string, string> = {}
  for (const part of EDMONTON.formatToParts(now)) p[part.type] = part.value
  return {
    day: `${p['year']!}-${p['month']!}-${p['day']!}`,
    weekday: p['weekday']!,
    hour: Number(p['hour']),
  }
}

function addDays(day: string, n: number): string {
  const [y, m, d] = day.split('-').map(Number)
  return new Date(Date.UTC(y!, m! - 1, d! + n)).toISOString().slice(0, 10)
}

type Step = 'go' | 'end'

/**
 * One pass of the news desk, in this order:
 *  1. Discord deletions of deleted items (always, also when off or out of money).
 *  2. The on/off switch.  3. The money limit (logged once a month).
 *  4. Retry of undelivered items.  5. Game posts.  6. Night articles.
 *  6b. Fan follow-ups (below 80% of the money limit).  7. The week piece.
 * Rules (as in cycle-unlocks.ts): fetch the facts first, then claim the job, then
 * write; a claimed job is never claimed again unless it is marked failed (3 tries).
 * A send that may have reached Discord is never re-sent. HTTP 429 stops sending
 * for this pass. NewsStopError (the key is refused) ends the pass and pauses
 * writing for an hour; NewsRetryableError (API down) ends the pass's writing and
 * pauses writing for 15 minutes. Deletions and undelivered sends run during a pause.
 */
export async function runNewsCycle(deps: NewsDeps, opts: NewsCycleOptions): Promise<NewsSummary> {
  const { store, log } = deps
  const state = opts.state
  const summary: NewsSummary = {
    deleted: 0,
    posted: 0,
    failed: 0,
    dryRun: 0,
    jobsDone: 0,
    jobsFailed: 0,
    jobsSkipped: 0,
  }
  let discordUsed = false
  let sendingStopped = false
  /** The reporters switched off (C3b.3); read once per pass, before any writing. */
  let disabled: ReporterId[] = []

  /** Keep NEWS_GAP_MS between any two Discord calls of this pass. */
  async function gap(): Promise<void> {
    if (discordUsed) await deps.pause(NEWS_GAP_MS)
    discordUsed = true
  }

  async function moneyLeft(): Promise<boolean> {
    const now = deps.now()
    const spent = await store.monthNewsSpendUsd(now)
    if (budgetLeft(spent, opts.monthlyLimitUsd)) return true
    const month = now.toISOString().slice(0, 7)
    if (state.budgetLoggedMonth !== month) {
      state.budgetLoggedMonth = month
      log(
        `monthly money limit reached (${spent.toFixed(2)} of ${opts.monthlyLimitUsd.toFixed(2)} USD) — writing nothing new until next month`,
      )
    }
    return false
  }

  async function loadActivity(now: Date): Promise<Activity> {
    const since = new Date(now.getTime() - ACTIVITY_MS)
    state.testActivity = state.testActivity.filter((a) => a.createdAt >= since)
    const rows = await store.reporterActivity({ since })
    return opts.dryRun ? [...rows, ...state.testActivity] : rows
  }

  function noteWritten(
    reporter: ReporterId,
    night: string | null,
    kind: ActivityKind,
    replyTo: ReporterId | null = null,
  ): void {
    if (opts.dryRun) {
      state.testActivity.push({ reporter, night, createdAt: deps.now(), kind, replyTo })
    }
  }

  async function failJob(jobId: number, tag: string, reason: string): Promise<void> {
    await store.markNewsJob(jobId, 'failed', reason)
    summary.jobsFailed++
    log(`${tag}: not written (${reason})`)
  }

  async function markItemFailed(id: number, tag: string, error: string): Promise<void> {
    try {
      await store.markNewsItemFailed(id, error)
    } catch (err: unknown) {
      log(`${tag}: could not record the failure — left pending (${message(err)})`)
    }
  }

  /**
   * Send one stored item (or write its file in a dry run) and record the outcome.
   * `retry`: the item came from the undelivered list (status failed). An unknown
   * outcome then marks it skipped, or the list would send it again next pass.
   */
  async function deliver(msg: NewsOutgoing, tag: string, retry = false): Promise<void> {
    const { itemId: id, payload } = msg
    if (opts.dryRun) {
      try {
        await deps.writeDryRun(`news-${String(id)}`, payload)
        await store.markNewsItemSkipped(id, 'dry run')
        summary.dryRun++
      } catch (err: unknown) {
        log(`${tag}: dry-run file not written (${message(err)})`)
      }
      return
    }
    if (sendingStopped) {
      // Never tried; failed status puts it on the retry list for the next pass.
      await markItemFailed(id, tag, 'not sent: Discord rate limit')
      return
    }
    await gap()
    let sent: NewsSent
    try {
      sent = await deps.send(msg)
    } catch (err: unknown) {
      summary.failed++
      if (err instanceof WebhookOutcomeUnknownError) {
        log(`${tag}: ${err.message} — not retried; check the channel`)
        if (retry) {
          try {
            await store.markNewsItemSkipped(id, 'outcome unknown — check the channel')
          } catch (markErr: unknown) {
            log(`${tag}: could not mark it skipped (${message(markErr)})`)
          }
        }
      } else {
        log(`${tag}: send failed (${message(err)})`)
        await markItemFailed(id, tag, message(err))
      }
      if (rateLimited(err)) {
        sendingStopped = true
        log('Discord rate limit — news sending stopped until the next pass')
      }
      return
    }
    summary.posted++
    try {
      await store.markNewsItemPosted(id, sent.messageId, sent.via, sent.channelId)
    } catch (err: unknown) {
      log(`${tag}: posted but not recorded — left pending, not retried (${message(err)})`)
    }
  }

  /**
   * Write with the checked writer; usage is recorded per call against the job.
   * Returns the output, or 'failed' (job marked failed), or 'end' (pass over).
   */
  async function write<T>(
    jobId: number,
    tag: string,
    args: {
      user: string
      schema: object
      parse: (v: unknown) => T
      check: (out: T) => CheckResult
      textForReview: (out: T) => string
      criticizedForReview: (out: T) => string[]
      /** The takes the piece was offered (shown to the review, C3a.10). */
      takesForReview?: readonly NewsTake[]
      /** The night recap's GM notes and scrum answers (shown to the review). */
      trusted?: TrustedMaterial
      facts: NewsFacts
    },
  ): Promise<{ out: T } | 'failed' | 'end'> {
    try {
      const r = await writeChecked({
        call: deps.writer,
        system: systemPrompt(),
        ...args,
        record: (purpose, model, usage) =>
          store.recordNewsUsage({
            jobId,
            purpose,
            model,
            inputTokens: usage.input_tokens,
            outputTokens: usage.output_tokens,
            cacheReadTokens: usage.cache_read_input_tokens ?? 0,
            cacheWriteTokens: usage.cache_creation_input_tokens ?? 0,
            costUsd: costUsd(model, usage),
          }),
      })
      if (r.ok) return { out: r.out }
      await failJob(jobId, tag, r.reason)
      return 'failed'
    } catch (err: unknown) {
      await failJob(jobId, tag, message(err))
      if (err instanceof NewsStopError) {
        state.pausedUntil = deps.now().getTime() + STOP_PAUSE_MS
        log('the Claude API refused the key — writing paused for 1 hour; check ANTHROPIC_API_KEY')
        return 'end'
      }
      if (err instanceof NewsRetryableError) {
        state.pausedUntil = deps.now().getTime() + RETRYABLE_PAUSE_MS
        log('the Claude API is unavailable — writing paused for 15 minutes')
        return 'end'
      }
      return 'failed'
    }
  }

  /**
   * A game's posts (task 2026-12-24 rewrite one post): as `write`, but a post at fault is written
   * again alone (`writePostsChecked`). Returns the posts, or 'failed' (job marked failed), or 'end'.
   */
  async function writePosts(
    jobId: number,
    tag: string,
    args: Omit<Parameters<typeof writePostsChecked<GamePost>>[0], 'call' | 'system' | 'record'>,
  ): Promise<{ out: { posts: GamePost[] } } | 'failed' | 'end'> {
    try {
      const r = await writePostsChecked<GamePost>({
        call: deps.writer,
        system: systemPrompt(),
        ...args,
        record: (purpose, model, usage) =>
          store.recordNewsUsage({
            jobId,
            purpose,
            model,
            inputTokens: usage.input_tokens,
            outputTokens: usage.output_tokens,
            cacheReadTokens: usage.cache_read_input_tokens ?? 0,
            cacheWriteTokens: usage.cache_creation_input_tokens ?? 0,
            costUsd: costUsd(model, usage),
          }),
      })
      if (r.ok) return { out: r.out }
      await failJob(jobId, tag, r.reason)
      return 'failed'
    } catch (err: unknown) {
      await failJob(jobId, tag, message(err))
      if (err instanceof NewsStopError) {
        state.pausedUntil = deps.now().getTime() + STOP_PAUSE_MS
        log('the Claude API refused the key — writing paused for 1 hour; check ANTHROPIC_API_KEY')
        return 'end'
      }
      if (err instanceof NewsRetryableError) {
        state.pausedUntil = deps.now().getTime() + RETRYABLE_PAUSE_MS
        log('the Claude API is unavailable — writing paused for 15 minutes')
        return 'end'
      }
      return 'failed'
    }
  }

  // ── 1. Deletions ──────────────────────────────────────────────────────────
  for (const d of await store.listDiscordDeletions(DELETE_LIMIT)) {
    const tag = `news item ${String(d.id)}`
    await gap()
    try {
      await deps.remove(d)
    } catch (err: unknown) {
      log(`${tag}: Discord delete failed, will retry (${message(err)})`)
      if (rateLimited(err)) {
        log('Discord rate limit — pass stopped until the next cycle')
        return summary
      }
      continue
    }
    try {
      await store.markDiscordDeleted(d.id)
      summary.deleted++
    } catch (err: unknown) {
      log(`${tag}: Discord message deleted but not recorded (${message(err)})`)
    }
  }

  // ── 2. Switch, 3. money ───────────────────────────────────────────────────
  if (!(await store.getNewsEnabled())) return summary

  // ── Posts whose send time has come (C3b.4). Written already, so the money limit
  // does not hold them back. Each is taken before it is sent and never sent twice; an
  // unknown send outcome is marked skipped like on the retry path. A held post that is
  // more than 30 minutes late is dropped (it stays on the site, never goes to Discord);
  // a correction is never dropped. In a dry run a due correction is written to a file
  // and marked skipped like every other item. ──
  {
    const at = deps.now()
    for (const item of await store.listDueNewsItems(at, DUE_LIMIT)) {
      if (sendingStopped) break
      const tag = `news item ${String(item.id)}`
      if (
        !item.isCorrection &&
        item.sendAfter !== null &&
        at.getTime() - item.sendAfter.getTime() > HELD_POST_MAX_AGE_MS
      ) {
        await store.markNewsItemSkipped(item.id, 'held too long: not sent')
        log(`${tag}: held more than 30 minutes — not sent to Discord`)
        continue
      }
      if (!(await store.claimDueNewsItem(item.id))) continue
      await deliver(await outgoingFor(item), tag, true)
    }
    if (sendingStopped) return summary
  }

  if (!(await moneyLeft())) return summary

  // ── 4. Undelivered items (live only: nothing is ever sent in test mode) ────
  if (!opts.dryRun) {
    for (const item of await store.listUndeliveredNewsItems(UNDELIVERED_LIMIT)) {
      if (sendingStopped) break
      const tag = `news item ${String(item.id)}`
      await deliver(await outgoingFor(item), tag, true)
    }
    if (sendingStopped) return summary
  }

  if (deps.now().getTime() < state.pausedUntil) return summary

  // Press Box L4: the characters the writers read this pass (every item records the version).
  try {
    await store.refreshCharacter?.()
  } catch (err: unknown) {
    log(`the reporter characters could not be read — the last ones are used (${message(err)})`)
  }

  // The per-reporter switch (C3b.3). A read error stops the writing: a benched reporter
  // must never write because the switch could not be read.
  try {
    // Retired reporters (June Halberd, 12-11) count as off even without a switch row.
    disabled = withRetired(await store.listDisabledReporters())
  } catch (err: unknown) {
    log(`the reporter switches could not be read — nothing written this pass (${message(err)})`)
    return summary
  }
  if (REPORTER_IDS.every((r) => disabled.includes(r))) {
    if (!state.allOffLogged) {
      state.allOffLogged = true
      log('every reporter is switched off — writing nothing new')
    }
    return summary
  }
  state.allOffLogged = false

  if ((await gamePass()) === 'end') return summary
  if ((await nightPass()) === 'end') return summary
  if ((await reactionPass()) === 'end') return summary
  await weekPass()
  return summary

  async function outgoingFor(item: NewsItemRow): Promise<NewsOutgoing> {
    return {
      itemId: item.id,
      reporter: item.reporter,
      payload: await payloadForStored(item),
      isGameRecap: item.isGameRecap,
    }
  }

  async function payloadForStored(item: NewsItemRow): Promise<NewsWebhookPayload> {
    let replyToName: string | null = null
    if (item.kind !== 'article' && item.replyTo !== null) {
      const to = await store.newsItemReporter(item.replyTo)
      if (to === null)
        log(`news item ${String(item.id)}: reply target not found, sent without prefix`)
      else replyToName = REPORTERS[to].name
    }
    return payloadForItem(item, opts.siteUrl, replyToName)
  }

  // ── 5. Game posts ─────────────────────────────────────────────────────────
  async function gamePass(): Promise<Step> {
    const now = deps.now()
    const since = new Date(now.getTime() - NEWS_GAME_WINDOW_MS)
    const ids = await store.listGameJobCandidates({ since, limit: NEWS_GAME_LIMIT })
    for (const matchId of ids) {
      if (!(await moneyLeft())) return 'end'
      const key = String(matchId)
      const tag = `game ${key}`
      let res: NewsFactsResponse
      try {
        res = await deps.fetchFacts('game', key)
      } catch (err: unknown) {
        log(`${tag}: facts unavailable, will retry (${message(err)})`)
        continue
      }
      const jobId = await store.claimNewsJob('game', key, opts.dryRun)
      if (jobId === null) continue
      const game = res.facts.games.find((g) => g.matchId === matchId)
      if (res.facts.kind !== 'game' || game === undefined) {
        try {
          await store.markNewsJob(jobId, 'skipped', 'the fact sheet has no such game')
          summary.jobsSkipped++
        } catch (err: unknown) {
          await failJob(jobId, tag, `could not mark skipped: ${message(err)}`)
        }
        continue
      }
      const finals = await finalsOfGame(game.matchId, tag)
      const returns = await returnsOfGame(game, tag)
      const plan = applyReturnFloor(
        applyFinalsFloor(planBuzz(game, res.facts), game, finals),
        game,
        returns,
      )
      // A Discord rate limit during the send ends the pass but must not cost the game its
      // articles (their jobs are only created here): write them, then stop (I2).
      if (
        (await writeGame(jobId, tag, res, game, plan, finals, returns)) === 'end' &&
        !sendingStopped
      ) {
        return 'end'
      }
      if ((await gameArticles(res, game, plan, plan.articles, finals, returns)) === 'end') {
        return 'end'
      }
      if (sendingStopped) return 'end'
    }
    // Big-game articles whose job failed earlier (C3a.8): written again under the cap.
    for (const jobKey of await store.listGameArticleRetries({ since, limit: NEWS_GAME_LIMIT })) {
      const [matchKey, kind] = jobKey.split(':')
      if (!(GAME_ARTICLE_KINDS as readonly string[]).includes(kind ?? '')) continue
      if (!(await moneyLeft())) return 'end'
      let res: NewsFactsResponse
      try {
        res = await deps.fetchFacts('game', matchKey!)
      } catch (err: unknown) {
        log(`game ${matchKey!}: facts unavailable, will retry (${message(err)})`)
        continue
      }
      const game = res.facts.games.find((g) => String(g.matchId) === matchKey)
      if (game === undefined) continue
      const finals = await finalsOfGame(game.matchId, `game ${matchKey!}`)
      const returns = await returnsOfGame(game, `game ${matchKey!}`)
      const plan = applyReturnFloor(
        applyFinalsFloor(planBuzz(game, res.facts), game, finals),
        game,
        returns,
      )
      if (
        (await gameArticles(res, game, plan, [kind as GameArticleKind], finals, returns)) === 'end'
      ) {
        return 'end'
      }
    }
    return 'go'
  }

  /**
   * Club Finals (CF2): CF1's stored state of one game, or null (not a Club Finals game, no support
   * in the store, or a read error: Club Finals is flavour and weight, so the game is written
   * without it and the failure is logged).
   */
  async function finalsOfGame(matchId: number, tag: string): Promise<ClubFinalsFacts | null> {
    return (await finalsOfGames([matchId], tag)).get(matchId) ?? null
  }

  /**
   * A member's return after a long absence: the counted facts for the players on this game's sheet. Flavour
   * and weight: a read error is logged and the game is written without it.
   */
  async function returnsOfGame(game: NewsGameFacts, tag: string): Promise<ReturnFacts[]> {
    return (await returnsOfGames([game], tag)).get(game.matchId) ?? []
  }

  async function returnsOfGames(
    games: readonly NewsGameFacts[],
    tag: string,
  ): Promise<Map<number, ReturnFacts[]>> {
    const out = new Map<number, ReturnFacts[]>()
    if (store.returnsOf === undefined || games.length === 0) return out
    try {
      const found = await store.returnsOf(games.map((g) => g.matchId))
      for (const g of games) {
        const r = returnsOnSheet(found.get(g.matchId) ?? [], g)
        if (r.length > 0) out.set(g.matchId, r)
      }
    } catch (err: unknown) {
      log(`${tag}: return state not read, none used (${message(err)})`)
    }
    return out
  }

  async function finalsOfGames(
    matchIds: readonly number[],
    tag: string,
  ): Promise<Map<number, ClubFinalsFacts>> {
    if (store.clubFinalsOf === undefined || matchIds.length === 0) return new Map()
    try {
      return await store.clubFinalsOf(matchIds)
    } catch (err: unknown) {
      log(`${tag}: Club Finals state not read, none used (${message(err)})`)
      return new Map()
    }
  }

  /**
   * Press Box L3: the pinned storyline as a suggested angle for this sheet, or null. It is flavour:
   * when it cannot be read the piece is written without it and the failure is logged.
   */
  async function pinnedFor(res: NewsFactsResponse, tag: string): Promise<PinnedStoryline | null> {
    if (store.getPinnedStoryline === undefined) return null
    try {
      return pinnedForSheet(await store.getPinnedStoryline(), res.forbiddenNames)
    } catch (err: unknown) {
      log(`${tag}: pinned storyline not read, none used (${message(err)})`)
      return null
    }
  }

  /**
   * Bot memory (step 1): what the desk remembers for this writer, or null. Read once per job. It is
   * flavour: with the master switch OFF, a store without the read, or a failed read, the piece is
   * written exactly as before (a failure is logged).
   */
  async function memoryFor(
    res: NewsFactsResponse,
    writer: MemoryWriter,
    reporter: ReporterId | null,
    already: MemoryAsk['already'],
    tag: string,
  ): Promise<MemoryForWriter | null> {
    if (store.loadMemory === undefined) return null
    try {
      return await store.loadMemory({
        writer,
        now: deps.now(),
        reporter,
        facts: res.facts,
        forbiddenNames: res.forbiddenNames,
        already,
      })
    } catch (err: unknown) {
      log(`${tag}: memory not read, none used (${message(err)})`)
      return null
    }
  }

  /** Records which storylines the written piece was offered; a failure is logged, never fatal. */
  async function noteMemoryOffers(
    mem: MemoryForWriter | null,
    writer: MemoryWriter,
    tag: string,
  ): Promise<void> {
    if (mem === null || store.noteMemoryOffers === undefined) return
    try {
      await store.noteMemoryOffers({ mem, writer, isTest: opts.dryRun, at: deps.now() })
    } catch (err: unknown) {
      log(`${tag}: memory offers not recorded (${message(err)})`)
    }
  }

  /** The reporters' own last pieces (C3a.3), for every reporter of a request. */
  async function ownRecentOf(
    reporters: readonly ReporterId[],
  ): Promise<Partial<Record<ReporterId, OwnPiece[]>>> {
    const out: Partial<Record<ReporterId, OwnPiece[]>> = {}
    for (const r of new Set(reporters)) {
      out[r] = await store.recentReporterPieces(r, OWN_RECENT_PIECES, opts.dryRun)
    }
    return out
  }

  /** The takes due on the sheet's players (spec §12.19: about once a week per take). */
  async function takesDue(res: NewsFactsResponse, now: Date): Promise<NewsTake[]> {
    if (res.takes.length === 0) return []
    const since = new Date(now.getTime() - TAKE_REUSE_DAYS * 86_400_000)
    const used = await store.takesUsedSince(since, opts.dryRun)
    return dueTakes(res.takes, new Map(used.map((u) => [u.takeId, u.lastUsed])), now)
  }

  async function writeGame(
    jobId: number,
    tag: string,
    res: NewsFactsResponse,
    game: NewsGameFacts,
    plan: BuzzPlan,
    finals: ClubFinalsFacts | null,
    returns: readonly ReturnFacts[],
  ): Promise<Step> {
    const { facts, forbiddenNames } = res
    const night = facts.key // a game sheet's key is its night (R12)
    const finalsEntries = finals === null ? [] : [{ opponent: null, facts: finals }]
    const returnEntries = returns.length === 0 ? [] : [{ opponent: null, returns }]
    const now = deps.now()
    // The job is claimed: any error before the write must mark it failed, never leave it pending.
    let posts: PostAssignment[]
    let ctx: DeskContext
    let takes: NewsTake[]
    try {
      takes = await takesDue(res, now)
      posts = assignGamePosts({
        game,
        facts,
        situation: classifyGame(game),
        plan,
        now,
        night,
        activity: await loadActivity(now),
        takes,
        disabled,
      })
      const zero = await store.nightZeroCalled(night, opts.dryRun)
      ctx = {
        criticizedTonight: await store.nightCriticized(night, opts.dryRun),
        zeroCalledTonight: zero.tonight,
        zeroCalledPrevious: zero.previous,
        ownRecent: await ownRecentOf(posts.map((p) => p.reporter)),
      }
    } catch (err: unknown) {
      await failJob(jobId, tag, `could not prepare: ${message(err)}`)
      return 'go'
    }
    const order = posts.map((p) => p.reporter)
    const offered = posts.map((p) => (p.takeId === null ? [] : [p.takeId]))
    const pinned = await pinnedFor(res, tag)
    const memory = await memoryFor(
      res,
      'game_post',
      null,
      alreadyGiven({
        facts,
        pinned,
        finalsAttempts: finals === null ? [] : [finals.attempt],
        returnPlayerIds: returns.map((r) => r.playerId),
      }),
      tag,
    )
    const finalsOnly = unionNumbers(
      finals === null ? null : finalsNumbers([finals]),
      returns.length === 0 ? null : returnNumbers(returns),
    )
    const trustedLines = [
      ...(finals === null ? [] : finalsTrusted(finalsEntries)),
      ...returnTrusted(returnEntries),
      ...memoryTrusted(memory),
    ]
    const written = await writePosts(jobId, tag, {
      // Only the takes offered to a post go into the prompt, not every due take (I3).
      user: buildGameUserPrompt({
        facts,
        posts,
        ctx: {
          ...ctx,
          takes: takes.filter((t) => offered.flat().includes(t.id)),
          ...(finals === null ? {} : { clubFinals: finalsEntries }),
          ...(returns.length === 0 ? {} : { returns: returnEntries }),
          ...(pinned === null ? {} : { pinned }),
          ...(memory === null ? {} : { memory }),
        },
      }),
      schema: GAME_POSTS_SCHEMA,
      order,
      parse: (v, reporters) => parseGamePosts(v, reporters),
      check: (all, i) =>
        checkGamePost(all, i, facts, forbiddenNames, ctx.criticizedTonight, {
          replies: posts.map((p) => p.replyTo !== null),
          zeroCalledTonight: ctx.zeroCalledTonight,
          zeroCalledPrevious: ctx.zeroCalledPrevious,
          offeredTakes: offered,
          ...extraNumbersField(finalsOnly, memory),
        }),
      takesForReview: takes.filter((t) => offered.flat().includes(t.id)),
      ...(trustedLines.length === 0 ? {} : { trusted: { gmNotes: trustedLines, answers: [] } }),
      facts,
    })
    if (written === 'end') return 'end'
    if (written === 'failed') return 'go'
    await noteMemoryOffers(memory, 'game_post', tag)

    const out = written.out.posts
    const stored: {
      id: number
      reporter: ReporterId
      text: string
      replyTo: number | null
      sendAfter: Date | null
      isGameRecap: boolean
    }[] = []
    // A big game's posts after the recap wait, 3 minutes apart (never in a dry run: nothing is sent).
    const spaced = !opts.dryRun && SPACED_LEVELS.includes(plan.level)
    try {
      for (const [i, p] of out.entries()) {
        const target = posts[i]!.replyTo
        const sendAfter =
          spaced && i > 0 ? new Date(now.getTime() + i * NEWS_POST_SPACING_MS) : null
        const id = await store.insertNewsItem({
          jobId,
          kind: 'post',
          reporter: p.reporter,
          matchId: game.matchId,
          night,
          replyTo: target === null ? null : stored[target]!.id,
          body: p.text,
          mentions: mentionsOf(p.mentions, facts),
          criticized: criticizedAsOnSheet(p.criticized, facts),
          zeroCalled: zeroCalledAsOnSheet(p.zeroCalled, facts),
          takesUsed: p.takesUsed,
          rulesVersion: NEWS_RULES_VERSION,
          sendAfter,
          isGameRecap: i === 0,
          facts,
          isTest: opts.dryRun,
        })
        stored.push({
          id,
          reporter: p.reporter,
          text: p.text,
          replyTo: target,
          sendAfter,
          isGameRecap: i === 0,
        })
        await saveStances(stancesToStore(p.stances, facts, p.reporter, night, id), tag)
        noteWritten(
          p.reporter,
          night,
          i === 0 ? 'recap' : 'reaction',
          target === null ? null : out[target]!.reporter,
        )
      }
    } catch (err: unknown) {
      if (stored.length === 0) {
        await failJob(jobId, tag, `could not store: ${message(err)}`)
        return 'go'
      }
      // Some posts exist: a retry would write them twice. Leave the job pending.
      log(
        `${tag}: stored ${String(stored.length)} of ${String(out.length)} posts — job left pending, not retried (${message(err)})`,
      )
    }
    if (stored.length === out.length) await markDone(jobId, tag)

    for (const s of stored) {
      if (s.sendAfter !== null) continue // a later pass sends it
      const payload = buildNewsPostPayload({
        reporter: REPORTERS[s.reporter],
        text: s.text,
        replyToName: s.replyTo === null ? null : REPORTERS[stored[s.replyTo]!.reporter].name,
        siteUrl: opts.siteUrl,
      })
      await deliver(
        { itemId: s.id, reporter: s.reporter, payload, isGameRecap: s.isGameRecap },
        `${tag} item ${String(s.id)}`,
      )
    }
    return sendingStopped ? 'end' : 'go'
  }

  /**
   * A big game's articles (C3a.7/C3a.8): one job each (`game_article`,
   * `<matchId>:<kind>`), so a failed article never rewrites the posts. The
   * writers come from the `game` queue; a game story 200-350 words, a
   * spotlight or column 400-700.
   */
  async function gameArticles(
    res: NewsFactsResponse,
    game: NewsGameFacts,
    plan: BuzzPlan,
    kinds: readonly GameArticleKind[],
    finals: ClubFinalsFacts | null,
    returns: readonly ReturnFacts[],
  ): Promise<Step> {
    if (kinds.length === 0) return 'go'
    const { facts, forbiddenNames } = res
    const night = facts.key
    const finalsEntries = finals === null ? [] : [{ opponent: null, facts: finals }]
    const returnEntries = returns.length === 0 ? [] : [{ opponent: null, returns }]
    const now = deps.now()
    let writers: { kind: GameArticleKind; reporter: ReporterId }[]
    try {
      writers = assignGameArticles({
        kinds,
        situation: classifyGame(game),
        historic: plan.level === 'historic',
        now,
        night,
        activity: await loadActivity(now),
        disabled,
      })
    } catch (err: unknown) {
      log(`game ${String(game.matchId)}: articles not assigned (${message(err)})`)
      return 'go'
    }
    for (const w of writers) {
      if (!(await moneyLeft())) return 'end'
      const key = `${String(game.matchId)}:${w.kind}`
      const tag = `game article ${key}`
      const jobId = await store.claimNewsJob('game_article', key, opts.dryRun)
      if (jobId === null) continue
      let ctx: DeskContext
      let takes: NewsTake[]
      try {
        takes = await takesDue(res, deps.now())
        const zero = await store.nightZeroCalled(night, opts.dryRun)
        ctx = {
          criticizedTonight: await store.nightCriticized(night, opts.dryRun),
          zeroCalledTonight: zero.tonight,
          zeroCalledPrevious: zero.previous,
          ownRecent: await ownRecentOf([w.reporter]),
        }
      } catch (err: unknown) {
        await failJob(jobId, tag, `could not prepare: ${message(err)}`)
        continue
      }
      const reporter = REPORTERS[w.reporter]
      const mine = takes.filter((t) => takeCritics(t).includes(w.reporter))
      const pinned = await pinnedFor(res, tag)
      const memory = await memoryFor(
        res,
        'game_article',
        w.reporter,
        alreadyGiven({
          facts,
          pinned,
          finalsAttempts: finals === null ? [] : [finals.attempt],
          returnPlayerIds: returns.map((r) => r.playerId),
        }),
        tag,
      )
      const finalsOnly = unionNumbers(
        finals === null ? null : finalsNumbers([finals]),
        returns.length === 0 ? null : returnNumbers(returns),
      )
      const trustedLines = [
        ...(finals === null ? [] : finalsTrusted(finalsEntries)),
        ...returnTrusted(returnEntries),
        ...memoryTrusted(memory),
      ]
      const written = await write(jobId, tag, {
        user: buildGameArticleUserPrompt({
          facts,
          reporter,
          kind: w.kind,
          ctx: {
            ...ctx,
            takes: mine,
            ...(finals === null ? {} : { clubFinals: finalsEntries }),
            ...(returns.length === 0 ? {} : { returns: returnEntries }),
            ...(pinned === null ? {} : { pinned }),
            ...(memory === null ? {} : { memory }),
          },
        }),
        schema: ARTICLE_SCHEMA,
        parse: parseArticle,
        check: (x) =>
          checkArticleFacts(x, facts, forbiddenNames, ctx.criticizedTonight, {
            reporter: w.reporter,
            length: w.kind === 'game' ? 'game-story' : 'game-feature',
            zeroCalledTonight: ctx.zeroCalledTonight,
            zeroCalledPrevious: ctx.zeroCalledPrevious,
            offeredTakes: mine.map((t) => t.id),
            ...extraNumbersField(finalsOnly, memory),
          }),
        textForReview: (x) =>
          [`By ${REPORTERS[w.reporter].name}`, x.headline, x.dek, ...x.paragraphs].join('\n\n'),
        criticizedForReview: (x) => x.criticized,
        takesForReview: mine,
        ...(trustedLines.length === 0 ? {} : { trusted: { gmNotes: trustedLines, answers: [] } }),
        facts,
      })
      if (written === 'end') return 'end'
      if (written === 'failed') continue
      await noteMemoryOffers(memory, 'game_article', tag)
      const a = written.out
      const slug = articleSlug(`${night}-g${String(game.matchId)}`, a.headline)
      let id: number
      try {
        id = await store.insertNewsItem({
          jobId,
          kind: 'article',
          reporter: w.reporter,
          matchId: game.matchId,
          night,
          slug,
          headline: a.headline,
          dek: a.dek,
          body: a.paragraphs.join('\n\n'),
          summary: a.summary,
          mentions: mentionsOf(a.mentions, facts),
          criticized: criticizedAsOnSheet(a.criticized, facts),
          zeroCalled: zeroCalledAsOnSheet(a.zeroCalled, facts),
          takesUsed: a.takesUsed,
          rulesVersion: NEWS_RULES_VERSION,
          featureKind: GAME_ARTICLE_FEATURE_KIND[w.kind],
          facts,
          isTest: opts.dryRun,
        })
      } catch (err: unknown) {
        await failJob(jobId, tag, `could not store: ${message(err)}`)
        continue
      }
      await saveStances(stancesToStore(a.stances, facts, w.reporter, night, id), tag)
      noteWritten(w.reporter, night, 'game')
      await markDone(jobId, tag)
      const payload = buildArticlePayload({
        reporter,
        headline: a.headline,
        dek: a.dek,
        url: `${opts.siteUrl}/news/${slug}`,
        siteUrl: opts.siteUrl,
      })
      // After a rate limit deliver() keeps the item for the retry list; the game's other
      // articles are still written, or their jobs would never be created again.
      await deliver(
        { itemId: id, reporter: w.reporter, payload, isGameRecap: false },
        `${tag} item ${String(id)}`,
      )
    }
    return sendingStopped ? 'end' : 'go'
  }

  /** Stances are a side record: a failed insert is logged, never fails the item. */
  async function saveStances(rows: NewNewsStance[], tag: string): Promise<void> {
    for (const row of rows) {
      try {
        await store.insertStance(row)
      } catch (err: unknown) {
        log(`${tag}: stance not stored (${message(err)})`)
      }
    }
  }

  /**
   * T9: the taste hits of a night sheet become relationship points (one per player and reporter, scaled by
   * the reporter's disposition and clamped by the range through `eventPoints`). A side record: a missing
   * method or a failed write is logged and never fails the recap. Disabled reporters take no part.
   */
  async function recordTasteHits(facts: NewsFacts, tag: string): Promise<void> {
    if (store.addRelationshipPoints === undefined) return
    const at = deps.now()
    const hits = tasteHitsFor(
      facts,
      REPORTER_IDS.filter((r) => !disabled.includes(r)),
    )
    for (const hit of hits) {
      const points = eventPoints(hit.reporter, 'taste')
      if (points === 0) continue
      try {
        await store.addRelationshipPoints({
          playerId: hit.playerId,
          reporter: hit.reporter,
          points,
          at,
        })
      } catch (err: unknown) {
        log(`${tag}: relationship points not stored (${message(err)})`)
        return
      }
    }
  }

  async function markDone(jobId: number, tag: string): Promise<void> {
    try {
      await store.markNewsJob(jobId, 'done', null)
      summary.jobsDone++
    } catch (err: unknown) {
      log(`${tag}: written but not marked done — left pending, not retried (${message(err)})`)
    }
  }

  // ── 6. Night articles ─────────────────────────────────────────────────────
  async function nightPass(): Promise<Step> {
    const now = deps.now()
    const nights = await store.listEndedNights({
      now,
      since: new Date(now.getTime() - NIGHT_SINCE_MS),
    })
    for (const night of nights) {
      const tag = `night ${night}`
      if ((await store.countNightGames([night])) === 0) {
        // Only DNF games: nothing to write about.
        const jobId = await store.claimNewsJob('night', night, opts.dryRun)
        if (jobId !== null) {
          await store.markNewsJob(jobId, 'skipped', 'no counted game')
          summary.jobsSkipped++
        }
        continue
      }
      if (!(await moneyLeft())) return 'end'
      if (await waitsForScrum(night, tag)) continue
      if ((await articleJob('night', night, tag)) === 'end') return 'end'
    }
    for (const night of state.nightWaitSince.keys()) {
      if (!nights.includes(night)) state.nightWaitSince.delete(night)
    }
    return 'go'
  }

  /**
   * News desk bots: while a scrum of the night is open, its recap waits, so the
   * answers can be quoted. It waits at most `PRESS_NIGHT_WAIT_MS` (30 minutes)
   * from the first pass that saw the scrum, then it is written anyway.
   */
  async function waitsForScrum(night: string, tag: string): Promise<boolean> {
    if (!(await store.nightHasActiveScrum(night, opts.dryRun))) {
      state.nightWaitSince.delete(night)
      return false
    }
    const now = deps.now().getTime()
    const since = state.nightWaitSince.get(night)
    if (since === undefined) {
      state.nightWaitSince.set(night, now)
      log(`${tag}: a scrum is open — the recap waits (at most 30 minutes)`)
      return true
    }
    if (now - since < PRESS_NIGHT_WAIT_MS) return true
    log(`${tag}: the scrum is still open after 30 minutes — the recap is written now`)
    return false
  }

  // ── 6b. Fan follow-ups (news desk bots, spec §7) ──────────────────────────
  /**
   * An item whose fans reacted (the press counts, press/reactions.ts) gets one
   * reply post by another reporter, written from a fresh fact sheet: the
   * game's for a game item, else the night's. Only below 80% of the money
   * limit; a trigger runs only in the mode it was made in (`is_test` = dry run).
   * A fetch failure leaves the trigger for the next pass. Never a reply to a
   * correction or to another follow-up.
   */
  async function reactionPass(): Promise<Step> {
    const extrasLeft = async () =>
      extrasBudgetLeft(await store.monthNewsSpendUsd(deps.now()), opts.monthlyLimitUsd)
    if (!(await extrasLeft())) return 'go'
    const triggers = (
      await store.listReactionTriggersWithoutJob(opts.dryRun, REACTION_LIMIT)
    ).filter((t) => t.isTest === opts.dryRun)
    for (const t of triggers) {
      if (!(await extrasLeft())) return 'go'
      if ((await writeReaction(t)) === 'end') return 'end'
    }
    return 'go'
  }

  async function skipJob(jobId: number, tag: string, reason: string): Promise<void> {
    try {
      await store.markNewsJob(jobId, 'skipped', reason)
      summary.jobsSkipped++
      log(`${tag}: no follow-up (${reason})`)
    } catch (err: unknown) {
      await failJob(jobId, tag, `could not mark skipped: ${message(err)}`)
    }
  }

  async function writeReaction(t: ReactionTriggerToRun): Promise<Step> {
    const key = String(t.itemId)
    const tag = `reaction ${key}`
    const original = await store.getReactionItem(t.itemId)
    if (original === null) return 'go'
    const night = original.night ?? t.night
    if (original.isCorrection || original.jobKind === 'reaction') {
      const jobId = await store.claimNewsJob('reaction', key, opts.dryRun)
      if (jobId !== null) {
        await skipJob(jobId, tag, original.isCorrection ? 'a correction' : 'a follow-up')
      }
      return 'go'
    }
    let res: NewsFactsResponse
    try {
      res =
        original.matchId !== null
          ? await deps.fetchFacts('game', String(original.matchId))
          : await deps.fetchFacts('night', night)
    } catch (err: unknown) {
      log(`${tag}: facts unavailable, will retry (${message(err)})`)
      return 'go'
    }
    const jobId = await store.claimNewsJob('reaction', key, opts.dryRun)
    if (jobId === null) return 'go'
    const { facts, forbiddenNames } = res
    if (original.matchId !== null && !facts.games.some((g) => g.matchId === original.matchId)) {
      await skipJob(jobId, tag, 'the fact sheet has no such game')
      return 'go'
    }
    const now = deps.now()
    // The job is claimed: any error before the write must mark it failed, never leave it pending.
    let reporter: ReporterId
    let ctx: DeskContext
    let mine: NewsTake[]
    try {
      const activity = await loadActivity(now)
      const recent = recentPairs(activity)
      const pool = REPORTER_IDS.filter(
        (r) =>
          r !== original.reporter &&
          r !== 'rink' &&
          !disabled.includes(r) &&
          isAllowed(r, now, night, activity),
      )
      if (pool.length === 0) {
        await skipJob(jobId, tag, 'no reporter available')
        return 'go'
      }
      // Seeded from the item id, so a rerun picks the same reporter.
      const rng = mulberry32((t.itemId * 2654435761) >>> 0)
      reporter = weightedPick(
        pool.map((r) => [r, pairWeight(r, original.reporter, recent)] as const),
        rng,
      )
      mine = (await takesDue(res, now)).filter((x) => takeCritics(x).includes(reporter))
      const zero = await store.nightZeroCalled(night, opts.dryRun)
      ctx = {
        criticizedTonight: await store.nightCriticized(night, opts.dryRun),
        zeroCalledTonight: zero.tonight,
        zeroCalledPrevious: zero.previous,
        ownRecent: await ownRecentOf([reporter]),
        takes: mine,
      }
    } catch (err: unknown) {
      await failJob(jobId, tag, `could not prepare: ${message(err)}`)
      return 'go'
    }
    const written = await write(jobId, tag, {
      user: buildReactionUserPrompt({
        facts,
        original: { reporter: original.reporter, text: reactionItemText(original) },
        reporter,
        ctx,
      }),
      schema: GAME_POSTS_SCHEMA,
      parse: (v) => parseGamePosts(v, [reporter]),
      check: (out) =>
        checkGamePosts(out.posts, facts, forbiddenNames, ctx.criticizedTonight, {
          replies: [true],
          zeroCalledTonight: ctx.zeroCalledTonight,
          zeroCalledPrevious: ctx.zeroCalledPrevious,
          offeredTakes: [mine.map((x) => x.id)],
        }),
      textForReview: (out) =>
        out.posts.map((p) => `${REPORTERS[p.reporter].name}: ${p.text}`).join('\n\n'),
      criticizedForReview: (out) => [...new Set(out.posts.flatMap((p) => p.criticized))],
      takesForReview: mine,
      facts,
    })
    if (written === 'end') return 'end'
    if (written === 'failed') return 'go'
    const p = written.out.posts[0]!
    let id: number
    try {
      id = await store.insertNewsItem({
        jobId,
        kind: 'post',
        reporter,
        matchId: original.matchId,
        night,
        replyTo: original.id,
        body: p.text,
        mentions: mentionsOf(p.mentions, facts),
        criticized: criticizedAsOnSheet(p.criticized, facts),
        zeroCalled: zeroCalledAsOnSheet(p.zeroCalled, facts),
        takesUsed: p.takesUsed,
        rulesVersion: NEWS_RULES_VERSION,
        isGameRecap: false,
        facts,
        isTest: opts.dryRun,
      })
    } catch (err: unknown) {
      await failJob(jobId, tag, `could not store: ${message(err)}`)
      return 'go'
    }
    await saveStances(stancesToStore(p.stances, facts, reporter, night, id), tag)
    noteWritten(reporter, night, 'reaction', original.reporter)
    await markDone(jobId, tag)
    const payload = buildNewsPostPayload({
      reporter: REPORTERS[reporter],
      text: p.text,
      replyToName: REPORTERS[original.reporter].name,
      siteUrl: opts.siteUrl,
    })
    await deliver(
      { itemId: id, reporter, payload, isGameRecap: false },
      `${tag} item ${String(id)}`,
    )
    return sendingStopped ? 'end' : 'go'
  }

  // ── 7. Week piece: Mondays from 12:00 America/Edmonton, for the week before ─
  async function weekPass(): Promise<Step> {
    const clock = edmontonClock(deps.now())
    if (clock.weekday !== 'Mon' || clock.hour < 12) return 'go'
    const start = addDays(clock.day, -7)
    // No hasNewsJob gate: a failed week job under the cap must be claimed again.
    // claimNewsJob returns null for done, skipped, pending and capped rows.
    if (state.settledWeeks.has(start)) return 'go'
    if ((state.weekFetchPausedUntil.get(start) ?? 0) > deps.now().getTime()) return 'go'
    if ((await store.countNightGames(nightsOfWeek(start))) === 0) return 'go'
    if (!(await moneyLeft())) return 'end'
    return articleJob('week', start, `week ${start}`, {
      onSettled: () => state.settledWeeks.add(start),
      onFetchFailed: () =>
        state.weekFetchPausedUntil.set(start, deps.now().getTime() + WEEK_FETCH_PAUSE_MS),
    })
  }

  /**
   * `onSettled` runs when the job can never be written again: claim refused, or
   * done. `onFetchFailed` runs when the facts could not be fetched.
   */
  async function articleJob(
    kind: 'night' | 'week',
    key: string,
    tag: string,
    hooks: { onSettled?: () => void; onFetchFailed?: () => void } = {},
  ): Promise<Step> {
    let res: NewsFactsResponse
    try {
      res = await deps.fetchFacts(kind, key)
    } catch (err: unknown) {
      log(`${tag}: facts unavailable, will retry (${message(err)})`)
      hooks.onFetchFailed?.()
      return 'go'
    }
    const jobId = await store.claimNewsJob(kind, key, opts.dryRun)
    if (jobId === null) {
      hooks.onSettled?.()
      return 'go'
    }
    const { facts, forbiddenNames } = res
    const now = deps.now()
    // The job is claimed: any error before the write must mark it failed, never leave it pending.
    let reporterId: ReporterId
    let ctx: DeskContext
    let mine: NewsTake[]
    /** Week jobs: the feature kind and the prediction to judge (rev 2, B3/B5). */
    let feature: { kind: FeatureKind; previousPrediction: string | null } | null = null
    /** Night recaps: the press material for the sheet's people (news desk bots). */
    let press: { quotes: PressQuote[]; gmNotes: PressNote[] } | undefined
    /** T5, T9: the writing reporter's relationship storylines (feud, open war, fan, glazing). */
    let rels: RelationshipStory[] = []
    /** Task background-b2: the confirmed background of the sheet's people (night recaps). */
    let background: BackgroundLine[] = []
    /** Club Finals (CF2): CF1's stored state of the night's games, named by opponent (night recaps). */
    let clubFinals: { opponent: string | null; facts: ClubFinalsFacts }[] = []
    /** A member's return after a long absence: the counted facts of the night's games, named by opponent (night recaps). */
    let returnEntries: { opponent: string | null; returns: readonly ReturnFacts[] }[] = []
    /** Press Box L3: the GM's pinned storyline as a suggested angle (night recaps). */
    let pinned: PinnedStoryline | null = null
    /** Bot memory (step 1): what the desk remembers for this recap or feature, or null. */
    let memory: MemoryForWriter | null = null
    try {
      const activity = await loadActivity(now)
      let zero = { tonight: [] as string[], previous: [] as string[] }
      let tonight: string[] = []
      let nightPosts: NightPost[] | undefined
      if (kind === 'night') {
        reporterId = assignNightRecap(facts, now, activity, disabled)
        tonight = await store.nightCriticized(key, opts.dryRun)
        zero = await store.nightZeroCalled(key, opts.dryRun)
        nightPosts = await store.nightPostsForPrompt(key, opts.dryRun)
        const material = pressForSheet(await store.nightPressMaterial(key, opts.dryRun), facts)
        if (material.quotes.length > 0 || material.gmNotes.length > 0) press = material
      } else {
        const last =
          opts.dryRun && state.testLastFeature !== null
            ? state.testLastFeature
            : await store.lastFeature()
        const next = assignFeature(last?.kind ?? null, now, activity, disabled)
        reporterId = next.reporter
        feature = { kind: next.kind, previousPrediction: predictionToJudge(key, last) }
      }
      // Confirmed background is flavour too: when it cannot be read, the piece is written without it.
      if (kind === 'night' && store.listConfirmedBackground !== undefined) {
        try {
          background = backgroundForSheet(
            await store.listConfirmedBackground(facts.people.map((p) => p.playerId)),
            facts,
          )
        } catch (err: unknown) {
          log(`${tag}: background not read, none used (${message(err)})`)
        }
      }
      // Club Finals state is flavour and weight: when it cannot be read, the recap is written without it.
      if (kind === 'night') {
        const byMatch = await finalsOfGames(
          facts.games.map((g) => g.matchId),
          tag,
        )
        clubFinals = facts.games.flatMap((g) => {
          const f = byMatch.get(g.matchId)
          return f === undefined ? [] : [{ opponent: g.opponentName, facts: f }]
        })
      }
      // A return is flavour and weight: when it cannot be read, the recap is written without it.
      if (kind === 'night') {
        const byMatch = await returnsOfGames(facts.games, tag)
        returnEntries = facts.games.flatMap((g) => {
          const r = byMatch.get(g.matchId)
          return r === undefined ? [] : [{ opponent: g.opponentName, returns: r }]
        })
      }
      // The pinned storyline is flavour: when it cannot be read, the recap is written without it.
      if (kind === 'night') pinned = await pinnedFor(res, tag)
      // A relationship is flavour: when it cannot be read, the piece is written without it.
      if (store.listRelationships !== undefined) {
        try {
          const ids = facts.people.map((p) => p.playerId)
          rels = relationshipStoriesFor(
            await store.listRelationships({ now, playerIds: ids }),
            facts,
            reporterId,
          )
        } catch (err: unknown) {
          log(`${tag}: relationships not read, none used (${message(err)})`)
        }
      }
      memory = await memoryFor(
        res,
        kind,
        reporterId,
        alreadyGiven({
          facts,
          pinned,
          rels,
          finalsAttempts: clubFinals.map((c) => c.facts.attempt),
          returnPlayerIds: returnEntries.flatMap((e) => e.returns.map((r) => r.playerId)),
          gmNotes: press?.gmNotes ?? [],
        }),
        tag,
      )
      ctx = {
        criticizedTonight: tonight,
        zeroCalledTonight: zero.tonight,
        zeroCalledPrevious: zero.previous,
        ownRecent: await ownRecentOf([reporterId]),
        ...(nightPosts === undefined ? {} : { nightPosts }),
        ...(press === undefined ? {} : { press }),
        ...(rels.length === 0 ? {} : { relationships: rels }),
        ...(background.length === 0 ? {} : { background }),
        ...(clubFinals.length === 0 ? {} : { clubFinals }),
        ...(returnEntries.length === 0 ? {} : { returns: returnEntries }),
        ...(pinned === null ? {} : { pinned }),
        ...(memory === null ? {} : { memory }),
      }
      const who = reporterId
      mine = (await takesDue(res, now)).filter((t) => takeCritics(t).includes(who))
    } catch (err: unknown) {
      await failJob(jobId, tag, `could not prepare: ${message(err)}`)
      return 'go'
    }
    const reporter = REPORTERS[reporterId]

    let a: Article
    let closing: {
      prediction: string
      receipt: string
      receiptVerdict: 'hit' | 'miss' | null
    } | null = null
    if (feature === null) {
      const nightTrusted = trustedWithRelationships(press, rels, background, [
        ...finalsTrusted(clubFinals),
        ...returnTrusted(returnEntries),
        ...memoryTrusted(memory),
      ])
      const written = await write(jobId, tag, {
        user: buildArticleUserPrompt({ facts, reporter, ctx: { ...ctx, takes: mine } }),
        schema: ARTICLE_SCHEMA,
        parse: parseArticle,
        check: (x) =>
          checkArticleFacts(x, facts, forbiddenNames, ctx.criticizedTonight, {
            reporter: reporterId,
            zeroCalledTonight: ctx.zeroCalledTonight,
            zeroCalledPrevious: ctx.zeroCalledPrevious,
            offeredTakes: mine.map((t) => t.id),
            ...(press === undefined
              ? {}
              : { press: { quotes: press.quotes, gmNotes: press.gmNotes.map((n) => n.note) } }),
            ...extraNumbersField(
              unionNumbers(
                clubFinals.length === 0 ? null : finalsNumbers(clubFinals.map((c) => c.facts)),
                returnNumbers(returnEntries.flatMap((e) => e.returns)),
              ),
              memory,
            ),
          }),
        textForReview: (x) =>
          [`By ${REPORTERS[reporterId].name}`, x.headline, x.dek, ...x.paragraphs].join('\n\n'),
        criticizedForReview: (x) => x.criticized,
        takesForReview: mine,
        ...(nightTrusted === undefined ? {} : { trusted: nightTrusted }),
        facts,
      })
      if (written === 'end') return 'end'
      if (written === 'failed') return 'go'
      await noteMemoryOffers(memory, 'night', tag)
      a = written.out
    } else {
      const rules = feature
      const featureTrusted = [...relationshipTrusted(rels), ...memoryTrusted(memory)]
      const written = await write(jobId, tag, {
        user: buildFeatureUserPrompt({
          facts,
          reporter,
          kind: rules.kind,
          previousPrediction: rules.previousPrediction,
          ctx: { ...ctx, takes: mine },
        }),
        schema: FEATURE_SCHEMA,
        parse: parseFeature,
        check: (f) =>
          checkFeatureFacts(f, facts, forbiddenNames, rules, [], {
            reporter: reporterId,
            offeredTakes: mine.map((t) => t.id),
            ...extraNumbersField(null, memory),
          }),
        textForReview: (f) =>
          [`By ${REPORTERS[reporterId].name}`, f.headline, f.dek, featureBody(f, f)].join('\n\n'),
        criticizedForReview: (f) => f.criticized,
        takesForReview: mine,
        ...(featureTrusted.length === 0
          ? {}
          : { trusted: { gmNotes: featureTrusted, answers: [] } }),
        facts,
      })
      if (written === 'end') return 'end'
      if (written === 'failed') return 'go'
      await noteMemoryOffers(memory, 'week', tag)
      a = written.out
      closing = {
        prediction: written.out.prediction,
        receipt: written.out.receipt,
        receiptVerdict: written.out.receiptVerdict,
      }
    }

    const night = kind === 'night' ? key : null
    const slug = articleSlug(kind === 'week' ? `week-${key}` : key, a.headline)
    let id: number
    try {
      id = await store.insertNewsItem({
        jobId,
        kind: 'article',
        reporter: reporterId,
        night,
        weekStart: kind === 'week' ? key : null,
        slug,
        headline: a.headline,
        dek: a.dek,
        body: closing === null ? a.paragraphs.join('\n\n') : featureBody(a, closing),
        summary: a.summary,
        mentions: mentionsOf(a.mentions, facts),
        criticized: criticizedAsOnSheet(a.criticized, facts),
        zeroCalled: zeroCalledAsOnSheet(a.zeroCalled, facts),
        takesUsed: a.takesUsed,
        rulesVersion: NEWS_RULES_VERSION,
        featureKind: feature?.kind ?? null,
        prediction: closing?.prediction ?? null,
        receiptVerdict: closing?.receiptVerdict ?? null,
        facts,
        isTest: opts.dryRun,
      })
    } catch (err: unknown) {
      await failJob(jobId, tag, `could not store: ${message(err)}`)
      return 'go'
    }
    await saveStances(stancesToStore(a.stances, facts, reporterId, night, id), tag)
    // T9: a big night in a reporter's taste moves that reporter up with the player, once per night
    // recap (the job is claimed once). A test run (dry run) changes nothing.
    if (kind === 'night' && !opts.dryRun) await recordTasteHits(facts, tag)
    noteWritten(reporterId, night, kind === 'night' ? 'night' : 'feature')
    if (opts.dryRun && feature !== null && closing !== null) {
      state.testLastFeature = { kind: feature.kind, prediction: closing.prediction, weekStart: key }
    }
    await markDone(jobId, tag)
    hooks.onSettled?.()
    // B7: a feature's Discord notice is the article's: headline, dek, link.
    const payload = buildArticlePayload({
      reporter,
      headline: a.headline,
      dek: a.dek,
      url: `${opts.siteUrl}/news/${slug}`,
      siteUrl: opts.siteUrl,
    })
    await deliver(
      { itemId: id, reporter: reporterId, payload, isGameRecap: false },
      `${tag} item ${String(id)}`,
    )
    return sendingStopped ? 'end' : 'go'
  }
}
