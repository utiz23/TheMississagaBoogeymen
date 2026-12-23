/**
 * Front office entry point (container `frontoffice`): the five bots Ray, Dot, Bunk, Hal and Sully.
 * Its own process, so a gateway outage or a reconnect loop never stops or delays the `discord`,
 * `news` or `press` services. The loop logic is in front-office/service.ts. Bad config (a token or
 * a channel unset) or every switch OFF (`talks_on`, `goals_on`, `deadline_on` in
 * `front_office_settings`) => log a clear line and idle: no restart loop, no Discord login, no
 * model calls. All switches default OFF.
 *
 * Env: DATABASE_URL, DISCORD_INTERNAL_TOKEN, WEB_INTERNAL_URL, ANTHROPIC_API_KEY, FO_MODE
 * (trial unless exactly `live`), FO_TOKEN_RAY|DOT|BUNK|HAL|SULLY, FO_GUILD_ID, FO_TEST_CHANNEL_ID,
 * FO_LIVE_CHANNEL_ID, FO_GM_USER_ID, FO_CHEL_ROLE_ID, FO_MODEL, FO_FAST_MODEL, FO_RAY_MODEL,
 * FO_TALK_ENGINE (`cards` unless exactly `ladder`), FO_MAX_AI_TURNS, FO_CARDS_DIR,
 * FO_POLL_INTERVAL_MS, NEWS_MONTHLY_LIMIT_USD, READY_PING_MODE (off unless exactly `trial` or `live`; the
 * "who's ready to play tonight?" ping, front-office/ready.ts). Optional: FO_TOKEN_BARLOW (Wade Barlow's signing
 * write-ups; without it Ray and Hal still post and Barlow is skipped with one log line).
 * Media scenes (task press-fo-media): FO_MEDIA_MODE (`off` unless `trial` or `live`; live needs
 * FO_MODE=live) and the reporters' PRESS_TOKEN_* (a reporter without a token never asks).
 * Story editor (plan Task 7): STORY_EDITOR (`on` only: post the front-office drafts and DM the GM
 * the waiting drafts with Post and Skip; `off` and `log` send nothing). Runs while talks are ON.
 */
import type { FoSettings } from '@eanhl/db/front-office'
import {
  announceSteps,
  barlowSenderFromEnv,
  createAnnouncer,
  type Announcer,
} from './front-office/announce.ts'
import type { GoalsRuntime } from './front-office/goals-wire.ts'
import type { FoHandlers } from './front-office/gateway.ts'
import { createDeadlineStep, type DeadlineDeps } from './front-office/deadline.ts'
import { createGoalPassStep, scoreOpenGoalsAt } from './front-office/goals-pass.ts'
import {
  attachReadyCommand,
  createReadyRuntime,
  readyStep,
  type ReadyRuntime,
} from './front-office/ready-wire.ts'
import { MEDIA_OFF_TEXT, mediaStep, type MediaRuntime } from './front-office/media-run.ts'
import { createSendDownStep, type SendDownDeps } from './front-office/send-down.ts'
import { runFoService } from './front-office/service.ts'
import { isTalkStore } from './front-office/store.ts'

const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms))
const log = (m: string): void => {
  console.log(m)
}
const debug = (m: string): void => {
  console.debug(m)
}
const reason = (err: unknown): string => (err instanceof Error ? err.message : String(err))

process.on('unhandledRejection', (err: unknown) => {
  log(`[frontoffice] unhandled rejection: ${reason(err)}`)
})

// Set once the Discord side has started (startDiscord); the goal pass does nothing before that.
let goals: GoalsRuntime | null = null
// Set once the Discord side has started: Bunk's send-down warning (task fo-send-down).
let sendDown: SendDownDeps | null = null
// Set once the Discord side has started: the talk flow's poll pass (silence nudge, idle, end).
let talks: { pass: (settings: FoSettings) => Promise<void> } | null = null
// Set once the Discord side has started: the announcement pass (Ray, Hal, Barlow; plan task F12).
let announcer: Announcer | null = null
// Set once the Discord side has started: the deadline default run (F11).
let deadline: DeadlineDeps | null = null
// Set once the Discord side has started and READY_PING_MODE is trial or live: the "who's ready" ping.
let ready: ReadyRuntime | null = null
// Set once the Discord side has started, when FO_MEDIA_MODE is trial or live: media scenes.
let media: MediaRuntime | null = null
// Set once the Discord side has started, when STORY_EDITOR=on: the story drafts pass.
let story: (() => Promise<number>) | null = null

