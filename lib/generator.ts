import { createHash } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import path from 'node:path'

import { extensionForMimeType, generatedFilename, sanitizeFilename } from './storage.ts'
import {
  getGenerationProvider,
  pickSampleAsset,
  type GenerationProvider,
} from './generation-meta.ts'
import type { AspectRatio } from './types'

/**
 * Real generation execution.
 *
 * This module is imported only by the `/api/generate` route (Node runtime), so
 * the AWS SDK and outbound fetch calls never reach the browser bundle.
 *
 * Three rules the code enforces, in this order:
 *   1. It never runs without an output contract: an image or clip, its MIME
 *      type, and its SHA-256 — the digest the proof chain records.
 *   2. Bedrock is a deployment credential; BYOK keys are passed per request and
 *      never written anywhere (callers hold them in memory only).
 *   3. Every failure is an explicit error with a code, so the cut goes back to
 *      `defect` with a readable note instead of hanging in `generating`.
 *
 * The pure helpers (frame sizing, demo asset choice, webhook URL validation,
 * base64 parsing) are exported so tests can check them without a network call.
 */

export type GenerationRequest = {
  provider: GenerationProvider
  prompt: string
  negativePrompt?: string
  aspectRatio: AspectRatio
  durationSec: number
  cutNo: number
  /** BYOK only. Never persisted, never logged. */
  apiKey?: string
  /** BYOK webhook only. */
  webhookUrl?: string
  /** BYOK Fal only. */
  falModel?: string
  seed?: number
  /** Server-side limit: allow the deployment's own Bedrock credentials. */
  allowBedrock?: boolean
}

export type GenerationOutput = {
  provider: GenerationProvider
  bytes: Uint8Array
  mimeType: string
  filename: string
  sha256: string
  jobId: string
  modelId: string
  simulated: boolean
  note: string
}

export type GenerationDeps = {


  fetchImpl?: typeof fetch
  readDemoFile?: (filename: string) => Promise<Uint8Array>
  timeoutMs?: number
}

export class GenerationError extends Error {
  code:
    | 'PROVIDER_UNAVAILABLE'
    | 'MISSING_KEY'
    | 'INVALID_INPUT'
    | 'AUTH'
    | 'RATE_LIMITED'
    | 'TIMEOUT'
    | 'PROVIDER_ERROR'
    | 'EMPTY_OUTPUT'
    | 'TOO_LARGE'

  status: number

  constructor(code: GenerationError['code'], message: string, status = 502) {
    super(message)
    this.name = 'GenerationError'
    this.code = code
    this.status = status
  }
}

export const MAX_GENERATED_BYTES = 50 * 1024 * 1024
export const DEFAULT_TIMEOUT_MS = 120_000

/** Nova Canvas works in a fixed set of frame presets; pick the closest one. */
export function novaCanvasFrame(aspectRatio: AspectRatio): { width: number; height: number } {
  switch (aspectRatio) {
    case '16:9':
      return { width: 1152, height: 768 }
    case '1:1':
      return { width: 1024, height: 1024 }
    case '4:5':
      return { width: 768, height: 1152 }
    case '9:16':
    default:
      return { width: 768, height: 1152 }
  }
}

/** OpenAI Images sizes (gpt-image-1 supports 1024x1024, 1024x1536, 1536x1024). */
export function openAiSize(aspectRatio: AspectRatio): '1024x1024' | '1024x1536' | '1536x1024' {
  if (aspectRatio === '16:9') return '1536x1024'
  if (aspectRatio === '1:1') return '1024x1024'
  return '1024x1536'
}

/** Fal image_size keyword. */
export function falImageSize(aspectRatio: AspectRatio): string {
  if (aspectRatio === '16:9') return 'landscape_16_9'
  if (aspectRatio === '1:1') return 'square_hd'
  if (aspectRatio === '4:5') return 'portrait_4_3'
  return 'portrait_16_9'
}

export function sha256Bytes(bytes: Uint8Array): string {
  return createHash('sha256').update(Buffer.from(bytes)).digest('hex')
}

/** Kept as a generator-local alias so the server path reads the same picker. */
const pickDemoAsset = pickSampleAsset

