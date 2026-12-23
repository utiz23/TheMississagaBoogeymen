import type { TitleProfile } from '@eanhl/db/queries'
import { RECIPE_V1 } from '@eanhl/db/skill'
import { wholeNumber } from '@/lib/overall/section-model'
import { POSITIONS } from './position-meta'

export function PositionsTab({ me }: { me: TitleProfile }) {
  const total = me.detail.positions.reduce((sum, p) => sum + p.games, 0)
  return (
    <div>
      <div className="ovr-three">
        {POSITIONS.map(({ key, label, color }) => {
          const at = me.detail.positions.find((p) => p.position === key)
          const games = at?.games ?? 0
          const share = total > 0 ? games / total : 0
          const value = at?.overall ?? null
          return (
            <div
              className="ovr-box ovr-position"
              key={key}
              style={{ '--ovr-pos': color } as React.CSSProperties}
            >
              <h3>{label}</h3>
              {value === null ? (
                <span className="ovr-needs">needs {RECIPE_V1.minGames.position} games</span>
              ) : (
                <span className="ovr-position-value">{wholeNumber(value)}</span>
              )}
              <div className="ovr-position-bar" aria-hidden>
                <span style={{ width: `${String(share * 100)}%` }} />
              </div>
              <span className="ovr-muted">
                {games} {games === 1 ? 'game' : 'games'} · {Math.round(share * 100)}%
              </span>
            </div>
          )
        })}
      </div>
      <p className="ovr-note">
        Centre is the hardest position: about 4 points lower for the same player.
      </p>
    </div>
  )
}
