import { FO_LIMITS } from '@eanhl/db/front-office'
import type { settingsFromRow } from '@eanhl/db/queries'
import type { DossierSource } from './cards/dossier-load.ts'
import type {
  AcceptedBy,
  AcceptResult,
  CountedGame,
  ExecResult,
  FoClubSeason,
  FoContract,
  FoPlayer,
  FoSettings,
  FoStore,
  FoUsageRow,
  GoalRow,
  NegotiationPatch,
  NegotiationRow,
  NewNegotiation,
  OpenResult,
  Origin,
  SetSheetResult,
  Sheet,
  SpendKind,
  TurnRow,
} from '@eanhl/db/front-office'

/**
 * The service's database side. It is a thin layer over the F5 query functions
 * (`packages/db/src/queries/front-office*.ts`), which are injected (`FoQueryFns`), so the logic and
 * the failure behavior are tested with no database. `loadFoDbStore` is the only place that opens
 * the pool; the entry point calls it after the config check, so a misconfigured host never opens one.
 *
 * `FoServiceStore` is what the skeleton (guards, gateway routers, spend gate) needs. `FoTalkStore`
 * adds what the turn handler (F9) needs. The real store implements both.
 */

/** A tagged-template SQL runner: the postgres client of `@eanhl/db`, or a fake in a test (used by the announcement store). */
export type SqlRunner = (
  strings: TemplateStringsArray,
  ...values: unknown[]
) => PromiseLike<Record<string, unknown>[]>

/** One talk as the poll pass reads it: no snapshot (the pass needs none). */
export type TalkPassRow = Omit<NegotiationRow, 'snapshot'>

export type FoServiceStore = Pick<
  FoStore,
  | 'getSettings'
  | 'getNegotiationByThread'
  | 'recordSpend'
  | 'recordNewsUsage'
  | 'spentOnRef'
  | 'spentSince'
  | 'newsMonthSpend'
> & {
  /** The players.id of the member who owns a Discord user id; null for a guest or a bot. */
  playerIdOfDiscordUser(userId: string): Promise<number | null>
  /**
   * Both rows of one model call in ONE transaction (the F5 `recordSpendAndUsage`). Optional: the
   * recorder uses it when the store has it, else it writes the two rows one by one.
   */
  recordSpendAndUsage?(a: {
    kind: SpendKind
    refId: number | null
    usage: FoUsageRow
  }): Promise<void>
}

/** The store of the turn handler: the skeleton's methods plus the talk, goal and deal methods. */
export type FoTalkStore = FoServiceStore &
  Pick<
    FoStore,
    | 'getNegotiation'
    | 'findLiveNegotiation'
    | 'updateNegotiation'
    | 'cancelUnstartedTalk'
    | 'openNegotiation'
    | 'setSheet'
    | 'acceptSheet'
    | 'appendTurn'
    | 'listTurns'
    | 'executeAgreedDeal'
    | 'getClubSeason'
    | 'getPlayer'
    | 'getApprovedContract'
    | 'getCoachWord'
    | 'listGoalsFor'
    | 'listCountedGames'
    | 'audit'
  > & {
    /** Recent talks for the poll pass (silence nudge, idle, end at patience 0). */
    listTalksForPass(): Promise<TalkPassRow[]>
  } & DossierReads

/**
 * Talk v3: the extra reads of the player dossier. All optional: a store without them (the
 * simulator's, a test's) gives a dossier without those parts.
 */
export type DossierReads = Pick<
  DossierSource,
  | 'getPositionSplit'
  | 'listClubGroupNorms'
  | 'getTeamRecordSplit'
  | 'listStorylinesFor'
  | 'listClaimsFor'
  | 'listPressRelationsFor'
>

/** True when a service store also has the talk methods (the real one does; a skeleton fake may not). */
export function isTalkStore(store: FoServiceStore): store is FoTalkStore {
  const s = store as Partial<FoTalkStore>
  return (
    typeof s.openNegotiation === 'function' &&
    typeof s.executeAgreedDeal === 'function' &&
    typeof s.listTalksForPass === 'function'
  )
}

/** Every switch OFF: what a missing row, a missing column or a failed read means (design 9). */
export const SETTINGS_ALL_OFF: FoSettings = Object.freeze({
  talksOn: false,
  goalsOn: false,
  deadlineOn: false,
  talkCapUsd: FO_LIMITS.talkCapUsd,
  monthCapUsd: FO_LIMITS.monthCapUsd,
  roundCap: FO_LIMITS.roundCap,
})

/**
 * The F5 functions the store calls. Each takes its own `now` and database default; the real
 * binding is in `loadFoDbStore`. A test passes fakes.
 */
