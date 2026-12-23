/**
 * Story editor dry run on real #chel history (spec section 7). READ ONLY: it writes no row, posts
 * nothing and sends no DM.
 *
 *   pnpm --filter @eanhl/discord build
 *   pnpm --filter @eanhl/discord story-dryrun -- --after 2026-12-21T18:00:00-07:00 \
 *     --before 2026-12-23T00:00:00-07:00 --out /abs/path/outside/the/repo.txt [--step-min 30]
 *
 * `--after` / `--before`: an ISO time with its zone (Z or an offset; Edmonton is -07:00 in winter)
 * or a Discord message id. A `--before` message id is included (read up to and with it); an
 * `--after` message id is not (read after it). It replays the window: a pass every `--step-min` minutes (default 30),
 * mode log, each pass with `now` = its time and reading only the messages up to it.
 *
 * Env (never read from .env here):
 * - DATABASE_URL: its query must set `default_transaction_read_only=on` (every value `on`), and
 *   after the pool opens `SHOW transaction_read_only` must answer `on`; else it does not start.
 * - PRESS_TOKEN_BARLOW: reads #chel, /users/@me and the guild members (GET only). The other
 *   PRESS_TOKEN_* only name the reporter bots (no request is made with them).
 * - STORY_FO_BOT_IDS (`ray=<id>,...`) or FO_TOKEN_*: the front-office bots (at least one).
 * - PRESS_GUILD_ID, PRESS_LIVE_CHANNEL_ID (#chel).
 * - WEB_INTERNAL_URL, DISCORD_INTERNAL_TOKEN: the night fact sheet (the web internal route).
 * - ANTHROPIC_API_KEY, or ANTHROPIC_API_KEY_FILE (a file that holds the key). Never printed.
 * - NEWS_MODEL (default claude-opus-5-5), NEWS_MONTHLY_LIMIT_USD (default 20).
 * - STORY_EDITOR_MODEL (the story request; default NEWS_MODEL), STORY_EDITOR_WRITE_MODEL (the beat
 *   texts and their review; default STORY_EDITOR_MODEL), as in the live editor.
 *
 * The report goes to stdout and to `--out` (a file outside the repo: it holds summaries of the
 * members' chat). The editor's `[story]` log lines go to stderr.
 */
