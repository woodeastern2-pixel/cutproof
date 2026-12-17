/**
 * CutProof studio ledger — the framework-free core behind the agentic surface.
 *
 * One module serves four callers, so the ledger, the quote rules and the proof
 * chain can never disagree:
 *
 *   - `app.js`        — the page's own buttons and state board;
 *   - `site-actions.js` — the four actions an agent calls (`website_*`);
 *   - `proof.html`    — the published proof page and its verifier;
 *   - `scripts/build-agentic-ledger.mjs` and `tests/agentic.test.mjs` — Node.
 *
 * It has no dependencies and no build step. The only browser API it uses is
 * Web Crypto (`crypto.subtle`), which Node also has, so the same code computes
 * the same digests in the browser, at build time and in the tests.
 *
 * What is public here is a sample if it is the shipped ledger; a visitor's own
 * writes (publishing a proof) stay in their browser under STORAGE.ledger, and
 * that copy is dropped as soon as the shipped ledger changes.
 *
 * Deliberately NOT in the ledger: full prompts and negative prompts. The public
 * record keeps a 180-character excerpt, a prompt hash and a generation
 * fingerprint — the same rule the studio's database applies to the public cut
 * row. Duplicate detection therefore compares the candidate's hash exactly and
 * its text against the excerpts.
 */

export const GENESIS_HASH = '0'.repeat(64)

/** Credits per second at the 480p base rate; the resolution multiplier applies on top. */
export const MODEL_PRESETS = [
  { id: 'seedance-2.5-flash', label: 'Seedance 2.5 Flash', vendor: 'ByteDance', creditsPerSecond: 2 },
  { id: 'seedance-2.0-mini', label: 'Seedance 2.0 Mini', vendor: 'ByteDance', creditsPerSecond: 1.2 },
  { id: 'kling-1.6', label: 'Kling 1.6', vendor: 'Kuaishou', creditsPerSecond: 2.5 },
  { id: 'kling-2.1-pro', label: 'Kling 2.1 Pro', vendor: 'Kuaishou', creditsPerSecond: 3.5 },
  { id: 'runway-gen4-turbo', label: 'Runway Gen-4', vendor: 'Runway', creditsPerSecond: 5 },
  { id: 'nano-banana', label: 'Nano Banana', vendor: 'Google', creditsPerSecond: 1.5 },
  { id: 'veo-3-fast', label: 'Veo 3 Fast', vendor: 'Google', creditsPerSecond: 4 },
  { id: 'manual', label: 'Manual rate', vendor: 'Custom', creditsPerSecond: 1 },
]

export const RESOLUTION_PRESETS = [
  { id: '480p', label: '480p', multiplier: 1 },
  { id: '720p', label: '720p', multiplier: 1.5 },
  { id: '1080p', label: '1080p', multiplier: 2.5 },
]

export const DURATION_MIN = 3
export const DURATION_MAX = 30
export const DEFAULT_CENTS_PER_100 = 660
export const SIMILARITY_BLOCK = 0.94
export const SIMILARITY_WARN = 0.82
export const EXCERPT_LENGTH = 180

/** Where a visitor's own publish lives. The shipped ledger is never rewritten. */
export const STORAGE = {
  ledger: 'cutproof.agentic.ledger.v1',
}

const LEDGER_URL = new URL('./ledger.json', import.meta.url)
const encoder = new TextEncoder()

// ---------------------------------------------------------------------------
// Digests and text helpers
// ---------------------------------------------------------------------------

function bytesToHex(bytes) {
  let out = ''
  for (let i = 0; i < bytes.length; i += 1) out += bytes[i].toString(16).padStart(2, '0')
  return out
}

/** SHA-256 of a string, lowercase hex. Works in the browser and in Node. */
export async function sha256Hex(input) {
  const digest = await globalThis.crypto.subtle.digest('SHA-256', encoder.encode(input))
  return bytesToHex(new Uint8Array(digest))
}

/**
 * JSON with object keys sorted, so a payload hashes the same everywhere. The
 * chain and the snapshot seal both depend on this being stable.
 */
export function stableStringify(value) {
  if (value === null || typeof value !== 'object') return JSON.stringify(value)
  if (Array.isArray(value)) return `[${value.map((item) => stableStringify(item)).join(',')}]`
  const keys = Object.keys(value).sort()
  return `{${keys.map((key) => `${JSON.stringify(key)}:${stableStringify(value[key])}`).join(',')}}`
}

