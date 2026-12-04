import {
  addedTotal,
  decayedPoints,
  relLevelAt,
  type MemoryEventDraft,
  type MemoryForWriter,
  type NewsFactsResponse,
  type ReporterId,
} from '@eanhl/db/news'
import type {
  GmNoteUpdate,
  NewNewsGmNote,
  NewNewsScrum,
  NewNewsScrumAnswer,
  NewNewsScrumPerson,
  NewNewsUsage,
  NewNewsGmAsk,
  NewsGmAskRow,
  NewsGmNoteRow,
  NewsItemRow,
  NewsPressSettingsRow,
  NewsScrumPersonRow,
  NewsScrumRow,
  NewsJobKind,
  PinnedStoryline,
  PressRosterEntry,
  ReactionItem,
  RecapItemWithoutScrum,
  ScrumPersonUpdate,
} from '@eanhl/db/queries'
import type { BotMessage } from '../bot-rest.ts'
import type { ClubFinalsFacts } from '../club-finals.ts'
import { escapeMarkdown } from '../message.ts'
import { CLAIM_SCHEMA } from '../memory/claims-extract.ts'
import type { ClaimStore } from '../memory/claims-flow.ts'
import { fallbackPool, type FallbackKind } from './fallbacks.ts'
import type { MessageScreen, ScreenVerdict } from './hard-lines.ts'
import type { ModelCall } from '../news/writer.ts'
import { oct12Response } from '../news/test-fixtures.ts'
import type { PressConfig } from './config.ts'
import type { PressMemoryArgs } from './memory.ts'
import { runPressPass, type PressDeps, type PressStore } from './pass.ts'
import { PRESS_ACCEPT_MS } from './rules.ts'

/**
 * Shared fakes for the press tests: an in-memory press store with the same
 * claim rules as the SQL, a fake Discord that records every call, and a
 * setup that wires them into `PressDeps`.
 */

export const NOW = new Date('2026-10-13T03:00:00.000Z')
export const NIGHT = '2026-10-12'
export const GM = '100000000000000001'
export const USER_A = '200000000000000001'
export const USER_B = '200000000000000002'

export const config = (mode: 'trial' | 'live'): PressConfig => ({
  mode,
  tokens: {} as Record<ReporterId, string>,
  guildId: '300000000000000001',
  channelId: mode === 'live' ? 'chel' : 'test-channel',
  gmUserId: GM,
  internalToken: 'x'.repeat(16),
  webBaseUrl: 'http://web:3000',
  siteUrl: 'https://boogeymen.app',
  model: 'claude-opus-5-5',
  monthlyLimitUsd: 20,
  pollIntervalMs: 15000,
  typedAnswers: false,
})

export function itemRow(over: Partial<NewsItemRow> & Pick<NewsItemRow, 'id'>): NewsItemRow {
  return {
    jobId: null,
    kind: 'post',
    reporter: 'barlow',
    matchId: 90001,
    night: NIGHT,
    weekStart: null,
    replyTo: null,
    slug: null,
    headline: null,
    dek: null,
    body: `Post ${String(over.id)}`,
    summary: null,
    mentions: [],
    facts: null,
    criticized: [],
    prediction: null,
    featureKind: null,
    receiptVerdict: null,
    zeroCalled: [],
    takesUsed: [],
    rulesVersion: null,
    sendAfter: null,
    isCorrection: false,
    isGameRecap: false,
    isTest: false,
    discordStatus: 'posted',
    discordAttempts: 1,
    discordMessageId: `msg-${String(over.id)}`,
    discordVia: 'bot',
    discordChannelId: 'chel',
    lastError: null,
    deletedAt: null,
    discordDeletedAt: null,
    createdAt: new Date(NOW.getTime() - 10 * 60_000),
    ...over,
  }
}

/** The fixture game made historic (a new club record): a ping-level game. */
export function bigResponse(): NewsFactsResponse {
  const res = oct12Response('game')
  res.facts.games[0] = {
    ...res.facts.games[0]!,
    newRecords: [{ stat: 'goals', name: 'Skater A', value: 30 }],
  }
  return res
}

export const NAMES = new Map([
  [1, 'Skater A'],
  [2, 'Skater B'],
  [3, 'Goalie G'],
])

