import type { PositionGroup } from '@eanhl/db/skill'

/** The site's position colours (globals.css), in the order the section shows them. */
export const POSITIONS: readonly { key: PositionGroup; label: string; color: string }[] = [
  { key: 'W', label: 'Wing', color: 'var(--pos-w)' },
  { key: 'C', label: 'Centre', color: 'var(--pos-c)' },
  { key: 'D', label: 'Defence', color: 'var(--pos-d)' },
]

/** One bar split by position, with a legend. `shown` writes the legend value. */
export function PositionSplit({
  games,
  shown,
}: {
  games: Record<PositionGroup, number>
  shown: 'games' | 'percent'
}) {
  const total = games.W + games.C + games.D
  const share = (key: PositionGroup) => (total > 0 ? games[key] / total : 0)
  return (
    <div className="ovr-split">
      <div className="ovr-split-bar" aria-hidden>
        {POSITIONS.filter((p) => games[p.key] > 0).map((p) => (
          <span key={p.key} style={{ flexGrow: games[p.key], background: p.color }} />
        ))}
      </div>
      <ul>
        {POSITIONS.map((p) => (
          <li key={p.key}>
            <i style={{ background: p.color }} />
            {p.label}{' '}
            {shown === 'games' ? games[p.key] : `${String(Math.round(share(p.key) * 100))}%`}
          </li>
        ))}
      </ul>
    </div>
  )
}
