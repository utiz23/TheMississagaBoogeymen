import type { TitleProfile } from '@eanhl/db/queries'
import { PlayerLink } from '@/components/ui/player-link'
import { arrowOf, partShare, rankedProfiles, wholeNumber } from '@/lib/overall/section-model'
import { Arrow } from './arrow'

export function TeamTab({
  playerId,
  profiles,
}: {
  playerId: number
  profiles: readonly TitleProfile[]
}) {
  return (
    <ol className="ovr-team">
      {rankedProfiles(profiles).map((p) => {
        const value = p.detail.overall?.overall ?? null
        return (
          <li key={p.playerId} className={p.playerId === playerId ? 'is-me' : undefined}>
            <span className="ovr-team-rank">{p.detail.rank ?? '–'}</span>
            <PlayerLink playerId={p.playerId} className="ovr-team-name">
              {p.gamertag}
            </PlayerLink>
            <span className="ovr-team-line" aria-hidden>
              <span className="ovr-mark" style={{ left: `${String(partShare(70) * 100)}%` }} />
              {value !== null && (
                <span
                  className="ovr-team-dot"
                  style={{ left: `${String(partShare(value) * 100)}%` }}
                />
              )}
            </span>
            <span className="ovr-team-value">{wholeNumber(value)}</span>
            <span className="ovr-team-arrow">
              <Arrow change={arrowOf(value, p.detail.arrowFrom)} />
            </span>
          </li>
        )
      })}
    </ol>
  )
}
