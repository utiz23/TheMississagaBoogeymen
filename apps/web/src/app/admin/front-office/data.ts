import type { Sheet } from '@eanhl/db/front-office'
import { formatCapHit, termShort, typeLabel } from '../../../lib/contracts/format.ts'

/**
 * Data shaping for /admin/front-office (pure; the page loads the inputs). The talk list takes the
 * admin read (`listNegotiationsAdmin`), which has no private talk internals, and copies the fields
 * one by one, so nothing private can ride along.
 */

export interface TalkInput {
  id: number
  playerId: number
  gamertag: string
  state: string
  origin: string
  mode: string
  roundsUsed: number
  sheetVersion: number
  sheet: Sheet | null
  openedAt: string
  executedAt: string | null
  endedReason: string | null
  overrideNote: string | null
}

export interface Controls {
  freeze: boolean
  resume: boolean
  abort: boolean
  undo: boolean
  /** Only for `reversed` and `overridden`: the explicit way to let the player negotiate again. */
  reopen: boolean
}

// The same sets as the queries (`freezeTalk`, `abortTalk`, `undoOfficeDeal`, `reopenTalk`). They only decide
// which buttons to draw; the queries check the state again inside their transaction.
const FREEZABLE = ['open', 'offered', 'parked', 'idle']
const ABORTABLE = [
  'open',
  'offered',
  'accepted',
  'parked',
  'frozen',
  'idle',
  'blocked',
  'blocked_stale',
]

export function controlsFor(state: string): Controls {
  return {
    freeze: FREEZABLE.includes(state),
    resume: state === 'frozen',
    abort: ABORTABLE.includes(state),
    undo: state === 'executed',
    reopen: state === 'reversed' || state === 'overridden',
  }
}

const STATE_TEXT = new Map<string, string>([
  ['open', 'Talking'],
  ['offered', 'Offer on the table'],
  ['accepted', 'Accepted, signing'],
  ['executed', 'Signed'],
  ['ended', 'Player walked away'],
  ['parked', 'Parked (spend limit)'],
  ['frozen', 'Frozen by you'],
  ['cancelled', 'Aborted by you'],
  ['blocked', 'Blocked (cap or rules)'],
  ['blocked_stale', 'Blocked (deal changed)'],
  ['reversed', 'Undone by you'],
  ['overridden', 'Overridden by you'],
  ['idle', 'Quiet'],
])

export function stateLabel(state: string): string {
  return STATE_TEXT.get(state) ?? state
}

export const formatUsd = (n: number): string => `$${n.toFixed(2)}`

/** How full a cap is. Warn from 80% (no new talk opens), stop from 95% (running talks stop too). */
export function spendShare(
  spent: number,
  cap: number,
): { pct: number; level: 'ok' | 'warn' | 'stop' } {
  if (cap <= 0) return spent > 0 ? { pct: 100, level: 'stop' } : { pct: 0, level: 'ok' }
  const pct = Math.min(100, Math.round((spent / cap) * 100))
  return { pct, level: pct >= 95 ? 'stop' : pct >= 80 ? 'warn' : 'ok' }
}

export function sheetSummary(sheet: Sheet | null): string | null {
  if (sheet === null) return null
  const t = sheet.terms
  return `${typeLabel(t.contractType)} · ${formatCapHit(t.capHit)} · ${termShort(t.seasons)} · sheet ${String(sheet.version)}`
}

/** "Dec 20, 11:00 AM" in America/Edmonton; null for no date or a bad one. */
export function formatEdmonton(iso: string | null): string | null {
  if (iso === null) return null
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return null
  return new Intl.DateTimeFormat('en-US', {
    timeZone: 'America/Edmonton',
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  }).format(d)
}

export interface TalkRow {
  id: number
  playerId: number
  gamertag: string
  state: string
  stateText: string
  origin: string
  mode: string
  roundsText: string
  /** "$0.42", or "unknown" when the spend could not be read. */
  spendText: string
  /** The offer or the signed terms in words. Never the talk's private numbers. */
  sheetText: string | null
  openedText: string | null
  executedText: string | null
  endedReason: string | null
  /** The operator's own private override reason; only on an overridden talk. */
  note: string | null
  /** The talk is about the signed-in operator's own player (FO3: typing the name is required). */
  own: boolean
  controls: Controls
}

export function buildTalkRows(
  talks: readonly TalkInput[],
  spend: ReadonlyMap<number, number>,
  viewerPlayerId: number | null,
  roundCap: number,
): TalkRow[] {
  return talks.map((t) => {
    const spent = spend.get(t.id)
    return {
      id: t.id,
      playerId: t.playerId,
      gamertag: t.gamertag,
      state: t.state,
      stateText: stateLabel(t.state),
      origin: t.origin,
      mode: t.mode,
      roundsText: `${String(t.roundsUsed)} of ${String(roundCap)} rounds`,
      spendText: spent === undefined ? 'unknown' : formatUsd(spent),
      sheetText: sheetSummary(t.sheet),
      openedText: formatEdmonton(t.openedAt),
      executedText: formatEdmonton(t.executedAt),
      endedReason: t.endedReason,
      note: t.state === 'overridden' ? t.overrideNote : null,
      own: viewerPlayerId !== null && t.playerId === viewerPlayerId,
      controls: controlsFor(t.state),
    }
  })
}