export interface FoQueryFns {
  /** The settings row; THROWS on a read error (the store turns that into all OFF). */
  readSettings(): Promise<FoSettings>
  getNegotiationByThread(threadId: string): Promise<NegotiationRow | null>
  getNegotiation(id: number): Promise<NegotiationRow | null>
  findLiveNegotiation(
    playerId: number,
    clubSeasonId: number,
    origin: Origin,
  ): Promise<NegotiationRow | null>
  openTalk(n: NewNegotiation, now: Date): Promise<OpenResult>
  updateNegotiation(id: number, patch: NegotiationPatch, now: Date): Promise<NegotiationRow>
  cancelUnstartedTalk(a: { talkId: number; reason: string }, now: Date): Promise<boolean>
  setSheet(
    a: { talkId: number; version: number; sheet: Sheet; hash: string },
    now: Date,
  ): Promise<SetSheetResult>
  acceptSheet(
    a: { talkId: number; userId: string; version: number; hash: string },
    now: Date,
  ): Promise<AcceptResult>
  recordTurn(t: Omit<TurnRow, 'createdAt'>, now: Date): Promise<void>
  listTurns(negotiationId: number): Promise<TurnRow[]>
  executeAgreedDeal(a: { talkId: number; acceptedBy?: AcceptedBy }, now: Date): Promise<ExecResult>
  getClubSeason(now: Date): Promise<FoClubSeason | null>
  getFoPlayer(playerId: number): Promise<FoPlayer | null>
  getFoApprovedContract(playerId: number): Promise<FoContract | null>
  getCoachWord(playerId: number): Promise<-1 | 0 | 1>
  listGoalsFor(playerId: number, clubSeasonId: number): Promise<GoalRow[]>
  /** Counted games of a player in the active title from an instant on (talk v2: his own numbers this season). */
  listCountedGames(playerId: number, fromIso: string): Promise<CountedGame[]>
  recordSpend(a: { kind: SpendKind; refId: number | null; usd: number }, now: Date): Promise<void>
  recordSpendAndUsage(
    a: { kind: SpendKind; refId: number | null; usage: FoUsageRow },
    now: Date,
  ): Promise<void>
  recordFoNewsUsage(row: FoUsageRow, now: Date): Promise<void>
  spentOnRef(kind: SpendKind, refId: number): Promise<number>
  spentSince(sinceIso: string): Promise<number>
  auditFo(entry: { kind: string; target: string; summary: string }, now: Date): Promise<void>
  listNegotiationsAdmin(limit: number): Promise<TalkPassRow[]>
  /** Talk v3: the dossier's extra reads (optional; see `DossierReads`). */
  dossier?: DossierReads
}

export interface FoServiceStoreDeps {
  q: FoQueryFns
  /** The month's news spend in USD (all desks, UTC month): `monthNewsSpendUsd` of the queries. */
  monthNewsSpendUsd(now: Date): Promise<number>
  /** The sender lookup: `getPlayerForDiscordUser` of the queries. */
  playerForDiscordUser(userId: string): Promise<{ playerId: number } | null>
  /** The shared news limit (`NEWS_MONTHLY_LIMIT_USD`). */
  monthlyLimitUsd: number
  now?: () => Date
  /** A failed settings read: the error name only (the store returns all OFF). */
  onSettingsError?: (errorName: string) => void
}

type SettingsRow = NonNullable<Parameters<typeof settingsFromRow>[0]>

/** The service's store over the injected F5 queries. */
export function createFoServiceStore(deps: FoServiceStoreDeps): FoTalkStore {
  const { q } = deps
  const now = deps.now ?? (() => new Date())
  return {
    async getSettings() {
      try {
        return await q.readSettings()
      } catch (err: unknown) {
        deps.onSettingsError?.(err instanceof Error ? err.name : 'Error')
        return { ...SETTINGS_ALL_OFF }
      }
    },

    getNegotiationByThread: (threadId) => q.getNegotiationByThread(threadId),
    getNegotiation: (id) => q.getNegotiation(id),
    findLiveNegotiation: (playerId, clubSeasonId, origin) =>
      q.findLiveNegotiation(playerId, clubSeasonId, origin),
    openNegotiation: (n) => q.openTalk(n, now()),
    updateNegotiation: (id, patch) => q.updateNegotiation(id, patch, now()),
    cancelUnstartedTalk: (talkId, reason) => q.cancelUnstartedTalk({ talkId, reason }, now()),
    setSheet: (a) => q.setSheet(a, now()),
    acceptSheet: (a) => q.acceptSheet(a, now()),
    appendTurn: (t) => q.recordTurn(t, now()),
    listTurns: (id) => q.listTurns(id),
    executeAgreedDeal: (id, acceptedBy) => q.executeAgreedDeal({ talkId: id, acceptedBy }, now()),
    getClubSeason: () => q.getClubSeason(now()),
    getPlayer: (id) => q.getFoPlayer(id),
    getApprovedContract: (id) => q.getFoApprovedContract(id),
    getCoachWord: (id) => q.getCoachWord(id),
    listGoalsFor: (playerId, clubSeasonId) => q.listGoalsFor(playerId, clubSeasonId),
    listCountedGames: (playerId, fromIso) => q.listCountedGames(playerId, fromIso),
    audit: (kind, detail) => {
      const d = detail as { target?: unknown; summary?: unknown }
      return q.auditFo(
        {
          kind,
          target: typeof d.target === 'string' ? d.target : '',
          summary: typeof d.summary === 'string' ? d.summary : '',
        },
        now(),
      )
    },
    listTalksForPass: () => q.listNegotiationsAdmin(200),
    ...(q.dossier ?? {}),

    recordSpend: (row) => q.recordSpend(row, now()),
    recordNewsUsage: (row) => q.recordFoNewsUsage(row, now()),
    recordSpendAndUsage: (a) => q.recordSpendAndUsage(a, now()),
    spentOnRef: (kind: SpendKind, refId: number) => q.spentOnRef(kind, refId),
    spentSince: (sinceIso) => q.spentSince(sinceIso),

    async newsMonthSpend() {
      return { usd: await deps.monthNewsSpendUsd(now()), limitUsd: deps.monthlyLimitUsd }
    },

    async playerIdOfDiscordUser(userId) {
      const p = await deps.playerForDiscordUser(userId)
      return p === null ? null : p.playerId
    },
  }
}

