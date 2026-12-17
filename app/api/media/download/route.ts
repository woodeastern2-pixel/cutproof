import { NextResponse } from 'next/server'

import { getPublicAmplifyClient } from '@/lib/backend'
import { bearerToken, userDataClient } from '@/lib/server-data'
import {
  StorageError,
  isStorageConfigured,
  parseMediaStorageKey,
  presignDownload,
  storageConfig,
} from '@/lib/storage'

/**
 * Download (or inline-preview) an original file.
 *
 * Two ways to be allowed:
 *   1. The key belongs to a cut that is included in a published proof — read
 *      with the anonymous client, so RLS decides what the public may see.
 *   2. A signed-in owner sends their bearer token and the key is on one of
 *      their own cuts.
 *
 * Anything else gets a 404, and a caller cannot use this route as an oracle for
 * keys they do not already know.
 */

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

async function keyVisibleToOwner(token: string, key: string): Promise<boolean> {
  const client = userDataClient(token)
  const result = await client.from('cuts').select('id').eq('media_storage_key', key).maybeSingle()
  if (result.error) return false
  return Boolean(result.data)
}

async function keyVisiblePublicly(key: string): Promise<boolean> {
  const client = getPublicAmplifyClient()
  const result = await client.from('cuts').select('id').eq('media_storage_key', key).maybeSingle()
  if (result.error) return false
  return Boolean(result.data)
}

export async function GET(request: Request) {
  const url = new URL(request.url)
  const key = url.searchParams.get('key') ?? ''
  const filename = url.searchParams.get('name') ?? undefined
  const inline = url.searchParams.get('inline') === '1'

  if (!isStorageConfigured()) {
    return NextResponse.json(
      { error: 'Storage is not configured on this deployment.', code: 'NOT_CONFIGURED' },
      { status: 404 },
    )
  }
  if (!parseMediaStorageKey(key)) {
    return NextResponse.json({ error: 'Unknown media key.', code: 'INVALID_KEY' }, { status: 400 })
  }

  let allowed = false
  try {
    if (await keyVisiblePublicly(key)) {
      allowed = true
    } else {
      const token = bearerToken(request)
      if (token) allowed = await keyVisibleToOwner(token, key)
    }
  } catch {
    allowed = false
  }

  if (!allowed) {
    return NextResponse.json({ error: 'That file is not part of a published proof.', code: 'NOT_FOUND' }, { status: 404 })
  }

  try {
    const presigned = await presignDownload({
      key,
      filename,
      disposition: inline ? 'inline' : 'attachment',
    })
    return NextResponse.redirect(presigned.url, {
      status: 302,
      headers: {
        'cache-control': 'no-store',
        'x-cutproof-bucket': storageConfig().bucket ?? '',
        'x-cutproof-expires': String(presigned.expiresIn),
      },
    })
  } catch (error) {
    const storageError = error as StorageError
    return NextResponse.json(
      { error: storageError.message ?? 'Could not sign the download.', code: storageError.code ?? 'FAILED' },
      { status: 500 },
    )
  }
}
