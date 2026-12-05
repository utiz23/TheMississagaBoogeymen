import type { ReactNode } from 'react'
import { AIP1_SOURCE } from '@/lib/ai-roster/aip1'
import {
  NOT_READ_YET,
  type AiEngineView,
  type AiFillInView,
  type AiRosterView,
  type AiVideoOnlyView,
} from '@/lib/ai-roster/view'
import { PRETEND_LINE } from '@/lib/contracts/format'

/**
 * The /roster/ai board: one card per AI fill-in (AI goalies, then the Oregon Outlaws call-ups),
 * and the AI players the engine saw on video who have no deal. Server component; it only receives
 * the view (`lib/ai-roster/view.ts`). No links: an AI player is not a team member.
 *
 * Cards, not a table: two cells per line fit a 390 px phone with no sideways scroll.
 */

const SECTION_LABEL = 'font-condensed text-xs font-semibold uppercase tracking-[0.12em] text-fg-4'
const CELL = 'flex min-w-0 flex-col gap-1 bg-surface px-4 py-3'
const CELL_LABEL = 'font-condensed text-[11px] font-semibold uppercase tracking-[0.12em] text-fg-4'
const CELL_NUMBER =
  'font-condensed text-2xl font-extrabold leading-none tabular-nums [overflow-wrap:anywhere]'
const CELL_VALUE = `${CELL_NUMBER} text-fg-1`
const CELL_MISSING =
  'font-condensed text-base font-bold uppercase leading-6 tracking-wide text-fg-4'
const CELL_NOTE = 'text-xs text-fg-4 [overflow-wrap:anywhere]'
const TAG =
  'border border-border px-1.5 py-px font-condensed text-[10px] font-extrabold uppercase tracking-[0.14em]'

/** "sure" reads in the accent; "likely" in amber, so a weaker reading is seen at once. */
function SureTag({ confidence }: { confidence: AiEngineView['confidence'] }) {
  return (
    <span className={`${TAG} ${confidence === 'sure' ? 'text-accent-readable' : 'text-otl'}`}>
      {confidence}
    </span>
  )
}

function PositionCell({ engine, note }: { engine: AiEngineView | null; note: string | null }) {
  return (
    <div className={CELL}>
      <dt className={CELL_LABEL}>Position (video)</dt>
      {engine === null ? (
        <dd className={CELL_MISSING}>{NOT_READ_YET}</dd>
      ) : (
        <dd className="flex flex-wrap items-center gap-2">
          <span className={CELL_VALUE}>{engine.position}</span>
          <SureTag confidence={engine.confidence} />
        </dd>
      )}
      {note !== null && <dd className={CELL_NOTE}>{note}</dd>}
    </div>
  )
}

function NumberCell({ engine }: { engine: AiEngineView | null }) {
  const note = engine?.numberNote ?? null
  return (
    <div className={CELL}>
      <dt className={CELL_LABEL}>Number (video)</dt>
      {engine === null ? (
        <dd className={CELL_MISSING}>{NOT_READ_YET}</dd>
      ) : (
        <dd className={engine.numberText.startsWith('#') ? CELL_VALUE : CELL_MISSING}>
          {engine.numberText}
        </dd>
      )}
      {note !== null && <dd className={CELL_NOTE}>{note}</dd>}
    </div>
  )
}

function CardHead({
  name,
  jerseyNumber,
  line,
}: {
  name: string
  jerseyNumber: number | null
  line: string
}) {
  return (
    <div className="flex flex-col gap-1 border-b border-border px-4 py-3">
      <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
        <h3 className="font-condensed text-xl font-extrabold uppercase leading-tight tracking-wide text-fg-1 [overflow-wrap:anywhere]">
          {name}
        </h3>
        {jerseyNumber !== null && (
          <span className="font-condensed text-base font-bold tabular-nums text-fg-4">
            #{jerseyNumber}
          </span>
        )}
        <span className={`${TAG} text-fg-3`}>AI</span>
      </div>
      <p className="text-xs text-fg-4">{line}</p>
    </div>
  )
}

