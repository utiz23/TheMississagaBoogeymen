// Story editor wiring: the real store (db queries), Barlow's Discord reads, the bot ids and the
// recorder. The db modules are imported lazily, so a test never opens a pool and a host with bad
// config never loads them.
import {
  REPORTER_IDS,
  type FoAuthorId,
  type NewsFactsResponse,
  type ReporterId,
} from '@eanhl/db/news'
import { costUsd } from '../../news/cost.ts'
import type { ModelCall } from '../../news/writer.ts'
import { botUserIdOfToken } from '../../press/addressed.ts'
import type { Recorder } from '../../press/asker.ts'
import { CHEL_ROLE_ID, type PressConfig } from '../../press/config.ts'
import type { CookDeps } from '../../press/cook.ts'
import type { PressDeps } from '../../press/pass.ts'
import { DiscordHttpError } from '../../press/thread-join.ts'
import type { ReadDeps } from './read.ts'
import {
  createEditorRunState,
  parseFoBotIds,
  runStoryEditor,
  storyEditorMode,
  type EditorDeps,
  type EditorMode,
  type EditorResult,
  type EditorRunOptions,
  type EditorStore,
} from './run.ts'

const API = 'https://discord.com/api/v10'
const FO_IDS: readonly FoAuthorId[] = ['ray', 'bunk', 'hal', 'dot', 'sully']

/**
 * One GET with a bot token. An HTTP error throws `DiscordHttpError` (its status only); a network
 * error names its kind only. The token never reaches an error or a log line.
 */
export function discordGetJson(
  token: string,
  fetchImpl: typeof fetch = fetch,
): (path: string) => Promise<unknown> {
  return async (path) => {
    let res: Response
    try {
      res = await fetchImpl(`${API}${path}`, {
        method: 'GET',
        headers: { Authorization: `Bot ${token}` },
        signal: AbortSignal.timeout(15_000),
      })
    } catch (err: unknown) {
      throw new Error(`Discord bot request failed (${err instanceof Error ? err.name : 'Error'})`)
    }
    if (!res.ok) throw new DiscordHttpError(res.status)
    return res.json()
  }
}

/**
 * The bots' user ids, read from their tokens (no network): the reporters from `PRESS_TOKEN_*`, the
 * front office from `STORY_FO_BOT_IDS` (`ray=<id>,...`) and, when the service has them,
 * `FO_TOKEN_*`. Other bots (Sped Bot) are known by Discord's bot flag.
 */
export function storyBotIds(
  reporterTokens: Partial<Record<ReporterId, string>>,
  env: Record<string, string | undefined>,
): ReadDeps['botIds'] {
  const reporters = new Map<string, ReporterId>()
  for (const id of REPORTER_IDS) {
    const token = reporterTokens[id]
    const uid = token === undefined ? null : botUserIdOfToken(token)
    if (uid !== null) reporters.set(uid, id)
  }
  const fo = new Map<string, string>(parseFoBotIds(env['STORY_FO_BOT_IDS']))
  for (const id of FO_IDS) {
    const token = env[`FO_TOKEN_${id.toUpperCase()}`]?.trim() ?? ''
    const uid = token === '' ? null : botUserIdOfToken(token)
    if (uid !== null) fo.set(uid, id)
  }
  return { reporters, fo, others: new Set() }
}

/** Every model call as a `news_ai_usage` row (purpose write/review, ruling of Task 5). */
async function dbRecorder(): Promise<Recorder> {
  const { recordNewsUsage } = await import('@eanhl/db/queries')
  return (purpose, model, usage) =>
    recordNewsUsage({
      jobId: null,
      purpose,
      model,
      inputTokens: usage.input_tokens,
      outputTokens: usage.output_tokens,
      cacheReadTokens: usage.cache_read_input_tokens ?? 0,
      cacheWriteTokens: usage.cache_creation_input_tokens ?? 0,
      costUsd: costUsd(model, usage),
    })
}

