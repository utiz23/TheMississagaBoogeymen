// Server only: reads a reporter's portrait file for the avatar route.

import { readFile } from 'node:fs/promises'
import path from 'node:path'
import type { ReporterId } from '@eanhl/db/news'
import { PORTRAIT_DIR, portraitFile } from './portraits.ts'

const PNG_SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])

/** True when the bytes start as a PNG file. */
export function isPng(bytes: Uint8Array): boolean {
  return bytes.length > PNG_SIGNATURE.length && PNG_SIGNATURE.equals(bytes.subarray(0, 8))
}

/**
 * The portrait PNG of a reporter. Null when the reporter has no portrait, or
 * when the file is missing or is not a PNG: the caller then draws the initials.
 *
 * `publicDir` is the site's `public/` folder. The web server (`next start`,
 * `next dev`) runs in `apps/web`, so the default is `<cwd>/public`.
 */
export async function readPortraitPng(
  reporter: ReporterId,
  publicDir: string = path.join(process.cwd(), 'public'),
): Promise<Buffer | null> {
  const file = portraitFile(reporter)
  if (file === null) return null
  try {
    const bytes = await readFile(path.join(publicDir, PORTRAIT_DIR, file))
    return isPng(bytes) ? bytes : null
  } catch {
    return null
  }
}
