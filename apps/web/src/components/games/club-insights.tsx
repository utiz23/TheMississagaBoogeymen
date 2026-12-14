import './club-insights-rail.css'
import {
  insightChips,
  insightView,
  railMetric,
  railTileKey,
  type InsightGroupView,
  type InsightRowView,
  type Insights,
  type Tone,
} from '@/lib/games/insights'

/**
 * Club insights on `/games` (look D): club lines are stat tiles, Hot and Cold are two columns.
 * Every tile and every row is a `<details>`, so the last-10 bars open with no client JavaScript.
 * The rules and the numbers are in `lib/games/insights.ts`; this file only draws them.
 *
 * Two views of the same data, one visible at a time (media query in `club-insights-rail.css`):
 *  - `ClubInsightsRail`: from 1680px up, in the empty margin left of the page column (like the
 *    player page rail). Short text, one column.
 *  - `ClubInsightsFold`: below 1680px, one closed bar that opens the full look D panel.
 * The hidden copy is `display: none`, so a screen reader reads the insights once.
 */

const TILE_BORDER: Record<Tone, string> = {
  good: 'border-win',
  bad: 'border-loss',
  neutral: 'border-zinc-500',
}
const TONE_TEXT: Record<Tone, string> = {
  good: 'text-win',
  bad: 'text-loss',
  neutral: 'text-zinc-400',
}

/** A bar label that is a zero: "0", "0.0", "-0". */
const ZERO_TEXT = /^-?0(\.0+)?$/

const NO_MARKER = 'list-none [&::-webkit-details-marker]:hidden'

/** The last-10 bars under a tile or a row. */
function DetailPanel({ row, compact = false }: { row: InsightRowView; compact?: boolean }) {
  return (
    <div className={`border-t border-border-subtle pb-3 pt-2.5 ${compact ? 'px-2' : 'px-3'}`}>
      <p className="text-[13px] text-zinc-400">{row.summary}</p>
      <div
        className={`relative mb-1 mt-6 flex items-end border-b border-border ${compact ? 'h-[72px] gap-[3px]' : 'h-[90px] gap-[5px]'}`}
        role="img"
        aria-label={`${row.metricLabel}: last ${row.bars.length} games against the season`}
      >
        <div
          className="pointer-events-none absolute inset-x-0 border-t border-dashed border-zinc-500"
          style={{ bottom: `${row.seasonLinePct}%` }}
        >
          <span className="absolute -top-2 left-0 bg-surface pr-1 text-[10px] text-zinc-400">
            {row.seasonText}
          </span>
        </div>
        {row.bars.map((bar, i) => (
          <div
            key={i}
            className={`relative flex-1 ${bar.over ? 'bg-win' : 'bg-zinc-600'}`}
            style={{ height: `${bar.heightPct}%` }}
            title={compact ? bar.label : undefined}
          >
            {/* In the narrow rail a zero label would sit on the baseline and on its neighbours. */}
            {!(compact && ZERO_TEXT.test(bar.text)) && (
              <i
                className={`absolute inset-x-0 -top-4 text-center font-normal not-italic text-zinc-400 ${compact ? 'text-[9px]' : 'text-[10.5px]'}`}
              >
                {bar.text}
              </i>
            )}
          </div>
        ))}
      </div>
      {!compact && (
        <div className="flex gap-[5px] text-[9.5px] text-fg-4">
          {row.bars.map((bar, i) => (
            <span key={i} className="flex-1 truncate text-center" title={bar.label}>
              {bar.label}
            </span>
          ))}
        </div>
      )}
      <dl
        className={`mt-3 flex flex-wrap gap-y-2 text-[12.5px] text-zinc-400 ${compact ? 'gap-x-3.5' : 'gap-x-[18px]'}`}
      >
        {row.facts.map((f) => (
          <div key={f.label}>
            <dd className="font-condensed text-lg font-bold leading-none text-zinc-100 tabular-nums">
              {f.value}
            </dd>
            <dt>{f.label}</dt>
          </div>
        ))}
      </dl>
    </div>
  )
}

