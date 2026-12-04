/**
 * Reporter bot avatars CLI: sets each reporter bot's Discord picture from its 256 px portrait.
 *
 *   1. DRY RUN (default). Lists the 8 bots, each portrait file and if a token is set. It sends
 *      nothing to Discord and needs no token.
 *        pnpm --filter @eanhl/discord build
 *        pnpm --filter @eanhl/discord avatars [--dry-run] [--only barlow,voss] [--dir <folder>]
 *
 *   2. APPLY. One request per bot (`PATCH /users/@me`) with the bot's own `PRESS_TOKEN_<ID>`.
 *      This changes the live bots: the operator does it or says OK.
 *        PRESS_TOKEN_BARLOW=... pnpm --filter @eanhl/discord avatars --apply [--only barlow]
 *
 * Rules:
 *   - June Halberd (retired) is skipped: she has no portrait and keeps her picture.
 *   - Discord limits how often a bot can change its picture. Each bot gets ONE request and no
 *     second try. After a rate limit (HTTP 429), wait and run that bot again with `--only`.
 *   - A token is never printed. Each line is also checked for a token before it is printed.
 *   - The command does not read `.env`. The portraits are in the web app's `public` folder
 *     (`--dir` names another folder, for example inside a container that has no web files).
 */
import { readFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { REPORTERS, REPORTER_IDS, type ReporterId } from '@eanhl/db/news'

// ── Constants ────────────────────────────────────────────────────────────────

/** Reporters with no portrait: the CLI never changes their bot. */
export const NO_PORTRAIT: readonly ReporterId[] = ['halberd']
/** The reporters whose bot gets a portrait (8). */
export const AVATAR_REPORTER_IDS: readonly ReporterId[] = REPORTER_IDS.filter(
  (id) => !NO_PORTRAIT.includes(id),
)
export const AVATAR_SIZE = 256
/** A file above this size is refused: it is not one of the small copies. */
export const MAX_AVATAR_BYTES = 200_000
export const DISCORD_ME_URL = 'https://discord.com/api/v10/users/@me'
const REQUEST_TIMEOUT_MS = 30_000
const PNG_SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])

/** The web app's portrait folder, from `src/press/` or `dist/press/` of a repo checkout. */
export const DEFAULT_DIR = fileURLToPath(
  new URL('../../../web/public/assets/news/reporters', import.meta.url),
)

export const tokenVar = (id: ReporterId): string => `PRESS_TOKEN_${id.toUpperCase()}`
export const avatarFile = (id: ReporterId): string => `${id}-${String(AVATAR_SIZE)}.png`

// ── Arguments ────────────────────────────────────────────────────────────────

export interface CliArgs {
  /** False = dry run (the default). */
  apply: boolean
  dir: string
  /** The bots to handle, in `REPORTER_IDS` order. */
  ids: ReporterId[]
}

export type ParsedArgs = { ok: true; args: CliArgs } | { ok: false; error: string }

/** Strict: an unknown flag, a missing value or `--apply` with `--dry-run` is an error. */
export function parseArgs(argv: readonly string[]): ParsedArgs {
  const flags = new Map<string, string | true>()
  const valued = new Set(['--dir', '--only'])
  const bare = new Set(['--apply', '--dry-run'])
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i]
    if (arg === undefined || arg === '--') continue
    if (flags.has(arg)) return { ok: false, error: `${arg} given twice` }
    if (valued.has(arg)) {
      const v = argv[i + 1]
      if (v === undefined || v.startsWith('--')) return { ok: false, error: `${arg} needs a value` }
      flags.set(arg, v)
      i++
    } else if (bare.has(arg)) flags.set(arg, true)
    else return { ok: false, error: `unknown argument ${arg}` }
  }
  if (flags.has('--apply') && flags.has('--dry-run')) {
    return { ok: false, error: 'use --apply or --dry-run, not both' }
  }

  let ids = [...AVATAR_REPORTER_IDS]
  const only = flags.get('--only')
  if (typeof only === 'string') {
    const asked = only.split(',').map((v) => v.trim().toLowerCase())
    for (const a of asked) {
      if ((NO_PORTRAIT as readonly string[]).includes(a)) {
        return { ok: false, error: `--only: ${a} has no portrait and is never changed` }
      }
      if (!(AVATAR_REPORTER_IDS as readonly string[]).includes(a)) {
        return {
          ok: false,
          error: `--only: "${a}" is not a reporter id (${AVATAR_REPORTER_IDS.join(', ')})`,
        }
      }
    }
    ids = AVATAR_REPORTER_IDS.filter((id) => asked.includes(id))
  }
  const dir = flags.get('--dir')
  return {
    ok: true,
    args: {
      apply: flags.has('--apply'),
      dir: typeof dir === 'string' ? path.resolve(dir) : DEFAULT_DIR,
      ids,
    },
  }
}

