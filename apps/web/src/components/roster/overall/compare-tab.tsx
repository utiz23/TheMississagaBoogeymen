'use client'

import { useState } from 'react'
import { ChevronDown, ChevronUp } from 'lucide-react'
import type { TitleProfile } from '@eanhl/db/queries'
import type { FormStat, Part, PositionGroup } from '@eanhl/db/skill'
import {
  comparePointRows,
  defaultCompareTarget,
  FORM_STAT_LABELS,
  formatStat,
  leadCount,
  leader,
  LOWER_IS_BETTER,
  partShare,
  rankedProfiles,
  rankLabel,
  signedPoints,
  teamBarShare,
  wholeNumber,
} from '@/lib/overall/section-model'
import { STAT_ICONS } from './form-tab'
import { PART_META, PARTS, rowLabel, TotalLine, weightLabel } from './points-drop'
import { PositionSplit } from './position-meta'
import { Triangle } from './triangle'

const STATS: readonly FormStat[] = [
  'goals',
  'assists',
  'takeaways',
  'interceptions',
  'passPct',
  'giveawaysPerPuckMinute',
]

type Lead = ReturnType<typeof leader>

/** One side's value and bar. `side` a is this player, b the teammate. */
function Side({
  side,
  text,
  share,
  lead,
}: {
  side: 'a' | 'b'
  text: string
  share: number | null
  lead: Lead
}) {
  const lit = lead === side || lead === 'tie' ? ' is-lead' : ''
  return (
    <>
      <span className={`ovr-cmp-value is-${side}${lit}`}>{text}</span>
      <span className={`ovr-cmp-bar is-${side}${lit}`} aria-hidden>
        {share !== null && <span style={{ width: `${String(share * 100)}%` }} />}
      </span>
    </>
  )
}

function Head({
  side,
  profile,
  profiles,
  name,
}: {
  side: 'a' | 'b'
  profile: TitleProfile
  profiles: readonly TitleProfile[]
  name: React.ReactNode
}) {
  const games: Record<PositionGroup, number> = { C: 0, W: 0, D: 0 }
  for (const p of profile.detail.positions) games[p.position] = p.games
  const { rank, overall } = profile.detail
  return (
    <div className={`ovr-box ovr-cmp-head is-${side}`}>
      {name}
      <p>
        <span>{wholeNumber(overall?.overall)}</span>
        {rank !== null && <small>{rankLabel(rank, profiles)}</small>}
      </p>
      <span className="ovr-muted">{profile.games} games</span>
      <PositionSplit games={games} shown="percent" />
    </div>
  )
}

