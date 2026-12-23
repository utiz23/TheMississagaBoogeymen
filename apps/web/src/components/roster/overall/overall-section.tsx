'use client'

// The Overall section of the player page (spec 2026-12-21). It draws the stored profiles; it works
// out no skill number.
import { useState } from 'react'
import Link from 'next/link'
import {
  Activity,
  ArrowLeftRight,
  ChartNoAxesColumn,
  CircleHelp,
  Gauge,
  MapPinned,
  Users,
  type LucideIcon,
} from 'lucide-react'
import type { TitleProfile } from '@eanhl/db/queries'
import { RECIPE_V1 } from '@eanhl/db/skill'
import { defaultCompareTarget } from '@/lib/overall/section-model'
import { OverviewTab } from './overview-tab'
import { BreakdownTab } from './breakdown-tab'
import { PositionsTab } from './positions-tab'
import { FormTab } from './form-tab'
import { CompareTab } from './compare-tab'
import { TeamTab } from './team-tab'
import './overall.css'

const TABS = [
  { id: 'overview', label: 'Overview', Icon: Gauge },
  { id: 'breakdown', label: 'Breakdown', Icon: ChartNoAxesColumn },
  { id: 'positions', label: 'Positions', Icon: MapPinned },
  { id: 'form', label: 'Form', Icon: Activity },
  { id: 'compare', label: 'Compare', Icon: ArrowLeftRight },
  { id: 'team', label: 'Team', Icon: Users },
] as const satisfies readonly { id: string; label: string; Icon: LucideIcon }[]

type TabId = (typeof TABS)[number]['id']

export function OverallSection({
  playerId,
  titleName,
  profiles,
}: {
  playerId: number
  titleName: string
  profiles: TitleProfile[]
}) {
  const [tab, setTab] = useState<TabId>('overview')
  const me = profiles.find((p) => p.playerId === playerId)
  if (me === undefined) return null

  const hasCompare = defaultCompareTarget(profiles, playerId) !== null
  const tabs = TABS.filter((t) => t.id !== 'compare' || hasCompare)

  return (
    <section className="ovr" aria-label="Overall">
      <header className="ovr-head">
        <h2>Overall</h2>
        <span>
          {titleName} · {me.games} {me.games === 1 ? 'game' : 'games'}
        </span>
      </header>

      {me.detail.overall === null ? (
        <div className="ovr-body">
          <p className="ovr-empty">
            {me.games} counted {me.games === 1 ? 'game' : 'games'}. The Overall starts at{' '}
            {RECIPE_V1.minGames.main}.
          </p>
        </div>
      ) : (
        <>
          <div className="ovr-tabs" role="tablist" aria-label="Overall views">
            {tabs.map(({ id, label, Icon }) => (
              <button
                key={id}
                type="button"
                role="tab"
                id={`ovr-tab-${id}`}
                aria-selected={tab === id}
                aria-controls="ovr-panel"
                onClick={() => {
                  setTab(id)
                }}
              >
                <Icon size={16} aria-hidden />
                {label}
              </button>
            ))}
          </div>
          <div
            className="ovr-body"
            role="tabpanel"
            id="ovr-panel"
            aria-labelledby={`ovr-tab-${tab}`}
          >
            {tab === 'overview' && <OverviewTab me={me} profiles={profiles} />}
            {tab === 'breakdown' && <BreakdownTab me={me} />}
            {tab === 'positions' && <PositionsTab me={me} />}
            {tab === 'form' && <FormTab me={me} />}
            {tab === 'compare' && <CompareTab me={me} profiles={profiles} />}
            {tab === 'team' && <TeamTab playerId={playerId} profiles={profiles} />}
          </div>
        </>
      )}

      <footer className="flex justify-end border-t border-border-subtle px-6 py-3">
        <Link
          href="/overall"
          prefetch
          className="inline-flex items-center gap-1.5 text-[13px] font-semibold uppercase tracking-[0.1em] text-fg-4 transition-colors hover:text-accent focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
        >
          <CircleHelp size={15} aria-hidden />
          How it works
        </Link>
      </footer>
    </section>
  )
}
