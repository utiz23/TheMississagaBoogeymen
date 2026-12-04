/* eslint-disable @typescript-eslint/dot-notation -- raw env records: tsc (noPropertyAccessFromIndexSignature) needs brackets */
/**
 * The deadline default run, by hand (plan task F11).
 *
 *   --preview   Prints who the run would sign, at what terms, and why. Read only: it writes
 *               nothing, posts nothing, calls no model. Safe at any time.
 *   --run       Runs the deadline default now. For the Lead only. Refused unless FO_DEADLINE_RUN=1,
 *               and it still obeys every rule of the service run: `deadline_on` must be ON, the
 *               mode must be `live`, and now must be in [deadline, season end).
 *
 * From the repo:      pnpm --filter @eanhl/discord fo:deadline -- --preview
 * On Hotel-Echo:      docker compose --profile frontoffice exec frontoffice \
 *                       node dist/front-office/deadline-cli.js --preview
 *
 * `--preview` needs DATABASE_URL (read access is enough), WEB_INTERNAL_URL and
 * DISCORD_INTERNAL_TOKEN. It needs no bot token. `--run` needs the whole front office config.
 */
import { pathToFileURL } from 'node:url'
import type { FoClubSeason } from '@eanhl/db/front-office'
import { formatUsd } from './checks.ts'
import {
  SKIP_TEXT,
  deadlineAt,
  edmontonStamp,
  planDeadline,
  runDeadline,
  type DeadlineDeps,
  type DeadlineReadDeps,
  type FoDeadlineStore,
  type PlanItem,
} from './deadline.ts'
import { sheetLabels } from './sheet-post.ts'
import type { CapSheetView, FoWebClient } from './web.ts'

type Env = Record<string, string | undefined>

export interface CliIo {
  out: (line: string) => void
  err: (line: string) => void
}

/** What `--preview` reads. */
export interface PreviewDeps {
  store: FoDeadlineStore
  web: FoWebClient
  now: () => Date
}

export interface CliLoaders {
  loadPreview(env: Env): Promise<PreviewDeps>
  loadRun(env: Env): Promise<DeadlineDeps>
}

const seasonsWord = (n: number): string => `${String(n)} ${n === 1 ? 'season' : 'seasons'}`

const signed = (n: number): string => (n > 0 ? `+${String(n)}` : String(n))

function termsText(t: { contractType: string; capHit: number; seasons: number }): string {
  return `${t.contractType}, ${formatUsd(t.capHit)} a season, ${seasonsWord(t.seasons)} (this season included)`
}

function whyText(i: PlanItem): string {
  if (i.why === 'table_offer')
    return "Ray's last offer on the table (it is higher than the standing deal)"
  return `the standing deal (fair deal with good will ${signed(i.goodwill)} and the coach's word ${signed(i.coach)})`
}

/** Admin text only: the site name, and the gamertag beside it when the two differ. */
const who = (i: Pick<PlanItem, 'name' | 'gamertag'>): string =>
  i.name === i.gamertag ? i.name : `${i.name} (${i.gamertag})`
const whoOf = (p: { name: string; gamertag: string } | null): string | null =>
  p === null ? null : who(p)

function signLines(n: number, i: PlanItem, season: FoClubSeason, cap: CapSheetView): string[] {
  const terms = i.terms
  if (terms === null) return []
  const last = sheetLabels(cap, terms.seasons, season.label).end
  const out = [
    `${String(n)}. ${who(i)}`,
    `   now:    ${i.contract.contractType}, ${formatUsd(i.contract.capHit)} a season, ends with this season`,
    `   signed: ${termsText(terms)}, last season ${last}`,
    `   why:    ${whyText(i)}`,
  ]
  if (i.cap?.ok === true)
    out.push(
      `   cap:    ${formatUsd(i.cap.payroll)} of ${formatUsd(i.cap.cap)} this season after this deal (fits)`,
    )
  if (i.silent) out.push('   press:  "Leave me out": signed silently, no line, not in the roundup')
  else if (i.pressLevel === 'easy')
    out.push('   press:  "Go easy": Sully posts his line, no scolding')
  else out.push('   press:  Sully posts his line; the roundup names him')
  if (i.openGoals > 0)
    out.push(
      `   goals:  ${String(i.openGoals)} open goal(s) will be scored first and can still move this offer`,
    )
  return out
}

