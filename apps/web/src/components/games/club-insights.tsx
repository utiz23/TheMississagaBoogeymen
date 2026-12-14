import { insightView, type Insights, type Tone } from '@/lib/games/insights'

/**
 * Club insights on `/games`: Club / Hot / Cold lines under the last-10 strip. Each line is a
 * `<details>`, so the last-10 bars open with no client JavaScript. The rules and the numbers are
 * in `lib/games/insights.ts`; this file only draws them.
 */

const DOT: Record<Tone, string> = {
  good: 'bg-win',
  bad: 'bg-loss',
  neutral: 'bg-zinc-500',
}
const ARROW: Record<Tone, string> = {
  good: 'text-win',
  bad: 'text-loss',
  neutral: 'text-zinc-400',
}

export function ClubInsights({ insights }: { insights: Insights }) {
  const groups = insightView(insights)
  if (!groups) return null

  return (
    <section aria-label="Club insights" className="space-y-3">
      {groups.map((group) => (
        <div key={group.key}>
          <h2 className="mb-1.5 font-condensed text-[11px] font-bold uppercase tracking-[0.12em] text-fg-4">
            {group.label}
          </h2>
          <ul className="flex flex-col gap-0.5">
            {group.rows.map((row) => (
              <li key={row.key}>
                <details className="group border-l-2 border-transparent bg-surface open:border-accent hover:bg-surface-raised">
                  <summary className="flex cursor-pointer list-none items-center gap-2.5 px-2 py-1.5 [&::-webkit-details-marker]:hidden">
                    <span
                      aria-hidden
                      className={`size-[7px] flex-none rounded-full ${DOT[row.tone]}`}
                    />
                    <span className="min-w-0 flex-1 text-sm font-medium leading-snug text-zinc-200">
                      {row.headline}
                    </span>
                    <span className="whitespace-nowrap text-[12.5px] text-zinc-400">
                      {row.metricLabel} ·{' '}
                      <b className="font-semibold text-zinc-100 tabular-nums">{row.value}</b>
                      <span className={`ml-0.5 font-bold ${ARROW[row.tone]}`} aria-hidden>
                        {row.arrow}
                      </span>
                    </span>
                    <span className="hidden w-[84px] flex-none whitespace-nowrap text-right text-[11.5px] text-fg-4 sm:block">
                      {row.seasonText}
                    </span>
                  </summary>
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
                        <span className="absolute -top-2 left-0 bg-surface pr-1 text-[10px] text-zinc-400 group-hover:bg-surface-raised">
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
                </details>
              </li>
            ))}
          </ul>
        </div>
      ))}
    </section>
  )
}
