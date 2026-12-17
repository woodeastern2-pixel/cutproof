'use client'

import { useState, type CSSProperties } from 'react'
import { IconCheck, IconCopy } from '@/components/Icons'
import { statusLabel } from '@/lib/format'
import type { Cut, CutStatus } from '@/lib/types'

export function StatusPill({ status, small = false }: { status: CutStatus; small?: boolean }) {
  return (
    <span className={`status-pill status-${status} ${small ? 'status-pill-small' : ''}`}>
      <span className="status-dot" />
      {statusLabel(status)}
    </span>
  )
}

function hashHue(fingerprint: string, offset: number): number {
  const slice = fingerprint.slice(offset, offset + 4)
  const parsed = Number.parseInt(slice || '0', 16)
  return Number.isFinite(parsed) ? parsed % 360 : offset * 47
}

export function CutArt({
  cut,
  aspectRatio,
  compact = false,
  mediaSrc = null,
}: {
  cut: Pick<Cut, 'cut_no' | 'fingerprint' | 'status' | 'model'>
  aspectRatio: string
  compact?: boolean
  /** Real delivered still/clip poster, when the cut has one. */
  mediaSrc?: string | null
}) {
  const hue = hashHue(cut.fingerprint, 0)
  const hue2 = hashHue(cut.fingerprint, 4)
  const accentHue = hashHue(cut.fingerprint, 8)
  const style = {
    '--art-h': hue,
    '--art-h2': hue2,
    '--art-accent': accentHue,
  } as CSSProperties

  return (
    <div
      className={`cut-art ${compact ? 'cut-art-compact' : ''}`}
      data-ratio={aspectRatio.replace(':', '-')}
      style={style}
      aria-hidden="true"
    >
      {mediaSrc && (
        // eslint-disable-next-line @next/next/no-img-element
        <img className="cut-art-media" src={mediaSrc} alt="" loading="lazy" />
      )}
      <span className="cut-art-orb cut-art-orb-a" />
      <span className="cut-art-orb cut-art-orb-b" />
      <span className="cut-art-lines" />
      <span className="cut-art-no">C{String(cut.cut_no).padStart(2, '0')}</span>
      <span className="cut-art-ratio">{aspectRatio}</span>
      <span className="cut-art-status">{statusLabel(cut.status)}</span>
    </div>
  )
}

export function CopyButton({
  text,
  label = 'Copy',
  compact = false,
  onCopied,
}: {
  text: string
  label?: string
  compact?: boolean
  onCopied?: () => void
}) {
  const [copied, setCopied] = useState(false)

  async function copy() {
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(text)
      } else {
        const area = document.createElement('textarea')
        area.value = text
        area.style.position = 'fixed'
        area.style.opacity = '0'
        document.body.appendChild(area)
        area.select()
        document.execCommand('copy')
        document.body.removeChild(area)
      }
      setCopied(true)
      onCopied?.()
      window.setTimeout(() => setCopied(false), 1800)
    } catch {
      setCopied(false)
    }
  }

  return (
    <button
      type="button"
      className={`btn btn-ghost ${compact ? 'btn-mini' : ''}`}
      onClick={copy}
      aria-label={copied ? 'Copied' : label}
    >
      {copied ? <IconCheck width={15} height={15} /> : <IconCopy width={15} height={15} />}
      {copied ? 'Copied' : label}
    </button>
  )
}

export function SectionLabel({ children }: { children: React.ReactNode }) {
  return <p className="section-label">{children}</p>
}
