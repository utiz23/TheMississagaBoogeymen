/**
 * The open/close rules of a `NavMenu`, with no React and no DOM, so they can
 * be tested with a fake clock.
 *
 * Three modes:
 *  - `closed`
 *  - `hover`  — open only because a mouse rests on the menu. Leaves when the
 *    mouse leaves (after a grace delay).
 *  - `pinned` — open because of a click, a tap or a key. Stays until a close
 *    (click again, Escape, outside tap, route change, another menu opening).
 *
 * A short open delay keeps a mouse that only crosses the bar from opening
 * menus. A longer close delay keeps a small slip off the menu from closing it.
 */

/** How long the mouse must rest on a menu before it opens. */
export const HOVER_OPEN_MS = 100
/** How long the mouse may be off a hover-opened menu before it closes. */
export const HOVER_CLOSE_MS = 250

export type MenuMode = 'closed' | 'hover' | 'pinned'

export interface MenuTimers {
  set: (fn: () => void, ms: number) => unknown
  clear: (handle: unknown) => void
}

const windowTimers: MenuTimers = {
  set: (fn, ms) => window.setTimeout(fn, ms),
  clear: (handle) => {
    window.clearTimeout(handle as number)
  },
}

export interface MenuController {
  readonly mode: MenuMode
  /** A mouse (not touch, not pen) entered the menu box or its panel. */
  pointerEnter: () => void
  /** The mouse left the menu box and its panel. */
  pointerLeave: () => void
  /** The ▾ button was activated by click, tap, Enter or Space. */
  toggle: () => void
  /** Open and keep open (keyboard arrows). */
  openPinned: () => void
  /** Close now. */
  close: () => void
  /** Cancel timers (unmount). */
  dispose: () => void
}

export function createMenuController({
  onChange,
  openMs = HOVER_OPEN_MS,
  closeMs = HOVER_CLOSE_MS,
  timers = windowTimers,
}: {
  onChange: (mode: MenuMode) => void
  openMs?: number
  closeMs?: number
  timers?: MenuTimers
}): MenuController {
  let mode: MenuMode = 'closed'
  let openTimer: unknown = null
  let closeTimer: unknown = null

  const clearOpen = () => {
    if (openTimer !== null) timers.clear(openTimer)
    openTimer = null
  }
  const clearClose = () => {
    if (closeTimer !== null) timers.clear(closeTimer)
    closeTimer = null
  }
  const clearAll = () => {
    clearOpen()
    clearClose()
  }
  const setMode = (next: MenuMode) => {
    if (next === mode) return
    mode = next
    onChange(next)
  }

  return {
    get mode() {
      return mode
    },
    pointerEnter() {
      clearClose()
      if (mode !== 'closed' || openTimer !== null) return
      openTimer = timers.set(() => {
        openTimer = null
        setMode('hover')
      }, openMs)
    },
    pointerLeave() {
      clearOpen()
      if (mode !== 'hover') return
      clearClose()
      closeTimer = timers.set(() => {
        closeTimer = null
        setMode('closed')
      }, closeMs)
    },
    toggle() {
      clearAll()
      // Click while open by hover pins it: the user chose it, so the mouse
      // leaving no longer closes it. A second click closes it.
      setMode(mode === 'closed' || mode === 'hover' ? 'pinned' : 'closed')
    },
    openPinned() {
      clearAll()
      setMode('pinned')
    },
    close() {
      clearAll()
      setMode('closed')
    },
    dispose: clearAll,
  }
}

export type MenuArrowKey = 'ArrowDown' | 'ArrowUp' | 'Home' | 'End'

export function isMenuArrowKey(key: string): key is MenuArrowKey {
  return key === 'ArrowDown' || key === 'ArrowUp' || key === 'Home' || key === 'End'
}

/**
 * Which row gets focus after an arrow key. `current` is the focused row's
 * index, or -1 when focus is on the button (or nowhere in the list). Arrows
 * wrap. Returns -1 for an empty list.
 */
export function nextMenuIndex(current: number, count: number, key: MenuArrowKey): number {
  if (count <= 0) return -1
  switch (key) {
    case 'Home':
      return 0
    case 'End':
      return count - 1
    case 'ArrowDown':
      return current < 0 ? 0 : (current + 1) % count
    case 'ArrowUp':
      return current < 0 ? count - 1 : (current - 1 + count) % count
  }
}