export function normalizePrompt(prompt) {
  return String(prompt ?? '').trim().toLowerCase().replace(/\s+/g, ' ')
}

export function normalizeLabel(label) {
  return String(label ?? '').trim().toLowerCase().replace(/\s+/g, ' ')
}

export function promptExcerpt(prompt, maxLength = EXCERPT_LENGTH) {
  const singleLine = String(prompt ?? '').replace(/\s+/g, ' ').trim()
  if (singleLine.length <= maxLength) return singleLine
  return `${singleLine.slice(0, maxLength - 1).trimEnd()}…`
}

export async function computePromptHash(prompt) {
  return sha256Hex(String(prompt ?? '').trim())
}

/** SHA-256 of a File or Blob's bytes, lowercase hex. The bytes never leave the page. */
export async function sha256File(file) {
  const digest = await globalThis.crypto.subtle.digest('SHA-256', await file.arrayBuffer())
  return bytesToHex(new Uint8Array(digest))
}

/**
 * The duplicate-spend fingerprint: same prompt, model, resolution, duration and
 * seed/reference inputs means the same paid shot. Case and spacing do not hide it.
 */
export async function computeFingerprint(input) {
  const material = [
    normalizePrompt(input.prompt),
    input.model,
    input.resolution,
    String(input.durationSec),
    normalizeLabel(input.seedLabel),
    normalizeLabel(input.refLabel),
  ].join('|')
  return sha256Hex(material)
}

const STOP_WORDS = new Set(
  'a an the and or of to in on at for with from by as is are was were be being been it its this that these those into over under then than very just with without while'.split(
    ' ',
  ),
)

export function tokenize(input) {
  return normalizePrompt(input)
    .replace(/[^a-z0-9\u00c0-\u024f\uac00-\ud7a3\s]/g, ' ')
    .split(/\s+/)
    .filter((token) => token.length > 1 && !STOP_WORDS.has(token))
}

function jaccard(a, b) {
  if (a.size === 0 && b.size === 0) return 1
  if (a.size === 0 || b.size === 0) return 0
  let shared = 0
  for (const value of a) if (b.has(value)) shared += 1
  return shared / (a.size + b.size - shared)
}

function bigrams(tokens) {
  const set = new Set()
  for (let i = 0; i < tokens.length - 1; i += 1) set.add(`${tokens[i]} ${tokens[i + 1]}`)
  return set
}

/** 0–1 similarity: two thirds token overlap, one third word-pair overlap. */
export function promptSimilarity(left, right) {
  if (!String(left).trim() || !String(right).trim()) return 0
  if (normalizePrompt(left) === normalizePrompt(right)) return 1
  const leftTokens = tokenize(left)
  const rightTokens = tokenize(right)
  const tokenScore = jaccard(new Set(leftTokens), new Set(rightTokens))
  const pairScore = jaccard(bigrams(leftTokens), bigrams(rightTokens))
  return Number((tokenScore * 0.66 + pairScore * 0.34).toFixed(4))
}

// ---------------------------------------------------------------------------
// Rate card
// ---------------------------------------------------------------------------

export function getModelPreset(model) {
  return MODEL_PRESETS.find((preset) => preset.id === model) ?? null
}

export function getResolutionPreset(resolution) {
  return RESOLUTION_PRESETS.find((preset) => preset.id === resolution) ?? null
}

export function creditsToUsd(credits, centsPer100 = DEFAULT_CENTS_PER_100) {
  return (credits / 100) * (centsPer100 / 100)
}

/** Exact and rounded credit cost for one run, with the arithmetic to explain it. */
export function costBreakdown({ model, resolution, durationSec }) {
  const preset = getModelPreset(model)
  const frame = getResolutionPreset(resolution)
  if (!preset || !frame) return null
  const raw = preset.creditsPerSecond * durationSec * frame.multiplier
  return {
    creditsPerSecond: preset.creditsPerSecond,
    durationSec,
    multiplier: frame.multiplier,
    raw: Number(raw.toFixed(3)),
    credits: Math.max(0, Math.round(raw)),
  }
}

// ---------------------------------------------------------------------------
// Proof chain
// ---------------------------------------------------------------------------

/**
 * One chain event's digest input, exactly as the studio's database trigger
 * builds it:
 *
 *   prev_hash | project | event_type | cut_no | payload | created_at
 */