/** The editor's store on the database. */
export async function createDbEditorStore(log: (m: string) => void): Promise<EditorStore> {
  const q = await import('@eanhl/db/queries')
  const { pressMemoryDeps } = await import('../../press/memory-db.ts')
  const { loadMemoryForWriter } = await import('../load.ts')
  const { EMPTY_ALREADY } = await import('../format.ts')
  return {
    withRunLock: (fn) => q.withEditorRunLock(fn),
    getEditorState: () => q.getEditorState(),
    updateEditorState: (p) => q.updateEditorState(p),
    addNightSpend: (night, usd) => q.addEditorNightSpend(night, usd),
    monthNewsSpendUsd: (now) => q.monthNewsSpendUsd(now),
    insertMemoryEvents: (d) => q.insertMemoryEvents(d),
    listOpenFacts: (now) => q.listMemoryEvents({ kinds: ['story_fact'], now, limit: 500 }),
    closeFact: (id, at) => q.closeStoryFact(id, at),
    addFactSource: (id, data, exp, now) => q.addStoryFactSource(id, data, exp, now),
    listNights: (since, now) => q.listClubNights(since, now),
    listTitleMembers: () => q.listTitleMembers(),
    linkedDiscordUsers: () => q.listLinkedDiscordUsers(),
    listPostedMessageIds: (days) => q.listPostedMessageIds(days),
    insertDrafts: (d) => q.insertDrafts(d),
    listDrafts: (a) => q.listDrafts(a),
    setDraftStatus: (id, from, to) => q.setDraftStatus(id, from, to),
    countAutoPosted: (night) => q.countAutoPosted(night),
    loadPressLevels: (ids) => q.loadPressLevels(ids),
    roster: async () =>
      (await q.listPressRoster()).map((r) => ({
        playerId: r.playerId,
        name: r.name,
        gamertag: r.gamertag,
        nicknames: r.aliases,
        pressLevel: r.pressLevel,
      })),
    memoryFor: (a) =>
      loadMemoryForWriter(pressMemoryDeps(log), {
        writer: 'reply', // a Discord writer: chat mood and quotes may reach it
        now: a.now,
        reporter: a.reporter,
        facts: a.facts,
        conversationPlayerId: a.playerId,
        already: EMPTY_ALREADY,
        forbiddenNames: a.forbiddenNames,
      }),
  }
}

export interface StoryEditorWiring {
  mode: EditorMode
  /** The reporters' tokens (Barlow's reads #chel and the guild members). */
  tokens: Partial<Record<ReporterId, string>>
  guildId: string
  /** #chel (the press channel in live mode). */
  channelId: string
  chelRoleId: string
  env: Record<string, string | undefined>
  call: ModelCall
  monthlyLimitUsd: number
  fetchFacts(night: string): Promise<NewsFactsResponse>
  log(m: string): void
}

/** The editor's deps on the database, or null without Barlow's token (nothing can be read). */
export async function createStoryEditorDeps(w: StoryEditorWiring): Promise<EditorDeps | null> {
  const barlow = w.tokens.barlow
  if (barlow === undefined || barlow.trim() === '') return null
  const botIds = storyBotIds(w.tokens, w.env)
  if (botIds.fo.size === 0) {
    w.log(
      '[story] no front-office bot ids (STORY_FO_BOT_IDS): front-office posts read as other bots',
    )
  }
  return {
    mode: w.mode,
    now: () => new Date(),
    log: w.log,
    read: { fetchJson: discordGetJson(barlow), botIds },
    guildId: w.guildId,
    channelId: w.channelId,
    chelRoleId: w.chelRoleId,
    call: w.call,
    record: await dbRecorder(),
    monthlyLimitUsd: w.monthlyLimitUsd,
    fetchFacts: w.fetchFacts,
    store: await createDbEditorStore(w.log),
    runState: createEditorRunState(),
  }
}

/** The memory pass's hook: one automatic editor run (at most 3 beats). Never throws. */
export function storyEditorHook(
  deps: EditorDeps,
  opts: EditorRunOptions = { origin: 'auto', direction: null, maxBeats: 3 },
): () => Promise<EditorResult> {
  return () => runStoryEditor(deps, opts)
}

/**
 * `/gm cook`'s deps in the press service (press/cook.ts): the mode from `STORY_EDITOR`, the editor
 * built by `createStoryEditorDeps` on the first cook (Barlow's token reads #chel; the press model
 * call, fact sheet and monthly limit) and kept for the process; a failed build is tried again on
 * the next cook. The drafts are read and moved with the story editor queries. Nothing opens a pool
 * before the first cook.
 */
export function pressCookDeps(
  deps: Pick<PressDeps, 'call' | 'fetchFacts' | 'log' | 'now'>,
  config: PressConfig,
  env: Record<string, string | undefined>,
): CookDeps {
  const mode = storyEditorMode(env)
  let editor: Promise<EditorDeps | null> | null = null
  return {
    mode,
    editor: () => {
      editor ??= createStoryEditorDeps({
        mode,
        tokens: config.tokens,
        guildId: config.guildId,
        channelId: config.channelId,
        chelRoleId: CHEL_ROLE_ID,
        env,
        call: deps.call,
        monthlyLimitUsd: config.monthlyLimitUsd,
        fetchFacts: (night) => deps.fetchFacts('night', night),
        log: deps.log,
      }).catch((err: unknown) => {
        editor = null
        throw err
      })
      return editor
    },
    getDraft: async (id) => (await import('@eanhl/db/queries')).getDraft(id),
    setDraftStatus: async (id, from, to) =>
      (await import('@eanhl/db/queries')).setDraftStatus(id, from, to),
    now: () => deps.now(),
    log: (m) => deps.log(m),
  }
}
