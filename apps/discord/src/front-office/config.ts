import { REPORTER_IDS, type ReporterId } from '@eanhl/db/news'
import { amountOr, intOr, trimSlash } from '../env-parse.ts'
import { CHEL_ROLE_ID } from '../press/config.ts'

/**
 * Front office service config (container `frontoffice`). Modelled on `loadPressConfig`: problems
 * name the variable and never its value (tokens are secrets). A config with a problem makes the
 * service log one line and idle: it never logs in to Discord and never opens a database pool.
 */

export const FO_BOT_IDS = ['ray', 'dot', 'bunk', 'hal', 'sully'] as const
export type FoBotId = (typeof FO_BOT_IDS)[number]

/** The display names of the five bots (log lines only; the voices come later). */
export const FO_BOT_NAMES: Readonly<Record<FoBotId, string>> = {
  ray: 'Ray',
  dot: 'Dot',
  bunk: 'Bunk',
  hal: 'Hal',
  sully: 'Sully',
}

export type FoMode = 'trial' | 'live'

/**
 * Media scenes (task press-fo-media): a reporter questions Ray, Bunk, Sully or Hal in a short public
 * thread. `FO_MEDIA_MODE`: `off` (default, fail closed), `trial` (the test channel only) or `live`.
 * Live needs the front office itself live (`FO_MODE=live`); else it is trial.
 */
export type FoMediaMode = 'off' | 'trial' | 'live'

export interface FoMediaConfig {
  mode: FoMediaMode
  /** The only channel a scene posts in (and threads under it): the test channel in trial. */
  channelId: string
  /** The reporters' own bot tokens (`PRESS_TOKEN_<ID>`); a reporter without one never asks. */
  reporterTokens: Partial<Record<ReporterId, string>>
  /** Why media is off although it was asked for (variable names only, never a value). */
  problems: string[]
}

export interface FoConfig {
  mode: FoMode
  tokens: Record<FoBotId, string>
  guildId: string
  /**
   * The only channel the service posts in (threads under it included): the test channel in trial,
   * #chel (the live channel) in live.
   */
  channelId: string
  /** The Discord user id of the operator. In trial only this user may use `/deal`. */
  gmUserId: string
  /** The role that may use `/deal` in live (the "Chel" role; `FO_CHEL_ROLE_ID`, else the club's). */
  chelRoleId: string
  internalToken: string
  webBaseUrl: string
  /** Sonnet 5.5 by default: the lines (design 9, `FO_MODEL`). */
  model: string
  /** Haiku 5.5 by default: screen and intent (`FO_FAST_MODEL`). */
  fastModel: string
  /** The shared news limit (`NEWS_MONTHLY_LIMIT_USD`); the 80% and 95% gates read it. */
  monthlyLimitUsd: number
  pollIntervalMs: number
  /**
   * Talk v3 (`FO_TALK_ENGINE`): `cards` = Ray, Sully and Hal decide and speak by AI calls that read
   * cards; code checks the hard limits. `ladder` = the fixed ladder and the line writer (talk v2).
   * The service default is `cards`. A config with no value (a test) is `ladder`.
   */
  talkEngine?: 'cards' | 'ladder'
  /** Talk v3: the model of Ray's decision (`FO_RAY_MODEL`, e.g. `claude-opus-5-5`). Default: `model`. */
  rayModel?: string
  /** Talk v3: the most AI turns of Ray per talk (`FO_MAX_AI_TURNS`, default 14): a spend stop. */
  maxAiTurns?: number
  /** Media scenes. Absent (a test fake) = off. */
  media?: FoMediaConfig
}

type Env = Record<string, string | undefined>

/** A Discord ID (snowflake): 17 to 20 digits. Same rule as the press config. */
const DISCORD_ID_RE = /^[0-9]{17,20}$/

/** Live only on exactly `live`. Anything else is trial (fail-closed). */
export function foMode(env: Env): FoMode {
  return env['FO_MODE'] === 'live' ? 'live' : 'trial'
}

/** Media: `live` only on exactly `live` with a live front office; `trial` on `trial` (or `live` in a trial front office); else off. */
export function foMediaMode(env: Env, mode: FoMode): FoMediaMode {
  const v = env['FO_MEDIA_MODE']
  if (v === 'live') return mode === 'live' ? 'live' : 'trial'
  return v === 'trial' ? 'trial' : 'off'
}

/** The env variable of one reporter's token, e.g. `PRESS_TOKEN_BARLOW` (the press service's). */
export const pressTokenVar = (id: ReporterId): string => `PRESS_TOKEN_${id.toUpperCase()}`