// ── The plan (no network) ────────────────────────────────────────────────────

export interface AvatarRow {
  id: ReporterId
  name: string
  file: string
  /** The PNG bytes, or null when the file has a problem. */
  png: Buffer | null
  /** Why the file cannot be used, or null. */
  problem: string | null
  /** The bot token, or null when its variable is unset. Never printed. */
  token: string | null
}

export type ReadFile = (file: string) => Buffer

/** Null when the bytes are a 256x256 PNG of a small size; else the problem in words. */
export function pngProblem(bytes: Buffer): string | null {
  if (bytes.length < 24 || !PNG_SIGNATURE.equals(bytes.subarray(0, 8))) return 'not a PNG file'
  // The IHDR chunk follows the 8-byte signature: width at byte 16, height at byte 20.
  const width = bytes.readUInt32BE(16)
  const height = bytes.readUInt32BE(20)
  if (width !== AVATAR_SIZE || height !== AVATAR_SIZE) {
    return `is ${String(width)}x${String(height)}, not ${String(AVATAR_SIZE)}x${String(AVATAR_SIZE)}`
  }
  if (bytes.length > MAX_AVATAR_BYTES) {
    return `is ${String(bytes.length)} bytes (limit ${String(MAX_AVATAR_BYTES)})`
  }
  return null
}

/** One row per bot: its file (checked) and its token. Reads files only. */
export function planAvatars(args: {
  ids: readonly ReporterId[]
  dir: string
  env: Record<string, string | undefined>
  readFile: ReadFile
}): AvatarRow[] {
  return args.ids.map((id) => {
    const file = avatarFile(id)
    let png: Buffer | null = null
    let problem: string | null = null
    try {
      const bytes = args.readFile(path.join(args.dir, file))
      problem = pngProblem(bytes)
      if (problem === null) png = bytes
    } catch {
      problem = 'cannot be read'
    }
    const token = args.env[tokenVar(id)]?.trim() ?? ''
    return { id, name: REPORTERS[id].name, file, png, problem, token: token === '' ? null : token }
  })
}

// ── Output safety ────────────────────────────────────────────────────────────

/** Replaces every token in `text`. The last guard: no line with a token reaches the terminal. */
export function redact(text: string, tokens: readonly string[]): string {
  let out = text
  for (const t of tokens) if (t !== '') out = out.split(t).join('[token removed]')
  return out
}

/** A name from Discord, safe for one terminal line. */
function plainName(value: unknown): string {
  if (typeof value !== 'string') return 'unknown'
  const clean = value.replace(/[^\x20-\x7e]/g, '?').slice(0, 40)
  return clean === '' ? 'unknown' : clean
}

// ── Run ──────────────────────────────────────────────────────────────────────

export interface FetchInit {
  method: string
  headers: { authorization: string; 'content-type': string }
  body: string
  signal?: AbortSignal
}
export interface FetchResult {
  status: number
  ok: boolean
  json: () => Promise<unknown>
}
export type FetchLike = (url: string, init: FetchInit) => Promise<FetchResult>

export interface RunDeps {
  env: Record<string, string | undefined>
  readFile: ReadFile
  /** Used only by `--apply`. A dry run never calls it. */
  fetch: FetchLike
  log: (line: string) => void
}

export interface RunReport {
  listed: number
  changed: ReporterId[]
  skipped: ReporterId[]
  failed: ReporterId[]
  /** Requests sent to Discord (0 in a dry run; at most one per bot). */
  requests: number
}

const label = (row: AvatarRow): string => `${row.id.padEnd(10)} ${row.name.padEnd(15)}`

function fileNote(row: AvatarRow): string {
  return row.png === null
    ? `${row.file}: ${row.problem ?? 'cannot be used'}`
    : `${row.file} (${String(row.png.length)} bytes, ${String(AVATAR_SIZE)}x${String(AVATAR_SIZE)} PNG)`
}