export function chainDigestInput({ prevHash, project, type, cutNo, payload, createdAt }) {
  return [
    prevHash,
    project,
    type,
    cutNo === null || cutNo === undefined ? '-' : String(cutNo),
    stableStringify(payload ?? {}),
    createdAt,
  ].join('|')
}

/**
 * Recompute a chain from its events: the digest input of every event must match
 * its fields, its hash must match the digest, and each event must follow the one
 * before it. Anything edited in the file breaks at that event.
 */
export async function verifyChain(events, project) {
  let prev = GENESIS_HASH
  for (let index = 0; index < events.length; index += 1) {
    const event = events[index]
    const expectedInput = chainDigestInput({
      prevHash: prev,
      project,
      type: event.type,
      cutNo: event.cut_no,
      payload: event.payload,
      createdAt: event.created_at,
    })
    if (event.prev_hash !== prev || event.digest_input !== expectedInput) {
      return { valid: false, broken_at: index, event_count: events.length, head_hash: prev }
    }
    const hash = await sha256Hex(expectedInput)
    if (hash !== event.event_hash) {
      return { valid: false, broken_at: index, event_count: events.length, head_hash: prev }
    }
    prev = hash
  }
  return { valid: true, broken_at: null, event_count: events.length, head_hash: prev }
}

/** The seal over a ledger's content: event count, head hash and content digest. */
export async function sealLedger(ledger) {
  const head = ledger.events.length ? ledger.events[ledger.events.length - 1].event_hash : GENESIS_HASH
  const content = { project: ledger.project, cuts: ledger.cuts, events: ledger.events, version: ledger.version }
  return {
    event_count: ledger.events.length,
    head_hash: head,
    snapshot_sha256: await sha256Hex(stableStringify(content)),
  }
}

/** The proof page's address for one episode, next to this module. */
export function proofUrl(slug) {
  return new URL(`./proof.html?slug=${encodeURIComponent(slug)}`, import.meta.url).href
}

// ---------------------------------------------------------------------------
// Ledger documents
// ---------------------------------------------------------------------------

let injectedLedger = null

/** Point the core at a parsed ledger instead of fetching one (Node tests). */
export function useLedger(ledger) {
  injectedLedger = ledger
}

/** Read the published ledger this site ships. */
export async function fetchShippedLedger() {
  if (injectedLedger) return structuredClone(injectedLedger)
  const response = await fetch(LEDGER_URL, { cache: 'no-cache' })
  if (!response.ok) throw new Error(`The studio ledger answered ${response.status}.`)
  return response.json()
}

function readLocalCopy(baseSeal) {
  try {
    const raw = globalThis.localStorage?.getItem(STORAGE.ledger)
    if (!raw) return null
    const saved = JSON.parse(raw)
    // A different shipped ledger means this copy is stale: start from the site's.
    if (!saved || saved.base !== baseSeal || !saved.ledger) return null
    return saved.ledger
  } catch {
    return null
  }
}

function writeLocalCopy(baseSeal, ledger) {
  try {
    globalThis.localStorage?.setItem(STORAGE.ledger, JSON.stringify({ base: baseSeal, ledger }))
  } catch {
    // A private-mode browser without storage still gets a working read surface.
  }
}

// ---------------------------------------------------------------------------
// The studio
// ---------------------------------------------------------------------------

export class Studio {
  constructor(ledger, baseSeal) {
    this.ledger = ledger
    this.baseSeal = baseSeal
    this.local = Boolean(baseSeal)
  }

  static async load() {
    const shipped = await fetchShippedLedger()
    const baseSeal = shipped.sealed?.snapshot_sha256 ?? ''
    const local = readLocalCopy(baseSeal)
    return new Studio(local ?? shipped, baseSeal)
  }

  get project() {
    return this.ledger.project
  }

  get cuts() {
    return this.ledger.cuts
  }

  get version() {
    return this.ledger.version
  }

  /** Credits committed by paid cuts, and what the hard cap leaves. */
  creditTotals() {
    const committed = this.cuts.reduce((sum, cut) => sum + (cut.billed_credits || 0), 0)
    const budget = this.project.budget_credits
    const cents = this.project.credit_usd_cents ?? DEFAULT_CENTS_PER_100
    return {
      committed,
      budget,
      remaining: Math.max(0, budget - committed),
      over: committed > budget,
      percent_used: budget > 0 ? Math.min(999, Math.round((committed / budget) * 100)) : 0,
      cents_per_100: cents,
      usd_committed: Number(creditsToUsd(committed, cents).toFixed(2)),
      usd_remaining: Number(creditsToUsd(Math.max(0, budget - committed), cents).toFixed(2)),
    }
  }

