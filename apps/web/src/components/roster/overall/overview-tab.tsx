'use client'

import { useState } from 'react'
import { ChevronDown, ChevronUp, Trophy } from 'lucide-react'
import type { TitleProfile } from '@eanhl/db/queries'
import type { Part } from '@eanhl/db/skill'
import { arrowOf, partShare, rankLabel, wholeNumber } from '@/lib/overall/section-model'
import { PART_META, PARTS, PointsDrop } from './points-drop'
import { Triangle } from './triangle'
import { Arrow } from './arrow'

export function OverviewTab({
  me,
  profiles,
}: {
  me: TitleProfile
  profiles: readonly TitleProfile[]
}) {
  const [open, setOpen] = useState<ReadonlySet<Part | 'overall'>>(new Set())
  const { overall, rank, rankedPlayers, points, arrowFrom } = me.detail
  if (overall === null) return null
  const toggle = (key: Part | 'overall') => {
    setOpen((was) => {
      const next = new Set(was)
      if (!next.delete(key)) next.add(key)
      return next
    })
  }
  const Chevron = (key: Part | 'overall') => (open.has(key) ? ChevronUp : ChevronDown)
  const MadeChevron = Chevron('overall')
  const average = partShare(70) * 100

  return (
    <div>
      <div className="ovr-overview">
        <div className="ovr-score">
          <div className="ovr-score-line">
            <span className="ovr-big">{wholeNumber(overall.overall)}</span>
            <Arrow change={arrowOf(overall.overall, arrowFrom)} />
          </div>
          {rank !== null && (
            <span className="ovr-rank">
              <Trophy size={14} aria-hidden />
              {rankLabel(rank, profiles)}
            </span>
          )}
          <span className="ovr-muted">of {rankedPlayers} on the team</span>
          {points !== null && (
            <button
              type="button"
              className="ovr-made"
              aria-expanded={open.has('overall')}
              onClick={() => {
                toggle('overall')
              }}
            >
              How {wholeNumber(overall.overall)} is made
              <MadeChevron size={14} aria-hidden />
            </button>
          )}
        </div>

        <div className="ovr-shape">
          <Triangle numbers={overall} />
        </div>

        <div className="ovr-parts">
          {PARTS.map((part) => {
            const { label, Icon } = PART_META[part]
            const value = overall[part]
            const at = partShare(value) * 100
            const PartChevron = Chevron(part)
            return (
              <div key={part}>
                <button
                  type="button"
                  className="ovr-part"
                  aria-expanded={open.has(part)}
                  disabled={points === null}
                  onClick={() => {
                    toggle(part)
                  }}
                >
                  <span className="ovr-part-name">
                    <Icon size={16} aria-hidden />
                    {label}
                  </span>
                  <span className="ovr-track">
                    <span
                      className={at < average ? 'ovr-track-fill is-under' : 'ovr-track-fill'}
                      style={{
                        left: `${String(Math.min(at, average))}%`,
                        width: `${String(Math.abs(at - average))}%`,
                      }}
                    />
                    <span className="ovr-mark" style={{ left: `${String(average)}%` }} />
                  </span>
                  <span className="ovr-part-value">{wholeNumber(value)}</span>
                  <PartChevron className="ovr-part-chevron" size={16} aria-hidden />
                </button>
                {open.has(part) && points !== null && (
                  <PointsDrop rows={points[part]} value={value} />
                )}
              </div>
            )
          })}
          <div className="ovr-scale" aria-hidden>
            <span>
              <i style={{ left: '0%' }}>40</i>
              <i style={{ left: `${String(average)}%` }}>70 average</i>
              <i style={{ left: '100%' }}>99</i>
            </span>
          </div>
        </div>
      </div>

      {open.has('overall') && points !== null && (
        <PointsDrop
          rows={points.overall}
          value={overall.overall}
          wide
          note="The share comes from the positions played: wing counts offence more, defence counts defence more."
        />
      )}
    </div>
  )
}
