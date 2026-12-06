import Link from 'next/link'
import type { getEARoster } from '@eanhl/db/queries'
import { playerPath } from '@eanhl/db/lib/player-slug'
import { PlayerCard } from '@/components/cards/player-card'
import { PlayerCardCompact } from '@/components/cards/player-card-compact'
import { cardFromRosterRow, type CardSummaryInput } from '@/components/cards/card-adapters'
import type { AiFill } from '@/lib/depth-chart-ai-fill'
import './depth-chart.css'

type RosterRow = Awaited<ReturnType<typeof getEARoster>>[number]

/**
 * One depth-chart slot. A player has a card at his main position (most games)
 * and at most one fill card at a second position (lib/depth-chart-build.ts);
 * `isDepth` marks the fill card.
 */
export interface DepthSlot {
  player: RosterRow
  isDepth: boolean
  /** Card tier/theme/featured badge; absent = tier 1 (not computed yet). */
  card?: CardSummaryInput | undefined
}

/**
 * A forward or defense slot: a player's card, or an AI fill-in card where no
 * player has the slot (lib/depth-chart-ai-fill.ts). Null draws the dashed
 * open slot.
 */
export type SkaterCell = DepthSlot | AiFill | null

export interface DepthChartProps {
  forwards: { lw: SkaterCell; c: SkaterCell; rw: SkaterCell }[]
  defense: { ld: SkaterCell; rd: SkaterCell }[]
  /** Players only: the goalie row has no AI fill-in card (the AI goalies are players). */
  goalies: (DepthSlot | null)[]
  /** Header scope line (e.g. "Boogeymen · NHL 26 · Season Totals · 22-skater pool"). */
  scopeLabel?: string | undefined
}

const GOALIE_SLOT_LABELS = ['Starter', 'Backup', '3rd String']
const goalieSlotLabel = (i: number) => GOALIE_SLOT_LABELS[i] ?? `${String(i + 1)}th String`
const AI_ROSTER_HREF = '/roster/ai'

const isAiFill = (slot: SkaterCell): slot is AiFill => slot !== null && 'names' in slot

