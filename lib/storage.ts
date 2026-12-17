/**
 * Original media storage (Amazon S3).
 *
 * CutProof keeps the delivered file itself, not only its digest, so an
 * organiser can download the exact asset from the proof page and re-hash it.
 * Bytes go to S3 under a content-addressed key:
 *
 *     <prefix>/media/<projectId>/<sha256>/<safe-filename>
 *
 * The key is derived from the digest, so re-uploading identical bytes lands on
 * the same object and the recorded `media_storage_key` can never drift from the
 * `media_sha256` on the cut.
 *
 * Everything here is optional: with no `CUTPROOF_S3_BUCKET` (local review,
 * `/demo`, CI) the helpers report `configured: false` and the app falls back to
 * browser-local keys and the bundled sample assets. The AWS SDK is imported
 * lazily so the demo build and the unit tests never load it.
 */

import { storageModeOf, type StorageMode } from './storage-mode.ts'

export { storageModeOf }
export type { StorageMode }

export const MAX_STORAGE_BYTES = 50 * 1024 * 1024
export const DEFAULT_KEY_PREFIX = 'cutproof'
export const UPLOAD_URL_TTL_SECONDS = 300
export const DOWNLOAD_URL_TTL_SECONDS = 900

const HEX64 = /^[0-9a-f]{64}$/

export type StorageConfig = {
  configured: boolean
  bucket: string | null
  region: string
  prefix: string
}

export function storageConfig(): StorageConfig {
  const bucket = (process.env.CUTPROOF_S3_BUCKET ?? '').trim()
  const region = (
    process.env.CUTPROOF_S3_REGION ??
    process.env.AWS_REGION ??
    process.env.AWS_DEFAULT_REGION ??
    'us-east-1'
  ).trim()
  const prefix = (process.env.CUTPROOF_S3_PREFIX ?? DEFAULT_KEY_PREFIX)
    .trim()
    .replace(/^\/+|\/+$/g, '')
  return {
    configured: Boolean(bucket),
    bucket: bucket || null,
    region: region || 'us-east-1',
    prefix: prefix || DEFAULT_KEY_PREFIX,
  }
}

export function isStorageConfigured(): boolean {
  return storageConfig().configured
}

/** Keep a filename safe for an S3 key: no separators, no traversal, bounded. */
export function sanitizeFilename(filename: string, fallback = 'media'): string {
  const base = (filename.split(/[\\/]/).pop() ?? '')
    .normalize('NFKD')
    .replace(/[^A-Za-z0-9._-]+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^[-.]+|[-.]+$/g, '')
    .slice(0, 120)
  if (!base || base === '.' || base === '..') return fallback
  return base
}

const EXTENSION_BY_MIME: Record<string, string> = {
  'image/png': '.png',
  'image/jpeg': '.jpg',
  'image/webp': '.webp',
  'video/mp4': '.mp4',
}

/** A key for one delivered file, derived from its digest. */
export function mediaStorageKey(input: {
  projectId: number
  sha256: string
  filename: string
  prefix?: string
}): string {
  const config = storageConfig()
  const prefix = (input.prefix ?? config.prefix).replace(/^\/+|\/+$/g, '')
  const digest = input.sha256.toLowerCase()
  if (!HEX64.test(digest)) throw new Error('mediaStorageKey needs a lowercase SHA-256 digest.')
  if (!Number.isInteger(input.projectId) || input.projectId <= 0) {
    throw new Error('mediaStorageKey needs a positive project id.')
  }
  const safe = sanitizeFilename(input.filename)
  return `${prefix}/media/${input.projectId}/${digest}/${safe}`
}

export type ParsedMediaKey = {
  projectId: number
  sha256: string
  filename: string
}

/** Undo {@link mediaStorageKey}. Returns null for anything that is not our shape. */
export function parseMediaStorageKey(key: string, prefix?: string): ParsedMediaKey | null {
  if (!key) return null
  const expected = (prefix ?? storageConfig().prefix).replace(/^\/+|\/+$/g, '')
  const parts = key.split('/')
  if (parts.length !== 5) return null
  const [head, media, projectId, sha256, filename] = parts
  if (head !== expected || media !== 'media') return null
  if (!/^[1-9][0-9]{0,18}$/.test(projectId)) return null
  if (!HEX64.test(sha256)) return null
  if (!filename || filename !== sanitizeFilename(filename)) return null
  return { projectId: Number(projectId), sha256, filename }
}

/** True for a key this app writes (as opposed to `local://` or `/demo/`). */
export function isMediaStorageKey(key: string | null | undefined): boolean {
  if (!key) return false
  return parseMediaStorageKey(key) !== null
}

export function extensionForMimeType(mimeType: string): string {
  return EXTENSION_BY_MIME[mimeType] ?? ''
}

/** Build a stored filename when the caller has no name (generated output). */
export function generatedFilename(input: {
  cutNo: number
  mimeType: string
  provider: string
}): string {
  const stamp = input.provider.replace(/[^a-z0-9]+/gi, '-').toLowerCase() || 'generation'
  return sanitizeFilename(`cut-${String(input.cutNo).padStart(2, '0')}-${stamp}${extensionForMimeType(input.mimeType)}`)
}

export class StorageError extends Error {
  code: 'NOT_CONFIGURED' | 'NOT_FOUND' | 'INVALID_KEY' | 'FAILED'

