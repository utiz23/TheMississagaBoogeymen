import type { ContractHistoryRow } from '@eanhl/db/queries'
import { mergeHistory, type TitleLine } from './history.ts'
import {
  buildCalendarFromTitles,
  makeCalendar,
  type CalendarSeason,
  type SeasonCalendar,
} from './seasons.ts'

/**
 * The backfill's inputs as one JSON document (what a read-only psql run of the CLI's
 * `--print-sql` statement returns). Lets the plan run with no database at all: for evidence and
 * for the tests. Rows keep the database's snake_case names.
 */

export interface RawHistoryRow {
  player_id: number | string
  title_order: number | string
  source: 'ea' | 'archive' | 'games'
  sk_gp: number | string | null
  points: number | string | null
  gl_gp: number | string | null
  gl_wins: number | string | null
  sv_pct: number | string | null
  pos?: string | null
}

export interface InputsJson {
  history: RawHistoryRow[]
  /** `player_profiles.preferred_position`, the fallback for a player whose titles name no position. */
  positions?: { player_id: number | string; preferred_position: string | null }[]
  jerseys: { player_id: number | string; jersey_number: number | string | null }[]
  titles: { id: number; name: string; release_order: number | null; launched_at: string | null }[]
  /** The `club_seasons` table, when it exists (after 0089). Without it the calendar is built from the titles. */
  seasons?: {
    id: number
    game_title_id: number
    title_name: string
    title_order: number
    number: number
    starts_at: string
    ends_at: string | null
    estimated: boolean
  }[]
}

const n = (v: number | string | null): number => (v === null ? 0 : Number(v))

export function historyRowsFromJson(raw: readonly RawHistoryRow[]): ContractHistoryRow[] {
  return raw.map((r) => ({
    playerId: Number(r.player_id),
    titleOrder: Number(r.title_order),
    source: r.source,
    skaterGp: n(r.sk_gp),
    points: n(r.points),
    goalieGp: n(r.gl_gp),
    goalieWins: r.gl_wins === null ? null : Number(r.gl_wins),
    savePct: r.sv_pct === null ? null : Number(r.sv_pct),
    position: r.pos ?? null,
  }))
}

export function calendarFromJson(json: InputsJson): SeasonCalendar {
  if (json.seasons !== undefined && json.seasons.length > 0) {
    return makeCalendar(
      json.seasons.map(
        (s): CalendarSeason => ({
          id: s.id,
          titleId: s.game_title_id,
          titleName: s.title_name,
          titleOrder: s.title_order,
          number: s.number,
          startsAt: new Date(s.starts_at),
          endsAt: s.ends_at === null ? null : new Date(s.ends_at),
          estimated: s.estimated,
        }),
      ),
    )
  }
  return buildCalendarFromTitles(
    json.titles.flatMap((t) =>
      t.release_order === null
        ? []
        : [
            {
              id: t.id,
              name: t.name,
              releaseOrder: t.release_order,
              launchedAt:
                t.launched_at === null ? null : new Date(`${t.launched_at.slice(0, 10)}T00:00:00Z`),
            },
          ],
    ),
  )
}

export function inputsFromJson(json: InputsJson): {
  calendar: SeasonCalendar
  histories: Map<number, TitleLine[]>
  memberJerseys: Map<number, number | null>
  preferredPositions: Map<number, string>
} {
  return {
    calendar: calendarFromJson(json),
    histories: mergeHistory(historyRowsFromJson(json.history)),
    preferredPositions: new Map(
      (json.positions ?? []).flatMap((p) =>
        p.preferred_position === null ? [] : [[Number(p.player_id), p.preferred_position] as const],
      ),
    ),
    memberJerseys: new Map(
      json.jerseys.map((j) => [
        Number(j.player_id),
        j.jersey_number === null ? null : Number(j.jersey_number),
      ]),
    ),
  }
}