/**
 * The media part of the config. A problem never stops the front office: media is off and the
 * problem (a variable name) is logged once by the service.
 */
export function loadFoMediaConfig(env: Env, mode: FoMode, liveChannelId: string): FoMediaConfig {
  const asked = foMediaMode(env, mode)
  const reporterTokens: Partial<Record<ReporterId, string>> = {}
  for (const id of REPORTER_IDS) {
    const t = env[pressTokenVar(id)]?.trim() ?? ''
    if (t !== '') reporterTokens[id] = t
  }
  const off = (problems: string[]): FoMediaConfig => ({
    mode: 'off',
    channelId: '',
    reporterTokens: {},
    problems,
  })
  if (asked === 'off') return off([])
  const problems: string[] = []
  let channelId = liveChannelId
  if (asked === 'trial') {
    channelId = env['FO_TEST_CHANNEL_ID']?.trim() ?? ''
    if (!DISCORD_ID_RE.test(channelId))
      problems.push('FO_TEST_CHANNEL_ID is unset or not a Discord ID')
  }
  if (Object.keys(reporterTokens).length === 0)
    problems.push('no PRESS_TOKEN_* reporter token is set')
  if (problems.length > 0) return off(problems)
  return { mode: asked, channelId, reporterTokens, problems: [] }
}

/** The env variable of one bot's token, e.g. `FO_TOKEN_RAY`. */
export const foTokenVar = (id: FoBotId): string => `FO_TOKEN_${id.toUpperCase()}`

/**
 * Reads the front office process's whole environment. The API key is checked for presence only and
 * is never stored in the config. Trial needs the test channel, live needs the live channel.
 */
export function loadFoConfig(
  env: Env,
): { ok: true; config: FoConfig } | { ok: false; problems: string[] } {
  const problems: string[] = []
  const mode = foMode(env)

  const tokens = {} as Record<FoBotId, string>
  for (const id of FO_BOT_IDS) {
    const name = foTokenVar(id)
    const token = env[name]?.trim() ?? ''
    if (token === '') problems.push(`${name} is unset`)
    else tokens[id] = token
  }

  const snowflake = (name: string): string => {
    const v = env[name]?.trim() ?? ''
    if (!DISCORD_ID_RE.test(v)) {
      problems.push(`${name} is unset or not a Discord ID`)
      return ''
    }
    return v
  }
  const guildId = snowflake('FO_GUILD_ID')
  const gmUserId = snowflake('FO_GM_USER_ID')
  const channelId = snowflake(mode === 'live' ? 'FO_LIVE_CHANNEL_ID' : 'FO_TEST_CHANNEL_ID')

  if ((env['ANTHROPIC_API_KEY']?.trim() ?? '') === '') problems.push('ANTHROPIC_API_KEY is unset')
  const internalToken = env['DISCORD_INTERNAL_TOKEN'] ?? ''
  if (internalToken.length < 16) {
    problems.push('DISCORD_INTERNAL_TOKEN is unset or shorter than 16 characters')
  }
  const web = env['WEB_INTERNAL_URL']?.trim() ?? ''
  if (web === '') problems.push('WEB_INTERNAL_URL is unset')

  if (problems.length > 0) return { ok: false, problems }
  const chelRaw = env['FO_CHEL_ROLE_ID']?.trim() ?? ''
  return {
    ok: true,
    config: {
      mode,
      tokens,
      guildId,
      channelId,
      gmUserId,
      chelRoleId: DISCORD_ID_RE.test(chelRaw) ? chelRaw : CHEL_ROLE_ID,
      internalToken,
      webBaseUrl: trimSlash(web),
      model: env['FO_MODEL']?.trim() || 'claude-sonnet-5-5',
      fastModel: env['FO_FAST_MODEL']?.trim() || 'claude-haiku-5-5',
      monthlyLimitUsd: amountOr(env['NEWS_MONTHLY_LIMIT_USD'], 20),
      pollIntervalMs: intOr(env['FO_POLL_INTERVAL_MS'], 15000),
      talkEngine: env['FO_TALK_ENGINE']?.trim() === 'ladder' ? 'ladder' : 'cards',
      rayModel: env['FO_RAY_MODEL']?.trim() || env['FO_MODEL']?.trim() || 'claude-sonnet-5-5',
      maxAiTurns: Math.max(1, intOr(env['FO_MAX_AI_TURNS'], 14)),
      media: loadFoMediaConfig(env, mode, channelId),
    },
  }
}
