'use client'

import { usePathname } from 'next/navigation'
import { useEffect, useId, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import {
  createMenuController,
  isMenuArrowKey,
  nextMenuIndex,
  type MenuController,
  type MenuMode,
} from './nav-menu-logic'

/** The menu that is open now. A menu opening closes it, so only one shows. */
let openMenu: MenuController | null = null

/** What can take focus in a panel: its links and buttons, in page order. */
const ITEM_SELECTOR = 'a[href], button:not([disabled])'

/**
 * A drop-down for the desktop bar: a button that shows or hides a panel of
 * links under it. Disclosure pattern (button + `aria-expanded`), not an ARIA
 * `menu` — the items are ordinary links and buttons.
 *
 * Open and close rules live in nav-menu-logic.ts (tested there). In short:
 *  - Mouse: resting on the box for 100 ms opens it; leaving closes it after
 *    250 ms, and coming back in that time cancels the close. A click on the
 *    ▾ keeps it open after the mouse leaves; a second click closes it.
 *  - Touch: tap the ▾ to open, tap it again or tap outside to close.
 *  - Keyboard: Enter or Space on the ▾, or ArrowDown / ArrowUp, opens it.
 *    Arrow keys, Home and End move between the rows. Escape closes it and
 *    puts focus back on the ▾. Tab moves on in page order, and Tab out of the
 *    box closes it.
 *  - Also closes on a click outside, when a link in it is chosen, on any
 *    route change, and when another menu opens.
 *
 * `lead` renders before the button inside the same box — the nav's Stats and
 * Roster pills put their page link there, so the label still navigates in one
 * click and only the ▾ opens the panel. Reads only the pathname, not search
 * params, so it needs no Suspense boundary of its own.
 *
 * The panel is `absolute`, so the bar's `backdrop-blur-sm` — which captures
 * `position: fixed` descendants (see nav-drawer.tsx) — does not affect it. Its
 * top padding is transparent and part of the box, so the mouse can cross from
 * pill to panel without leaving the menu. A long panel scrolls inside itself.
 * Closed, the panel is `hidden`, so its links are not prefetched until the
 * first time it opens.
 */
export function NavMenu({
  className,
  align = 'right',
  openOnHover = false,
  lead,
  buttonClassName,
  buttonLabel,
  buttonTitle,
  button,
  children,
}: {
  /** The wrapper's classes — e.g. `hidden nav:block` for a desktop-only menu. */
  className?: string
  /** Which edge of the box the panel lines up with. */
  align?: 'left' | 'right'
  openOnHover?: boolean
  lead?: ReactNode
  buttonClassName: string
  /** Accessible name, when the button's content is a picture or a glyph. */
  buttonLabel?: string
  buttonTitle?: string
  button: ReactNode
  children: ReactNode
}) {
  const [mode, setMode] = useState<MenuMode>('closed')
  const [menu] = useState(() => createMenuController({ onChange: setMode }))
  const open = mode !== 'closed'
  const rootRef = useRef<HTMLDivElement>(null)
  const buttonRef = useRef<HTMLButtonElement>(null)
  const panelRef = useRef<HTMLDivElement>(null)
  const boxRef = useRef<HTMLDivElement>(null)
  // Where focus goes once an arrow key has opened the panel.
  const focusAfterOpen = useRef<'first' | 'last' | null>(null)
  const panelId = useId()
  const pathname = usePathname()

  const items = () =>
    panelRef.current ? [...panelRef.current.querySelectorAll<HTMLElement>(ITEM_SELECTOR)] : []

  useEffect(() => {
    menu.close()
  }, [menu, pathname])

  useEffect(
    () => () => {
      menu.dispose()
    },
    [menu],
  )

  // One menu open at a time: opening this one closes the one that was open.
  useEffect(() => {
    if (!open) {
      if (openMenu === menu) openMenu = null
      return
    }
    if (openMenu && openMenu !== menu) openMenu.close()
    openMenu = menu
    return () => {
      if (openMenu === menu) openMenu = null
    }
  }, [open, menu])

  // A short fade and slide on the way in (not with reduced motion). Runs
  // before paint, so the panel never shows one frame at full strength.
  useLayoutEffect(() => {
    if (!open) return
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return
    boxRef.current?.animate(
      [
        { opacity: 0, transform: 'translateY(-4px)' },
        { opacity: 1, transform: 'translateY(0)' },
      ],
      { duration: 120, easing: 'ease-out' },
    )
  }, [open])

  useEffect(() => {
    if (!open || focusAfterOpen.current === null) return
    const rows = items()
    rows[focusAfterOpen.current === 'first' ? 0 : rows.length - 1]?.focus()
    focusAfterOpen.current = null
  }, [open])

  useEffect(() => {
    if (!open) return
    const onPointerDown = (event: PointerEvent) => {
      if (event.target instanceof Node && rootRef.current?.contains(event.target)) return
      menu.close()
    }
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return
      menu.close()
      buttonRef.current?.focus()
    }
    document.addEventListener('pointerdown', onPointerDown)
    document.addEventListener('keydown', onKeyDown)
    return () => {
      document.removeEventListener('pointerdown', onPointerDown)
      document.removeEventListener('keydown', onKeyDown)
    }
  }, [open, menu])

  return (
    <div
      ref={rootRef}
      className={`relative ${className ?? ''}`}
      onPointerEnter={(event) => {
        if (openOnHover && event.pointerType === 'mouse') menu.pointerEnter()
      }}
      onPointerLeave={(event) => {
        if (openOnHover && event.pointerType === 'mouse') menu.pointerLeave()
      }}
      onKeyDown={(event) => {
        if (!isMenuArrowKey(event.key)) return
        const target = event.target
        const onButton = target === buttonRef.current
        const inPanel = target instanceof Node && !!panelRef.current?.contains(target)
        if (!onButton && !inPanel) return
        if (!open) {
          // Only the vertical arrows open it (Home and End keep their meaning).
          if (!onButton || (event.key !== 'ArrowDown' && event.key !== 'ArrowUp')) return
          event.preventDefault()
          focusAfterOpen.current = event.key === 'ArrowUp' ? 'last' : 'first'
          menu.openPinned()
          return
        }
        event.preventDefault()
        // Keyboard use means the user wants it to stay, whatever the mouse does.
        if (mode === 'hover') menu.openPinned()
        const rows = items()
        const next = nextMenuIndex(
          rows.findIndex((row) => row === document.activeElement),
          rows.length,
          event.key,
        )
        rows[next]?.focus()
      }}
      onBlur={(event) => {
        // Only a focus move to somewhere else on the page closes it. A null
        // `relatedTarget` is a click on a non-focusable spot, which the
        // pointerdown handler above already judges (inside: stay open).
        const next = event.relatedTarget
        if (next instanceof Node && !event.currentTarget.contains(next)) menu.close()
      }}
    >
      {lead}
      <button
        ref={buttonRef}
        type="button"
        aria-expanded={open}
        aria-controls={panelId}
        aria-label={buttonLabel}
        title={buttonTitle}
        onClick={() => {
          menu.toggle()
        }}
        className={`group ${buttonClassName}`}
      >
        {button}
      </button>
      <div
        ref={panelRef}
        id={panelId}
        hidden={!open}
        onClick={(event) => {
          if (event.target instanceof Element && event.target.closest('a')) menu.close()
        }}
        className={`absolute top-full z-10 pt-2.5 ${align === 'left' ? 'left-0' : 'right-0'}`}
      >
        <div
          ref={boxRef}
          className="max-h-[70dvh] min-w-[220px] overflow-y-auto overscroll-contain rounded-xs border border-border bg-background py-1.5 shadow-[0_14px_36px_rgba(0,0,0,0.6)]"
        >
          {children}
        </div>
      </div>
    </div>
  )
}

/** One row in a `NavMenu` panel. The drawer's active marker: a 3px accent rule. */
export function navMenuItemClass(active: boolean): string {
  return [
    'flex min-h-11 w-full items-center gap-2 border-l-[3px] px-4 py-2 text-left transition-colors',
    'font-condensed text-[13px] font-bold uppercase tracking-[0.15em]',
    active
      ? 'border-accent bg-surface-raised text-fg-1'
      : 'border-transparent text-fg-3 hover:bg-surface-raised hover:text-fg-1',
  ].join(' ')
}

/** A small grey heading above a group of `NavMenu` rows. */
export const NAV_MENU_HEADING =
  'px-4 pb-2 pt-1.5 font-condensed text-[11px] font-bold uppercase tracking-[0.2em] text-fg-5'

/** The ▾ on a `NavMenu` button. It turns over while the menu is open. */
export function NavMenuChevron() {
  return (
    <svg
      aria-hidden
      viewBox="0 0 10 6"
      className="h-[6px] w-[10px] shrink-0 fill-current transition-transform duration-150 group-aria-expanded:rotate-180 motion-reduce:transition-none"
    >
      <path d="M0 0h10L5 6z" />
    </svg>
  )
}
