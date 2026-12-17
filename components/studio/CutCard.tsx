'use client'

import { IconAlert, IconArrowRight, IconCheck, IconFilm, IconShield } from '@/components/Icons'
import { CutArt, StatusPill } from '@/components/studio/ui'
import { getModel } from '@/lib/pricing'
import { safePreviewSrc, safeStorageSrc } from '@/lib/media'
import { shortHash } from '@/lib/hash'
import type { CutWithPrivate } from '@/lib/types'

export function CutCard({
  cut,
  aspectRatio,
  duplicateOf,
  onClick,
}: {
  cut: CutWithPrivate
  aspectRatio: string
  duplicateOf?: { cut_no: number; billed_credits: number }
  onClick: () => void
}) {
  const model = getModel(cut.model)
  return (
    <button
      type="button"
      className={`cut-card cut-card-${cut.status}`}
      onClick={onClick}
      aria-label={`Open cut ${cut.cut_no}: ${cut.title}`}
    >
      <div className="cut-card-art">
        <CutArt
          cut={cut}
          aspectRatio={aspectRatio}
          mediaSrc={safeStorageSrc(cut.media_storage_key) ?? safePreviewSrc(cut.media_preview)}
        />
      </div>
      <div className="cut-card-body">
        <div className="cut-card-top">
          <span className="cut-no">CUT {String(cut.cut_no).padStart(2, '0')}</span>
          <StatusPill status={cut.status} small />
        </div>
        <h3>{cut.title}</h3>
        <div className="cut-meta">
          <span className="chip">
            <IconFilm width={13} height={13} /> {model.shortLabel}
          </span>
          <span className="chip">{cut.resolution}</span>
          <span className="chip">{cut.duration_sec}s</span>
          <span className="chip chip-cost">{cut.credit_cost} cr</span>
          {cut.media_sha256 && (
            <span className="chip chip-media" title={`SHA-256 ${cut.media_sha256}`}>
              <IconCheck width={12} height={12} /> file
            </span>
          )}
        </div>
        <p className="cut-excerpt">“{cut.prompt_excerpt}”</p>
        {cut.defect_note && cut.status === 'defect' && (
          <p className="cut-defect">
            <IconAlert width={14} height={14} />
            {cut.defect_note}
          </p>
        )}
        {duplicateOf && (
          <p className="cut-risk">
            <IconShield width={14} height={14} />
            Same fingerprint as Cut {String(duplicateOf.cut_no).padStart(2, '0')} ·{' '}
            {duplicateOf.billed_credits} cr already spent
          </p>
        )}
        <div className="cut-card-foot">
          <span className="mono fingerprint">fp {shortHash(cut.fingerprint, 10)}</span>
          <span className="open-hint">
            Details <IconArrowRight width={14} height={14} />
          </span>
        </div>
      </div>
    </button>
  )
}
