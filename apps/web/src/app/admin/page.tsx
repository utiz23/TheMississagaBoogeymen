import type { Metadata } from 'next'
import { AUTH_BUTTON_SECONDARY, AuthNotice } from '@/components/auth/auth-panel'
import { AdminHeading, AdminSection } from '@/components/admin/admin-section'
import { NeedsYouPanel, StatusPanel, ToolGroups } from '@/components/admin/hub/hub-sections'
import { loadHubView } from '@/components/admin/hub/load'
import { requireAdmin } from '@/lib/auth'
import { signOutEveryoneAction } from './actions'

export const metadata: Metadata = { title: 'Admin' }
export const dynamic = 'force-dynamic'

/**
 * Admin hub (task admin-hub): what needs the operator, what is switched on, then every tool in
 * groups. It reads only and links; switches stay on their own pages. Each panel fails on its own.
 */
export default async function AdminPage({
  searchParams,
}: {
  searchParams: Promise<{ signout?: string }>
}) {
  await requireAdmin()
  const [{ signout }, hub] = await Promise.all([searchParams, loadHubView(new Date())])
  const ended = signout !== undefined && /^\d+$/.test(signout) ? Number(signout) : null

  return (
    <div className="mx-auto flex max-w-[960px] flex-col gap-6">
      <AdminHeading title="Admin tools" back={false} />

      <NeedsYouPanel needs={hub.needs} />
      <StatusPanel
        switches={hub.switches}
        spend={hub.spend}
        lastGame={hub.lastGame}
        deadline={hub.deadline}
      />
      <ToolGroups />

      <section id="sessions" className="scroll-mt-24">
        <AdminSection
          title="Sign everyone out"
          description="Ends every member's sign-in on every device, except yours. Use it if a link or device may have fallen into the wrong hands. Members just sign in again with Discord."
        >
          {ended !== null && (
            <AuthNotice tone="info">
              Done — {ended === 1 ? '1 sign-in' : `${String(ended)} sign-ins`} ended.
            </AuthNotice>
          )}
          {signout === 'unconfirmed' && (
            <AuthNotice tone="error">Tick the box to confirm first.</AuthNotice>
          )}
          <form action={signOutEveryoneAction} className="flex flex-wrap items-center gap-4">
            <label className="flex items-center gap-2 text-sm text-fg-2">
              <input
                type="checkbox"
                name="confirm"
                value="yes"
                className="h-4 w-4 accent-[#e84131]"
              />
              Yes, sign everyone else out
            </label>
            <button type="submit" className={AUTH_BUTTON_SECONDARY}>
              Sign everyone out
            </button>
          </form>
        </AdminSection>
      </section>
    </div>
  )
}
