import type { Metadata } from 'next'
import Link from 'next/link'
import { redirect } from 'next/navigation'
import { listAiRoster } from '@eanhl/db/queries'
import { AiRosterBoard } from '@/components/roster/ai-roster-board'
import { SectionError } from '@/components/roster/section-error'
import { EmptyState } from '@/components/title-selector'
import { buildAiRosterView, FARM_CLUB_LINE } from '@/lib/ai-roster/view'
import { loadSeasonClock } from '@/lib/contracts/load'
import { resolveTitleFromSlug } from '@/lib/title-resolver'

export const metadata: Metadata = { title: 'AI fill-ins — Club Stats' }

export const revalidate = 300

type SearchParams = Promise<Record<string, string | string[] | undefined>>

/**
 * The club's AI fill-ins: the AI goalies and the AI skaters on the cap sheet (the Oregon Outlaws
 * call-ups). Read only. Games and deals come from the database; position and number come from the
 * engine table AIP1 (`lib/ai-roster/aip1.ts`). Linked from the nav's Roster menu.
 */
export default async function AiRosterPage({ searchParams }: { searchParams: SearchParams }) {
  const params = await searchParams
  const titleSlug = typeof params.title === 'string' ? params.title : undefined
  const result = await resolveTitleFromSlug(titleSlug)
  if (result.kind === 'invalid') redirect('/roster/ai')
  if (result.kind === 'empty') {
    return <EmptyState message="No game titles are configured yet." />
  }
  const { gameTitle } = result.resolved

  // The list is the page: a failed read is an error, never an empty list. The season clock only
  // adds "seasons left" to a deal, so a failed clock read leaves that text out.
  const [rows, clock] = await Promise.all([
    listAiRoster(gameTitle.id).catch(() => null),
    loadSeasonClock().catch(() => null),
  ])

  return (
    <div className="mx-auto flex max-w-[1120px] flex-col gap-6">
      <div className="flex flex-col gap-1.5">
        <Link
          prefetch
          href={titleSlug === undefined ? '/roster' : `/roster?title=${gameTitle.slug}`}
          className="font-condensed text-xs font-semibold uppercase tracking-wider text-fg-4 transition-colors hover:text-fg-1"
        >
          <span aria-hidden>←</span> Roster
        </Link>
        <p className="font-condensed text-sm font-bold uppercase tracking-[0.14em] text-accent-readable">
          Farm club · {gameTitle.name}
        </p>
        <h1 className="font-condensed text-4xl font-extrabold uppercase leading-none tracking-wide text-fg-1 sm:text-5xl">
          AI fill-ins
        </h1>
        <p className="text-sm text-fg-3">
          The computer players who fill the bench when the club is short. {FARM_CLUB_LINE}
        </p>
      </div>
      {rows === null ? (
        <SectionError
          title="AI fill-ins unavailable"
          message="The list was not received, so nothing is shown here. This is not an empty list."
        />
      ) : (
        <AiRosterBoard view={buildAiRosterView(rows, clock)} titleName={gameTitle.name} />
      )}
    </div>
  )
}
