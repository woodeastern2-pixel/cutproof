'use client'

import { useEffect, useMemo, useState } from 'react'
import Link from 'next/link'
import { LogoMark } from '@/components/Brand'
import {
  IconAlert,
  IconArrowRight,
  IconChain,
  IconCheck,
  IconCloud,
  IconCopy,
  IconDownload,
  IconFilm,
  IconLock,
  IconShield,
  IconWallet,
} from '@/components/Icons'
import { CopyButton, CutArt, StatusPill } from '@/components/studio/ui'
import { CertificateActions } from '@/components/proof/CertificateActions'
import { ClientReviewPanel } from '@/components/proof/ClientReviewPanel'
import { MediaVerifier } from '@/components/proof/MediaVerifier'
import { proofApi, isDemoMode } from '@/lib/studio-api'
import { getModel } from '@/lib/pricing'
import { formatBytes, safePreviewSrc, safeStorageSrc } from '@/lib/media'
import {
  inlinePreviewUrl,
  originalDownloadUrl,
  storageModeLabel,
  storageModeOf,
} from '@/lib/storage-mode'
import { providerLabel } from '@/lib/generation-meta'
import {
  eventLabel,
  formatDateShort,
  formatDateTime,
  formatNumber,
  kindLabel,
  statusLabel,
} from '@/lib/format'
import { shortHash, verifyProofChain, type ChainVerification } from '@/lib/hash'
import type { ProofEvent, ProofEventPayload, PublicProof, ReviewInput } from '@/lib/types'

function payloadSummary(event: ProofEvent, cutTitles: Map<number, string>): string[] {
  const payload = event.payload as ProofEventPayload
  const parts: string[] = []
  if (payload.cut_no !== undefined) {
    const title = event.cut_id ? cutTitles.get(event.cut_id) : undefined
    parts.push(`Cut ${String(payload.cut_no).padStart(2, '0')}${title ? ` · ${title}` : ' · private cut'}`)
  }
  if (payload.previous_status && payload.status && payload.previous_status !== payload.status) {
    parts.push(`${statusLabel(payload.previous_status)} → ${statusLabel(payload.status)}`)
  } else if (event.event_type === 'cut.created' && payload.status) {
    parts.push(`entered as ${statusLabel(payload.status)}`)
  }
  if (event.event_type === 'generation.started' && payload.billed_credits !== undefined) {
    parts.push(`${payload.billed_credits} cr committed · attempt ${payload.attempt_count ?? '?'}`)
  }
  if (
    (event.event_type === 'generation.completed' || event.event_type === 'generation.failed') &&
    typeof payload.generation_provider === 'string'
  ) {
    parts.push(`via ${providerLabel(payload.generation_provider)}`)
  }
  if (payload.model && event.event_type === 'cut.created') {
    parts.push(`${getModel(payload.model).shortLabel} · ${payload.resolution} · ${payload.duration_sec}s`)
  }
  if (payload.media_sha256) {
    parts.push(`media SHA-256 ${shortHash(String(payload.media_sha256), 12)}`)
  }
  if (event.event_type === 'review.submitted' && payload.reviewer_name) {
    const decision =
      payload.status === 'revision_requested' ? 'Revision requested' : statusLabel(String(payload.status))
    parts.push(
      `${payload.reviewer_name}${payload.reviewer_org ? ` (${payload.reviewer_org})` : ''} · ${decision}`,
    )
  }
  if (payload.defect_note) parts.push(`“${payload.defect_note}”`)
  if (payload.public_slug) parts.push(`/proof/${payload.public_slug}`)
  if (payload.kind && payload.aspect_ratio) {
    parts.push(`${kindLabel(payload.kind)} · ${payload.aspect_ratio}`)
  }
  return parts
}

