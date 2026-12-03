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
 * FO_LIVE_CHANNEL_ID, FO_GM_USER_ID, FO_CHEL_ROLE_ID, FO_MODEL, FO_FAST_MODEL,
 * FO_POLL_INTERVAL_MS, NEWS_MONTHLY_LIMIT_USD.
 */
import type { FoSettings } from '@eanhl/db/front-office'
import type { GoalsRuntime } from './front-office/goals-wire.ts'
import { createGoalPassStep } from './front-office/goals-pass.ts'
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
// Set once the Discord side has started: the talk flow's poll pass (silence nudge, idle, end).
let talks: { pass: (settings: FoSettings) => Promise<void> } | null = null

runFoService({
  env: process.env,
  log,
  sleep,
  steps: [
    createGoalPassStep(() => goals?.deps ?? null),
    {
      name: 'talks',
      needs: 'talksOn',
      run: (settings) => talks?.pass(settings) ?? Promise.resolve(),
    },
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
    // The talk flow (F9): the real store has the talk methods (loadFoDbStore returns them).
    if (!isTalkStore(store)) throw new Error('the front office store has no talk methods')
    const { default: Anthropic } = await import('@anthropic-ai/sdk')
    const { anthropicModelCall } = await import('./news/writer.ts')
    const { createFoWebClient } = await import('./front-office/web.ts')
    const { createFoRuntime } = await import('./front-office/flow.ts')
    const anthropic = new Anthropic()
    const runtime = createFoRuntime({
      store,
      ops: deps.ops,
      web: createFoWebClient({ webBaseUrl: config.webBaseUrl, token: config.internalToken }),
      call: anthropicModelCall(anthropic, config.model),
      fastCall: anthropicModelCall(anthropic, config.fastModel),
      config,
      log,
      now: deps.now,
    })
    talks = runtime
    const route = gateway.createFoRouter({
      deps,
      config,
      debug,
      handlers: {
        ...gateway.SKELETON_HANDLERS,
        ...runtime.handlers,
        onGoalAccept: (ctx, r) =>
          wired.interactions.onAccept({ userId: ctx.userId, goalId: r.goalId }),
      },
    })
    const clients = await gateway.startFoClients(config, log)
    for (const client of clients.values()) gateway.attachFoRouter(client, route)
    const ray = clients.get('ray')
    if (ray !== undefined) {
      gateway.registerFoCommands(ray, config.guildId, log)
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
