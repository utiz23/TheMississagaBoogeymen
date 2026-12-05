'use client'

import Image from 'next/image'
import Link from 'next/link'
import { usePathname, useSearchParams } from 'next/navigation'
import { useEffect, useId, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import type { GameTitle } from '@eanhl/db'
import { playerPath } from '@eanhl/db/lib/player-slug'
import type { RosterMenuMember } from '@eanhl/db/queries'
import { GameTitleSwitcher } from './game-title-switcher'
import { NavAccount } from './nav-account'
import { AI_ROSTER_HREF, AI_ROSTER_LABEL, NAV_LINKS, buildHref, isActive } from './nav-links'
import { NAV_MENU_HEADING, NavMenuChevron, navMenuItemClass } from './nav-menu'
import { NavPendingCue } from './nav-pending-cue'
import { groupRosterMenu } from './roster-menu-groups'

/**
 * Mobile navigation: burger in the bar, slide-in panel from the right. Replaces
 * the old always-visible tab strip below the bar — the strip cost 36px of every
 * viewport it appeared on and had nowhere to put the title switcher.
 *
 * The panel stays mounted and toggles `invisible` rather than unmounting, so
 * the transform transition plays on the way out as well as the way in.
 * `invisible` (visibility: hidden) also takes the closed panel out of the
 * accessibility tree, so no `aria-hidden` bookkeeping is needed.
 *
 * The overlay is PORTALLED to `document.body`, and has to be: the bar it lives
 * in carries `backdrop-blur-sm`, and `backdrop-filter` makes an element a
 * containing block for `position: fixed` descendants. Rendered in place, the
 * `fixed inset-0` overlay resolves against the 64px-tall bar instead of the
 * viewport — measured 390x66 at x=-104, i.e. a sliver of panel with no scrim.
 */
export function NavDrawer({
  titles,
  defaultSlug,
  members,
}: {
  titles: GameTitle[]
  /** The no-`?title=` title, chosen server-side by the shared title policy. */
  defaultSlug: string | null
  /** Every team member with a player page (the same list as the Roster menu). */
  members: RosterMenuMember[]
}) {
  const [open, setOpen] = useState(false)
  // The Roster row's member list folds out under it. Starts folded.
  const [rosterOpen, setRosterOpen] = useState(false)
  const rosterListId = useId()
  const groups = groupRosterMenu(members)
  // Portals need a DOM; there is none during SSR. The drawer starts closed, so
  // deferring the overlay to after mount costs nothing visible.
  const [mounted, setMounted] = useState(false)
  const pathname = usePathname()
  const title = useSearchParams().get('title')

  const burgerRef = useRef<HTMLButtonElement>(null)
  const closeRef = useRef<HTMLButtonElement>(null)
  const panelRef = useRef<HTMLDivElement>(null)
  // Gates the focus-return effect: without it, the initial `open === false`
  // render would pull focus to the burger on every page load.
  const everOpened = useRef(false)

  useEffect(() => {
    setMounted(true)
  }, [])

  // Safety net for navigation the link handlers below don't see (browser
  // back/forward). Clicking a link closes the drawer itself, so it does not
  // hang around waiting for the new route to resolve.
  useEffect(() => {
    setOpen(false)
  }, [pathname])

  useEffect(() => {
    if (!open) return
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setOpen(false)
        return
      }
      // Focus trap: while the dialog is open, Tab/Shift+Tab must cycle only
      // through ITS OWN focusable controls — never out into the header,
      // main content, or (once it exists) the footer behind the scrim. The
      // panel stays mounted in the DOM (see the class comment above), so
      // without this, a sighted-but-keyboard user could Tab straight past
      // the scrim into whatever page is behind it while the drawer still
      // looks open.
      if (event.key !== 'Tab') return
      const panel = panelRef.current
      if (!panel) return
      const focusable = [
        ...panel.querySelectorAll<HTMLElement>(
          'a[href], button:not([disabled]), [tabindex]:not([tabindex="-1"])',
        ),
      ]
      const first = focusable[0]
      const last = focusable[focusable.length - 1]
      if (!first || !last) return
      const active = document.activeElement
      const activeIsInPanel = active instanceof Node && panel.contains(active)
      if (event.shiftKey) {
        if (!activeIsInPanel || active === first) {
          event.preventDefault()
          last.focus()
        }
      } else {
        if (!activeIsInPanel || active === last) {
          event.preventDefault()
          first.focus()
        }
      }
    }
    document.addEventListener('keydown', onKeyDown)
    const previousOverflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    return () => {
      document.removeEventListener('keydown', onKeyDown)
      document.body.style.overflow = previousOverflow
    }
  }, [open])

  useEffect(() => {
    if (open) {
      everOpened.current = true
      closeRef.current?.focus()
    } else if (everOpened.current) {
      burgerRef.current?.focus()
    }
  }, [open])

  const close = () => {
    setOpen(false)
  }

  const overlay = (
    <div
      className={`fixed inset-0 z-60 ${open ? 'pointer-events-auto' : 'invisible pointer-events-none'}`}
    >
      {/* Click-to-dismiss convenience only — Escape and the × button are the
          keyboard routes out, so the scrim stays out of the a11y tree. */}
      <div
        aria-hidden
        onClick={close}
        className={`absolute inset-0 bg-black/[0.62] transition-opacity duration-[250ms] motion-reduce:transition-none ${
          open ? 'opacity-100' : 'opacity-0'
        }`}
      />
      <div
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-label="Menu"
        className={`absolute inset-y-0 right-0 flex w-[min(84vw,320px)] flex-col border-l border-border bg-background px-5 py-[18px] transition-transform duration-300 ease-[cubic-bezier(0.22,0.61,0.36,1)] motion-reduce:transition-none ${
          open ? 'translate-x-0' : 'translate-x-full'
        }`}
      >
        <div className="flex h-10 items-center justify-between">
          <div className="flex items-center gap-2.5">
            <Image
              src="/images/bgm-logo.png"
              alt=""
              width={32}
              height={32}
              className="h-8 w-8 object-contain"
            />
            <span className="font-condensed text-[15px] font-black uppercase leading-none tracking-[0.15em] text-fg-1">
              Boogeymen
            </span>
          </div>
          <button
            ref={closeRef}
            type="button"
            aria-label="Close menu"
            onClick={close}
            className="grid h-11 w-11 place-items-center text-2xl leading-none text-fg-3 transition-colors hover:text-fg-1"
          >
            &times;
          </button>
        </div>

        <nav
          aria-label="Main"
          className="mt-7 flex min-h-0 flex-col gap-0.5 overflow-y-auto overscroll-contain"
        >
          {NAV_LINKS.map(({ href, label }, index) => {
            const active = isActive(pathname, href)
            const link = (
              <Link
                prefetch
                key={href}
                href={buildHref(href, title)}
                onClick={close}
                aria-current={active ? 'page' : undefined}
                className={[
                  'flex items-center gap-3.5 border-l-[3px] px-3 py-3.5 transition-colors',
                  'font-condensed text-[22px] font-extrabold uppercase tracking-[0.1em]',
                  href === '/roster' && members.length > 0 ? 'min-w-0 flex-1' : '',
                  active
                    ? 'border-accent text-fg-1'
                    : 'border-transparent text-fg-3 hover:text-fg-1',
                ].join(' ')}
              >
                {/* Decorative index — the prototype's numbered stack. */}
                <span
                  aria-hidden
                  className="font-condensed text-[12px] font-extrabold tracking-normal text-fg-5"
                >
                  {String(index + 1).padStart(2, '0')}
                </span>
                {label}
                <NavPendingCue />
              </Link>
            )
            if (href !== '/roster' || members.length === 0) return link
            return (
              <div key={href}>
                <div className="flex items-stretch">
                  {link}
                  <button
                    type="button"
                    aria-expanded={rosterOpen}
                    aria-controls={rosterListId}
                    aria-label="Team members"
                    onClick={() => {
                      setRosterOpen((value) => !value)
                    }}
                    className="group grid h-auto w-11 shrink-0 place-items-center text-fg-3 transition-colors hover:text-fg-1"
                  >
                    <NavMenuChevron />
                  </button>
                </div>
                <div id={rosterListId} hidden={!rosterOpen} className="pb-2 pl-3">
                  <Link
                    prefetch
                    href={buildHref(AI_ROSTER_HREF, title)}
                    onClick={close}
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
                        <p className={`${NAV_MENU_HEADING} px-3`}>{heading}</p>
                        {list.map((m) => {
                          const memberHref = playerPath(m)
                          const current = pathname === memberHref
                          return (
                            <Link
                              prefetch
                              key={m.id}
                              href={buildHref(memberHref, title)}
                              onClick={close}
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
                </div>
              </div>
            )
          })}
        </nav>

        {/* Prototype's drawer CTA box (13px padding, 14px/800, 0.15em): LOG IN or YOUR ACCOUNT. */}
        <div className="mt-auto flex shrink-0 flex-col gap-3.5 pt-4">
          <NavAccount variant="drawer" onNavigate={() => setOpen(false)} />
          <GameTitleSwitcher titles={titles} defaultSlug={defaultSlug} />
        </div>
      </div>
    </div>
  )

  return (
    <>
      <button
        ref={burgerRef}
        type="button"
        aria-label="Menu"
        aria-expanded={open}
        onClick={() => {
          setOpen(true)
        }}
        className="grid h-11 w-11 place-items-center nav:hidden"
      >
        <span aria-hidden className="flex w-[22px] flex-col gap-[5px]">
          <span className="h-0.5 rounded-xs bg-fg-1" />
          <span className="h-0.5 rounded-xs bg-fg-1" />
          <span className="h-0.5 rounded-xs bg-fg-1" />
        </span>
      </button>
      {mounted ? createPortal(overlay, document.body) : null}
    </>
  )
}

/**
 * Suspense fallback: the burger's box only. `GameTitleSwitcher` and the link
 * hrefs both read search params, so the whole drawer suspends — but the bar
 * must not shift when it lands.
 */
export function NavDrawerFallback() {
  return <div aria-hidden className="h-11 w-11 nav:hidden" />
}
