import { costBreakdown, creditsToUsd, formatUsd, getModel, getResolution } from './pricing.ts'
import type { Cut, ModelId, ResolutionId } from './types'

/**
 * Hard-cap project budget guard.
 *
 * The studio has a credit budget per project. Every quote is evaluated against
 * what is *left*, not against the budget as a whole, so a run that would cross
 * the cap is blocked before it is committed — the same rule the demo adapter,
 * the Amplify adapter, and the database transition trigger enforce.
 */

export type GuardLevel = 'ok' | 'warning' | 'blocked'

export type RunQuoteInput = {
  model: ModelId | string
  resolution: ResolutionId | string
  durationSec: number
  /** Credits already committed in the project. */
  spent: number
  /** Project hard cap in credits. */
  budget: number
  /** Dollars per 100 credits in cents (project private setting). */
  centsPer100?: number
}

export type RunQuote = {
  model: string
  modelLabel: string
  resolution: string
  durationSec: number
  credits: number
  rawCredits: number
  usd: number
  budget: number
  spent: number
  remainingBefore: number
  remainingAfter: number
  /** Share of the budget consumed after this run, 0–100 (can exceed 100). */
  percentAfter: number
  level: GuardLevel
  message: string
  breakdown: { creditsPerSecond: number; multiplier: number; raw: number }
}

export function quoteRun(input: RunQuoteInput): RunQuote {
  const cents = input.centsPer100 ?? 660
  const breakdown = costBreakdown({
    model: input.model,
    resolution: input.resolution,
    durationSec: input.durationSec,
  })
  const spent = Math.max(0, Math.round(input.spent))
  const budget = Math.max(0, Math.round(input.budget))
  const remainingBefore = budget - spent
  const remainingAfter = remainingBefore - breakdown.credits
  const percentAfter =
    budget <= 0 ? (spent > 0 ? 999 : 0) : Math.min(999, Math.round(((spent + breakdown.credits) / budget) * 100))

  let level: GuardLevel = 'ok'
  let message = 'Fits inside the hard cap.'
  if (breakdown.credits > remainingBefore) {
    level = 'blocked'
    message = `Blocked: ${breakdown.credits} credits needed, ${Math.max(0, remainingBefore)} left in the hard cap.`
  } else if (remainingAfter <= budget * 0.2) {
    level = 'warning'
    message = `Fits, but only ${Math.max(0, remainingAfter)} credits (${Math.max(
      0,
      Math.round((remainingAfter / Math.max(1, budget)) * 100),
    )}%) would remain.`
  }

  return {
    model: String(input.model),
    modelLabel: getModel(String(input.model)).label,
    resolution: getResolution(String(input.resolution)).label,
    durationSec: input.durationSec,
    credits: breakdown.credits,
    rawCredits: breakdown.raw,
    usd: creditsToUsd(breakdown.credits, cents),
    budget,
    spent,
    remainingBefore,
    remainingAfter,
    percentAfter,
    level,
    message,
    breakdown: {
      creditsPerSecond: breakdown.creditsPerSecond,
      multiplier: breakdown.multiplier,
      raw: breakdown.raw,
    },
  }
}

export type ForecastRow = {
  cutId: number
  cutNo: number
  title: string
  status: Cut['status']
  credits: number
  cumulative: number
  level: GuardLevel
  reason: string
}

/**
 * Forecast the drafts that are still waiting for a generation, in cut order,
 * against the remaining cap. This answers the B2B question "can I finish this
 * episode with the budget I sold the client?" before any credit is spent.
 */
export function forecastRuns(
  cuts: Pick<Cut, 'id' | 'cut_no' | 'title' | 'status' | 'credit_cost' | 'model' | 'resolution' | 'duration_sec'>[],
  budget: number,
  centsPer100 = 660,
): { rows: ForecastRow[]; totalCredits: number; spent: number; fits: boolean } {
  const spent = cuts.reduce((sum, cut) => {
    const billed = (cut as Partial<Cut>).billed_credits
    return sum + (typeof billed === 'number' ? billed : 0)
  }, 0)
  const pending = cuts
    .filter((cut) => cut.status === 'draft' || cut.status === 'defect')
    .sort((a, b) => a.cut_no - b.cut_no)
  let cumulative = spent
  const rows: ForecastRow[] = []
  for (const cut of pending) {
    const quote = quoteRun({
      model: cut.model,
      resolution: cut.resolution,
      durationSec: cut.duration_sec,
      spent: cumulative,
      budget,
      centsPer100,
    })
    cumulative += quote.credits
    rows.push({
      cutId: cut.id,
      cutNo: cut.cut_no,
      title: cut.title,
      status: cut.status,
      credits: quote.credits,
      cumulative,
      level: quote.level,
      reason: quote.message,
    })
  }
  return {
    rows,
    totalCredits: rows.reduce((sum, row) => sum + row.credits, 0),
    spent,
    fits: rows.every((row) => row.level !== 'blocked'),
  }
}

/** Human-readable cost sentence used in the preflight panel. */
export function describeQuote(quote: RunQuote, centsPer100 = 660): string {
  return `${quote.credits} credits ≈ ${formatUsd(creditsToUsd(quote.credits, centsPer100))} · ${quote.breakdown.creditsPerSecond} cr/s × ${quote.durationSec}s × ${quote.breakdown.multiplier}×`
}
