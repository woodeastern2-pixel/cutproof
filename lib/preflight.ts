import { computePromptHash, normalizePrompt } from './hash.ts'
import { quoteRun, type RunQuote } from './cost-guard.ts'
import type { CutStatus, ModelId, ResolutionId } from './types'

/**
 * Prompt preflight.
 *
 * Two questions before a credit is spent:
 *   1. Did we already pay for this exact (or almost exact) prompt? A second
 *      click, a pasted draft, or a one-word edit can quietly burn a whole shot.
 *   2. Is this prompt actually producible — does it state the aspect ratio,
 *      duration, and character/wardrobe lock, and does it warn the model about
 *      the physics that usually break (hands, glass, faces)?
 *
 * The engine is deterministic and dependency-free so it always works in the
 * browser, on the server, and in tests. `enrichWithLlm` on the server route can
 * add findings on top when an API key is configured; it never replaces this.
 */

export type PreflightSeverity = 'info' | 'warn' | 'block'

export type PreflightFinding = {
  code: string
  severity: PreflightSeverity
  title: string
  detail: string
}

export type RecentCut = {
  id: number
  cut_no: number
  title: string
  status: CutStatus
  prompt_excerpt: string
  prompt_hash: string
  billed_credits: number
  /** Full prompt is only available to the owner; optional. */
  prompt?: string
}

export type SimilarCut = {
  cutNo: number
  title: string
  status: CutStatus
  billedCredits: number
  similarity: number
  exact: boolean
}

export type PreflightInput = {
  prompt: string
  negativePrompt?: string
  model: ModelId | string
  resolution: ResolutionId | string
  durationSec: number
  aspectRatio?: string
  seedLabel?: string
  refLabel?: string
  /** Project hard cap context, when the caller knows it. */
  budget?: number
  spent?: number
  centsPer100?: number
  /** Excerpts of the neighbouring cuts, used for continuity hints. */
  previousCut?: { cutNo: number; title: string; excerpt: string } | null
}

export type PreflightResult = {
  level: 'clear' | 'caution' | 'stop'
  score: number
  findings: PreflightFinding[]
  similar: SimilarCut[]
  quote: RunQuote | null
  stats: { words: number; tokens: number; normalizedLength: number }
  source: 'heuristic' | 'heuristic+llm'
  llm: { used: boolean; note: string } | null
}

const STOP_WORDS = new Set(
  'a an the and or of to in on at for with from by as is are was were be being been it its this that these those into over under then than very just with without while'.split(
    ' ',
  ),
)

export function tokenize(input: string): string[] {
  return normalizePrompt(input)
    .replace(/[^a-z0-9\u00c0-\u024f\uac00-\ud7a3\s]/g, ' ')
    .split(/\s+/)
    .filter((token) => token.length > 1 && !STOP_WORDS.has(token))
}

function jaccard(a: Set<string>, b: Set<string>): number {
  if (a.size === 0 && b.size === 0) return 1
  if (a.size === 0 || b.size === 0) return 0
  let shared = 0
  for (const value of a) if (b.has(value)) shared += 1
  return shared / (a.size + b.size - shared)
}

function bigrams(tokens: string[]): Set<string> {
  const set = new Set<string>()
  for (let i = 0; i < tokens.length - 1; i += 1) set.add(`${tokens[i]} ${tokens[i + 1]}`)
  return set
}

/**
 * 0–1 similarity: two thirds token overlap, one third word-pair overlap, so a
 * reordered or lightly edited prompt still scores high. Identical normalized
 * text is 1 by definition.
 */
export function promptSimilarity(left: string, right: string): number {
  if (!left.trim() || !right.trim()) return 0
  if (normalizePrompt(left) === normalizePrompt(right)) return 1
  const leftTokens = tokenize(left)
  const rightTokens = tokenize(right)
  const tokenScore = jaccard(new Set(leftTokens), new Set(rightTokens))
  const pairScore = jaccard(bigrams(leftTokens), bigrams(rightTokens))
  return Number((tokenScore * 0.66 + pairScore * 0.34).toFixed(4))
}

export const SIMILARITY_BLOCK = 0.94
export const SIMILARITY_WARN = 0.82

const CAMERA_JUMP = [
  'cut to',
  'jump cut',
  'whip pan',
  'snap zoom',
  'sudden zoom',
  'hard cut',
  'smash cut',
  'camera jumps',
]

