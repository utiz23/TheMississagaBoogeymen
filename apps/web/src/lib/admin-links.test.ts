import test from 'node:test'
import assert from 'node:assert/strict'
import { existsSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { ADMIN_LINKS, ADMIN_LINK_GROUPS } from './admin-links.ts'

const APP = fileURLToPath(new URL('../app/', import.meta.url))

void test('every admin link is a page under /admin that exists', () => {
  for (const l of ADMIN_LINKS) {
    assert.match(l.href, /^\/admin\/[a-z-]+(\/[a-z-]+)*$/, l.href)
    assert.ok(existsSync(`${APP}${l.href.slice(1)}/page.tsx`), `${l.href} has a page`)
  }
})

void test('links are unique and each has a label and a one-line note', () => {
  assert.equal(new Set(ADMIN_LINKS.map((l) => l.href)).size, ADMIN_LINKS.length)
  for (const l of ADMIN_LINKS) {
    assert.ok(l.label.length > 0 && l.note.length > 0 && !l.note.includes('\n'), l.href)
  }
})

void test('the groups are the ones the operator chose, in order', () => {
  assert.deepEqual(
    ADMIN_LINK_GROUPS.map((g) => [g.title, g.links.map((l) => l.label)]),
    [
      ['Bots and news', ['News desk', 'Press Box', 'Memory']],
      ['Contracts and front office', ['Contracts', 'Front office']],
      ['Players and cards', ['Member accounts', 'Mythic cards', 'Trophy case']],
      ['Site', ['Game titles', 'Roster pins and Discord pings']],
    ],
  )
})
