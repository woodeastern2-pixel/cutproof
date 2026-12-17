import { NextResponse } from 'next/server'

import { GenerationError, runGeneration, type GenerationRequest } from '@/lib/generator'
import { isGenerationProvider, type GenerationProvider } from '@/lib/generation-meta'
import { ServerDataError, requireToken, userDataClient } from '@/lib/server-data'
import {
  isStorageConfigured,
  mediaStorageKey,
  putMediaBytes,
  sanitizeFilename,
  storageConfig,
  StorageError,
} from '@/lib/storage'
import type { AspectRatio, Cut, CutPrivate } from '@/lib/types'

/**
 * Run one AI generation for a cut that is already locked in `generating`.
 *
 * The order is the whole point:
 *   1. The browser moved the cut draft → generating first (conditional update,
 *      credits committed once). A double click can never reach this route twice
 *      with a chargeable cut, because the second update finds no `draft` row.
 *   2. This route re-reads the cut *as the user* (bearer token + RLS) and
 *      refuses anything that is not in `generating`.
 *   3. Only then is a provider called. The output is hashed, stored, and written
 *      back in one update: media columns + `generation_provider` + status
 *      `review`. The database trigger turns that update into the
 *      `media.attached` and `generation.completed` chain events.
 *
 * BYOK keys arrive in the request body, are used once, and are never written to
 * the database, the chain, or the response.
 */

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
export const maxDuration = 120

type Body = {
  cutId?: number
  provider?: string
  apiKey?: string
  webhookUrl?: string
  falModel?: string
  seed?: number
}

function bedrockEnabled(): boolean {
  const flag = (process.env.CUTPROOF_GENERATION_PROVIDER ?? '').toLowerCase()
  return flag === 'bedrock' || process.env.CUTPROOF_BEDROCK_ENABLED === '1'
}

function jsonError(message: string, code: string, status: number) {
  return NextResponse.json({ error: message, code }, { status })
}

async function failGeneration(input: {
  cutId: number
  token: string
  provider: GenerationProvider
  message: string
}): Promise<void> {
  // Leave a readable trace instead of a cut stuck in `generating`: the guard
  // allows generating → defect, and the trigger appends `generation.failed`.
  try {
    const client = userDataClient(input.token)
    await client
      .from('cuts')
      .update({
        status: 'defect',
        defect_note: `Generation failed: ${input.message}`.slice(0, 500),
        generation_provider: input.provider,
      })
      .eq('id', input.cutId)
      .eq('status', 'generating')
      .select('id')
    await client
      .from('cut_generation')
      .update({ error_code: 'FAILED', error_note: input.message.slice(0, 480), finished_at: new Date().toISOString() })
      .eq('cut_id', input.cutId)
      .select('cut_id')
  } catch {
    // The response already carries the error; a second failure here is logged
    // by the platform and must not mask it.
  }
}

