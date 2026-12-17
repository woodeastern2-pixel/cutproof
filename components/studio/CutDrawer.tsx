'use client'

import { useEffect, useMemo, useState } from 'react'
import {
  IconAlert,
  IconCheck,
  IconShield,
  IconSparkles,
  IconWallet,
  IconX,
} from '@/components/Icons'
import { CopyButton, CutArt, StatusPill } from '@/components/studio/ui'
import { GenerationControls } from '@/components/studio/GenerationControls'
import { MediaDropzone } from '@/components/studio/MediaDropzone'
import { findDuplicateHits, sumBilled } from '@/lib/domain'
import {
  creditsToUsd,
  formatUsd,
  getModel,
  getResolution,
} from '@/lib/pricing'
import { formatDateTime, userFacingError } from '@/lib/format'
import { shortHash } from '@/lib/hash'
import { safePreviewSrc, safeStorageSrc } from '@/lib/media'
import type { MediaAttachment } from '@/lib/media'
import { getGenerationProvider } from '@/lib/generation-meta'
import type {
  CutPatch,
  CutStatus,
  CutWithPrivate,
  GenerationRunInput,
  ProjectDetail,
} from '@/lib/types'

type DrawerProps = {
  cut: CutWithPrivate | null
  detail: ProjectDetail
  onClose: () => void
  onStartGeneration: (cutId: number, provider?: string) => Promise<void>
  onRunGeneration: (cutId: number, input: GenerationRunInput) => Promise<void>
  onUploadMedia: (attachment: MediaAttachment, file: Blob) => Promise<MediaAttachment>
  onSetStatus: (cutId: number, status: CutStatus, defectNote?: string) => Promise<void>
  onUpdateCut: (cutId: number, patch: CutPatch) => Promise<void>
  onDeleteCut: (cutId: number) => Promise<void>
  sandbox?: boolean
}

