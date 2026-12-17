import { NextResponse } from 'next/server'
import { analyzePrompt, mergeLlmFindings, type PreflightFinding, type PreflightResult } from '@/lib/preflight'
import type { ModelId, ResolutionId } from '@/lib/types'

/**
 * Optional server-side enrichment for the prompt preflight.
 *
 * The deterministic engine in `lib/preflight.ts` always runs first and is what
 * the app ships with. When a model key is configured, this route asks a model
 * for extra continuity/physics findings and merges them in; if the call fails or
 * times out, the heuristic result is returned unchanged with a note.
 *
 * Configuration (all optional):
 *   OPENAI_API_KEY               direct OpenAI chat completion
 *   OPENAI_PREFLIGHT_MODEL       defaults to gpt-4o-mini
 *   PREFLIGHT_LLM_URL            any Bedrock-compatible proxy/Lambda URL that
 *                                accepts {prompt, system} and returns {text}
 *   PREFLIGHT_LLM_API_KEY        bearer token for that proxy
 *
 * No key, no problem: the heuristic path needs no network at all.
 */

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

type Body = {
  prompt?: string
  negative_prompt?: string
  model?: string
  resolution?: string
  duration_sec?: number
  aspect_ratio?: string
  seed_label?: string
  ref_label?: string
  budget?: number
  spent?: number
  cents_per_100?: number
}

const SYSTEM_PROMPT = `You are a film-continuity supervisor for short vertical AI video.
Review the shot prompt and return ONLY JSON of the shape {"findings":[{"code":"snake_case","severity":"info|warn|block","title":"short","detail":"one sentence"}],"note":"one sentence"}.
Look for: continuity failures between shots (wardrobe, hair, props, light direction), physics that image-to-video models usually break, missing camera or duration instructions, and prompt ambiguity that would waste a paid generation.
Do not repeat findings already listed. Maximum 4 findings. Never rewrite the prompt.`

function clampString(value: unknown, max: number): string {
  return typeof value === 'string' ? value.slice(0, max) : ''
}

function parseFindings(text: string): { findings: PreflightFinding[]; note: string } | null {
  try {
    const start = text.indexOf('{')
    const end = text.lastIndexOf('}')
    if (start === -1 || end === -1) return null
    const parsed = JSON.parse(text.slice(start, end + 1)) as {
      findings?: { code?: string; severity?: string; title?: string; detail?: string }[]
      note?: string
    }
    const findings = (parsed.findings ?? [])
      .filter((finding) => finding && typeof finding.title === 'string' && typeof finding.detail === 'string')
      .slice(0, 4)
      .map((finding, index) => ({
        code: `llm_${(finding.code ?? `finding_${index}`).replace(/[^a-z0-9_]/gi, '_').toLowerCase()}`,
        severity: (['info', 'warn', 'block'].includes(finding.severity ?? '')
          ? finding.severity
          : 'warn') as PreflightFinding['severity'],
        title: String(finding.title).slice(0, 120),
        detail: String(finding.detail).slice(0, 400),
      }))
    return { findings, note: typeof parsed.note === 'string' ? parsed.note.slice(0, 300) : '' }
  } catch {
    return null
  }
}

