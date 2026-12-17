import { getModel } from './pricing.ts'
import { GENESIS_HASH, sha256Hex, type ChainVerification } from './hash.ts'
import type { ClientReview, PublicProof } from './types'

/**
 * AI disclosure and provenance certificate.
 *
 * Two exports from one read-only proof page:
 *   - a printable certificate view (the page itself, styled with @media print)
 *   - a JSON provenance manifest that carries the whole SHA-256 chain, every
 *     cut's model/credit line, the recorded media digests, client sign-offs,
 *     and the AI-use statement — sealed with a digest of its own so a client,
 *     contest organiser, or auditor can tell whether the file was edited.
 */

export const MANIFEST_SCHEMA = 'cutproof.provenance/1'

export function stableStringify(value: unknown): string {
  if (value === null || typeof value !== 'object') return JSON.stringify(value) ?? 'null'
  if (Array.isArray(value)) return `[${value.map((item) => stableStringify(item)).join(',')}]`
  const entries = Object.entries(value as Record<string, unknown>)
    .filter(([, item]) => item !== undefined)
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
  return `{${entries.map(([key, item]) => `${JSON.stringify(key)}:${stableStringify(item)}`).join(',')}}`
}

export function aiDisclosureStatement(proof: PublicProof): string {
  const models = [...new Set(proof.cuts.map((cut) => getModel(cut.model).label))]
  const modelText = models.length > 0 ? models.join(', ') : 'no public cuts'
  return [
    `This production used generative AI for visual output. Models recorded in this proof: ${modelText}.`,
    'Each cut lists the model, resolution, duration, seed and reference labels (held privately), generation attempts, credits committed, and the SHA-256 digest of the delivered media file.',
    'Every state change — cut creation, generation start, review, approval, defect, media attachment, client sign-off, and publication — is appended to an append-only SHA-256 hash chain that anyone can recompute from the digest inputs published on the proof page.',
    'Human review is recorded per cut (status, attempt count, defect notes) and by client sign-off (reviewer name, organisation, decision, comment).',
    'Full prompts, negative prompts, reference packs, budgets, and internal notes stay in owner-only tables and are not part of this public record; their SHA-256 hashes are published so a disclosed prompt can still be compared without publishing the prompt itself.',
  ].join(' ')
}

export type ManifestCut = {
  cut_no: number
  title: string
  status: string
  model: string
  model_vendor: string
  resolution: string
  duration_sec: number
  credit_cost: number
  billed_credits: number
  attempt_count: number
  prompt_excerpt: string
  prompt_sha256: string
  generation_fingerprint: string
  /** Which engine produced the file: bedrock | byok-* | demo | manual | ''. */
  generation_provider: string
  defect_note: string
  media: {
    sha256: string
    filename: string
    size_bytes: number
    mime_type: string
    storage_key: string
  } | null
}

export type ProvenanceManifest = {
  schema: typeof MANIFEST_SCHEMA
  generated_at: string
  issuer: { name: string; product: string; category: string; site: string | null }
  project: {
    slug: string | null
    title: string
    client_name: string
    kind: string
    aspect_ratio: string
    summary: string
    published_at: string | null
  }
  ai_disclosure: {
    ai_generated: boolean
    statement: string
    models: { id: string; label: string; vendor: string; cuts: number; billed_credits: number }[]
    human_review: { approved_cuts: number; review_cuts: number; defect_cuts: number; client_reviews: number }
  }
  production: {
    cuts: ManifestCut[]
    totals: { cuts: number; credits: number; usd_low: number; usd_high: number }
  }
  client_reviews: {
    reviewer_name: string
    reviewer_org: string
    status: string
    comment: string
    cut_no: number | null
    created_at: string
  }[]
  chain: {
    algorithm: 'SHA-256'
    genesis: string
    event_count: number
    last_hash: string
    verification: 'valid' | 'broken' | 'unverified'
    broken_at: number | null
    verified_at: string
    events: { index: number; event_type: string; prev_hash: string; event_hash: string; digest_input: string; created_at: string }[]
  }
  media: { cut_no: number; filename: string; sha256: string; size_bytes: number; mime_type: string }[]
  integrity: { algorithm: 'SHA-256'; digest: string; covers: string }
}

function totalsUsd(credits: number): { usd_low: number; usd_high: number } {
  // The proof page does not publish the studio's private unit price, so quote a
  // transparent planning band ($5.00–$8.00 per 100 credits) and say so.
  return {
    usd_low: Math.round((credits / 100) * 500) / 100,
    usd_high: Math.round((credits / 100) * 800) / 100,
  }
}

