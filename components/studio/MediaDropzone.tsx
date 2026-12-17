'use client'

import { useRef, useState, type ChangeEvent, type DragEvent } from 'react'
import { IconAlert, IconCheck, IconFilm, IconSpark } from '@/components/Icons'
import {
  formatBytes,
  inspectMediaFile,
  MEDIA_ACCEPT,
  safePreviewSrc,
  type MediaAttachment,
} from '@/lib/media'
import { safeStoragePreview, storageModeOf } from '@/lib/storage-mode'
import { shortHash } from '@/lib/hash'
import { userFacingError } from '@/lib/format'

/**
 * Drag-and-drop / file picker for a generated frame or clip.
 *
 * The file never leaves the browser: it is SHA-256 hashed with Web Crypto, a
 * small thumbnail is rendered, and only that metadata is stored on the cut.
 */
export function MediaDropzone({
  media,
  onChange,
  onUpload,
  disabled = false,
  compact = false,
  label = 'Delivered media',
  hint = 'Drop the generated PNG, JPG, WebP or MP4 here: it is hashed here, then uploaded as the original file.',
}: {
  media: MediaAttachment | null
  onChange: (media: MediaAttachment | null) => void
  /** Upload the bytes (S3 when configured) and return the stored attachment. */
  onUpload?: (attachment: MediaAttachment, file: File) => Promise<MediaAttachment>
  disabled?: boolean
  compact?: boolean
  label?: string
  hint?: string
}) {
  const inputRef = useRef<HTMLInputElement>(null)
  const [dragging, setDragging] = useState(false)
  const [hashing, setHashing] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)

  async function handleFiles(files: FileList | null) {
    setError(null)
    const file = files?.[0]
    if (!file) return
    setHashing(true)
    setNotice(null)
    try {
      const inspected = await inspectMediaFile(file)
      const { kind, width, height, ...attachment } = inspected
      void kind
      void width
      void height
      if (onUpload) {
        try {
          const stored = await onUpload(attachment, file)
          if (stored.storage_key !== attachment.storage_key) {
            setNotice('Original file uploaded to storage — the proof page can serve it for download.')
          } else {
            setNotice('Digest recorded. The original file stays in this browser (storage not configured).')
          }
          onChange(stored)
          return
        } catch {
          setNotice('Digest recorded, but the upload failed. You can retry by replacing the file.')
        }
      }
      onChange(attachment)
    } catch (err) {
      setError(userFacingError(err))
    } finally {
      setHashing(false)
      if (inputRef.current) inputRef.current.value = ''
    }
  }

  function onDrop(event: DragEvent<HTMLDivElement>) {
    event.preventDefault()
    setDragging(false)
    if (disabled) return
    void handleFiles(event.dataTransfer?.files ?? null)
  }

  function onPick(event: ChangeEvent<HTMLInputElement>) {
    void handleFiles(event.target.files)
  }

  const preview = media
    ? safePreviewSrc(media.preview) ?? safeStoragePreview(media.storage_key)
    : null
  const isVideo = media?.mime_type === 'video/mp4'

  return (
    <div className={`media-field ${compact ? 'media-field-compact' : ''}`}>
      <div className="field-head">
        <span>{label}</span>
        {media && (
          <span className="media-verified-chip">
            <IconCheck width={13} height={13} /> SHA-256 recorded
          </span>
        )}
      </div>

      {media ? (
        <div className="media-attached">
          <div className="media-thumb">
            {preview ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={preview} alt={`Preview of ${media.filename}`} />
            ) : (
              <span className="media-thumb-empty">
                <IconFilm width={22} height={22} />
              </span>
            )}
            {isVideo && <span className="media-kind">MP4</span>}
          </div>
          <div className="media-meta">
            <strong className="media-name" title={media.filename}>
              {media.filename}
            </strong>
            <span className="micro-copy">
              {formatBytes(media.size_bytes)} · {media.mime_type}
            </span>
            <code className="mono media-hash" title={media.sha256}>
              {shortHash(media.sha256, 24)}…
            </code>
          </div>
          <div className="media-actions">
            <button
              type="button"
              className="btn btn-ghost btn-mini"
              disabled={disabled || hashing}
              onClick={() => inputRef.current?.click()}
            >
              Replace
            </button>
            <button
              type="button"
              className="btn btn-ghost btn-mini btn-danger-text"
              disabled={disabled || hashing}
              onClick={() => onChange(null)}
            >
              Remove
            </button>
          </div>
        </div>
      ) : (
        <div
          className={`media-drop ${dragging ? 'media-drop-active' : ''} ${hashing ? 'media-drop-busy' : ''}`}
          onDragOver={(event) => {
            event.preventDefault()
            if (!disabled) setDragging(true)
          }}
          onDragLeave={() => setDragging(false)}
          onDrop={onDrop}
          role="button"
          tabIndex={0}
          aria-label="Add delivered media file"
          onKeyDown={(event) => {
            if (event.key === 'Enter' || event.key === ' ') {
              event.preventDefault()
              if (!disabled) inputRef.current?.click()
            }
          }}
          onClick={() => {
            if (!disabled && !hashing) inputRef.current?.click()
          }}
        >
          <span className="media-drop-icon">{hashing ? <IconSpark width={22} height={22} /> : <IconFilm width={22} height={22} />}</span>
          <div>
            <strong>{hashing ? 'Hashing the file…' : 'Drop the delivered file or click to choose'}</strong>
            <span className="micro-copy">{hint}</span>
          </div>
        </div>
      )}

      <input
        ref={inputRef}
        type="file"
        accept={MEDIA_ACCEPT}
        className="media-input"
        onChange={onPick}
        disabled={disabled || hashing}
        aria-label="Choose a media file"
      />
      <p className="media-accept-note">
        PNG · JPG · WEBP · MP4 · up to 50 MB — hashed with Web Crypto in this browser
        {media && storageModeOf(media.storage_key) === 's3'
          ? ' · original stored in S3'
          : onUpload
            ? ' · original uploaded when storage is configured'
            : ' · digest only'}
      </p>
      {notice && <p className="media-notice micro-copy">{notice}</p>}
      {error && (
        <div className="form-error" role="alert">
          <IconAlert width={14} height={14} />
          {error}
        </div>
      )}
    </div>
  )
}
