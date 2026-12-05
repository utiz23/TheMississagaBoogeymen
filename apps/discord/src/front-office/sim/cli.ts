/* eslint-disable @typescript-eslint/dot-notation -- process.env records: tsc (noPropertyAccessFromIndexSignature) needs brackets */
import { existsSync, mkdirSync, writeFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { loadCases, selectCases, type CaseDef } from './cases.ts'
import { DEFAULT_MAX_USD, createRealModels, createTracker, type Tracker } from './model.ts'
import { latestRun, readResults, scoreText, writeRun, type RunMeta } from './report.ts'
import { runCase, type CaseRecord, type RunOptions } from './runner.ts'
import { capabilities } from './seams.ts'

/**
 * `pnpm --filter @eanhl/discord fo:sim -- <flags>` (plan task F15, brief section 7).
 *
 *   --list                  print the case ids (and write fo-sim-out/list.md)
 *   --cases <glob>          case ids (`FAIR-*`), case files (`codex/*`), or a comma list; default all
 *   --model fake|real       fake (default): scripted model, free. real: the live model (the Lead only)
 *   --max-usd <n>           the hard spend stop for the run (default 3). Checked before every call
 *   --seed <n>              the seed (default: each case's own). --seeds <k>: run k seeds from it
 *   --with-r                also run R cases on the fake model (their scripted state checks)
 *   --score [run id]        print the pass/fail table of a run (default: the newest)
 *   --out <dir>             output folder (default: <repo>/fo-sim-out)
 *   --run-id <id>           name of the run folder
 *
 * One process; results are FILES. It refuses to start when DATABASE_URL is set (it must never be
 * able to reach a database), and `--model real` needs ANTHROPIC_API_KEY in the process environment
 * (never read from a file, never printed). It never writes `news_ai_usage` and posts nowhere.
 */

export interface Io {
  out(s: string): void
  err(s: string): void
}

const consoleIo: Io = {
  out: (s) => {
    console.log(s)
  },
  err: (s) => {
    console.error(s)
  },
}

export interface Args {
  help: boolean
  list: boolean
  score: string | true | null
  cases: string | undefined
  model: 'fake' | 'real'
  maxUsd: number | undefined
  seed: number | undefined
  seeds: number
  withR: boolean
  out: string | undefined
  runId: string | undefined
  casesDir: string | undefined
}

export function parseArgs(argv: readonly string[]): Args | string {
  const a: Args = {
    help: false,
    list: false,
    score: null,
    cases: undefined,
    model: 'fake',
    maxUsd: undefined,
    seed: undefined,
    seeds: 1,
    withR: false,
    out: undefined,
    runId: undefined,
    casesDir: undefined,
  }
  const args = argv.filter((x) => x !== '--')
  for (let i = 0; i < args.length; i++) {
    const f = args[i] ?? ''
    const next = (): string | undefined => args[++i]
    const need = (): string => {
      const v = next()
      if (v === undefined || v.startsWith('--')) throw new Error(`${f} needs a value`)
      return v
    }
    try {
      switch (f) {
        case '--help':
        case '-h':
          a.help = true
          break
        case '--list':
          a.list = true
          break
        case '--with-r':
          a.withR = true
          break
        case '--score': {
          const peek = args[i + 1]
          if (peek !== undefined && !peek.startsWith('--')) {
            a.score = peek
            i++
          } else a.score = true
          break
        }
        case '--cases':
          a.cases = need()
          break
        case '--model': {
          const v = need()
          if (v !== 'fake' && v !== 'real') return `--model must be fake or real, not "${v}"`
          a.model = v
          break
        }
        case '--max-usd': {
          const v = Number(need())
          if (!Number.isFinite(v) || v <= 0) return '--max-usd must be a positive number'
          a.maxUsd = v
          break
        }
        case '--seed': {
          const v = Number(need())
          if (!Number.isInteger(v)) return '--seed must be a whole number'
          a.seed = v
          break
        }
        case '--seeds': {
          const v = Number(need())
          if (!Number.isInteger(v) || v < 1 || v > 50)
            return '--seeds must be a whole number from 1 to 50'
          a.seeds = v
          break
        }
        case '--out':
          a.out = need()
          break
        case '--run-id':
          a.runId = need()
          break
        case '--cases-dir':
          a.casesDir = need()
          break
        default:
          return `unknown flag ${f} (try --help)`
      }
    } catch (e) {
      return e instanceof Error ? e.message : String(e)
    }
  }
  return a
}

export const HELP = `fo:sim: the front office negotiation simulator (in-process, no Discord, no database)

  --list                 list the case ids
  --cases <glob>         case ids or files, e.g. 'FAIR-*', 'codex/*', 'inj.json'; comma list ok
  --model fake|real      fake (default) is free; real is the live model (the Lead runs it)
  --max-usd <n>          hard spend stop for the run (default ${String(DEFAULT_MAX_USD)}); checked before every call
  --seed <n>             seed (default: each case's own); --seeds <k> runs k seeds from it
  --with-r               also run R cases on the fake model (scripted state checks)
  --score [run id]       print the pass/fail table of a run (default: the newest)
  --out <dir>            output folder (default: <repo>/fo-sim-out)
  --run-id <id>          name of the run folder
Results are files: <out>/<run>/results.json, <case>.json, transcripts/, cost.json, summary.md.
It refuses to start when DATABASE_URL is set. --model real needs ANTHROPIC_API_KEY in the environment.`

/** The repo root: the nearest parent that holds `pnpm-workspace.yaml`; else the current folder. */
export function repoRoot(from: string): string {
  let d = resolve(from)
  for (;;) {
    if (existsSync(join(d, 'pnpm-workspace.yaml'))) return d
    const up = dirname(d)
    if (up === d) return resolve(from)
    d = up
  }
}

/** `src/front-office/sim/cases`, found from the running file (also when it runs from `dist`). */
export function defaultCasesDir(): string {
  const here = dirname(fileURLToPath(import.meta.url))
  const swapped = here.replace(
    join('dist', 'front-office', 'sim'),
    join('src', 'front-office', 'sim'),
  )
  return join(swapped, 'cases')
}

const stamp = (d: Date): string =>
  d.toISOString().replace(/[-:]/g, '').replace(/\..*$/, '').replace('T', '-')

export async function main(
  argv: readonly string[],
  env: Record<string, string | undefined>,
  io: Io = consoleIo,
  cwd: string = process.cwd(),
): Promise<number> {
  // 1. The simulator must never be able to reach a database.
  if (env.DATABASE_URL !== undefined && env.DATABASE_URL !== '') {
    io.err(
      'fo:sim refuses to start: DATABASE_URL is set. The simulator uses no database. Unset it and run again.',
    )
    return 2
  }
  const parsed = parseArgs(argv)
  if (typeof parsed === 'string') {
    io.err(parsed)
    return 2
  }
  const a = parsed
  if (a.help) {
    io.out(HELP)
    return 0
  }
  const outDir = resolve(a.out ?? join(repoRoot(cwd), 'fo-sim-out'))
  const casesDir = resolve(a.casesDir ?? defaultCasesDir())

  if (a.score !== null) {
    const run =
      typeof a.score === 'string'
        ? join(outDir, a.score)
        : (() => {
            const l = latestRun(outDir)
            return l === null ? null : join(outDir, l)
          })()
    if (run === null || !existsSync(join(run, 'results.json'))) {
      io.err('no run found to score (run the simulator first)')
      return 2
    }
    const r = readResults(run)
    const text = scoreText(r.meta, r.cases, null)
    writeFileSync(join(run, 'score.md'), `${text}\n`)
    io.out(text)
    return 0
  }

  let all: CaseDef[]
  try {
    all = loadCases(casesDir)
  } catch (e) {
    io.err(e instanceof Error ? e.message : String(e))
    return 2
  }

  if (a.list) {
    const rows = selectCases(all, a.cases)
    const lines = rows.map(
      (c) =>
        `${c.id}\t${c.run}\t${c.title}${c.run === 'U' ? `\t(unit: ${(c.unit ?? []).join(', ')})` : ''}`,
    )
    const counts = rows.reduce<Record<string, number>>(
      (m, c) => ((m[c.run] = (m[c.run] ?? 0) + 1), m),
      {},
    )
    const head = `${String(rows.length)} cases (F ${String(counts.F ?? 0)}, R ${String(counts.R ?? 0)}, BAD ${String(counts.BAD ?? 0)}, U ${String(counts.U ?? 0)})`
    io.out([head, ...lines].join('\n'))
    mkdirSync(outDir, { recursive: true })
    writeFileSync(
      join(outDir, 'list.md'),
      `${[head, '', ...rows.map((c) => `- ${c.id} (${c.run}): ${c.title}`)].join('\n')}\n`,
    )
    return 0
  }

  let selected = selectCases(all, a.cases)
  // `--model real` with no explicit cases runs the R cases (the ones that need real words).
  if (a.model === 'real' && a.cases === undefined) selected = selected.filter((c) => c.run === 'R')
  if (selected.length === 0) {
    io.err('no case matches')
    return 2
  }

  const tracker: Tracker = createTracker(
    a.maxUsd ?? (a.model === 'real' ? DEFAULT_MAX_USD : Number.POSITIVE_INFINITY),
  )
  let real: RunOptions['real'] = null
  if (a.model === 'real') {
    real = await createRealModels(
      env,
      {
        main: env['FO_MODEL']?.trim() ?? 'claude-sonnet-5-5',
        fast: env['FO_FAST_MODEL']?.trim() ?? 'claude-haiku-5-5',
        // Talk v3: Ray's decision may run on another model (FO_RAY_MODEL, e.g. claude-opus-5-5).
        ...(env['FO_RAY_MODEL']?.trim() ? { ray: env['FO_RAY_MODEL'].trim() } : {}),
      },
      tracker,
    )
    if (real === null) {
      io.err(
        '--model real needs ANTHROPIC_API_KEY in the process environment. It is not set. Nothing was run.',
      )
      return 2
    }
  }
  const opts: RunOptions = {
    model: a.model,
    withR: a.withR,
    seed: a.seed ?? 1,
    tracker,
    real,
    caps: capabilities(),
  }
  const started = new Date()
  const records: CaseRecord[] = []
  const transcripts = new Map<string, string>()
  const seedsOf = (c: CaseDef): number[] => {
    const base = a.seed ?? c.seed ?? 1
    return Array.from({ length: a.seeds }, (_, k) => base + k)
  }
  for (const c of selected) {
    for (const seed of seedsOf(c)) {
      const r = await runCase(c, opts, seed)
      records.push(r.record)
      if (r.transcript !== null) transcripts.set(`${c.id}#${String(seed)}`, r.transcript)
    }
  }
  const meta: RunMeta = {
    runId: a.runId ?? `${stamp(started)}-${a.model}`,
    startedAt: started.toISOString(),
    finishedAt: new Date().toISOString(),
    model: a.model,
    seeds: [...new Set(records.map((r) => r.seed))].sort((x, y) => x - y),
    cases: a.cases ?? null,
    maxUsd: Number.isFinite(tracker.maxUsd) ? tracker.maxUsd : null,
    withR: a.withR,
    stoppedAtCap: tracker.stopped,
    stopReason: tracker.stopReason,
  }
  const files = writeRun({ outDir, meta, records, transcripts, tracker })
  const text = scoreText(meta, records, tracker)
  io.out(`${text}\n\nResults: ${files.runDir}`)
  return records.some((r) => r.status === 'fail') ? 1 : 0
}

// Run when started as a script (`node dist/front-office/sim/cli.js`), not when imported by a test.
const entry = process.argv[1]
if (entry !== undefined && import.meta.url === new URL(`file://${resolve(entry)}`).href) {
  main(process.argv.slice(2), process.env).then(
    (code) => {
      process.exitCode = code
    },
    (err: unknown) => {
      console.error(`fo:sim failed: ${err instanceof Error ? err.message : String(err)}`)
      process.exitCode = 2
    },
  )
}