/** An in-memory press store with the same claim rules as the SQL. */
export class FakeStore implements PressStore {
  settings: NewsPressSettingsRow = {
    id: 1,
    heat: 'normal',
    heatScope: 'night',
    heatNight: null,
    mirrorFromItemId: null,
    updatedAt: new Date(0),
    pressMode: null,
    pressSeenAt: null,
  }
  items: NewsItemRow[] = []
  mirrors: { itemId: number; channelId: string; messageId: string; deletedAt: Date | null }[] = []
  scrums: NewsScrumRow[] = []
  people: NewsScrumPersonRow[] = []
  answers: {
    personId: number
    question: string
    answer: string
    usability: 'usable' | 'joke' | 'unusable'
    reporter?: ReporterId | null
    scrumId?: number
  }[] = []
  gmAsks = new Map<number, number>()
  /** Stored `/gm ask` rows. */
  askRows: NewsGmAskRow[] = []
  discordIds = new Map<number, string>([
    [1, USER_A],
    [2, USER_B],
  ])
  gmNotes: {
    id: number
    playerId: number | null
    playerName: string | null
    note: string
    matchId: number | null
    critical: boolean
  }[] = []
  /** Every stored answer row (insertScrumAnswer also adds to `answers`). */
  answerRows: NewNewsScrumAnswer[] = []
  /** Players of each match (player_match_stats). */
  played = new Map<number, number[]>([
    [90001, [1, 2, 3]],
    [90002, [1, 2, 3]],
  ])
  usage: NewNewsUsage[] = []
  spend = 0
  disabled: ReporterId[] = []

