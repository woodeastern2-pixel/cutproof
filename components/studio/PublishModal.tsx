'use client'

import { useEffect, useState, type FormEvent } from 'react'
import { IconAlert, IconExternal, IconLink, IconLock, IconShield } from '@/components/Icons'
import { Modal } from '@/components/studio/Modal'
import { CopyButton } from '@/components/studio/ui'
import { randomSuffix, slugify, userFacingError } from '@/lib/format'
import type { Project } from '@/lib/types'

export function PublishModal({
  open,
  project,
  onClose,
  onPublish,
  onUnpublish,
}: {
  open: boolean
  project: Project
  onClose: () => void
  onPublish: (summary: string, slug: string) => Promise<void>
  onUnpublish: () => Promise<void>
}) {
  const [summary, setSummary] = useState(project.proof_summary)
  const [slug, setSlug] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    if (!open) return
    setSummary(project.proof_summary)
    setSlug(`${slugify(project.title).slice(0, 48) || 'production'}-${randomSuffix(6)}`)
    setError(null)
  }, [open, project.id, project.proof_summary, project.title])

  const publicUrl =
    typeof window !== 'undefined' && project.public_slug
      ? `${window.location.origin}/proof/${project.public_slug}`
      : ''

  async function handlePublish(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setError(null)
    const cleanSlug = slugify(slug)
    if (cleanSlug.length < 3) {
      setError('The proof URL needs at least 3 letters or digits.')
      return
    }
    setBusy(true)
    try {
      await onPublish(summary.trim(), cleanSlug)
    } catch (err) {
      setError(userFacingError(err))
    } finally {
      setBusy(false)
    }
  }

  async function handleUnpublish() {
    if (!window.confirm('Unpublish this proof page? The public link will stop working immediately.')) return
    setError(null)
    setBusy(true)
    try {
      await onUnpublish()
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
      kicker="READ-ONLY PUBLIC RECORD"
      title={project.is_public ? 'Proof page is live' : 'Publish a proof page'}
      size="lg"
    >
      {project.is_public && project.public_slug ? (
        <div className="publish-live">
          <div className="publish-success">
            <span className="seal-mini">
              <IconLink width={18} height={18} />
            </span>
            <div>
              <strong>The public proof is live</strong>
              <p>Anyone with this link can read the production record. Private prompts and budgets stay behind RLS.</p>
            </div>
          </div>
          <div className="url-box">
            <code>{publicUrl}</code>
            <CopyButton text={publicUrl} label="Copy link" compact />
          </div>
          <div className="publish-actions">
            <a className="btn btn-primary" href={`/proof/${project.public_slug}`} target="_blank" rel="noreferrer">
              <IconExternal width={16} height={16} />
              Open proof page
            </a>
            <button type="button" className="btn btn-ghost btn-danger-text" onClick={handleUnpublish} disabled={busy}>
              {busy ? 'Working…' : 'Unpublish'}
            </button>
          </div>
          <div className="privacy-note">
            <IconLock width={15} height={15} />
            <p>
              Anonymous Data API reads are limited by PostgreSQL RLS to this project&apos;s public row,
              cuts with <code>include_in_proof = true</code>, and opaque chain events. Full prompts live in
              <code> cut_private</code> with no anonymous grant.
            </p>
          </div>
        </div>
      ) : (
        <form className="publish-form" onSubmit={handlePublish}>
          {error && (
            <div className="form-error" role="alert">
              <IconAlert width={15} height={15} />
              {error}
            </div>
          )}
          <label className="field">
            <span>Public proof address</span>
            <div className="slug-input">
              <span>/proof/</span>
              <input
                value={slug}
                onChange={(event) => setSlug(event.target.value.toLowerCase())}
                maxLength={80}
                pattern="[a-z0-9]+(-[a-z0-9]+)*"
                required
              />
            </div>
            <small>Lowercase letters, numbers, and hyphens. This becomes the shareable URL.</small>
          </label>
          <label className="field">
            <span>Public summary</span>
            <textarea
              rows={4}
              value={summary}
              onChange={(event) => setSummary(event.target.value)}
              placeholder="What this production is, and what the proof record covers."
              maxLength={500}
            />
            <small>Shown at the top of the proof page. Avoid confidential client details.</small>
          </label>

          <div className="privacy-note">
            <IconShield width={16} height={16} />
            <p>
              Publishing exposes only the project title, format, summary, included cuts, credit totals,
              and hash-chain events. It never exposes full prompts, budgets, due dates, internal notes,
              or excluded cuts.
            </p>
          </div>

          <div className="publish-actions">
            <button type="submit" className="btn btn-primary" disabled={busy}>
              <IconLink width={16} height={16} />
              {busy ? 'Publishing…' : 'Publish read-only proof'}
            </button>
            <button type="button" className="btn btn-ghost" onClick={onClose} disabled={busy}>
              Cancel
            </button>
          </div>
        </form>
      )}
    </Modal>
  )
}
