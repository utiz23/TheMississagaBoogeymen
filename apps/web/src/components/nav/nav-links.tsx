'use client'

import Link from 'next/link'
import { usePathname, useSearchParams } from 'next/navigation'
import { playerPath } from '@eanhl/db/lib/player-slug'
import type { RosterMenuMember } from '@eanhl/db/queries'
import { NAV_MENU_HEADING, NavMenu, NavMenuChevron, navMenuItemClass } from './nav-menu'
import { NavPendingCue } from './nav-pending-cue'
import { groupRosterMenu } from './roster-menu-groups'

/**
 * The site's five destinations. Shared with the mobile drawer (`nav-drawer`)
 * so the two renderings of the nav can never drift out of sync.
 */
export const NAV_LINKS = [
  { href: '/', label: 'Home' },
  { href: '/games', label: 'Games' },
  { href: '/roster', label: 'Roster' },
  { href: '/stats', label: 'Stats' },
  { href: '/news', label: 'News' },
] as const

/** The AI fill-in page (app/roster/ai): a row of the Roster menu, here and in the drawer. */
export const AI_ROSTER_HREF = '/roster/ai'
export const AI_ROSTER_LABEL = 'AI fill-ins'

export function isActive(pathname: string, href: string): boolean {
  return href === '/' ? pathname === '/' : pathname === href || pathname.startsWith(href + '/')
}

/**
 * Carries the active `?title=` across a nav hop, so moving between sections
 * keeps the game title the user is looking at instead of snapping back to the
 * newest one.
 */
export function buildHref(href: string, title: string | null): string {
  return title ? `${href}?title=${encodeURIComponent(title)}` : href
}

/**
 * The Stats menu: the page's sections, in page order. Each id is a
 * `scroll-mt-24` wrapper in app/stats/page.tsx. An archive title's page has
 * only Career Team Stats and Skaters (its career-stats block, skaters first);
 * the other links then just open the page.
 */
export const STATS_SECTIONS = [
  { id: 'stats-record', label: 'Record' },
  { id: 'stats-shot-map', label: 'Shot Map' },
  { id: 'stats-team-history', label: 'Career Team Stats' },
  { id: 'stats-skaters', label: 'Skaters' },
  { id: 'stats-goalies', label: 'Goalies' },
  { id: 'stats-chemistry', label: 'Chemistry' },
  { id: 'stats-recent', label: 'Recent Games' },
] as const

const PILL_TEXT = 'font-condensed text-[13px] font-bold uppercase tracking-[0.15em]'

/**
 * The ▾ half of a split pill. The `after` box grows the touch and click area
 * to about 47 x 34 px without changing the pill's size.
 */
const CHEVRON_BUTTON =
  'relative flex items-center self-stretch py-2 pl-1.5 pr-3.5 after:absolute after:-inset-y-1.5 after:left-0 after:-right-1'

function pillTone(active: boolean): string {
  return active ? 'bg-accent text-white' : 'text-fg-3 hover:bg-surface-raised hover:text-fg-1'
}

/**
 * Desktop links, centred in the bar (`nav` breakpoint and up — below that the
 * burger + drawer takes over). Absolute centring rather than flex ordering:
 * the row has to sit on the bar's midpoint, not on the midpoint of whatever
 * space the brand and the right-hand controls happen to leave.
 *
 * Stats and Roster are split pills: the label opens the page, the ▾ (or a
 * resting mouse) opens a drop-down — Stats' sections, or every team member's
 * player page (`members`, from top-nav.tsx): this season's players first, then
 * past members.
 */
