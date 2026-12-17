import { createClient } from '@aws-amplifygen3/backend-client-js'

import { amplifyBackendUrl, amplifyConfigured } from './backend'
import type { Database } from './db.types'

/**
 * Server-side Data API access on behalf of the signed-in studio.
 *
 * Route handlers receive the browser's Better Auth JWT as
 * `Authorization: Bearer <token>`. Handing that token to the backend client as
 * a `webTokenProvider` means every read and write runs as that user: RLS picks
 * the rows, and a request for someone else's cut simply returns nothing. No
 * service-role key and no cookie plumbing is needed.
 */

export function bearerToken(request: Request): string | null {
  const header = request.headers.get('authorization') ?? ''
  const match = header.match(/^Bearer\s+(.+)$/i)
  const token = match?.[1]?.trim()
  return token && token.length > 20 ? token : null
}

export class ServerDataError extends Error {
  code: 'NOT_CONFIGURED' | 'AUTH'
  status: number

  constructor(code: ServerDataError['code'], message: string, status: number) {
    super(message)
    this.name = 'ServerDataError'
    this.code = code
    this.status = status
  }
}

export function userDataClient(token: string) {
  if (!amplifyConfigured || !amplifyBackendUrl) {
    throw new ServerDataError(
      'NOT_CONFIGURED',
      'This build is not connected to an Amplify backend. Use the sandbox workspace instead.',
      503,
    )
  }
  return createClient<Database>(amplifyBackendUrl, process.env.AMPLIFY_BACKEND_PUBLISHABLE_KEY ?? '', {
    webTokenProvider: () => token,
  })
}

export function requireToken(request: Request): string {
  const token = bearerToken(request)
  if (!token) {
    throw new ServerDataError('AUTH', 'Sign in again to run this action.', 401)
  }
  return token
}