/** The preview text, pure. */
export function formatPreview(a: {
  now: Date
  season: FoClubSeason | null
  deadlineOn: boolean
  items: readonly PlanItem[]
  cap: CapSheetView | null
  noSign: readonly string[]
  problem: string | null
}): string[] {
  const out: string[] = []
  out.push(
    'Deadline preview. Read only: nothing is written, nothing is posted, no model is called.',
  )
  out.push(`Now:      ${edmontonStamp(a.now)} (America/Edmonton)`)
  const deadline = a.season === null ? null : deadlineAt(a.season)
  if (a.season === null || deadline === null || a.season.endsAt === null) {
    out.push('Deadline: none. The club season has no end date, so the run signs nobody.')
    return out
  }
  out.push(`Deadline: ${edmontonStamp(deadline)} (America/Edmonton), ${deadline.toISOString()}`)
  out.push(`Season:   ${a.season.label}, ends ${edmontonStamp(new Date(a.season.endsAt))}`)
  out.push(
    `Switch deadline_on is ${a.deadlineOn ? 'ON' : 'OFF'}${a.deadlineOn ? '.' : ': the run does nothing until it is ON.'}`,
  )
  if (a.problem !== null) {
    out.push('')
    out.push(`Cannot plan: ${a.problem}`)
    return out
  }
  const sign = a.items.filter((i) => i.status === 'sign')
  const blocked = a.items.filter((i) => i.status === 'blocked')
  const skip = a.items.filter((i) => i.status === 'skip')
  const wait = a.items.filter((i) => i.status === 'wait')
  out.push(
    `Players: ${String(a.items.length)} (sign ${String(sign.length)}, blocked ${String(blocked.length)}, skipped ${String(skip.length)}, cannot read ${String(wait.length)}).`,
  )
  if (a.items.length === 0) out.push('No expiring player needs a deal.')

  const { season, cap } = a
  if (sign.length > 0 && cap !== null) {
    out.push('')
    out.push('WOULD SIGN (checked against the cap in this order):')
    sign.forEach((i, k) => out.push(...signLines(k + 1, i, season, cap)))
  }
  if (blocked.length > 0) {
    out.push('')
    out.push('NOT SIGNED, BLOCKED (the run records this and signs by hand only):')
    for (const i of blocked)
      out.push(
        `- ${who(i)}: wanted ${i.terms === null ? 'n/a' : termsText(i.terms)}. ${i.reason ?? 'blocked'}.`,
      )
  }
  if (skip.length > 0) {
    out.push('')
    out.push('SKIPPED (the run leaves these alone):')
    for (const i of skip)
      out.push(`- ${who(i)}: ${i.skip === null ? 'skipped' : SKIP_TEXT[i.skip]}`)
  }
  if (wait.length > 0) {
    out.push('')
    out.push('CANNOT READ YET (the run tries again on its next pass):')
    for (const i of wait) out.push(`- ${who(i)}: ${i.reason ?? 'not readable'}`)
  }
  out.push('')
  out.push(
    a.noSign.length === 0
      ? 'Do not sign: nobody is flagged.'
      : `Do not sign (flagged, so not in the lists above): ${a.noSign.join(', ')}.`,
  )
  out.push(
    'A deal here starts at once and this season counts as its first season (a 3-season deal adds 2 more seasons).',
  )
  out.push(
    "Good will and the coach's word are read at the run. Open goals are scored first, so a number can still move.",
  )
  return out
}

/** Reads everything and returns the preview text. Never writes. */
export async function previewDeadline(deps: PreviewDeps): Promise<string[]> {
  const now = deps.now()
  const settings = await deps.store.getSettings()
  const season = await deps.store.getClubSeason()
  if (season === null)
    return formatPreview({
      now,
      season,
      deadlineOn: settings.deadlineOn,
      items: [],
      cap: null,
      noSign: [],
      problem: null,
    })
  const noSignIds = await deps.store.listNoSignPlayerIds(season.id)
  const noSign: string[] = []
  for (const id of noSignIds)
    noSign.push(whoOf(await deps.store.getPlayer(id)) ?? `player ${String(id)}`)
  const read: DeadlineReadDeps = {
    store: deps.store,
    web: deps.web,
    log: () => undefined,
  }
  const got = await planDeadline(read, season, now)
  if (got.status === 'unavailable')
    return formatPreview({
      now,
      season,
      deadlineOn: settings.deadlineOn,
      items: [],
      cap: null,
      noSign,
      problem: got.why,
    })
  return formatPreview({
    now,
    season,
    deadlineOn: settings.deadlineOn,
    items: got.status === 'ok' ? got.plan.items : [],
    cap: got.status === 'ok' ? got.cap : null,
    noSign,
    problem: null,
  })
}

