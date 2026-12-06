import { PlayerLink } from '@/components/ui/player-link'
import type { ChartPos } from '@/lib/depth-chart-build'
import type { DepthTableGroup } from '@/lib/roster-depth'
import './depth-chart.css'
import './depth-by-position.css'

interface TablePlayer {
  playerId: number
  gamertag: string
  playerName: string | null
}

const POSITION_NAMES: Record<ChartPos, string> = {
  LW: 'Left Wing',
  C: 'Center',
  RW: 'Right Wing',
  D: 'Defense',
  G: 'Goalie',
}

/**
 * The "Depth by position" drop-down under the depth chart on `/roster`. It
 * starts closed. Inside: one table per position (lib/roster-depth.ts) with
 * every player who has games there, his games and his share of the club's
 * games at the position. A row with a card on the chart has the red mark.
 *
 * The box has the chart's frame (.dc-module) and the summary line has the look
 * of the chart's section bars (.dc-section-bar), both from depth-chart.css.
 */
export function DepthByPosition({ table }: { table: DepthTableGroup<TablePlayer>[] }) {
  return (
    <details className="dc-module dbp">
      <summary className="dc-section-bar">
        <h3>
          <span className="accent">▌</span>Depth by position{' '}
          <span className="count">
            {String(table.length)}
            <span className="long"> POSITIONS</span>
          </span>
        </h3>
        <span className="rule" />
        <span className="units">GP at the position · share of the club&apos;s GP there</span>
        <span className="dbp-toggle" aria-hidden />
      </summary>
      <div className="dbp-tables">
        {table.map((group) => (
          <PositionTable key={group.pos} group={group} />
        ))}
      </div>
      <p className="dbp-key">
        <i className="pip" /> has a card at this position on the chart
      </p>
    </details>
  )
}

/** One position's table: every player with games there, GP and his share of the club's GP there. */
function PositionTable({ group }: { group: DepthTableGroup<TablePlayer> }) {
  return (
    <table className="dbp-table">
      <caption>
        <span className="pos">{group.pos}</span>
        <span className="name">{POSITION_NAMES[group.pos]}</span>
        <span className="total">
          <b>{String(group.totalGames)}</b> GP
        </span>
      </caption>
      <thead>
        <tr>
          <th scope="col">Player</th>
          <th scope="col" className="num">
            GP
          </th>
          <th scope="col" className="share">
            Share
          </th>
        </tr>
      </thead>
      <tbody>
        {group.rows.length === 0 ? (
          <tr>
            <td colSpan={3} className="none">
              No games at this position
            </td>
          </tr>
        ) : (
          group.rows.map((row) => (
            <tr key={row.player.playerId} className={row.onChart ? 'in' : undefined}>
              <th scope="row">
                <i className="pip" aria-hidden />
                <PlayerLink playerId={row.player.playerId} className="name">
                  {row.player.playerName ?? row.player.gamertag}
                </PlayerLink>
                {row.onChart ? (
                  <span className="sr-only"> (has a card at this position)</span>
                ) : null}
              </th>
              <td className="num">{String(row.games)}</td>
              <td className="share">
                <span className="bar" aria-hidden>
                  <span style={{ width: `${String(row.sharePct)}%` }} />
                </span>
                <span className="pct">{String(row.sharePct)}%</span>
              </td>
            </tr>
          ))
        )}
      </tbody>
    </table>
  )
}