  /** Cuts that share a generation fingerprint, with whether any of them was paid. */
  duplicateGroups() {
    const groups = new Map()
    for (const cut of this.cuts) {
      if (!cut.fingerprint) continue
      const group = groups.get(cut.fingerprint) ?? []
      group.push(cut)
      groups.set(cut.fingerprint, group)
    }
    const duplicates = []
    for (const [fingerprint, group] of groups) {
      if (group.length < 2) continue
      const paid = group.filter((cut) => (cut.billed_credits || 0) > 0)
      duplicates.push({
        fingerprint: `${fingerprint.slice(0, 12)}…`,
        cut_nos: group.map((cut) => cut.cut_no),
        paid_credits: paid.reduce((sum, cut) => sum + cut.billed_credits, 0),
        blocked: paid.length > 0,
        note: paid.length
          ? `Cut ${paid.map((cut) => String(cut.cut_no).padStart(2, '0')).join(', ')} already paid for this exact shot.`
          : 'Drafts only; nothing has been paid yet.',
      })
    }
    return duplicates
  }

  proofStatus() {
    const seal = this.ledger.sealed ?? { event_count: this.ledger.events.length, head_hash: '', snapshot_sha256: '' }
    const slug = this.project.slug
    return {
      published: Boolean(this.project.published),
      published_at: this.project.published_at ?? null,
      slug,
      url: proofUrl(slug),
      event_count: seal.event_count,
      head_hash: seal.head_hash,
      snapshot_sha256: seal.snapshot_sha256,
    }
  }

  /**
   * The read action's payload: the studio, its cuts, the credit position, the
   * duplicate risks and the proof status. No full prompts, no seeds.
   */
  state() {
    const credits = this.creditTotals()
    const proof = this.proofStatus()
    return {
      site: 'CutProof',
      episode: {
        slug: this.project.slug,
        title: this.project.title,
        client: this.project.client,
        kind: this.project.kind,
        aspect_ratio: this.project.aspect_ratio,
        due_date: this.project.due_date,
        summary: this.project.summary,
      },
      credits,
      cuts: this.cuts.map((cut) => ({
        cut_no: cut.cut_no,
        title: cut.title,
        status: cut.status,
        model: cut.model,
        model_label: getModelPreset(cut.model)?.label ?? cut.model,
        resolution: cut.resolution,
        duration_sec: cut.duration_sec,
        billed_credits: cut.billed_credits || 0,
        attempts: cut.attempts || 0,
        include_in_proof: Boolean(cut.include_in_proof),
        prompt_excerpt: cut.prompt_excerpt,
        media: cut.media
          ? {
              filename: cut.media.filename,
              sha256: cut.media.sha256,
              size_bytes: cut.media.size_bytes,
              mime_type: cut.media.mime_type,
              url: cut.media.url,
            }
          : null,
        defect_note: cut.defect_note ?? null,
      })),
      duplicate_risks: this.duplicateGroups(),
      rate_card: MODEL_PRESETS.map((preset) => ({
        model: preset.id,
        label: preset.label,
        vendor: preset.vendor,
        credits_per_second_480p: preset.creditsPerSecond,
      })),
      proof,
      version: this.ledger.version,
      ledger_generated: this.ledger.generated,
      what_this_cannot_do: [
        'Run a generation or spend credits: the agent quotes a run, and a person starts it in the studio.',
        'Add, edit, delete or re-order a cut, change a model or resolution on a stored cut, or approve a cut.',
        'Attach a new file to a cut. A visitor can hash a file in the verifier on this page.',
        'Take payment, sign a client approval, or change the project budget.',
      ],
    }
  }