export function NavLinks({ members }: { members: RosterMenuMember[] }) {
  const pathname = usePathname()
  const title = useSearchParams().get('title')
  const groups = groupRosterMenu(members)

  return (
    <nav
      aria-label="Main"
      className="absolute left-1/2 hidden -translate-x-1/2 items-center gap-1 nav:flex"
    >
      {NAV_LINKS.map(({ href, label }) => {
        const active = isActive(pathname, href)
        const pageLink = (
          <Link
            prefetch
            key={href}
            href={buildHref(href, title)}
            aria-current={active ? 'page' : undefined}
            className={
              href === '/stats' || href === '/roster'
                ? `flex items-center py-2 pl-4 pr-1 ${PILL_TEXT}`
                : `flex items-center rounded-xs px-4 py-2 transition-colors ${PILL_TEXT} ${pillTone(active)}`
            }
          >
            {label}
            <NavPendingCue />
          </Link>
        )
        if (href === '/stats') {
          return (
            <NavMenu
              key={href}
              align="left"
              openOnHover
              className={`flex items-center rounded-xs transition-colors ${pillTone(active)}`}
              lead={pageLink}
              buttonLabel="Stats sections"
              buttonClassName={CHEVRON_BUTTON}
              button={<NavMenuChevron />}
            >
              <p className={NAV_MENU_HEADING}>Jump to</p>
              {STATS_SECTIONS.map((section) => (
                <Link
                  prefetch
                  key={section.id}
                  href={`${buildHref('/stats', title)}#${section.id}`}
                  className={navMenuItemClass(false)}
                >
                  {section.label}
                </Link>
              ))}
            </NavMenu>
          )
        }
        if (href === '/roster') {
          return (
            <NavMenu
              key={href}
              align="left"
              openOnHover
              className={`flex items-center rounded-xs transition-colors ${pillTone(active)}`}
              lead={pageLink}
              buttonLabel="Team members"
              buttonClassName={CHEVRON_BUTTON}
              button={<NavMenuChevron />}
            >
              <Link
                prefetch
                href={buildHref('/roster', title)}
                aria-current={pathname === '/roster' ? 'page' : undefined}
                className={navMenuItemClass(pathname === '/roster')}
              >
                Full roster
              </Link>
              <Link
                prefetch
                href={buildHref(AI_ROSTER_HREF, title)}
                aria-current={pathname === AI_ROSTER_HREF ? 'page' : undefined}
                className={navMenuItemClass(pathname === AI_ROSTER_HREF)}
              >
                {AI_ROSTER_LABEL}
              </Link>
              {[
                { heading: 'This season', list: groups.current },
                { heading: 'Past members', list: groups.past },
              ].map(({ heading, list }) =>
                list.length === 0 ? null : (
                  <div key={heading}>
                    <div aria-hidden className="mx-4 my-1.5 border-t border-border" />
                    <p className={NAV_MENU_HEADING}>{heading}</p>
                    {list.map((m) => {
                      const memberHref = playerPath(m)
                      const current = pathname === memberHref
                      return (
                        <Link
                          prefetch
                          key={m.id}
                          href={buildHref(memberHref, title)}
                          aria-current={current ? 'page' : undefined}
                          className={navMenuItemClass(current)}
                        >
                          <span className="w-7 shrink-0 text-right text-fg-5">
                            {m.jerseyNumber === null ? '' : `#${String(m.jerseyNumber)}`}
                          </span>
                          {m.gamertag}
                        </Link>
                      )
                    })}
                  </div>
                ),
              )}
            </NavMenu>
          )
        }
        return pageLink
      })}
    </nav>
  )
}

/**
 * Suspense fallback for the above (`useSearchParams` suspends on a statically
 * rendered route). Mirrors the real row's box exactly so the bar does not
 * reflow when the links land.
 */
export function NavLinksFallback() {
  return (
    <div
      aria-hidden
      className="absolute left-1/2 hidden -translate-x-1/2 items-center gap-1 nav:flex"
    >
      {NAV_LINKS.map(({ href, label }) =>
        href === '/stats' || href === '/roster' ? (
          <span key={label} className={`flex items-center rounded-xs text-fg-3 ${PILL_TEXT}`}>
            <span className="py-2 pl-4 pr-1">{label}</span>
            <span className="flex items-center py-2 pl-1.5 pr-3.5">
              <NavMenuChevron />
            </span>
          </span>
        ) : (
          <span
            key={label}
            className={`flex items-center rounded-xs px-4 py-2 text-fg-3 ${PILL_TEXT}`}
          >
            {label}
          </span>
        ),
      )}
    </div>
  )
}
