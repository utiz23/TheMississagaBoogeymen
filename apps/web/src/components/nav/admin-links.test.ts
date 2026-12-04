/**
 * The account menu's rows and active rule (admin-links.ts).
 *
 * Run: node --test apps/web/src/components/nav/admin-links.test.ts
 */

import test from 'node:test'
import assert from 'node:assert/strict'
import { ADMIN_LINKS, activeHref, adminLinksFor, memberLinks } from './admin-links.ts'

const allHrefs = (role: 'user' | 'admin') =>
  [...memberLinks('/roster/2'), ...adminLinksFor(role)].map((l) => l.href)

void test('a non-admin session has no /admin href', () => {
  const hrefs = allHrefs('user')
  assert.deepEqual(hrefs, ['/account', '/roster/2'])
  assert.equal(
    hrefs.some((h) => h.startsWith('/admin')),
    false,
  )
})

void test('an admin session lists every admin page once, in the hub's order (one shared list)', () => {
  assert.deepEqual(
    adminLinksFor('admin').map((l) => l.label),
    [
      'Admin tools',
      'News desk',
      'Press Box',
      'Memory',
      'Contracts',
      'Front office',
      'Member accounts',
      'Mythic cards',
      'Trophy case',
      'Game titles',
      'Roster pins and Discord pings',
    ],
  )
  const hrefs = ADMIN_LINKS.map((l) => l.href)
  assert.equal(new Set(hrefs).size, hrefs.length)
  assert.ok(hrefs.every((h) => h === '/admin' || h.startsWith('/admin/')))
})

void test('only the current page lights up (longest prefix)', () => {
  const hrefs = allHrefs('admin')
  assert.equal(activeHref('/admin', hrefs), '/admin')
  assert.equal(activeHref('/admin/press-box', hrefs), '/admin/press-box')
  assert.equal(activeHref('/admin/press-box/memory', hrefs), '/admin/press-box/memory')
  assert.equal(activeHref('/admin/press-box/players/3', hrefs), '/admin/press-box')
  assert.equal(activeHref('/admin/news/12', hrefs), '/admin/news')
  assert.equal(activeHref('/admin/front-office', hrefs), '/admin/front-office')
  assert.equal(activeHref('/account', hrefs), '/account')
  assert.equal(activeHref('/roster/2', hrefs), '/roster/2')
})

void test('a path that is only a string prefix does not light a row', () => {
  const hrefs = allHrefs('admin')
  assert.equal(activeHref('/admin/newsroom', hrefs), '/admin')
  assert.equal(activeHref('/stats', hrefs), null)
})