  constructor(code: StorageError['code'], message: string) {
    super(message)
    this.name = 'StorageError'
    this.code = code
  }
}

type Sdk = {
  client: import('@aws-sdk/client-s3').S3Client
  s3: typeof import('@aws-sdk/client-s3')
  signer: typeof import('@aws-sdk/s3-request-presigner')
}

let cached: Sdk | null = null

async function sdk(): Promise<Sdk> {
  const config = storageConfig()
  if (!config.configured) {
    throw new StorageError(
      'NOT_CONFIGURED',
      'S3 storage is not configured on this deployment (set CUTPROOF_S3_BUCKET).',
    )
  }
  if (cached) return cached
  const [s3, signer] = await Promise.all([
    import('@aws-sdk/client-s3'),
    import('@aws-sdk/s3-request-presigner'),
  ])
  cached = {
    s3,
    signer,
    client: new s3.S3Client({ region: config.region }),
  }
  return cached
}

function bucketName(): string {
  const config = storageConfig()
  if (!config.bucket) {
    throw new StorageError(
      'NOT_CONFIGURED',
      'S3 storage is not configured on this deployment (set CUTPROOF_S3_BUCKET).',
    )
  }
  return config.bucket
}

export type PresignedUpload = {
  key: string
  url: string
  method: 'PUT'
  headers: Record<string, string>
  expiresIn: number
  bucket: string
}

/**
 * A presigned PUT the browser can use directly. Content-Type is part of the
 * signature, so the client must send the same value it declared.
 */
export async function presignUpload(input: {
  key: string
  contentType: string
  expiresIn?: number
}): Promise<PresignedUpload> {
  if (!parseMediaStorageKey(input.key)) {
    throw new StorageError('INVALID_KEY', 'That storage key is not a CutProof media key.')
  }
  const { client, s3, signer } = await sdk()
  const expiresIn = input.expiresIn ?? UPLOAD_URL_TTL_SECONDS
  const command = new s3.PutObjectCommand({
    Bucket: bucketName(),
    Key: input.key,
    ContentType: input.contentType,
  })
  const url = await signer.getSignedUrl(client, command, { expiresIn })
  return {
    key: input.key,
    url,
    method: 'PUT',
    headers: { 'content-type': input.contentType },
    expiresIn,
    bucket: bucketName(),
  }
}

export type PresignedDownload = {
  url: string
  expiresIn: number
  bucket: string
}

/** A presigned GET that downloads the original file with its own name. */
export async function presignDownload(input: {
  key: string
  filename?: string
  expiresIn?: number
  /** `inline` lets a proof page render the frame; `attachment` downloads it. */
  disposition?: 'attachment' | 'inline'
}): Promise<PresignedDownload> {
  if (!parseMediaStorageKey(input.key)) {
    throw new StorageError('INVALID_KEY', 'That storage key is not a CutProof media key.')
  }
  const { client, s3, signer } = await sdk()
  const expiresIn = input.expiresIn ?? DOWNLOAD_URL_TTL_SECONDS
  const name = sanitizeFilename(input.filename ?? parseMediaStorageKey(input.key)?.filename ?? 'media')
  const command = new s3.GetObjectCommand({
    Bucket: bucketName(),
    Key: input.key,
    ResponseContentDisposition:
      input.disposition === 'inline' ? 'inline' : `attachment; filename="${name}"`,
  })
  const url = await signer.getSignedUrl(client, command, { expiresIn })
  return { url, expiresIn, bucket: bucketName() }
}

/** Server-side write (generated output, or a verified upload). */
export async function putMediaBytes(input: {
  key: string
  bytes: Uint8Array
  contentType: string
}): Promise<{ key: string; bucket: string; size: number }> {
  if (!parseMediaStorageKey(input.key)) {
    throw new StorageError('INVALID_KEY', 'That storage key is not a CutProof media key.')
  }
  if (input.bytes.byteLength === 0) {
    throw new StorageError('FAILED', 'Refusing to store an empty file.')
  }
  if (input.bytes.byteLength > MAX_STORAGE_BYTES) {
    throw new StorageError('FAILED', 'That file is larger than the 50 MB storage limit.')
  }
  const { client, s3 } = await sdk()
  await client.send(
    new s3.PutObjectCommand({
      Bucket: bucketName(),
      Key: input.key,
      Body: input.bytes,
      ContentType: input.contentType,
      CacheControl: 'private, max-age=3600',
    }),
  )
  return { key: input.key, bucket: bucketName(), size: input.bytes.byteLength }
}

/** Read an object back (used to confirm the digest of what is stored). */
export async function getMediaBytes(key: string): Promise<Uint8Array> {
  if (!parseMediaStorageKey(key)) {
    throw new StorageError('INVALID_KEY', 'That storage key is not a CutProof media key.')
  }
  const { client, s3 } = await sdk()
  const result = await client.send(new s3.GetObjectCommand({ Bucket: bucketName(), Key: key }))
  if (!result.Body) throw new StorageError('NOT_FOUND', 'That object is not in storage.')
  return result.Body.transformToByteArray()
}

/** Is this S3 object reachable? Never throws: false on any failure. */
export async function storageHealthy(): Promise<boolean> {
  if (!isStorageConfigured()) return false
  try {
    const { client, s3 } = await sdk()
    await client.send(new s3.HeadBucketCommand({ Bucket: bucketName() }))
    return true
  } catch {
    return false
  }
}