/** Reject anything that is not a public https endpoint (SSRF guard). */
export function assertPublicHttpsUrl(raw: string): URL {
  let url: URL
  try {
    url = new URL(raw)
  } catch {
    throw new GenerationError('INVALID_INPUT', 'That webhook URL is not a valid URL.', 400)
  }
  if (url.protocol !== 'https:') {
    throw new GenerationError('INVALID_INPUT', 'The webhook must use https.', 400)
  }
  if (url.username || url.password) {
    throw new GenerationError('INVALID_INPUT', 'Put credentials in a header, not in the URL.', 400)
  }
  const host = url.hostname.toLowerCase()
  const blocked =
    host === 'localhost' ||
    host.endsWith('.localhost') ||
    host.endsWith('.internal') ||
    host.endsWith('.local') ||
    /^\[?::1\]?$/.test(host) ||
    /^(0|10|127)\./.test(host) ||
    /^192\.168\./.test(host) ||
    /^169\.254\./.test(host) ||
    /^172\.(1[6-9]|2\d|3[01])\./.test(host) ||
    /^\d+\.\d+\.\d+\.\d+$/.test(host)
  if (blocked) {
    throw new GenerationError(
      'INVALID_INPUT',
      'Point the webhook at a public host, not a private or literal address.',
      400,
    )
  }
  return url
}

export function decodeBase64(value: string): Uint8Array {
  const cleaned = value.replace(/^data:[^;]+;base64,/, '').replace(/\s+/g, '')
  if (!cleaned) throw new GenerationError('EMPTY_OUTPUT', 'The provider returned an empty body.')
  return new Uint8Array(Buffer.from(cleaned, 'base64'))
}

function mimeOf(bytes: Uint8Array, declared?: string): string {
  if (declared && /^(image|video)\/[a-z0-9.+-]+$/i.test(declared)) return declared.toLowerCase()
  const isPng = bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47
  if (isPng) return 'image/png'
  const isJpeg = bytes[0] === 0xff && bytes[1] === 0xd8
  if (isJpeg) return 'image/jpeg'
  const isWebp =
    bytes[0] === 0x52 && bytes[1] === 0x49 && bytes[2] === 0x46 && bytes[3] === 0x46 &&
    bytes[8] === 0x57 && bytes[9] === 0x45 && bytes[10] === 0x42 && bytes[11] === 0x50
  if (isWebp) return 'image/webp'
  const isMp4 = bytes[4] === 0x66 && bytes[5] === 0x74 && bytes[6] === 0x79 && bytes[7] === 0x70
  if (isMp4) return 'video/mp4'
  return 'image/png'
}

function checkSize(bytes: Uint8Array): void {
  if (bytes.byteLength === 0) {
    throw new GenerationError('EMPTY_OUTPUT', 'The provider returned an empty file.')
  }
  if (bytes.byteLength > MAX_GENERATED_BYTES) {
    throw new GenerationError('TOO_LARGE', 'The generated file is over the 50 MB limit.', 413)
  }
}

function buildPrompt(request: GenerationRequest): string {
  const parts = [request.prompt.trim()]
  const frame = `${request.aspectRatio} frame, ${request.durationSec}s shot`
  parts.push(frame)
  return parts.filter(Boolean).join(' — ')
}

function bedrockRegion(): string {
  return (
    process.env.CUTPROOF_BEDROCK_REGION ??
    process.env.AWS_REGION ??
    process.env.AWS_DEFAULT_REGION ??
    'us-east-1'
  )
}

async function runBedrock(
  request: GenerationRequest,
  deps: GenerationDeps,
): Promise<{ bytes: Uint8Array; mimeType: string; jobId: string; modelId: string }> {
  if (!request.allowBedrock) {
    throw new GenerationError(
      'PROVIDER_UNAVAILABLE',
      'Bedrock generation is not enabled on this deployment (set CUTPROOF_GENERATION_PROVIDER=bedrock).',
      503,
    )
  }
  const modelId = process.env.CUTPROOF_BEDROCK_IMAGE_MODEL || 'amazon.nova-canvas-v1:0'
  const { width, height } = novaCanvasFrame(request.aspectRatio)
  const body = JSON.stringify({
    taskType: 'TEXT_IMAGE',
    textToImageParams: {
      text: buildPrompt(request),
      negativeText: (request.negativePrompt ?? '').trim() || undefined,
    },
    imageGenerationConfig: {
      numberOfImages: 1,
      width,
      height,
      quality: 'standard',
      cfgScale: 8,
      ...(typeof request.seed === 'number' ? { seed: Math.abs(Math.trunc(request.seed)) % 2_147_483_646 } : {}),
    },
  })

  try {
    const { BedrockRuntimeClient, InvokeModelCommand } = await import('@aws-sdk/client-bedrock-runtime')
    const client = new BedrockRuntimeClient({ region: bedrockRegion() })
    const response = await client.send(
      new InvokeModelCommand({
        modelId,
        contentType: 'application/json',
        accept: 'application/json',
        body: Buffer.from(body, 'utf8'),
      }),
    )
    const text = new TextDecoder().decode(response.body)
    const parsed = JSON.parse(text) as { images?: string[]; error?: string | null }
    if (parsed.error) throw new GenerationError('PROVIDER_ERROR', String(parsed.error))
    const base64 = parsed.images?.[0]
    if (!base64) throw new GenerationError('EMPTY_OUTPUT', 'Nova Canvas returned no image.')
    const bytes = decodeBase64(base64)
    checkSize(bytes)
    return {
      bytes,
      mimeType: 'image/png',
      jobId: `bedrock-${(response.$metadata.requestId ?? '').slice(0, 64) || sha256Bytes(bytes).slice(0, 24)}`,
      modelId,
    }
  } catch (error) {
    if (error instanceof GenerationError) throw error
    const detail = error instanceof Error ? error.message : 'Unknown Bedrock error.'
    const denied = /AccessDenied|not authorized|UnrecognizedClient|credentials/i.test(detail)
    throw new GenerationError(
      denied ? 'PROVIDER_UNAVAILABLE' : 'PROVIDER_ERROR',
      denied
        ? 'Bedrock refused the call. Enable model access for this account and give the app role bedrock:InvokeModel.'
        : `Bedrock call failed: ${detail.slice(0, 240)}`,
      denied ? 503 : 502,
    )
  } finally {
    void deps
  }
}

