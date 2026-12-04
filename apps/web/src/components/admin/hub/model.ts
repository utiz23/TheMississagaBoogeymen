import type { AdminHubStatus, HubPanel } from '@eanhl/db/queries'

/**
 * The admin hub, as data (task admin-hub). Pure: the page reads `AdminHubStatus` (each panel on its
 * own) and this file turns it into the lines the hub draws. Two rules run through all of it:
 *   - a panel that could not be read says "Could not be read" for that panel only. It is never a 0
 *     and never ON, and it never hides the other panels;
 *   - the hub only links. Nothing here can flip a switch; the switches stay on their own pages.
 * Times are America/Edmonton.
 */

const DAY_MS = 86_400_000
/** From this many days before the front office deadline, "read the preview" is on the Needs you list. */
export const DEADLINE_NOTICE_DAYS = 7

export const COULD_NOT_READ = 'Could not be read'
export const NOT_SET_UP = 'Not set up yet'

const plural = (n: number, one: string, many: string): string =>
  `${String(n)} ${n === 1 ? one : many}`

const edmonton = (opts: Intl.DateTimeFormatOptions, d: Date): string =>
  new Intl.DateTimeFormat('en-US', { timeZone: 'America/Edmonton', ...opts }).format(d)

/** "Dec 3, 5:10 AM" in America/Edmonton; the year is added when it is not the year of `now`. */
export function formatEdmontonTime(iso: string, now: Date): string | null {
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return null
  const sameYear = edmonton({ year: 'numeric' }, d) === edmonton({ year: 'numeric' }, now)
  return edmonton(
    {
      ...(sameYear ? {} : { year: 'numeric' }),
      month: 'short',
      day: 'numeric',
      hour: 'numeric',
      minute: '2-digit',
    },
    d,
  )
}

/** "3 h ago", "2 days ago". Under an hour is "under an hour ago". */
export function agoText(iso: string, now: Date): string | null {
  const t = new Date(iso).getTime()
  if (Number.isNaN(t)) return null
  const ms = now.getTime() - t
  if (ms < 0) return 'in the future'
  if (ms < 3_600_000) return 'under an hour ago'
  if (ms < DAY_MS) return `${String(Math.floor(ms / 3_600_000))} h ago`
  return `${plural(Math.floor(ms / DAY_MS), 'day', 'days')} ago`
}

// ── Needs you ────────────────────────────────────────────────────────────────

export interface NeedsItem {
  key: string
  href: string
  title: string
  detail: string | null
  /** `todo`: something is waiting. `unknown`: the count could not be read, so it may be waiting. */
  tone: 'todo' | 'unknown'
}

export interface NeedsView {
  items: NeedsItem[]
  /**
   * True when nothing is waiting. A count that could not be read is an item (tone `unknown`), so it
   * is never "all clear"; a table that is not on the database cannot hold anything waiting.
   */
  allClear: boolean
}

/** A count panel: a todo item when above 0, an "unknown" item on a read error, nothing otherwise. */
function countItem(
  panel: HubPanel<number>,
  make: (n: number) => Omit<NeedsItem, 'tone'>,
  unknown: Omit<NeedsItem, 'tone' | 'detail'>,
): NeedsItem | null {
  if (panel.state === 'ok') return panel.value > 0 ? { ...make(panel.value), tone: 'todo' } : null
  // A table that is not on this database cannot hold anything waiting.
  if (panel.state === 'not_ready') return null
  return { ...unknown, detail: COULD_NOT_READ, tone: 'unknown' }
}

