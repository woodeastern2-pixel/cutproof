'use client'

import { useState, type FormEvent } from 'react'
import { IconAlert, IconPlus } from '@/components/Icons'
import { Modal } from '@/components/studio/Modal'
import { userFacingError } from '@/lib/format'
import type { AspectRatio, CreateProjectInput, ProjectKind } from '@/lib/types'

const KINDS: { id: ProjectKind; label: string }[] = [
  { id: 'short-drama', label: 'Short drama' },
  { id: 'webtoon', label: 'Webtoon' },
  { id: 'ad', label: 'Commercial' },
  { id: 'other', label: 'Other' },
]

const RATIOS: AspectRatio[] = ['9:16', '4:5', '16:9', '1:1']

export function NewProjectModal({
  open,
  onClose,
  onSubmit,
}: {
  open: boolean
  onClose: () => void
  onSubmit: (input: CreateProjectInput) => Promise<void>
}) {
  const [title, setTitle] = useState('')
  const [clientName, setClientName] = useState('')
  const [kind, setKind] = useState<ProjectKind>('short-drama')
  const [aspectRatio, setAspectRatio] = useState<AspectRatio>('9:16')
  const [budget, setBudget] = useState(240)
  const [cents, setCents] = useState(660)
  const [dueDate, setDueDate] = useState('')
  const [summary, setSummary] = useState('')
  const [notes, setNotes] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  function reset() {
    setTitle('')
    setClientName('')
    setKind('short-drama')
    setAspectRatio('9:16')
    setBudget(240)
    setCents(660)
    setDueDate('')
    setSummary('')
    setNotes('')
    setError(null)
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setError(null)
    if (!title.trim()) {
      setError('Give the project a title.')
      return
    }
    setBusy(true)
    try {
      await onSubmit({
        title: title.trim(),
        client_name: clientName.trim(),
        kind,
        aspect_ratio: aspectRatio,
        budget_credits: Math.max(0, Math.round(budget)),
        credit_usd_cents: Math.max(0, Math.round(cents)),
        due_date: dueDate || null,
        proof_summary: summary.trim(),
        notes: notes.trim(),
      })
      reset()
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
      kicker="NEW PRODUCTION"
      title="Open a project board"
      size="lg"
      footer={
        <>
          <button type="button" className="btn btn-ghost" onClick={onClose} disabled={busy}>
            Cancel
          </button>
          <button type="submit" form="new-project-form" className="btn btn-primary" disabled={busy}>
            <IconPlus width={16} height={16} />
            {busy ? 'Opening…' : 'Create project'}
          </button>
        </>
      }
    >
      <form id="new-project-form" className="form-grid" onSubmit={handleSubmit}>
        {error && (
          <div className="form-error form-span" role="alert">
            <IconAlert width={15} height={15} />
            {error}
          </div>
        )}

        <label className="field form-span">
          <span>Project title</span>
          <input
            value={title}
            onChange={(event) => setTitle(event.target.value)}
            placeholder="EP09 · The Last Message"
            maxLength={120}
            required
          />
        </label>

        <label className="field">
          <span>Client / slate</span>
          <input
            value={clientName}
            onChange={(event) => setClientName(event.target.value)}
            placeholder="Short drama · Studio slate"
            maxLength={120}
          />
        </label>

        <label className="field">
          <span>Format</span>
          <select value={kind} onChange={(event) => setKind(event.target.value as ProjectKind)}>
            {KINDS.map((item) => (
              <option key={item.id} value={item.id}>
                {item.label}
              </option>
            ))}
          </select>
        </label>

        <fieldset className="field field-span">
          <legend>Aspect ratio</legend>
          <div className="segmented">
            {RATIOS.map((ratio) => (
              <button
                type="button"
                key={ratio}
                className={aspectRatio === ratio ? 'active' : ''}
                onClick={() => setAspectRatio(ratio)}
              >
                {ratio}
              </button>
            ))}
          </div>
        </fieldset>

        <label className="field">
          <span>Credit budget</span>
          <input
            type="number"
            min={0}
            max={1000000}
            value={budget}
            onChange={(event) => setBudget(Number(event.target.value) || 0)}
          />
          <small>Total generation credits allowed for this project.</small>
        </label>

        <label className="field">
          <span>USD per 100 credits</span>
          <input
            type="number"
            min={0}
            max={100000}
            step={1}
            value={cents}
            onChange={(event) => setCents(Number(event.target.value) || 0)}
          />
          <small>660 = $6.60 per 100 credits (VAT included).</small>
        </label>

        <label className="field">
          <span>Delivery due date</span>
          <input type="date" value={dueDate} onChange={(event) => setDueDate(event.target.value)} />
        </label>

        <label className="field">
          <span>Internal note</span>
          <input
            value={notes}
            onChange={(event) => setNotes(event.target.value)}
            placeholder="Keep 480p Seedance for drafts"
            maxLength={200}
          />
        </label>

        <label className="field form-span">
          <span>Public proof summary</span>
          <textarea
            rows={3}
            value={summary}
            onChange={(event) => setSummary(event.target.value)}
            placeholder="What this production is and what the proof record covers."
            maxLength={500}
          />
          <small>Shown on the public proof page once you publish it.</small>
        </label>
      </form>
    </Modal>
  )
}
