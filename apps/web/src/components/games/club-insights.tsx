import {
  insightView,
  type InsightGroupView,
  type InsightRowView,
  type Insights,
  type Tone,
} from '@/lib/games/insights'

/**
 * Club insights on `/games` (look D): club lines are stat tiles, Hot and Cold are two columns.
 * Every tile and every row is a `<details>`, so the last-10 bars open with no client JavaScript.
 * The rules and the numbers are in `lib/games/insights.ts`; this file only draws them.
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

const NO_MARKER = 'list-none [&::-webkit-details-marker]:hidden'

/** The last-10 bars under a tile or a row. */
function DetailPanel({ row }: { row: InsightRowView }) {
  return (
    <div className="border-t border-border-subtle px-3 pb-3 pt-2.5">
      <p className="text-[13px] text-zinc-400">{row.summary}</p>
      <div
        className="relative mb-1 mt-6 flex h-[90px] items-end gap-[5px] border-b border-border"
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
          >
            <i className="absolute inset-x-0 -top-4 text-center text-[10.5px] font-normal not-italic text-zinc-400">
              {bar.text}
            </i>
          </div>
        ))}
      </div>
      <div className="flex gap-[5px] text-[9.5px] text-fg-4">
        {row.bars.map((bar, i) => (
          <span key={i} className="flex-1 truncate text-center" title={bar.label}>
            {bar.label}
          </span>
        ))}
      </div>
      <dl className="mt-3 flex flex-wrap gap-x-[18px] gap-y-2 text-[12.5px] text-zinc-400">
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

export function ClubInsights({ insights }: { insights: Insights }) {
  const groups = insightView(insights)
  if (!groups) return null
  const club = groups.find((g) => g.key === 'club')
  const players = groups.filter((g) => g.key !== 'club')

  return (
    <section aria-label="Club insights" className="space-y-2">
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
    </section>
  )
}