  getPressSettings = () => Promise.resolve({ ...this.settings })
  setMirrorFrom = (itemId: number) => {
    if (this.settings.mirrorFromItemId !== null) return Promise.resolve(false)
    this.settings.mirrorFromItemId = itemId
    return Promise.resolve(true)
  }
  newestNewsItemId = () =>
    Promise.resolve(this.items.length === 0 ? null : Math.max(...this.items.map((i) => i.id)))
  listItemsToMirror = (afterId: number, limit: number) =>
    Promise.resolve(
      this.items
        .filter(
          (i) =>
            i.id > afterId && i.deletedAt === null && !this.mirrors.some((m) => m.itemId === i.id),
        )
        .sort((a, b) => a.id - b.id)
        .slice(0, limit),
    )
  insertMirror = (args: { itemId: number; channelId: string; messageId: string }) => {
    this.mirrors.push({ ...args, deletedAt: null })
    return Promise.resolve()
  }
  listMirrorDeletions = (limit: number) =>
    Promise.resolve(
      this.mirrors
        .filter(
          (m) =>
            m.deletedAt === null && this.items.find((i) => i.id === m.itemId)?.deletedAt != null,
        )
        .slice(0, limit)
        .map(({ itemId, channelId, messageId }) => ({ itemId, channelId, messageId })),
    )
  markMirrorDeleted = (itemId: number) => {
    const m = this.mirrors.find((x) => x.itemId === itemId)
    if (m) m.deletedAt = NOW
    return Promise.resolve()
  }
  getNewsItem = (id: number) => Promise.resolve(this.items.find((i) => i.id === id) ?? null)
  /** Club Finals state by match id (CF2); a match with none is not a Club Finals game. */
  clubFinals = new Map<number, ClubFinalsFacts>()
  /** When set, the Club Finals read fails with this error. */
  clubFinalsError: Error | null = null
  getClubFinalsBadge = (matchId: number) =>
    this.clubFinalsError !== null
      ? Promise.reject(this.clubFinalsError)
      : Promise.resolve(this.clubFinals.get(matchId) ?? null)
  /** The pinned storyline (Press Box L3); none by default. */
  pinned: PinnedStoryline | null = null
  /** When set, the pinned storyline read fails with this error. */
  pinnedError: Error | null = null
  getPinnedStoryline = () =>
    this.pinnedError !== null ? Promise.reject(this.pinnedError) : Promise.resolve(this.pinned)
  /** Bot memory (step 1): what `loadMemory` returns; none by default (the switch is OFF). */
  memory: MemoryForWriter | null = null
  /** When set, the memory read fails with this error. */
  memoryError: Error | null = null
  /** Every `loadMemory` call, in order (the arguments the writer path passed). */
  memoryCalls: PressMemoryArgs[] = []
  loadMemory = (args: PressMemoryArgs) => {
    this.memoryCalls.push(args)
    return this.memoryError !== null
      ? Promise.reject(this.memoryError)
      : Promise.resolve(this.memory)
  }
  listRecapItemsWithoutScrum = (args: { since: Date; mode: 'trial' | 'live'; limit: number }) => {
    const out: RecapItemWithoutScrum[] = []
    for (const n of [...this.items].sort((a, b) => a.id - b.id)) {
      if (!n.isGameRecap || n.deletedAt !== null || n.createdAt <= args.since) continue
      if (this.scrums.some((s) => s.recapItemId === n.id)) continue
      const mirror = this.mirrors.find((m) => m.itemId === n.id && m.deletedAt === null)
      if (args.mode === 'trial' && !mirror) continue
      if (args.mode === 'live' && (n.isTest || n.discordStatus !== 'posted')) continue
      out.push({
        itemId: n.id,
        matchId: n.matchId,
        night: n.night,
        reporter: n.reporter,
        createdAt: n.createdAt,
        isTest: n.isTest,
        channelId: args.mode === 'live' ? n.discordChannelId! : mirror!.channelId,
        messageId: args.mode === 'live' ? n.discordMessageId! : mirror!.messageId,
      })
    }
    return Promise.resolve(out.slice(0, args.limit))
  }
  scrumByRecapItem = (itemId: number) =>
    Promise.resolve(this.scrums.find((s) => s.recapItemId === itemId) ?? null)
  gmAskForMatch = (matchId: number) => Promise.resolve(this.gmAsks.get(matchId) ?? null)
  insertGmAsk = (v: NewNewsGmAsk) => {
    const id = this.askRows.length + 1
    this.askRows.push({
      id,
      matchId: v.matchId ?? null,
      night: v.night,
      playerId: v.playerId ?? null,
      discordUserId: v.discordUserId ?? null,
      personRole: v.personRole ?? 'player',
      displayName: v.displayName ?? null,
      question: v.question,
      exact: v.exact ?? true,
      reporter: v.reporter ?? null,
      status: v.status ?? 'active',
      refusal: v.refusal ?? null,
      requestedByUserId: v.requestedByUserId ?? null,
      isTest: v.isTest ?? false,
      createdAt: NOW,
    })
    return Promise.resolve(id)
  }
  gmAsksForMatch = (matchId: number, includeTest: boolean) =>
    Promise.resolve(
      this.askRows.filter(
        (a) => a.matchId === matchId && a.status === 'active' && (!a.isTest || includeTest),
      ),
    )
  gmAskForUser = (matchId: number, discordUserId: string, includeTest: boolean) =>
    Promise.resolve(
      [...this.askRows]
        .reverse()
        .find(
          (a) =>
            a.matchId === matchId &&
            a.discordUserId === discordUserId &&
            a.status === 'active' &&
            (!a.isTest || includeTest),
        ) ?? null,
    )
  gmAskForPlayer = (matchId: number, playerId: number, includeTest: boolean) =>
    Promise.resolve(
      this.askRows
        .filter(
          (a) =>
            a.matchId === matchId &&
            a.playerId === playerId &&
            a.status === 'active' &&
            (!a.isTest || includeTest),
        )
        .at(-1) ?? null,
    )
  consumeCalls = 0
  consumeNextHeat = () => {
    this.consumeCalls++
    if (this.settings.heatScope !== 'next') return Promise.resolve(null)
    const heat = this.settings.heat
    this.settings = { ...this.settings, heat: 'normal', heatScope: 'night', heatNight: null }
    return Promise.resolve(heat)
  }
  listDisabledReporters = () => Promise.resolve(this.disabled)
  lastScrumReporter = () => Promise.resolve(this.scrums.at(-1)?.reporter ?? null)
  insertScrum = (v: NewNewsScrum) => {
    if (this.scrums.some((s) => s.recapItemId === v.recapItemId)) return Promise.resolve(null)
    const id = this.scrums.length + 1
    this.scrums.push({
      id,
      matchId: v.matchId ?? null,
      night: v.night,
      recapItemId: v.recapItemId,
      channelId: v.channelId,
      messageId: v.messageId,
      threadId: v.threadId ?? null,
      reporter: v.reporter,
      heat: v.heat,
      buzzLevel: v.buzzLevel,
      openUntil: v.openUntil,
      isTest: v.isTest ?? false,
      createdAt: NOW,
    })
    return Promise.resolve(id)
  }
  insertScrumPerson = (v: NewNewsScrumPerson) => {
    // The unique (scrum, player) and, for a person with no player row, (scrum, Discord user).
    const playerId = v.playerId ?? null
    if (
      this.people.some(
        (p) =>
          p.scrumId === v.scrumId &&
          (playerId === null
            ? p.playerId === null && p.discordUserId === v.discordUserId
            : p.playerId === playerId),
      )
    ) {
      return Promise.resolve(null)
    }
    const id = this.people.length + 1
    this.people.push({
      id,
      scrumId: v.scrumId,
      playerId,
      discordUserId: v.discordUserId,
      personRole: v.personRole ?? 'player',
      displayName: v.displayName ?? null,
      role: v.role,
      requestedBy: v.requestedBy,
      requestedByUserId: v.requestedByUserId ?? null,
      status: v.status ?? 'pinged',
      pingMessageId: v.pingMessageId ?? null,
      pingedAt: v.pingedAt ?? null,
      questionsAsked: v.questionsAsked ?? 0,
      followupsAsked: v.followupsAsked ?? 0,
      askingFollowup: v.askingFollowup ?? false,
      currentQuestion: v.currentQuestion ?? null,
      lastAskedAt: v.lastAskedAt ?? null,
      panel: v.panel ?? [],
      targetTotal: v.targetTotal ?? null,
      createdAt: v.createdAt ?? NOW,
    })
    return Promise.resolve(id)
  }
  private scrumOf = (p: NewsScrumPersonRow) => this.scrums.find((s) => s.id === p.scrumId)!
  countLimitedPingsTonight = (playerId: number, night: string) =>
    Promise.resolve(
      this.people.filter(
        (p) =>
          (p.requestedBy === 'auto' || p.requestedBy === 'command') &&
          p.playerId === playerId &&
          this.scrumOf(p).night === night,
      ).length,
    )
  countCommandUsesTonight = (userId: string, night: string) =>
    Promise.resolve(
      this.people.filter(
        (p) =>
          p.requestedBy === 'command' &&
          p.requestedByUserId === userId &&
          this.scrumOf(p).night === night,
      ).length,
    )
  getPlayerDiscordUserId = (playerId: number) =>
    Promise.resolve(this.discordIds.get(playerId) ?? null)
  private detail = (p: NewsScrumPersonRow) => ({
    ...p,
    name:
      p.displayName ??
      (p.playerId === null ? 'Guest' : (NAMES.get(p.playerId) ?? `Player ${String(p.playerId)}`)),
    scrum: this.scrumOf(p),
  })
  listPeopleToPing = () =>
    Promise.resolve(
      this.people.filter((p) => p.status === 'pinged' && p.pingedAt === null).map(this.detail),
    )
  getScrumPerson = (id: number) => {
    const p = this.people.find((x) => x.id === id)
    return Promise.resolve(p === undefined ? null : this.detail(p))
  }
  findOpenQuestionInThread = (threadId: string, userId: string) => {
    const hits = this.people.filter(
      (p) =>
        (this.scrumOf(p).threadId === threadId || p.pingMessageId === threadId) &&
        p.discordUserId === userId &&
        p.status === 'asking' &&
        p.currentQuestion !== null,
    )
    return Promise.resolve(hits.at(-1)?.id ?? null)
  }
  scrumThreadOwner = (threadId: string) =>
    Promise.resolve(
      this.people.filter((p) => p.pingMessageId === threadId).at(-1)?.discordUserId ?? null,
    )
  claimPing = (personId: number) => {
    const p = this.people.find((x) => x.id === personId)
    if (!p || p.pingedAt !== null) return Promise.resolve(false)
    p.pingedAt = NOW
    return Promise.resolve(true)
  }
  updateScrumPerson = (id: number, patch: ScrumPersonUpdate) => {
    if (Object.keys(patch).length === 0) throw new Error('No values to set')
    Object.assign(this.people.find((x) => x.id === id)!, patch)
    return Promise.resolve()
  }
  private withScrum = (p: NewsScrumPersonRow) => {
    const s = this.scrumOf(p)
    return {
      id: p.id,
      scrumId: p.scrumId,
      playerId: p.playerId,
      discordUserId: p.discordUserId,
      pingMessageId: p.pingMessageId,
      currentQuestion: p.currentQuestion,
      channelId: s.channelId,
      threadId: s.threadId ?? (p.questionsAsked > 0 ? p.pingMessageId : null),
      scrumMessageId: s.messageId,
      reporter: s.reporter,
      isTest: s.isTest,
    }
  }
  listExpiredPings = (now: Date) =>
    Promise.resolve(
      this.people
        .filter(
          (p) =>
            p.status === 'pinged' &&
            p.pingedAt !== null &&
            p.pingedAt.getTime() < now.getTime() - PRESS_ACCEPT_MS,
        )
        .map(this.withScrum),
    )
  listExpiredQuestions = (now: Date) =>
    Promise.resolve(
      this.people
        .filter(
          (p) =>
            p.status === 'asking' &&
            p.lastAskedAt !== null &&
            p.lastAskedAt.getTime() < now.getTime() - 900_000,
        )
        .map(this.withScrum),
    )
  expireScrumPerson = (id: number, from: 'pinged' | 'asking', cutoff: Date | null) => {
    const p = this.people.find((x) => x.id === id)
    const at = from === 'pinged' ? p?.pingedAt : p?.lastAskedAt
    if (!p || p.status !== from) return Promise.resolve(false)
    if (cutoff !== null && (!at || at >= cutoff)) return Promise.resolve(false)
    if (from === 'pinged') p.status = 'expired'
    else {
      p.status = 'done'
      p.currentQuestion = null
    }
    return Promise.resolve(true)
  }
  listScrumAnswers = (personId: number) =>
    Promise.resolve(
      this.answers
        .filter((a) => a.personId === personId)
        .map(({ question, answer, usability, reporter }) => ({
          question,
          answer,
          usability,
          reporter: reporter ?? null,
        })),
    )
  insertScrumAnswer = (v: NewNewsScrumAnswer) => {
    this.answerRows.push(v)
    this.answers.push({
      personId: v.personId,
      question: v.question,
      answer: v.answer,
      usability: v.usability,
      reporter: v.reporter ?? null,
      scrumId: v.scrumId,
    })
    return Promise.resolve(this.answerRows.length)
  }
  listScrumQuestions = (scrumId: number, exceptPersonId: number) =>
    Promise.resolve([
      ...this.answers
        .filter((a) => a.scrumId === scrumId && a.personId !== exceptPersonId)
        .map((a) => a.question),
      ...this.people
        .filter(
          (p) => p.scrumId === scrumId && p.id !== exceptPersonId && p.currentQuestion !== null,
        )
        .map((p) => p.currentQuestion!),
    ])
  setScrumPersonPanel = (id: number, panel: ReporterId[], targetTotal: number | null) => {
    const p = this.people.find((x) => x.id === id)
    if (!p || p.panel.length > 0) return Promise.resolve(false)
    p.panel = panel
    p.targetTotal = targetTotal
    return Promise.resolve(true)
  }
  findScrumPerson = (scrumId: number, playerId: number) =>
    Promise.resolve(
      this.people.find((p) => p.scrumId === scrumId && p.playerId === playerId) ?? null,
    )
  findScrumPersonByUser = (scrumId: number, discordUserId: string) =>
    Promise.resolve(
      this.people.find(
        (p) => p.scrumId === scrumId && p.playerId === null && p.discordUserId === discordUserId,
      ) ?? null,
    )
  setScrumThread = (scrumId: number, threadId: string) => {
    const s = this.scrums.find((x) => x.id === scrumId)!
    if (s.threadId !== null) return Promise.resolve(false)
    s.threadId = threadId
    return Promise.resolve(true)
  }
  claimScrumQuestion = (args: {
    personId: number
    questionsAsked: number
    question: string
    at: Date
  }) => {
    const p = this.people.find((x) => x.id === args.personId)
    if (
      !p ||
      p.questionsAsked !== args.questionsAsked ||
      (p.status !== 'pinged' && p.status !== 'asking')
    ) {
      return Promise.resolve(false)
    }
    p.status = 'asking'
    p.questionsAsked += 1
    p.askingFollowup = false
    p.currentQuestion = args.question
    p.lastAskedAt = args.at
    return Promise.resolve(true)
  }
  acceptScrumPerson = (personId: number, cutoff: Date, at: Date) => {
    const p = this.people.find((x) => x.id === personId)
    if (!p || p.status !== 'pinged' || p.pingedAt === null || p.pingedAt < cutoff) {
      return Promise.resolve(false)
    }
    p.status = 'asking'
    p.lastAskedAt = at
    return Promise.resolve(true)
  }
  claimScrumAnswer = (args: {
    personId: number
    questionsAsked: number
    followupsAsked: number
    at: Date
  }) => {
    const p = this.people.find((x) => x.id === args.personId)
    if (
      !p ||
      p.status !== 'asking' ||
      p.questionsAsked !== args.questionsAsked ||
      p.followupsAsked !== args.followupsAsked ||
      p.currentQuestion === null
    ) {
      return Promise.resolve(false)
    }
    p.currentQuestion = null
    p.lastAskedAt = args.at
    return Promise.resolve(true)
  }
  getPlayerForDiscordUser = (userId: string) => {
    const hit = [...this.discordIds].find(([, id]) => id === userId)
    return Promise.resolve(
      hit === undefined
        ? null
        : { playerId: hit[0], name: NAMES.get(hit[0]) ?? `Player ${String(hit[0])}` },
    )
  }
  latestScrumItem = (args: { playerId: number | null; since: Date; isTest: boolean }) => {
    const hits = this.scrums.filter((s) => {
      const item = this.items.find((i) => i.id === s.recapItemId)
      if (s.isTest !== args.isTest || !item || item.deletedAt !== null) return false
      if (item.createdAt <= args.since) return false
      return (
        args.playerId === null ||
        (s.matchId !== null && (this.played.get(s.matchId) ?? []).includes(args.playerId))
      )
    })
    return Promise.resolve(hits.at(-1)?.recapItemId ?? null)
  }
  /** Usable and joke answers as the night's quotes (T7: the person row names the speaker and the role). */
  nightPressMaterial = () =>
    Promise.resolve({
      quotes: this.answerRows
        .filter((a) => a.usability !== 'unusable')
        .map((a, i) => {
          const p = this.people.find((x) => x.id === a.personId)
          return {
            answerId: i + 1,
            playerId: a.playerId ?? null,
            name: p === undefined ? 'Guest' : this.detail(p).name,
            personRole: p?.personRole ?? ('player' as const),
            question: a.question,
            answer: a.answer,
            usability: a.usability as 'usable' | 'joke',
            reporter: a.reporter ?? ('voss' as const),
          }
        }),
      gmNotes: this.gmNotes,
    })
  monthNewsSpendUsd = () => Promise.resolve(this.spend)
  recordNewsUsage = (row: NewNewsUsage) => {
    this.usage.push(row)
    return Promise.resolve()
  }

