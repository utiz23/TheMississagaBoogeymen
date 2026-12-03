import type { Metadata } from 'next'
import { AdminHeading } from '@/components/admin/admin-section'
import { NoSignPanel } from '@/components/front-office/no-sign'
import { LimitsPanel, SpendPanel, SwitchesPanel } from '@/components/front-office/switches'
import { ChangesPanel, TalksPanel } from '@/components/front-office/talks'
import { requireAdmin } from '@/lib/auth'
import { FO_NOTICE_TEXT, foNoticeFromQuery, isOkNotice } from './box-actions'
import { loadFrontOfficePage } from './reads'

export const metadata: Metadata = { title: 'Front office — Admin' }
export const dynamic = 'force-dynamic'

const NOT_READY_TEXT =
  'The front office tables are not on this database yet (migration 0093). Nothing is shown and nothing can be changed. All switches count as OFF.'
const ERROR_TEXT =
  'The settings could not be read, so no switch state is shown and nothing can be changed here. Reload to try again. Until then, treat the switches as unknown.'

/**
 * The front office admin page (front office step 1, design 8.4 and 9). Admin only. It shows the
 * three switches (all OFF by default), the limits, this month's spend, every talk with Freeze,
 * Resume, Abort and Undo, and the "do not sign at the deadline" list. It never shows a talk's
 * private numbers. Fail closed: when the settings cannot be read, no switch state and no control
 * is shown, only the reason.
 */
export default async function AdminFrontOfficePage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>
}) {
  const user = await requireAdmin()
  const q = await searchParams
  const raw = q.notice
  const notice = foNoticeFromQuery(typeof raw === 'string' ? raw : undefined)
  const d = await loadFrontOfficePage(new Date(), user.playerId)

  return (
    <div className="mx-auto flex max-w-[960px] flex-col gap-5">
      <AdminHeading title="Front office" />
      {notice !== null && (
        <p
          role={isOkNotice(notice) ? 'status' : 'alert'}
          className={`border px-4 py-3 text-sm ${isOkNotice(notice) ? 'border-border text-fg-2' : 'border-accent-line text-accent-readable'}`}
        >
          {FO_NOTICE_TEXT[notice]}
        </p>
      )}
      {d.settings.state !== 'ok' ? (
        <p
          role="alert"
          className="border border-accent-line px-4 py-3 text-sm text-accent-readable"
        >
          {d.settings.state === 'not_ready' ? NOT_READY_TEXT : ERROR_TEXT}
        </p>
      ) : (
        <>
          {d.settings.rowMissing && (
            <p role="status" className="border border-border px-4 py-3 text-sm text-fg-2">
              The settings row is missing. All switches count as OFF. Turning one on creates it.
            </p>
          )}
          <SwitchesPanel settings={d.settings.settings} />
          <SpendPanel spent={d.monthSpend} settings={d.settings.settings} />
          <LimitsPanel settings={d.settings.settings} />
          <TalksPanel talks={d.talks} />
          <NoSignPanel flags={d.noSign} candidates={d.candidates} seasonLabel={d.seasonLabel} />
          <ChangesPanel audit={d.audit} />
        </>
      )}
    </div>
  )
}
