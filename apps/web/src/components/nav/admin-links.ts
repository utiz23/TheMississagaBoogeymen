/**
 * The rows of the account menu (nav-account.tsx), as plain data so the rules
 * can be tested with no React.
 *
 * The admin rows are a flat list, in the order the operator chose: the hub
 * first, then the front office and contracts, the Press Box, the news desk,
 * then members, cards, trophies and titles. A flat list (not the hub's
 * groups) because a dropdown row is 44px tall and group labels would add four
 * more rows to a menu that already scrolls.
 */
export interface AccountMenuLink {
  href: string
  label: string
}

export const ADMIN_LINKS: readonly AccountMenuLink[] = [
  { href: '/admin', label: 'Admin tools' },
  { href: '/admin/front-office', label: 'Front office' },
  { href: '/admin/contracts', label: 'Contracts' },
  { href: '/admin/press-box', label: 'Press Box' },
  { href: '/admin/press-box/memory', label: 'Memory' },
  { href: '/admin/news', label: 'News desk' },
  { href: '/admin/accounts', label: 'Member accounts' },
  { href: '/admin/cards', label: 'Mythic cards' },
  { href: '/admin/awards', label: 'Trophy case' },
  { href: '/admin/titles', label: 'Game titles' },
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