  // ── GM controls ──
  /** The night of the newest counted game within the window; null = no game. */
  latestNight: string | null = NIGHT
  latestNightSince: Date[] = []
  roster: PressRosterEntry[] = [
    { playerId: 1, name: 'Skater A', gamertag: 'skatera99', pressLevel: 'full', aliases: [] },
    { playerId: 2, name: 'Skater B', gamertag: 'skaterb77', pressLevel: 'easy', aliases: [] },
    { playerId: 3, name: 'Goalie G', gamertag: 'goalieg1', pressLevel: 'full', aliases: [] },
    { playerId: 4, name: 'Hidden Hank', gamertag: 'hankhides', pressLevel: 'out', aliases: [] },
  ]
  /** Stored GM notes (separate from `gmNotes`, the night material). */
  noteRows: NewsGmNoteRow[] = []
  heatCalls: { heat: string; scope: string; night: string | null }[] = []
  latestPressNight = (since: Date) => {
    this.latestNightSince.push(since)
    return Promise.resolve(this.latestNight)
  }
  listPressRoster = () =>
    Promise.resolve(this.roster.map((r) => ({ ...r, aliases: [...r.aliases] })))
  insertGmNote = (v: NewNewsGmNote) => {
    const id = this.noteRows.length + 1
    this.noteRows.push({
      id,
      matchId: v.matchId ?? null,
      night: v.night,
      playerId: v.playerId ?? null,
      nickname: v.nickname ?? null,
      note: v.note,
      asksPlayer: v.asksPlayer ?? false,
      critical: v.critical ?? false,
      theme: v.theme ?? null,
      status: v.status ?? 'active',
      refusal: v.refusal ?? null,
      isTest: v.isTest ?? false,
      createdAt: NOW,
    })
    return Promise.resolve(id)
  }
  getGmNote = (id: number) => {
    // A copy, like a database read.
    const n = this.noteRows.find((x) => x.id === id)
    return Promise.resolve(n === undefined ? null : { ...n })
  }
  updateGmNote = (id: number, patch: GmNoteUpdate) => {
    if (Object.keys(patch).length === 0) throw new Error('No values to set')
    const n = this.noteRows.find((x) => x.id === id)
    if (!n || n.status === 'cancelled') return Promise.resolve(false)
    Object.assign(n, patch)
    return Promise.resolve(true)
  }
  upsertAlias = (alias: string, playerId: number) => {
    const key = alias.trim().toLowerCase()
    for (const r of this.roster) r.aliases = r.aliases.filter((a) => a !== key)
    this.roster.find((r) => r.playerId === playerId)?.aliases.push(key)
    return Promise.resolve()
  }
  scrumForMatch = (matchId: number, isTest: boolean) =>
    Promise.resolve(
      this.scrums.filter((s) => s.matchId === matchId && s.isTest === isTest).at(-1) ?? null,
    )
  countGmPingsTonight = (playerId: number, night: string, includeTest: boolean) =>
    Promise.resolve(
      this.people.filter((p) => {
        const s = this.scrumOf(p)
        return (
          p.requestedBy === 'gm' &&
          p.playerId === playerId &&
          s.night === night &&
          (!s.isTest || includeTest) &&
          !(p.status === 'expired' && p.pingedAt === null)
        )
      }).length,
    )
  expireUnpingedGmPerson = (scrumId: number, playerId: number) => {
    const p = this.people.find(
      (x) =>
        x.scrumId === scrumId &&
        x.playerId === playerId &&
        x.requestedBy === 'gm' &&
        x.status === 'pinged' &&
        x.pingedAt === null,
    )
    if (!p) return Promise.resolve(false)
    p.status = 'expired'
    return Promise.resolve(true)
  }
  // ── Fan reactions ──
  votes: { itemId: number; userId: string }[] = []
  triggers: { itemId: number; night: string; isTest: boolean }[] = []
  /** Job id -> kind, for an item's `jobKind`. */
  jobKinds = new Map<number, NewsJobKind>()
  findReactionItem = (messageId: string, mode: 'trial' | 'live') => {
    const item =
      mode === 'live'
        ? this.items.find((i) => i.discordMessageId === messageId)
        : this.items.find((i) =>
            this.mirrors.some(
              (m) => m.itemId === i.id && m.messageId === messageId && m.deletedAt === null,
            ),
          )
    if (item === undefined || item.deletedAt !== null) return Promise.resolve(null)
    const out: ReactionItem = {
      id: item.id,
      kind: item.kind,
      reporter: item.reporter,
      matchId: item.matchId,
      night: item.night,
      headline: item.headline,
      dek: item.dek,
      body: item.body,
      isTest: item.isTest,
      isCorrection: item.isCorrection,
      jobKind: item.jobId === null ? null : (this.jobKinds.get(item.jobId) ?? null),
      createdAt: item.createdAt,
    }
    return Promise.resolve(out)
  }
  insertReactionVote = (itemId: number, userId: string) => {
    if (this.votes.some((v) => v.itemId === itemId && v.userId === userId)) {
      return Promise.resolve(false)
    }
    this.votes.push({ itemId, userId })
    return Promise.resolve(true)
  }
  countReactionPeople = (itemId: number) =>
    Promise.resolve(this.votes.filter((v) => v.itemId === itemId).length)
  countReactionTriggersTonight = (night: string) =>
    Promise.resolve(this.triggers.filter((x) => x.night === night).length)
  insertReactionTrigger = (args: { itemId: number; night: string; isTest: boolean }) => {
    if (this.triggers.some((x) => x.itemId === args.itemId)) return Promise.resolve(null)
    this.triggers.push(args)
    return Promise.resolve(args.itemId)
  }
  /** T8: the test scrum methods (`TestScrumStore`): the hidden recap item and the thread check. */
  insertTestRecapItem = (args: { reporter: ReporterId; body: string }) => {
    const id = Math.max(100, ...this.items.map((i) => i.id)) + 1
    this.items.push(
      itemRow({
        id,
        reporter: args.reporter,
        body: args.body,
        matchId: null,
        night: null,
        isTest: true,
        isGameRecap: false,
        discordStatus: 'skipped',
        discordMessageId: null,
        discordChannelId: null,
        deletedAt: NOW,
      }),
    )
    return Promise.resolve(id)
  }
  deleteTestRecapItem = (id: number) => {
    this.items = this.items.filter((i) => i.id !== id)
    return Promise.resolve()
  }
  isTestScrumThread = (threadId: string) =>
    Promise.resolve(
      this.scrums.some(
        (s) =>
          s.buzzLevel === 'testscrum' &&
          (s.threadId === threadId ||
            this.people.some((p) => p.scrumId === s.id && p.pingMessageId === threadId)),
      ),
    )
  /** T5, T9: relationship rows in memory (the same fade, add and signed cap as the SQL upsert). */
  relRows: { playerId: number; reporter: ReporterId; points: number; lastEventAt: Date }[] = []
  failRelationshipWrites = false
  /** Thread ids of press threads for `isPressThread` (default: the scrums' and nothing else). */
  isPressThread = (threadId: string) =>
    Promise.resolve(this.scrums.some((x) => x.threadId === threadId || x.messageId === threadId))
  addRelationshipPoints = (args: {
    playerId: number
    reporter: ReporterId
    points: number
    at: Date
  }) => {
    if (this.failRelationshipWrites) {
      return Promise.reject(new Error('relationship table missing'))
    }
    const row = this.relRows.find(
      (r) => r.playerId === args.playerId && r.reporter === args.reporter,
    )
    if (row === undefined) {
      this.relRows.push({
        playerId: args.playerId,
        reporter: args.reporter,
        points: addedTotal(null, args.at, args.points),
        lastEventAt: args.at,
      })
    } else {
      row.points = addedTotal(row, args.at, args.points)
      row.lastEventAt = args.at
    }
    return Promise.resolve()
  }
  listRelationships = (args: { now: Date; playerIds?: readonly number[] | null }) =>
    Promise.resolve(
      this.relRows
        .filter((r) => args.playerIds == null || args.playerIds.includes(r.playerId))
        .map((r) => ({
          playerId: r.playerId,
          name: NAMES.get(r.playerId) ?? `Player ${String(r.playerId)}`,
          reporter: r.reporter,
          points: decayedPoints(r.points, r.lastEventAt, args.now),
          level: relLevelAt(r, r.reporter, args.now),
          lastEventAt: r.lastEventAt,
        }))
        .filter((r) => r.level !== 'neutral'),
    )
  setHeat = (heat: 'cool' | 'normal' | 'hot', scope: 'next' | 'night', night: string | null) => {
    this.heatCalls.push({ heat, scope, night })
    this.settings = {
      ...this.settings,
      heat,
      heatScope: scope,
      heatNight: scope === 'night' ? night : null,
    }
    return Promise.resolve()
  }
}

