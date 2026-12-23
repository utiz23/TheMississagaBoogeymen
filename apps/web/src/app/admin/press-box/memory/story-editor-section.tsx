import type { ReactNode } from 'react'
import { ADMIN_TD, ADMIN_TH } from '@/components/admin/admin-section'
import { AUTH_BUTTON_PRIMARY, AUTH_BUTTON_SECONDARY } from '@/components/auth/auth-panel'
import { Panel } from '@/components/press-box/dossier'
import { formatClubDateTime } from '@/lib/format'
import { confirmDiscordLinkAction, undoEditorItemAction } from '../story-editor-actions'
import type { DraftRowView, EditorItemRow, ProposalRow, StoryEditorView } from './story-editor-data'

/**
 * The Story editor section of the Press Box memory page (spec 5.7): what the editor saved from
 * #chel in the last 7 nights (with Undo), the posts it made, the drafts waiting for a tap or only
 * logged, and the proposed Discord links (with Confirm). A server component: Undo and Confirm
 * are plain forms that post to server actions, which check the admin first. Times are Edmonton
 * time. When migration 0099 is not applied the section is one short note.
 */

const LABEL = 'font-condensed text-[11px] font-semibold uppercase tracking-[0.2em] text-fg-4'
const PILL =
  'border border-border px-2 py-0.5 font-condensed text-[11px] font-bold uppercase tracking-[0.14em] text-fg-3 whitespace-nowrap'
const SMALL = 'px-3 py-1.5'

const Empty = ({ children }: { children: ReactNode }) => (
  <p className="border-t border-border-subtle px-4 py-3 text-sm text-fg-4">{children}</p>
)

const SubHead = ({ children }: { children: ReactNode }) => (
  <h3 className={`border-t border-border-subtle px-4 pb-2 pt-4 ${LABEL}`}>{children}</h3>
)

const when = (d: Date | null) => formatClubDateTime(d) ?? '—'

function Head({ cols }: { cols: string[] }) {
  return (
    <thead>
      <tr>
        {cols.map((h) => (
          <th key={h} scope="col" className={ADMIN_TH}>
            {h}
          </th>
        ))}
      </tr>
    </thead>
  )
}

function UndoButton({ id }: { id: number }) {
  return (
    <form action={undoEditorItemAction}>
      <input type="hidden" name="id" value={String(id)} />
      <button type="submit" className={`${AUTH_BUTTON_SECONDARY} ${SMALL}`}>
        Undo
      </button>
    </form>
  )
}