  /** Compare one SHA-256 against the digests recorded on this episode's cuts. */
  verifyMediaHash(args) {
    const checked = String(args.sha256 ?? '').trim().toLowerCase().replace(/^sha256:/, '')
    if (!/^[0-9a-f]{64}$/.test(checked)) {
      return {
        ok: false,
        reason: 'Pass the SHA-256 as 64 hex characters, such as 270188f0e06555e4…25c3a.',
      }
    }
    let pool = this.cuts.filter((cut) => cut.media?.sha256)
    if (args.cut_no !== undefined && args.cut_no !== null) {
      pool = pool.filter((cut) => cut.cut_no === args.cut_no)
      if (!pool.length) {
        return { ok: false, reason: `Cut ${args.cut_no} has no delivered file recorded, so there is nothing to match.` }
      }
    }
    const hit = pool.find((cut) => cut.media.sha256 === checked)
    if (hit) {
      return {
        ok: true,
        match: true,
        checked_sha256: checked,
        cut_no: hit.cut_no,
        title: hit.title,
        status: hit.status,
        filename: hit.media.filename,
        size_bytes: hit.media.size_bytes,
        mime_type: hit.media.mime_type,
        include_in_proof: Boolean(hit.include_in_proof),
        file_url: hit.media.url,
        note: `This is exactly the file recorded on Cut ${String(hit.cut_no).padStart(2, '0')}, so the delivery and the ledger agree.`,
      }
    }
    return {
      ok: true,
      match: false,
      checked_sha256: checked,
      compared: pool.map((cut) => ({
        cut_no: cut.cut_no,
        title: cut.title,
        filename: cut.media.filename,
        sha256_prefix: `${cut.media.sha256.slice(0, 12)}…`,
      })),
      note: `No cut on this episode has this digest. ${pool.length} recorded file${
        pool.length === 1 ? '' : 's'
      } compared; the file is not one this studio delivered.`,
    }
  }