export function CompareTab({
  me,
  profiles,
}: {
  me: TitleProfile
  profiles: readonly TitleProfile[]
}) {
  const [picked, setPicked] = useState<number | null>(null)
  const [open, setOpen] = useState<ReadonlySet<Part>>(new Set())

  const ranked = rankedProfiles(profiles)
  const others = ranked.filter((p) => p.playerId !== me.playerId)
  const fallback = defaultCompareTarget(profiles, me.playerId)
  // A pick that is no longer in the list falls back to the default.
  const them =
    others.find((p) => p.playerId === picked) ?? others.find((p) => p.playerId === fallback)
  const mine = me.detail.overall
  const theirs = them?.detail.overall ?? null
  if (them === undefined || mine === null || theirs === null) return null

  const parts = PARTS.map((part) => ({ part, lead: leader(mine[part], theirs[part], 0, false) }))
  const stats = STATS.map((stat) => {
    const a = me.detail.stats[stat].mine
    const b = them.detail.stats[stat].mine
    const lower = LOWER_IS_BETTER.has(stat)
    const team = ranked.map((p) => p.detail.stats[stat].mine)
    return {
      stat,
      a,
      b,
      lead: leader(a, b, 2, lower),
      shareA: teamBarShare(a, team, lower),
      shareB: teamBarShare(b, team, lower),
    }
  })
  const count = leadCount([...parts.map((p) => p.lead), ...stats.map((s) => s.lead)])

  return (
    <div>
      <div className="ovr-cmp-top">
        <Head
          side="a"
          profile={me}
          profiles={profiles}
          name={<h3 className="ovr-cmp-name">{me.gamertag}</h3>}
        />
        <div className="ovr-cmp-middle">
          <Triangle numbers={mine} versus={theirs} />
          <div className="ovr-leads">
            <div className="ovr-leads-bar" aria-hidden>
              <span style={{ flexGrow: count.a }} />
              <span style={{ flexGrow: count.b }} />
            </div>
            <div className="ovr-leads-line">
              <strong title={`${me.gamertag} leads`}>{count.a}</strong>
              <span>leads</span>
              <strong title={`${them.gamertag} leads`}>{count.b}</strong>
            </div>
          </div>
        </div>
        <Head
          side="b"
          profile={them}
          profiles={profiles}
          name={
            <select
              className="ovr-cmp-pick"
              aria-label="Teammate to compare with"
              value={them.playerId}
              onChange={(e) => {
                setPicked(Number(e.target.value))
              }}
            >
              {others.map((p) => (
                <option key={p.playerId} value={p.playerId}>
                  {p.gamertag}
                </option>
              ))}
            </select>
          }
        />
      </div>

      <h4 className="ovr-cmp-group">
        Parts <small>tap a part to see its points</small>
      </h4>
      {parts.map(({ part, lead }) => {
        const { label, Icon } = PART_META[part]
        const isOpen = open.has(part)
        const Chevron = isOpen ? ChevronUp : ChevronDown
        const a = me.detail.points?.[part] ?? []
        const b = them.detail.points?.[part] ?? []
        const rows = comparePointRows(a, b)
        const max = Math.max(0, ...rows.flatMap((r) => [Math.abs(r.a ?? 0), Math.abs(r.b ?? 0)]))
        return (
          <div key={part}>
            <button
              type="button"
              className="ovr-cmp-row"
              aria-expanded={isOpen}
              onClick={() => {
                setOpen((was) => {
                  const next = new Set(was)
                  if (!next.delete(part)) next.add(part)
                  return next
                })
              }}
            >
              <Side
                side="a"
                text={wholeNumber(mine[part])}
                share={partShare(mine[part])}
                lead={lead}
              />
              <span className="ovr-cmp-label">
                <Icon size={15} aria-hidden />
                {label}
                <Chevron size={15} aria-hidden />
              </span>
              <Side
                side="b"
                text={wholeNumber(theirs[part])}
                share={partShare(theirs[part])}
                lead={lead}
              />
            </button>
            {isOpen && (
              <div className="ovr-cmp-drop">
                {rows.map((r) => {
                  const weight = [...a, ...b].find((row) => row.key === r.key)?.weight ?? null
                  return (
                    <div className="ovr-cmp-row is-points" key={r.key}>
                      <PointsSide side="a" points={r.a} max={max} />
                      <span className="ovr-cmp-label">
                        {rowLabel(r.key)} <small>{weightLabel(weight)}</small>
                      </span>
                      <PointsSide side="b" points={r.b} max={max} />
                    </div>
                  )
                })}
                <div className="ovr-cmp-totals">
                  <TotalLine value={mine[part]} />
                  <TotalLine value={theirs[part]} />
                </div>
              </div>
            )}
          </div>
        )
      })}

      <h4 className="ovr-cmp-group">Stats</h4>
      {stats.map(({ stat, a, b, lead, shareA, shareB }) => {
        const Icon = STAT_ICONS[stat]
        return (
          <div className="ovr-cmp-row" key={stat}>
            <Side side="a" text={formatStat(stat, a, 2)} share={shareA} lead={lead} />
            <span className="ovr-cmp-label">
              <Icon size={15} aria-hidden />
              {FORM_STAT_LABELS[stat]}
            </span>
            <Side side="b" text={formatStat(stat, b, 2)} share={shareB} lead={lead} />
          </div>
        )
      })}
      <p className="ovr-note">
        Stats per 60 minutes. The longer, brighter bar leads; a tie lights both.
      </p>
    </div>
  )
}

function PointsSide({
  side,
  points,
  max,
}: {
  side: 'a' | 'b'
  points: number | null
  max: number
}) {
  const minus = points !== null && points < 0
  const share = points === null || max <= 0 ? null : Math.abs(points) / max
  return (
    <>
      <span className={`ovr-cmp-value is-${side}${minus ? '' : ' is-lead'}`}>
        {signedPoints(points)}
      </span>
      <span className={`ovr-cmp-bar is-${side}${minus ? '' : ' is-lead'}`} aria-hidden>
        {share !== null && <span style={{ width: `${String(share * 100)}%` }} />}
      </span>
    </>
  )
}