async function fetchWithTimeout(
  url: string,
  init: RequestInit,
  deps: GenerationDeps,
): Promise<Response> {
  const fetchImpl = deps.fetchImpl ?? fetch
  const timeout = deps.timeoutMs ?? Number(process.env.CUTPROOF_GENERATION_TIMEOUT_MS || DEFAULT_TIMEOUT_MS)
  try {
    return await fetchImpl(url, { ...init, signal: AbortSignal.timeout(timeout) })
  } catch (error) {
    const name = (error as { name?: string }).name
    if (name === 'TimeoutError' || name === 'AbortError') {
      throw new GenerationError('TIMEOUT', 'The model did not answer in time.', 504)
    }
    throw new GenerationError(
      'PROVIDER_ERROR',
      `Could not reach the model: ${(error as Error).message?.slice(0, 200) ?? 'network error'}`,
    )
  }
}

async function runOpenAi(
  request: GenerationRequest,
  deps: GenerationDeps,
): Promise<{ bytes: Uint8Array; mimeType: string; jobId: string; modelId: string }> {
  if (!request.apiKey) {
    throw new GenerationError('MISSING_KEY', 'Add your OpenAI API key for this run.', 400)
  }
  const modelId = process.env.CUTPROOF_OPENAI_IMAGE_MODEL || 'gpt-image-1'
  const response = await fetchWithTimeout(
    'https://api.openai.com/v1/images/generations',
    {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: `Bearer ${request.apiKey}` },
      body: JSON.stringify({
        model: modelId,
        prompt: buildPrompt(request),
        n: 1,
        size: openAiSize(request.aspectRatio),
        output_format: 'png',
      }),
    },
    deps,
  )
  if (response.status === 401 || response.status === 403) {
    throw new GenerationError('AUTH', 'OpenAI rejected that API key.', 401)
  }
  if (response.status === 429) {
    throw new GenerationError('RATE_LIMITED', 'OpenAI is rate limiting this key. Try again shortly.', 429)
  }
  if (!response.ok) {
    const text = (await response.text()).slice(0, 240)
    throw new GenerationError('PROVIDER_ERROR', `OpenAI returned ${response.status}: ${text}`)
  }
  const data = (await response.json()) as { data?: { b64_json?: string; url?: string }[] }
  const first = data.data?.[0]
  let bytes: Uint8Array
  if (first?.b64_json) {
    bytes = decodeBase64(first.b64_json)
  } else if (first?.url) {
    const file = await fetchWithTimeout(first.url, { method: 'GET' }, deps)
    if (!file.ok) throw new GenerationError('PROVIDER_ERROR', 'Could not download the generated image.')
    bytes = new Uint8Array(await file.arrayBuffer())
  } else {
    throw new GenerationError('EMPTY_OUTPUT', 'OpenAI returned no image data.')
  }
  checkSize(bytes)
  return { bytes, mimeType: mimeOf(bytes, 'image/png'), jobId: `openai-${sha256Bytes(bytes).slice(0, 24)}`, modelId }
}

type RemoteFile = { bytes: Uint8Array; mimeType?: string }

