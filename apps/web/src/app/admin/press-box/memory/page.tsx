import { requireAdmin } from '@/lib/auth'
import {
  AddEventPanel,
  CardsBoard,
  ClaimsPanel,
  ClaimSwitches,
  JournalPanel,
  MemorySwitch,
  StorylinesBoard,
} from '@/components/press-box/memory'
import { MEMORY_NOTICE_TEXT, memoryNoticeFromQuery } from '../memory-box-actions'
import {
  CLAIM_NOTICE_OK,
  CLAIM_NOTICE_TEXT,
  claimNoticeFromQuery,
} from '../memory-claim-box-actions'
import { parseJournalFilters } from '../memory-data'
import { loadMemoryPage } from './reads'

/**
 * Press Box memory (bot memory, steps 1 and 2): the master switch "memory to writers" and the two
 * claim switches (all OFF by default), the stored claims with Confirm and Reject, an "add an
 * event" form, and three read-only views: the journal, the active storylines and the cards the
 * writers would get. Admin only. Every change is checked and logged. Every part fails soft: with
 * migration 0091 or 0092 not applied the page says so and nothing throws.
 */
export default async function PressBoxMemoryPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>
}) {
  await requireAdmin()
  const q = await searchParams
  const filters = parseJournalFilters(q)
  const noticeRaw = q['notice']
  const noticeParam = typeof noticeRaw === 'string' ? noticeRaw : undefined
  const notice = memoryNoticeFromQuery(noticeParam) ?? claimNoticeFromQuery(noticeParam)
  const noticeOk = notice === 'mem_on' || notice === 'mem_off' || CLAIM_NOTICE_OK.has(notice ?? '')
  const noticeText =
    notice === null ? null : (CLAIM_NOTICE_TEXT[notice] ?? MEMORY_NOTICE_TEXT[notice])
  const d = await loadMemoryPage(new Date(), filters)

  return (
    <div className="flex flex-col gap-5">
      {notice !== null && (
        <p
          role={noticeOk ? 'status' : 'alert'}
          className={`border px-4 py-3 text-sm ${noticeOk ? 'border-border text-fg-2' : 'border-accent-line text-accent-readable'}`}
        >
          {noticeText}
        </p>
      )}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <h2 className="font-condensed text-2xl font-bold uppercase tracking-[0.12em] text-fg-1">
          Memory
        </h2>
        <p className="text-xs text-fg-4">
          What the bots remember: claims players made, a journal of events, the storylines built
          from it and one card per player. Every change is in the log on the Overview.
        </p>
      </div>
      <MemorySwitch d={d} />
      <ClaimSwitches d={d} />
      <ClaimsPanel d={d} />
      <AddEventPanel d={d} />
      <JournalPanel d={d} filters={filters} />
      <StorylinesBoard d={d} />
      <CardsBoard d={d} />
    </div>
  )
}