function ItemsTable({ items }: { items: EditorItemRow[] }) {
  if (items.length === 0) return <Empty>No saved items in these nights.</Empty>
  return (
    <div className="overflow-x-auto">
      <table className="w-full min-w-[860px]">
        <Head cols={['Kind', 'Time', 'Subjects', 'Summary', 'Why', 'Source', '']} />
        <tbody>
          {items.map((r) => (
            <tr key={r.id} className={r.expired ? 'opacity-50' : undefined}>
              <td className={ADMIN_TD}>
                <span className="flex flex-col items-start gap-1">
                  {r.kind.replace(/_/g, ' ')}
                  {r.status !== null && <span className={PILL}>{r.status.replace(/_/g, ' ')}</span>}
                </span>
              </td>
              <td className={`${ADMIN_TD} whitespace-nowrap`}>{when(r.occurredAt)}</td>
              <td className={ADMIN_TD}>
                {r.masked ? 'hidden: Leave me out' : r.subjects.join(', ') || '—'}
              </td>
              <td className={ADMIN_TD}>{r.summary ?? '—'}</td>
              <td className={`${ADMIN_TD} text-fg-3`}>{r.why ?? '—'}</td>
              <td className={ADMIN_TD}>
                {r.link === null ? (
                  '—'
                ) : (
                  <a
                    href={r.link}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="text-accent-readable underline underline-offset-2 hover:text-fg-1"
                  >
                    Message
                  </a>
                )}
              </td>
              <td className={ADMIN_TD}>
                {r.expired ? (
                  <span className="whitespace-nowrap text-xs text-fg-4">
                    Ended {when(r.expiresAt)}
                  </span>
                ) : (
                  <UndoButton id={r.id} />
                )}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

function PostsTable({ posts }: { posts: DraftRowView[] }) {
  if (posts.length === 0) return <Empty>No posts in these nights.</Empty>
  return (
    <div className="overflow-x-auto">
      <table className="w-full min-w-[760px]">
        <Head cols={['Time', 'Author', 'Post']} />
        <tbody>
          {posts.map((p) => (
            <tr key={p.id}>
              <td className={`${ADMIN_TD} whitespace-nowrap`}>{when(p.createdAt)}</td>
              <td className={`${ADMIN_TD} whitespace-nowrap`}>{p.author}</td>
              <td className={`${ADMIN_TD} whitespace-pre-line`}>
                {p.masked ? 'hidden: Leave me out' : p.body}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

function DraftsTable({ drafts }: { drafts: DraftRowView[] }) {
  if (drafts.length === 0) return <Empty>No drafts waiting or logged in these nights.</Empty>
  return (
    <div className="overflow-x-auto">
      <table className="w-full min-w-[860px]">
        <Head cols={['Time', 'Status', 'Author', 'Draft', 'Why']} />
        <tbody>
          {drafts.map((d) => (
            <tr key={d.id}>
              <td className={`${ADMIN_TD} whitespace-nowrap`}>{when(d.createdAt)}</td>
              <td className={ADMIN_TD}>
                <span className={PILL}>{d.status}</span>
              </td>
              <td className={`${ADMIN_TD} whitespace-nowrap`}>{d.author}</td>
              <td className={`${ADMIN_TD} whitespace-pre-line`}>
                {d.masked ? 'hidden: Leave me out' : d.body}
              </td>
              <td className={`${ADMIN_TD} text-fg-3`}>{d.why ?? '—'}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

function ProposalsTable({ proposals }: { proposals: ProposalRow[] }) {
  if (proposals.length === 0) return <Empty>No proposed Discord links.</Empty>
  return (
    <div className="overflow-x-auto">
      <table className="w-full min-w-[640px]">
        <Head cols={['Player', 'Discord user', 'Proposed', '']} />
        <tbody>
          {proposals.map((p) => (
            <tr key={`${String(p.playerId)}-${p.discordUserId}`}>
              <td className={ADMIN_TD}>{p.playerName}</td>
              <td className={ADMIN_TD}>
                {p.discordName}
                <span className="block text-xs text-fg-4">{p.discordUserId}</span>
              </td>
              <td className={`${ADMIN_TD} whitespace-nowrap`}>{when(p.at)}</td>
              <td className={ADMIN_TD}>
                <form action={confirmDiscordLinkAction}>
                  <input type="hidden" name="playerId" value={String(p.playerId)} />
                  <input type="hidden" name="discordUserId" value={p.discordUserId} />
                  <button type="submit" className={`${AUTH_BUTTON_PRIMARY} ${SMALL}`}>
                    Confirm
                  </button>
                </form>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

export function StoryEditorSection({ view }: { view: StoryEditorView }) {
  return (
    <div id="story-editor">
      <Panel
        title="Story editor"
        aside={
          view.ok ? (
            <span className="text-xs text-fg-4">
              Nights {view.nights.from} to {view.nights.to}
            </span>
          ) : undefined
        }
      >
        {!view.ok ? (
          <Empty>{view.note}</Empty>
        ) : (
          <>
            <p className="px-4 pb-3 text-xs text-fg-4">
              What the editor saved from #chel in the last 7 nights, newest first. Undo ends an item
              now: the writers stop getting it and its storyline closes on the next memory pass.
            </p>
            <SubHead>Saved items</SubHead>
            <ItemsTable items={view.items} />
            <SubHead>Posts made</SubHead>
            <PostsTable posts={view.posts} />
            <SubHead>Drafts waiting or logged</SubHead>
            <DraftsTable drafts={view.drafts} />
            <SubHead>Proposed Discord links</SubHead>
            <ProposalsTable proposals={view.proposals} />
          </>
        )}
      </Panel>
    </div>
  )
}
