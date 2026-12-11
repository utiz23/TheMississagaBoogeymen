import { INTERNAL_TOKEN_HEADER } from '../web-client.ts'
import type { LineupSlot, PregameLineup } from './ready-text.ts'

/**
 * Reads who starts where for the lineup card post (task ready-bunk-voice): the web's token
 * protected route `GET /internal/discord/pregame/lineup?title=<id>&players=<ids>`. Only the card's
 * words use it. Any failure (HTTP error, timeout, bad JSON) throws; the caller logs one line and
 * posts the names-only text.
 */

export const LINEUP_TIMEOUT_MS = 10_000

const POSITIONS = new Set<string>(['LW', 'C', 'RW', 'D', 'G'])

/** Checks the shape of the JSON and returns it, or throws. Pure. */
export function parsePregameLineup(json: unknown): PregameLineup {
  const o = json as { slots?: unknown; bench?: unknown } | null
  if (o === null || typeof o !== 'object' || !Array.isArray(o.slots) || !Array.isArray(o.bench)) {
    throw new Error('lineup route: unexpected JSON shape')
  }
  const slots: LineupSlot[] = o.slots.map((raw: unknown) => {
    const s = raw as Record<string, unknown> | null
    if (
      s === null ||
      typeof s !== 'object' ||
      typeof s['pos'] !== 'string' ||
      !POSITIONS.has(s['pos']) ||
      typeof s['open'] !== 'boolean' ||
      (s['name'] !== null && typeof s['name'] !== 'string') ||
      (s['playerId'] !== null && typeof s['playerId'] !== 'number')
    ) {
      throw new Error('lineup route: bad slot')
    }
    return {
      pos: s['pos'] as LineupSlot['pos'],
      playerId: s['playerId'] as number | null,
      name: s['name'] as string | null,
      open: s['open'],
    }
  })
  const bench = o.bench.map((raw: unknown) => {
    const b = raw as Record<string, unknown> | null
    if (b === null || typeof b !== 'object' || typeof b['name'] !== 'string') {
      throw new Error('lineup route: bad bench entry')
    }
    return { playerId: Number(b['playerId']), name: b['name'] }
  })
  return { slots, bench }
}

export async function fetchPregameLineup(opts: {
  webBaseUrl: string
  token: string
  titleId: number
  playerIds: readonly number[]
  fetchImpl?: typeof fetch
  timeoutMs?: number
}): Promise<PregameLineup> {
  const url = `${opts.webBaseUrl.replace(/\/+$/, '')}/internal/discord/pregame/lineup?title=${String(opts.titleId)}&players=${opts.playerIds.join(',')}`
  const ctl = new AbortController()
  const timer = setTimeout(() => ctl.abort(), opts.timeoutMs ?? LINEUP_TIMEOUT_MS)
  let json: unknown
  try {
    const res = await (opts.fetchImpl ?? fetch)(url, {
      headers: { [INTERNAL_TOKEN_HEADER]: opts.token },
      signal: ctl.signal,
    })
    if (!res.ok) throw new Error(`lineup route HTTP ${String(res.status)}`)
    try {
      json = await res.json()
    } catch (err: unknown) {
      if (ctl.signal.aborted) throw err
      throw new Error('lineup route: bad JSON')
    }
  } finally {
    clearTimeout(timer)
  }
  return parsePregameLineup(json)
}
