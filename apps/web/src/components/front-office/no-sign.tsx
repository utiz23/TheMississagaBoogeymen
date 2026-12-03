import { ADMIN_FIELD, ADMIN_LABEL, AdminSection } from '@/components/admin/admin-section'
import { AUTH_BUTTON_PRIMARY, AUTH_BUTTON_SECONDARY } from '@/components/auth/auth-panel'
import { addNoSignAction, clearNoSignAction } from '@/app/admin/front-office/actions'
import type { NoSignView } from '@/app/admin/front-office/reads'

/**
 * The "do not sign at the deadline" list of /admin/front-office: a player you let walk is never
 * signed by the deadline default. The note is private and shows only here.
 */

const NOTE_MAX = 500

export function NoSignPanel({
  flags,
  candidates,
  seasonLabel,
}: {
  flags: NoSignView[] | null
  candidates: { playerId: number; name: string }[]
  seasonLabel: string | null
}) {
  return (
    <AdminSection
      title="Do not sign at the deadline"
      description={
        <>
          A player on this list is skipped by the deadline default
          {seasonLabel !== null && <> for {seasonLabel}</>}. Remove him to undo it. The note is
          private.
        </>
      }
    >
      {flags === null ? (
        <p role="status" className="text-sm text-accent-readable">
          The list could not be read, so it cannot be changed from here.
        </p>
      ) : (
        <>
          {flags.length === 0 ? (
            <p className="text-sm text-fg-4">Nobody is on the list.</p>
          ) : (
            <ul className="flex flex-col divide-y divide-border-subtle border-y border-border-subtle">
              {flags.map((f) => (
                <li
                  key={f.playerId}
                  className="flex flex-wrap items-center justify-between gap-3 py-2"
                >
                  <span className="text-sm text-fg-2">
                    <strong className="text-fg-1">{f.name}</strong>
                    {f.sinceText !== null && (
                      <span className="text-fg-4"> · since {f.sinceText}</span>
                    )}
                    {f.note !== null && <span className="block text-fg-3">Note: {f.note}</span>}
                  </span>
                  <form action={clearNoSignAction}>
                    <input type="hidden" name="playerId" value={f.playerId} />
                    <button type="submit" className={`${AUTH_BUTTON_SECONDARY} px-3 py-1.5`}>
                      Remove
                    </button>
                  </form>
                </li>
              ))}
            </ul>
          )}
          {seasonLabel === null ? (
            <p className="text-sm text-fg-4">No club season is running, so no flag can be set.</p>
          ) : (
            <form action={addNoSignAction} className="flex flex-col gap-3">
              <div className="grid gap-4 sm:grid-cols-2">
                <label className="flex flex-col gap-1.5">
                  <span className={ADMIN_LABEL}>Player</span>
                  <select name="playerId" required defaultValue="" className={ADMIN_FIELD}>
                    <option value="" disabled>
                      Pick a player
                    </option>
                    {candidates.map((p) => (
                      <option key={p.playerId} value={p.playerId}>
                        {p.name}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="flex flex-col gap-1.5">
                  <span className={ADMIN_LABEL}>Private note (up to {NOTE_MAX} characters)</span>
                  <input name="note" type="text" maxLength={NOTE_MAX} className={ADMIN_FIELD} />
                </label>
              </div>
              <div>
                <button type="submit" className={`${AUTH_BUTTON_PRIMARY} py-2.5`}>
                  Do not sign this player
                </button>
              </div>
            </form>
          )}
        </>
      )}
    </AdminSection>
  )
}