const USAGE = [
  'usage: fo:deadline -- --preview',
  '       FO_DEADLINE_RUN=1 fo:deadline -- --run   (Lead only; obeys deadline_on, live mode and the clock)',
]

/** The CLI, with the loaders injected so a test needs no database. Returns the exit code. */
export async function runCli(
  argv: readonly string[],
  env: Env,
  io: CliIo,
  loaders: CliLoaders,
): Promise<number> {
  const preview = argv.includes('--preview')
  const run = argv.includes('--run')
  if (preview === run) {
    for (const l of USAGE) io.err(l)
    return 2
  }
  if (run && env['FO_DEADLINE_RUN'] !== '1') {
    io.err('refused: --run needs FO_DEADLINE_RUN=1 in the environment. Use --preview to look.')
    return 1
  }
  try {
    if (preview) {
      for (const l of await previewDeadline(await loaders.loadPreview(env))) io.out(l)
      return 0
    }
    const deps = await loaders.loadRun(env)
    const r = await runDeadline(deps, deps.now())
    io.out(
      `deadline run: ${r.status}${r.detail === '' ? '' : ` (${r.detail})`}; signed ${String(r.signed)}, already done ${String(r.alreadyDone)}, blocked ${String(r.blocked)}, skipped ${String(r.skipped)}, waiting ${String(r.waiting)}, lines ${String(r.lines)}`,
    )
    return r.status === 'ran' || r.status === 'nothing_to_do' ? 0 : 1
  } catch (err: unknown) {
    io.err(`failed: ${err instanceof Error ? err.message : String(err)}`)
    return 1
  }
}

// ── the real loaders (not run by the tests) ────────────────────────────────

export const realLoaders: CliLoaders = {
  async loadPreview(env) {
    const token = env['DISCORD_INTERNAL_TOKEN'] ?? ''
    const webBaseUrl = (env['WEB_INTERNAL_URL'] ?? '').replace(/\/+$/, '')
    if (env['DATABASE_URL'] === undefined || token.length < 16 || webBaseUrl === '')
      throw new Error('needs DATABASE_URL, WEB_INTERNAL_URL and DISCORD_INTERNAL_TOKEN')
    const { loadDeadlineDbStore } = await import('./deadline-store.ts')
    const { createFoWebClient } = await import('./web.ts')
    return {
      store: await loadDeadlineDbStore(),
      web: createFoWebClient({ webBaseUrl, token }),
      now: () => new Date(),
    }
  },
  async loadRun(env) {
    const { loadFoConfig } = await import('./config.ts')
    const loaded = loadFoConfig(env)
    if (!loaded.ok) throw new Error(`front office config: ${loaded.problems.join('; ')}`)
    const config = loaded.config
    const { loadDeadlineDbStore } = await import('./deadline-store.ts')
    const { createFoWebClient } = await import('./web.ts')
    const { restFoDiscordOps } = await import('./discord-ops.ts')
    const log = (m: string): void => {
      console.log(m)
    }
    return {
      store: await loadDeadlineDbStore(),
      ops: restFoDiscordOps(config, log),
      web: createFoWebClient({ webBaseUrl: config.webBaseUrl, token: config.internalToken }),
      config,
      log,
      now: () => new Date(),
      sleep: (ms) => new Promise<void>((resolve) => setTimeout(resolve, ms)),
    }
  },
}

if (process.argv[1] !== undefined && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const code = await runCli(
    process.argv.slice(2),
    process.env,
    {
      out: (l) => {
        console.log(l)
      },
      err: (l) => {
        console.error(l)
      },
    },
    realLoaders,
  )
  process.exit(code)
}
