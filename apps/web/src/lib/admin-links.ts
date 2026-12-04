/**
 * The admin tools, in groups, each with a one-line description. One list for every place that
 * links to the admin pages: the hub at /admin shows it, and the nav account menu can reuse it.
 * Pure data, no imports. Every `href` is a page under app/admin (a test checks that).
 */

export interface AdminLink {
  href: string
  label: string
  /** One line: what the page is for. */
  note: string
}

export interface AdminLinkGroup {
  id: string
  title: string
  links: readonly AdminLink[]
}

export const ADMIN_LINK_GROUPS: readonly AdminLinkGroup[] = [
  {
    id: 'bots',
    title: 'Bots and news',
    links: [
      {
        href: '/admin/news',
        label: 'News desk',
        note: 'On/off, spending, delete items, press levels.',
      },
      {
        href: '/admin/press-box',
        label: 'Press Box',
        note: 'State of the press game: heat, relationships, change log.',
      },
      {
        href: '/admin/press-box/memory',
        label: 'Memory',
        note: 'What the bots remember. Confirm or reject player claims.',
      },
    ],
  },
  {
    id: 'contracts',
    title: 'Contracts and front office',
    links: [
      {
        href: '/admin/contracts',
        label: 'Contracts',
        note: 'Approve or change the pretend player deals.',
      },
      {
        href: '/admin/front-office',
        label: 'Front office',
        note: 'Switches, spend, freeze, undo, do not sign.',
      },
    ],
  },
  {
    id: 'players',
    title: 'Players and cards',
    links: [
      {
        href: '/admin/accounts',
        label: 'Member accounts',
        note: 'Invite teammates, disable accounts.',
      },
      {
        href: '/admin/cards',
        label: 'Mythic cards',
        note: 'Award or clear Tier 6 mythic themes.',
      },
      {
        href: '/admin/awards',
        label: 'Trophy case',
        note: 'Club-vote trophies and championship banners.',
      },
    ],
  },
  {
    id: 'site',
    title: 'Site',
    links: [
      {
        href: '/admin/titles',
        label: 'Game titles',
        note: 'Collection, default and order (view only).',
      },
      {
        href: '/admin/players',
        label: 'Roster pins and Discord pings',
        note: 'Pin players to the roster, set Discord IDs for card pings.',
      },
    ],
  },
]

/** The same links as one flat list, in group order. */
export const ADMIN_LINKS: readonly AdminLink[] = ADMIN_LINK_GROUPS.flatMap((g) => g.links)