function ClubTile({ row }: { row: InsightRowView }) {
  return (
    <details className={`border-t-2 bg-surface ${TILE_BORDER[row.tone]}`}>
      <summary className={`cursor-pointer px-2.5 py-2 ${NO_MARKER}`}>
        <div className="font-condensed text-[11px] font-bold uppercase tracking-[0.1em] text-zinc-400">
          {row.tileKey}
        </div>
        <div
          className={`font-condensed text-[30px] font-bold leading-[1.05] tabular-nums ${TONE_TEXT[row.tone]}`}
        >
          {row.value} <span aria-hidden>{row.arrow}</span>
        </div>
        <div className="text-xs text-fg-4">
          {row.headline} · {row.seasonText}
        </div>
      </summary>
      <DetailPanel row={row} />
    </details>
  )
}

function PlayerRow({ row }: { row: InsightRowView }) {
  return (
    <details className="border-b border-border-subtle last:border-b-0 open:border-b-0">
      <summary className={`cursor-pointer py-[7px] ${NO_MARKER}`}>
        <div className="font-semibold leading-snug text-zinc-100">{row.headline}</div>
        <div className="text-[12.5px] text-zinc-400">
          {row.metricLabel} ·{' '}
          <b className="font-semibold text-zinc-100 tabular-nums">{row.value}</b>{' '}
          <span className={`font-bold ${TONE_TEXT[row.tone]}`} aria-hidden>
            {row.arrow}
          </span>{' '}
          · {row.seasonText}
        </div>
      </summary>
      <DetailPanel row={row} />
    </details>
  )
}

function PlayerColumn({ group }: { group: InsightGroupView }) {
  const hot = group.key === 'hot'
  return (
    <div className="bg-surface px-2.5 py-1.5">
      <h2
        className={`border-b border-border pb-1 pt-0.5 font-condensed text-xs font-bold uppercase tracking-[0.14em] ${hot ? 'text-win' : 'text-loss'}`}
      >
        <span aria-hidden>{hot ? '▲' : '▼'}</span> {group.label}
      </h2>
      <div>
        {group.rows.map((row) => (
          <PlayerRow key={row.key} row={row} />
        ))}
      </div>
    </div>
  )
}

function FullPanel({ groups }: { groups: InsightGroupView[] }) {
  const club = groups.find((g) => g.key === 'club')
  const players = groups.filter((g) => g.key !== 'club')
  return (
    <div className="space-y-2">
      {club && (
        <div className="grid grid-cols-1 items-start gap-1.5 sm:grid-cols-2">
          {club.rows.map((row) => (
            <ClubTile key={row.key} row={row} />
          ))}
        </div>
      )}
      {players.length > 0 && (
        <div
          className={`grid grid-cols-1 items-start gap-1.5 ${players.length > 1 ? 'sm:grid-cols-2' : ''}`}
        >
          {players.map((group) => (
            <PlayerColumn key={group.key} group={group} />
          ))}
        </div>
      )}
    </div>
  )
}

// ── Below 1680px: one closed bar ──────────────────────────────────────────────────────────────

const CHIP = 'bg-surface-raised px-[7px] py-0.5 text-[11.5px] font-semibold tabular-nums'

