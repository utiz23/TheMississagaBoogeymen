// Feud detector (detectFeuds): opens a feud when a reporter-player relationship
// reaches "feud" or "war", heals it when the level cools. Pure. A retired reporter's
// rows are ignored: no new feud, and an open one heals (its row counts as missing).
import type { MemoryEventDraft } from './types.js'
import { RETIRED_REPORTER_IDS, type ReporterId } from '../reporters.js'
import type { RelLevel } from '../relationships.js'
import { nightKey } from '../keys.js'

export interface FeudInput {
  playerId: number
  name: string
  reporter: ReporterId
  level: RelLevel
  lastEventAt: Date
}

export interface OpenFeud {
  playerId: number
  reporter: ReporterId
}

// "simmering" is in neither list on purpose: it avoids flapping.
const FEUD_LEVELS: readonly RelLevel[] = ['feud', 'war']
const HEALED_LEVELS: readonly RelLevel[] = ['neutral', 'warm', 'fan', 'glazing']

const pairKey = (playerId: number, reporter: ReporterId): string => `${playerId}:${reporter}`

export function detectFeuds(args: {
  rows: FeudInput[]
  openFeuds: OpenFeud[]
  now: Date
}): MemoryEventDraft[] {
  const { openFeuds, now } = args
  const rows = args.rows.filter((r) => !RETIRED_REPORTER_IDS.includes(r.reporter))
  const night = nightKey(now)
  const open = new Set(openFeuds.map((f) => pairKey(f.playerId, f.reporter)))
  const rowByPair = new Map(rows.map((r) => [pairKey(r.playerId, r.reporter), r]))
  const out: MemoryEventDraft[] = []

  for (const r of rows) {
    const pair = pairKey(r.playerId, r.reporter)
    if (!FEUD_LEVELS.includes(r.level) || open.has(pair)) continue
    out.push({
      dedupeKey: `feud_started:${pair}:${night}`,
      kind: 'feud_started',
      source: 'relationship',
      trust: 'fact',
      occurredAt: r.lastEventAt,
      night,
      matchId: null,
      gameTitleId: null,
      subjectPlayerIds: [r.playerId],
      subjectClub: false,
      subjectReporter: r.reporter,
      summary: `${r.reporter} and ${r.name} are in a ${r.level}`.slice(0, 240),
      data: { level: r.level },
      importance: r.level === 'war' ? 4 : 3,
      expiresAt: null,
    })
  }

  for (const f of openFeuds) {
    const pair = pairKey(f.playerId, f.reporter)
    const row = rowByPair.get(pair)
    if (row && !HEALED_LEVELS.includes(row.level)) continue
    // Row missing, or level cooled to neutral/warm/fan/glazing: the feud is over.
    out.push({
      dedupeKey: `feud_healed:${pair}:${night}`,
      kind: 'feud_healed',
      source: 'relationship',
      trust: 'fact',
      occurredAt: now,
      night,
      matchId: null,
      gameTitleId: null,
      subjectPlayerIds: [f.playerId],
      subjectClub: false,
      subjectReporter: f.reporter,
      summary: `${f.reporter} and ${row ? row.name : `player ${f.playerId}`} made peace`.slice(
        0,
        240,
      ),
      data: { level: row ? row.level : null },
      importance: 2,
      expiresAt: null,
    })
  }
  return out
}