import { readFileSync, writeFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { REPORTER_IDS, type ReporterId } from '@eanhl/db/news'
import { botUserIdOfToken } from '../../press/addressed.ts'
import { CHEL_ROLE_ID } from '../../press/config.ts'
import { discordGetJson, storyBotIds } from './db-store.ts'
import { storyEditorModels } from './run.ts'
import {
  formatReplay,
  getOnlyFetch,
  membersAtStart,
  outPathProblem,
  parseBound,
  readOnlyDatabaseUrl,
  readOnlySession,
  refuseDiscordWrites,
  replayStoryEditor,
  snowflakeAt,
} from './dryrun.ts'

const fail = (m: string): never => {
  console.error(`story-dryrun: ${m}`)
  process.exit(2)
}
function arg(name: string): string | undefined {
  const i = process.argv.indexOf(name)
  return i === -1 ? undefined : process.argv[i + 1]
}
const env = process.env
const must = (name: string): string => {
  const v = env[name]?.trim() ?? ''
  if (v === '') fail(`${name} is not set`)
  return v
}

const after = parseBound(arg('--after'))
const before = parseBound(arg('--before'))
const stepMin = Number(arg('--step-min') ?? '30')
const outArg = arg('--out')
if (after === null || before === null) {
  fail(
    'usage: story-dryrun -- --after <ISO time with zone | message id> --before <ISO time with zone | message id> [--out <file>] [--step-min 30]',
  )
}
if (!Number.isFinite(stepMin) || stepMin <= 0) fail('--step-min must be a number above 0')
if (before!.at.getTime() <= after!.at.getTime()) fail('--before must be after --after')

// the report file: never inside a checkout of this repo (it holds summaries of members' chat)
let outPath: string | null = null
if (outArg !== undefined) {
  const base = env['INIT_CWD'] ?? process.cwd()
  const problem = outPathProblem(outArg, base, dirname(fileURLToPath(import.meta.url)))
  if (problem !== null) fail(problem)
  outPath = resolve(base, outArg)
}

if (!readOnlyDatabaseUrl(env['DATABASE_URL'])) {
  fail('DATABASE_URL must set default_transaction_read_only=on in its query (every value on)')
}
const barlow = must('PRESS_TOKEN_BARLOW')
const guildId = must('PRESS_GUILD_ID')
const channelId = must('PRESS_LIVE_CHANNEL_ID')
const webBaseUrl = must('WEB_INTERNAL_URL').replace(/\/+$/, '')
const internalToken = must('DISCORD_INTERNAL_TOKEN')
const keyFile = env['ANTHROPIC_API_KEY_FILE']?.trim() ?? ''
let apiKey = env['ANTHROPIC_API_KEY']?.trim() ?? ''
if (apiKey === '' && keyFile !== '') {
  try {
    apiKey = readFileSync(keyFile, 'utf8').trim()
  } catch {
    fail('ANTHROPIC_API_KEY_FILE cannot be read')
  }
}
if (apiKey === '') fail('set ANTHROPIC_API_KEY or ANTHROPIC_API_KEY_FILE')
const model = env['NEWS_MODEL']?.trim() || 'claude-opus-5-5'
const models = storyEditorModels(env)
const monthlyLimitUsd = Number(env['NEWS_MONTHLY_LIMIT_USD']?.trim() || '20')
if (!Number.isFinite(monthlyLimitUsd) || monthlyLimitUsd <= 0) {
  fail('NEWS_MONTHLY_LIMIT_USD must be a number above 0')
}

const tokens: Partial<Record<ReporterId, string>> = {}
for (const id of REPORTER_IDS) {
  const t = env[`PRESS_TOKEN_${id.toUpperCase()}`]?.trim() ?? ''
  if (t !== '') tokens[id] = t
}
const botIds = storyBotIds(tokens, env)
if (botIds.fo.size === 0) {
  fail('no front-office bot ids: set STORY_FO_BOT_IDS (ray=<id>,...) or FO_TOKEN_*')
}

// No write to Discord from this process, whatever code path: the guard is installed before any
// client is made. Barlow's reads also go through a GET-only fetch.
globalThis.fetch = refuseDiscordWrites(globalThis.fetch.bind(globalThis))
const fetchJson = discordGetJson(barlow, getOnlyFetch(globalThis.fetch))

const log = (m: string): void => console.error(m)

const me = (await fetchJson('/users/@me')) as { id?: unknown; username?: unknown }
if (me.id !== botUserIdOfToken(barlow)) fail('PRESS_TOKEN_BARLOW: /users/@me does not match')
log(`story-dryrun: reading #chel as ${String(me.username)} (GET only)`)

// Imported after the checks, so a bad setup never opens a pool.
const { default: Anthropic } = await import('@anthropic-ai/sdk')
const { anthropicModelCall } = await import('../../news/writer.ts')
const { fetchNewsFacts } = await import('../../news/web-client.ts')
const q = await import('@eanhl/db/queries')
// The URL rule is not enough: the session itself must be read only, or nothing runs.
const { sql } = await import('@eanhl/db')
const readOnly = await readOnlySession(async () => {
  const rows = await sql`SHOW transaction_read_only`
  return String((rows[0] as Record<string, unknown> | undefined)?.['transaction_read_only'] ?? '')
})
if (!readOnly) fail('the database session is not read only (SHOW transaction_read_only is not on)')
const { createDbEditorStore } = await import('./db-store.ts')

// The database reads (the dry run store keeps only the read methods of this store).
const reads = await createDbEditorStore(log)
const title = await q.listTitleMembers()
const { known, joined } = membersAtStart(
  title?.members.map((m) => m.playerId) ?? [],
  await q.listClubNights(new Date(0), after!.at),
  await q.listClubNights(after!.at, before!.at),
)
const names = new Map<number, string>()
for (const m of title?.members ?? []) names.set(m.playerId, m.name)
for (const r of await reads.roster()) names.set(r.playerId, r.name)

const result = await replayStoryEditor({
  after: after!.at,
  before: before!.at,
  stepMin,
  cursor: after!.id ?? snowflakeAt(after!.at),
  beforeId: before!.id,
  reads,
  knownMemberIds: known,
  joinedInWindow: joined,
  deps: {
    log,
    read: { fetchJson, botIds },
    guildId,
    channelId,
    chelRoleId: CHEL_ROLE_ID,
    call: anthropicModelCall(new Anthropic({ apiKey }), model),
    models,
    monthlyLimitUsd,
    fetchFacts: (night) =>
      fetchNewsFacts({ webBaseUrl, token: internalToken, kind: 'night', key: night }),
  },
})

const report = `${formatReplay(result, names)}\nModel: ${model}; story request: ${models.extract ?? model}; beat texts and review: ${models.write ?? model}\n`
console.log(report)
if (outPath !== null) {
  writeFileSync(outPath, report, { encoding: 'utf8', mode: 0o600 })
  log(`story-dryrun: report written to ${outPath}`)
}
process.exit(0)
