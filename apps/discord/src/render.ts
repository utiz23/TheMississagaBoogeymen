import { chromium } from 'playwright'
import { INTERNAL_TOKEN_HEADER } from './web-client.ts'

/**
 * Screenshot one element of an internal page (`selector` on `path`). Reduced
 * motion + disabled animations ⇒ each card's still variant. A fresh browser
 * per render, always closed; a hard timeout kills it if anything hangs.
 */
export async function renderElement(opts: {
  webBaseUrl: string
  token: string
  path: string
  selector: string
  timeoutMs: number
  /** A fixed element can't scroll, so a tall page needs a tall viewport. */
  viewportHeight?: number
  /** Transparent PNG (the page must not paint a background behind the element). */
  omitBackground?: boolean
  /** Device scale factor (2 by default; 3 for a full card). */
  scale?: number
}): Promise<Uint8Array> {
  const browser = await chromium.launch()
  const killer = setTimeout(() => void browser.close(), opts.timeoutMs + 5_000)
  try {
    const context = await browser.newContext({
      reducedMotion: 'reduce',
      deviceScaleFactor: opts.scale ?? 2,
      // Two rows of ~421 px cards must fit: a fixed element can't be scrolled into view.
      viewport: { width: 1000, height: opts.viewportHeight ?? 1100 },
      extraHTTPHeaders: { [INTERNAL_TOKEN_HEADER]: opts.token },
    })
    const page = await context.newPage()
    const res = await page.goto(`${opts.webBaseUrl}${opts.path}`, {
      waitUntil: 'networkidle',
      timeout: opts.timeoutMs,
    })
    if (res === null || !res.ok()) throw new Error(`card page HTTP ${String(res?.status() ?? 0)}`)
    const strip = page.locator(opts.selector)
    await strip.waitFor({ state: 'visible', timeout: opts.timeoutMs })
    // Only the screenshotted element's images: a lazy image in hidden site
    // chrome (the unlock page hides the footer) never loads and would hang here.
    await page.evaluate(async (selector) => {
      await document.fonts.ready
      const root = document.querySelector(selector)
      await Promise.all(
        Array.from(root?.querySelectorAll('img') ?? []).map((img) =>
          img.complete
            ? null
            : new Promise((resolve) => {
                img.onload = resolve
                img.onerror = resolve
              }),
        ),
      )
    }, opts.selector)
    const png = await strip.screenshot({
      type: 'png',
      animations: 'disabled',
      omitBackground: opts.omitBackground ?? false,
      timeout: opts.timeoutMs,
    })
    return new Uint8Array(png)
  } finally {
    clearTimeout(killer)
    await browser.close().catch(() => undefined)
  }
}

/** BGM's lineup for one game (every player on their card with this game's stats). */
export const renderLineup = (o: {
  webBaseUrl: string
  token: string
  matchId: number
  timeoutMs: number
}): Promise<Uint8Array> =>
  renderElement({
    ...o,
    path: `/internal/discord/lineup/${String(o.matchId)}`,
    selector: '#discord-lineup',
  })

/**
 * Tonight's pregame lineup: the players who are in, each on their normal compact card (no game
 * stats). Same screenshot route as `renderLineup`; its own web page, the post-game one is unchanged.
 */
export const renderPregame = (o: {
  webBaseUrl: string
  token: string
  titleId: number
  playerIds: readonly number[]
  timeoutMs: number
}): Promise<Uint8Array> =>
  renderElement({
    webBaseUrl: o.webBaseUrl,
    token: o.token,
    timeoutMs: o.timeoutMs,
    path: `/internal/discord/pregame?title=${String(o.titleId)}&players=${o.playerIds.join(',')}`,
    selector: '#discord-pregame',
  })

/** One unlock's graphic: the full card (scale 3), transparent. */
export const renderUnlock = (o: {
  webBaseUrl: string
  token: string
  eventId: number
  graphic: 'card'
  timeoutMs: number
}): Promise<Uint8Array> =>
  renderElement({
    ...o,
    path: `/internal/discord/unlock/${String(o.eventId)}`,
    selector: '#discord-unlock',
    omitBackground: true,
    scale: 3,
  })

/**
 * The night card (scale 2, 1280 px wide). A tall viewport: a fixed element cannot be scrolled into
 * view, and 20 games make a long card.
 */
export const renderNight = (o: {
  webBaseUrl: string
  token: string
  night: string
  soFar: boolean
  timeoutMs: number
}): Promise<Uint8Array> =>
  renderElement({
    webBaseUrl: o.webBaseUrl,
    token: o.token,
    timeoutMs: o.timeoutMs,
    path: `/internal/discord/night/${encodeURIComponent(o.night)}${o.soFar ? '?soFar=1' : ''}`,
    selector: '#discord-night',
    viewportHeight: 2600,
    scale: 2,
  })
