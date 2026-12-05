import {
  foDb,
  getClubSeason,
  listNegotiationsAdmin,
  listNoSign,
  listPressBoxAudit,
  listPressRoster,
  listTurns,
  monthSpend,
  settingsFromRow,
  settingsSql,
  talkSpend,
} from '@eanhl/db/queries'
import type { FoSettings } from '@eanhl/db/front-office'
import { aiReadOf, buildTalkRows, formatEdmonton, type AiRead, type TalkRow } from './data.ts'

/**
 * The reads of /admin/front-office. Read only.
 *
 * Fail closed: the settings are read STRICTLY here (not with `getFoSettings`, which turns any
 * error into "all OFF" and would show a switch as OFF that may really be ON). When the settings
 * cannot be read, the page shows an error and no controls, and reads nothing else. Every other
 * part fails soft: `null` means "could not be read" and the page says so.
 */

export type SettingsRead =
  | { state: 'ok'; settings: FoSettings; rowMissing: boolean }
  | { state: 'not_ready' }
  | { state: 'error' }

export interface NoSignView {
  playerId: number
  name: string
  /** The operator's private note (admin page only). */
  note: string | null
  sinceText: string | null
}

export interface AuditView {
  id: string
  atText: string | null
  actor: string
  summary: string
}

export interface FrontOfficePageData {
  settings: SettingsRead
  /** Whole-month spend in dollars, or null when it could not be read. */
  monthSpend: number | null
  talks: TalkRow[] | null
  seasonLabel: string | null
  /** The flags of the running season; null when they could not be read. */
  noSign: NoSignView[] | null
  /** Current members a flag can be set for (not flagged yet). */
  candidates: { playerId: number; name: string }[]
  audit: AuditView[] | null
}

const soft = async <T>(p: Promise<T>): Promise<T | null> => {
  try {
    return await p
  } catch {
    return null
  }
}

/** PostgreSQL "undefined table" (42P01) or "undefined column" (42703), also behind a driver wrapper. */
function isMissingTable(err: unknown): boolean {
  let e: unknown = err
  for (let depth = 0; depth < 4 && typeof e === 'object' && e !== null; depth++) {
    const code = (e as { code?: unknown }).code
    if (code === '42P01' || code === '42703') return true
    e = (e as { cause?: unknown }).cause
  }
  return false
}

export async function readSettings(): Promise<SettingsRead> {
  try {
    const rows = await foDb().execute<Record<string, unknown>>(settingsSql())
    const row = rows[0]
    return {
      state: 'ok',
      settings: settingsFromRow(row as Parameters<typeof settingsFromRow>[0]),
      rowMissing: row === undefined,
    }
  } catch (err) {
    return isMissingTable(err) ? { state: 'not_ready' } : { state: 'error' }
  }
}

export async function loadFrontOfficePage(
  now: Date,
  viewerPlayerId: number | null,
): Promise<FrontOfficePageData> {
  const settings = await readSettings()
  const empty: FrontOfficePageData = {
    settings,
    monthSpend: null,
    talks: null,
    seasonLabel: null,
    noSign: null,
    candidates: [],
    audit: null,
  }
  if (settings.state !== 'ok') return empty

  const [month, negotiations, season, roster, audit] = await Promise.all([
    soft(monthSpend(now)),
    soft(listNegotiationsAdmin(100)),
    soft(getClubSeason(now)),
    soft(listPressRoster()),
    soft(listPressBoxAudit(200)),
  ])

  const spend = new Map<number, number>()
  // Talk v3: what the AI last read in each talk (the dossier and the journal). Read only; a talk
  // whose turns cannot be read shows nothing.
  const aiReads = new Map<number, AiRead>()
  if (negotiations !== null) {
    await Promise.all(
      negotiations.map(async (t) => {
        const s = await soft(talkSpend(t.id))
        if (s !== null) spend.set(t.id, s)
        const turns = await soft(listTurns(t.id))
        const read = turns === null ? null : aiReadOf(turns)
        if (read !== null) aiReads.set(t.id, read)
      }),
    )
  }

  const flags = season === null ? null : await soft(listNoSign(season.id))
  const names = new Map((roster ?? []).map((p) => [p.playerId, p.name]))
  const flagged = new Set((flags ?? []).map((f) => f.playerId))

  return {
    ...empty,
    monthSpend: month,
    talks:
      negotiations === null
        ? null
        : buildTalkRows(negotiations, spend, viewerPlayerId, settings.settings.roundCap, aiReads),
    seasonLabel: season?.label ?? null,
    noSign:
      flags === null
        ? null
        : flags.map((f) => ({
            playerId: f.playerId,
            name: names.get(f.playerId) ?? `player ${String(f.playerId)}`,
            note: f.note,
            sinceText: formatEdmonton(f.createdAt),
          })),
    candidates: (roster ?? [])
      .filter((p) => !flagged.has(p.playerId))
      .map((p) => ({ playerId: p.playerId, name: p.name })),
    audit:
      audit === null
        ? null
        : audit
            .filter((a) => a.kind.startsWith('fo_'))
            .slice(0, 15)
            .map((a) => ({
              id: String(a.id),
              atText: formatEdmonton(a.at.toISOString()),
              actor: a.actorName,
              summary: a.summary,
            })),
  }
}
