'use client'

// The points behind a score. The rows are stored by the worker; this only draws them.
import { Repeat2, Shield, Target, type LucideIcon } from 'lucide-react'
import type { Part, PointsRow } from '@eanhl/db/skill'
import { INGREDIENT_LABELS, signedPoints, totalLine } from '@/lib/overall/section-model'

export const PARTS: readonly Part[] = ['offence', 'defence', 'possession']

export const PART_META: Record<Part, { label: string; Icon: LucideIcon }> = {
  offence: { label: 'Offence', Icon: Target },
  defence: { label: 'Defence', Icon: Shield },
  possession: { label: 'Possession', Icon: Repeat2 },
}

export function rowLabel(key: PointsRow['key']): string {
  if (key === 'other') return 'Other: position mix and the pull toward 70'
  if (key === 'offence' || key === 'defence' || key === 'possession') return PART_META[key].label
  return INGREDIENT_LABELS[key]
}

export function weightLabel(weight: number | null): string {
  return weight === null ? '' : `${String(Math.round(Math.abs(weight) * 100))}%`
}

export function TotalLine({ value }: { value: number }) {
  const t = totalLine(value)
  return (
    <p className="ovr-total">
      70 average {t.diff} = <strong>{t.total}</strong>
    </p>
  )
}

/** A bar from the middle: red to the right for a plus, grey to the left for a minus. */
function MidBar({ points, max }: { points: number; max: number }) {
  const width = max > 0 ? (Math.min(Math.abs(points), max) / max) * 50 : 0
  return (
    <span className="ovr-mid" aria-hidden>
      <span
        className={points < 0 ? 'ovr-mid-fill is-minus' : 'ovr-mid-fill'}
        style={{ width: `${String(width)}%` }}
      />
    </span>
  )
}

export function PointsDrop({
  rows,
  value,
  wide = false,
  note,
}: {
  rows: readonly PointsRow[]
  /** The score the rows explain. */
  value: number
  /** The full-width Overall table with column names. */
  wide?: boolean
  note?: string
}) {
  const max = Math.max(0, ...rows.map((r) => Math.abs(r.points)))
  return (
    <div className={wide ? 'ovr-drop is-wide' : 'ovr-drop'}>
      {wide && (
        <div className="ovr-drop-row ovr-drop-head">
          <span>Part</span>
          <span>Share</span>
          <span>Against the average opponent</span>
          <span>Points</span>
        </div>
      )}
      {rows.map((r) => (
        <div className="ovr-drop-row" key={r.key}>
          <span className="ovr-drop-name">{rowLabel(r.key)}</span>
          <span className="ovr-drop-weight">{weightLabel(r.weight)}</span>
          <MidBar points={r.points} max={max} />
          <span className={r.points < 0 ? 'ovr-drop-points is-minus' : 'ovr-drop-points'}>
            {signedPoints(r.points)}
          </span>
        </div>
      ))}
      <TotalLine value={value} />
      {note !== undefined && <p className="ovr-drop-note">{note}</p>}
    </div>
  )
}