export async function POST(request: Request) {
  let body: Body
  try {
    body = (await request.json()) as Body
  } catch {
    return jsonError('Invalid JSON body.', 'INVALID_INPUT', 400)
  }

  const cutId = Number(body.cutId)
  const provider = String(body.provider ?? '')
  if (!Number.isInteger(cutId) || cutId <= 0) {
    return jsonError('A cut id is required.', 'INVALID_INPUT', 400)
  }
  if (!isGenerationProvider(provider) || provider === 'manual') {
    return jsonError('Choose a generation provider.', 'INVALID_INPUT', 400)
  }

  let token: string
  try {
    token = requireToken(request)
  } catch (error) {
    const known = error as ServerDataError
    return jsonError(known.message, known.code, known.status)
  }

  const client = userDataClient(token)

  const cutRes = await client.from('cuts').select('*').eq('id', cutId).maybeSingle()
  if (cutRes.error) {
    return jsonError(cutRes.error.message ?? 'Could not load the cut.', 'DATA', 400)
  }
  if (!cutRes.data) {
    return jsonError('Cut not found.', 'NOT_FOUND', 404)
  }
  const cut = cutRes.data as Cut

  if (cut.status !== 'generating') {
    return jsonError(
      cut.status === 'draft'
        ? 'Start the generation first — the credit lock must commit before any model is called.'
        : `This cut is ${cut.status}, so no generation was started.`,
      'INVALID_STATE',
      409,
    )
  }

  const [privateRes, projectRes] = await Promise.all([
    client.from('cut_private').select('*').eq('cut_id', cutId).maybeSingle(),
    client.from('projects').select('id, aspect_ratio').eq('id', cut.project_id).maybeSingle(),
  ])
  if (privateRes.error) {
    return jsonError(privateRes.error.message ?? 'Could not load the prompt.', 'DATA', 400)
  }
  const prompt = (privateRes.data as CutPrivate | null)?.prompt ?? ''
  const aspectRatio = ((projectRes.data as { aspect_ratio?: AspectRatio } | null)?.aspect_ratio ??
    '9:16') as AspectRatio

  const generationRequest: GenerationRequest = {
    provider,
    prompt,
    negativePrompt: (privateRes.data as CutPrivate | null)?.negative_prompt ?? '',
    aspectRatio,
    durationSec: cut.duration_sec,
    cutNo: cut.cut_no,
    apiKey: typeof body.apiKey === 'string' ? body.apiKey.trim() : undefined,
    webhookUrl: typeof body.webhookUrl === 'string' ? body.webhookUrl.trim() : undefined,
    falModel: typeof body.falModel === 'string' ? body.falModel.trim() : undefined,
    seed: typeof body.seed === 'number' ? body.seed : undefined,
    allowBedrock: bedrockEnabled() || provider === 'demo',
  }

  let output
  try {
    output = await runGeneration(generationRequest)
  } catch (error) {
    const known = error as GenerationError
    const message = known.message || 'The model call failed.'
    await failGeneration({ cutId, token, provider, message })
    return jsonError(message, known.code ?? 'PROVIDER_ERROR', known.status ?? 502)
  }

  // Store the bytes when a bucket is configured; otherwise keep the digest and
  // say plainly that the file itself was not retained.
  let storageKey = `local://generated/${output.sha256}/${sanitizeFilename(output.filename)}`
  let stored: 's3' | 'local' = 'local'
  if (isStorageConfigured()) {
    const key = mediaStorageKey({
      projectId: cut.project_id,
      sha256: output.sha256,
      filename: output.filename,
    })
    try {
      await putMediaBytes({ key, bytes: output.bytes, contentType: output.mimeType })
      storageKey = key
      stored = 's3'
    } catch (error) {
      const storageError = error as StorageError
      // A storage failure must not lose the paid generation: record the digest
      // and let the owner retry the upload from the drawer.
      await failGeneration({
        cutId,
        token,
        provider,
        message: `Output was generated (SHA-256 ${output.sha256.slice(0, 12)}…) but could not be stored: ${storageError.message}`,
      })
      return jsonError(
        `Generated, but storing the file failed: ${storageError.message}`,
        'STORAGE_FAILED',
        502,
      )
    }
  }

  const media = {
    media_sha256: output.sha256,
    media_filename: output.filename,
    media_size_bytes: output.bytes.byteLength,
    media_mime_type: output.mimeType,
    media_storage_key: storageKey,
    media_preview: '',
  }

  const complete = await client
    .from('cuts')
    .update({
      ...media,
      generation_provider: provider,
      status: 'review',
    })
    .eq('id', cutId)
    .eq('status', 'generating')
    .select('*')

  if (complete.error || !complete.data || complete.data.length === 0) {
    return jsonError(
      'The file was generated but the cut could not be moved to review. Refresh and attach the digest again.',
      'CONFLICT',
      409,
    )
  }

  const generationRow = {
    cut_id: cutId,
    project_id: cut.project_id,
    provider,
    model_id: output.modelId,
    job_id: output.jobId,
    output_sha256: output.sha256,
    storage_key: storageKey,
    finished_at: new Date().toISOString(),
    error_code: '',
    error_note: '',
  }
  const updated = await client.from('cut_generation').update(generationRow).eq('cut_id', cutId).select('cut_id')
  if (!updated.error && (!updated.data || updated.data.length === 0)) {
    await client.from('cut_generation').insert({
      ...generationRow,
      started_at: new Date().toISOString(),
    })
  }

  const downloadUrl =
    stored === 's3'
      ? `/api/media/download?key=${encodeURIComponent(storageKey)}&name=${encodeURIComponent(output.filename)}`
      : null

  return NextResponse.json({
    ok: true,
    cutId,
    provider,
    storage: stored,
    bucket: stored === 's3' ? storageConfig().bucket : null,
    simulated: output.simulated,
    note: output.note,
    jobId: output.jobId,
    modelId: output.modelId,
    media: { ...media, download_url: downloadUrl },
  })
}
