// Tests for the storage and generation layer:
//   - content-addressed S3 keys, filename hygiene, and the download/preview URLs
//   - provider catalog and BYOK validation rules
//   - the deterministic sandbox run (a real digest of a real bundled file)
//   - the BYOK providers against a mocked fetch, including failure paths

import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

import {
  MAX_STORAGE_BYTES,
  generatedFilename,
  isMediaStorageKey,
  mediaStorageKey,
  parseMediaStorageKey,
  sanitizeFilename,
} from '../lib/storage.ts'
import {
  inlinePreviewUrl,
  isContentAddressedKey,
  originalDownloadUrl,
  storageModeLabel,
  storageModeOf,
} from '../lib/storage-mode.ts'
import {
  GENERATION_PROVIDER_IDS,
  getGenerationProvider,
  needsApiKey,
  providersForWorkspace,
  pickSampleAsset,
} from '../lib/generation-meta.ts'
import {
  GenerationError,
  assertPublicHttpsUrl,
  assertRunnable,
  decodeBase64,
  falImageSize,
  novaCanvasFrame,
  openAiSize,
  runGeneration,
  sha256Bytes,
} from '../lib/generator.ts'
import { SAMPLE_MEDIA, SAMPLE_MEDIA_LIST } from '../lib/sample-media.ts'

const demoDir = fileURLToPath(new URL('../public/demo/', import.meta.url))
const PNG_1PX = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
  'base64',
)

test('storage keys are content addressed and parse back to the same cut', () => {
  const sha = 'a'.repeat(64)
  const key = mediaStorageKey({ projectId: 7, sha256: sha, filename: 'Rooftop Wide (final).PNG' })
  assert.equal(key, `cutproof/media/7/${sha}/Rooftop-Wide-final-.PNG`)
  assert.deepEqual(parseMediaStorageKey(key), {
    projectId: 7,
    sha256: sha,
    filename: 'Rooftop-Wide-final-.PNG',
  })
  assert.equal(isMediaStorageKey(key), true)
  assert.equal(isContentAddressedKey(key), true)
  assert.equal(storageModeOf(key), 's3')
  assert.equal(storageModeOf('/demo/ep08-cut-01.png'), 'demo')
  assert.equal(storageModeOf('local://media/abc/file.png'), 'local')
  assert.equal(storageModeOf(''), 'local')
  assert.match(storageModeLabel(key), /S3/)
})

test('storage key rejects traversal, bad digests, and foreign prefixes', () => {
  assert.throws(() => mediaStorageKey({ projectId: 1, sha256: 'nothex', filename: 'a.png' }))
  assert.throws(() => mediaStorageKey({ projectId: 0, sha256: 'a'.repeat(64), filename: 'a.png' }))
  const sha = 'b'.repeat(64)
  assert.equal(parseMediaStorageKey(`cutproof/media/1/${sha}/../../etc/passwd`), null)
  assert.equal(parseMediaStorageKey(`other/media/1/${sha}/a.png`), null)
  assert.equal(parseMediaStorageKey(`cutproof/media/1/${sha}`), null)
  assert.equal(parseMediaStorageKey(`cutproof/media/0/${sha}/a.png`), null)
  assert.equal(sanitizeFilename('../../evil name.mp4'), 'evil-name.mp4')
  assert.equal(sanitizeFilename('..'), 'media')
  assert.equal(sanitizeFilename(''), 'media')
  assert.equal(generatedFilename({ cutNo: 3, mimeType: 'video/mp4', provider: 'byok-fal' }), 'cut-03-byok-fal.mp4')
  assert.equal(MAX_STORAGE_BYTES, 50 * 1024 * 1024)
})

test('download and preview URLs only exist for a retained original', () => {
  const sha = 'c'.repeat(64)
  const s3 = `cutproof/media/4/${sha}/frame.png`
  assert.equal(
    originalDownloadUrl(s3, 'frame.png'),
    `/api/media/download?key=${encodeURIComponent(s3)}&name=frame.png`,
  )
  assert.equal(inlinePreviewUrl(s3), `/api/media/download?key=${encodeURIComponent(s3)}&inline=1`)
  assert.equal(originalDownloadUrl('/demo/ep08-cut-01.png'), '/demo/ep08-cut-01.png')
  assert.equal(originalDownloadUrl('local://media/abc/frame.png'), null)
  assert.equal(inlinePreviewUrl(null), null)
})

