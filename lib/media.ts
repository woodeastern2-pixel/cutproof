/**
 * Real media fingerprinting for generated cuts.
 *
 * A generated frame or clip is hashed in the browser with Web Crypto
 * (`crypto.subtle.digest('SHA-256')`) before anything is stored. The digest is
 * what enters the database and the proof hash chain; the file itself never has
 * to leave the studio, and the public proof page can re-hash any file a client
 * or contest organiser drops to prove it is the exact delivered asset.
 */

export type MediaKind = 'image' | 'video'

export type MediaAttachment = {
  sha256: string
  filename: string
  size_bytes: number
  mime_type: string
  /** Where the bytes live. `local://…` for browser-local demo uploads, `/demo/…` for sample assets. */
  storage_key: string
  /** Small JPEG/WebP data URL used as the public thumbnail. Empty when a preview could not be generated. */
  preview: string
}

export type MediaInspection = MediaAttachment & {
  kind: MediaKind
  width: number | null
  height: number | null
}

export const ACCEPTED_MEDIA_TYPES: Record<string, MediaKind> = {
  'image/png': 'image',
  'image/jpeg': 'image',
  'image/webp': 'image',
  'video/mp4': 'video',
}

export const MEDIA_ACCEPT =
  '.png,.jpg,.jpeg,.webp,.mp4,image/png,image/jpeg,image/webp,video/mp4'

export const MAX_MEDIA_BYTES = 50 * 1024 * 1024
/** Public cut rows carry the thumbnail inline; keep it well under a PostgREST row budget. */
export const MEDIA_PREVIEW_MAX_CHARS = 60_000
const PREVIEW_WIDTH = 420

const HEX64 = /^[0-9a-f]{64}$/

function toHex(buffer: ArrayBuffer): string {
  const bytes = new Uint8Array(buffer)
  let out = ''
  for (let i = 0; i < bytes.length; i += 1) out += bytes[i].toString(16).padStart(2, '0')
  return out
}

/** SHA-256 of raw file bytes, lowercase hex. Identical to `sha256sum` on the command line. */
export async function sha256Blob(blob: Blob): Promise<string> {
  const buffer = await blob.arrayBuffer()
  return toHex(await globalThis.crypto.subtle.digest('SHA-256', buffer))
}

export function isMediaSha256(value: unknown): value is string {
  return typeof value === 'string' && HEX64.test(value)
}

export function mediaKindOf(mimeType: string): MediaKind | null {
  return ACCEPTED_MEDIA_TYPES[mimeType] ?? null
}

export function extensionForMime(mimeType: string): string {
  switch (mimeType) {
    case 'image/png':
      return '.png'
    case 'image/jpeg':
      return '.jpg'
    case 'image/webp':
      return '.webp'
    case 'video/mp4':
      return '.mp4'
    default:
      return ''
  }
}

/**
 * Browsers occasionally report an empty or generic MIME type for a dropped
 * file. Fall back to the extension so `.png`/`.jpg`/`.webp`/`.mp4` still work.
 */
export function resolveMediaMime(file: File): string | null {
  const direct = mediaKindOf(file.type)
  if (direct) return file.type
  const extension = file.name.toLowerCase().match(/\.[a-z0-9]+$/)?.[0] ?? ''
  const byExtension: Record<string, string> = {
    '.png': 'image/png',
    '.jpg': 'image/jpeg',
    '.jpeg': 'image/jpeg',
    '.webp': 'image/webp',
    '.mp4': 'video/mp4',
  }
  return byExtension[extension] ?? null
}

export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes < 0) return '—'
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(2)} MB`
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`
}

function drawPreview(source: CanvasImageSource, width: number, height: number): string {
  try {
    const scale = Math.min(1, PREVIEW_WIDTH / Math.max(1, width))
    const canvas = document.createElement('canvas')
    canvas.width = Math.max(1, Math.round(width * scale))
    canvas.height = Math.max(1, Math.round(height * scale))
    const context = canvas.getContext('2d')
    if (!context) return ''
    context.drawImage(source, 0, 0, canvas.width, canvas.height)
    const dataUrl = canvas.toDataURL('image/jpeg', 0.72)
    return dataUrl.length <= MEDIA_PREVIEW_MAX_CHARS ? dataUrl : ''
  } catch {
    return ''
  }
}

