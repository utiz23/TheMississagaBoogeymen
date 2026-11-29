import type { Metadata } from 'next'
import Link from 'next/link'
import { ContractsBoard } from '@/components/contracts/contracts-board'
import { MemberLinks } from '@/components/ui/member-links'
import { PRETEND_LINE } from '@/lib/contracts/format'
import { loadCapBreakdown, loadPublicContracts } from '@/lib/contracts/load'

export const metadata: Metadata = { title: 'Contracts — Club Stats' }

// The GM's admin actions revalidate this page; the timer is the fallback.
export const revalidate = 300

/** Every approved pretend deal and the team total. Linked from /roster only (no top-nav link). */
export default async function ContractsPage() {
  const { views, clock } = await loadPublicContracts()
  const breakdown = clock === null ? null : await loadCapBreakdown(views, clock)
  return (
    <div className="mx-auto flex max-w-[1120px] flex-col gap-6">
      <div className="flex flex-col gap-1.5">
        <Link
          prefetch
          href="/roster"
          className="font-condensed text-xs font-semibold uppercase tracking-wider text-fg-4 transition-colors hover:text-fg-1"
        >
          <span aria-hidden>←</span> Roster
        </Link>
        <p className="font-condensed text-sm font-bold uppercase tracking-[0.14em] text-accent-readable">
          Front office
        </p>
        <h1 className="font-condensed text-4xl font-extrabold uppercase leading-none tracking-wide text-fg-1 sm:text-5xl">
          Contracts
        </h1>
        <p className="text-sm text-fg-3">
          {PRETEND_LINE} Modelled on the NHL cap. A term counts club seasons (about 70 days each,
          ending with Club Finals): deals run down one season at a time.
        </p>
      </div>
      <MemberLinks>
        <ContractsBoard
          views={views}
          seasonLabel={clock?.currentLabel ?? null}
          breakdown={breakdown}
        />
      </MemberLinks>
    </div>
  )
}
