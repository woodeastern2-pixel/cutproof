/**
 * Client-safe helpers for reading a stored media key.
 *
 * The browser must never import `lib/storage.ts` (it carries the S3 SDK and
 * server credentials paths), so the three questions the UI asks about a key
 * live here instead: where does it point, how do I preview it, and how does a
 * visitor download the original?
 */

export type StorageMode = 's3' | 'demo' | 'local'

const CONTENT_ADDRESSED =
  /^[^/]+\/media\/[1-9][0-9]{0,18}\/[0-9a-f]{64}\/[A-Za-z0-9._-]+$/

/**
 * s3    — a content-addressed object in our bucket, served by /api/media/download
 * demo  — a bundled sample asset under /demo/
 * local — a browser-local attachment: digest recorded, bytes not retained
 */
export function storageModeOf(key: string | null | undefined): StorageMode {
  if (!key) return 'local'
  if (key.startsWith('/demo/') && !key.startsWith('//')) return 'demo'
  if (CONTENT_ADDRESSED.test(key)) return 's3'
  return 'local'
}

export function isContentAddressedKey(key: string | null | undefined): boolean {
  return typeof key === 'string' && CONTENT_ADDRESSED.test(key)
}

/** A link that downloads the exact delivered file, or null when it is not retained. */
export function originalDownloadUrl(
  key: string | null | undefined,
  filename?: string,
): string | null {
  const mode = storageModeOf(key)
  if (!key) return null
  if (mode === 'demo') return key
  if (mode === 's3') {
    const name = filename ? `&name=${encodeURIComponent(filename)}` : ''
    return `/api/media/download?key=${encodeURIComponent(key)}${name}`
  }
  return null
}

/** An inline src for previewing an image (or `<video>`) from storage. */
export function inlinePreviewUrl(key: string | null | undefined): string | null {
  const mode = storageModeOf(key)
  if (!key) return null
  if (mode === 'demo') return key
  if (mode === 's3') return `/api/media/download?key=${encodeURIComponent(key)}&inline=1`
  return null
}

/** A safe `<img>` src for a stored file when it can be shown inline. */
export function safeStoragePreview(key: string | null | undefined): string | null {
  if (!key) return null
  if (storageModeOf(key) === 'demo') return key
  return null
}

/** Plain-language label for where the file lives, used on the proof page. */
export function storageModeLabel(key: string | null | undefined): string {
  switch (storageModeOf(key)) {
    case 's3':
      return 'Original in CutProof storage (S3) — presigned download'
    case 'demo':
      return 'Bundled sample asset shipped with this demo'
    default:
      return 'Digest recorded — the original file was not retained by this deployment'
  }
}