export function DepthChart({ forwards, defense, goalies, scopeLabel }: DepthChartProps) {
  const skaterCells = [
    ...forwards.flatMap((l) => [l.lw, l.c, l.rw]),
    ...defense.flatMap((p) => [p.ld, p.rd]),
  ]
  // An AI fill-in card is not a skater: the count is players only.
  const skaterCount = countDistinctPlayers(skaterCells)
  const hasAiFill = skaterCells.some(isAiFill)
  const goalieCount = countDistinctPlayers(goalies)

  const goalieSlots = goalies.length === 0 ? [null] : goalies
  const goalieGridTemplate = `var(--rail-w) repeat(${String(goalieSlots.length)}, var(--card-w))`

  return (
    <section className="dc-module">
      <header className="dc-head">
        <div className="title">
          <h2>
            <span className="accent">▌</span>Depth Chart
          </h2>
          {scopeLabel ? <span className="scope">{scopeLabel}</span> : null}
        </div>
        <div className="legend">
          <span className="pip">
            <i />
            Main<span className="long"> position</span>
          </span>
          <span className="pip dup">
            <i />
            Depth<span className="long"> · also plays</span>
          </span>
          {hasAiFill ? (
            <span className="pip ai">
              <i />
              AI<span className="long"> fill-in</span>
            </span>
          ) : null}
        </div>
        <div className="meta">
          <span>
            <b>{String(skaterCount)}</b> <span className="long">Skaters</span>
            <span className="short">SK</span>
          </span>
          <span className="dot">·</span>
          <span>
            <b>{String(goalieCount)}</b> <span className="long">Goalies</span>
            <span className="short">G</span>
          </span>
        </div>
      </header>

      <div className="dc-ticker" />

      {/* ─── Forwards + Defense ──────────────────────────────────────────── */}
      <div className="dc-section-bar skaters">
        <h3>
          <span className="accent">▌</span>Forwards{' '}
          <span className="count">
            {String(forwards.length * 3)}
            <span className="long"> SLOTS</span>
          </span>
        </h3>
        <div className="rule" />
        <h3>
          <span className="accent">▌</span>Defense{' '}
          <span className="count">
            {String(defense.length * 2)}
            <span className="long"> SLOTS</span>
          </span>
        </h3>
        <div className="rule" />
        <span className="units">Placement · GP at position</span>
      </div>

      <div className="dc-skaters-scroll">
        <div className="dc-skaters">
          {/* Header row (dc-* classes: responsive hooks, see depth-chart.css) */}
          <span className="dc-corner" />
          <span className="col-head">LW</span>
          <span className="col-head">C</span>
          <span className="col-head">RW</span>
          <span className="dc-gap" />
          <span />
          <span className="col-head">LD</span>
          <span className="col-head">RD</span>

          {/* Skater rows: rail + 3 forwards + gap + rail/empty + 2 defense */}
          {Array.from({ length: Math.max(forwards.length, defense.length) }).map((_, i) => {
            const fwd = forwards[i] ?? { lw: null, c: null, rw: null }
            const pair = defense[i] ?? null
            return (
              <RowGroup
                key={i}
                rowIndex={i}
                lineLabel="Line"
                pairLabel={pair ? 'Pair' : null}
                fwd={fwd}
                def={pair}
              />
            )
          })}
        </div>
      </div>

      {/* ─── Goalies ─────────────────────────────────────────────────────── */}
      <div className="dc-section-bar goalies">
        <h3>
          <span className="accent">▌</span>Goalies{' '}
          <span className="count">
            {String(goalieSlots.length)}
            <span className="long"> SLOTS</span>
          </span>
        </h3>
        <div className="rule" />
        <span className="units">
          Order · GP<span className="long"> at goalie</span>
        </span>
      </div>

      <div className="dc-goalies-scroll">
        <div className="dc-goalies" style={{ gridTemplateColumns: goalieGridTemplate }}>
          <span />
          {goalieSlots.map((_, i) => (
            <span key={i} className="col-head">
              {goalieSlotLabel(i)}
            </span>
          ))}

          <RowRail label="Goalies" num="G" />
          {goalieSlots.map((slot, i) => (
            <SlotCell key={i} slot={slot} positionLabel="G" />
          ))}
        </div>
      </div>

      <footer className="dc-foot">
        <span>
          Source <b>EA NHL · Boogeymen</b>
        </span>
        <span className="center">— Depth Chart · Season Totals —</span>
        <span aria-hidden />
      </footer>
    </section>
  )
}

// ─── Sub-components ─────────────────────────────────────────────────────────

function RowGroup({
  rowIndex,
  lineLabel,
  pairLabel,
  fwd,
  def,
}: {
  rowIndex: number
  lineLabel: string
  pairLabel: string | null
  fwd: { lw: SkaterCell; c: SkaterCell; rw: SkaterCell }
  def: { ld: SkaterCell; rd: SkaterCell } | null
}) {
  const lineNum = String(rowIndex + 1)
  return (
    <>
      <RowRail label={lineLabel} num={lineNum} />
      <SlotCell slot={fwd.lw} positionLabel="LW" />
      <SlotCell slot={fwd.c} positionLabel="C" />
      <SlotCell slot={fwd.rw} positionLabel="RW" />
      <span className="dc-gap" />
      {def !== null && pairLabel !== null ? (
        <>
          <RowRail label={pairLabel} num={lineNum} className="dc-pair-rail" />
          <SlotCell slot={def.ld} positionLabel="LD" />
          <SlotCell slot={def.rd} positionLabel="RD" />
        </>
      ) : (
        <>
          <span className="dc-pair-rail" />
          <span />
          <span />
        </>
      )}
    </>
  )
}