async function fileFromPayload(
  payload: Record<string, unknown>,
  deps: GenerationDeps,
): Promise<RemoteFile> {
  const base64 = payload.image_base64 ?? payload.video_base64 ?? payload.base64
  if (typeof base64 === 'string' && base64.length > 0) {
    const declared = typeof payload.mime_type === 'string' ? payload.mime_type : undefined
    return { bytes: decodeBase64(base64), mimeType: declared }
  }
  const url = payload.image_url ?? payload.video_url ?? payload.url
  if (typeof url === 'string' && url.length > 0) {
    assertPublicHttpsUrl(url)
    const response = await fetchWithTimeout(url, { method: 'GET' }, deps)
    if (!response.ok) {
      throw new GenerationError('PROVIDER_ERROR', `Could not download the generated file (${response.status}).`)
    }
    const declared = response.headers.get('content-type') ?? undefined
    return { bytes: new Uint8Array(await response.arrayBuffer()), mimeType: declared ?? undefined }
  }
  throw new GenerationError('EMPTY_OUTPUT', 'The endpoint returned no file. Expected image_base64 or image_url.')
}

async function runFal(
  request: GenerationRequest,
  deps: GenerationDeps,
): Promise<{ bytes: Uint8Array; mimeType: string; jobId: string; modelId: string }> {
  if (!request.apiKey) {
    throw new GenerationError('MISSING_KEY', 'Add your Fal API key for this run.', 400)
  }
  const modelId = (request.falModel ?? process.env.CUTPROOF_FAL_MODEL ?? 'fal-ai/flux/schnell').trim()
  if (!/^[a-z0-9._/-]+$/i.test(modelId) || modelId.includes('..')) {
    throw new GenerationError('INVALID_INPUT', 'That Fal model id is not valid.', 400)
  }
  const response = await fetchWithTimeout(
    `https://fal.run/${modelId}`,
    {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: `Key ${request.apiKey}` },
      body: JSON.stringify({
        prompt: buildPrompt(request),
        image_size: falImageSize(request.aspectRatio),
        num_images: 1,
        enable_safety_checker: true,
        ...(typeof request.seed === 'number' ? { seed: Math.trunc(request.seed) } : {}),
      }),
    },
    deps,
  )
  if (response.status === 401 || response.status === 403) {
    throw new GenerationError('AUTH', 'Fal rejected that API key.', 401)
  }
  if (response.status === 429) {
    throw new GenerationError('RATE_LIMITED', 'Fal is rate limiting this key. Try again shortly.', 429)
  }
  if (!response.ok) {
    const text = (await response.text()).slice(0, 240)
    throw new GenerationError('PROVIDER_ERROR', `Fal returned ${response.status}: ${text}`)
  }
  const data = (await response.json()) as {
    images?: { url?: string; content_type?: string }[]
    video?: { url?: string; content_type?: string }
    request_id?: string
  }
  const remote =
    data.images?.[0]?.url ??
    data.video?.url ??
    (typeof (data as { image?: { url?: string } }).image?.url === 'string'
      ? (data as { image: { url: string } }).image.url
      : undefined)
  if (!remote) throw new GenerationError('EMPTY_OUTPUT', 'Fal returned no file URL.')
  const file = await fileFromPayload({ url: remote, mime_type: data.images?.[0]?.content_type }, deps)
  checkSize(file.bytes)
  return {
    bytes: file.bytes,
    mimeType: mimeOf(file.bytes, file.mimeType),
    jobId: `fal-${(data.request_id ?? sha256Bytes(file.bytes)).slice(0, 40)}`,
    modelId,
  }
}

async function runWebhook(
  request: GenerationRequest,
  deps: GenerationDeps,
): Promise<{ bytes: Uint8Array; mimeType: string; jobId: string; modelId: string }> {
  if (!request.webhookUrl) {
    throw new GenerationError('MISSING_KEY', 'Add the webhook URL for this run.', 400)
  }
  const url = assertPublicHttpsUrl(request.webhookUrl)
  const response = await fetchWithTimeout(
    url.toString(),
    {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        ...(request.apiKey ? { authorization: `Bearer ${request.apiKey}` } : {}),
      },
      body: JSON.stringify({
        prompt: request.prompt,
        negative_prompt: request.negativePrompt ?? '',
        aspect_ratio: request.aspectRatio,
        duration_sec: request.durationSec,
        ...(typeof request.seed === 'number' ? { seed: request.seed } : {}),
      }),
    },
    deps,
  )
  const contentType = response.headers.get('content-type') ?? ''
  if (!response.ok) {
    const text = (await response.text()).slice(0, 200)
    throw new GenerationError('PROVIDER_ERROR', `Your endpoint returned ${response.status}: ${text}`)
  }
  if (contentType.startsWith('image/') || contentType.startsWith('video/')) {
    const bytes = new Uint8Array(await response.arrayBuffer())
    checkSize(bytes)
    return {
      bytes,
      mimeType: mimeOf(bytes, contentType),
      jobId: `webhook-${sha256Bytes(bytes).slice(0, 24)}`,
      modelId: 'custom-endpoint',
    }
  }
  const payload = (await response.json()) as Record<string, unknown>
  const file = await fileFromPayload(payload, deps)
  checkSize(file.bytes)
  const jobId =
    typeof payload.job_id === 'string' && payload.job_id.length > 0
      ? payload.job_id.slice(0, 60)
      : `webhook-${sha256Bytes(file.bytes).slice(0, 24)}`
  return {
    bytes: file.bytes,
    mimeType: mimeOf(file.bytes, file.mimeType),
    jobId,
    modelId: typeof payload.model === 'string' ? payload.model.slice(0, 80) : 'custom-endpoint',
  }
}

