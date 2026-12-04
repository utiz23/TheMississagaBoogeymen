import { ADMIN_LINK_GROUPS } from '../../lib/admin-links.ts'

/**
 * The rows of the account menu (nav-account.tsx), as plain data so the rules
 * can be tested with no React.
 *
 * The admin rows: the hub first, then every page of the hub's groups
 * (`lib/admin-links.ts`, the one list), flattened in hub order. Flat (no group
 * labels) because a dropdown row is 44px tall and four labels would add four
 * more rows to a menu that already scrolls.
 */
export interface AccountMenuLink {
  href: string
  label: string
}

export const ADMIN_LINKS: readonly AccountMenuLink[] = [
  { href: '/admin', label: 'Admin tools' },
  // One list of admin pages for the hub and the menu: the hub's groups, flattened, in hub order.
  ...ADMIN_LINK_GROUPS.flatMap((g) => g.links.map(({ href, label }) => ({ href, label }))),
]

/** The two rows every signed-in member sees, above the admin rows. */
export function memberLinks(playerPath: string): AccountMenuLink[] {
  return [
    { href: '/account', label: 'Your account' },
    { href: playerPath, label: 'Your player card' },
  ]
}

/** The admin rows for a role. Empty for anyone who is not an admin. */
export function adminLinksFor(role: 'user' | 'admin'): readonly AccountMenuLink[] {
  return role === 'admin' ? ADMIN_LINKS : []
}

/** Same rule as `isActive` in nav-links.tsx, kept here so tests need no React. */
function matches(pathname: string, href: string): boolean {
  return pathname === href || pathname.startsWith(href + '/')
}

/**
 * The one row that lights up: the longest link href that matches the path.
 * `/admin/press-box/memory` lights Memory (not Press Box, not Admin tools);
 * `/admin/press-box/players` lights Press Box; `/admin` lights Admin tools.
 * Returns null when no row matches.
 */
export function activeHref(pathname: string, hrefs: readonly string[]): string | null {
  let best: string | null = null
  for (const href of hrefs) {
    if (matches(pathname, href) && (best === null || href.length > best.length)) best = href
  }
  return best
}
