import type { Cut, CutStatus, DuplicateHit } from './types'

/** Cuts that have already consumed credits can block an identical new generation. */
export function isPaidCut(cut: Pick<Cut, 'billed_credits' | 'status'>): boolean {
  return cut.billed_credits > 0 || ['generating', 'review', 'approved', 'defect'].includes(cut.status)
}

export function findDuplicateHits(
  cuts: Cut[],
  fingerprint: string,
  excludeCutId?: number,
): DuplicateHit[] {
  return cuts
    .filter(
      (cut) =>
        cut.id !== excludeCutId &&
        cut.fingerprint === fingerprint &&
        isPaidCut(cut),
    )
    .map((cut) => ({
      id: cut.id,
      cut_no: cut.cut_no,
      title: cut.title,
      status: cut.status,
      billed_credits: cut.billed_credits,
    }))
    .sort((a, b) => a.cut_no - b.cut_no)
}

export function countDuplicateRisks(cuts: Pick<Cut, 'id' | 'fingerprint' | 'billed_credits' | 'status'>[]): number {
  return cuts.filter((cut) => {
    if (isPaidCut(cut)) return false
    return cuts.some((other) => other.id !== cut.id && other.fingerprint === cut.fingerprint && isPaidCut(other))
  }).length
}

export function sumBilled(cuts: Pick<Cut, 'billed_credits'>[]): number {
  return cuts.reduce((total, cut) => total + cut.billed_credits, 0)
}

export function nextCutNo(cuts: Pick<Cut, 'cut_no'>[]): number {
  return cuts.reduce((max, cut) => Math.max(max, cut.cut_no), 0) + 1
}

export const ALLOWED_TRANSITIONS: Record<CutStatus, CutStatus[]> = {
  draft: ['generating'],
  generating: ['review', 'defect'],
  review: ['approved', 'defect'],
  approved: [],
  defect: ['generating'],
}

export function canTransition(from: CutStatus, to: CutStatus): boolean {
  return ALLOWED_TRANSITIONS[from].includes(to)
}

export function statusCounts(cuts: Pick<Cut, 'status'>[]): Record<CutStatus, number> {
  const counts: Record<CutStatus, number> = {
    draft: 0,
    generating: 0,
    review: 0,
    approved: 0,
    defect: 0,
  }
  for (const cut of cuts) counts[cut.status] += 1
  return counts
}

export function budgetState(budget: number, spent: number) {
  const ratio = budget <= 0 ? (spent > 0 ? 1 : 0) : spent / budget
  const percent = Math.min(999, Math.round(ratio * 100))
  const remaining = budget - spent
  const level: 'ok' | 'warning' | 'over' =
    remaining < 0 ? 'over' : ratio >= 0.75 ? 'warning' : 'ok'
  return { ratio, percent, remaining, level }
}
