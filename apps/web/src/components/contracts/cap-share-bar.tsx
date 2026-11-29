'use client'

import { useState } from 'react'

/**
 * The labelled share-of-payroll bar. Client component only because a block shows its detail on
 * hover, tap or keyboard focus. Each block is a real button (Tab reaches it, Enter or Space picks
 * it), and the detail line under the bar is a polite live region.
 */

export interface ShareBlock {
  key: string
  name: string
  /** One line for the detail: "LW · $4.675M · 5.5% of payroll · ends after Season 2". */
  detail: string
  /** The whole sentence for the tooltip and the screen reader. */
  tip: string
  /** Flex weight (the cap hit). */
  weight: number
  /** Show the name and amount inside the block (the block is wide enough). */
  showLabel: boolean
  amount: string
  color: string
  /** Text colour that reads on `color`. */
  ink: string
}

export function CapShareBar({ blocks }: { blocks: readonly ShareBlock[] }) {
  const [picked, setPicked] = useState(0)
  const current = blocks[Math.min(picked, blocks.length - 1)]
  if (current === undefined) return null
  return (
    <div className="flex flex-col gap-2">
      <div
        role="group"
        aria-label="Share of the payroll by deal. Pick a block for its detail."
        className="flex h-11 gap-0.5 sm:h-[54px]"
      >
        {blocks.map((b, i) => (
          <button
            key={b.key}
            type="button"
            title={b.tip}
            aria-label={b.tip}
            aria-pressed={i === picked}
            onClick={() => {
              setPicked(i)
            }}
            onMouseEnter={() => {
              setPicked(i)
            }}
            onFocus={() => {
              setPicked(i)
            }}
            className="flex min-w-[5px] flex-col items-start justify-center overflow-hidden px-2 py-1.5 text-left font-condensed leading-tight focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-fg-1"
            style={{
              flex: `${String(b.weight)} 1 0`,
              background: b.color,
              color: b.ink,
              boxShadow: i === picked ? 'inset 0 0 0 2px var(--color-fg-1)' : undefined,
            }}
          >
            {b.showLabel && (
              <>
                <span className="max-w-full truncate text-[13px] font-bold uppercase tracking-[0.04em]">
                  {b.name}
                </span>
                <span className="text-[13px] font-semibold opacity-85">{b.amount}</span>
              </>
            )}
          </button>
        ))}
      </div>
      <div
        className="flex min-h-[22px] flex-wrap items-baseline gap-x-3 gap-y-0.5"
        aria-live="polite"
      >
        <b className="font-condensed text-lg font-extrabold uppercase tracking-[0.03em] text-fg-1">
          {current.name}
        </b>
        <span className="text-[15px] text-fg-3">{current.detail}</span>
      </div>
    </div>
  )
}
