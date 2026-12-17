'use client'

import { useEffect, useRef, useState } from 'react'
import { IconAlert, IconCheck, IconShield, IconSparkles } from '@/components/Icons'
import { analyzePrompt, mergeLlmFindings, type PreflightResult, type RecentCut } from '@/lib/preflight'
import type { ModelId, ResolutionId } from '@/lib/types'
import { formatUsd } from '@/lib/pricing'

export type PreflightInputs = {
  prompt: string
  negativePrompt: string
  model: ModelId
  resolution: ResolutionId
  durationSec: number
  aspectRatio: string
  seedLabel: string
  refLabel: string
}

const LEVEL_COPY = {
  clear: { label: 'Clear to run', className: 'preflight-clear' },
  caution: { label: 'Read before you spend', className: 'preflight-caution' },
  stop: { label: 'Blocked by preflight', className: 'preflight-stop' },
} as const

const SEVERITY_ICON = {
  block: IconAlert,
  warn: IconAlert,
  info: IconCheck,
} as const

/**
 * Prompt preflight panel.
 *
 * Runs the local heuristic engine on every keystroke (debounced) and offers an
 * optional server-side deep check. Both are advisory: the hard cap is enforced
 * again at *Start generation*, in the adapter and by the database trigger.
 */
export function PreflightPanel({
  inputs,
  recentCuts,
  budget,
  spent,
  centsPer100,
  onResult,
  compact = false,
}: {
  inputs: PreflightInputs
  recentCuts: RecentCut[]
  budget?: number
  spent?: number
  centsPer100?: number
  onResult?: (result: PreflightResult | null) => void
  compact?: boolean
}) {
  const [result, setResult] = useState<PreflightResult | null>(null)
  const [running, setRunning] = useState(false)
  const [deepBusy, setDeepBusy] = useState(false)
  const [deepNote, setDeepNote] = useState<string | null>(null)
  const [deepError, setDeepError] = useState<string | null>(null)
  const onResultRef = useRef(onResult)

  useEffect(() => {
    onResultRef.current = onResult
  }, [onResult])

  useEffect(() => {
    let alive = true
    if (inputs.prompt.trim().length < 3) {
      setResult(null)
      onResultRef.current?.(null)
      return
    }
    setRunning(true)
    const timer = window.setTimeout(async () => {
      try {
        const next = await analyzePrompt(
          {
            prompt: inputs.prompt,
            negativePrompt: inputs.negativePrompt,
            model: inputs.model,
            resolution: inputs.resolution,
            durationSec: inputs.durationSec,
            aspectRatio: inputs.aspectRatio,
            seedLabel: inputs.seedLabel,
            refLabel: inputs.refLabel,
            budget,
            spent,
            centsPer100,
          },
          recentCuts,
        )
        if (alive) {
          setResult(next)
          onResultRef.current?.(next)
        }
      } finally {
        if (alive) setRunning(false)
      }
    }, 260)
    return () => {
      alive = false
      window.clearTimeout(timer)
    }
  }, [
    inputs.prompt,
    inputs.negativePrompt,
    inputs.model,
    inputs.resolution,
    inputs.durationSec,
    inputs.aspectRatio,
    inputs.seedLabel,
    inputs.refLabel,
    budget,
    spent,
    centsPer100,
    recentCuts,
  ])

  async function runDeep() {
    setDeepBusy(true)
    setDeepError(null)
    try {
      const response = await fetch('/api/preflight', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          prompt: inputs.prompt,
          negative_prompt: inputs.negativePrompt,
          model: inputs.model,
          resolution: inputs.resolution,
          duration_sec: inputs.durationSec,
          aspect_ratio: inputs.aspectRatio,
          seed_label: inputs.seedLabel,
          ref_label: inputs.refLabel,
          budget,
          spent,
          cents_per_100: centsPer100,
        }),
      })
      if (!response.ok) throw new Error('The deep check endpoint is not available right now.')
      const data = (await response.json()) as {
        result: PreflightResult
        enrichment: { configured: boolean; note: string }
      }
      const merged = mergeLlmFindings(data.result, null)
      const withNote = {
        ...merged,
        llm: { used: data.enrichment.configured, note: data.enrichment.note },
        source: data.enrichment.configured ? ('heuristic+llm' as const) : ('heuristic' as const),
      }
      setResult(withNote)
      onResultRef.current?.(withNote)
      setDeepNote(data.enrichment.note)
    } catch (error) {
      setDeepError(error instanceof Error ? error.message : 'Deep check failed.')
    } finally {
      setDeepBusy(false)
    }
  }

  const level = result ? LEVEL_COPY[result.level] : null

  return (
    <div className={`preflight-card ${compact ? 'preflight-card-compact' : ''}`}>
      <div className="preflight-head">
        <span className="guard-icon">
          <IconSparkles width={17} height={17} />
        </span>
        <div>
          <p className="kicker">PROMPT PREFLIGHT</p>
          <strong>{result ? level?.label : running ? 'Checking the prompt…' : 'Start typing a prompt'}</strong>
        </div>
        {result && (
          <span className={`preflight-score ${level?.className}`}>
            risk {result.score}
          </span>
        )}
      </div>

      {!result && (
        <p className="micro-copy preflight-empty">
          Checks duplicate prompts, aspect ratio, duration, character lock, camera continuity, and physics
          risks before a credit is spent.
        </p>
      )}

      {result && result.similar.length > 0 && (
        <ul className="preflight-similar">
          {result.similar.slice(0, 3).map((hit) => (
            <li key={`${hit.cutNo}-${hit.similarity}`}>
              <IconShield width={13} height={13} />
              <span>
                {Math.round(hit.similarity * 100)}% match · Cut {String(hit.cutNo).padStart(2, '0')} “{hit.title}”
                {hit.billedCredits > 0 ? ` · ${hit.billedCredits} cr already spent` : ' · unpaid draft'}
              </span>
            </li>
          ))}
        </ul>
      )}

      {result && result.findings.length > 0 && (
        <ul className="preflight-findings">
          {result.findings.map((finding) => {
            const Icon = SEVERITY_ICON[finding.severity]
            return (
              <li key={finding.code} className={`finding finding-${finding.severity}`}>
                <Icon width={14} height={14} />
                <div>
                  <strong>{finding.title}</strong>
                  <p>{finding.detail}</p>
                </div>
              </li>
            )
          })}
        </ul>
      )}

      {result && result.findings.length === 0 && (
        <div className="guard-ok">
          <IconCheck width={15} height={15} />
          <span>No duplicate, continuity, or hard-cap risk found in this prompt.</span>
        </div>
      )}

      {result?.quote && (
        <div className={`preflight-quote preflight-quote-${result.quote.level}`}>
          <span>
            {result.quote.credits} cr ≈ {formatUsd(result.quote.usd)} ·{' '}
            {result.quote.remainingAfter >= 0
              ? `${result.quote.remainingAfter} cr left after this run`
              : `${Math.abs(result.quote.remainingAfter)} cr over the cap`}
          </span>
        </div>
      )}

      <div className="preflight-actions">
        <button
          type="button"
          className="btn btn-ghost btn-mini"
          onClick={runDeep}
          disabled={deepBusy || inputs.prompt.trim().length < 3}
        >
          <IconSparkles width={14} height={14} />
          {deepBusy ? 'Asking the model…' : 'Deep check with a model'}
        </button>
        <span className="micro-copy">
          {result?.source === 'heuristic+llm' ? 'Heuristic + model review' : 'Deterministic engine · works offline'}
        </span>
      </div>

      {(deepNote || deepError) && (
        <p className={`micro-copy preflight-note ${deepError ? 'text-danger' : ''}`}>{deepError ?? deepNote}</p>
      )}
    </div>
  )
}
