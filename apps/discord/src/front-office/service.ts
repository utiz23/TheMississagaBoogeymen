import type { FoSettings } from '@eanhl/db/front-office'
import { loadFoConfig, type FoConfig } from './config.ts'
import type { FoServiceStore } from './store.ts'

/**
 * The service loop of the `frontoffice` container (the logic of front-office-main.ts, kept here so
 * it is tested). Order:
 *
 * 1. Config. A problem (a token, a channel, the API key unset) logs ONE line naming the variables
 *    and idles. No database pool, no Discord login, no model call, and no exit (an exit would make
 *    Docker restart it in a loop).
 * 2. The database store, opened only after the config passed. If it cannot open: one line, idle.
 * 3. A non-overlapping poll (async wait, not setInterval) every `pollIntervalMs`. It reads the
 *    switches each time (a failed read means all OFF). While every switch is OFF the service stays
 *    idle: no Discord login. The first time a switch is seen ON it starts the Discord side once.
 *    A switch going OFF later does not log the bots out: the guards refuse work (guards.ts) and the
 *    steps stop. Each step runs only when its own switch is ON. A state change logs one line.
 */

export type SwitchName = 'talksOn' | 'goalsOn' | 'deadlineOn'

/** A job of the poll (the goal pass, the announcement claim). Later tasks register theirs. */
export interface FoPassStep {
  name: string
  /** The switch that must be ON for this step to run. */
  needs: SwitchName
  run(settings: FoSettings): Promise<unknown>
}

export interface ServiceDeps {
  env: Record<string, string | undefined>
  log: (m: string) => void
  sleep: (ms: number) => Promise<void>
  /** Opens the database store. Called only after the config passed. */
  loadStore(config: FoConfig, onSettingsError: (errorName: string) => void): Promise<FoServiceStore>
  /** Logs in the five bots and wires the routers. Called once, when a switch is first seen ON. */
  startDiscord(config: FoConfig, store: FoServiceStore): Promise<void>
  steps?: readonly FoPassStep[]
  /** Tests stop the loop with this; the real service never stops. */
  shouldStop?: () => boolean
  now?: () => number
}

const IDLE_SLEEP_MS = 3_600_000
const reason = (err: unknown): string => (err instanceof Error ? err.message : String(err))

/** The names of the switches that are ON, e.g. `talks, goals`; `none` when all are OFF. */
export function switchesOn(s: FoSettings): string {
  const on = [s.talksOn ? 'talks' : '', s.goalsOn ? 'goals' : '', s.deadlineOn ? 'deadline' : '']
  const list = on.filter((n) => n !== '').join(', ')
  return list === '' ? 'none' : list
}

async function idle(deps: ServiceDeps): Promise<void> {
  for (;;) {
    if (deps.shouldStop?.() === true) return
    await deps.sleep(IDLE_SLEEP_MS)
  }
}

export async function runFoService(deps: ServiceDeps): Promise<void> {
  const { log } = deps
  const loaded = loadFoConfig(deps.env)
  if (!loaded.ok) {
    log(`[frontoffice] not running: ${loaded.problems.join('; ')}`)
    log('[frontoffice] idle: set the variables above and restart to start')
    return idle(deps)
  }
  const config = loaded.config

  let settingsError: string | null = null
  let store: FoServiceStore
  try {
    store = await deps.loadStore(config, (name) => {
      settingsError = name
    })
  } catch (err: unknown) {
    log(`[frontoffice] not running: the database is not available (${reason(err)})`)
    return idle(deps)
  }

  log(
    `[frontoffice] ready (${config.mode}) in ${config.mode === 'live' ? 'the live channel' : 'the test channel'}; idle until a switch is ON`,
  )

  const now = deps.now ?? Date.now
  let started = false
  let lastState = ''
  for (;;) {
    if (deps.shouldStop?.() === true) return
    const t0 = now()
    settingsError = null
    let settings: FoSettings
    try {
      settings = await store.getSettings()
    } catch (err: unknown) {
      // The store answers all OFF itself; a throw is treated the same way.
      settingsError = err instanceof Error ? err.name : 'Error'
      settings = {
        talksOn: false,
        goalsOn: false,
        deadlineOn: false,
        talkCapUsd: 0,
        monthCapUsd: 0,
        roundCap: 1,
      }
    }
    const anyOn = settings.talksOn || settings.goalsOn || settings.deadlineOn
    const state =
      settingsError !== null ? `unreadable:${settingsError}` : `on:${switchesOn(settings)}`
    if (state !== lastState) {
      lastState = state
      if (settingsError !== null) {
        log(
          `[frontoffice] settings unreadable (${settingsError}): every switch counts as OFF, idle`,
        )
      } else if (!anyOn) {
        log(
          started
            ? '[frontoffice] switches all OFF: the bots stay logged in and refuse all work'
            : '[frontoffice] switches all OFF (talks_on, goals_on, deadline_on): idle, nobody is logged in',
        )
      } else {
        log(`[frontoffice] switches ON: ${switchesOn(settings)}`)
      }
    }
    if (anyOn && settingsError === null) {
      if (!started) {
        started = true
        try {
          await deps.startDiscord(config, store)
          log(`[frontoffice] started (${config.mode}), 5 bots`)
        } catch (err: unknown) {
          started = false
          log(`[frontoffice] start failed, will retry: ${reason(err)}`)
        }
      }
      if (started) {
        for (const step of deps.steps ?? []) {
          if (!settings[step.needs]) continue
          try {
            await step.run(settings)
          } catch (err: unknown) {
            log(`[frontoffice] step ${step.name}: ${reason(err)}`)
          }
        }
      }
    }
    await deps.sleep(Math.max(0, config.pollIntervalMs - (now() - t0)))
  }
}
