'use client'

import { useRef, useState, type DragEvent } from 'react'
import { IconAlert, IconCheck, IconFilm, IconShield } from '@/components/Icons'
import { formatBytes, resolveMediaMime, sha256Blob, MEDIA_ACCEPT } from '@/lib/media'
import { formatDateTime } from '@/lib/format'
import type { Cut } from '@/lib/types'

type VerificationState =
  | { kind: 'idle' }
  | { kind: 'hashing'; filename: string }
  | {
      kind: 'done'
      filename: string
      size: number
      mime: string
      actual: string
      match: { cut: Cut; hash: string } | null
    }
  | { kind: 'error'; message: string }

/**
 * Public "Verify media file" dropzone.
 *
 * Anyone — a client, a contest organiser, a platform reviewer — can drop the
 * file they received and see whether its SHA-256 is the one this proof recorded.
 * The comparison happens in the visitor's browser; the file is never uploaded.
 */
export function MediaVerifier({ cuts, focusCutNo }: { cuts: Cut[]; focusCutNo?: number | null }) {
  const inputRef = useRef<HTMLInputElement>(null)
  const [dragging, setDragging] = useState(false)
  const [state, setState] = useState<VerificationState>({ kind: 'idle' })

  const withMedia = cuts.filter((cut) => Boolean(cut.media_sha256))

  async function handleFile(file: File | undefined | null) {
    if (!file) return
    setState({ kind: 'hashing', filename: file.name })
    try {
      if (!resolveMediaMime(file)) {
        setState({ kind: 'error', message: 'Use a PNG, JPG, WebP image or an MP4 clip.' })
        return
      }
      const actual = await sha256Blob(file)
      const hit = withMedia.find((cut) => cut.media_sha256 === actual) ?? null
      setState({
        kind: 'done',
        filename: file.name,
        size: file.size,
        mime: file.type || 'unknown type',
        actual,
        match: hit ? { cut: hit, hash: actual } : null,
      })
    } catch {
      setState({ kind: 'error', message: 'Could not read that file. Try another copy.' })
    } finally {
      if (inputRef.current) inputRef.current.value = ''
    }
  }

  const focused = focusCutNo ? withMedia.find((cut) => cut.cut_no === focusCutNo) : null

  return (
    <div className="verify-panel">
      <div
        className={`verify-drop ${dragging ? 'verify-drop-active' : ''}`}
        onDragOver={(event) => {
          event.preventDefault()
          setDragging(true)
        }}
        onDragLeave={() => setDragging(false)}
        onDrop={(event: DragEvent<HTMLDivElement>) => {
          event.preventDefault()
          setDragging(false)
          void handleFile(event.dataTransfer?.files?.[0])
        }}
        onClick={() => inputRef.current?.click()}
        onKeyDown={(event) => {
          if (event.key === 'Enter' || event.key === ' ') {
            event.preventDefault()
            inputRef.current?.click()
          }
        }}
        role="button"
        tabIndex={0}
        aria-label="Verify a media file against this proof"
      >
        <span className="verify-icon">
          {state.kind === 'hashing' ? <IconShield width={26} height={26} /> : <IconFilm width={26} height={26} />}
        </span>
        <div>
          <strong>
            {state.kind === 'hashing' ? `Hashing ${state.filename}…` : 'Verify media file'}
          </strong>
          <span className="micro-copy">
            Drop the image or clip you received. Its SHA-256 is recomputed here and compared to the digest
            recorded in this proof — the file is never uploaded.
          </span>
        </div>
        <span className="verify-cta">Choose file</span>
      </div>

      <input
        ref={inputRef}
        type="file"
        accept={MEDIA_ACCEPT}
        className="media-input"
        aria-label="Choose a file to verify"
        onChange={(event) => void handleFile(event.target.files?.[0])}
      />

      {state.kind === 'done' && (
        <div className={`verify-result ${state.match ? 'verify-ok' : 'verify-miss'}`} role="status">
          <span className="verify-result-icon">
            {state.match ? <IconCheck width={20} height={20} /> : <IconAlert width={20} height={20} />}
          </span>
          <div>
            {state.match ? (
              <>
                <strong>
                  Match — this file is Cut {String(state.match.cut.cut_no).padStart(2, '0')} “{state.match.cut.title}”.
                </strong>
                <p className="micro-copy">
                  The SHA-256 you dropped is the digest recorded on the immutable cut record at{' '}
                  {formatDateTime(state.match.cut.updated_at)}.
                </p>
              </>
            ) : (
              <>
                <strong>
                  No match in this record
                  {focused ? ` (expected ${focused.media_filename || 'a different file'} for Cut ${String(focused.cut_no).padStart(2, '0')})` : ''}.
                </strong>
                <p className="micro-copy">
                  This file is not one of the {withMedia.length} delivered asset{withMedia.length === 1 ? '' : 's'} in
                  this proof. It may be a re-encode, a crop, or from another project.
                </p>
              </>
            )}
            <dl className="verify-meta">
              <div>
                <dt>File</dt>
                <dd>
                  {state.filename} · {formatBytes(state.size)} · {state.mime}
                </dd>
              </div>
              <div>
                <dt>Your SHA-256</dt>
                <dd className="mono">{state.actual}</dd>
              </div>
              {state.match && (
                <div>
                  <dt>Recorded SHA-256</dt>
                  <dd className="mono">{state.match.hash}</dd>
                </div>
              )}
            </dl>
          </div>
        </div>
      )}

      {state.kind === 'error' && (
        <div className="form-error" role="alert">
          <IconAlert width={15} height={15} />
          {state.message}
        </div>
      )}

      {withMedia.length > 0 && state.kind === 'idle' && (
        <p className="micro-copy verify-tip">
          No file yet? Press <strong>Download original file</strong> on any cut above and drop it here —
          the digest should match exactly.
        </p>
      )}
    </div>
  )
}