export function CutDrawer({
  cut,
  detail,
  onClose,
  onStartGeneration,
  onRunGeneration,
  onUploadMedia,
  onSetStatus,
  onUpdateCut,
  onDeleteCut,
  sandbox = false,
}: DrawerProps) {
  const [busy, setBusy] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [defectMode, setDefectMode] = useState(false)
  const [defectNote, setDefectNote] = useState('')

  useEffect(() => {
    setError(null)
    setDefectMode(false)
    setDefectNote(cut?.defect_note ?? '')
  }, [cut?.id, cut?.status, cut?.defect_note])

  useEffect(() => {
    if (!cut) return
    function onKeyDown(event: KeyboardEvent) {
      if (event.key === 'Escape') onClose()
    }
    document.addEventListener('keydown', onKeyDown)
    return () => document.removeEventListener('keydown', onKeyDown)
  }, [cut, onClose])

  const duplicateHit = useMemo(() => {
    if (!cut) return undefined
    return findDuplicateHits(detail.cuts, cut.fingerprint, cut.id)[0]
  }, [cut, detail.cuts])

  if (!cut) return null
  const activeCut = cut

  const model = getModel(cut.model)
  const resolution = getResolution(cut.resolution)
  const spent = sumBilled(detail.cuts)
  const remaining = detail.private.budget_credits - spent
  const budgetShort = cut.status !== 'generating' && cut.status !== 'review' && cut.status !== 'approved' && cut.credit_cost > remaining
  const usd = creditsToUsd(cut.credit_cost, detail.private.credit_usd_cents)
  const isDuplicateBlocked = Boolean(duplicateHit) && (cut.status === 'draft' || cut.status === 'defect')

  const cutMedia: MediaAttachment | null = cut.media_sha256
    ? {
        sha256: cut.media_sha256,
        filename: cut.media_filename,
        size_bytes: cut.media_size_bytes,
        mime_type: cut.media_mime_type,
        storage_key: cut.media_storage_key,
        preview: cut.media_preview,
      }
    : null

  async function run(label: string, action: () => Promise<void>) {
    setError(null)
    setBusy(label)
    try {
      await action()
    } catch (err) {
      setError(userFacingError(err))
    } finally {
      setBusy(null)
    }
  }

  async function handleDelete() {
    if (!window.confirm(`Delete Cut ${String(activeCut.cut_no).padStart(2, '0')}? This also removes its private prompt.`)) {
      return
    }
    await run('delete', async () => {
      await onDeleteCut(activeCut.id)
      onClose()
    })
  }

  async function flagDefect() {
    await run('defect', async () => {
      await onSetStatus(activeCut.id, 'defect', defectNote.trim() || 'Flagged during review.')
      setDefectMode(false)
    })
  }

  return (
    <div className="drawer-backdrop" role="presentation" onMouseDown={onClose}>
      <aside
        className="drawer"
        role="dialog"
        aria-modal="true"
        aria-label={`Cut ${cut.cut_no} details`}
        onMouseDown={(event) => event.stopPropagation()}
      >
        <header className="drawer-head">
          <div className="drawer-head-art">
            <CutArt
              cut={cut}
              aspectRatio={detail.project.aspect_ratio}
              compact
              mediaSrc={safeStorageSrc(cut.media_storage_key) ?? safePreviewSrc(cut.media_preview)}
            />
          </div>
          <div className="drawer-head-copy">
            <div className="drawer-kicker-row">
              <span className="kicker">
                CUT {String(cut.cut_no).padStart(2, '0')} · {model.shortLabel.toUpperCase()}
              </span>
              <StatusPill status={cut.status} small />
            </div>
            <h2>{cut.title}</h2>
            <p className="micro-copy">
              {resolution.label} · {cut.duration_sec}s · {cut.credit_cost} cr ≈ {formatUsd(usd)}
            </p>
          </div>
          <button type="button" className="icon-btn" onClick={onClose} aria-label="Close cut details">
            <IconX />
          </button>
        </header>

        <div className="drawer-body">
          {error && (
            <div className="form-error" role="alert">
              <IconAlert width={15} height={15} />
              {error}
            </div>
          )}

          {/* Action card changes with the cut state */}
          <section className={`action-card action-${cut.status}`}>
            {cut.status === 'draft' && (
              <>
                <div className="action-card-head">
                  <span className="action-icon">
                    <IconSparkles width={17} height={17} />
                  </span>
                  <div>
                    <strong>Ready to generate?</strong>
                    <p>Starting commits one attempt to the credit ledger.</p>
                  </div>
                </div>
                {isDuplicateBlocked && duplicateHit && (
                  <div className="guard-alert">
                    <IconShield width={17} height={17} />
                    <div>
                      <strong>
                        Blocked — duplicate of Cut {String(duplicateHit.cut_no).padStart(2, '0')}
                      </strong>
                      <p>
                        That cut already spent {duplicateHit.billed_credits} credits on this exact
                        fingerprint. Change the prompt, seed, or references before generating.
                      </p>
                    </div>
                  </div>
                )}
                {budgetShort && !isDuplicateBlocked && (
                  <div className="guard-alert">
                    <IconWallet width={17} height={17} />
                    <div>
                      <strong>Budget would be exceeded</strong>
                      <p>
                        This cut costs {cut.credit_cost} credits and only {Math.max(0, remaining)} remain.
                        Raise the project budget in the sidebar first.
                      </p>
                    </div>
                  </div>
                )}
                <GenerationControls
                  sandbox={sandbox}
                  busy={busy === 'generate' || busy === 'start'}
                  creditCost={cut.credit_cost}
                  disabled={isDuplicateBlocked || budgetShort}
                  onRun={(input) => run('generate', () => onRunGeneration(cut.id, input))}
                />
                <button
                  type="button"
                  className="link-btn action-alt"
                  disabled={Boolean(busy) || isDuplicateBlocked || budgetShort}
                  onClick={() => run('start', () => onStartGeneration(cut.id, 'manual'))}
                >
                  {busy === 'start' ? 'Locking…' : 'Or lock the credit and attach a file by hand'}
                </button>
                <p className="micro-copy action-note">
                  Guard: the credit lock is one conditional update, so a second click cannot start or
                  charge this cut twice.
                </p>
              </>
            )}

            {cut.status === 'generating' && (
              <>
                <div className="action-card-head">
                  <span className="action-icon action-icon-live">
                    <span className="live-spinner" />
                  </span>
                  <div>
                    <strong>Generation in flight</strong>
                    <p>
                      {cut.attempt_count} attempt{cut.attempt_count === 1 ? '' : 's'} ·{' '}
                      {cut.billed_credits} credits committed ·{' '}
                      {getGenerationProvider(cut.generation_provider)?.shortLabel ?? 'no provider yet'}.
                      A repeat start is blocked by status.
                    </p>
                  </div>
                </div>
                {!defectMode ? (
                  <div className="action-buttons">
                    <button
                      type="button"
                      className="btn btn-primary"
                      disabled={Boolean(busy)}
                      onClick={() => run('review', () => onSetStatus(cut.id, 'review'))}
                    >
                      <IconCheck width={16} height={16} />
                      {busy === 'review' ? 'Saving…' : 'Ready for review'}
                    </button>
                    <button
                      type="button"
                      className="btn btn-ghost btn-warn"
                      disabled={Boolean(busy)}
                      onClick={() => setDefectMode(true)}
                    >
                      <IconAlert width={16} height={16} />
                      Flag defect
                    </button>
                  </div>
                ) : (
                  <div className="defect-form">
                    <label className="field">
                      <span>What went wrong?</span>
                      <textarea
                        rows={2}
                        value={defectNote}
                        onChange={(event) => setDefectNote(event.target.value)}
                        placeholder="Right hand passes through the phone at 00:07…"
                        maxLength={500}
                      />
                    </label>
                    <div className="action-buttons">
                      <button type="button" className="btn btn-danger" disabled={Boolean(busy)} onClick={flagDefect}>
                        {busy === 'defect' ? 'Saving…' : 'Confirm defect'}
                      </button>
                      <button type="button" className="btn btn-ghost" onClick={() => setDefectMode(false)}>
                        Cancel
                      </button>
                    </div>
                  </div>
                )}
              </>
            )}

            {cut.status === 'review' && (
              <>
                <div className="action-card-head">
                  <span className="action-icon">
                    <IconCheck width={17} height={17} />
                  </span>
                  <div>
                    <strong>Review the generated frame</strong>
                    <p>Approve it for delivery, or flag a physics / continuity defect.</p>
                  </div>
                </div>
                {!defectMode ? (
                  <div className="action-buttons">
                    <button
                      type="button"
                      className="btn btn-primary"
                      disabled={Boolean(busy)}
                      onClick={() => run('approve', () => onSetStatus(cut.id, 'approved'))}
                    >
                      <IconCheck width={16} height={16} />
                      {busy === 'approve' ? 'Saving…' : 'Approve cut'}
                    </button>
                    <button
                      type="button"
                      className="btn btn-ghost btn-warn"
                      disabled={Boolean(busy)}
                      onClick={() => setDefectMode(true)}
                    >
                      <IconAlert width={16} height={16} />
                      Flag defect
                    </button>
                  </div>
                ) : (
                  <div className="defect-form">
                    <label className="field">
                      <span>What went wrong?</span>
                      <textarea
                        rows={2}
                        value={defectNote}
                        onChange={(event) => setDefectNote(event.target.value)}
                        placeholder="Extra hand appears at 00:09…"
                        maxLength={500}
                      />
                    </label>
                    <div className="action-buttons">
                      <button type="button" className="btn btn-danger" disabled={Boolean(busy)} onClick={flagDefect}>
                        {busy === 'defect' ? 'Saving…' : 'Confirm defect'}
                      </button>
                      <button type="button" className="btn btn-ghost" onClick={() => setDefectMode(false)}>
                        Cancel
                      </button>
                    </div>
                  </div>
                )}
              </>
            )}

            {cut.status === 'approved' && (
              <div className="action-card-head">
                <span className="action-icon action-icon-ok">
                  <IconCheck width={17} height={17} />
                </span>
                <div>
                  <strong>Approved for delivery</strong>
                  <p>
                    {cut.billed_credits} credits committed over {cut.attempt_count} attempt
                    {cut.attempt_count === 1 ? '' : 's'}. This cut is part of the production record.
                  </p>
                </div>
              </div>
            )}

            {cut.status === 'defect' && (
              <>
                <div className="action-card-head">
                  <span className="action-icon action-icon-warn">
                    <IconAlert width={17} height={17} />
                  </span>
                  <div>
                    <strong>Defect flagged</strong>
                    <p>{cut.defect_note || 'Flagged during review.'}</p>
                  </div>
                </div>
                {isDuplicateBlocked && duplicateHit && (
                  <div className="guard-alert">
                    <IconShield width={17} height={17} />
                    <div>
                      <strong>
                        Retry blocked — duplicate of Cut {String(duplicateHit.cut_no).padStart(2, '0')}
                      </strong>
                      <p>Another paid cut already uses this exact fingerprint.</p>
                    </div>
                  </div>
                )}
                {budgetShort && !isDuplicateBlocked && (
                  <div className="guard-alert">
                    <IconWallet width={17} height={17} />
                    <div>
                      <strong>Budget would be exceeded</strong>
                      <p>
                        Retrying costs {cut.credit_cost} credits and only {Math.max(0, remaining)} remain.
                      </p>
                    </div>
                  </div>
                )}
                <GenerationControls
                  sandbox={sandbox}
                  busy={busy === 'generate' || busy === 'retry'}
                  creditCost={cut.credit_cost}
                  disabled={isDuplicateBlocked || budgetShort}
                  onRun={(input) => run('generate', () => onRunGeneration(cut.id, input))}
                />
                <button
                  type="button"
                  className="link-btn action-alt"
                  disabled={Boolean(busy) || isDuplicateBlocked || budgetShort}
                  onClick={() => run('retry', () => onStartGeneration(cut.id, 'manual'))}
                >
                  {busy === 'retry' ? 'Locking…' : 'Or lock the credit and attach a file by hand'}
                </button>
                <p className="micro-copy action-note">
                  A retry is a new paid attempt. Attempts so far: {cut.attempt_count}.
                </p>
              </>
            )}
          </section>

          <section className="drawer-section">
            <div className="drawer-section-head">
              <h3>Prompt & private inputs</h3>
              <CopyButton text={cut.private.prompt} label="Copy prompt" compact />
            </div>
            <p className="prompt-full">{cut.private.prompt || 'No prompt saved.'}</p>
            {cut.private.negative_prompt && (
              <div className="negative-block">
                <span className="kicker">NEGATIVE PROMPT</span>
                <p>{cut.private.negative_prompt}</p>
              </div>
            )}
            <dl className="meta-grid">
              <div>
                <dt>Seed</dt>
                <dd className="mono">{cut.private.seed_label || '—'}</dd>
              </div>
              <div>
                <dt>References</dt>
                <dd>{cut.private.ref_label || '—'}</dd>
              </div>
              <div>
                <dt>Public excerpt</dt>
                <dd>{cut.prompt_excerpt}</dd>
              </div>
              <div>
                <dt>Private note</dt>
                <dd>{cut.private.notes || '—'}</dd>
              </div>
            </dl>
          </section>

          <section className="drawer-section">
            <div className="drawer-section-head">
              <h3>Delivered media</h3>
              <span className="micro-copy">SHA-256 on the cut &amp; in the chain</span>
            </div>
            <MediaDropzone
              media={cutMedia}
              onUpload={onUploadMedia}
              onChange={(next: MediaAttachment | null) =>
                void run('media', () => onUpdateCut(cut.id, { media: next }))
              }
              disabled={Boolean(busy)}
              compact
              label={cut.status === 'draft' ? 'Attach the rendered file (optional)' : 'Delivered file'}
              hint="Attaching or replacing a file appends a media.attached event with its SHA-256. The public proof page can then verify the exact file you delivered."
            />
          </section>

          <section className="drawer-section">
            <h3>Provenance</h3>
            <div className="provenance-row">
              <span className="micro-copy">Generation fingerprint</span>
              <code className="mono">{shortHash(cut.fingerprint, 24)}</code>
              <CopyButton text={cut.fingerprint} label="Copy full" compact />
            </div>
            <div className="provenance-row">
              <span className="micro-copy">Prompt SHA-256</span>
              <code className="mono">{shortHash(cut.prompt_hash, 24)}</code>
              <CopyButton text={cut.prompt_hash} label="Copy full" compact />
            </div>
            <div className="provenance-row">
              <span className="micro-copy">Generated by</span>
              <code className="mono">
                {getGenerationProvider(cut.generation_provider)?.label ?? 'Not recorded'}
              </code>
            </div>
            <dl className="meta-grid">
              <div>
                <dt>Attempts</dt>
                <dd>{cut.attempt_count}</dd>
              </div>
              <div>
                <dt>Billed credits</dt>
                <dd>{cut.billed_credits}</dd>
              </div>
              <div>
                <dt>Created</dt>
                <dd>{formatDateTime(cut.created_at)}</dd>
              </div>
              <div>
                <dt>Updated</dt>
                <dd>{formatDateTime(cut.updated_at)}</dd>
              </div>
            </dl>
          </section>

          <section className="drawer-section drawer-section-row">
            <label className="toggle-row toggle-row-compact">
              <input
                type="checkbox"
                checked={cut.include_in_proof}
                disabled={Boolean(busy)}
                onChange={(event) =>
                  run('proof-toggle', () =>
                    onUpdateCut(cut.id, { include_in_proof: event.target.checked }),
                  )
                }
              />
              <span>
                <strong>Include in public proof</strong>
                <small>When off, this cut disappears from the public ledger; opaque chain events keep the hash sequence intact.</small>
              </span>
            </label>
            <button
              type="button"
              className="btn btn-ghost btn-danger-text"
              disabled={Boolean(busy)}
              onClick={handleDelete}
            >
              {busy === 'delete' ? 'Deleting…' : 'Delete cut'}
            </button>
          </section>
        </div>
      </aside>
    </div>
  )
}
