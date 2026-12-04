/**
 * Reporter portraits: the map, the committed files and the file reader.
 *
 * Run: node --test apps/web/src/lib/news/portraits.test.ts
 */

import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync, readdirSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import path from 'node:path'
import { REPORTER_IDS } from '@eanhl/db/news'
import { PORTRAIT_DIR, PORTRAIT_SIZE, portraitFile, portraitSrc } from './portraits.ts'
import { isPng, readPortraitPng } from './portrait-file.ts'

const PUBLIC_DIR = fileURLToPath(new URL('../../../public', import.meta.url))
const DIR = path.join(PUBLIC_DIR, PORTRAIT_DIR)
/** One file stays small: a full-size original (about 3.5 MB) must never be committed. */
const MAX_FILE_BYTES = 80_000

/** The reporters with a portrait, each with its file name. */
const withPortrait = REPORTER_IDS.flatMap((id) => {
  const file = portraitFile(id)
  return file === null ? [] : [{ id, file }]
})

void test('the 8 active reporters have a portrait; June Halberd (retired) has none', () => {
  assert.equal(withPortrait.length, 8)
  assert.deepEqual(
    REPORTER_IDS.filter((id) => portraitFile(id) === null),
    ['halberd'],
  )
  assert.equal(portraitSrc('halberd'), null)
})

void test('portraitSrc: a URL path below /assets/news/reporters', () => {
  assert.equal(portraitSrc('pettibone'), '/assets/news/reporters/pettibone-256.png')
  assert.equal(portraitSrc('bergstrom'), '/assets/news/reporters/bergstrom-256.png')
  for (const { id } of withPortrait) {
    assert.match(portraitSrc(id) ?? '', /^\/assets\/news\/reporters\/[a-z0-9-]+\.png$/, id)
  }
})

void test('each portrait file is a 256x256 PNG and is small', () => {
  let total = 0
  for (const { id, file } of withPortrait) {
    const bytes = readFileSync(path.join(DIR, file))
    assert.ok(isPng(bytes), id)
    // PNG: the IHDR chunk follows the 8-byte signature; width at byte 16, height at byte 20.
    assert.equal(bytes.readUInt32BE(16), PORTRAIT_SIZE, `${id} width`)
    assert.equal(bytes.readUInt32BE(20), PORTRAIT_SIZE, `${id} height`)
    assert.ok(bytes.length <= MAX_FILE_BYTES, `${id} is ${String(bytes.length)} bytes`)
    total += bytes.length
  }
  assert.ok(total <= 8 * MAX_FILE_BYTES, String(total))
})

void test('the folder holds only the mapped files (no original, no stray copy)', () => {
  assert.deepEqual(readdirSync(DIR).sort(), withPortrait.map((p) => p.file).sort())
})

void test('readPortraitPng: the file bytes for a reporter with a portrait', async () => {
  const bytes = await readPortraitPng('pettibone', PUBLIC_DIR)
  assert.ok(bytes !== null)
  assert.deepEqual(bytes, readFileSync(path.join(DIR, 'pettibone-256.png')))
})

void test('readPortraitPng: null for Halberd, a missing folder and a file that is not a PNG', async () => {
  assert.equal(await readPortraitPng('halberd', PUBLIC_DIR), null)
  assert.equal(await readPortraitPng('pettibone', path.join(PUBLIC_DIR, 'no-such-folder')), null)
  assert.equal(isPng(Buffer.from('<html>not an image</html>')), false)
  assert.equal(isPng(Buffer.alloc(0)), false)
})
