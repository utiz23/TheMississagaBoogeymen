'use client'

import { useState, type ReactNode } from 'react'

interface Props {
  /** Number of rows in the list. */
  total: number
  /** Rows that show before the toggle is used. */
  limit: number
  /** What the rows are, for the button text ("forward lines"). */
  noun: string
  /** The list. Rows past `limit` carry the class `lines-extra` (lines-tab.css). */
  children: ReactNode
}

/**
 * The "Show all" toggle of one Lines list. It holds only the open/closed state:
 * the rows are rendered on the server and hidden with CSS, so the table and the
 * phone cards share one toggle.
 */
export function LinesShowAll({ total, limit, noun, children }: Props) {
  const [expanded, setExpanded] = useState(false)
  return (
    <div className="lines-reveal" data-expanded={expanded ? 'true' : 'false'}>
      {children}
      {total > limit ? (
        <button
          type="button"
          aria-expanded={expanded}
          onClick={() => {
            setExpanded((open) => !open)
          }}
          className="min-h-11 w-full border-t border-zinc-800 px-4 py-2 font-condensed text-xs font-bold uppercase tracking-[0.18em] text-zinc-400 transition-colors hover:bg-zinc-800/60 hover:text-zinc-100"
        >
          {expanded ? `Show top ${String(limit)}` : `Show all ${String(total)} ${noun}`}
        </button>
      ) : null}
    </div>
  )
}