export interface Sent {
  reporter: ReporterId
  channelId: string
  msg: BotMessage
}

/** The post is a line of the posting reporter's own fallback pool, addressed to `userId`. */
export function isPoolLine(
  kind: FallbackKind,
  s: Sent,
  userId: string,
  name = 'Skater A',
): boolean {
  return fallbackPool(kind, s.reporter, name).some(
    (l) => s.msg.content === `<@${userId}> ${escapeMarkdown(l)}`,
  )
}

/** The default fake screen: every message is fine and insults nobody. */
export const SCREEN_OK: ScreenVerdict = { offLimits: false, insult: 'none', target: null }

export function setup(
  opts: { response?: NewsFactsResponse; model?: ModelCall; screen?: MessageScreen } = {},
) {
  const store = new FakeStore()
  const sent: Sent[] = []
  const edits: { messageId: string; msg: Partial<BotMessage> }[] = []
  const removed: string[] = []
  const threads: { channelId: string; messageId: string; name: string }[] = []
  const dms: { userId: string; content: string }[] = []
  const logs: string[] = []
  const modelCalls: unknown[] = []
  /** Every message the fake screen saw: the text and the reporter it was sent to. */
  const screened: { text: string; asker: ReporterId }[] = []
  /** FIX-G: every typing indicator asked for. */
  const typings: { reporter: ReporterId; channelId: string }[] = []
  let failSend: ((s: Sent) => boolean) | null = null
  let threadError: Error | null = null
  let n = 0
  const deps: PressDeps = {
    store,
    discord: {
      send: (reporter, channelId, msg) => {
        const s = { reporter, channelId, msg }
        if (failSend?.(s)) return Promise.reject(new Error('Discord bot HTTP 500'))
        sent.push(s)
        return Promise.resolve(`sent-${String(++n)}`)
      },
      edit: (_r, _c, messageId, msg) => {
        edits.push({ messageId, msg })
        return Promise.resolve()
      },
      remove: (_r, _c, messageId) => {
        removed.push(messageId)
        return Promise.resolve()
      },
      thread: (_r, channelId, messageId, name) => {
        threads.push({ channelId, messageId, name })
        if (threadError !== null) return Promise.reject(threadError)
        return Promise.resolve(messageId)
      },
      dm: (userId, content) => {
        dms.push({ userId, content })
        return Promise.resolve()
      },
      typing: (reporter, channelId) => {
        typings.push({ reporter, channelId })
        return Promise.resolve()
      },
    },
    fetchFacts: () => Promise.resolve(opts.response ?? oct12Response('game')),
    call:
      opts.model ??
      ((req) => {
        modelCalls.push(req)
        return Promise.reject(new Error('no model in this test'))
      }),
    screen:
      opts.screen ??
      ((text, asker) => {
        screened.push({ text, asker })
        return Promise.resolve(SCREEN_OK)
      }),
    log: (m) => logs.push(m),
    now: () => NOW,
  }
  return {
    store,
    deps,
    sent,
    edits,
    removed,
    threads,
    dms,
    logs,
    modelCalls,
    screened,
    typings,
    failSendWhen: (f: (s: Sent) => boolean) => {
      failSend = f
    },
    threadFails: (err: Error) => {
      threadError = err
    },
  }
}