export function buildNeeds(s: AdminHubStatus, now: Date): NeedsView {
  const items: NeedsItem[] = []
  const add = (i: NeedsItem | null): void => {
    if (i !== null) items.push(i)
  }

  add(
    countItem(
      s.claimsWaiting,
      (n) => ({
        key: 'claims',
        href: '/admin/press-box/memory',
        title: `${plural(n, 'claim', 'claims')} waiting for review`,
        detail: 'Confirm or reject on the memory page.',
      }),
      { key: 'claims', href: '/admin/press-box/memory', title: 'Claims waiting for review' },
    ),
  )
  add(
    countItem(
      s.contractsWaiting,
      (n) => ({
        key: 'contracts',
        href: '/admin/contracts',
        title: `${plural(n, 'contract proposal', 'contract proposals')} waiting for approval`,
        detail: 'Approve or change them on the contracts page.',
      }),
      {
        key: 'contracts',
        href: '/admin/contracts',
        title: 'Contract proposals waiting for approval',
      },
    ),
  )

  if (s.foTalks.state === 'ok') {
    const t = s.foTalks.value
    const stuck = t.frozen + t.blocked
    if (stuck > 0) {
      const parts = [
        t.frozen > 0 ? `${String(t.frozen)} frozen` : null,
        t.blocked > 0 ? `${String(t.blocked)} blocked` : null,
      ].filter((p): p is string => p !== null)
      add({
        key: 'fo-stuck',
        href: '/admin/front-office',
        title: `${plural(stuck, 'front office talk', 'front office talks')} frozen or blocked`,
        detail: `${parts.join(', ')}. Resume, abort or fix them on the front office page.`,
        tone: 'todo',
      })
    }
    if (t.parked > 0) {
      add({
        key: 'fo-parked',
        href: '/admin/front-office',
        title: `${plural(t.parked, 'front office talk', 'front office talks')} parked`,
        detail: 'Parked at the spend limit. They continue when there is room.',
        tone: 'todo',
      })
    }
  } else if (s.foTalks.state === 'error') {
    add({
      key: 'fo-stuck',
      href: '/admin/front-office',
      title: 'Front office talks frozen or blocked',
      detail: COULD_NOT_READ,
      tone: 'unknown',
    })
  }

  add(deadlineItem(s.deadline, now))

  return { items, allClear: items.length === 0 }
}

/**
 * The front office deadline: the season's end minus 24 hours. Same rule as `FO_LIMITS.deadlineLeadHours`
 * in packages/db/src/front-office/constants.ts (the deadline run starts then; a test pins the 24).
 */
export const DEADLINE_LEAD_HOURS = 24

/** The deadline time (ISO) for a season end, or null when the end is not a valid time. */
export function deadlineIso(endsAtIso: string): string | null {
  const t = new Date(endsAtIso).getTime()
  if (Number.isNaN(t)) return null
  return new Date(t - DEADLINE_LEAD_HOURS * 60 * 60 * 1000).toISOString()
}

/** Whole days from `now` to `endsAt`, rounded up; negative once it has passed. */
export function daysUntil(endsAtIso: string, now: Date): number | null {
  const t = new Date(endsAtIso).getTime()
  if (Number.isNaN(t)) return null
  return Math.ceil((t - now.getTime()) / DAY_MS)
}

function deadlineItem(p: AdminHubStatus['deadline'], now: Date): NeedsItem | null {
  const seasonEnd = p.state === 'ok' ? p.value?.endsAt : undefined
  if (seasonEnd === undefined || seasonEnd === null) return null
  const endsAt = deadlineIso(seasonEnd)
  if (endsAt === null) return null
  const end = new Date(endsAt).getTime()
  if (Number.isNaN(end)) return null
  const left = end - now.getTime()
  const when = formatEdmontonTime(endsAt, now)
  const base = { key: 'deadline', href: '/admin/front-office', tone: 'todo' } as const
  if (left > DEADLINE_NOTICE_DAYS * DAY_MS) return null
  if (left > DAY_MS) {
    const days = Math.ceil(left / DAY_MS)
    return {
      ...base,
      title: `The front office deadline is in ${String(days)} days`,
      detail: `Read the deadline preview before it runs${when === null ? '' : ` (${when})`}.`,
    }
  }
  if (left > 0) {
    return {
      ...base,
      title: 'The front office deadline is less than a day away',
      detail: `Read the deadline preview now${when === null ? '' : ` (the run starts ${when})`}.`,
    }
  }
  if (left > -DAY_MS) {
    return {
      ...base,
      title: 'The front office deadline run has started',
      detail: 'Check what the deadline run did on the front office page.',
    }
  }
  return null
}

// ── Status strip ─────────────────────────────────────────────────────────────

export type StatusTone = 'on' | 'off' | 'unknown'

export interface StatusItem {
  key: string
  label: string
  href: string
  tone: StatusTone
  /** "ON", "OFF", "Not set up yet" or "Could not be read". */
  text: string
}

function switchItem(
  key: string,
  label: string,
  href: string,
  on: boolean | null,
  state: HubPanel<unknown>['state'],
): StatusItem {
  if (state === 'error') return { key, label, href, tone: 'unknown', text: COULD_NOT_READ }
  if (state === 'not_ready') return { key, label, href, tone: 'unknown', text: NOT_SET_UP }
  return { key, label, href, tone: on === true ? 'on' : 'off', text: on === true ? 'ON' : 'OFF' }
}

