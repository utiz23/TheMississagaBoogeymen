export interface PosterConfig {
  webhookUrl: string | null
  internalToken: string
  webBaseUrl: string
  siteUrl: string
  dryRun: boolean
  outDir: string
  pollIntervalMs: number
  renderTimeoutMs: number
  /** The night card (`DISCORD_NIGHT_CARD=1`). Off unless the value is exactly `1`. */
  nightCard: boolean
  /** The call check (`NIGHT_CALL_CHECK`): `off` (default) | `log` | `on`. */
  nightCallCheck: NightCallMode
}

/**
 * The night call check switch (task night-call-check), read by `discord`, `news` and `press`:
 * `off` = nothing changes and the new table is never touched; `log` = the clock rule decides and the
 * `discord` log compares it with the call rule; `on` = the call rule decides. Exactly `log` or `on`
 * (spaces trimmed); unset, empty or any other value = `off`.
 */
export type NightCallMode = 'off' | 'log' | 'on'

export function nightCallMode(env: Record<string, string | undefined>): NightCallMode {
  const v = env['NIGHT_CALL_CHECK']?.trim()
  return v === 'log' || v === 'on' ? v : 'off'
}

export type ConfigResult = { ok: true; config: PosterConfig } | { ok: false; problems: string[] }

const WEBHOOK_PREFIXES = [
  'https://discord.com/api/webhooks/',
  'https://discordapp.com/api/webhooks/',
]

/**
 * The night card switch, shared by the poster and the press bots (`/recap`): on only when
 * `DISCORD_NIGHT_CARD` is exactly `1` (spaces trimmed). Unset, empty, `0`, `true`, `yes` = off.
 * `DISCORD_DRY_RUN` still wins: a dry run writes files and posts nothing.
 */
export function nightCardOn(env: Record<string, string | undefined>): boolean {
  return env['DISCORD_NIGHT_CARD']?.trim() === '1'
}

const trimSlash = (s: string) => s.replace(/\/+$/, '')

function intOr(value: string | undefined, fallback: number): number {
  const n = value === undefined ? NaN : Number.parseInt(value, 10)
  return Number.isSafeInteger(n) && n > 0 ? n : fallback
}

/**
 * Reads the poster's environment. Problems never echo a secret's value.
 * Not dry-run and no webhook ⇒ not ok: the service idles and posts nothing.
 */
export function loadConfig(env: Record<string, string | undefined>): ConfigResult {
  const problems: string[] = []
  // Fail closed: anything but an explicit 0 (unset, 1, true, yes…) is a dry run.
  const dryRun = env['DISCORD_DRY_RUN']?.trim() !== '0'
  const webhook = env['DISCORD_WEBHOOK_URL']?.trim() || null
  const token = env['DISCORD_INTERNAL_TOKEN'] ?? ''
  const web = env['WEB_INTERNAL_URL']?.trim() ?? ''

  if (webhook === null && !dryRun)
    problems.push('DISCORD_WEBHOOK_URL is unset and DISCORD_DRY_RUN is 0')
  if (webhook !== null && !WEBHOOK_PREFIXES.some((p) => webhook.startsWith(p))) {
    problems.push('DISCORD_WEBHOOK_URL is not a Discord webhook URL')
  }
  if (token.length < 16)
    problems.push('DISCORD_INTERNAL_TOKEN is unset or shorter than 16 characters')
  if (web === '') problems.push('WEB_INTERNAL_URL is unset')

  if (problems.length > 0) return { ok: false, problems }
  return {
    ok: true,
    config: {
      webhookUrl: webhook,
      internalToken: token,
      webBaseUrl: trimSlash(web),
      siteUrl: trimSlash(env['DISCORD_SITE_URL']?.trim() || 'https://boogeymen.app'),
      dryRun,
      outDir: env['DISCORD_OUT_DIR']?.trim() || '/tmp/discord-out',
      pollIntervalMs: intOr(env['DISCORD_POLL_INTERVAL_MS'], 60000),
      renderTimeoutMs: intOr(env['DISCORD_RENDER_TIMEOUT_MS'], 30000),
      nightCard: nightCardOn(env),
      nightCallCheck: nightCallMode(env),
    },
  }
}