function RowRail({ label, num, className }: { label: string; num: string; className?: string }) {
  return (
    <div className={className === undefined ? 'dc-row-rail' : `dc-row-rail ${className}`}>
      <span className="lbl">{label}</span>
      <span className="num">{num}</span>
    </div>
  )
}

function SlotCell({ slot, positionLabel }: { slot: SkaterCell; positionLabel: string }) {
  if (slot === null) return <OpenSlot positionLabel={positionLabel} />
  if (isAiFill(slot)) return <AiFillCard fill={slot} />
  const card = cardFromRosterRow(slot.player, slot.card, positionLabel)
  const href = playerPath({ id: slot.player.playerId, gamertag: slot.player.gamertag })
  // Full card on desktop; the compact sizes take over per tier (depth-chart.css
  // shows exactly one of the four — no JS, so the server renders them all).
  return (
    <div className="dc-card">
      <div className="dc-full">
        <PlayerCard card={card} context="list" href={href} />
      </div>
      <div className="dc-compact dc-compact-m">
        <PlayerCardCompact card={card.front} size="medium" href={href} />
      </div>
      <div className="dc-compact dc-compact-s">
        <PlayerCardCompact card={card.front} size="small" href={href} />
      </div>
      <div className="dc-compact dc-compact-xs">
        <PlayerCardCompact card={card.front} size="micro" href={href} />
      </div>
      {slot.isDepth ? <span className="dc-depth-pill">DEPTH</span> : null}
    </div>
  )
}

function OpenSlot({ positionLabel }: { positionLabel: string }) {
  return (
    <div className="dc-empty" aria-label={`Open slot — ${positionLabel}`}>
      <svg viewBox="0 0 100 110" fill="currentColor" aria-hidden>
        <circle cx="50" cy="32" r="21" />
        <path d="M 8 110 Q 8 66 50 66 Q 92 66 92 110 Z" />
      </svg>
      <span>Open Slot</span>
    </div>
  )
}

/**
 * The AI fill-in card: a slot with no player. One element at every width (it
 * takes the slot's card size from the chart's --card-w, see depth-chart.css):
 * no photo, no number, no stats; the label, the slot's position, the AI
 * skaters known for the position (when there are any) and a link to the AI
 * fill-ins page.
 */
function AiFillCard({ fill }: { fill: AiFill }) {
  const names = fill.names.join(' / ')
  const label =
    `AI fill-in, ${fill.position}` +
    (names === '' ? '' : `: ${fill.names.join(', ')}`) +
    '. See the AI fill-ins'
  return (
    <Link prefetch href={AI_ROSTER_HREF} className="dc-ai" aria-label={label}>
      <span className="dc-ai-rule" />
      <span className="dc-ai-head">
        <span className="dc-ai-mark">AI</span>
        <span className="dc-ai-pos">{fill.position}</span>
      </span>
      <span className="dc-ai-art">
        <svg viewBox="0 0 48 48" fill="none" stroke="currentColor" strokeWidth="3" aria-hidden>
          <rect x="12" y="12" width="24" height="24" rx="3" />
          <rect x="20" y="20" width="8" height="8" rx="1" fill="currentColor" stroke="none" />
          <path
            strokeLinecap="round"
            d="M18 5v7M24 5v7M30 5v7M18 36v7M24 36v7M30 36v7M5 18h7M5 24h7M5 30h7M36 18h7M36 24h7M36 30h7"
          />
        </svg>
      </span>
      <span className="dc-ai-panel">
        <span className="dc-ai-tag">
          <span className="dc-ai-word">AI </span>Fill-in
        </span>
        {names === '' ? null : <span className="dc-ai-name">{names}</span>}
        <span className="dc-ai-go">
          AI roster <span aria-hidden>›</span>
        </span>
      </span>
    </Link>
  )
}

function countDistinctPlayers(slots: SkaterCell[]): number {
  const seen = new Set<number>()
  for (const s of slots) {
    if (s !== null && !isAiFill(s)) seen.add(s.player.playerId)
  }
  return seen.size
}
