import { ADMIN_FIELD, ADMIN_LABEL, AdminSection } from '@/components/admin/admin-section'
import { AUTH_BUTTON_PRIMARY, AUTH_BUTTON_SECONDARY } from '@/components/auth/auth-panel'
import {
  abortTalkAction,
  freezeTalkAction,
  reopenTalkAction,
  resumeTalkAction,
  undoTalkAction,
} from '@/app/admin/front-office/actions'
import type { TalkRow } from '@/app/admin/front-office/data'
import type { AuditView } from '@/app/admin/front-office/reads'

/**
 * The talks list of /admin/front-office: state, player, the offer or the signed terms, rounds and
 * spend. It shows no private talk number. Freeze and Resume act at once (both are safe to repeat).
 * Abort, Undo and Reopen have a confirm step (a closed `details` that opens to a question and a second
 * button); Undo and Reopen on your OWN player also ask you to type the player's name (FO3). Server components
 * only: no script needed.
 */

const PILL =
  'border border-border px-2 py-0.5 font-condensed text-[11px] font-bold uppercase tracking-[0.14em] text-fg-3 whitespace-nowrap'

function TalkButton({
  action,
  talkId,
  label,
}: {
  action: (formData: FormData) => Promise<void>
  talkId: number
  label: string
}) {
  return (
    <form action={action}>
      <input type="hidden" name="talkId" value={talkId} />
      <button type="submit" className={`${AUTH_BUTTON_SECONDARY} px-3 py-1.5`}>
        {label}
      </button>
    </form>
  )
}

function Confirm({
  label,
  question,
  yes,
  action,
  talkId,
  askName,
}: {
  label: string
  question: string
  yes: string
  action: (formData: FormData) => Promise<void>
  talkId: number
  /** Your own player's name: when given, it must be typed to confirm (FO3). */
  askName?: string
}) {
  return (
    <details className="border border-border">
      <summary className="cursor-pointer select-none px-3 py-1.5 font-condensed text-sm font-bold uppercase tracking-[0.12em] text-fg-2 hover:text-fg-1">
        {label}
      </summary>
      <form action={action} className="flex flex-col gap-3 border-t border-border px-3 py-3">
        <input type="hidden" name="talkId" value={talkId} />
        <p className="text-sm text-fg-2">{question}</p>
        {askName !== undefined && (
          <label className="flex flex-col gap-1.5">
            <span className={ADMIN_LABEL}>This is your own deal. Type {askName} to confirm</span>
            <input
              name="confirmName"
              type="text"
              autoComplete="off"
              required
              className={ADMIN_FIELD}
            />
          </label>
        )}
        <div>
          <button type="submit" className={`${AUTH_BUTTON_PRIMARY} px-3 py-1.5`}>
            {yes}
          </button>
        </div>
      </form>
    </details>
  )
}

