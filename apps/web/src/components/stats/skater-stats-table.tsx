'use client'

import { useMemo } from 'react'
import type { EASkaterExpandedRow } from '@eanhl/db/queries'
import { SKATER_METRICS } from './stats-table/skater-metrics.ts'
import { toSkaterDisplayRow, type SkaterInputRow } from './stats-table/row-adapters.ts'
import {
  mergeAllTimeRows,
  positionSubsets,
  withTrackedOnlyNote,
  type PositionData,
} from './stats-table/position-adapters.ts'
import { StatsTableShell } from './stats-table/stats-table-shell.tsx'
import type { PlayerMeta } from './stats-table/player-label.ts'
import type { SkaterDisplayRow, StatsSource, TableContract } from './stats-table/types.ts'
import { CONTRACT_VIEW, SKATER_VIEWS } from './stats-table/views.ts'
import type { SubsetData } from './stats-table/stats-table-shell.tsx'

export type { PlayerMeta }

interface SkaterStatsTableProps {
  rows: SkaterInputRow[]
  title: string
  /** Legacy free-text source line; superseded by `source` when given. */
  subtitle?: string
  allTimeRows?: SkaterInputRow[]
  allTimeSubtitle?: string
  /** Per-player metadata keyed by playerId: jersey/position line and row tooltip. */
  playerMeta?: Record<number, PlayerMeta>
  source?: StatsSource
  allTimeSource?: StatsSource
  /** EA-only expanded stats keyed by playerId (Active title + All mode). */
  expanded?: Record<number, EASkaterExpandedRow>
  /** The expanded query failed: base stats render with a notice. */
  expandedFailed?: boolean
  /** The rows query failed: render an error, never an empty/zero table. */
  state?: 'ok' | 'error'
  /** The All Time query failed: toggle shown disabled. */
  allTimeUnavailable?: boolean
  emptyMessage?: string
  /** Per-position rows: adds the Position pills (All · C · LW · RW · W · D). */
  positions?: PositionData
  /**
   * Approved pretend deals keyed by playerId (task contracts-a). Given and non-empty: the table
   * gets a CONTRACTS tab. Applies to the current season rows only; All Time rows show "—".
   */
  contracts?: Record<number, TableContract>
}

function attach(row: SkaterDisplayRow, byId: ReadonlyMap<number, TableContract>): SkaterDisplayRow {
  const deal = row.playerId === null ? undefined : byId.get(row.playerId)
  return deal === undefined ? row : { ...row, contract: deal }
}

function attachSubset(
  data: SubsetData<SkaterDisplayRow> | undefined,
  byId: ReadonlyMap<number, TableContract>,
): SubsetData<SkaterDisplayRow> | undefined {
  if (data === undefined || 'unavailable' in data) return data
  return { ...data, rows: data.rows.map((r) => attach(r, byId)) }
}

export function SkaterStatsTable(props: SkaterStatsTableProps) {
  const { rows, allTimeRows, expanded, positions } = props

  const expandedById = useMemo(
    () =>
      expanded === undefined
        ? undefined
        : new Map(Object.entries(expanded).map(([id, v]) => [Number(id), v] as const)),
    [expanded],
  )
  const hasExpanded = expandedById !== undefined && expandedById.size > 0

  const contractsById = useMemo(
    () =>
      props.contracts === undefined || Object.keys(props.contracts).length === 0
        ? undefined
        : new Map(Object.entries(props.contracts).map(([id, v]) => [Number(id), v] as const)),
    [props.contracts],
  )

  const currentRows = useMemo(() => {
    const base = rows.map((r) => toSkaterDisplayRow(r, expandedById))
    return contractsById === undefined ? base : base.map((r) => attach(r, contractsById))
  }, [rows, expandedById, contractsById])
  // All Time + position ALL must list everyone the position pills list: the career query only
  // knows members, so players seen only in tracked games are added from the position data.
  const allTimeAllPositions =
    positions?.allTime !== undefined && positions.allTime !== 'error'
      ? positions.allTime.ALL
      : undefined
  const allTime = useMemo(() => {
    const career = (allTimeRows ?? []).map((r) => toSkaterDisplayRow(r))
    const merged = mergeAllTimeRows(career, allTimeAllPositions)
    return merged.rows.length > 0 ? merged : undefined
  }, [allTimeRows, allTimeAllPositions])

  const subsets = useMemo(() => {
    if (positions === undefined) return undefined
    const base = positionSubsets(positions)
    if (contractsById === undefined) return base
    return {
      ...base,
      options: base.options.map((o) => {
        const current = attachSubset(o.current, contractsById)
        return { ...o, ...(current !== undefined ? { current } : {}) }
      }),
    }
  }, [positions, contractsById])

  const views = contractsById === undefined ? SKATER_VIEWS : [...SKATER_VIEWS, CONTRACT_VIEW]

  return (
    <StatsTableShell
      role="skaters"
      title={props.title}
      metrics={SKATER_METRICS}
      views={views}
      current={{
        rows: currentRows,
        hasExpanded,
        source: props.source ?? { kind: 'unspecified', label: props.subtitle ?? '' },
      }}
      {...(allTime !== undefined
        ? {
            allTime: {
              rows: allTime.rows,
              hasExpanded: allTime.hasExpanded,
              source: withTrackedOnlyNote(
                props.allTimeSource ?? {
                  kind: 'career',
                  label: props.allTimeSubtitle ?? 'Career totals · all clubs',
                },
                allTime.added,
                allTime.filled,
              ),
            },
          }
        : {})}
      {...(props.allTimeUnavailable === true ? { allTimeUnavailable: true } : {})}
      {...(props.state !== undefined ? { state: props.state } : {})}
      {...(props.expandedFailed === true ? { expandedFailed: true } : {})}
      {...(props.emptyMessage !== undefined ? { emptyMessage: props.emptyMessage } : {})}
      {...(props.playerMeta !== undefined ? { playerMeta: props.playerMeta } : {})}
      {...(subsets !== undefined ? { subsets } : {})}
    />
  )
}