test('provider catalog matches the ids the database accepts', () => {
  assert.deepEqual(GENERATION_PROVIDER_IDS, [
    'bedrock',
    'byok-openai',
    'byok-fal',
    'byok-webhook',
    'demo',
    'manual',
  ])
  assert.equal(getGenerationProvider('bedrock')?.serverCredential, true)
  assert.equal(needsApiKey('byok-openai'), true)
  assert.equal(needsApiKey('bedrock'), false)
  const live = providersForWorkspace({ sandbox: false, bedrockEnabled: false })
  assert.equal(live.some((provider) => provider.id === 'bedrock'), false)
  assert.equal(live.some((provider) => provider.id === 'demo'), false)
  assert.equal(live.some((provider) => provider.id === 'manual'), false)
  const sandbox = providersForWorkspace({ sandbox: true, bedrockEnabled: false })
  assert.equal(sandbox.some((provider) => provider.id === 'demo'), true)
  assert.equal(sandbox.some((provider) => provider.id === 'bedrock'), true)
})

test('frame presets fit the project aspect ratio', () => {
  assert.deepEqual(novaCanvasFrame('9:16'), { width: 768, height: 1152 })
  assert.deepEqual(novaCanvasFrame('16:9'), { width: 1152, height: 768 })
  assert.deepEqual(novaCanvasFrame('1:1'), { width: 1024, height: 1024 })
  assert.equal(openAiSize('9:16'), '1024x1536')
  assert.equal(openAiSize('16:9'), '1536x1024')
  assert.equal(openAiSize('1:1'), '1024x1024')
  assert.equal(falImageSize('9:16'), 'portrait_16_9')
  assert.equal(falImageSize('16:9'), 'landscape_16_9')
})

test('the webhook guard refuses private and non-https targets', () => {
  assert.equal(assertPublicHttpsUrl('https://models.example.com/generate').hostname, 'models.example.com')
  for (const bad of [
    'http://models.example.com/generate',
    'https://localhost/generate',
    'https://127.0.0.1/generate',
    'https://10.1.2.3/generate',
    'https://192.168.0.5/generate',
    'https://169.254.169.254/latest/meta-data',
    'https://172.20.1.1/generate',
    'https://user:pass@models.example.com/generate',
    'not-a-url',
  ]) {
    assert.throws(() => assertPublicHttpsUrl(bad), GenerationError, bad)
  }
})

test('the sandbox picks a bundled file whose digest is the recorded one', () => {
  for (const cutNo of [1, 2, 3, 4, 9]) {
    const asset = pickSampleAsset(cutNo, '9:16')
    assert.equal(pickSampleAsset(cutNo, '9:16').filename, asset.filename, 'deterministic per cut')
    const bytes = readFileSync(`${demoDir}${asset.filename}`)
    assert.equal(createHash('sha256').update(bytes).digest('hex'), asset.sha256)
  }
  assert.equal(pickSampleAsset(1, '9:16').filename, SAMPLE_MEDIA.cut01.filename)
  assert.equal(pickSampleAsset(2, '9:16').filename, SAMPLE_MEDIA.cut02.filename)
})

test('sandbox generation runs end to end and returns a real digest', async () => {
  const output = await runGeneration({
    provider: 'demo',
    prompt: 'Wide shot of a rooftop at dusk, 9:16 vertical, 12 seconds, consistent wardrobe.',
    aspectRatio: '9:16',
    durationSec: 12,
    cutNo: 2,
  })
  assert.equal(output.provider, 'demo')
  assert.equal(output.simulated, true)
  assert.equal(output.mimeType, 'image/png')
  assert.equal(output.sha256, SAMPLE_MEDIA.cut02.sha256)
  assert.equal(output.filename, 'cut-02-demo.png')
  assert.equal(sha256Bytes(output.bytes), output.sha256)
  assert.match(output.jobId, /^demo-/)
  assert.match(output.note, /Sandbox simulation/)
})

test('a cut cannot run without a lockable prompt or a real provider', async () => {
  assert.throws(
    () =>
      assertRunnable({
        provider: 'manual',
        prompt: 'A perfectly good prompt with enough words.',
        aspectRatio: '9:16',
        durationSec: 12,
        cutNo: 1,
      }),
    /Manual cuts attach a file/,
  )
  assert.throws(
    () =>
      assertRunnable({
        provider: 'demo',
        prompt: 'short',
        aspectRatio: '9:16',
        durationSec: 12,
        cutNo: 1,
      }),
    /too short/,
  )
  await assert.rejects(
    () =>
      runGeneration({
        provider: 'bedrock',
        prompt: 'Wide shot of a rooftop at dusk, 9:16 vertical, 12 seconds.',
        aspectRatio: '9:16',
        durationSec: 12,
        cutNo: 1,
      }),
    /Bedrock generation is not enabled/,
  )
  await assert.rejects(
    () =>
      runGeneration({
        provider: 'byok-openai',
        prompt: 'Wide shot of a rooftop at dusk, 9:16 vertical, 12 seconds.',
        aspectRatio: '9:16',
        durationSec: 12,
        cutNo: 1,
      }),
    /Add your OpenAI API key/,
  )
})

