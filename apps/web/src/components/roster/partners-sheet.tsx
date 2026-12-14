import type { PlayerPartners } from '@eanhl/db/queries'
import { PlayerLink } from '@/components/ui/player-link'
import { Panel } from '@/components/ui/panel'
import { SectionHeader } from '@/components/ui/section-header'
import {
  baselineText,
  formatPartnerRecord,
  formatPerGame,
  PARTNERS_RATE_MIN_GAMES,
  withoutText,
} from './partners-model'

interface Props {
  gamertag: string
  partners: PlayerPartners
  /** The title and the mode the numbers cover, for example "NHL 27 · 6s". */
  scope: string
}

/**
 * Partners (rail code PRT): the player's top 3 member teammates by games together, and his
 * points a game with and without each one. A plain record book: no score, no rank by a rate.
 * Shown only when `shouldShowPartners` says so (the page decides, and the rail follows it).
 */
export function PartnersSheet({ gamertag, partners, scope }: Props) {
  const baseline = baselineText(partners)
  return (
    <section className="space-y-4">
      <SectionHeader label="Partners" subtitle={`${scope} · skater games · most games together`} />
      <Panel className="space-y-4 px-4 py-4">
        {baseline !== null && (
          <p className="font-condensed text-sm text-zinc-300">
            <span className="font-semibold uppercase tracking-wider text-zinc-500">
              {gamertag} overall
            </span>{' '}
            <span className="font-semibold tabular-nums text-zinc-100">{baseline}</span>
          </p>
        )}
        <ul className="grid gap-3 md:grid-cols-3">
          {partners.partners.map((p) => {
            const without = withoutText(p)
            return (
              <li key={p.partnerId} className="border border-zinc-800 bg-surface-raised px-3 py-3">
                <div className="flex items-baseline justify-between gap-2">
                  <PlayerLink
                    playerId={p.partnerId}
                    className="font-condensed text-base font-bold uppercase tracking-wide text-zinc-100 transition-colors hover:text-accent"
                    guestClassName="font-condensed text-base font-bold uppercase tracking-wide text-zinc-100"
                  >
                    {p.gamertag}
                  </PlayerLink>
                  <span className="font-condensed text-[11px] font-semibold uppercase tracking-wider tabular-nums text-zinc-400">
                    {p.games.toString()} GP together
                  </span>
                </div>
                <p
                  className="mt-1 font-condensed text-sm tabular-nums text-zinc-300"
                  title="Team record in these games: wins, losses, overtime losses. DNF games are left out."
                >
                  <span className="text-zinc-500">Team record </span>
                  <span className="font-semibold text-zinc-100">{formatPartnerRecord(p)}</span>
                </p>
                <dl className="mt-3 grid grid-cols-2 gap-3">
                  <div>
                    <dt className="font-condensed text-[10px] font-semibold uppercase tracking-widest text-zinc-500">
                      Points a game with
                    </dt>
                    <dd className="font-condensed text-2xl font-bold tabular-nums text-zinc-100">
                      {formatPerGame(p.pointsPerGameWith)}
                    </dd>
                    <dd className="font-condensed text-[11px] tabular-nums text-zinc-500">
                      {p.games.toString()} GP
                    </dd>
                  </div>
                  <div>
                    <dt className="font-condensed text-[10px] font-semibold uppercase tracking-widest text-zinc-500">
                      Points a game without
                    </dt>
                    <dd
                      className={`font-condensed text-2xl font-bold tabular-nums ${
                        p.pointsPerGameWithout === null ? 'text-zinc-600' : 'text-zinc-100'
                      }`}
                    >
                      {without.value}
                    </dd>
                    <dd className="font-condensed text-[11px] tabular-nums text-zinc-500">
                      {without.note}
                    </dd>
                  </div>
                </dl>
              </li>
            )
          })}
        </ul>
        <p className="font-condensed text-[11px] leading-relaxed text-zinc-500">
          The partners are the teammates with the most games together, not the best ones. Counted
          games only: wins, losses and overtime losses. A rate needs {PARTNERS_RATE_MIN_GAMES} games
          on its side. A game where the partner played goal is in neither side. Small gaps between
          &quot;with&quot; and &quot;without&quot; can be chance.
        </p>
      </Panel>
    </section>
  )
}
