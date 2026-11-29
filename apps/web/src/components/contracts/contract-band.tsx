import { PRETEND_TAG } from '@/lib/contracts/format'
import type { ContractView, PlayerContractState } from '@/lib/contracts/view'

/**
 * The player hero's contract band (mockup H2, with H4 "no approved deal" and H5 "free agent").
 * Server component. Always visible on a member's page. Only an approved deal ever reaches it
 * (`ContractView` is built from an approved public row, with no GM note and no proposal text).
 */

const LABEL = 'font-condensed text-[10px] font-semibold uppercase tracking-[0.14em]'

function Stat({
  label,
  value,
  tone = 'default',
  big = false,
}: {
  label: string
  value: string
  tone?: 'default' | 'amber' | 'red'
  big?: boolean
}) {
  const color =
    tone === 'amber' ? 'text-otl' : tone === 'red' ? 'text-accent-readable' : 'text-fg-1'
  return (
    <div className="flex min-w-0 flex-col gap-1">
      <span className={`${LABEL} ${tone === 'default' ? 'text-fg-4' : color}`}>{label}</span>
      <span
        className={`font-condensed font-extrabold uppercase leading-tight ${color} ${
          big ? 'text-2xl' : 'text-lg'
        }`}
      >
        {value}
      </span>
    </div>
  )
}

const GRID = 'grid grid-cols-[repeat(auto-fit,minmax(92px,1fr))] gap-x-4 gap-y-3'

function Frame({
  edge,
  border,
  tag,
  children,
  foot,
  dashed = false,
}: {
  edge: string
  border: string
  tag: React.ReactNode
  children: React.ReactNode
  foot: string
  dashed?: boolean
}) {
  return (
    <section
      aria-label="Contract"
      className={`relative border py-4 pl-6 pr-4 ${border} ${dashed ? 'border-dashed' : ''}`}
    >
      <span aria-hidden className={`absolute inset-y-0 left-0 w-1.5 ${edge}`} />
      <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1 pb-3">
        <span className="flex items-center gap-2.5">
          <span className="font-condensed text-xs font-extrabold uppercase tracking-[0.22em] text-fg-1">
            Contract
          </span>
          {tag}
        </span>
        <span className="font-condensed text-[10px] uppercase tracking-[0.12em] text-fg-4">
          {PRETEND_TAG}
        </span>
      </div>
      {children}
      <p className="pt-2.5 text-xs text-fg-3">{foot}</p>
    </section>
  )
}

const TAG = 'px-2 py-[3px] font-condensed text-[10px] font-extrabold uppercase tracking-[0.16em]'

function DealBand({ v }: { v: ContractView }) {
  if (v.state === 'free-agent') {
    return (
      <Frame
        edge="bg-accent"
        border="border-accent-strong bg-accent-soft"
        tag={<span className={`${TAG} bg-accent-readable text-background`}>Free agent</span>}
        foot={v.expiresText ?? `Deal ended; signed ${v.signedLabel}`}
      >
        <div className={GRID}>
          <Stat label="Status" value="Unsigned" tone="red" big />
          <Stat label="Last deal" value={`${v.typeDetail} · ${v.termText}`} />
          <Stat label="Last cap hit" value={v.capText} big />
        </div>
      </Frame>
    )
  }
  const cy = v.state === 'contract-year'
  return (
    <Frame
      edge={cy ? 'bg-otl' : 'bg-fg-5'}
      border={cy ? 'border-otl/50 bg-otl/5' : 'border-border bg-surface/40'}
      tag={
        cy ? (
          <span className={`${TAG} bg-otl text-background`}>Contract year</span>
        ) : (
          <span className={`${TAG} border border-border text-fg-3`}>{v.leftText}</span>
        )
      }
      foot={`Signed for ${v.signedLabel}${v.isAi ? ' · AI player' : ''}`}
    >
      <div className={GRID}>
        <Stat label="Cap hit" value={v.capText} big />
        <Stat label="Type" value={v.typeDetail} />
        <Stat label="Term" value={v.termText} />
        <Stat
          label="Free agent"
          value={v.runsThrough === null ? '—' : `after ${v.runsThrough}`}
          tone={cy ? 'amber' : 'default'}
        />
      </div>
    </Frame>
  )
}

export function ContractBand({ state }: { state: PlayerContractState }) {
  if (state.kind === 'hidden') return null
  if (state.kind === 'none') {
    return (
      <Frame
        edge="bg-fg-6"
        border="border-fg-6"
        dashed
        tag={<span className={`${TAG} border border-fg-6 text-fg-3`}>No approved deal</span>}
        foot="Nothing shows on the roster, cards and tables until the GM approves a deal."
      >
        <p className="text-sm leading-relaxed text-fg-2">
          The GM has not approved a deal for this player.
        </p>
      </Frame>
    )
  }
  return <DealBand v={state.view} />
}
