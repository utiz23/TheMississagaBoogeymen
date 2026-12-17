/**
 * Every admin page checks the admin role itself (security review 2026-12-17, S3). The server
 * actions check it too, but a page that forgets `requireAdmin()` would show admin data to any
 * member (or to a visitor). This fails when a page under app/admin does not call it.
 */
import test from 'node:test'
import assert from 'node:assert/strict'
import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join, relative } from 'node:path'
import { fileURLToPath } from 'node:url'

const ADMIN_DIR = fileURLToPath(new URL('../app/admin', import.meta.url))

/** Source with comments removed, so a comment that mentions the call does not count. */
function stripComments(src: string): string {
  return src.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '')
}

/** True when the page awaits `requireAdmin()` as a statement of its own. */
export function callsRequireAdmin(src: string): boolean {
  return /^\s*(?:const\s+\w+\s*=\s*)?await\s+requireAdmin\(\)/m.test(stripComments(src))
}

function pageFiles(dir: string): string[] {
  const out: string[] = []
  for (const name of readdirSync(dir)) {
    const p = join(dir, name)
    if (statSync(p).isDirectory()) out.push(...pageFiles(p))
    else if (name === 'page.tsx') out.push(p)
  }
  return out
}

void test('the check itself: it passes a guarded page and fails the unguarded forms', () => {
  const guarded = `import { requireAdmin } from '@/lib/auth'\nexport default async function P() {\n  await requireAdmin()\n  return null\n}\n`
  assert.equal(callsRequireAdmin(guarded), true)
  assert.equal(
    callsRequireAdmin(guarded.replace('await requireAdmin()', 'const v = await requireAdmin()')),
    true,
  )
  // No call at all.
  assert.equal(callsRequireAdmin(`export default async function P() {\n  return null\n}\n`), false)
  // Imported but never called.
  assert.equal(
    callsRequireAdmin(`import { requireAdmin } from '@/lib/auth'\nexport default () => null\n`),
    false,
  )
  // Only mentioned in a comment.
  assert.equal(
    callsRequireAdmin(
      `// await requireAdmin()\n/* await requireAdmin() */\nexport default () => null\n`,
    ),
    false,
  )
  // A weaker check (requireUser) is not enough.
  assert.equal(
    callsRequireAdmin(`export default async function P() {\n  await requireUser()\n}\n`),
    false,
  )
})

void test('every page under app/admin calls requireAdmin()', () => {
  const pages = pageFiles(ADMIN_DIR)
  assert.ok(pages.length >= 19, `found only ${String(pages.length)} admin pages`)
  const missing = pages
    .filter((f) => !callsRequireAdmin(readFileSync(f, 'utf8')))
    .map((f) => relative(ADMIN_DIR, f))
  assert.deepEqual(missing, [], `admin pages without requireAdmin(): ${missing.join(', ')}`)
})