/** The value of an ok panel, else null. */
const valueOf = <T>(p: HubPanel<T>): T | null => (p.state === 'ok' ? p.value : null)

export function buildSwitches(s: AdminHubStatus): StatusItem[] {
  const fo = valueOf(s.foSwitches)
  const cl = valueOf(s.claimSwitches)
  const FO = '/admin/front-office'
  const MEM = '/admin/press-box/memory'
  return [
    switchItem('news', 'News desk', '/admin/news', valueOf(s.newsDesk), s.newsDesk.state),
    switchItem(
      'memory',
      'Memory to writers',
      MEM,
      valueOf(s.memoryToWriters),
      s.memoryToWriters.state,
    ),
    switchItem('claims-extract', 'Claims extract', MEM, cl?.extract ?? null, s.claimSwitches.state),
    switchItem(
      'claims-writers',
      'Claims to writers',
      MEM,
      cl?.toWriters ?? null,
      s.claimSwitches.state,
    ),
    switchItem('fo-talks', 'Front office talks', FO, fo?.talksOn ?? null, s.foSwitches.state),
    switchItem('fo-goals', 'Front office goals', FO, fo?.goalsOn ?? null, s.foSwitches.state),
    switchItem(
      'fo-deadline',
      'Front office deadline',
      FO,
      fo?.deadlineOn ?? null,
      s.foSwitches.state,
    ),
    switchItem(
      'background',
      'Player background questions',
      '/admin/press-box',
      valueOf(s.background),
      s.background.state,
    ),
  ]
}

export interface SpendView {
  /** "$4.25 of $20.00 (21%)", or "Could not be read". */
  text: string
  level: 'ok' | 'warn' | 'stop' | 'unknown'
  /** 0 to 100 for a bar; null when unknown. */
  pct: number | null
}

export const formatUsd = (n: number): string => `$${n.toFixed(2)}`

/** Warn from 80% of the limit, stop from 95% (the same steps as the front office page). */
export function buildSpend(p: HubPanel<number>, limitUsd: number): SpendView {
  if (p.state !== 'ok') {
    return {
      text: p.state === 'not_ready' ? NOT_SET_UP : COULD_NOT_READ,
      level: 'unknown',
      pct: null,
    }
  }
  const pct =
    limitUsd > 0 ? Math.min(100, Math.round((p.value / limitUsd) * 100)) : p.value > 0 ? 100 : 0
  return {
    text: `${formatUsd(p.value)} of ${formatUsd(limitUsd)} (${String(pct)}%)`,
    level: pct >= 95 ? 'stop' : pct >= 80 ? 'warn' : 'ok',
    pct,
  }
}

export interface LastGameView {
  /** "Dec 3, 5:10 AM", "No games yet" or "Could not be read". */
  text: string
  /** "3 h ago"; null when there is nothing to age. */
  ago: string | null
  known: boolean
}

export function buildLastGame(
  p: HubPanel<{ matchId: number; playedAt: string } | null>,
  now: Date,
): LastGameView {
  if (p.state !== 'ok') return { text: COULD_NOT_READ, ago: null, known: false }
  if (p.value === null) return { text: 'No games yet', ago: null, known: true }
  const when = formatEdmontonTime(p.value.playedAt, now)
  if (when === null) return { text: COULD_NOT_READ, ago: null, known: false }
  return { text: when, ago: agoText(p.value.playedAt, now), known: true }
}

export interface DeadlineView {
  /** "Jan 5, 12:00 AM (in 32 days)", "No season is running", or "Could not be read". */
  text: string
  known: boolean
}

export function buildDeadline(p: AdminHubStatus['deadline'], now: Date): DeadlineView {
  if (p.state !== 'ok')
    return { text: p.state === 'not_ready' ? NOT_SET_UP : COULD_NOT_READ, known: false }
  if (p.value === null) return { text: 'No season is running', known: true }
  if (p.value.endsAt === null) return { text: `${p.value.label}: no end date`, known: true }
  const at = deadlineIso(p.value.endsAt)
  if (at === null) return { text: COULD_NOT_READ, known: false }
  const when = formatEdmontonTime(at, now)
  const days = daysUntil(at, now)
  if (when === null || days === null) return { text: COULD_NOT_READ, known: false }
  const rel =
    days > 1 ? `in ${String(days)} days` : days === 1 ? 'in 1 day' : days === 0 ? 'today' : 'passed'
  return { text: `${when} (${rel})`, known: true }
}
