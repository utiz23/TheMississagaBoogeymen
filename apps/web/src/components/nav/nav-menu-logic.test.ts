/**
 * Open/close rules of the top-menu drop-downs (nav-menu-logic.ts), run with a
 * fake clock.
 *
 * Run: node --test apps/web/src/components/nav/nav-menu-logic.test.ts
 */

import test from 'node:test'
import assert from 'node:assert/strict'
import {
  HOVER_CLOSE_MS,
  HOVER_OPEN_MS,
  createMenuController,
  nextMenuIndex,
  type MenuMode,
  type MenuTimers,
} from './nav-menu-logic.ts'

function setup() {
  let now = 0
  let nextId = 1
  const pending = new Map<number, { at: number; fn: () => void }>()
  const timers: MenuTimers = {
    set: (fn, ms) => {
      const id = nextId++
      pending.set(id, { at: now + ms, fn })
      return id
    },
    clear: (handle) => {
      pending.delete(handle as number)
    },
  }
  const tick = (ms: number) => {
    const end = now + ms
    for (;;) {
      const due = [...pending.entries()]
        .filter(([, t]) => t.at <= end)
        .sort((a, b) => a[1].at - b[1].at)[0]
      if (!due) break
      pending.delete(due[0])
      now = due[1].at
      due[1].fn()
    }
    now = end
  }
  const changes: MenuMode[] = []
  const menu = createMenuController({ onChange: (m) => changes.push(m), timers })
  return { menu, tick, changes, pendingCount: () => pending.size }
}

void test('rest on the menu: it opens after the open delay, not before', () => {
  const { menu, tick } = setup()
  menu.pointerEnter()
  tick(HOVER_OPEN_MS - 1)
  assert.equal(menu.mode, 'closed')
  tick(1)
  assert.equal(menu.mode, 'hover')
})

void test('a mouse that only crosses the menu does not open it', () => {
  const { menu, tick, changes } = setup()
  menu.pointerEnter()
  tick(HOVER_OPEN_MS - 30)
  menu.pointerLeave()
  tick(1000)
  assert.equal(menu.mode, 'closed')
  assert.deepEqual(changes, [])
})

void test('leaving closes after the grace delay; coming back in time cancels it (no flicker)', () => {
  const { menu, tick, changes } = setup()
  menu.pointerEnter()
  tick(HOVER_OPEN_MS)
  menu.pointerLeave()
  tick(HOVER_CLOSE_MS - 1)
  assert.equal(menu.mode, 'hover')
  menu.pointerEnter() // e.g. pill to panel, or a small slip back
  tick(5000)
  assert.equal(menu.mode, 'hover')
  menu.pointerLeave()
  tick(HOVER_CLOSE_MS)
  assert.equal(menu.mode, 'closed')
  assert.deepEqual(changes, ['hover', 'closed'])
})

void test('an enter while open starts no second open timer', () => {
  const { menu, tick, pendingCount } = setup()
  menu.pointerEnter()
  tick(HOVER_OPEN_MS)
  menu.pointerEnter()
  assert.equal(pendingCount(), 0)
})

void test('click on the arrow of a closed menu pins it open; the mouse leaving does not close it', () => {
  const { menu, tick } = setup()
  menu.toggle()
  assert.equal(menu.mode, 'pinned')
  menu.pointerLeave()
  tick(5000)
  assert.equal(menu.mode, 'pinned')
  menu.toggle()
  assert.equal(menu.mode, 'closed')
})

void test('click on the arrow while the menu is open from hover pins it', () => {
  const { menu, tick } = setup()
  menu.pointerEnter()
  tick(HOVER_OPEN_MS)
  menu.toggle()
  assert.equal(menu.mode, 'pinned')
  menu.pointerLeave()
  tick(5000)
  assert.equal(menu.mode, 'pinned')
})

void test('a click right after pointer enter (before the delay) opens it once and cancels the hover timer', () => {
  const { menu, tick, changes } = setup()
  menu.pointerEnter()
  menu.toggle()
  tick(1000)
  assert.equal(menu.mode, 'pinned')
  assert.deepEqual(changes, ['pinned'])
})

void test('touch and keyboard never use hover: openPinned stays until close', () => {
  const { menu, tick } = setup()
  menu.openPinned()
  menu.pointerLeave()
  tick(5000)
  assert.equal(menu.mode, 'pinned')
  menu.close()
  assert.equal(menu.mode, 'closed')
})

void test('close cancels pending timers; dispose too', () => {
  const a = setup()
  a.menu.pointerEnter()
  a.menu.close()
  a.tick(1000)
  assert.equal(a.menu.mode, 'closed')
  assert.equal(a.pendingCount(), 0)

  const b = setup()
  b.menu.pointerEnter()
  b.tick(HOVER_OPEN_MS)
  b.menu.pointerLeave()
  b.menu.dispose()
  b.tick(1000)
  assert.equal(b.menu.mode, 'hover')
  assert.equal(b.pendingCount(), 0)
})

void test('arrow keys move through the rows and wrap', () => {
  assert.equal(nextMenuIndex(-1, 5, 'ArrowDown'), 0)
  assert.equal(nextMenuIndex(0, 5, 'ArrowDown'), 1)
  assert.equal(nextMenuIndex(4, 5, 'ArrowDown'), 0)
  assert.equal(nextMenuIndex(-1, 5, 'ArrowUp'), 4)
  assert.equal(nextMenuIndex(0, 5, 'ArrowUp'), 4)
  assert.equal(nextMenuIndex(3, 5, 'ArrowUp'), 2)
  assert.equal(nextMenuIndex(2, 5, 'Home'), 0)
  assert.equal(nextMenuIndex(2, 5, 'End'), 4)
  assert.equal(nextMenuIndex(-1, 0, 'ArrowDown'), -1)
})