function FillInCard({ v, titleName }: { v: AiFillInView; titleName: string }) {
  const line = v.sideText === null ? v.roleText : `${v.roleText} · ${v.sideText}`
  const dealNote =
    v.deal === null
      ? null
      : [v.deal.typeText, v.deal.termText, v.deal.leftText].filter((t) => t !== null).join(' · ')
  return (
    <li className="flex min-w-0 flex-col border border-border bg-surface">
      <CardHead name={v.name} jerseyNumber={v.jerseyNumber} line={line} />
      <dl className="grid grid-cols-2 gap-px bg-border-subtle">
        <PositionCell engine={v.engine} note={v.positionNote} />
        <NumberCell engine={v.engine} />
        <div className={CELL}>
          <dt className={CELL_LABEL}>Games · {titleName}</dt>
          <dd className={v.gamesNote === null ? CELL_VALUE : `${CELL_NUMBER} text-fg-4`}>
            {v.gamesText}
          </dd>
          <dd className={CELL_NOTE}>{v.gamesNote ?? 'with the club'}</dd>
        </div>
        <div className={CELL}>
          <dt className={CELL_LABEL}>Pretend deal</dt>
          {v.deal === null ? (
            <dd className={CELL_MISSING}>No deal</dd>
          ) : (
            <dd className={CELL_VALUE}>{v.deal.capText}</dd>
          )}
          {dealNote !== null && <dd className={CELL_NOTE}>{dealNote}</dd>}
        </div>
      </dl>
    </li>
  )
}

function VideoOnlyCard({ v }: { v: AiVideoOnlyView }) {
  return (
    <li className="flex min-w-0 flex-col border border-border bg-surface">
      <CardHead
        name={v.name}
        jerseyNumber={null}
        line={`Seen on video · ${v.engine.side} set · ${v.engine.title}`}
      />
      <dl className="grid grid-cols-2 gap-px bg-border-subtle">
        <PositionCell engine={v.engine} note={null} />
        <NumberCell engine={v.engine} />
      </dl>
    </li>
  )
}

function Section({ label, note, children }: { label: string; note?: string; children: ReactNode }) {
  return (
    <section className="flex flex-col gap-2" aria-label={label}>
      <h2 className={SECTION_LABEL}>{label}</h2>
      {note !== undefined && <p className="text-sm text-fg-3">{note}</p>}
      <ul className="grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-3">{children}</ul>
    </section>
  )
}

export function AiRosterBoard({ view, titleName }: { view: AiRosterView; titleName: string }) {
  const known = view.goalies.length + view.skaters.length
  return (
    <div className="flex flex-col gap-8">
      {known === 0 && (
        <p className="border border-border bg-surface px-4 py-6 text-sm text-fg-3">
          The site has no AI players yet.
        </p>
      )}
      {view.goalies.length > 0 && (
        <Section label="AI goalies">
          {view.goalies.map((v) => (
            <FillInCard key={v.key} v={v} titleName={titleName} />
          ))}
        </Section>
      )}
      {view.skaters.length > 0 && (
        <Section label="Oregon Outlaws call-ups">
          {view.skaters.map((v) => (
            <FillInCard key={v.key} v={v} titleName={titleName} />
          ))}
        </Section>
      )}
      {view.videoOnly.length > 0 && (
        <Section
          label="Seen on video, no deal"
          note="The video reading found these AI players in club games. They have no pretend deal on the site."
        >
          {view.videoOnly.map((v) => (
            <VideoOnlyCard key={v.key} v={v} />
          ))}
        </Section>
      )}
      <div className="flex flex-col gap-1 text-sm text-fg-4">
        <p>
          Position (video) and Number (video) are read from game video (table {AIP1_SOURCE.table},{' '}
          {AIP1_SOURCE.received}; {AIP1_SOURCE.basis}). &ldquo;Sure&rdquo; and &ldquo;likely&rdquo;
          say how sure the reading is. &ldquo;{NOT_READ_YET}&rdquo; means the video reading has no
          result for this player.
        </p>
        <p>
          Games are club games in {titleName}. The site counts games for the AI goalies only.{' '}
          {PRETEND_LINE} AI = a computer player on the bench.
        </p>
      </div>
    </div>
  )
}
