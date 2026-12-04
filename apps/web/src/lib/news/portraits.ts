// The reporters' portraits: which reporter has one, and where the file is.
//
// The files are 256x256 PNG copies in `public/assets/news/reporters/`. The
// originals (1254 px, about 3.5 MB each) stay out of the repo. A retired
// reporter has no portrait and keeps the initials badge.
//
// This module has no file access, so a client component can import it.
// `portrait-file.ts` reads the bytes on the server.

import type { ReporterId } from '@eanhl/db/news'

/** Width and height of a portrait file, in pixels. */
export const PORTRAIT_SIZE = 256

/** The folder below `public/`, and the same path in the URL. */
export const PORTRAIT_DIR = 'assets/news/reporters'

/**
 * The reporters who have a portrait. June Halberd (retired) is not in the
 * list, so her old posts look as they did.
 *
 * To replace a portrait, give the new file a new name (for example
 * `barlow-256-v2.png`) and change the name here: browsers keep an optimized
 * image for 7 days by its URL (`next.config.ts`, `minimumCacheTTL`).
 */
const PORTRAIT_FILES: Partial<Record<ReporterId, string>> = {
  barlow: 'barlow-256.png',
  voss: 'voss-256.png',
  mercer: 'mercer-256.png',
  vale: 'vale-256.png',
  quill: 'quill-256.png',
  rink: 'rink-256.png',
  pettibone: 'pettibone-256.png',
  bergstrom: 'bergstrom-256.png',
}

/** The portrait's file name, or null when the reporter has none. */
export function portraitFile(reporter: ReporterId): string | null {
  return PORTRAIT_FILES[reporter] ?? null
}

/** The portrait's URL path on the site, or null when the reporter has none. */
export function portraitSrc(reporter: ReporterId): string | null {
  const file = portraitFile(reporter)
  return file === null ? null : `/${PORTRAIT_DIR}/${file}`
}