async function enrich(userPrompt: string): Promise<{ findings: PreflightFinding[]; note: string } | null> {
  const openaiKey = process.env.OPENAI_API_KEY
  const proxyUrl = process.env.PREFLIGHT_LLM_URL
  const proxyKey = process.env.PREFLIGHT_LLM_API_KEY

  if (!openaiKey && !proxyUrl) return null

  const signal = AbortSignal.timeout(12_000)

  if (openaiKey) {
    const model = process.env.OPENAI_PREFLIGHT_MODEL || 'gpt-4o-mini'
    const response = await fetch('https://api.openai.com/v1/chat/completions', {
      method: 'POST',
      signal,
      headers: { 'content-type': 'application/json', authorization: `Bearer ${openaiKey}` },
      body: JSON.stringify({
        model,
        temperature: 0.2,
        max_tokens: 600,
        response_format: { type: 'json_object' },
        messages: [
          { role: 'system', content: SYSTEM_PROMPT },
          { role: 'user', content: userPrompt },
        ],
      }),
    })
    if (!response.ok) return null
    const data = (await response.json()) as { choices?: { message?: { content?: string } }[] }
    const text = data.choices?.[0]?.message?.content ?? ''
    return parseFindings(text)
  }

  if (proxyUrl) {
    const response = await fetch(proxyUrl, {
      method: 'POST',
      signal,
      headers: {
        'content-type': 'application/json',
        ...(proxyKey ? { authorization: `Bearer ${proxyKey}` } : {}),
      },
      body: JSON.stringify({ system: SYSTEM_PROMPT, prompt: userPrompt }),
    })
    if (!response.ok) return null
    const data = (await response.json()) as { text?: string; findings?: PreflightFinding[]; note?: string }
    if (Array.isArray(data.findings)) {
      return { findings: data.findings.slice(0, 4), note: data.note ?? '' }
    }
    return parseFindings(data.text ?? '')
  }

  return null
}

export async function POST(request: Request) {
  let body: Body
  try {
    body = (await request.json()) as Body
  } catch {
    return NextResponse.json({ error: 'Invalid JSON body.' }, { status: 400 })
  }

  const prompt = clampString(body.prompt, 4000)
  if (prompt.trim().length < 3) {
    return NextResponse.json({ error: 'Add a prompt before running the preflight.' }, { status: 400 })
  }

  const base = await analyzePrompt(
    {
      prompt,
      negativePrompt: clampString(body.negative_prompt, 2000),
      model: (body.model ?? 'seedance-2.5-flash') as ModelId,
      resolution: (body.resolution ?? '480p') as ResolutionId,
      durationSec: Math.min(60, Math.max(1, Number(body.duration_sec) || 12)),
      aspectRatio: clampString(body.aspect_ratio, 8),
      seedLabel: clampString(body.seed_label, 80),
      refLabel: clampString(body.ref_label, 160),
      budget: typeof body.budget === 'number' ? body.budget : undefined,
      spent: typeof body.spent === 'number' ? body.spent : undefined,
      centsPer100: typeof body.cents_per_100 === 'number' ? body.cents_per_100 : undefined,
    },
    [],
  )

  const configured = Boolean(process.env.OPENAI_API_KEY || process.env.PREFLIGHT_LLM_URL)
  let result: PreflightResult = base
  let enrichmentNote = configured
    ? 'No model key configured on this deployment — heuristic engine only.'
    : 'Heuristic engine only. Set OPENAI_API_KEY or PREFLIGHT_LLM_URL for model-assisted review.'

  if (configured) {
    try {
      const extra = await enrich(
        [
          `Shot prompt: ${prompt}`,
          body.negative_prompt ? `Negative prompt: ${body.negative_prompt}` : 'Negative prompt: (none)',
          `Model: ${body.model ?? 'seedance-2.5-flash'} · ${body.resolution ?? '480p'} · ${
            body.duration_sec ?? 12
          }s · aspect ${body.aspect_ratio ?? '9:16'}`,
          `Already reported by the heuristic engine: ${
            base.findings.map((finding) => finding.code).join(', ') || 'none'
          }`,
        ].join('\n'),
      )
      if (extra) {
        result = mergeLlmFindings(base, { findings: extra.findings, note: extra.note || undefined })
        enrichmentNote = extra.note || 'Model-assisted review merged with the heuristic report.'
      } else {
        enrichmentNote = 'The model call failed or returned nothing usable; heuristic report only.'
      }
    } catch {
      enrichmentNote = 'The model call timed out; heuristic report only.'
    }
  }

  return NextResponse.json({ result, enrichment: { configured, note: enrichmentNote } })
}
