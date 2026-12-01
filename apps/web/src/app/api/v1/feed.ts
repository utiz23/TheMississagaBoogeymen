/**
 * Shared bits of the public read-only data feed (`/api/v1/...`). The feed
 * serves only what the public game pages already show, for scripts such as
 * an R analysis (`jsonlite::fromJSON`). No auth, no writes.
 */

/** 5 minutes: the worker's poll interval, like the games list page. */
export const FEED_CACHE = 'public, max-age=300'

export function feedJson(body: unknown, status = 200): Response {
  return Response.json(body, {
    status,
    headers: {
      'cache-control': status === 200 ? FEED_CACHE : 'no-store',
      'access-control-allow-origin': '*',
    },
  })
}

export function feedError(status: number, error: string, extra: Record<string, unknown> = {}) {
  return feedJson({ error, ...extra }, status)
}