runFoService({
  env: process.env,
  log,
  sleep,
  steps: [
    createGoalPassStep(() => goals?.deps ?? null),
    createSendDownStep(() => sendDown),
    createDeadlineStep(() => deadline),
    {
      name: 'talks',
      needs: 'talksOn',
      run: (settings) => talks?.pass(settings) ?? Promise.resolve(),
    },
    ...announceSteps(() => announcer),
    readyStep(() => ready),
    mediaStep(() => media),
    { name: 'story', needs: 'talksOn', run: () => story?.() ?? Promise.resolve() },
  ],
  // Imported after the config check so a misconfigured host never opens a DB pool.
  loadStore: async (config, onSettingsError) => {
    const { loadFoDbStore } = await import('./front-office/store.ts')
    return loadFoDbStore({ monthlyLimitUsd: config.monthlyLimitUsd, onSettingsError })
  },
  startDiscord: async (config, store) => {
    const { restFoDiscordOps } = await import('./front-office/discord-ops.ts')
    const gateway = await import('./front-office/gateway.ts')
    const deps = {
      store,
      ops: restFoDiscordOps(config, log),
      log,
      now: () => new Date(),
    }
    const { wireGoals } = await import('./front-office/goals-wire.ts')
    const wired = await wireGoals({ config, store, ops: deps.ops, log })
    goals = wired
    const { wireSendDown } = await import('./front-office/send-down.ts')
    sendDown = await wireSendDown(wired.deps)
    // The talk flow (F9): the real store has the talk methods (loadFoDbStore returns them).
    if (!isTalkStore(store)) throw new Error('the front office store has no talk methods')
    const { default: Anthropic } = await import('@anthropic-ai/sdk')
    const { anthropicModelCall } = await import('./news/writer.ts')
    const { createFoWebClient } = await import('./front-office/web.ts')
    const { createFoRuntime } = await import('./front-office/flow.ts')
    const anthropic = new Anthropic()
    const call = anthropicModelCall(anthropic, config.model)
    const flowDeps = {
      store,
      ops: deps.ops,
      web: createFoWebClient({ webBaseUrl: config.webBaseUrl, token: config.internalToken }),
      call,
      fastCall: anthropicModelCall(anthropic, config.fastModel),
      // Talk v3: Ray's decision may run on another model (FO_RAY_MODEL, e.g. claude-opus-5-5).
      rayCall:
        config.rayModel === undefined || config.rayModel === config.model
          ? call
          : anthropicModelCall(anthropic, config.rayModel),
      config,
      log,
      now: deps.now,
    }
    const runtime = createFoRuntime(flowDeps)
    talks = runtime
    // The announcements (F12): claim, then post Ray, Hal and Barlow. The roster names for the
    // name check of a line come from the cap sheet (cached 5 minutes; empty when it cannot be read).
    const { loadAnnounceStore } = await import('./front-office/announce-store.ts')
    const { makeRt } = await import('./front-office/turn.ts')
    const announceRoster = makeRt(flowDeps)
    announcer = createAnnouncer({
      store: await loadAnnounceStore(store),
      ops: deps.ops,
      sendBarlow: barlowSenderFromEnv(process.env, config.channelId),
      channelId: config.channelId,
      call,
      log,
      now: deps.now,
      rosterNames: async () => (await announceRoster.roster()).names,
    })
    // The deadline default run (F11): its own store over the F5 queries; it scores open goals first.
    const { loadDeadlineDbStore } = await import('./front-office/deadline-store.ts')
    deadline = {
      store: await loadDeadlineDbStore(),
      ops: deps.ops,
      web: createFoWebClient({ webBaseUrl: config.webBaseUrl, token: config.internalToken }),
      config,
      log,
      now: deps.now,
      scoreGoals: (at) => scoreOpenGoalsAt(wired.deps, at),
      sleep,
    }
    // The "who's ready to play tonight?" ping (task whos-ready-ping): off unless READY_PING_MODE.
    // A problem here never stops the rest of the front office from starting.
    ready = await createReadyRuntime({ env: process.env, config, log }).catch(
      (err: unknown): null => {
        log(`[frontoffice] ready ping: not running: ${reason(err)}`)
        return null
      },
    )
    // Media scenes (task press-fo-media): their own ops, locked to the media channel (the test
    // channel in trial, also when the front office itself is live).
    if (config.media !== undefined && config.media.mode !== 'off') {
      const { loadMediaStore } = await import('./front-office/media-store.ts')
      const { createMediaRuntime, mediaPosterFor, postScene } =
        await import('./front-office/media-run.ts')
      const { foRecorder, spendGate } = await import('./front-office/spend.ts')
      const poster = mediaPosterFor(
        config,
        restFoDiscordOps({ ...config, channelId: config.media.channelId }, log),
        sleep,
      )
      if (poster !== null) {
        media = createMediaRuntime({
          media: config.media,
          gmUserId: config.gmUserId,
          store: await loadMediaStore(),
          call,
          gate: (estimate) => spendGate({ store, now: deps.now }, null, estimate, { phase: 'new' }),
          record: foRecorder(store),
          post: (scene) => postScene(poster, scene),
          log,
          now: deps.now,
        })
        log(`[frontoffice] media scenes on (${config.media.mode})`)
      }
    } else if (config.media !== undefined && config.media.problems.length > 0) {
      log(`[frontoffice] media scenes off: ${config.media.problems.join('; ')}`)
    }
    // Story editor drafts (plan Task 7): the buttons always answer (an old DM still works); the
    // pass (posts and DMs) runs only with STORY_EDITOR=on. A setup failure turns them off and never
    // stops the rest of the front office from starting.
    let onStory: FoHandlers['onStory']
    try {
      const storyQ = await import('@eanhl/db/queries')
      const { foStoryDraftPass, restDmOperator, storyButtonHandler } =
        await import('./front-office/story-drafts.ts')
      const { storyEditorMode } = await import('./memory/editor/run.ts')
      const storyDrafts = {
        listDrafts: storyQ.listDrafts,
        setDraftStatus: storyQ.setDraftStatus,
      }
      const storyMode = storyEditorMode(process.env)
      const foLive = config.mode === 'live'
      onStory = storyButtonHandler({
        mode: storyMode,
        foLive,
        getDraft: (id) => storyQ.getDraft(id),
        setDraftStatus: storyQ.setDraftStatus,
      })
      if (storyMode === 'on') {
        const dmOperator = restDmOperator(config.tokens.ray, config.gmUserId)
        story = () =>
          foStoryDraftPass({
            ...storyDrafts,
            foLive,
            loadPressLevels: (ids) => storyQ.loadPressLevels(ids),
            roster: async () =>
              (await storyQ.listPressRoster()).map((r) => ({
                playerId: r.playerId,
                name: r.name,
                gamertag: r.gamertag,
                nicknames: r.aliases,
                pressLevel: r.pressLevel,
              })),
            postAs: (bot, body) => deps.ops.send(bot, config.channelId, body),
            dmOperator,
            saveFact: async (e) => {
              await storyQ.insertMemoryEvents([e])
            },
            now: deps.now,
            log,
          })
        log('[frontoffice] story drafts on')
      } else if (storyMode === 'log') {
        log('[frontoffice] story drafts: log mode, nothing posts and no DM')
      }
    } catch (err: unknown) {
      log(`[frontoffice] story drafts: off (setup failed: ${reason(err)})`)
    }
    const route = gateway.createFoRouter({
      deps,
      config,
      debug,
      handlers: {
        ...gateway.SKELETON_HANDLERS,
        ...runtime.handlers,
        onGoalAccept: (ctx, r) =>
          wired.interactions.onAccept({ userId: ctx.userId, goalId: r.goalId }),
        onMedia: async (ctx, options) => ({
          text: media === null ? MEDIA_OFF_TEXT : await media.onCommand(ctx.userId, options),
        }),
        ...(onStory === undefined ? {} : { onStory }),
      },
    })
    const clients = await gateway.startFoClients(config, log)
    for (const client of clients.values()) gateway.attachFoRouter(client, route)
    const bunk = clients.get('bunk')
    if (ready !== null && bunk !== undefined) {
      attachReadyCommand(bunk, {
        guildId: config.guildId,
        gmUserId: config.gmUserId,
        runtime: ready,
        log,
      })
    }
    const ray = clients.get('ray')
    if (ray !== undefined) {
      gateway.registerFoCommands(ray, config.guildId, log, { media: media !== null })
      gateway.attachFoMessages(
        ray,
        gateway.createFoMessageRouter({
          deps,
          config,
          debug,
          handler: runtime.message,
          onFrozen: runtime.frozenNote,
          goalMessages: (m) => wired.interactions.onMessage(m),
        }),
      )
    }
  },
}).catch((err: unknown) => {
  console.error('[frontoffice] fatal:', reason(err))
  process.exit(1)
})
