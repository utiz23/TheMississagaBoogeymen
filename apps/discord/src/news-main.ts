/**
 * News desk entry point (container `news`). Same shape as index.ts, but a
 * separate process: a news error can never stop or delay the game-result and
 * unlock posts of the `discord` service. Non-overlapping loop (async wait).
 * Reads match data only through the web app's internal news routes and
 * writes only its news_* tables. Bad config ⇒ log once and idle (no restart
 * loop, no posts, no Claude calls).
 *
 * Env: DATABASE_URL, NEWS_WEBHOOK_URL, DISCORD_INTERNAL_TOKEN, WEB_INTERNAL_URL,
 * DISCORD_SITE_URL, NEWS_DRY_RUN, NEWS_OUT_DIR, NEWS_POLL_INTERVAL_MS,
 * NEWS_MODEL, NEWS_MONTHLY_LIMIT_USD, ANTHROPIC_API_KEY, NEWS_TEST_WEBHOOK_URL
 * (test mode only: a copy of each message goes to that channel), NEWS_MEMORY_PASS
 * (1 = write the bot-memory journal and storylines, default off), NIGHT_CALL_CHECK (`on` = the recap
 * article waits for the call rule of the night card; anything else = the clock rule). With
 * PRESS_MODE=live the posts go out as the reporters' bots (PRESS_TOKEN_*,
 * PRESS_* channel IDs) instead of the webhook (news/delivery.ts). STORY_EDITOR (`off` default, `log`,
 * `on`): the story editor reads #chel inside the memory pass (needs NEWS_MEMORY_PASS=1 and
 * PRESS_MODE=live: Barlow's token reads); STORY_FO_BOT_IDS (`ray=<id>,bunk=<id>,...`) names the
 * front-office bots so their posts count as story facts. With STORY_EDITOR=on (and NEWS_DRY_RUN=0,
 * PRESS_MODE=live) each loop posts the queued and approved reporter drafts as their bots.
 */
import { nightCallMode } from './config.ts'
import { loadNewsConfig } from './news/config.ts'
import { CHEL_ROLE_ID } from './press/config.ts'

const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms))
const log = (m: string) => console.log(`[news] ${m}`)
/** Test-channel copies are spaced out (Discord webhooks allow about 5 per 2 s). */
const TEST_SEND_GAP_MS = 1500
/** The memory pass runs at most this often. */
const MEMORY_PASS_GAP_MS = 30 * 60 * 1000