  /**
   * Price one planned run against the remaining hard cap and the paid cuts.
   * Reads only: nothing is locked, spent or written.
   */
  async quoteRun(args) {
    const model = getModelPreset(args.model)
    const resolution = getResolutionPreset(args.resolution)
    if (!model) return { ok: false, reason: `Unknown model "${args.model}". Use an id from the rate card.` }
    if (!resolution) return { ok: false, reason: `Unknown resolution "${args.resolution}". Use 480p, 720p or 1080p.` }
    const duration = Number(args.duration_sec)
    if (!Number.isInteger(duration) || duration < DURATION_MIN || duration > DURATION_MAX) {
      return { ok: false, reason: `A run is ${DURATION_MIN}–${DURATION_MAX} seconds; got ${args.duration_sec}.` }
    }
    const prompt = String(args.prompt ?? '')
    if (prompt.trim().length < 8) {
      return { ok: false, reason: 'Pass the prompt that will be generated, so the duplicate check has something to compare.' }
    }

    const promptHash = await computePromptHash(prompt)
    const fingerprint = await computeFingerprint({
      prompt,
      model: args.model,
      resolution: args.resolution,
      durationSec: duration,
      seedLabel: args.seed_label,
      refLabel: args.ref_label,
    })

    const exact = this.cuts.filter((cut) => cut.prompt_hash === promptHash)
    const near = []
    for (const cut of this.cuts) {
      const similarity = promptSimilarity(prompt, cut.prompt_excerpt)
      if (similarity >= SIMILARITY_WARN) {
        near.push({
          cut_no: cut.cut_no,
          title: cut.title,
          status: cut.status,
          billed_credits: cut.billed_credits || 0,
          similarity,
          exact_prompt: cut.prompt_hash === promptHash,
        })
      }
    }
    near.sort((a, b) => b.similarity - a.similarity)
    const sameFingerprint = this.cuts.filter((cut) => cut.fingerprint === fingerprint)
    const paidExact = exact.filter((cut) => (cut.billed_credits || 0) > 0)
    const paidNear = near.filter((hit) => hit.billed_credits > 0)

    const breakdown = costBreakdown({ model: args.model, resolution: args.resolution, durationSec: duration })
    const totals = this.creditTotals()
    const remainingAfter = totals.remaining - breakdown.credits
    let level = 'ok'
    if (breakdown.credits > totals.remaining) level = 'blocked'
    else if (remainingAfter <= totals.budget * 0.2) level = 'warning'

    const risks = []
    if (paidExact.length) {
      risks.push({
        code: 'duplicate_paid_prompt',
        severity: 'block',
        title: `This exact prompt was already paid for on Cut ${paidExact
          .map((cut) => String(cut.cut_no).padStart(2, '0'))
          .join(', ')}`,
        detail: `${paidExact.map((cut) => `${cut.billed_credits} credits`).join(', ')} already billed on the same prompt. A second run would pay twice for one shot.`,
      })
    } else if (paidNear.length && paidNear[0].similarity >= SIMILARITY_BLOCK) {
      const hit = paidNear[0]
      risks.push({
        code: 'duplicate_near_block',
        severity: 'block',
        title: `Near-copy of Cut ${String(hit.cut_no).padStart(2, '0')} “${hit.title}”`,
        detail: `${Math.round(hit.similarity * 100)}% token match with a cut that already spent ${hit.billed_credits} credits.`,
      })
    } else if (paidNear.length) {
      const hit = paidNear[0]
      risks.push({
        code: 'duplicate_near_warn',
        severity: 'warn',
        title: `Close to Cut ${String(hit.cut_no).padStart(2, '0')} “${hit.title}”`,
        detail: `${Math.round(hit.similarity * 100)}% token match with a paid cut. Make the difference intentional: a new seed, reference or shot list.`,
      })
    }
    if (sameFingerprint.length) {
      risks.push({
        code: 'same_fingerprint',
        severity: (sameFingerprint.some((cut) => cut.billed_credits > 0) ? 'block' : 'info'),
        title: `${sameFingerprint.length} cut${sameFingerprint.length === 1 ? '' : 's'} already carry this model, resolution, duration and seed combination`,
        detail: `Cuts ${sameFingerprint
          .map((cut) => String(cut.cut_no).padStart(2, '0'))
          .join(', ')} use the same generation fingerprint.`,
      })
    }

    // Continuity checks, the same ones the studio's preflight uses.
    const lower = normalizePrompt(prompt)
    const aspect = this.project.aspect_ratio
    const aspectMentioned =
      prompt.includes(aspect) ||
      /\b(9:16|16:9|1:1|4:5)\b/.test(prompt) ||
      /\bvertical\b|\bhorizontal\b|\bsquare\b|\bportrait\b|\blandscape\b/.test(lower)
    if (!aspectMentioned) {
      risks.push({
        code: 'missing_aspect_ratio',
        severity: 'warn',
        title: `Aspect ratio ${aspect} is not in the prompt`,
        detail: 'Video models drift to their training aspect when it is unstated. Name the frame so the delivered cut matches the episode.',
      })
    }
    if (!/\b\d{1,2}\s*(s|sec|secs|second|seconds)\b/.test(lower)) {
      risks.push({
        code: 'missing_duration',
        severity: 'warn',
        title: `Duration (${duration}s) is not in the prompt`,
        detail: 'State the shot length so the camera move is paced for the seconds you priced.',
      })
    }
    const characterLock =
      /consistent face|same (face|character|woman|man|person)|wardrobe|outfit|costume|character sheet|char-sheet|reference (pack|sheet|image)/.test(
        lower,
      ) || Boolean(args.ref_label)
    if (!characterLock) {
      risks.push({
        code: 'missing_character_lock',
        severity: 'warn',
        title: 'No character or wardrobe lock',
        detail: 'Name the character sheet or add a wardrobe/face lock, or the shot will not cut together with the rest of the episode.',
      })
    }
    const physicsHints = [
      [/\bhands?\b|\bfingers?\b|\bgrip\b/, 'hands and fingers — add “no extra fingers, no fused hands”'],
      [/\bphone\b|\bglass\b|\bcup\b|\bbottle\b/, 'props held against the body — add “no object passing through the hand”'],
      [/\bwater\b|\brain\b|\bsplash\b/, 'fluid simulation — add “no floating droplets”'],
      [/\blips?\b|\bmouth\b|\bspeaks?\b|\bdialogue\b/, 'mouth shapes — add “no lip-sync artefacts”'],
    ].filter(([word]) => word.test(lower))
    const negative = normalizePrompt(args.negative_prompt)
    const guarded = /\bno (extra|fused|floating|warped|melting)\b|\bno .*hands?\b|\bno .*fingers?\b/.test(negative)
    if (physicsHints.length && !guarded) {
      risks.push({
        code: 'physics_risk',
        severity: 'warn',
        title: 'Describes a shot physics usually breaks',
        detail: `The prompt mentions ${physicsHints.map(([, hint]) => hint).join('; ')}, and no negative prompt guards it.`,
      })
    }

    const blockedByRisk = risks.some((risk) => risk.severity === 'block')
    const decision = blockedByRisk ? 'blocked' : level
    return {
      ok: true,
      decision,
      quote: {
        model: args.model,
        model_label: model.label,
        resolution: args.resolution,
        duration_sec: duration,
        credits: breakdown.credits,
        raw_credits: breakdown.raw,
        usd: Number(creditsToUsd(breakdown.credits, totals.cents_per_100).toFixed(2)),
        arithmetic: `${model.creditsPerSecond} cr/s × ${duration}s × ${breakdown.multiplier} = ${breakdown.raw} → ${breakdown.credits} credits`,
      },
      budget: {
        budget_credits: totals.budget,
        committed: totals.committed,
        remaining_before: totals.remaining,
        remaining_after: remainingAfter,
        percent_used_after: totals.budget > 0 ? Math.round(((totals.committed + breakdown.credits) / totals.budget) * 100) : 0,
        level,
      },
      duplicate: {
        exact_prompt: exact.map((cut) => cut.cut_no),
        nearest: near.slice(0, 3),
        same_fingerprint: sameFingerprint.map((cut) => cut.cut_no),
        fingerprint: `${fingerprint.slice(0, 12)}…`,
      },
      risks,
      next_step:
        decision === 'blocked'
          ? 'Do not start this run. Change the shot, the seed or the reference, or raise the budget in the studio.'
          : 'A person starts the run in the studio; the agent cannot spend credits.',
      version: this.ledger.version,
    }
  }

