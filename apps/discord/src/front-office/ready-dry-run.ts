/**
 * Dry run of the "who's ready to play tonight?" ping (task whos-ready-ping). It reads the real
 * members, title and Club Finals state (read-only queries; point DATABASE_URL at a read-only
 * connection) and runs the real service code against a FAKE Discord and an in-memory audit table.
 * It never reads a bot token, never sends, and never writes to the database.
 *
 *   DATABASE_URL=… node apps/discord/dist/front-office/ready-dry-run.js [--date 2026-12-12] [--in 3,2,1,8,6]
 *     [--out ./ready-preview] [--render]
 *
 * `--date`: the night to simulate (default: the next Saturday, Edmonton time). `--in`: player ids
 * that answer "in" (default: the first five members). `--render` needs DISCORD_INTERNAL_TOKEN and
 * WEB_INTERNAL_URL (a web server on the same data) and writes the card PNG to `--out`.
 *
 * The card's positions come from the web's lineup route when DISCORD_INTERNAL_TOKEN and
 * WEB_INTERNAL_URL are set; if the route fails (or is not deployed yet) the card falls back to names
 * only, as in production. With the two variables unset the dry run uses a SAMPLE lineup (players
 * placed LW, C, RW, D, D in the order given) and says so.
 */
import { mkdir, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { createReadyPing, type ReadyAuditRow, type ReadyStore } from './ready.ts'
import type { ReadyRest } from './ready-rest.ts'
import {
  READY_NO,
  READY_YES,
  buildCardPost,
  type LineupSlot,
  type PregameLineup,
  type ReadyMode,
} from './ready-text.ts'
import { READY_NIGHTS, localParts, weekdayName } from './ready-time.ts'

function arg(name: string): string | undefined {
  const i = process.argv.indexOf(name)
  return i === -1 ? undefined : process.argv[i + 1]
}

/** The instant of a local Edmonton date and minute of the day (tries both UTC offsets). */
export function instantAtLocal(ymd: string, minutes: number): Date {
  const [y, m, d] = ymd.split('-').map(Number)
  for (const offset of [6, 7]) {
    const t = new Date(
      Date.UTC(y ?? 0, (m ?? 1) - 1, d ?? 1, 0, 0) + (minutes + offset * 60) * 60_000,
    )
    const p = localParts(t)
    if (p.ymd === ymd && p.minutes === minutes) return t
  }
  throw new Error(`no such local time: ${ymd} ${String(minutes)}`)
}

/** The next Saturday (today counts) in Edmonton time. */
export function nextSaturday(now: Date): string {
  const p = localParts(now)
  const days = (6 - p.weekday + 7) % 7
  const t = new Date(now.getTime() + days * 86_400_000)
  return localParts(t).ymd
}

const mask = (id: string | null): string => (id === null ? 'none' : `…${id.slice(-4)}`)

async function main(): Promise<void> {
  const ymd = arg('--date') ?? nextSaturday(new Date())
  const outDir = arg('--out') ?? './ready-preview'
  const wantRender = process.argv.includes('--render')
  const real = await (await import('./ready-store.ts')).loadReadyStore()
  const audit: ReadyAuditRow[] = []
  const store: ReadyStore = {
    ...real,
    audit: (since) => Promise.resolve(audit.filter((r) => r.at >= since)),
    write: (entry, at) => {
      audit.push({ at, ...entry })
      return Promise.resolve()
    },
  }
  const titleId = await store.activeTitleId()
  if (titleId === null) throw new Error('no active game title')
  const members = await store.members(titleId)
  const inIds = (
    arg('--in') ??
    members
      .slice(0, 5)
      .map((m) => String(m.playerId))
      .join(',')
  )
    .split(',')
    .map(Number)
  const yes = members
    .filter((m) => inIds.includes(m.playerId) && m.discordUserId !== null)
    .map((m) => m.discordUserId as string)

  console.log(`NIGHT ${ymd} (${weekdayName(localParts(instantAtLocal(ymd, 12 * 60)).weekday)})`)
  console.log(`TITLE id ${String(titleId)}; members with a game: ${String(members.length)}`)
  console.log('TAG LIST (live mode would ping these; trial pings nobody):')
  for (const m of members) {
    console.log(
      `  ${m.discordUserId === null ? 'NOT TAGGED' : 'tagged    '}  ${m.name} (${m.gamertag}) games=${String(m.games)} discord=${mask(m.discordUserId)}`,
    )
  }

  let seq = 0
  const printed: string[] = []
  const fakeRest = (mode: ReadyMode): ReadyRest => ({
    send: (bot, content, allowed) => {
      seq += 1
      printed.push(
        `--- ${mode} ping, posted by ${bot}, allowed_mentions=${JSON.stringify(allowed)}\n${content}`,
      )
      return Promise.resolve(`dry-${String(seq)}`)
    },
    sendImage: (bot, content, allowed) => {
      seq += 1
      printed.push(
        `--- ${mode} card post, by ${bot}, allowed_mentions=${JSON.stringify(allowed)}\n${content}`,
      )
      return Promise.resolve(`dry-${String(seq)}`)
    },
    react: () => Promise.resolve(),
    reactors: (_bot, _id, emoji) => Promise.resolve(emoji === READY_YES ? yes : []),
  })
  const webUrl = process.env['WEB_INTERNAL_URL']
  const webToken = process.env['DISCORD_INTERNAL_TOKEN']
  const useRoute = webUrl !== undefined && webToken !== undefined
  const byId = new Map(members.map((m) => [m.playerId, m]))
  /** SAMPLE slots (not the web's rules): the chosen players in the order LW, C, RW, D, D. */
  const sample = (playerIds: readonly number[]): PregameLineup => {
    const order = ['LW', 'C', 'RW', 'D', 'D'] as const
    const slots: LineupSlot[] = order.map((pos, i) => {
      const m = byId.get(playerIds[i] ?? -1)
      return { pos, playerId: m?.playerId ?? null, name: m?.name ?? null, open: m === undefined }
    })
    slots.push({ pos: 'G', playerId: null, name: null, open: true })
    return {
      slots,
      bench: playerIds.slice(5).flatMap((id) => {
        const m = byId.get(id)
        return m === undefined ? [] : [{ playerId: m.playerId, name: m.name }]
      }),
    }
  }
  const lineup = async (_t: number, playerIds: readonly number[]): Promise<PregameLineup> => {
    if (!useRoute) return sample(playerIds)
    const { fetchPregameLineup } = await import('./ready-lineup.ts')
    return fetchPregameLineup({ webBaseUrl: webUrl, token: webToken, titleId: _t, playerIds })
  }
  let cardPng: Uint8Array | null = null
  const render = async (tId: number, playerIds: readonly number[]): Promise<Uint8Array> => {
    if (!wantRender) return new Uint8Array()
    const { renderPregame } = await import('../render.ts')
    cardPng = await renderPregame({
      webBaseUrl: (process.env['WEB_INTERNAL_URL'] ?? 'http://localhost:3000').replace(/\/+$/, ''),
      token: process.env['DISCORD_INTERNAL_TOKEN'] ?? '',
      titleId: tId,
      playerIds,
      timeoutMs: 60_000,
    })
    return cardPng
  }

  for (const mode of ['trial', 'live'] as const) {
    const postAt = instantAtLocal(ymd, 16 * 60 + 30)
    const clock = { t: postAt }
    const ping = createReadyPing({
      mode,
      store,
      rest: fakeRest(mode),
      render: mode === 'trial' ? render : () => Promise.resolve(new Uint8Array()),
      lineup,
      log: (m) => console.log(`  log: ${m}`),
      now: () => clock.t,
    })
    await ping.pass()
    clock.t = new Date(postAt.getTime() + 60_000)
    await ping.pass() // the answers arrive; with 5 in the card goes out at once
    const start = READY_NIGHTS[localParts(postAt).weekday]
    if (start !== undefined) {
      clock.t = instantAtLocal(ymd, start.startMin)
      await ping.pass()
    }
  }
  // The other card variants, for the same night (text only).
  const ids = inIds.filter((id) => byId.has(id))
  const nameOf = (id: number): string => byId.get(id)?.name ?? ''
  for (const n of [4, 6]) {
    const pick = [
      ...ids,
      ...members.map((m) => m.playerId).filter((id) => !ids.includes(id)),
    ].slice(0, n)
    if (pick.length < n) continue
    const card = buildCardPost('trial', pick.map(nameOf), ymd, sample(pick))
    printed.push(
      `--- card text with ${String(n)} in${useRoute ? ' (sample slots)' : ''}\n${card.content}`,
    )
  }
  console.log(printed.join('\n'))
  console.log(
    useRoute
      ? '(card positions: the web lineup route; names only if it failed, see the log lines above)'
      : '(card positions: SAMPLE slots, players placed LW, C, RW, D, D in order; the web route is not read)',
  )
  console.log(
    `(answers simulated: ${READY_YES} from player ids ${inIds.join(', ')}; ${READY_NO} from nobody)`,
  )
  if (cardPng !== null) {
    await mkdir(outDir, { recursive: true })
    const file = path.resolve(outDir, `pregame-${ymd}.png`)
    await writeFile(file, cardPng)
    console.log(`CARD IMAGE ${file}`)
  } else {
    console.log('CARD IMAGE not rendered (pass --render with a web server to write one)')
  }
  process.exit(0)
}

// Run only when started as a script (the file is imported by tests for its two helpers).
if (
  process.argv[1]?.endsWith('ready-dry-run.js') ||
  process.argv[1]?.endsWith('ready-dry-run.ts')
) {
  main().catch((err: unknown) => {
    console.error('ready dry run failed:', err instanceof Error ? err.message : String(err))
    process.exit(1)
  })
}
