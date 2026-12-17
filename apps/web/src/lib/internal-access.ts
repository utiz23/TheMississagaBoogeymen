import { MIN_TOKEN_LENGTH } from './discord/internal-token.ts'
import { cameThroughPublicTunnel } from './live-events/handler.ts'

/**
 * The first gate of every `/internal/*` route and page (security review 2026-12-17, S2).
 * The Discord bots call `http://web:3000` inside Docker; nobody on the public site should reach
 * these routes at all. The service token (`lib/discord/internal-token.ts`) stays the second gate.
 *
 * A request is refused (answer 404, as if the route did not exist) when:
 *   1. it came through the public Cloudflare tunnel (a Cloudflare header, or the public host in
 *      `Host`, `X-Forwarded-Host` or the URL: `cameThroughPublicTunnel`, shared with live events), or
 *   2. `DISCORD_INTERNAL_TOKEN` is unset or shorter than 32 characters.
 * Nothing here reads or logs the token.
 */

/** Server tokens shorter than this refuse every request: one source, `internal-token.ts`. */
export const INTERNAL_TOKEN_MIN_LENGTH = MIN_TOKEN_LENGTH

type Env = Readonly<Record<string, string | undefined>>

/** Extra public host names, the same variable the live events route reads. */
function extraPublicHosts(env: Env): string[] {
  return (env['LIVE_EVENTS_PUBLIC_HOSTS'] ?? '')
    .split(',')
    .map((h) => h.trim())
    .filter((h) => h.length > 0)
}

/** True when the internal routes must answer 404 for this request. */
export function isInternalRequestRefused(
  headers: Headers,
  url?: string,
  env: Env = process.env,
): boolean {
  if (cameThroughPublicTunnel(headers, extraPublicHosts(env), url)) return true
  const token = env['DISCORD_INTERNAL_TOKEN']
  return token === undefined || token.length < INTERNAL_TOKEN_MIN_LENGTH
}

/** For route handlers: the 404 to return, or null when the request may go on to the token check. */
export function internalRouteRefusal(request: Request, env: Env = process.env): Response | null {
  return isInternalRequestRefused(request.headers, request.url, env)
    ? new Response('Not Found', { status: 404 })
    : null
}
