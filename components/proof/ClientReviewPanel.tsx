'use client'

import { useMemo, useState, type FormEvent } from 'react'
import { IconAlert, IconCheck, IconShield } from '@/components/Icons'
import { formatDateTime } from '@/lib/format'
import { userFacingError } from '@/lib/format'
import type { ClientReview, Cut, ReviewInput, ReviewStatus } from '@/lib/types'

const STATUS_COPY: Record<ReviewStatus, string> = {
  approved: 'Approved',
  revision_requested: 'Revision requested',
}

/**
 * Client review & sign-off on the public proof page.
 *
 * The visitor is a client or contest organiser, not a studio user, so this is
 * the one write the public record accepts. It is an append-only insert: the
 * database resolves the studio owner, appends a `review.submitted` event to the
 * hash chain, and refuses updates or deletes. The history below is therefore a
 * permanent part of the certificate.
 */
export function ClientReviewPanel({
  projectId,
  slug,
  cuts,
  reviews,
  onSubmit,
}: {
  projectId: number
  slug: string
  cuts: Cut[]
  reviews: ClientReview[]
  onSubmit: (input: ReviewInput) => Promise<ClientReview>
}) {
  const [reviewerName, setReviewerName] = useState('')
  const [reviewerOrg, setReviewerOrg] = useState('')
  const [status, setStatus] = useState<ReviewStatus>('approved')
  const [cutId, setCutId] = useState<string>('')
  const [comment, setComment] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [done, setDone] = useState(false)

  const cutNoById = useMemo(() => new Map(cuts.map((cut) => [cut.id, cut.cut_no])), [cuts])

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setError(null)
    if (!reviewerName.trim()) {
      setError('Add your name so the studio knows who signed off.')
      return
    }
    setBusy(true)
    try {
      await onSubmit({
        project_id: projectId,
        cut_id: cutId ? Number(cutId) : null,
        reviewer_name: reviewerName,
        reviewer_org: reviewerOrg,
        status,
        comment,
        slug,
      })
      setReviewerName('')
      setReviewerOrg('')
      setStatus('approved')
      setCutId('')
      setComment('')
      setDone(true)
      window.setTimeout(() => setDone(false), 6000)
    } catch (err) {
      setError(userFacingError(err))
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="review-panel">
      <div className="review-grid">
        <form className="review-form" onSubmit={submit}>
          <div className="review-form-head">
            <span className="guard-icon">
              <IconShield width={17} height={17} />
            </span>
            <div>
              <p className="kicker">CLIENT SIGN-OFF</p>
              <strong>Record your decision</strong>
            </div>
          </div>

          <div className="review-row">
            <label className="field">
              <span>Your name</span>
              <input
                value={reviewerName}
                onChange={(event) => setReviewerName(event.target.value)}
                placeholder="Mina Park"
                maxLength={80}
                required
              />
            </label>
            <label className="field">
              <span>Company (optional)</span>
              <input
                value={reviewerOrg}
                onChange={(event) => setReviewerOrg(event.target.value)}
                placeholder="Lumen Reels"
                maxLength={120}
              />
            </label>
          </div>

          <div className="review-row">
            <label className="field">
              <span>Decision</span>
              <select value={status} onChange={(event) => setStatus(event.target.value as ReviewStatus)}>
                <option value="approved">Approved</option>
                <option value="revision_requested">Revision requested</option>
              </select>
            </label>
            <label className="field">
              <span>Cut (optional)</span>
              <select value={cutId} onChange={(event) => setCutId(event.target.value)}>
                <option value="">Whole episode</option>
                {cuts.map((cut) => (
                  <option key={cut.id} value={cut.id}>
                    Cut {String(cut.cut_no).padStart(2, '0')} · {cut.title}
                  </option>
                ))}
              </select>
            </label>
          </div>

          <label className="field">
            <span>Comment</span>
            <textarea
              rows={3}
              value={comment}
              onChange={(event) => setComment(event.target.value)}
              placeholder="Cuts 01–02 approved. Re-time the turn at 00:04 before delivery."
              maxLength={1000}
            />
          </label>

          {error && (
            <div className="form-error" role="alert">
              <IconAlert width={15} height={15} />
              {error}
            </div>
          )}
          {done && (
            <div className="review-done" role="status">
              <IconCheck width={15} height={15} />
              Sign-off recorded in the hash chain.
            </div>
          )}

          <button type="submit" className="btn btn-primary" disabled={busy}>
            {busy ? 'Recording…' : 'Submit sign-off'}
          </button>
          <p className="micro-copy review-fineprint">
            Sign-offs are append-only and enter the same SHA-256 chain as every production event. No account
            is needed; the studio owner is resolved by the database, never supplied by you.
          </p>
        </form>

        <div className="review-history">
          <div className="review-history-head">
            <strong>Review history</strong>
            <span className="mono">{reviews.length} record{reviews.length === 1 ? '' : 's'}</span>
          </div>
          {reviews.length === 0 ? (
            <p className="cert-empty">No client sign-off has been recorded yet.</p>
          ) : (
            <ul className="review-list">
              {[...reviews].reverse().map((review) => (
                <li key={review.id} className={`review-item review-${review.status}`}>
                  <div className="review-item-head">
                    <span className="review-avatar">{(review.reviewer_name || '?').slice(0, 1).toUpperCase()}</span>
                    <div>
                      <strong>{review.reviewer_name}</strong>
                      <span className="micro-copy">
                        {review.reviewer_org ? `${review.reviewer_org} · ` : ''}
                        {review.cut_id ? `Cut ${String(cutNoById.get(review.cut_id) ?? '—').padStart(2, '0')} · ` : 'Whole episode · '}
                        {formatDateTime(review.created_at)}
                      </span>
                    </div>
                    <span className={`review-badge review-badge-${review.status}`}>
                      {review.status === 'approved' ? <IconCheck width={12} height={12} /> : <IconAlert width={12} height={12} />}
                      {STATUS_COPY[review.status]}
                    </span>
                  </div>
                  {review.comment && <p className="review-comment">{review.comment}</p>}
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>
    </div>
  )
}