const PHYSICS_RISK: { word: RegExp; hint: string }[] = [
  { word: /\bhands?\b|\bfingers?\b|\bgrip\b/, hint: 'hands and fingers — add “no extra fingers, no fused hands”' },
  { word: /\bphone\b|\bglass\b|\bcup\b|\bbottle\b/, hint: 'props held against the body — add “no object passing through the hand”' },
  { word: /\bwater\b|\brain\b|\bsplash\b/, hint: 'fluid simulation — add “no floating droplets, no static rain”' },
  { word: /\blips?\b|\bmouth\b|\bspeaks?\b|\bdialogue\b/, hint: 'mouth shapes — add “no lip-sync artefacts, consistent teeth”' },
  { word: /\bmirror\b|\breflection\b/, hint: 'reflections — add “single consistent reflection”' },
]

function hasAny(text: string, patterns: RegExp[]): boolean {
  return patterns.some((pattern) => pattern.test(text))
}

/**
 * Deterministic preflight. Awaiting is only for the prompt hash, which lets the
 * exact-duplicate check work against the hash stored on each cut.
 */
export async function analyzePrompt(
  input: PreflightInput,
  recentCuts: RecentCut[] = [],
): Promise<PreflightResult> {
  const prompt = input.prompt ?? ''
  const negative = input.negativePrompt ?? ''
  const promptHash = prompt.trim() ? await computePromptHash(prompt) : ''
  const tokens = tokenize(prompt)
  const words = prompt.trim() ? prompt.trim().split(/\s+/).length : 0
  const lower = normalizePrompt(prompt)
  const findings: PreflightFinding[] = []

  // --- 1. Duplicate and near-duplicate prompts --------------------------------
  const similar: SimilarCut[] = []
  for (const cut of recentCuts) {
    if (!prompt.trim()) break
    const exact = Boolean(promptHash) && cut.prompt_hash === promptHash
    const candidate = cut.prompt ?? cut.prompt_excerpt
    const similarity = exact ? 1 : promptSimilarity(prompt, candidate)
    if (exact || similarity >= SIMILARITY_WARN) {
      similar.push({
        cutNo: cut.cut_no,
        title: cut.title,
        status: cut.status,
        billedCredits: cut.billed_credits,
        similarity,
        exact,
      })
    }
  }
  similar.sort((a, b) => b.similarity - a.similarity)

  const paidHits = similar.filter((hit) => hit.billedCredits > 0)
  if (paidHits.length > 0 && paidHits[0].similarity >= SIMILARITY_BLOCK) {
    const hit = paidHits[0]
    findings.push({
      code: 'duplicate_exact',
      severity: 'block',
      title: hit.exact ? `Same prompt as Cut ${String(hit.cutNo).padStart(2, '0')}` : `Near-copy of Cut ${String(hit.cutNo).padStart(2, '0')}`,
      detail: `“${hit.title}” already spent ${hit.billedCredits} credits. ${Math.round(
        hit.similarity * 100,
      )}% token match — starting this would pay twice for one shot.`,
    })
  } else if (paidHits.length > 0) {
    const hit = paidHits[0]
    findings.push({
      code: 'duplicate_near',
      severity: 'warn',
      title: `Looks close to Cut ${String(hit.cutNo).padStart(2, '0')}`,
      detail: `${Math.round(hit.similarity * 100)}% token match with a paid cut (“${hit.title}”). Rewrite the shot, seed, or reference to make the difference intentional.`,
    })
  }

  // --- 2. Continuity and producibility checks --------------------------------
  const aspect = input.aspectRatio ?? ''
  const aspectMentioned =
    (aspect && prompt.includes(aspect)) ||
    /\b(9:16|16:9|1:1|4:5)\b/.test(prompt) ||
    /\bvertical\b|\bhorizontal\b|\bsquare\b|\bportrait\b|\blandscape\b/.test(lower)
  if (prompt.trim() && !aspectMentioned) {
    findings.push({
      code: 'missing_aspect_ratio',
      severity: 'warn',
      title: aspect ? `Aspect ratio ${aspect} is not in the prompt` : 'No aspect ratio stated',
      detail: 'Video models drift to the training aspect when it is unstated. Name the frame in the prompt so the delivered cut matches the project format.',
    })
  }

  const durationMentioned = /\b\d{1,2}\s*(s|sec|secs|second|seconds)\b/.test(lower)
  if (prompt.trim() && !durationMentioned) {
    findings.push({
      code: 'missing_duration',
      severity: 'warn',
      title: `Duration (${input.durationSec}s) is not in the prompt`,
      detail: 'State the shot length so camera moves are paced for the cut you priced, not for a longer clip you did not budget.',
    })
  }

  const hasCharacterLock = hasAny(lower, [
    /consistent face/,
    /same (face|character|woman|man|person)/,
    /wardrobe|outfit|costume/,
    /character sheet|char-sheet/,
    /reference (pack|sheet|image)/,
  ])
  if (prompt.trim() && !hasCharacterLock && !input.refLabel?.trim()) {
    findings.push({
      code: 'missing_character_lock',
      severity: 'warn',
      title: 'No character or wardrobe lock',
      detail: 'Name the character sheet or add a wardrobe/face lock, or this shot will not cut together with the rest of the episode.',
    })
  }

  const cameraJump = CAMERA_JUMP.find((phrase) => lower.includes(phrase))
  if (cameraJump) {
    findings.push({
      code: 'camera_jump',
      severity: 'warn',
      title: `Hard camera move: “${cameraJump}”`,
      detail: 'A jump or whip inside a single generation usually breaks motion continuity. Cut it in the edit, or split it into two shots so each one stays stable.',
    })
  }

  const physicsHits = PHYSICS_RISK.filter((risk) => risk.word.test(lower))
  const physicsGuarded = /\bno (extra|fused|floating|warped|melting)\b|\bno .*hands?\b|\bno .*fingers?\b/.test(
    normalizePrompt(negative),
  )
  if (physicsHits.length > 0 && !physicsGuarded) {
    findings.push({
      code: 'physics_risk',
      severity: 'warn',
      title: 'Physics risk without a negative guard',
      detail: `This prompt touches ${physicsHits.map((risk) => risk.hint).join('; ')}. Add the negative prompt before spending credits.`,
    })
  }

  if (prompt.trim() && !negative.trim()) {
    findings.push({
      code: 'missing_negative_prompt',
      severity: 'info',
      title: 'No negative prompt',
      detail: 'A short negative list (“no extra hands, no text overlays”) is the cheapest way to avoid a paid retry.',
    })
  }

  if (prompt.trim() && words < 18) {
    findings.push({
      code: 'prompt_too_short',
      severity: 'warn',
      title: `Prompt is only ${words} words`,
      detail: 'Short prompts leave the model to invent framing, lighting, and wardrobe. Describe subject, camera, light, and continuity.',
    })
  }

  if (prompt.trim() && !input.seedLabel?.trim()) {
    findings.push({
      code: 'missing_seed',
      severity: 'info',
      title: 'No seed label',
      detail: 'Record the seed so a defect can be reproduced and compared, instead of guessed at.',
    })
  }

  // --- 3. Hard-cap budget check ---------------------------------------------
  let quote: RunQuote | null = null
  if (typeof input.budget === 'number' && typeof input.spent === 'number') {
    quote = quoteRun({
      model: input.model,
      resolution: input.resolution,
      durationSec: input.durationSec,
      budget: input.budget,
      spent: input.spent,
      centsPer100: input.centsPer100,
    })
    if (quote.level === 'blocked') {
      findings.push({
        code: 'budget_cap',
        severity: 'block',
        title: 'Hard cap would be exceeded',
        detail: quote.message,
      })
    } else if (quote.level === 'warning') {
      findings.push({
        code: 'budget_warning',
        severity: 'warn',
        title: 'Close to the project hard cap',
        detail: quote.message,
      })
    }
  }

  const weights: Record<PreflightSeverity, number> = { info: 2, warn: 12, block: 45 }
  const score = Math.min(100, findings.reduce((sum, finding) => sum + weights[finding.severity], 0))
  const level = findings.some((finding) => finding.severity === 'block')
    ? 'stop'
    : findings.some((finding) => finding.severity === 'warn')
      ? 'caution'
      : 'clear'

  return {
    level,
    score,
    findings,
    similar,
    quote,
    stats: { words, tokens: tokens.length, normalizedLength: lower.length },
    source: 'heuristic',
    llm: null,
  }
}

/** Merge server-side LLM findings into the deterministic result. */
export function mergeLlmFindings(
  base: PreflightResult,
  extra: { findings?: PreflightFinding[]; note?: string } | null,
): PreflightResult {
  if (!extra) return base
  const known = new Set(base.findings.map((finding) => finding.code))
  const merged = [
    ...base.findings,
    ...(extra.findings ?? [])
      .filter((finding) => finding && finding.code && !known.has(finding.code))
      .map((finding) => ({
        ...finding,
        severity: (['info', 'warn', 'block'] as const).includes(finding.severity)
          ? finding.severity
          : ('info' as const),
      })),
  ]
  const weights: Record<PreflightSeverity, number> = { info: 2, warn: 12, block: 45 }
  const score = Math.min(100, merged.reduce((sum, finding) => sum + weights[finding.severity], 0))
  const level = merged.some((finding) => finding.severity === 'block')
    ? 'stop'
    : merged.some((finding) => finding.severity === 'warn')
      ? 'caution'
      : 'clear'
  return {
    ...base,
    findings: merged,
    score,
    level,
    source: 'heuristic+llm',
    llm: { used: true, note: extra.note ?? 'Server-side LLM review added to the heuristic report.' },
  }
}
