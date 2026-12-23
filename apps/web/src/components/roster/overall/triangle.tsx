// The three parts as one shape: 40 at the centre, 99 at the corners, a dashed line at 70.
import type { OverallNumbers } from '@eanhl/db/skill'
import { trianglePoints, wholeNumber } from '@/lib/overall/section-model'

const SIZE = 200

const path = (points: readonly [number, number][]) =>
  points.map(([x, y]) => `${x.toFixed(1)},${y.toFixed(1)}`).join(' ')

const shape = (n: OverallNumbers) => trianglePoints([n.offence, n.defence, n.possession], SIZE)

const describe = (n: OverallNumbers) =>
  `Offence ${wholeNumber(n.offence)}, Defence ${wholeNumber(n.defence)}, Possession ${wholeNumber(n.possession)}`

export function Triangle({
  numbers,
  versus,
}: {
  numbers: OverallNumbers
  versus?: OverallNumbers
}) {
  const outer = trianglePoints([99, 99, 99], SIZE)
  const centre = SIZE * 0.56
  const mine = shape(numbers)
  const theirs = versus === undefined ? null : shape(versus)
  const label =
    versus === undefined ? describe(numbers) : `${describe(numbers)}. Teammate: ${describe(versus)}`
  return (
    <svg className="ovr-triangle" viewBox="0 0 200 186" role="img" aria-label={label}>
      <polygon className="ovr-tri-grid" points={path(outer)} />
      {outer.map(([x, y]) => (
        <line
          key={`${String(x)}-${String(y)}`}
          className="ovr-tri-grid"
          x1={SIZE / 2}
          y1={centre}
          x2={x}
          y2={y}
        />
      ))}
      <polygon className="ovr-tri-average" points={path(trianglePoints([70, 70, 70], SIZE))} />
      <polygon className="ovr-tri-mine" points={path(mine)} />
      {mine.map(([x, y], i) => (
        <circle key={i} className="ovr-tri-dot" cx={x} cy={y} r={3.5} />
      ))}
      {theirs !== null && (
        <>
          <polygon className="ovr-tri-theirs" points={path(theirs)} />
          {theirs.map(([x, y], i) => (
            <circle key={i} className="ovr-tri-theirs-dot" cx={x} cy={y} r={3.5} />
          ))}
        </>
      )}
      <text x={SIZE / 2} y={16} textAnchor="middle">
        OFFENCE
      </text>
      <text x={4} y={182} textAnchor="start">
        DEFENCE
      </text>
      <text x={196} y={182} textAnchor="end">
        POSSESSION
      </text>
    </svg>
  )
}
