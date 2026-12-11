import type { ReactNode } from 'react'
import { PlayerCardCompact } from '@/components/cards/player-card-compact'
import type { CardFront } from '@/components/cards/card-model'
import type { PregameSkaterSlot } from '@/lib/discord/pregame'
import './pregame-rink.css'

/** What stands in a slot: a card, a player we have no card for ("IN"), or nobody (open). */
export type PregameCell = { kind: 'card'; front: CardFront } | { kind: 'in' } | null

export interface PregameRinkProps {
  slots: Record<PregameSkaterSlot, PregameCell>
  bench: Exclude<PregameCell, null>[]
}

/**
 * Tonight's pregame lineup on a rink, in the look of the shelved depth chart option C (5f39fa93):
 * forwards over the blue line, the defense pair, the goalie in the crease. Pregame nobody knows
 * who plays goal, so the crease holds a placeholder card. Static: the discord service
 * screenshots `#discord-pregame`. 3 cards across, 176px medium compact cards.
 */
export function PregameRinkCard({ slots, bench }: PregameRinkProps) {
  return (
    <div id="discord-pregame" className="pgr">
      <div className="pgr-rink">
        <Zone kind="f" tag="Forwards">
          <Cell cell={slots.LW} label="LW" />
          <Cell cell={slots.C} label="C" />
          <Cell cell={slots.RW} label="RW" />
        </Zone>
        <div className="pgr-blue-line" aria-hidden />
        <Zone kind="d" tag="Defense">
          <Cell cell={slots.LD} label="LD" />
          <Cell cell={slots.RD} label="RD" />
        </Zone>
        <Zone kind="g" tag="Goalie">
          <GoaliePlaceholder />
        </Zone>
        <div className="pgr-goal-line" aria-hidden />
      </div>
      {bench.length > 0 ? (
        <div className="pgr-bench">
          <div className="pgr-bench-head">
            <span className="accent">▌</span>Bench<span className="count"> {bench.length}</span>
            <span className="rule" />
          </div>
          <div className="pgr-bench-row">
            {bench.map((cell, i) => (
              <span
                key={cell.kind === 'card' ? cell.front.playerId : `in-${String(i)}`}
                className="pgr-chip"
              >
                {cell.kind === 'card' ? (
                  <>
                    <i>{cell.front.position}</i>
                    {cell.front.name}
                  </>
                ) : (
                  <i>IN</i>
                )}
              </span>
            ))}
          </div>
        </div>
      ) : null}
    </div>
  )
}

function Zone({
  kind,
  tag,
  children,
}: {
  kind: 'f' | 'd' | 'g'
  tag: string
  children: ReactNode
}) {
  return (
    <div className={`pgr-zone ${kind}`}>
      <span className="pgr-zone-tag">{tag}</span>
      <div className={`pgr-row ${kind}`}>{children}</div>
    </div>
  )
}

function Cell({ cell, label }: { cell: PregameCell; label: string }) {
  if (cell === null) return <OpenSlot label={label} />
  if (cell.kind === 'in') {
    return (
      <div className="pgr-slot pgr-open pgr-in" role="img" aria-label={`In: ${label}`}>
        <span>IN · {label}</span>
      </div>
    )
  }
  return <PlayerCardCompact card={cell.front} size="medium" />
}

function OpenSlot({ label }: { label: string }) {
  return (
    <div className="pgr-slot pgr-open" role="img" aria-label={`Open slot: ${label}`}>
      <svg viewBox="0 0 100 110" fill="currentColor" aria-hidden>
        <circle cx="50" cy="32" r="21" />
        <path d="M 8 110 Q 8 66 50 66 Q 92 66 92 110 Z" />
      </svg>
      <span>Open · {label}</span>
    </div>
  )
}

/** The goalie is not known until puck drop: a placeholder in the crease, no name. */
function GoaliePlaceholder() {
  return (
    <div className="pgr-slot pgr-goalie" role="img" aria-label="Goalie: AI, decided at puck drop">
      <span className="pos">G</span>
      <svg viewBox="0 0 100 110" fill="currentColor" aria-hidden>
        <circle cx="50" cy="32" r="21" />
        <path d="M 8 110 Q 8 66 50 66 Q 92 66 92 110 Z" />
      </svg>
      <span className="who">AI</span>
      <span className="when">Puck drop</span>
    </div>
  )
}