export async function buildProvenanceManifest(
  proof: PublicProof,
  chain: ChainVerification | null,
  options: { site?: string | null; now?: Date } = {},
): Promise<ProvenanceManifest> {
  const now = options.now ?? new Date()
  const generatedAt = now.toISOString()
  const cutNoById = new Map(proof.cuts.map((cut) => [cut.id, cut.cut_no]))

  const modelMap = new Map<string, { id: string; label: string; vendor: string; cuts: number; billed_credits: number }>()
  for (const cut of proof.cuts) {
    const preset = getModel(cut.model)
    const row = modelMap.get(cut.model) ?? {
      id: cut.model,
      label: preset.label,
      vendor: preset.vendor,
      cuts: 0,
      billed_credits: 0,
    }
    row.cuts += 1
    row.billed_credits += cut.billed_credits
    modelMap.set(cut.model, row)
  }

  const credits = proof.cuts.reduce((sum, cut) => sum + cut.billed_credits, 0)

  const cuts: ManifestCut[] = proof.cuts.map((cut) => ({
    cut_no: cut.cut_no,
    title: cut.title,
    status: cut.status,
    model: cut.model,
    model_vendor: getModel(cut.model).vendor,
    resolution: cut.resolution,
    duration_sec: cut.duration_sec,
    credit_cost: cut.credit_cost,
    billed_credits: cut.billed_credits,
    attempt_count: cut.attempt_count,
    prompt_excerpt: cut.prompt_excerpt,
    prompt_sha256: cut.prompt_hash,
    generation_fingerprint: cut.fingerprint,
    generation_provider: cut.generation_provider ?? '',
    defect_note: cut.defect_note ?? '',
    media: cut.media_sha256
      ? {
          sha256: cut.media_sha256,
          filename: cut.media_filename ?? '',
          size_bytes: cut.media_size_bytes ?? 0,
          mime_type: cut.media_mime_type ?? '',
          storage_key: cut.media_storage_key ?? '',
        }
      : null,
  }))

  const reviews = (proof.reviews ?? []).map((review: ClientReview) => ({
    reviewer_name: review.reviewer_name,
    reviewer_org: review.reviewer_org,
    status: review.status,
    comment: review.comment,
    cut_no: review.cut_id ? (cutNoById.get(review.cut_id) ?? null) : null,
    created_at: review.created_at,
  }))

  const body: Omit<ProvenanceManifest, 'integrity'> = {
    schema: MANIFEST_SCHEMA,
    generated_at: generatedAt,
    issuer: {
      name: 'CutProof',
      product: 'AI production ledger & provenance certificate',
      category: '#commercial-potential',
      site: options.site ?? null,
    },
    project: {
      slug: proof.project.public_slug,
      title: proof.project.title,
      client_name: proof.project.client_name,
      kind: proof.project.kind,
      aspect_ratio: proof.project.aspect_ratio,
      summary: proof.project.proof_summary,
      published_at: proof.project.published_at,
    },
    ai_disclosure: {
      ai_generated: proof.cuts.length > 0,
      statement: aiDisclosureStatement(proof),
      models: [...modelMap.values()].sort((a, b) => b.billed_credits - a.billed_credits),
      human_review: {
        approved_cuts: proof.cuts.filter((cut) => cut.status === 'approved').length,
        review_cuts: proof.cuts.filter((cut) => cut.status === 'review').length,
        defect_cuts: proof.cuts.filter((cut) => cut.status === 'defect').length,
        client_reviews: reviews.length,
      },
    },
    production: {
      cuts,
      totals: { cuts: cuts.length, credits, ...totalsUsd(credits) },
    },
    client_reviews: reviews,
    chain: {
      algorithm: 'SHA-256',
      genesis: GENESIS_HASH,
      event_count: proof.events.length,
      last_hash: chain?.lastHash ?? proof.events.at(-1)?.event_hash ?? GENESIS_HASH,
      verification: chain ? (chain.valid ? 'valid' : 'broken') : 'unverified',
      broken_at: chain?.brokenAt ?? null,
      verified_at: generatedAt,
      events: proof.events.map((event, index) => ({
        index: index + 1,
        event_type: event.event_type,
        prev_hash: event.prev_hash,
        event_hash: event.event_hash,
        digest_input: event.digest_input,
        created_at: event.created_at,
      })),
    },
    media: cuts
      .filter((cut) => cut.media)
      .map((cut) => ({
        cut_no: cut.cut_no,
        filename: cut.media?.filename ?? '',
        sha256: cut.media?.sha256 ?? '',
        size_bytes: cut.media?.size_bytes ?? 0,
        mime_type: cut.media?.mime_type ?? '',
      })),
  }

  const digest = await sha256Hex(stableStringify(body))
  return {
    ...body,
    integrity: {
      algorithm: 'SHA-256',
      digest,
      covers: 'every field of this document except integrity itself',
    },
  }
}

export function manifestFilename(slug: string | null): string {
  const base = (slug ?? 'cutproof-proof').replace(/[^a-z0-9-]/gi, '-').replace(/-+/g, '-')
  return `${base}.provenance.json`
}

/** Browser-only: trigger a download of the JSON manifest. */
export function downloadJsonFile(filename: string, data: unknown): void {
  const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' })
  const url = URL.createObjectURL(blob)
  const anchor = document.createElement('a')
  anchor.href = url
  anchor.download = filename
  document.body.appendChild(anchor)
  anchor.click()
  document.body.removeChild(anchor)
  window.setTimeout(() => URL.revokeObjectURL(url), 2000)
}

/** Short human line for the certificate footer. */
export function certificateLine(manifest: ProvenanceManifest): string {
  return `${manifest.project.title} · ${manifest.production.totals.cuts} cuts · ${manifest.production.totals.credits} credits · chain ${manifest.chain.verification} · manifest SHA-256 ${manifest.integrity.digest.slice(0, 16)}…`
}
