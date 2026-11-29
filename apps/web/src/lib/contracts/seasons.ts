/**
 * Club seasons (contracts v2). One EASHL club season ends with Club Finals and lasts about 70
 * days; a game title holds about five. A deal's term is a number of club seasons, so the season
 * calendar is the clock: "seasons left" counts seasons, not titles.
 *
 * The calendar comes from the table `club_seasons`. Older titles (NHL 22 to NHL 26) have no
 * published dates: their year (launch to the next title's launch) is split into 5 equal seasons
 * and marked `estimated`. Seasons that are not in the table yet (the rest of the current title,
 * the next titles) are virtual: they continue the numbering, five per title, so a deal can name
 * "Season 4, NHL 28" before the table has that row.
 */

import { titleNameOffset } from './format.ts'

export const SEASONS_PER_TITLE = 5
const DAY_MS = 86_400_000

/** One season of the calendar. `id` is null for a season built in memory (before 0089). */
export interface CalendarSeason {
  id: number | null
  titleId: number
  titleName: string
  /** `game_titles.release_order`. */
  titleOrder: number
  /** 1 to 5 within the title. */
  number: number
  startsAt: Date
  /** Null while the season is running or its end is not set. */
  endsAt: Date | null
  estimated: boolean
}

/** The calendar sorted by (title order, number). */
export interface SeasonCalendar {
  seasons: readonly CalendarSeason[]
}

export function sortSeasons(seasons: readonly CalendarSeason[]): CalendarSeason[] {
  return [...seasons].sort((a, b) => a.titleOrder - b.titleOrder || a.number - b.number)
}

export function makeCalendar(seasons: readonly CalendarSeason[]): SeasonCalendar {
  return { seasons: sortSeasons(seasons) }
}

/** A season by place in the line, with a name for the pages. */
export interface SeasonRef {
  index: number
  titleName: string
  number: number
  /** False for a virtual season (not in the table yet). */
  known: boolean
  /** "Season 4, NHL 28". */
  label: string
  /** "S4 NHL 28" (cards, tables). */
  short: string
}

function ref(index: number, titleName: string, number: number, known: boolean): SeasonRef {
  return {
    index,
    titleName,
    number,
    known,
    label: `Season ${String(number)}, ${titleName}`,
    short: `S${String(number)} ${titleName}`,
  }
}

/** The season at a place in the line; past the table's end the numbering continues. */
export function seasonAt(cal: SeasonCalendar, index: number): SeasonRef | null {
  if (index < 0) return null
  const known = cal.seasons[index]
  if (known !== undefined) return ref(index, known.titleName, known.number, true)
  const last = cal.seasons[cal.seasons.length - 1]
  if (last === undefined) return null
  const sinceLast = index - (cal.seasons.length - 1)
  const flat = last.number - 1 + sinceLast
  const titleShift = Math.floor(flat / SEASONS_PER_TITLE)
  const number = (flat % SEASONS_PER_TITLE) + 1
  const name = titleShift === 0 ? last.titleName : titleNameOffset(last.titleName, titleShift)
  if (name === null) return null
  return ref(index, name, number, false)
}

/** Place of a season in the line, by title order and number; null when it is not in the table. */
export function seasonIndexOf(
  cal: SeasonCalendar,
  titleOrder: number,
  number: number,
): number | null {
  const i = cal.seasons.findIndex((s) => s.titleOrder === titleOrder && s.number === number)
  return i < 0 ? null : i
}

/** Place of a season by its table id. */
export function seasonIndexById(cal: SeasonCalendar, id: number): number | null {
  const i = cal.seasons.findIndex((s) => s.id === id)
  return i < 0 ? null : i
}

/** The first season of a title, or null when the title has none. */
export function firstSeasonOfTitle(cal: SeasonCalendar, titleOrder: number): number | null {
  const i = cal.seasons.findIndex((s) => s.titleOrder === titleOrder)
  return i < 0 ? null : i
}

/** The last season of a title in the table, or null when the title has none. */
export function lastSeasonOfTitle(cal: SeasonCalendar, titleOrder: number): number | null {
  let last: number | null = null
  cal.seasons.forEach((s, i) => {
    if (s.titleOrder === titleOrder) last = i
  })
  return last
}

/**
 * The season that is running at `now`: the latest season that has started. A season whose end has
 * passed stays current until the GM starts the next one. Null before the first season.
 */
export function currentSeasonIndex(cal: SeasonCalendar, now: Date): number | null {
  let current: number | null = null
  cal.seasons.forEach((s, i) => {
    if (s.startsAt.getTime() <= now.getTime()) current = i
  })
  return current
}

