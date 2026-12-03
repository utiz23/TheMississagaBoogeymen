import { INTERNAL_TOKEN_HEADER, isInternalTokenValid } from '../discord/internal-token.ts'

/**
 * Shared answers of the front office internal routes. They follow the news routes: the service
 * token is the only guard (the tunnel exposes every web route), and a missing or wrong token gets
 * the same 404 as an unknown thing, so a probe learns nothing.
 */

/** What a route handler needs from the request. */
export interface InternalAuth {
  /** The value of the `x-internal-token` header, or null. */
  token: string | null
  /** `process.env.DISCORD_INTERNAL_TOKEN`. */
  expected: string | undefined
}

export function authOf(request: Request): InternalAuth {
  return {
    token: request.headers.get(INTERNAL_TOKEN_HEADER),
    // tsc (noPropertyAccessFromIndexSignature) needs the brackets, as in the news routes.
    // eslint-disable-next-line @typescript-eslint/dot-notation
    expected: process.env['DISCORD_INTERNAL_TOKEN'],
  }
}

export const isAuthorized = (a: InternalAuth): boolean => isInternalTokenValid(a.token, a.expected)

export const notFound = (): Response => new Response('Not Found', { status: 404 })

/** A read failed or the data is not there yet. The service must not treat this as "zero". */
export const unavailable = (): Response => new Response('Unavailable', { status: 503 })

/** Never cached: the service freezes or checks these numbers at one moment. */
export const jsonNoStore = (body: unknown): Response =>
  Response.json(body, { headers: { 'cache-control': 'no-store' } })