async function imagePreview(file: File): Promise<{ preview: string; width: number; height: number }> {
  const url = URL.createObjectURL(file)
  try {
    const image = new Image()
    image.decoding = 'async'
    await new Promise<void>((resolve, reject) => {
      image.onload = () => resolve()
      image.onerror = () => reject(new Error('image decode failed'))
      image.src = url
    })
    const width = image.naturalWidth || image.width
    const height = image.naturalHeight || image.height
    return { preview: drawPreview(image, width, height), width, height }
  } catch {
    return { preview: '', width: 0, height: 0 }
  } finally {
    URL.revokeObjectURL(url)
  }
}

async function videoPreview(file: File): Promise<{ preview: string; width: number; height: number }> {
  const url = URL.createObjectURL(file)
  const video = document.createElement('video')
  video.muted = true
  video.playsInline = true
  video.preload = 'metadata'
  try {
    await new Promise<void>((resolve, reject) => {
      const timer = window.setTimeout(() => reject(new Error('video metadata timeout')), 6000)
      video.onloadedmetadata = () => {
        window.clearTimeout(timer)
        resolve()
      }
      video.onerror = () => {
        window.clearTimeout(timer)
        reject(new Error('video decode failed'))
      }
      video.src = url
    })
    const width = video.videoWidth
    const height = video.videoHeight
    await new Promise<void>((resolve) => {
      const timer = window.setTimeout(() => resolve(), 4000)
      video.onseeked = () => {
        window.clearTimeout(timer)
        resolve()
      }
      video.currentTime = Math.min(0.12, (video.duration || 1) / 4)
    })
    return { preview: drawPreview(video, width, height), width, height }
  } catch {
    return { preview: '', width: 0, height: 0 }
  } finally {
    URL.revokeObjectURL(url)
  }
}

/**
 * Hash + inspect a dropped file. Throws a readable error for unsupported types
 * or oversized files so the UI can show it inline.
 */
export async function inspectMediaFile(file: File): Promise<MediaInspection> {
  const mime = resolveMediaMime(file)
  if (!mime) {
    throw new Error('Use a PNG, JPG, WebP image or an MP4 clip.')
  }
  if (file.size > MAX_MEDIA_BYTES) {
    throw new Error(`That file is ${formatBytes(file.size)}. The limit is ${formatBytes(MAX_MEDIA_BYTES)}.`)
  }
  if (file.size === 0) {
    throw new Error('That file is empty.')
  }
  const sha256 = await sha256Blob(file)
  const kind = mediaKindOf(mime) ?? 'image'
  const visual = kind === 'video' ? await videoPreview(file) : await imagePreview(file)
  const safeName = file.name.trim() || `cut${extensionForMime(mime)}`
  return {
    sha256,
    filename: safeName.slice(0, 180),
    size_bytes: file.size,
    mime_type: mime,
    storage_key: `local://media/${sha256}/${encodeURIComponent(safeName)}`,
    preview: visual.preview,
    kind,
    width: visual.width || null,
    height: visual.height || null,
  }
}

export type MediaVerification = {
  filename: string
  size_bytes: number
  mime_type: string
  actual_sha256: string
  matches: boolean
}

/** Hash a file and compare it to the digest recorded on a cut. */
export async function verifyMediaFile(file: File, expectedSha256: string): Promise<MediaVerification> {
  const mime = resolveMediaMime(file)
  if (!mime) throw new Error('Use a PNG, JPG, WebP image or an MP4 clip.')
  const actual = await sha256Blob(file)
  return {
    filename: file.name,
    size_bytes: file.size,
    mime_type: mime,
    actual_sha256: actual,
    matches: actual === expectedSha256.toLowerCase(),
  }
}

/** Only render a stored preview when it is a data URL (never an arbitrary remote URL). */
export function safePreviewSrc(preview: string | null | undefined): string | null {
  if (!preview) return null
  return preview.startsWith('data:image/') ? preview : null
}

/** Sample/demo assets are served from this site; other keys are not rendered as <img>. */
export function safeStorageSrc(key: string | null | undefined): string | null {
  if (!key) return null
  return key.startsWith('/') && !key.startsWith('//') ? key : null
}