function defaultDemoReader(filename: string): Promise<Uint8Array> {
  const safe = sanitizeFilename(filename)
  return readFile(path.join(process.cwd(), 'public', 'demo', safe))
}

async function runDemo(
  request: GenerationRequest,
  deps: GenerationDeps,
): Promise<{ bytes: Uint8Array; mimeType: string; jobId: string; modelId: string }> {
  const asset = pickDemoAsset(request.cutNo, request.aspectRatio)
  const read = deps.readDemoFile ?? defaultDemoReader
  let bytes: Uint8Array
  try {
    bytes = await read(asset.filename)
  } catch {
    throw new GenerationError(
      'PROVIDER_UNAVAILABLE',
      'The bundled sample asset is missing from this deployment.',
      503,
    )
  }
  const digest = sha256Bytes(bytes)
  if (digest !== asset.sha256) {
    throw new GenerationError(
      'PROVIDER_ERROR',
      'The sample asset does not match its recorded digest; refusing to attach it.',
    )
  }
  return {
    bytes,
    mimeType: asset.mime_type,
    jobId: `demo-${asset.sha256.slice(0, 24)}`,
    modelId: 'cutproof-sandbox-asset',
  }
}

export function assertRunnable(request: GenerationRequest): void {
  if (!getGenerationProvider(request.provider)) {
    throw new GenerationError('INVALID_INPUT', 'Unknown generation provider.', 400)
  }
  if (request.provider === 'manual') {
    throw new GenerationError('INVALID_INPUT', 'Manual cuts attach a file instead of calling a model.', 400)
  }
  if (request.provider === 'demo' && process.env.CUTPROOF_ALLOW_DEMO_GENERATION === '0') {
    throw new GenerationError('PROVIDER_UNAVAILABLE', 'Sandbox generation is disabled on this deployment.', 503)
  }
  if (!request.prompt || request.prompt.trim().length < 8) {
    throw new GenerationError('INVALID_INPUT', 'The prompt is too short to run.', 400)
  }
}

/**
 * Run one generation and return the bytes plus the digest that will be written
 * into the proof chain. Throwing is the only failure mode; the caller marks the
 * cut as defective.
 */
export async function runGeneration(
  request: GenerationRequest,
  deps: GenerationDeps = {},
): Promise<GenerationOutput> {
  assertRunnable(request)

  const result =
    request.provider === 'bedrock'
      ? await runBedrock(request, deps)
      : request.provider === 'byok-openai'
        ? await runOpenAi(request, deps)
        : request.provider === 'byok-fal'
          ? await runFal(request, deps)
          : request.provider === 'byok-webhook'
            ? await runWebhook(request, deps)
            : await runDemo(request, deps)

  const sha256 = sha256Bytes(result.bytes)
  const mimeType = mimeOf(result.bytes, result.mimeType)
  const filename = generatedFilename({ cutNo: request.cutNo, mimeType, provider: request.provider })
  if (!extensionForMimeType(mimeType)) {
    throw new GenerationError(
      'PROVIDER_ERROR',
      `The provider returned ${mimeType}; CutProof accepts PNG, JPG, WebP or MP4.`,
    )
  }
  return {
    provider: request.provider,
    bytes: result.bytes,
    mimeType,
    filename,
    sha256,
    jobId: result.jobId.slice(0, 160),
    modelId: result.modelId.slice(0, 120),
    simulated: request.provider === 'demo',
    note:
      request.provider === 'demo'
        ? 'Sandbox simulation over the bundled sample asset — no model was called.'
        : `Generated with ${request.provider}.`,
  }
}
