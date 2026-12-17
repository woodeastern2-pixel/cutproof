import type { ModelId, ResolutionId } from './types'

export type ModelPreset = {
  id: ModelId
  label: string
  shortLabel: string
  vendor: string
  /** Credits per second at the 480p base resolution. */
  creditsPerSecond: number
  note: string
  color: string
}

/**
 * Studio rate card. These are editable planning assumptions, not vendor quotes.
 * Seedance 2.5 Flash at 480p uses 2 credits/sec, the lowest-cost combination
 * used for the studio's actual short-drama workflow.
 *
 * Every preset prices one second of output at the 480p base resolution; the
 * resolution multiplier is applied on top (see RESOLUTION_PRESETS). Amounts are
 * whole credits, rounded at the end, so the same inputs always quote the same
 * number on the client, in the adapters, and in the tests.
 */
export const MODEL_PRESETS: ModelPreset[] = [
  {
    id: 'seedance-2.5-flash',
    label: 'Seedance 2.5 Flash',
    shortLabel: 'Seedance Flash',
    vendor: 'ByteDance',
    creditsPerSecond: 2,
    note: 'Lowest cost · reference preserving',
    color: '#c8f169',
  },
  {
    id: 'seedance-2.0-mini',
    label: 'Seedance 2.0 Mini',
    shortLabel: 'Seedance Mini',
    vendor: 'ByteDance',
    creditsPerSecond: 1.2,
    note: 'Cheapest drafts · shorter continuity window',
    color: '#a8e05f',
  },
  {
    id: 'kling-1.6',
    label: 'Kling 1.6',
    shortLabel: 'Kling 1.6',
    vendor: 'Kuaishou',
    creditsPerSecond: 2.5,
    note: 'Character consistency · mid rate',
    color: '#d8b4fe',
  },
  {
    id: 'kling-2.1-pro',
    label: 'Kling 2.1 Pro',
    shortLabel: 'Kling 2.1',
    vendor: 'Kuaishou',
    creditsPerSecond: 3.5,
    note: 'Character consistency · pro rate',
    color: '#c4a2f0',
  },
  {
    id: 'runway-gen4-turbo',
    label: 'Runway Gen-4',
    shortLabel: 'Runway Gen-4',
    vendor: 'Runway',
    creditsPerSecond: 5,
    note: 'Strong motion · premium rate',
    color: '#ff9d6c',
  },
  {
    id: 'nano-banana',
    label: 'Nano Banana',
    shortLabel: 'Nano Banana',
    vendor: 'Google',
    creditsPerSecond: 1.5,
    note: 'Keyframe stills · image-to-video source',
    color: '#ffd479',
  },
  {
    id: 'veo-3-fast',
    label: 'Veo 3 Fast',
    shortLabel: 'Veo 3 Fast',
    vendor: 'Google',
    creditsPerSecond: 4,
    note: 'Fast draft · balanced rate',
    color: '#7dd3fc',
  },
  {
    id: 'manual',
    label: 'Manual rate',
    shortLabel: 'Manual',
    vendor: 'Custom',
    creditsPerSecond: 1,
    note: 'Generic placeholder rate',
    color: '#a3a8a0',
  },
]

export type ResolutionPreset = {
  id: ResolutionId
  label: string
  multiplier: number
  note: string
}

export const RESOLUTION_PRESETS: ResolutionPreset[] = [
  { id: '480p', label: '480p', multiplier: 1, note: 'Base rate' },
  { id: '720p', label: '720p', multiplier: 1.5, note: '1.5× rate' },
  { id: '1080p', label: '1080p', multiplier: 2.5, note: '2.5× rate' },
]

export const DURATION_MIN = 3
export const DURATION_MAX = 30

/** The rate used for project budgets is credits → dollar at 100 credits = cents. */
export const DEFAULT_CENTS_PER_100_CREDITS = 660

export function getModel(model: string): ModelPreset {
  return MODEL_PRESETS.find((preset) => preset.id === model) ?? MODEL_PRESETS[MODEL_PRESETS.length - 1]
}

export function getResolution(resolution: string): ResolutionPreset {
  return RESOLUTION_PRESETS.find((preset) => preset.id === resolution) ?? RESOLUTION_PRESETS[0]
}

export type CostInput = {
  model: string
  resolution: string
  durationSec: number
}

export function estimateCost(input: CostInput): number {
  const model = getModel(input.model)
  const resolution = getResolution(input.resolution)
  const raw = model.creditsPerSecond * input.durationSec * resolution.multiplier
  return Math.max(0, Math.round(raw))
}

/**
 * Exact (unrounded) credit figure, used by the cost guard to explain a quote:
 * `2 cr/s × 12 s × 1.5 = 36 credits`.
 */
export function rawCost(input: CostInput): number {
  const model = getModel(input.model)
  const resolution = getResolution(input.resolution)
  return Math.max(0, model.creditsPerSecond * input.durationSec * resolution.multiplier)
}

export function costBreakdown(input: CostInput): {
  creditsPerSecond: number
  durationSec: number
  multiplier: number
  raw: number
  credits: number
} {
  const model = getModel(input.model)
  const resolution = getResolution(input.resolution)
  const raw = rawCost(input)
  return {
    creditsPerSecond: model.creditsPerSecond,
    durationSec: input.durationSec,
    multiplier: resolution.multiplier,
    raw,
    credits: Math.max(0, Math.round(raw)),
  }
}

export function formatCredits(credits: number): string {
  return `${new Intl.NumberFormat('en-US', { maximumFractionDigits: 1 }).format(credits)} cr`
}

export function creditsToUsd(credits: number, centsPer100Credits = 660): number {
  return (credits / 100) * (centsPer100Credits / 100)
}

export function formatUsd(amount: number): string {
  return new Intl.NumberFormat('en-US', {
    style: 'currency',
    currency: 'USD',
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(amount)
}