/** A live recap item for the fixture game. */
export function liveRecap(store: FakeStore, id = 10): void {
  store.items.push(itemRow({ id, isGameRecap: true, reporter: 'voss' }))
}

export async function scrumWithPerson(t: ReturnType<typeof setup>, playerId = 1) {
  liveRecap(t.store)
  await runPressPass(t.deps, config('live'))
  t.store.scrums[0]!.heat = 'normal'
  const id = await t.store.insertScrumPerson({
    scrumId: 1,
    playerId,
    discordUserId: playerId === 1 ? USER_A : USER_B,
    role: 'picked',
    requestedBy: 'auto',
    pingedAt: NOW,
  })
  return id!
}

// ── Claim flow (memory step 2, C9) ───────────────────────────────────────────

/** What the fake claim store saw. With the switch OFF all of it stays empty. */
export interface ClaimRig {
  switchOn: boolean
  switchReads: number
  inserted: MemoryEventDraft[][]
  markers: { source: string; answerId: number; status: string; claims: number }[]
}

/**
 * Adds the claim-store methods to a press fake store (the `claimStoreOf` methods; the roster and
 * the spend come from the fake itself). `failOn` makes that method reject.
 */
export function withClaimStore(
  store: object,
  o: { switchOn?: boolean; failOn?: 'switch' | 'insert' | 'marker' } = {},
): ClaimRig {
  const rig: ClaimRig = { switchOn: o.switchOn ?? true, switchReads: 0, inserted: [], markers: [] }
  const methods: Pick<ClaimStore, 'claimSwitchOn' | 'insertClaimEvents' | 'markClaimRun'> = {
    claimSwitchOn: () => {
      rig.switchReads++
      return o.failOn === 'switch'
        ? Promise.reject(new Error('switch read failed'))
        : Promise.resolve(rig.switchOn)
    },
    insertClaimEvents: (d) => {
      if (o.failOn === 'insert') return Promise.reject(new Error('insert failed'))
      rig.inserted.push(d)
      return Promise.resolve({ inserted: d.length, existing: 0 })
    },
    markClaimRun: (a) => {
      if (o.failOn === 'marker') return Promise.reject(new Error('marker failed'))
      rig.markers.push(a)
      return Promise.resolve()
    },
  }
  Object.assign(store, methods)
  return rig
}

/** A claim the fake extraction model returns for the answer "I moved to defence last week." */
export const CLAIM_JSON = {
  claims: [{ statement: 'he moved to defence last week', kind: 'position', position: 'D' }],
}

/**
 * Wraps a fake model: a claim-extraction request (by its schema) is answered with `claims` (or
 * rejected when `claims` is 'throw') and recorded; every other request goes to `inner`.
 */
export function claimModel(
  inner: ModelCall,
  claims: unknown = CLAIM_JSON,
  /** The claim request waits for this before it answers (a slow model). */
  gate?: Promise<void>,
) {
  const claimReqs: Parameters<ModelCall>[0][] = []
  const call: ModelCall = (req) => {
    if (req.schema !== CLAIM_SCHEMA) return inner(req)
    claimReqs.push(req)
    if (claims === 'throw') return Promise.reject(new Error('claim model down'))
    return (gate ?? Promise.resolve()).then(() => ({
      json: claims,
      refused: false,
      model: 'claude-opus-5-5',
      usage: { input_tokens: 10, output_tokens: 5 },
    }))
  }
  return { call, claimReqs }
}
