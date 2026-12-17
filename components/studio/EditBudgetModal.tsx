'use client'

import { useEffect, useState, type FormEvent } from 'react'
import { IconAlert, IconWallet } from '@/components/Icons'
import { Modal } from '@/components/studio/Modal'
import { userFacingError } from '@/lib/format'
import type { ProjectPrivatePatch } from '@/lib/types'

export function EditBudgetModal({
  open,
  onClose,
  budget,
  centsPer100,
  dueDate,
  notes,
  spent,
  onSave,
}: {
  open: boolean
  onClose: () => void
  budget: number
  centsPer100: number
  dueDate: string | null
  notes: string
  spent: number
  onSave: (patch: ProjectPrivatePatch) => Promise<void>
}) {
  const [budgetValue, setBudgetValue] = useState(budget)
  const [cents, setCents] = useState(centsPer100)
  const [due, setDue] = useState(dueDate ?? '')
  const [note, setNote] = useState(notes)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    if (!open) return
    setBudgetValue(budget)
    setCents(centsPer100)
    setDue(dueDate ?? '')
    setNote(notes)
    setError(null)
  }, [open, budget, centsPer100, dueDate, notes])

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setError(null)
    if (budgetValue < 0 || !Number.isFinite(budgetValue)) {
      setError('Budget must be zero or more credits.')
      return
    }
    setBusy(true)
    try {
      await onSave({
        budget_credits: Math.round(budgetValue),
        credit_usd_cents: Math.max(0, Math.round(cents)),
        due_date: due || null,
        notes: note.trim(),
      })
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
      kicker="PRIVATE PROJECT SETTINGS"
      title="Edit credit budget"
      size="md"
      footer={
        <>
          <button type="button" className="btn btn-ghost" onClick={onClose} disabled={busy}>
            Cancel
          </button>
          <button type="submit" form="edit-budget-form" className="btn btn-primary" disabled={busy}>
            <IconWallet width={16} height={16} />
            {busy ? 'Saving…' : 'Save budget'}
          </button>
        </>
      }
    >
      <form id="edit-budget-form" className="form-grid" onSubmit={handleSubmit}>
        {error && (
          <div className="form-error form-span" role="alert">
            <IconAlert width={15} height={15} />
            {error}
          </div>
        )}
        <label className="field">
          <span>Total credit budget</span>
          <input
            type="number"
            min={0}
            max={1000000}
            value={budgetValue}
            onChange={(event) => setBudgetValue(Number(event.target.value) || 0)}
          />
          <small>Already committed: {spent} credits.</small>
        </label>
        <label className="field">
          <span>USD cents per 100 credits</span>
          <input
            type="number"
            min={0}
            max={100000}
            value={cents}
            onChange={(event) => setCents(Number(event.target.value) || 0)}
          />
          <small>660 = $6.60 per 100 credits.</small>
        </label>
        <label className="field">
          <span>Delivery due date</span>
          <input type="date" value={due} onChange={(event) => setDue(event.target.value)} />
        </label>
        <label className="field form-span">
          <span>Private notes</span>
          <textarea
            rows={2}
            value={note}
            onChange={(event) => setNote(event.target.value)}
            maxLength={300}
            placeholder="Internal reminders, rate assumptions, client constraints…"
          />
        </label>
      </form>
    </Modal>
  )
}
