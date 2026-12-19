/**
 * Discord poster entry point. Non-overlapping loop (async wait, like the
 * worker). Reads match data only through the web app's internal routes and
 * writes only its discord_* tables. Bad config ⇒ log once and idle (no restart loop,
 * no posts).
 *
 * Env: DATABASE_URL, DISCORD_WEBHOOK_URL, DISCORD_INTERNAL_TOKEN,
 * WEB_INTERNAL_URL, DISCORD_DRY_RUN, DISCORD_SITE_URL, DISCORD_OUT_DIR,
 * DISCORD_POLL_INTERVAL_MS, DISCORD_RENDER_TIMEOUT_MS, DISCORD_NIGHT_CARD (1 = the night card
 * pass; anything else = off), NIGHT_CALL_CHECK (`log` = compare the clock rule with the call rule in
 * the log; `on` = the call rule decides; anything else = off).
 */
import { loadConfig } from './config.ts'

const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms))
const log = (m: string) => console.log(`[discord] ${m}`)

async function main(): Promise<void> {
  const loaded = loadConfig(process.env)
  if (!loaded.ok) {
    log(`not posting: ${loaded.problems.join('; ')}`)
    for (;;) await sleep(3_600_000)
  }
  const config = loaded.config
  // Imported after the config check so a misconfigured host never opens a DB pool.
  const { listStuckDiscordPosts, listStuckNightPosts, getClubFinalsBadge } =
    await import('@eanhl/db/queries')
  const { dbStore, dbUnlockStore, dbNightStore, dbNightCallPort } = await import('./store.ts')
  const { createNightCall } = await import('./night-call.ts')
  const { runPosterCycle, WINDOW_MS, BATCH_LIMIT } = await import('./cycle.ts')
  const { runUnlockCycle, UNLOCK_LIMIT } = await import('./cycle-unlocks.ts')
  const { runNightCycle, NIGHT_BATCH_LIMIT } = await import('./cycle-night.ts')
  const { fetchGameResult, fetchNightCard, fetchUnlock } = await import('./web-client.ts')
  const { renderLineup, renderNight, renderUnlock } = await import('./render.ts')
  const { sendWebhook, deleteWebhookMessage } = await import('./webhook.ts')
  const { writeDryRunFiles } = await import('./dry-run.ts')

  const stuck = await listStuckDiscordPosts(new Date(Date.now() - 10 * 60_000))
  if (stuck.length > 0) log(`left pending by an earlier crash (not retried): ${stuck.join(', ')}`)
  if (config.nightCard) {
    const stuckNight = await listStuckNightPosts(new Date(Date.now() - 10 * 60_000))
    if (stuckNight.length > 0) {
      log(`night cards left pending by an earlier crash (not retried): ${stuckNight.join(', ')}`)
    }
  }
  log(
    `started (${config.dryRun ? 'DRY RUN' : 'live'}), every ${String(config.pollIntervalMs)}ms, night card ${config.nightCard ? 'on' : 'off'}`,
  )
  // The call check (NIGHT_CALL_CHECK): with `off` this is undefined and nothing new is read.
  const call =
    config.nightCallCheck === 'off' ? undefined : createNightCall({ port: dbNightCallPort, log })
  if (call !== undefined) log(`night call check: ${config.nightCallCheck}`)

  const web = { webBaseUrl: config.webBaseUrl, token: config.internalToken }
  for (;;) {
    const start = Date.now()
    try {
      const s = await runPosterCycle(
        {
          store: dbStore,
          fetchGameResult: (matchId) => fetchGameResult({ ...web, matchId }),
          renderCards: (matchId) =>
            renderLineup({ ...web, matchId, timeoutMs: config.renderTimeoutMs }),
          clubFinals: (matchId) => getClubFinalsBadge(matchId),
          send: (payload, image) => {
            if (config.webhookUrl === null) throw new Error('no webhook configured')
            return sendWebhook(config.webhookUrl, payload, image)
          },
          writeDryRun: async (matchId, payload, image) => {
            log(`dry run → ${await writeDryRunFiles(config.outDir, matchId, payload, image)}`)
          },
          log,
          now: () => new Date(),
        },
        {
          dryRun: config.dryRun,
          siteUrl: config.siteUrl,
          windowMs: WINDOW_MS,
          batchLimit: BATCH_LIMIT,
        },
      )
      if (s.posted + s.failed + s.dryRun > 0) log(`cycle: ${JSON.stringify(s)}`)
      // Unlocks after games: a game's post always comes before its card changes.
      const u = await runUnlockCycle(
        {
          store: dbUnlockStore,
          fetchUnlock: (eventId) => fetchUnlock({ ...web, eventId }),
          render: (eventId, graphic) =>
            renderUnlock({ ...web, eventId, graphic, timeoutMs: config.renderTimeoutMs }),
          send: (payload, image) => {
            if (config.webhookUrl === null) throw new Error('no webhook configured')
            return sendWebhook(config.webhookUrl, payload, image)
          },
          writeDryRun: async (key, payload, image) => {
            log(`dry run → ${await writeDryRunFiles(config.outDir, key, payload, image)}`)
          },
          pause: sleep,
          log,
          now: () => new Date(),
        },
        {
          dryRun: config.dryRun,
          siteUrl: config.siteUrl,
          windowMs: WINDOW_MS,
          batchLimit: UNLOCK_LIMIT,
        },
      )
      if (u.posted + u.failed + u.dryRun > 0) log(`unlock cycle: ${JSON.stringify(u)}`)
      // The night card after games and unlocks (DISCORD_NIGHT_CARD=1; off = the pass does nothing).
      const n = await runNightCycle(
        {
          store: dbNightStore,
          fetchNightCard: (night, soFar) => fetchNightCard({ ...web, night, soFar }),
          render: (night, soFar) =>
            renderNight({ ...web, night, soFar, timeoutMs: config.renderTimeoutMs }),
          send: (payload, image) => {
            if (config.webhookUrl === null) throw new Error('no webhook configured')
            return sendWebhook(config.webhookUrl, payload, image)
          },
          deleteMessage: (messageId) => {
            if (config.webhookUrl === null) throw new Error('no webhook configured')
            return deleteWebhookMessage(config.webhookUrl, messageId)
          },
          writeDryRun: async (key, payload, image) => {
            log(`dry run → ${await writeDryRunFiles(config.outDir, key, payload, image)}`)
          },
          log,
          now: () => new Date(),
          ...(call === undefined ? {} : { call }),
        },
        {
          enabled: config.nightCard,
          callCheck: config.nightCallCheck,
          dryRun: config.dryRun,
          siteUrl: config.siteUrl,
          batchLimit: NIGHT_BATCH_LIMIT,
        },
      )
      if (n.posted + n.failed + n.dryRun + n.skipped > 0) log(`night cycle: ${JSON.stringify(n)}`)
    } catch (err: unknown) {
      log(`cycle error: ${err instanceof Error ? err.message : String(err)}`)
    }
    await sleep(Math.max(0, config.pollIntervalMs - (Date.now() - start)))
  }
}

main().catch((err: unknown) => {
  console.error('[discord] fatal:', err)
  process.exit(1)
})
