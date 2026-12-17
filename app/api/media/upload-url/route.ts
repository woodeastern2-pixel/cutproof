import { NextResponse } from 'next/server'

import { ACCEPTED_MEDIA_TYPES, isMediaSha256 } from '@/lib/media'
import { ServerDataError, requireToken, userDataClient } from '@/lib/server-data'
import {
  MAX_STORAGE_BYTES,
  StorageError,
  isStorageConfigured,
  mediaStorageKey,
  presignUpload,
  storageConfig,
} from '@/lib/storage'

/**
 * Hand the browser a presigned PUT for one original file.
 *
 * The order matters: the caller is authenticated as a studio user, the project
 * must be theirs (RLS answers that), and only then is a short-lived URL minted.
 * The key is content-addressed, so the object can only ever hold the bytes
 * whose SHA-256 the client declared and the cut will record.
 *
 * With no bucket configured the route answers `mode: "local"` and the browser
 * keeps the digest with a `local://` key — the demo and CI path.
 */

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

type Body = {
  projectId?: number
  sha256?: string
  filename?: string
  mime_type?: string
  size_bytes?: number
}

export async function POST(request: Request) {
  let body: Body
  try {
    body = (await request.json()) as Body
  } catch {
    return NextResponse.json({ error: 'Invalid JSON body.', code: 'INVALID_INPUT' }, { status: 400 })
  }

  if (!isStorageConfigured()) {
    return NextResponse.json({
      mode: 'local',
      reason: 'S3 storage is not configured on this deployment. The digest is recorded; the file stays in your browser.',
    })
  }

  const projectId = Number(body.projectId)
  const sha256 = String(body.sha256 ?? '').toLowerCase()
  const mime = String(body.mime_type ?? '')
  const size = Number(body.size_bytes)

  if (!Number.isInteger(projectId) || projectId <= 0) {
    return NextResponse.json({ error: 'A project id is required.', code: 'INVALID_INPUT' }, { status: 400 })
  }
  if (!isMediaSha256(sha256)) {
    return NextResponse.json(
      { error: 'A lowercase SHA-256 hex digest is required.', code: 'INVALID_INPUT' },
      { status: 400 },
    )
  }
  if (!ACCEPTED_MEDIA_TYPES[mime]) {
    return NextResponse.json(
      { error: 'Use a PNG, JPG, WebP image or an MP4 clip.', code: 'INVALID_INPUT' },
      { status: 400 },
    )
  }
  if (!Number.isFinite(size) || size <= 0 || size > MAX_STORAGE_BYTES) {
    return NextResponse.json(
      { error: 'The file must be between 1 byte and 50 MB.', code: 'INVALID_INPUT' },
      { status: 400 },
    )
  }

  let token: string
  try {
    token = requireToken(request)
  } catch (error) {
    const known = error as ServerDataError
    return NextResponse.json({ error: known.message, code: known.code }, { status: known.status })
  }

  try {
    const client = userDataClient(token)
    const owned = await client.from('projects').select('id').eq('id', projectId).maybeSingle()
    if (owned.error) {
      return NextResponse.json({ error: owned.error.message, code: 'DATA' }, { status: 400 })
    }
    if (!owned.data) {
      return NextResponse.json({ error: 'Project not found.', code: 'NOT_FOUND' }, { status: 404 })
    }
  } catch (error) {
    const known = error as ServerDataError
    if (known.status) {
      return NextResponse.json({ error: known.message, code: known.code }, { status: known.status })
    }
    return NextResponse.json({ error: 'Could not verify the project.', code: 'UNKNOWN' }, { status: 500 })
  }

  const key = mediaStorageKey({ projectId, sha256, filename: body.filename || 'media' })

  try {
    const presigned = await presignUpload({ key, contentType: mime })
    return NextResponse.json({
      mode: 's3',
      key,
      uploadUrl: presigned.url,
      method: presigned.method,
      headers: presigned.headers,
      expiresIn: presigned.expiresIn,
      bucket: presigned.bucket,
      region: storageConfig().region,
    })
  } catch (error) {
    const storageError = error as StorageError
    return NextResponse.json(
      { error: storageError.message ?? 'Could not prepare the upload.', code: storageError.code ?? 'FAILED' },
      { status: 500 },
    )
  }
}