function TalkCard({ t }: { t: TalkRow }) {
  const c = t.controls
  const any = c.freeze || c.resume || c.abort || c.undo || c.reopen
  return (
    <article
      id={`talk-${String(t.id)}`}
      className="flex flex-col gap-3 border-t border-border-subtle px-4 py-4"
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h3 className="font-condensed text-lg font-extrabold text-fg-1">
          {t.gamertag}{' '}
          <span className="text-sm font-medium text-fg-4">
            talk {String(t.id)}
            {t.own ? ' · your own player' : ''}
          </span>
        </h3>
        <span className={PILL}>{t.stateText}</span>
      </div>
      <p className="text-sm text-fg-2">
        {t.sheetText ?? 'No offer yet'} · {t.roundsText} · spend {t.spendText}
      </p>
      <p className="text-xs text-fg-4">
        {t.origin} · {t.mode}
        {t.openedText !== null && ` · opened ${t.openedText}`}
        {t.executedText !== null && ` · signed ${t.executedText}`}
        {t.endedReason !== null && ` · ${t.endedReason}`}
      </p>
      {t.note !== null && (
        <p className="bg-surface-raised px-3 py-2 text-sm text-fg-2">
          <strong className="text-fg-1">Your private note:</strong> {t.note}
        </p>
      )}
      {t.aiRead !== null && (
        <details className="border border-border">
          <summary className="cursor-pointer select-none px-3 py-1.5 font-condensed text-sm font-bold uppercase tracking-[0.12em] text-fg-2 hover:text-fg-1">
            What the AI read last
          </summary>
          <div className="flex flex-col gap-3 border-t border-border px-3 py-3">
            <p className="text-xs text-fg-4">
              Read only. Decided by: {t.aiRead.decidedBy}
              {t.aiRead.atText !== null && ` · ${t.aiRead.atText}`}
            </p>
            {t.aiRead.reason !== null && (
              <p className="text-sm text-fg-2">
                <strong className="text-fg-1">Ray&apos;s private reason:</strong> {t.aiRead.reason}
              </p>
            )}
            <h4 className="font-condensed text-xs font-bold uppercase tracking-[0.12em] text-fg-3">
              Player dossier
            </h4>
            <pre className="max-h-96 overflow-auto whitespace-pre-wrap bg-surface-raised px-3 py-2 text-xs text-fg-2">
              {t.aiRead.dossier}
            </pre>
            <h4 className="font-condensed text-xs font-bold uppercase tracking-[0.12em] text-fg-3">
              Interaction journal
            </h4>
            <pre className="max-h-96 overflow-auto whitespace-pre-wrap bg-surface-raised px-3 py-2 text-xs text-fg-2">
              {t.aiRead.journal}
            </pre>
          </div>
        </details>
      )}
      {any && (
        <div className="flex flex-wrap items-start gap-3">
          {c.freeze && <TalkButton action={freezeTalkAction} talkId={t.id} label="Freeze" />}
          {c.resume && <TalkButton action={resumeTalkAction} talkId={t.id} label="Resume" />}
          {c.abort && (
            <Confirm
              label="Abort"
              question="Abort this talk? Nothing is signed and the player keeps his current deal."
              yes="Yes, abort"
              action={abortTalkAction}
              talkId={t.id}
            />
          )}
          {c.undo && (
            <Confirm
              label="Undo"
              question="Undo this deal? The deal the front office signed is retired and the earlier deal is the approved deal again. Ray announces it."
              yes="Yes, undo the deal"
              action={undoTalkAction}
              talkId={t.id}
              {...(t.own ? { askName: t.gamertag } : {})}
            />
          )}
          {c.reopen && (
            <Confirm
              label="Reopen talks"
              question="Reopen talks for this player? He may open talks with the front office again this season. Nothing is signed and no deal changes."
              yes="Yes, reopen talks"
              action={reopenTalkAction}
              talkId={t.id}
              {...(t.own ? { askName: t.gamertag } : {})}
            />
          )}
        </div>
      )}
    </article>
  )
}

export function TalksPanel({ talks }: { talks: TalkRow[] | null }) {
  return (
    <AdminSection
      title="Talks"
      description="Newest first, up to 100. Offers and signed terms only; nothing private. Freeze stops a talk at once. Resume starts it again. Abort ends it with no deal. Undo takes back a deal the front office signed. Reopen talks lets a player whose deal was undone or overridden negotiate again this season."
    >
      {talks === null ? (
        <p role="status" className="text-sm text-accent-readable">
          The talks could not be read.
        </p>
      ) : talks.length === 0 ? (
        <p className="text-sm text-fg-4">No talk has been opened yet.</p>
      ) : (
        <div className="-mx-5 flex flex-col">
          {talks.map((t) => (
            <TalkCard key={t.id} t={t} />
          ))}
        </div>
      )}
    </AdminSection>
  )
}

export function ChangesPanel({ audit }: { audit: AuditView[] | null }) {
  return (
    <AdminSection
      title="Recent changes"
      description="The last front office changes in the log, newest first."
    >
      {audit === null ? (
        <p role="status" className="text-sm text-accent-readable">
          The log could not be read.
        </p>
      ) : audit.length === 0 ? (
        <p className="text-sm text-fg-4">Nothing logged yet.</p>
      ) : (
        <ul className="flex flex-col divide-y divide-border-subtle border-y border-border-subtle">
          {audit.map((a) => (
            <li key={a.id} className="flex flex-wrap gap-x-3 py-2 text-sm text-fg-2">
              <span className="text-fg-4">{a.atText ?? ''}</span>
              <span className="text-fg-3">{a.actor}</span>
              <span>{a.summary}</span>
            </li>
          ))}
        </ul>
      )}
    </AdminSection>
  )
}
