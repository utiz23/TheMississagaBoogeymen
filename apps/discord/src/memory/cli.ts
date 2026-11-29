/**
 * Memory pass and backfill CLI. The backfill is the same code as the normal pass (D5): it reads
 * the stored history and writes only idempotent rows.
 *
 *   DATABASE_URL=... pnpm --filter @eanhl/discord memory -- [--apply] [--json]
 *
 * Default is a DRY RUN: it prints what it would write and writes nothing. `--apply` writes the
 * journal events and storylines (tables `news_memory_*`, migration 0091). It refuses to run
 * unless DATABASE_URL is set in the environment, and it prints the database host first.
 * A live `--apply` needs the operator's OK.
 */
import { createDbMemoryStore, runMemoryPass } from './pass.ts'

const apply = process.argv.includes('--apply')
const asJson = process.argv.includes('--json')

function dbTarget(url: string): string {
  try {
    const u = new URL(url)
    return `${u.hostname}:${u.port === '' ? '5432' : u.port}${u.pathname}`
  } catch {
    return '(unreadable DATABASE_URL)'
  }
}

const url = process.env['DATABASE_URL'] ?? ''
if (url === '') {
  console.error(
    'memory: DATABASE_URL is not set. Set it in the environment first (never read from .env here).',
  )
  process.exit(2)
}
console.error(`memory: ${apply ? 'APPLY' : 'dry run'} on ${dbTarget(url)}`)

const store = await createDbMemoryStore()
const report = await runMemoryPass({
  now: () => new Date(),
  log: (m) => console.error(m),
  store,
  dryRun: !apply,
})

if (asJson) {
  console.log(JSON.stringify(report, null, 2))
} else {
  console.log(`${apply ? 'wrote' : 'would write'}:`)
  console.log(
    `  events: ${String(report.events.found)} found, ${String(report.events.inserted)} ${apply ? 'inserted' : 'new'}`,
  )
  console.log(
    `  storylines: ${String(report.storylines.upserted)} upserted, ${String(report.storylines.resolved)} resolved`,
  )
  console.log(`  skipped (press "out"): ${String(report.skippedOut)}`)
  console.log(`  events by kind: ${JSON.stringify(report.byKind)}`)
  console.log(`  storylines by kind: ${JSON.stringify(report.storylineKinds)}`)
  for (const f of report.failures) console.log(`  FAILED: ${f}`)
  if (!apply) {
    for (const e of report.detail.events) {
      console.log(
        `  event ${e.kind} [${e.subjectPlayerIds.join(',')}] ${e.dedupeKey}: ${e.summary}`,
      )
    }
    for (const s of report.detail.plan.upserts) {
      console.log(
        `  storyline ${s.kind}/${s.status} [${s.subjectPlayerIds.join(',')}] ${s.dedupeKey}: ${s.title}`,
      )
    }
    for (const r of report.detail.plan.resolve) console.log(`  resolve ${r.dedupeKey}`)
  }
}
process.exit(report.failures.length > 0 ? 1 : 0)
