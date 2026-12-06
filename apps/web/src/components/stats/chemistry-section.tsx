'use client'

import { useId, useState, type ReactNode } from 'react'
import { SectionHeader } from '@/components/ui/section-header'

type TabId = 'with-without' | 'best-pairs' | 'matrix' | 'lines'

interface Tab {
  id: TabId
  label: string
  /** Tab text below 1024px, where 4 long labels do not fit on one line. */
  short: string
  description: string
}

const TABS: Tab[] = [
  {
    id: 'matrix',
    label: 'Pair Win Matrix',
    short: 'Matrix',
    description: 'Pairwise win % when each duo appeared together',
  },
  {
    id: 'best-pairs',
    label: 'Best Pairs',
    short: 'Best pairs',
    description: 'Pair records ranked by goal differential',
  },
  {
    id: 'with-without',
    label: 'Team With / Without',
    short: 'With / w/o',
    description: 'Per-player team-record split — games with vs without each player',
  },
  {
    id: 'lines',
    label: 'Lines',
    short: 'Lines',
    description: 'Forward lines and defence pairs — games together, record and goals',
  },
]

interface Props {
  /** Pre-rendered table content for each tab — server-rendered, swapped on
   *  click. Keeping them as `ReactNode` means tabs don't need to know table
   *  internals. */
  withWithout: ReactNode
  bestPairs: ReactNode
  matrix: ReactNode
  lines: ReactNode
}

/**
 * Tabbed Chemistry section. Four views (pair matrix, best pairs, with/without,
 * lines); the first three used to stack as separate `<ChemistrySection>`
 * blocks. Here they share a single section header + tab bar so the page reads
 * as one coherent chemistry module.
 *
 * The Pair Win Matrix is the default tab — it's the most polished view and
 * the broadest answer to "how does this roster mesh." The others are
 * deeper drilldowns surfaced on demand.
 */
export function ChemistrySection({ withWithout, bestPairs, matrix, lines }: Props) {
  const [active, setActive] = useState<TabId>('matrix')
  const idBase = useId()
  // The lookup falls back to a hard-coded default rather than asserting non-null,
  // so a stale `active` value can never crash the component.
  const activeTab: Tab = TABS.find((t) => t.id === active) ?? {
    id: 'matrix',
    label: 'Pair Win Matrix',
    short: 'Matrix',
    description: '',
  }

  return (
    <section className="space-y-3">
      <SectionHeader label="Chemistry" subtitle={activeTab.description} />
      {/* Chemistry view tabs — full-width segmented bar with a thick active
          accent underline. Sits visually like a sub-section header so it can't
          be missed when scanning down the page. */}
      <div
        role="tablist"
        aria-label="Chemistry view"
        className="inline-flex w-full overflow-hidden rounded-md border border-zinc-700 bg-surface"
      >
        {TABS.map((t) => {
          const isActive = t.id === active
          return (
            <button
              key={t.id}
              type="button"
              role="tab"
              id={`${idBase}-tab-${t.id}`}
              aria-selected={isActive}
              aria-controls={`${idBase}-panel`}
              onClick={() => {
                setActive(t.id)
              }}
              className={[
                'flex-1 px-4 py-3 font-condensed text-sm font-bold uppercase tracking-[0.20em] transition-colors',
                // Phone (≤720px — Tailwind's max-[721px] means width < 721):
                // single-line short labels at 44px tap height, hairline
                // separators (design pair-win-matrix-mobile). The tracking is
                // tight so 4 tabs stay on one line at 390px.
                'max-[721px]:min-h-11 max-[721px]:px-1 max-[721px]:py-0 max-[721px]:text-xs max-[721px]:tracking-[0.08em]',
                'max-[721px]:border-r max-[721px]:border-r-zinc-700 max-[721px]:last:border-r-0',
                'border-b-2 -mb-px',
                isActive
                  ? 'border-accent bg-[rgba(232,65,49,0.12)] text-zinc-50'
                  : 'border-transparent text-zinc-400 hover:bg-zinc-800/60 hover:text-zinc-200',
              ].join(' ')}
            >
              <span className="max-lg:hidden">{t.label}</span>
              <span className="lg:hidden">{t.short}</span>
            </button>
          )
        })}
      </div>
      {/* Render only the active tab's content. Mount/unmount on switch keeps
          per-table state (slider, sort) fresh — user re-enters with default
          view rather than a stale slider position. */}
      <div role="tabpanel" id={`${idBase}-panel`} aria-labelledby={`${idBase}-tab-${active}`}>
        {active === 'matrix' ? matrix : null}
        {active === 'best-pairs' ? bestPairs : null}
        {active === 'with-without' ? withWithout : null}
        {active === 'lines' ? lines : null}
      </div>
    </section>
  )
}