test('BYOK OpenAI: a key runs the call, a 401 does not leak the key', async () => {
  const calls = []
  const fetchImpl = (async (url, init) => {
    calls.push({
      url: String(url),
      body: JSON.parse(String(init?.body ?? '{}')),
      auth: init?.headers?.authorization ?? null,
    })
    return new Response(
      JSON.stringify({ data: [{ b64_json: PNG_1PX.toString('base64') }] }),
      { status: 200, headers: { 'content-type': 'application/json' } },
    )
  })

  const output = await runGeneration(
    {
      provider: 'byok-openai',
      prompt: 'Close-up of hands holding a cracked phone, 9:16 vertical, 12 seconds, no extra fingers.',
      aspectRatio: '9:16',
      durationSec: 12,
      cutNo: 5,
      apiKey: 'sk-test-key',
    },
    { fetchImpl },
  )
  assert.equal(calls.length, 1)
  assert.equal(calls[0].url, 'https://api.openai.com/v1/images/generations')
  assert.equal(calls[0].auth, 'Bearer sk-test-key')
  assert.equal(calls[0].body.size, '1024x1536')
  assert.equal(output.sha256, createHash('sha256').update(PNG_1PX).digest('hex'))
  assert.equal(output.mimeType, 'image/png')
  assert.equal(output.filename, 'cut-05-byok-openai.png')
  assert.match(output.jobId, /^openai-/)

  const denied = async () =>
    new Response(JSON.stringify({ error: { message: 'bad key' } }), { status: 401 })
  await assert.rejects(
    () =>
      runGeneration(
        {
          provider: 'byok-openai',
          prompt: 'Close-up of hands holding a cracked phone, 9:16 vertical, 12 seconds, no extra fingers.',
          aspectRatio: '9:16',
          durationSec: 12,
          cutNo: 6,
          apiKey: 'sk-test-key',
        },
        { fetchImpl: denied },
      ),
    (error) => {
      const known = error
      assert.equal(known.code, 'AUTH')
      assert.equal(known.message.includes('sk-test-key'), false)
      return true
    },
  )
})

test('custom webhook accepts a base64 payload and a file URL', async () => {
  const base64Fetch = async () =>
    new Response(
      JSON.stringify({ image_base64: PNG_1PX.toString('base64'), job_id: 'job-42', model: 'flux-pro' }),
      { status: 200, headers: { 'content-type': 'application/json' } },
    )

  const fromBase64 = await runGeneration(
    {
      provider: 'byok-webhook',
      prompt: 'Wide shot of a rooftop at dusk, 9:16 vertical, 12 seconds, consistent wardrobe.',
      aspectRatio: '9:16',
      durationSec: 12,
      cutNo: 7,
      webhookUrl: 'https://models.example.com/generate',
    },
    { fetchImpl: base64Fetch },
  )
  assert.equal(fromBase64.jobId, 'job-42')
  assert.equal(fromBase64.modelId, 'flux-pro')
  assert.equal(fromBase64.sha256, createHash('sha256').update(PNG_1PX).digest('hex'))

  const urlFetch = (async (url) => {
    if (String(url).endsWith('/generate')) {
      return new Response(JSON.stringify({ image_url: 'https://cdn.example.com/out.png' }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      })
    }
    return new Response(PNG_1PX, { status: 200, headers: { 'content-type': 'image/png' } })
  })

  const fromUrl = await runGeneration(
    {
      provider: 'byok-webhook',
      prompt: 'Wide shot of a rooftop at dusk, 9:16 vertical, 12 seconds, consistent wardrobe.',
      aspectRatio: '9:16',
      durationSec: 12,
      cutNo: 8,
      webhookUrl: 'https://models.example.com/generate',
    },
    { fetchImpl: urlFetch },
  )
  assert.equal(fromUrl.sha256, createHash('sha256').update(PNG_1PX).digest('hex'))

  await assert.rejects(
    () =>
      runGeneration(
        {
          provider: 'byok-webhook',
          prompt: 'Wide shot of a rooftop at dusk, 9:16 vertical, 12 seconds, consistent wardrobe.',
          aspectRatio: '9:16',
          durationSec: 12,
          cutNo: 9,
          webhookUrl: 'https://10.0.0.9/generate',
        },
        { fetchImpl: urlFetch },
      ),
    /public host/,
  )
})

test('decodeBase64 accepts a data URL and the sample digests stay truthful', () => {
  assert.equal(
    sha256Bytes(decodeBase64(`data:image/png;base64,${PNG_1PX.toString('base64')}`)),
    createHash('sha256').update(PNG_1PX).digest('hex'),
  )
  for (const asset of SAMPLE_MEDIA_LIST) {
    const bytes = readFileSync(`${demoDir}${asset.filename}`)
    assert.equal(sha256Bytes(new Uint8Array(bytes)), asset.sha256)
  }
})