/** Sends one bot's picture. One request, no second try. */
async function sendAvatar(
  row: AvatarRow & { png: Buffer; token: string },
  fetchImpl: FetchLike,
): Promise<{ ok: boolean; note: string }> {
  let res: FetchResult
  try {
    res = await fetchImpl(DISCORD_ME_URL, {
      method: 'PATCH',
      headers: { authorization: `Bot ${row.token}`, 'content-type': 'application/json' },
      body: JSON.stringify({ avatar: `data:image/png;base64,${row.png.toString('base64')}` }),
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    })
  } catch (err) {
    // The name only (for example TimeoutError): an error text is not printed.
    const name = err instanceof Error ? err.name : 'error'
    return { ok: false, note: `FAILED, no answer from Discord (${plainName(name)})` }
  }
  let body: unknown = null
  try {
    body = await res.json()
  } catch {
    body = null
  }
  const field = (key: string): unknown =>
    typeof body === 'object' && body !== null ? (body as Record<string, unknown>)[key] : undefined
  if (res.ok) return { ok: true, note: `CHANGED (Discord user: ${plainName(field('username'))})` }
  if (res.status === 429) {
    const wait = field('retry_after')
    const seconds = typeof wait === 'number' && Number.isFinite(wait) ? Math.ceil(wait) : null
    return {
      ok: false,
      note: `FAILED, Discord rate limit (HTTP 429${seconds === null ? '' : `, wait ${String(seconds)} s`}). Not tried again: run later with --only ${row.id}`,
    }
  }
  if (res.status === 401) {
    return {
      ok: false,
      note: `FAILED, Discord refused the token (HTTP 401): check ${tokenVar(row.id)}`,
    }
  }
  return { ok: false, note: `FAILED (HTTP ${String(res.status)})` }
}

/** The whole command. A dry run reads files only. `--apply` sends one request per ready bot. */
export async function runAvatars(args: CliArgs, deps: RunDeps): Promise<RunReport> {
  const rows = planAvatars({ ids: args.ids, dir: args.dir, env: deps.env, readFile: deps.readFile })
  const tokens = rows.flatMap((r) => (r.token === null ? [] : [r.token]))
  const say = (line: string): void => {
    deps.log(redact(line, tokens))
  }
  const report: RunReport = {
    listed: rows.length,
    changed: [],
    skipped: [],
    failed: [],
    requests: 0,
  }

  say(
    args.apply
      ? 'avatars: APPLY. One request per bot to Discord. No second try.'
      : 'avatars: DRY RUN. Nothing is sent to Discord.',
  )
  say(`  folder: ${args.dir}`)

  for (const row of rows) {
    const tokenNote = row.token === null ? `token: unset (${tokenVar(row.id)})` : 'token: set'
    if (row.png === null) {
      report.failed.push(row.id)
      say(`  ${label(row)} ${fileNote(row)}. NOT USABLE`)
      continue
    }
    if (!args.apply) {
      say(
        `  ${label(row)} ${fileNote(row)}, ${tokenNote}: ${row.token === null ? 'would be skipped (no token)' : 'would change'}`,
      )
      continue
    }
    if (row.token === null) {
      report.skipped.push(row.id)
      say(`  ${label(row)} SKIPPED, ${tokenNote}`)
      continue
    }
    report.requests++
    const sent = await sendAvatar({ ...row, png: row.png, token: row.token }, deps.fetch)
    ;(sent.ok ? report.changed : report.failed).push(row.id)
    say(`  ${label(row)} ${sent.note}`)
  }

  for (const id of NO_PORTRAIT) {
    say(`  ${id.padEnd(10)} ${REPORTERS[id].name.padEnd(15)} never changed (retired, no portrait)`)
  }
  if (args.apply) {
    say(
      `avatars: ${String(report.changed.length)} changed, ${String(report.skipped.length)} skipped, ${String(report.failed.length)} failed, ${String(report.requests)} request(s) sent`,
    )
  } else {
    const usable = rows.filter((r) => r.png !== null)
    const ready = usable.filter((r) => r.token !== null).length
    say(
      `avatars: ${String(rows.length)} bot(s) listed, ${String(usable.length)} file(s) usable, ${String(ready)} with a token. Nothing was changed.`,
    )
    say("  To change the live bots (operator's OK needed): avatars --apply")
  }
  return report
}

// ── Main (not run when imported by a test) ───────────────────────────────────

async function main(): Promise<number> {
  const parsed = parseArgs(process.argv.slice(2))
  if (!parsed.ok) {
    console.error(`avatars: ${parsed.error}. Nothing was changed.`)
    console.error('  usage: avatars [--dry-run | --apply] [--only <id,id>] [--dir <folder>]')
    return 2
  }
  const report = await runAvatars(parsed.args, {
    env: process.env,
    readFile: (file) => readFileSync(file),
    fetch: (url, init) => fetch(url, init),
    log: (line) => {
      console.log(line)
    },
  })
  return report.failed.length > 0 ? 1 : 0
}

const entry = process.argv[1]
if (entry !== undefined && import.meta.url === pathToFileURL(entry).href) {
  process.exit(await main())
}