/** Seasons left on a deal that covers `length` seasons from `signedIndex`, seen from `currentIndex`. */
export function seasonsLeft(length: number, signedIndex: number, currentIndex: number): number {
  return Math.max(0, length - Math.max(0, currentIndex - signedIndex))
}

/** Place of the last season of a deal. */
export function lastSeasonIndex(length: number, signedIndex: number): number {
  return signedIndex + length - 1
}

/** A title the calendar is built from. */
export interface CalendarTitle {
  id: number
  name: string
  releaseOrder: number
}

/**
 * Real launch dates of the titles that have none in `game_titles.launched_at` (public release
 * dates; the calendar marks the seasons they produce as estimated). A launch date in the database
 * wins over these.
 */
export const FALLBACK_LAUNCH_DATES: Readonly<Record<number, string>> = {
  22: '2021-10-15',
  23: '2022-10-14',
  24: '2023-10-06',
  25: '2024-10-04',
  26: '2025-10-01',
}

/** The current title's published seasons (task contracts-v2, Lead's defaults). */
export const NHL27_SEASON_DATES: readonly {
  number: number
  startsAt: string
  endsAt: string | null
}[] = [
  { number: 1, startsAt: '2026-09-04', endsAt: '2026-11-19' },
  { number: 2, startsAt: '2026-11-19', endsAt: null },
]

/** First and last title order that get seasons (NHL 19 and older archive titles do not). */
export const FIRST_SEASON_TITLE = 22
export const CURRENT_PUBLISHED_TITLE = 27

const utc = (iso: string) => new Date(`${iso}T00:00:00Z`)

/** Split [launch, nextLaunch) into 5 equal seasons, in whole days. */
export function estimateSeasons(
  title: CalendarTitle,
  launch: Date,
  nextLaunch: Date,
): CalendarSeason[] {
  const days = Math.round((nextLaunch.getTime() - launch.getTime()) / DAY_MS)
  const edge = (k: number) =>
    new Date(launch.getTime() + Math.round((k * days) / SEASONS_PER_TITLE) * DAY_MS)
  return Array.from({ length: SEASONS_PER_TITLE }, (_, k) => ({
    id: null,
    titleId: title.id,
    titleName: title.name,
    titleOrder: title.releaseOrder,
    number: k + 1,
    startsAt: edge(k),
    endsAt: edge(k + 1),
    estimated: true,
  }))
}

/**
 * The calendar as migration 0089 seeds it: NHL 22 to NHL 26 estimated from launch dates
 * (`launchedAt` from `game_titles` when set, else the fallback), NHL 27 from the published dates.
 */
export function buildCalendarFromTitles(
  titles: readonly (CalendarTitle & { launchedAt: Date | null })[],
): SeasonCalendar {
  const byOrder = new Map(titles.map((t) => [t.releaseOrder, t] as const))
  const launchOf = (order: number): Date | null => {
    const t = byOrder.get(order)
    if (order === CURRENT_PUBLISHED_TITLE)
      return utc(NHL27_SEASON_DATES[0]?.startsAt ?? '2026-09-04')
    if (t?.launchedAt != null) return t.launchedAt
    const fallback = FALLBACK_LAUNCH_DATES[order]
    return fallback === undefined ? null : utc(fallback)
  }
  const out: CalendarSeason[] = []
  for (let order = FIRST_SEASON_TITLE; order < CURRENT_PUBLISHED_TITLE; order++) {
    const title = byOrder.get(order)
    const launch = launchOf(order)
    const next = launchOf(order + 1)
    if (title === undefined || launch === null || next === null) continue
    out.push(...estimateSeasons(title, launch, next))
  }
  const current = byOrder.get(CURRENT_PUBLISHED_TITLE)
  if (current !== undefined) {
    for (const s of NHL27_SEASON_DATES) {
      out.push({
        id: null,
        titleId: current.id,
        titleName: current.name,
        titleOrder: current.releaseOrder,
        number: s.number,
        startsAt: utc(s.startsAt),
        endsAt: s.endsAt === null ? null : utc(s.endsAt),
        estimated: false,
      })
    }
  }
  return makeCalendar(out)
}

/** The release order of the title that holds the season at a place in the line (virtual seasons too). */
export function titleOrderAt(cal: SeasonCalendar, index: number): number | null {
  const known = cal.seasons[index]
  if (known !== undefined) return known.titleOrder
  const last = cal.seasons[cal.seasons.length - 1]
  if (last === undefined || index < 0) return null
  const flat = last.number - 1 + (index - (cal.seasons.length - 1))
  return last.titleOrder + Math.floor(flat / SEASONS_PER_TITLE)
}