/**
 * The real store: opens the database pool (the import of `@eanhl/db` needs `DATABASE_URL`). Called
 * by the entry point only after the config check.
 */
export async function loadFoDbStore(args: {
  monthlyLimitUsd: number
  onSettingsError?: (errorName: string) => void
}): Promise<FoTalkStore> {
  const m = await import('@eanhl/db/queries')
  const db = m.foDb()
  const q: FoQueryFns = {
    readSettings: async () =>
      m.settingsFromRow((await db.execute<SettingsRow>(m.settingsSql()))[0]),
    getNegotiationByThread: (id) => m.getNegotiationByThread(id, db),
    getNegotiation: (id) => m.getNegotiation(id, db),
    findLiveNegotiation: (p, s, o) => m.findLiveNegotiation(p, s, o, db),
    openTalk: (n, now) => m.openTalk(n, now, db),
    updateNegotiation: (id, patch, now) => m.updateNegotiation(id, patch, now, db),
    cancelUnstartedTalk: (a, now) => m.cancelUnstartedTalk(a, now, db),
    setSheet: (a, now) => m.setSheet(a, now, db),
    acceptSheet: (a, now) => m.acceptSheet(a, now, db),
    recordTurn: (t, now) => m.recordTurn(t, now, db),
    listTurns: (id) => m.listTurns(id, db),
    executeAgreedDeal: (a, now) => m.executeAgreedDeal(a, now, db),
    getClubSeason: (now) => m.getClubSeason(now, db),
    getFoPlayer: (id) => m.getFoPlayer(id, db),
    getFoApprovedContract: (id) => m.getFoApprovedContract(id, db),
    getCoachWord: (id) => m.getCoachWord(id, db),
    listGoalsFor: (p, s) => m.listGoalsFor(p, s, db),
    listCountedGames: (p, iso) => m.listCountedGames(p, iso, db),
    recordSpend: (a, now) => m.recordSpend(a, now, db),
    recordSpendAndUsage: (a, now) => m.recordSpendAndUsage(a, now, db),
    recordFoNewsUsage: (row, now) => m.recordFoNewsUsage(row, now, db),
    spentOnRef: (k, id) => m.spentOnRef(k, id, db),
    spentSince: (iso) => m.spentSince(iso, db),
    auditFo: (entry, now) => m.auditFo(entry, now, db),
    listNegotiationsAdmin: async (limit) =>
      (await m.listNegotiationsAdmin(limit, db)).map(
        ({ gamertag: _g, name: _n, overrideNote: _o, ...row }) => row,
      ),
    // Talk v3: what the player dossier reads besides the talk's own data. Read only.
    dossier: {
      getPositionSplit: (playerId) => m.getPositionSplit(playerId, undefined, db),
      listClubGroupNorms: (excludePlayerId) => m.listClubGroupNorms(excludePlayerId, db),
      getTeamRecordSplit: (playerId) => m.getTeamRecordSplit(playerId, db),
      listStorylinesFor: async (playerId, now) =>
        (await m.listMemoryStorylines({ now, activeOnly: true, playerIds: [playerId] }))
          .sort((a, b) => b.importance - a.importance)
          .slice(0, 4)
          .map((s) => ({ title: s.title, angle: s.angle })),
      listClaimsFor: async (playerId, now) =>
        (await m.listMemoryEvents({ playerIds: [playerId], kinds: ['claim'], now, limit: 8 }))
          .filter((e) => e.trust !== 'rejected')
          .slice(0, 4)
          .map((e) => ({ text: e.summary, trust: e.trust })),
      listPressRelationsFor: async (playerId, now) =>
        (await m.listRelationships({ now, playerIds: [playerId] }))
          .filter((r) => r.level !== 'neutral')
          .slice(0, 6)
          .map((r) => ({ who: r.reporter, level: r.level })),
    },
  }
  return createFoServiceStore({
    q,
    monthNewsSpendUsd: m.monthNewsSpendUsd,
    playerForDiscordUser: m.getPlayerForDiscordUser,
    monthlyLimitUsd: args.monthlyLimitUsd,
    ...(args.onSettingsError === undefined ? {} : { onSettingsError: args.onSettingsError }),
  })
}
