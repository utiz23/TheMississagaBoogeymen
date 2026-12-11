import { Events, MessageFlags, type Client } from 'discord.js'
import type { FoPassStep } from './service.ts'
import type { FoConfig } from './config.ts'
import { createReadyPing, type ReadyPing, type ReadyStore } from './ready.ts'
import { createReadyRest, type ReadyRest } from './ready-rest.ts'
import type { PregameLineup, ReadyMode } from './ready-text.ts'

/**
 * Wiring of the ready ping into the front office process (task whos-ready-ping). Kept out of
 * gateway.ts and service.ts on purpose (other branches change them): the entry point makes two
 * small calls into this file.
 *
 * READY_PING_MODE: `off` (default; anything else than the two words below), `trial` or `live`.
 * - trial: posts in FO_TEST_CHANNEL_ID and pings NOBODY.
 * - live: posts in #chel (FO_LIVE_CHANNEL_ID) and pings the members. Needs FO_MODE=live too (the
 *   whole front office is live), else it refuses to start and says why.
 */

type Env = Record<string, string | undefined>
const DISCORD_ID_RE = /^[0-9]{17,20}$/

export function readyMode(env: Env): 'off' | ReadyMode {
  const v = env['READY_PING_MODE']?.trim()
  return v === 'trial' || v === 'live' ? v : 'off'
}

/** The channel the ready ping posts in, or the reason it cannot start. Pure. */
export function readyChannel(
  mode: ReadyMode,
  foMode: FoConfig['mode'],
  env: Env,
): { ok: true; channelId: string } | { ok: false; problem: string } {
  if (mode === 'live') {
    if (foMode !== 'live') return { ok: false, problem: 'READY_PING_MODE=live needs FO_MODE=live' }
    const id = env['FO_LIVE_CHANNEL_ID']?.trim() ?? ''
    return DISCORD_ID_RE.test(id)
      ? { ok: true, channelId: id }
      : { ok: false, problem: 'FO_LIVE_CHANNEL_ID is unset or not a Discord ID' }
  }
  const id = env['FO_TEST_CHANNEL_ID']?.trim() ?? ''
  return DISCORD_ID_RE.test(id)
    ? { ok: true, channelId: id }
    : { ok: false, problem: 'FO_TEST_CHANNEL_ID is unset or not a Discord ID' }
}

export interface ReadyRuntime {
  mode: ReadyMode
  ping: ReadyPing
}

/**
 * Builds the runtime, or null (with one log line) when the switch is off or the config is wrong.
 * Everything that can fail is checked before a store or a render is opened.
 */
export async function createReadyRuntime(args: {
  env: Env
  config: FoConfig
  log: (m: string) => void
  /** Tests pass fakes; the real service lets this default to the database store. */
  store?: ReadyStore
  rest?: ReadyRest
  render?: (titleId: number, playerIds: readonly number[]) => Promise<Uint8Array>
  lineup?: (titleId: number, playerIds: readonly number[]) => Promise<PregameLineup | null>
  now?: () => Date
}): Promise<ReadyRuntime | null> {
  const { env, config, log } = args
  const mode = readyMode(env)
  if (mode === 'off') {
    log('[frontoffice] ready ping: off (READY_PING_MODE)')
    return null
  }
  const channel = readyChannel(mode, config.mode, env)
  if (!channel.ok) {
    log(`[frontoffice] ready ping: not running: ${channel.problem}`)
    return null
  }
  const store = args.store ?? (await (await import('./ready-store.ts')).loadReadyStore())
  const rest =
    args.rest ??
    createReadyRest({
      tokens: { bunk: config.tokens.bunk, ray: config.tokens.ray },
      channelId: channel.channelId,
      mode,
    })
  const render =
    args.render ??
    (async (titleId, playerIds) => {
      const { renderPregame } = await import('../render.ts')
      return renderPregame({
        webBaseUrl: config.webBaseUrl,
        token: config.internalToken,
        titleId,
        playerIds,
        timeoutMs: 45_000,
      })
    })
  const lineup =
    args.lineup ??
    (async (titleId, playerIds) => {
      const { fetchPregameLineup } = await import('./ready-lineup.ts')
      return fetchPregameLineup({
        webBaseUrl: config.webBaseUrl,
        token: config.internalToken,
        titleId,
        playerIds,
      })
    })
  const ping = createReadyPing({
    mode,
    store,
    rest,
    render,
    lineup,
    log,
    now: args.now ?? (() => new Date()),
  })
  log(
    `[frontoffice] ready ping: ${mode} (${mode === 'trial' ? 'test channel, nobody is pinged' : 'live channel, members are pinged'})`,
  )
  return { mode, ping }
}

/** The poll step. It needs the talks switch ON (the front office is in use), like the rest of the service. */
export function readyStep(get: () => ReadyRuntime | null): FoPassStep {
  return {
    name: 'ready',
    needs: 'talksOn',
    run: () => get()?.ping.pass() ?? Promise.resolve(),
  }
}

/** The `/ready` command: the GM posts the ping on demand (a test or an odd night). */
export const READY_COMMAND = {
  name: 'ready',
  description: "Post the who's-ready-to-play ping now (GM only)",
}

export const READY_DENIED_TEXT = 'Only the GM can use this.'

/**
 * Registers `/ready` on Bunk's own application (Ray's `/deal` set is not touched) and answers it.
 * Only the GM (`gmUserId`) in the club's server may use it; the answer is private.
 */
export function attachReadyCommand(
  bunk: Client,
  opts: { guildId: string; gmUserId: string; runtime: ReadyRuntime; log: (m: string) => void },
): void {
  const { guildId, gmUserId, runtime, log } = opts
  const put = (c: Client<true>): void => {
    c.application.commands.set([READY_COMMAND], guildId).then(
      () => log('[frontoffice] ready: /ready registered on Bunk'),
      (err: unknown) =>
        log(
          `[frontoffice] ready: command registration failed: ${err instanceof Error ? err.message : String(err)}`,
        ),
    )
  }
  if (bunk.isReady()) put(bunk)
  else bunk.once(Events.ClientReady, put)
  bunk.on(Events.InteractionCreate, (i) => {
    if (!i.isChatInputCommand() || i.commandName !== READY_COMMAND.name) return
    void (async () => {
      try {
        await i.deferReply({ flags: MessageFlags.Ephemeral })
        const allowed = i.guildId === guildId && i.user.id === gmUserId
        const text = allowed ? await runtime.ping.postNow() : READY_DENIED_TEXT
        await i.editReply({ content: text, allowedMentions: { parse: [] } })
      } catch (err: unknown) {
        log(
          `[frontoffice] ready: command failed: ${err instanceof Error ? err.message : String(err)}`,
        )
      }
    })()
  })
}
