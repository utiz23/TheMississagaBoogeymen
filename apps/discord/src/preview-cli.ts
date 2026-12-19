/**
 * Render one game's post, or one unlock message, to disk without touching the
 * database or Discord:
 *   DISCORD_INTERNAL_TOKEN=… WEB_INTERNAL_URL=http://localhost:3000 \
 *     pnpm --filter @eanhl/discord preview --match-id 1234 [--out ./discord-preview]
 *     pnpm --filter @eanhl/discord preview --unlock 5678 [--out ./discord-preview]
 *     pnpm --filter @eanhl/discord preview --night 2026-12-18 [--so-far] [--out ./discord-preview]
 * `--night` writes payload.json and night.png (no database, no Discord; no article link).
 */
import { buildGameResultPayload, buildNightPayload, buildUnlockPayload } from './message.ts'
import { fetchGameResult, fetchNightCard, fetchUnlock } from './web-client.ts'
import { renderLineup, renderNight, renderUnlock } from './render.ts'
import { writeDryRunFiles } from './dry-run.ts'

function arg(name: string): string | undefined {
  const i = process.argv.indexOf(name)
  return i === -1 ? undefined : process.argv[i + 1]
}

const matchId = Number.parseInt(arg('--match-id') ?? '', 10)
const unlockId = Number.parseInt(arg('--unlock') ?? '', 10)
const night = arg('--night') ?? ''
const soFar = process.argv.includes('--so-far')
const outDir = arg('--out') ?? './discord-preview'
const token = process.env['DISCORD_INTERNAL_TOKEN'] ?? ''
const webBaseUrl = (process.env['WEB_INTERNAL_URL'] ?? 'http://localhost:3000').replace(/\/+$/, '')
const siteUrl = (process.env['DISCORD_SITE_URL'] ?? 'https://boogeymen.app').replace(/\/+$/, '')
const valid = (n: number) => Number.isSafeInteger(n) && n > 0

const validNight = /^\d{4}-\d{2}-\d{2}$/.test(night)

if ((!valid(matchId) && !valid(unlockId) && !validNight) || token.length < 16) {
  console.error(
    'usage: DISCORD_INTERNAL_TOKEN=… preview (--match-id N | --unlock N | --night YYYY-MM-DD [--so-far]) [--out DIR]',
  )
  process.exit(2)
}

if (validNight) {
  const card = await fetchNightCard({ webBaseUrl, token, night, soFar })
  const image = await renderNight({ webBaseUrl, token, night, soFar, timeoutMs: 30_000 })
  const payload = buildNightPayload(card, { siteUrl, articleUrl: null, hasImage: true })
  console.log(`wrote ${await writeDryRunFiles(outDir, `night-${night}`, payload, image)}`)
} else if (valid(unlockId)) {
  const u = await fetchUnlock({ webBaseUrl, token, eventId: unlockId })
  if ('skip' in u) {
    console.log(`unlock ${String(unlockId)}: skip (${u.skip})`)
    process.exit(0)
  }
  const image =
    u.graphic === 'none'
      ? null
      : await renderUnlock({
          webBaseUrl,
          token,
          eventId: unlockId,
          graphic: u.graphic,
          timeoutMs: 30_000,
        })
  const payload = buildUnlockPayload(u, { siteUrl, hasImage: image !== null })
  console.log(
    `wrote ${await writeDryRunFiles(outDir, `unlock-${String(unlockId)}`, payload, image)}`,
  )
} else {
  const result = await fetchGameResult({ webBaseUrl, token, matchId })
  const image =
    result.lineupCardCount > 0
      ? await renderLineup({ webBaseUrl, token, matchId, timeoutMs: 30_000 })
      : null
  const payload = buildGameResultPayload(result, { siteUrl, hasImage: image !== null })
  console.log(`wrote ${await writeDryRunFiles(outDir, matchId, payload, image)}`)
}
