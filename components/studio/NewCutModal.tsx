'use client'

import { useEffect, useMemo, useState, type FormEvent } from 'react'
import { IconAlert, IconCheck, IconFilm, IconPlus, IconShield } from '@/components/Icons'
import { Modal } from '@/components/studio/Modal'
import { MediaDropzone } from '@/components/studio/MediaDropzone'
import { PreflightPanel } from '@/components/studio/PreflightPanel'
import { findDuplicateHits } from '@/lib/domain'
import {
  DURATION_MAX,
  DURATION_MIN,
  MODEL_PRESETS,
  RESOLUTION_PRESETS,
  creditsToUsd,
  estimateCost,
  formatUsd,
  getModel,
  getResolution,
} from '@/lib/pricing'
import { computeFingerprint, shortHash } from '@/lib/hash'
import { userFacingError } from '@/lib/format'
import type { MediaAttachment } from '@/lib/media'
import type {
  Cut,
  CutWithPrivate,
  ModelId,
  Project,
  ResolutionId,
  CutInput,
  DuplicateHit,
} from '@/lib/types'

export function NewCutModal({
  open,
  onClose,
  project,
  creditUsdCents,
  existingCuts,
  nextNo,
  budget,
  spent,
  onSubmit,
}: {
  open: boolean
  onClose: () => void
  project: Project
  creditUsdCents: number
  existingCuts: CutWithPrivate[]
  nextNo: number
  budget?: number
  spent?: number
  onSubmit: (input: CutInput, options: { allowDuplicate?: boolean }) => Promise<Cut | void>
}) {
  const [title, setTitle] = useState('')
  const [model, setModel] = useState<ModelId>('seedance-2.5-flash')
  const [resolution, setResolution] = useState<ResolutionId>('480p')
  const [duration, setDuration] = useState(12)
  const [prompt, setPrompt] = useState('')
  const [negativePrompt, setNegativePrompt] = useState('')
  const [seedLabel, setSeedLabel] = useState('')
  const [refLabel, setRefLabel] = useState('')
  const [notes, setNotes] = useState('')
  const [includeInProof, setIncludeInProof] = useState(true)
  const [allowDuplicate, setAllowDuplicate] = useState(false)
  const [media, setMedia] = useState<MediaAttachment | null>(null)
  const [fingerprint, setFingerprint] = useState('')
  const [checking, setChecking] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    if (!open) return
    setTitle('')
    setModel('seedance-2.5-flash')
    setResolution('480p')
    setDuration(12)
    setPrompt('')
    setNegativePrompt('')
    setSeedLabel('')
    setRefLabel('')
    setNotes('')
    setIncludeInProof(true)
    setAllowDuplicate(false)
    setMedia(null)
    setFingerprint('')
    setError(null)
  }, [open])

  useEffect(() => {
    if (!open || !prompt.trim()) {
      setFingerprint('')
      setChecking(false)
      return
    }
    let alive = true
    setChecking(true)
    const timer = window.setTimeout(async () => {
      try {
        const fp = await computeFingerprint({
          prompt,
          model,
          resolution,
          durationSec: duration,
          seedLabel,
          refLabel,
        })
        if (alive) setFingerprint(fp)
      } finally {
        if (alive) setChecking(false)
      }
    }, 160)
    return () => {
      alive = false
      window.clearTimeout(timer)
    }
  }, [open, prompt, model, resolution, duration, seedLabel, refLabel])

  const duplicateHit: DuplicateHit | undefined = useMemo(() => {
    if (!fingerprint) return undefined
    return findDuplicateHits(existingCuts, fingerprint)[0]
  }, [existingCuts, fingerprint])

  useEffect(() => {
    if (!duplicateHit) setAllowDuplicate(false)
  }, [duplicateHit])

  const modelPreset = getModel(model)
  const resolutionPreset = getResolution(resolution)
  const cost = estimateCost({ model, resolution, durationSec: duration })
  const usd = creditsToUsd(cost, creditUsdCents)

  const recentCuts = useMemo(
    () =>
      existingCuts.map((cut) => ({
        id: cut.id,
        cut_no: cut.cut_no,
        title: cut.title,
        status: cut.status,
        prompt_excerpt: cut.prompt_excerpt,
        prompt_hash: cut.prompt_hash,
        billed_credits: cut.billed_credits,
        prompt: cut.private.prompt,
      })),
    [existingCuts],
  )

  const canSave =
    !busy &&
    title.trim().length > 0 &&
    prompt.trim().length >= 12 &&
    !checking &&
    (!duplicateHit || allowDuplicate)

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!canSave) return
    setError(null)
    setBusy(true)
    try {
      await onSubmit(
        {
          title: title.trim(),
          prompt: prompt.trim(),
          negative_prompt: negativePrompt.trim(),
          model,
          resolution,
          duration_sec: duration,
          seed_label: seedLabel.trim(),
          ref_label: refLabel.trim(),
          notes: notes.trim(),
          include_in_proof: includeInProof,
          credit_cost: cost,
          media,
        },
        { allowDuplicate: allowDuplicate && Boolean(duplicateHit) },
      )
    } catch (err) {
      setError(userFacingError(err))
    } finally {
      setBusy(false)
    }
  }

  return (
    <Modal
      open={open}
      onClose={onClose}
      kicker={`${project.title.toUpperCase()} · CUT ${String(nextNo).padStart(2, '0')}`}
      title="Add a storyboard cut"
      size="xl"
      footer={
        <>
          <div className="modal-foot-info">
            <span className="cost-chip">
              <strong>{cost} cr</strong>
              <span>≈ {formatUsd(usd)}</span>
            </span>
            <span className="micro-copy">
              {modelPreset.creditsPerSecond} cr/s × {duration}s × {resolutionPreset.multiplier}×
            </span>
          </div>
          <button type="button" className="btn btn-ghost" onClick={onClose} disabled={busy}>
            Cancel
          </button>
          <button type="submit" form="new-cut-form" className="btn btn-primary" disabled={!canSave}>
            <IconPlus width={16} height={16} />
            {busy ? 'Saving…' : duplicateHit && allowDuplicate ? 'Save draft anyway' : 'Add cut'}
          </button>
        </>
      }
    >
      <form id="new-cut-form" className="cut-form" onSubmit={handleSubmit}>
        {error && (
          <div className="form-error" role="alert">
            <IconAlert width={15} height={15} />
            {error}
          </div>
        )}

        <div className="cut-form-main">
          <label className="field">
            <span>Cut title</span>
            <input
              value={title}
              onChange={(event) => setTitle(event.target.value)}
              placeholder="Rooftop wide — dusk"
              maxLength={120}
              required
            />
          </label>

          <div className="cut-form-row">
            <label className="field">
              <span>Model</span>
              <select value={model} onChange={(event) => setModel(event.target.value as ModelId)}>
                {MODEL_PRESETS.map((preset) => (
                  <option key={preset.id} value={preset.id}>
                    {preset.label} · {preset.creditsPerSecond} cr/s
                  </option>
                ))}
              </select>
              <small>{modelPreset.note}</small>
            </label>

            <fieldset className="field">
              <legend>Resolution</legend>
              <div className="segmented">
                {RESOLUTION_PRESETS.map((preset) => (
                  <button
                    type="button"
                    key={preset.id}
                    className={resolution === preset.id ? 'active' : ''}
                    onClick={() => setResolution(preset.id)}
                  >
                    {preset.label}
                  </button>
                ))}
              </div>
              <small>{resolutionPreset.note}</small>
            </fieldset>
          </div>

          <div className="field">
            <div className="field-head">
              <span>Duration</span>
              <span className="mono duration-value">{duration}s</span>
            </div>
            <input
              type="range"
              min={DURATION_MIN}
              max={DURATION_MAX}
              step={1}
              value={duration}
              onChange={(event) => setDuration(Number(event.target.value))}
              aria-label="Duration in seconds"
            />
            <div className="duration-ticks" aria-hidden="true">
              <span>{DURATION_MIN}s</span>
              <span>12s</span>
              <span>{DURATION_MAX}s</span>
            </div>
          </div>

          <label className="field">
            <span>Prompt</span>
            <textarea
              rows={5}
              value={prompt}
              onChange={(event) => setPrompt(event.target.value)}
              placeholder="Describe the shot, camera movement, lighting, continuity references, and duration…"
              maxLength={4000}
              required
            />
            <small className="field-counter">{prompt.length} / 4000</small>
          </label>

          <label className="field">
            <span>Negative prompt</span>
            <textarea
              rows={2}
              value={negativePrompt}
              onChange={(event) => setNegativePrompt(event.target.value)}
              placeholder="no extra hands, no warped face, no text overlays"
              maxLength={2000}
            />
          </label>

          <div className="cut-form-row">
            <label className="field">
              <span>Seed label</span>
              <input
                value={seedLabel}
                onChange={(event) => setSeedLabel(event.target.value)}
                placeholder="seed-8a21"
                maxLength={80}
              />
            </label>
            <label className="field">
              <span>Reference pack</span>
              <input
                value={refLabel}
                onChange={(event) => setRefLabel(event.target.value)}
                placeholder="char-sheet-chaerin-v3"
                maxLength={160}
              />
            </label>
          </div>

          <label className="field">
            <span>Private note</span>
            <input
              value={notes}
              onChange={(event) => setNotes(event.target.value)}
              placeholder="Continuity note for you only"
              maxLength={200}
            />
          </label>

          <MediaDropzone
            media={media}
            onChange={setMedia}
            compact
            label="Generated media (optional)"
            hint="Attach the rendered frame or clip now, or later from the cut drawer. Its SHA-256 is recorded on the cut and in the chain."
          />
        </div>

        <aside className="cut-form-aside">
          <div className="guard-card">
            <div className="guard-head">
              <span className="guard-icon">
                <IconShield width={18} height={18} />
              </span>
              <div>
                <p className="kicker">DUPLICATE GUARD</p>
                <strong>Live fingerprint</strong>
              </div>
            </div>
            <div className="fp-box">
              <span className="micro-copy">Prompt + model + resolution + duration + seed + refs</span>
              <code className="mono">
                {checking ? 'computing…' : fingerprint ? shortHash(fingerprint, 20) : '—'}
              </code>
            </div>

            {duplicateHit ? (
              <div className="guard-alert" role="alert">
                <IconAlert width={17} height={17} />
                <div>
                  <strong>Possible duplicate of Cut {String(duplicateHit.cut_no).padStart(2, '0')}</strong>
                  <p>
                    “{duplicateHit.title}” is already {duplicateHit.status} and spent{' '}
                    {duplicateHit.billed_credits} credits on this exact fingerprint.
                  </p>
                </div>
              </div>
            ) : (
              <div className="guard-ok">
                <IconCheck width={16} height={16} />
                <span>
                  {prompt.trim().length > 0 && !checking
                    ? 'No paid cut has this fingerprint.'
                    : 'Start typing a prompt to check.'}
                </span>
              </div>
            )}

            {duplicateHit && (
              <label className="check-row">
                <input
                  type="checkbox"
                  checked={allowDuplicate}
                  onChange={(event) => setAllowDuplicate(event.target.checked)}
                />
                <span>
                  I understand — save as a <strong>draft only</strong>. The guard will still block
                  starting it while the other cut remains paid.
                </span>
              </label>
            )}
          </div>

          <PreflightPanel
            inputs={{
              prompt,
              negativePrompt,
              model,
              resolution,
              durationSec: duration,
              aspectRatio: project.aspect_ratio,
              seedLabel,
              refLabel,
            }}
            recentCuts={recentCuts}
            budget={budget}
            spent={spent}
            centsPer100={creditUsdCents}
          />

          <div className="cost-card">
            <div className="cost-head">
              <IconFilm width={17} height={17} />
              <span>Cost preview</span>
            </div>
            <div className="cost-big">
              <strong>{cost}</strong>
              <span>credits</span>
            </div>
            <p className="micro-copy">
              {formatUsd(usd)} at 100 credits = {formatUsd(creditsToUsd(100, creditUsdCents))}. This is
              committed only when you press <em>Start generation</em>.
            </p>
            <div className="cost-row">
              <span>{modelPreset.label}</span>
              <span className="mono">{modelPreset.creditsPerSecond} cr/s</span>
            </div>
            <div className="cost-row">
              <span>{resolutionPreset.label} multiplier</span>
              <span className="mono">× {resolutionPreset.multiplier}</span>
            </div>
            <div className="cost-row">
              <span>Duration</span>
              <span className="mono">{duration}s</span>
            </div>
          </div>

          <label className="toggle-row">
            <input
              type="checkbox"
              checked={includeInProof}
              onChange={(event) => setIncludeInProof(event.target.checked)}
            />
            <span>
              <strong>Include in public proof</strong>
              <small>Full prompts stay private even when a cut is included.</small>
            </span>
          </label>
        </aside>
      </form>
    </Modal>
  )
}