  /** Read-only view of what publishProof would do, for the confirmation dialog. */
  checkPublish(args) {
    const expected = args?.expected_version
    if (!Number.isInteger(expected)) return { ok: false, reason: 'expected_version is required.' }
    if (expected !== this.ledger.version) {
      return {
        ok: false,
        reason: `The ledger moved to version ${this.ledger.version} since you read it. Read the studio state again and retry.`,
      }
    }
    const totals = this.creditTotals()
    const included = this.cuts.filter((cut) => cut.include_in_proof)
    return {
      ok: true,
      details: {
        Episode: this.project.title,
        'Cuts on the proof': `${included.length} of ${this.cuts.length}`,
        'Credits committed': `${totals.committed} of ${totals.budget}`,
        'Chain events now': this.ledger.events.length,
        'Page it will publish': `proof.html?slug=${this.project.slug}`,
        Ledger: `version ${this.ledger.version}`,
      },
    }
  }

  /**
   * Publish (or re-publish) the proof page: appends a `proof.published` event to
   * the chain, re-seals the ledger and writes the visitor's copy. The event
   * carries the cut count, the credits and the hash it follows, so the page can
   * prove nothing older moved.
   */
  async publishProof(args) {
    const check = this.checkPublish(args)
    if (!check.ok) return check
    const totals = this.creditTotals()
    const included = this.cuts.filter((cut) => cut.include_in_proof)
    const prevHash = this.ledger.events.length
      ? this.ledger.events[this.ledger.events.length - 1].event_hash
      : GENESIS_HASH
    const createdAt = new Date().toISOString().replace(/Z$/, '000Z')
    const payload = {
      slug: this.project.slug,
      cuts_in_proof: included.length,
      cuts_total: this.cuts.length,
      credits_committed: totals.committed,
      budget_credits: totals.budget,
      head_before: prevHash,
    }
    const digestInput = chainDigestInput({
      prevHash,
      project: this.project.slug,
      type: 'proof.published',
      cutNo: null,
      payload,
      createdAt,
    })
    const event = {
      seq: this.ledger.events.length + 1,
      type: 'proof.published',
      cut_no: null,
      payload,
      created_at: createdAt,
      prev_hash: prevHash,
      digest_input: digestInput,
      event_hash: await sha256Hex(digestInput),
    }
    this.ledger.events.push(event)
    this.project.published = true
    this.project.published_at = createdAt
    this.ledger.version = this.ledger.version + 1
    this.ledger.sealed = await sealLedger(this.ledger)
    if (this.local || this.baseSeal) writeLocalCopy(this.baseSeal, this.ledger)
    return {
      ok: true,
      slug: this.project.slug,
      title: this.project.title,
      published_at: createdAt,
      proof_url: proofUrl(this.project.slug),
      event_count: this.ledger.sealed.event_count,
      head_hash: this.ledger.sealed.head_hash,
      snapshot_sha256: this.ledger.sealed.snapshot_sha256,
      version: this.ledger.version,
      note: 'The proof page re-hashes the whole chain in the browser; this event is the newest link in it.',
    }
  }
}

/** Load the studio the page works on: the visitor's copy when it still matches. */
export async function loadStudio() {
  return Studio.load()
}