/** Below 1680px: "CLUB INSIGHTS" and a few chips in one bar; a tap opens the full panel. */
export function ClubInsightsFold({ insights }: { insights: Insights }) {
  const groups = insightView(insights)
  const chips = insightChips(insights)
  if (!groups || !chips) return null
  const { lead } = chips

  return (
    <section aria-label="Club insights" className="ci-fold">
      <details className="group">
        <summary
          className={`flex cursor-pointer items-center justify-between gap-2 border-l-[3px] bg-surface px-2.5 py-2 ${NO_MARKER} ${lead ? TILE_BORDER[lead.tone] : 'border-zinc-500'}`}
        >
          <div className="min-w-0">
            <div className="font-condensed text-xs font-bold uppercase tracking-[0.14em] text-zinc-100">
              Club insights
            </div>
            <div className="mt-1.5 flex flex-wrap gap-[5px]">
              {lead && (
                <span className={`${CHIP} ${TONE_TEXT[lead.tone]}`}>
                  {lead.label} {lead.value} <span aria-hidden>{lead.arrow}</span>
                </span>
              )}
              {chips.hot > 0 && <span className={`${CHIP} text-win`}>{chips.hot} hot</span>}
              {chips.cold > 0 && <span className={`${CHIP} text-loss`}>{chips.cold} cold</span>}
            </div>
          </div>
          <span
            className="text-xs text-zinc-400 transition-transform group-open:rotate-180"
            aria-hidden
          >
            ▾
          </span>
        </summary>
        <div className="pt-2">
          <FullPanel groups={groups} />
        </div>
      </details>
    </section>
  )
}

// ── 1680px and up: the left rail ──────────────────────────────────────────────────────────────

function RailTile({ row }: { row: InsightRowView }) {
  return (
    <details className={`border-t-2 bg-surface ${TILE_BORDER[row.tone]}`}>
      <summary className={`cursor-pointer px-2 py-1.5 ${NO_MARKER}`}>
        <div className="font-condensed text-[10.5px] font-bold uppercase tracking-[0.1em] text-zinc-400">
          {railTileKey(row.metricLabel)}
        </div>
        <div
          className={`font-condensed text-[26px] font-bold leading-[1.05] tabular-nums ${TONE_TEXT[row.tone]}`}
        >
          {row.value} <span aria-hidden>{row.arrow}</span>
        </div>
        <div className="text-[11.5px] text-fg-4">{row.seasonText}</div>
      </summary>
      <DetailPanel row={row} compact />
    </details>
  )
}

function RailRow({ row }: { row: InsightRowView }) {
  const m = railMetric(row)
  return (
    <details className="border-b border-border-subtle last:border-b-0 open:border-b-0">
      <summary className={`cursor-pointer py-1.5 ${NO_MARKER}`}>
        <div className="text-[13px] font-semibold leading-snug text-zinc-100">{row.headline}</div>
        <div className="text-xs text-zinc-400">
          <b className="font-semibold text-zinc-100 tabular-nums">{m.value}</b>
          {m.unit ? ` ${m.unit}` : ''}{' '}
          <span className={`font-bold ${TONE_TEXT[row.tone]}`} aria-hidden>
            {row.arrow}
          </span>{' '}
          · {m.season}
        </div>
      </summary>
      <DetailPanel row={row} compact />
    </details>
  )
}

function RailGroup({ group }: { group: InsightGroupView }) {
  const hot = group.key === 'hot'
  return (
    <div className="bg-surface px-2 py-1">
      <h2
        className={`border-b border-border pb-1 pt-0.5 font-condensed text-[11.5px] font-bold uppercase tracking-[0.14em] ${hot ? 'text-win' : 'text-loss'}`}
      >
        <span aria-hidden>{hot ? '▲' : '▼'}</span> {group.label}
      </h2>
      <div>
        {group.rows.map((row) => (
          <RailRow key={row.key} row={row} />
        ))}
      </div>
    </div>
  )
}

/**
 * From 1680px up: the insights in the empty margin left of the page column. Place it inside the
 * page wrapper, which must be `relative`. Like the player page rail, it never narrows the content.
 */
export function ClubInsightsRail({ insights }: { insights: Insights }) {
  const groups = insightView(insights)
  if (!groups) return null
  const club = groups.find((g) => g.key === 'club')
  const players = groups.filter((g) => g.key !== 'club')

  return (
    <aside aria-label="Club insights" className="ci-rail">
      <div className="ci-rail-inner">
        <div className="font-condensed text-[11px] font-black uppercase tracking-[0.24em] text-fg-1">
          Club insights
        </div>
        {club?.rows.map((row) => (
          <RailTile key={row.key} row={row} />
        ))}
        {players.map((group) => (
          <RailGroup key={group.key} group={group} />
        ))}
      </div>
    </aside>
  )
}
