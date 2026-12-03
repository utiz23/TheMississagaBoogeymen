import type { FoSettings } from '@eanhl/db/front-office'
import { ADMIN_FIELD, ADMIN_LABEL, AdminSection } from '@/components/admin/admin-section'
import { AUTH_BUTTON_PRIMARY, AUTH_BUTTON_SECONDARY } from '@/components/auth/auth-panel'
import { setLimitsAction, setSwitchAction } from '@/app/admin/front-office/actions'
import { formatUsd, spendShare } from '@/app/admin/front-office/data'

/**
 * The switches, the limits and the month's spend of /admin/front-office. Server components. Every
 * form posts to a server action that checks the admin and writes the change log. A switch form
 * names the exact value wanted (`on` = 1 or 0), so a stale page can never flip a switch by
 * accident. All three are OFF by default.
 */

const SWITCHES = [
  {
    which: 'talks_on',
    label: 'Talks',
    text: 'A player can open talks with the front office in a public thread. Spends money. OFF: no new talk, no model call for a talk.',
  },
  {
    which: 'goals_on',
    label: 'Goals',
    text: 'Season goals are proposed and checked. Spends a little money. OFF: no goal is proposed or checked.',
  },
  {
    which: 'deadline_on',
    label: 'Deadline default',
    text: 'At the deadline a player who never negotiated is signed at the standing offer, and the agent signs for him. Costs no model money. OFF: nobody is signed at the deadline.',
  },
] as const

function SwitchRow({
  which,
  label,
  text,
  on,
}: {
  which: (typeof SWITCHES)[number]['which']
  label: string
  text: string
  on: boolean
}) {
  return (
    <div className="flex flex-col gap-1">
      <form action={setSwitchAction} className="flex flex-wrap items-center gap-3">
        <input type="hidden" name="which" value={which} />
        <input type="hidden" name="on" value={on ? '0' : '1'} />
        <span className={`${ADMIN_LABEL} w-40`}>{label}</span>
        <span
          className={`font-condensed text-lg font-black uppercase ${on ? 'text-win' : 'text-fg-4'}`}
        >
          {on ? 'On' : 'Off'}
        </span>
        <button
          type="submit"
          className={`${on ? AUTH_BUTTON_SECONDARY : AUTH_BUTTON_PRIMARY} px-3 py-2`}
        >
          {on ? 'Turn off' : 'Turn on'}
        </button>
      </form>
      <p className="text-xs text-fg-4">{text}</p>
    </div>
  )
}

export function SwitchesPanel({ settings }: { settings: FoSettings }) {
  const on: Record<(typeof SWITCHES)[number]['which'], boolean> = {
    talks_on: settings.talksOn,
    goals_on: settings.goalsOn,
    deadline_on: settings.deadlineOn,
  }
  return (
    <AdminSection
      title="Switches"
      description="All three are OFF until you turn them on. Every change is in the log below."
    >
      <div className="flex flex-col gap-4">
        {SWITCHES.map((s) => (
          <SwitchRow key={s.which} {...s} on={on[s.which]} />
        ))}
      </div>
    </AdminSection>
  )
}

export function LimitsPanel({ settings }: { settings: FoSettings }) {
  return (
    <AdminSection
      title="Limits"
      description="Money and length limits for the front office. The month cap is for the whole front office; the news desk has its own, larger limit."
    >
      <form action={setLimitsAction} className="flex flex-col gap-4">
        <div className="grid gap-4 sm:grid-cols-3">
          <label className="flex flex-col gap-1.5">
            <span className={ADMIN_LABEL}>Per talk ($, 0 to 100)</span>
            <input
              name="talkCapUsd"
              type="text"
              inputMode="decimal"
              defaultValue={settings.talkCapUsd.toFixed(2)}
              className={ADMIN_FIELD}
            />
          </label>
          <label className="flex flex-col gap-1.5">
            <span className={ADMIN_LABEL}>Per month ($, 0 to 1000)</span>
            <input
              name="monthCapUsd"
              type="text"
              inputMode="decimal"
              defaultValue={settings.monthCapUsd.toFixed(2)}
              className={ADMIN_FIELD}
            />
          </label>
          <label className="flex flex-col gap-1.5">
            <span className={ADMIN_LABEL}>Rounds per talk (1 to 30)</span>
            <input
              name="roundCap"
              type="text"
              inputMode="numeric"
              defaultValue={String(settings.roundCap)}
              className={ADMIN_FIELD}
            />
          </label>
        </div>
        <div>
          <button type="submit" className={`${AUTH_BUTTON_PRIMARY} py-2.5`}>
            Save limits
          </button>
        </div>
      </form>
    </AdminSection>
  )
}

const BAR_COLOUR = { ok: 'bg-win', warn: 'bg-otl', stop: 'bg-accent' } as const
const BAR_TEXT = {
  ok: 'Inside the cap.',
  warn: 'From 80% no new talk opens.',
  stop: 'From 95% running talks stop too.',
} as const

/** This month's spend against the month cap. `spent` is null when it could not be read. */
export function SpendPanel({ spent, settings }: { spent: number | null; settings: FoSettings }) {
  const share = spent === null ? null : spendShare(spent, settings.monthCapUsd)
  return (
    <AdminSection
      title="This month's spend"
      description="Model money spent by talks, goals and announcements since the 1st (Edmonton time). Every call is also in the news desk spend."
    >
      {spent === null || share === null ? (
        <p role="status" className="text-sm text-accent-readable">
          The spend could not be read. Treat it as unknown.
        </p>
      ) : (
        <div className="flex flex-col gap-2">
          <p className="font-condensed text-3xl font-extrabold text-fg-1">
            {formatUsd(spent)}{' '}
            <span className="text-lg font-semibold text-fg-3">
              of {formatUsd(settings.monthCapUsd)} ({String(share.pct)}%)
            </span>
          </p>
          <div
            role="progressbar"
            aria-label="Month spend against the cap"
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={share.pct}
            className="h-2 w-full border border-border bg-surface"
          >
            <div
              className={`h-full ${BAR_COLOUR[share.level]}`}
              style={{ width: `${String(share.pct)}%` }}
            />
          </div>
          <p className="text-xs text-fg-4">
            {BAR_TEXT[share.level]} Per talk: {formatUsd(settings.talkCapUsd)} and{' '}
            {String(settings.roundCap)} rounds.
          </p>
        </div>
      )}
    </AdminSection>
  )
}