async function main(): Promise<void> {
  const loaded = loadNewsConfig(process.env)
  if (!loaded.ok) {
    log(`not writing: ${loaded.problems.join('; ')}`)
    for (;;) await sleep(3_600_000)
  }
  const config = loaded.config
  // Imported after the config check so a misconfigured host never opens a DB pool.
  const { deleteTestNewsItems } = await import('@eanhl/db/queries')
  const { default: Anthropic } = await import('@anthropic-ai/sdk')
  const { newsDbStore } = await import('./news/store.ts')
  const { runNewsCycle, createNewsCycleState } = await import('./news/cycle.ts')
  const { fetchNewsFacts } = await import('./news/web-client.ts')
  const { anthropicModelCall } = await import('./news/writer.ts')
  const { newsDelivery } = await import('./news/delivery.ts')
  const { sendWebhook } = await import('./webhook.ts')
  const { writeDryRunFiles } = await import('./dry-run.ts')
  const { testModePayload } = await import('./news/messages.ts')
  const { runMemoryPass, memoryPassEnabled, createDbMemoryStore } = await import('./memory/pass.ts')
  const { storyEditorMode } = await import('./memory/editor/run.ts')

  if (!config.dryRun) {
    // Release step: nothing written in test mode is ever published (jobs are kept, R8).
    const removed = await deleteTestNewsItems()
    log(`live mode: removed ${String(removed)} test item(s)`)
  }
  log(
    `started (${config.dryRun ? 'DRY RUN' : 'live'}, ${config.bots === null ? 'webhook' : 'reporter bots'}), model ${config.model}, limit ${String(config.monthlyLimitUsd)} USD/month, every ${String(config.pollIntervalMs)}ms`,
  )

  if (nightCallMode(process.env) !== 'off') log(`night call check: ${nightCallMode(process.env)}`)
  // Reads ANTHROPIC_API_KEY from the environment; the key is never logged.
  const writer = anthropicModelCall(new Anthropic(), config.model)
  const web = { webBaseUrl: config.webBaseUrl, token: config.internalToken }
  const state = createNewsCycleState()
  const { send, remove } = newsDelivery({ webhookUrl: config.webhookUrl, bots: config.bots, log })
  // Bot memory (migration 0091): writes the journal and storylines only. Off unless
  // NEWS_MEMORY_PASS=1; at most once per 30 minutes. It never throws into this loop.
  const memoryOn = memoryPassEnabled(process.env)
  let memoryStore: Awaited<ReturnType<typeof createDbMemoryStore>> | null = null
  let lastMemoryPass = 0
  if (memoryOn) log('memory pass: on')
  // Story editor (migration 0099): inside the memory pass, after its claim check. Off unless
  // STORY_EDITOR=log|on. It never throws into the pass; `log` posts and DMs nothing.
  const editorMode = storyEditorMode(process.env)
  let editor: (() => Promise<unknown>) | undefined
  if (editorMode !== 'off') {
    if (!memoryOn) log('story editor: off (it runs inside the memory pass: NEWS_MEMORY_PASS=1)')
    else if (config.bots === null)
      log('story editor: off (it reads #chel as Barlow: PRESS_MODE=live)')
    else {
      // a setup failure (a db import) turns the editor off; it never stops the news desk
      try {
        const { createStoryEditorDeps, storyEditorHook } =
          await import('./memory/editor/db-store.ts')
        const editorDeps = await createStoryEditorDeps({
          mode: editorMode,
          tokens: config.bots.tokens,
          guildId: config.bots.guildId,
          channelId: config.bots.channelId,
          chelRoleId: CHEL_ROLE_ID,
          env: process.env,
          call: writer,
          monthlyLimitUsd: config.monthlyLimitUsd,
          fetchFacts: (night) => fetchNewsFacts({ ...web, kind: 'night', key: night }),
          log,
        })
        if (editorDeps === null) log('story editor: off (no Barlow token)')
        else {
          editor = storyEditorHook(editorDeps)
          log(`story editor: ${editorMode}`)
        }
      } catch (err: unknown) {
        log(`story editor: off (setup failed: ${err instanceof Error ? err.message : String(err)})`)
      }
    }
  }

  // Story editor posts (plan Task 7): each loop, the queued and approved reporter drafts go out as
  // their bots. Only with STORY_EDITOR=on, the desk out of test mode and the reporter bots: `log`
  // and a desk in test mode post nothing and leave the rows as they are.
  let postStoryDrafts: (() => Promise<number>) | undefined
  if (editorMode !== 'off') {
    try {
      const { postReporterDrafts, reporterPostingOff } =
        await import('./memory/editor/post-reporter.ts')
      const off = reporterPostingOff({
        mode: editorMode,
        dryRun: config.dryRun,
        hasBots: config.bots !== null,
      })
      if (off !== null) log(`story posts: off (${off})`)
      else if (config.bots !== null) {
        const bots = config.bots
        const q = await import('@eanhl/db/queries')
        const { sendBotMessage } = await import('./bot-rest.ts')
        postStoryDrafts = () =>
          postReporterDrafts({
            listDrafts: (a) => q.listDrafts(a),
            setDraftStatus: (id, from, to, extra) => q.setDraftStatus(id, from, to, extra),
            loadPressLevels: (ids) => q.loadPressLevels(ids),
            roster: async () =>
              (await q.listPressRoster()).map((r) => ({
                playerId: r.playerId,
                name: r.name,
                gamertag: r.gamertag,
                nicknames: r.aliases,
                pressLevel: r.pressLevel,
              })),
            send: (reporter, body) => {
              const token = bots.tokens[reporter]
              if (token.trim() === '') return Promise.reject(new Error(`no token for ${reporter}`))
              return sendBotMessage(token, bots.channelId, body)
            },
            saveFact: async (e) => {
              await q.insertMemoryEvents([e])
            },
            now: () => new Date(),
            log,
          })
        log('story posts: on')
      }
    } catch (err: unknown) {
      log(`story posts: off (setup failed: ${err instanceof Error ? err.message : String(err)})`)
    }
  }

  for (;;) {
    const start = Date.now()
    try {
      const s = await runNewsCycle(
        {
          store: newsDbStore,
          fetchFacts: (kind, key) => fetchNewsFacts({ ...web, kind, key }),
          writer,
          send,
          remove,
          writeDryRun: async (key, payload) => {
            log(`dry run → ${await writeDryRunFiles(config.outDir, key, payload, null)}`)
            if (config.testWebhookUrl === null) return
            // Test mode: a copy goes to the bot test channel. A failed send is
            // only logged, so the item is still settled and never sent twice.
            try {
              await sendWebhook(config.testWebhookUrl, testModePayload(payload), null)
            } catch (err: unknown) {
              log(`test channel: not sent (${err instanceof Error ? err.message : String(err)})`)
            }
            await sleep(TEST_SEND_GAP_MS)
          },
          pause: sleep,
          log,
          now: () => new Date(),
        },
        {
          dryRun: config.dryRun,
          siteUrl: config.siteUrl,
          monthlyLimitUsd: config.monthlyLimitUsd,
          state,
        },
      )
      if (Object.values(s).some((n) => n > 0)) log(`cycle: ${JSON.stringify(s)}`)
      // A post went out (a game post among them): the memory pass, and so the story editor,
      // runs once right after it instead of waiting for its 30 minutes.
      if (s.posted > 0 && editor !== undefined) lastMemoryPass = 0
    } catch (err: unknown) {
      log(`cycle error: ${err instanceof Error ? err.message : String(err)}`)
    }
    if (memoryOn && Date.now() - lastMemoryPass >= MEMORY_PASS_GAP_MS) {
      lastMemoryPass = Date.now()
      try {
        memoryStore ??= await createDbMemoryStore()
        await runMemoryPass({
          now: () => new Date(),
          log,
          store: memoryStore,
          dryRun: false,
          ...(editor === undefined ? {} : { editor }),
        })
      } catch (err: unknown) {
        log(`memory pass error: ${err instanceof Error ? err.message : String(err)}`)
      }
    }
    // After the memory pass: the drafts its editor run just queued go out in the same loop.
    if (postStoryDrafts !== undefined) {
      try {
        await postStoryDrafts()
      } catch (err: unknown) {
        log(`story posts error: ${err instanceof Error ? err.message : String(err)}`)
      }
    }
    await sleep(Math.max(0, config.pollIntervalMs - (Date.now() - start)))
  }
}

main().catch((err: unknown) => {
  console.error('[news] fatal:', err instanceof Error ? err.message : String(err))
  process.exit(1)
})