export function ProofView({ slug }: { slug: string }) {
  const [proof, setProof] = useState<PublicProof | null>(null)
  const [chain, setChain] = useState<ChainVerification | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [focusCutNo, setFocusCutNo] = useState<number | null>(null)

  const load = useMemo(
    () =>
      async (): Promise<PublicProof | null> => {
        const loaded = await proofApi.loadPublicProof(slug)
        if (loaded) {
          const verified = await verifyProofChain(loaded.events)
          setChain(verified)
        }
        setProof(loaded)
        return loaded
      },
    [slug],
  )

  useEffect(() => {
    let alive = true
    setLoading(true)
    setError(null)
    load()
      .catch((err: unknown) => {
        if (!alive) return
        setError(err instanceof Error ? err.message : 'Could not load this proof.')
      })
      .finally(() => {
        if (alive) setLoading(false)
      })
    return () => {
      alive = false
    }
  }, [load])

  async function handleReviewSubmit(input: ReviewInput) {
    const review = await proofApi.submitReview(input)
    const refreshed = await load()
    if (!refreshed) throw new Error('The sign-off was recorded but the proof could not be reloaded.')
    return review
  }

  function jumpToVerifier(cutNo: number) {
    setFocusCutNo(cutNo)
    document.getElementById('verify-media')?.scrollIntoView({ behavior: 'smooth', block: 'start' })
  }

  const cutTitles = useMemo(
    () => new Map((proof?.cuts ?? []).map((cut) => [cut.id, cut.title])),
    [proof],
  )

  const modelBreakdown = useMemo(() => {
    if (!proof) return []
    const map = new Map<string, { credits: number; cuts: number }>()
    for (const cut of proof.cuts) {
      const current = map.get(cut.model) ?? { credits: 0, cuts: 0 }
      current.credits += cut.billed_credits
      current.cuts += 1
      map.set(cut.model, current)
    }
    const total = [...map.values()].reduce((sum, row) => sum + row.credits, 0)
    return [...map.entries()]
      .map(([id, row]) => ({
        id,
        label: getModel(id).label,
        vendor: getModel(id).vendor,
        ...row,
        percent: total > 0 ? Math.round((row.credits / total) * 100) : 0,
      }))
      .sort((a, b) => b.credits - a.credits)
  }, [proof])

  const totalCredits = useMemo(
    () => (proof?.cuts ?? []).reduce((sum, cut) => sum + cut.billed_credits, 0),
    [proof],
  )

  if (loading) {
    return (
      <div className="proof-page">
        <header className="proof-top">
          <span className="proof-brand">
            <LogoMark size={30} />
            <span>
              CutProof <small>Production proof</small>
            </span>
          </span>
        </header>
        <div className="proof-loading">
          <div className="skeleton skeleton-title" />
          <div className="skeleton skeleton-line" />
          <div className="skeleton skeleton-board" />
        </div>
      </div>
    )
  }

  if (error) {
    return (
      <div className="proof-page">
        <header className="proof-top">
          <span className="proof-brand">
            <LogoMark size={30} />
            <span>
              CutProof <small>Production proof</small>
            </span>
          </span>
        </header>
        <main className="proof-missing">
          <IconAlert width={28} height={28} />
          <h1>Could not open this proof</h1>
          <p>{error}</p>
          <Link href="/" className="btn btn-primary">
            Back to CutProof
          </Link>
        </main>
      </div>
    )
  }

  if (!proof) {
    return (
      <div className="proof-page">
        <header className="proof-top">
          <span className="proof-brand">
            <LogoMark size={30} />
            <span>
              CutProof <small>Production proof</small>
            </span>
          </span>
        </header>
        <main className="proof-missing">
          <IconLock width={28} height={28} />
          <h1>This proof is private or does not exist</h1>
          <p>
            The project owner has not published a proof page at <code>/proof/{slug}</code>, or the link
            has been retired.
          </p>
          <Link href="/" className="btn btn-primary">
            Back to CutProof
          </Link>
        </main>
      </div>
    )
  }

  const { project, cuts, events, reviews } = proof
  const valid = chain?.valid === true
  const broken = chain?.valid === false
  const approvedCount = cuts.filter((cut) => cut.status === 'approved').length
  const mediaCuts = cuts.filter((cut) => Boolean(cut.media_sha256))

  return (
    <div className="proof-page">
      <header className="proof-top">
        <span className="proof-brand">
          <LogoMark size={30} />
          <span>
            CutProof <small>Production proof</small>
          </span>
        </span>
        <span className="proof-top-label">
          <IconLock width={13} height={13} /> READ-ONLY PUBLIC RECORD
        </span>
        <Link href="/" className="proof-top-link">
          Create your own <IconArrowRight width={14} height={14} />
        </Link>
      </header>

      <article className="certificate">
        <section className="cert-hero">
          <div className="cert-hero-copy">
            <p className="cert-kicker">
              PRODUCTION PROOF · {kindLabel(project.kind).toUpperCase()}
            </p>
            <h1>{project.title}</h1>
            <p className="cert-client">{project.client_name || 'Independent production'}</p>
            <p className="cert-summary">
              {project.proof_summary ||
                'A read-only record of the AI-assisted production process for this project.'}
            </p>
            <dl className="cert-meta-row">
              <div>
                <dt>Issued</dt>
                <dd>{formatDateShort(project.published_at ?? project.created_at)}</dd>
              </div>
              <div>
                <dt>Record ID</dt>
                <dd className="mono">{project.public_slug}</dd>
              </div>
              <div>
                <dt>Format</dt>
                <dd>
                  {kindLabel(project.kind)} · {project.aspect_ratio}
                </dd>
              </div>
            </dl>
          </div>

          <div className={`cert-seal ${valid ? 'seal-ok' : broken ? 'seal-bad' : ''}`}>
            <div className="seal-ring">
              <span className="seal-top">CUTPROOF</span>
              <span className="seal-icon">
                {valid ? <IconCheck width={30} height={30} /> : <IconAlert width={30} height={30} />}
              </span>
              <strong>{valid ? 'CHAIN VERIFIED' : broken ? 'CHAIN BROKEN' : 'VERIFYING'}</strong>
              <span className="seal-bottom">
                {events.length} events · SHA-256
              </span>
            </div>
            <span className="seal-hash mono">
              {shortHash(chain?.lastHash ?? events.at(-1)?.event_hash ?? '0', 16)}
            </span>
          </div>
        </section>

        <section className="cert-stats" aria-label="Production totals">          <div>
            <span className="cert-stat-icon">
              <IconFilm width={18} height={18} />
            </span>
            <strong>{cuts.length}</strong>
            <span>cuts in record</span>
            <small>
              {approvedCount} approved · {cuts.length - approvedCount} other states
            </small>
          </div>
          <div>
            <span className="cert-stat-icon">
              <IconWallet width={18} height={18} />
            </span>
            <strong>{formatNumber(totalCredits)}</strong>
            <span>credits evidenced</span>
            <small>committed generation spend</small>
          </div>
          <div>
            <span className="cert-stat-icon">
              <IconShield width={18} height={18} />
            </span>
            <strong>{modelBreakdown.length}</strong>
            <span>AI models used</span>
            <small>{modelBreakdown.map((row) => row.label).join(' · ') || '—'}</small>
          </div>
          <div>
            <span className="cert-stat-icon">
              <IconChain width={18} height={18} />
            </span>
            <strong className={broken ? 'text-danger' : ''}>{events.length}</strong>
            <span>chain events</span>
            <small>{valid ? 'all hashes recomputed' : broken ? 'verification failed' : 'checking'}</small>
          </div>
        </section>

        <CertificateActions proof={proof} chain={chain} />

        <section className="cert-block">
          <div className="cert-block-head">
            <span className="cert-block-no">01</span>
            <h2>AI usage disclosure</h2>
          </div>
          <p className="cert-note">
            Every cut below was produced with generative AI models. This record states the model,
            the engine that ran it (AWS Bedrock, the studio&apos;s own API key, or the sandbox), the
            output format, the number of attempts, and the credits committed for each cut.
          </p>
          {modelBreakdown.length === 0 ? (
            <p className="cert-empty">No public cuts are included in this record.</p>
          ) : (
            <div className="model-bars">
              {modelBreakdown.map((row) => (
                <div className="model-bar-row" key={row.id}>
                  <div className="model-bar-label">
                    <strong>{row.label}</strong>
                    <span>
                      {row.vendor} · {row.cuts} cut{row.cuts === 1 ? '' : 's'}
                    </span>
                  </div>
                  <div className="model-bar-track">
                    <i style={{ width: `${Math.max(6, row.percent)}%` }} />
                  </div>
                  <div className="model-bar-value mono">
                    {row.credits} cr · {row.percent}%
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>

        <section className="cert-block">
          <div className="cert-block-head">
            <span className="cert-block-no">02</span>
            <h2>Cut ledger</h2>
            <span className="cert-block-count credential-count">
              {cuts.length} public cut{cuts.length === 1 ? '' : 's'}
            </span>
          </div>
          {cuts.length === 0 ? (
            <p className="cert-empty">No cuts are currently included in the public ledger.</p>
          ) : (
            <div className="ledger">
              {cuts.map((cut) => (
                <article className="ledger-row" key={cut.id}>
                  <div className="ledger-art">
                    <CutArt cut={cut} aspectRatio={project.aspect_ratio} compact />
                  </div>
                  <div className="ledger-main">
                    <div className="ledger-head">
                      <span className="ledger-cutno">
                        CUT {String(cut.cut_no).padStart(2, '0')}
                      </span>
                      <h3>{cut.title}</h3>
                      <StatusPill status={cut.status} small />
                    </div>
                    <div className="ledger-meta">
                      <span>{getModel(cut.model).label}</span>
                      <span>{cut.resolution}</span>
                      <span>{cut.duration_sec}s</span>
                      <span>
                        {cut.credit_cost} cr{cut.attempt_count > 1 ? ' / attempt' : ''}
                      </span>
                      <span>{cut.billed_credits} cr billed</span>
                      <span>
                        {cut.attempt_count} attempt{cut.attempt_count === 1 ? '' : 's'}
                      </span>
                      {cut.generation_provider && (
                        <span className="ledger-provider">
                          <IconCloud width={12} height={12} /> {providerLabel(cut.generation_provider)}
                        </span>
                      )}
                    </div>
                    {cut.defect_note && cut.status === 'defect' && (
                      <p className="ledger-defect">Defect note: {cut.defect_note}</p>
                    )}
                    <blockquote className="ledger-quote">
                      “{cut.prompt_excerpt}
                      {cut.prompt_excerpt.length >= 179 ? '…' : ''}”
                    </blockquote>
                    <div className="ledger-hashes">
                      <span>
                        prompt <code className="mono">{shortHash(cut.prompt_hash, 16)}</code>
                      </span>
                      <span>
                        fingerprint <code className="mono">{shortHash(cut.fingerprint, 16)}</code>
                      </span>
                    </div>
                    {cut.media_sha256 && (
                      <div className="ledger-media">
                        <div className="ledger-media-thumb">
                          {(() => {
                            const src =
                              storageModeOf(cut.media_storage_key) === 's3'
                                ? cut.media_mime_type === 'video/mp4'
                                  ? null
                                  : inlinePreviewUrl(cut.media_storage_key)
                                : safeStorageSrc(cut.media_storage_key) ??
                                  safePreviewSrc(cut.media_preview)
                            return src ? (
                              // eslint-disable-next-line @next/next/no-img-element
                              <img src={src} alt={`Delivered media for cut ${cut.cut_no}`} loading="lazy" />
                            ) : (
                              <span className="ledger-media-placeholder">
                                <IconFilm width={20} height={20} />
                              </span>
                            )
                          })()}
                          {cut.media_mime_type === 'video/mp4' && <span className="media-kind">MP4</span>}
                        </div>
                        <div className="ledger-media-meta">
                          <strong>{cut.media_filename || 'Delivered file'}</strong>
                          <span className="micro-copy">
                            {formatBytes(cut.media_size_bytes)} · {cut.media_mime_type || 'file'} · SHA-256{' '}
                            <code className="mono">{shortHash(cut.media_sha256, 16)}</code>
                          </span>
                          <div className="ledger-media-actions">
                            <CopyButton text={cut.media_sha256} label="Copy SHA-256" compact />
                            {(() => {
                              const href = originalDownloadUrl(
                                cut.media_storage_key,
                                cut.media_filename,
                              )
                              if (!href) return null
                              const demo = storageModeOf(cut.media_storage_key) === 'demo'
                              return (
                                <a
                                  className="btn btn-primary btn-mini"
                                  href={href}
                                  {...(demo ? { download: cut.media_filename || undefined } : {})}
                                >
                                  <IconDownload width={14} height={14} />
                                  Download original file
                                </a>
                              )
                            })()}
                            <button
                              type="button"
                              className="btn btn-ghost btn-mini"
                              onClick={() => jumpToVerifier(cut.cut_no)}
                            >
                              Verify file
                            </button>
                          </div>
                          <span className="micro-copy ledger-storage-note">
                            {storageModeLabel(cut.media_storage_key)}
                          </span>
                        </div>
                      </div>
                    )}
                  </div>
                </article>
              ))}
            </div>
          )}
          <p className="cert-fine">
            Full prompts are intentionally private. The prompt hash and generation fingerprint let
            anyone compare a disclosed prompt against this record without publishing the prompt
            itself.
          </p>
        </section>

        <section className="cert-block">
          <div className="cert-block-head">
            <span className="cert-block-no">03</span>
            <h2>Chain of custody</h2>
            <span className="cert-block-count">{events.length} events</span>
          </div>
          <p className="cert-note">
            Each event&apos;s digest is <code>prev_hash | project_id | event_type | cut_id | payload | UTC timestamp</code>.
            The event hash is the SHA-256 digest of that string. Every <code>prev_hash</code> must equal
            the hash of the event before it, starting from 64 zeroes.
          </p>

          <div className={`chain-banner ${valid ? 'chain-ok' : broken ? 'chain-bad' : 'chain-checking'}`}>
            {valid ? <IconCheck width={18} height={18} /> : <IconAlert width={18} height={18} />}
            <div>
              <strong>
                {valid
                  ? `Chain verified — all ${events.length} hashes recomputed.`
                  : broken
                    ? `Chain verification failed at event #${(chain?.brokenAt ?? 0) + 1}.`
                    : 'Recomputing the chain…'}
              </strong>
              <span className="mono">
                genesis {shortHash('0'.repeat(64), 12)} → {shortHash(chain?.lastHash ?? '0', 16)}
              </span>
            </div>
          </div>

          <ol className="chain-timeline">
            {events.map((event, index) => {
              const bad = broken && chain?.brokenAt !== null && chain.brokenAt !== undefined && index >= chain.brokenAt
              const summary = payloadSummary(event, cutTitles)
              return (
                <li key={event.id} className={bad ? 'chain-event-bad' : ''}>
                  <div className="chain-index mono">#{String(index + 1).padStart(2, '0')}</div>
                  <div className="chain-node" aria-hidden="true">
                    {bad ? <IconAlert width={13} height={13} /> : <IconCheck width={13} height={13} />}
                  </div>
                  <div className="chain-body">
                    <div className="chain-head">
                      <strong>{eventLabel(event.event_type)}</strong>
                      <time className="mono">{formatDateTime(event.created_at)}</time>
                    </div>
                    {summary.length > 0 && (
                      <div className="chain-summary">
                        {summary.map((part) => (
                          <span key={part}>{part}</span>
                        ))}
                      </div>
                    )}
                    <div className="chain-hashes mono">
                      <span>prev {shortHash(event.prev_hash, 12)}</span>
                      <span className="chain-arrow">→</span>
                      <span>hash {shortHash(event.event_hash, 12)}</span>
                    </div>
                    <details className="chain-details">
                      <summary>Show digest input & full hash</summary>
                      <code>{event.digest_input}</code>
                      <code>{event.event_hash}</code>
                      <div className="chain-details-actions">
                        <CopyButton text={event.digest_input} label="Copy digest input" compact />
                        <CopyButton text={event.event_hash} label="Copy event hash" compact />
                      </div>
                    </details>
                  </div>
                </li>
              )
            })}
          </ol>
        </section>

        <section className="cert-block cert-verify" id="verify-media">
          <div className="cert-block-head">
            <span className="cert-block-no">04</span>
            <h2>Verify media file</h2>
            <span className="cert-block-count credential-count">
              {mediaCuts.length} delivered file{mediaCuts.length === 1 ? '' : 's'}
            </span>
          </div>
          <p className="cert-note">
            Each delivered file is fingerprinted with SHA-256 when it is attached to a cut, and the
            original is stored so you can download it here. Drop the file you received — the exact
            asset, not a screenshot — and this page recomputes its digest in your browser and compares
            it to the immutable cut record.
          </p>
          <MediaVerifier cuts={cuts} focusCutNo={focusCutNo} />
        </section>

        <section className="cert-block cert-review">
          <div className="cert-block-head">
            <span className="cert-block-no">05</span>
            <h2>Client review &amp; sign-off</h2>
            <span className="cert-block-count">{reviews.length} sign-off{reviews.length === 1 ? '' : 's'}</span>
          </div>
          <p className="cert-note">
            Approvals and revision requests are recorded here and appended to the same hash chain as the
            production events, so the delivery decision is as auditable as the generation itself.
          </p>
          <ClientReviewPanel
            projectId={project.id}
            slug={slug}
            cuts={cuts}
            reviews={reviews}
            onSubmit={handleReviewSubmit}
          />
        </section>

        <footer className="cert-footer">
          <div className="cert-footer-seal">
            <LogoMark size={26} />
            <div>
              <strong>Issued by CutProof</strong>
              <span>Private workspace separated by PostgreSQL Row-Level Security</span>
            </div>
          </div>
          <p>
            This read-only page reads only public-safe columns: project title, included cuts, credit
            totals, and chain events. Full prompts, budgets, due dates, internal notes, and excluded
            cuts live in owner-only tables and have no anonymous grant.
          </p>
          <div className="cert-footer-right">
            <span className="mono">/{project.public_slug}</span>
            {isDemoMode && <span className="mono">demo snapshot · browser storage</span>}
          </div>
        </footer>
      </article>

      <footer className="proof-footer">
        <span>
          <IconCopy width={13} height={13} /> Verify independently: hash each digest input with SHA-256.
        </span>
        <span>CutProof · Next.js 16 · AWS Amplify Gen 3 · PostgreSQL RLS</span>
      </footer>
    </div>
  )
}
