// Tests for the award-upgrade surface: media provenance, preflight, hard-cap
// cost guard, and the AI disclosure / provenance certificate.

import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { readFileSync, statSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

import { formatBytes, isMediaSha256 } from '../lib/media.ts'
import { SAMPLE_MEDIA_LIST } from '../lib/sample-media.ts'
import { estimateCost } from '../lib/pricing.ts'
import { forecastRuns, quoteRun } from '../lib/cost-guard.ts'
import { analyzePrompt, promptSimilarity, tokenize } from '../lib/preflight.ts'
import { computePromptHash, GENESIS_HASH, sha256Hex } from '../lib/hash.ts'
import { buildProvenanceManifest, manifestFilename, stableStringify } from '../lib/certificate.ts'

const demoDir = fileURLToPath(new URL('../public/demo/', import.meta.url))

test('sample media on disk matches the digests recorded in the sample episode', () => {
  for (const media of SAMPLE_MEDIA_LIST) {
    const path = `${demoDir}${media.storage_key.split('/').pop()}`
    const bytes = readFileSync(path)
    const digest = createHash('sha256').update(bytes).digest('hex')
    assert.equal(digest, media.sha256, `${media.filename} digest drifted`)
    assert.equal(bytes.length, media.size_bytes, `${media.filename} size drifted`)
    assert.equal(media.storage_key, `/demo/${media.filename}`)
    assert.ok(isMediaSha256(media.sha256))
    assert.ok(statSync(path).size > 1000)
  }
})

test('media helpers: digest format and byte formatting', () => {
  assert.equal(isMediaSha256('a'.repeat(64)), true)
  assert.equal(isMediaSha256('A'.repeat(64)), false)
  assert.equal(isMediaSha256('abc'), false)
  assert.equal(isMediaSha256(null), false)
  assert.equal(formatBytes(75658), '73.9 KB')
  assert.equal(formatBytes(512), '512 B')
  assert.equal(formatBytes(12 * 1024 * 1024), '12.00 MB')
})

test('rate card: the five named models price by duration and resolution', () => {
  assert.equal(estimateCost({ model: 'seedance-2.5-flash', resolution: '480p', durationSec: 12 }), 24)
  assert.equal(estimateCost({ model: 'seedance-2.0-mini', resolution: '480p', durationSec: 12 }), 14)
  assert.equal(estimateCost({ model: 'kling-1.6', resolution: '480p', durationSec: 12 }), 30)
  assert.equal(estimateCost({ model: 'runway-gen4-turbo', resolution: '720p', durationSec: 10 }), 75)
  assert.equal(estimateCost({ model: 'nano-banana', resolution: '1080p', durationSec: 4 }), 15)
})

test('hard-cap guard: fits, warns near the cap, blocks past it', () => {
  const ok = quoteRun({ model: 'seedance-2.5-flash', resolution: '480p', durationSec: 12, spent: 24, budget: 240 })
  assert.equal(ok.credits, 24)
  assert.equal(ok.level, 'ok')
  assert.equal(ok.remainingAfter, 192)

  const near = quoteRun({ model: 'seedance-2.5-flash', resolution: '480p', durationSec: 12, spent: 96, budget: 120 })
  assert.equal(near.level, 'warning')
  assert.equal(near.remainingAfter, 0)

  const blocked = quoteRun({ model: 'seedance-2.5-flash', resolution: '1080p', durationSec: 12, spent: 96, budget: 120 })
  assert.equal(blocked.credits, 60)
  assert.equal(blocked.level, 'blocked')
  assert.match(blocked.message, /Blocked: 60 credits needed, 24 left/)
  assert.equal(blocked.usd, (60 / 100) * 6.6)

  const forecast = forecastRuns(
    [
      { id: 1, cut_no: 1, title: 'Paid', status: 'approved', credit_cost: 24, model: 'seedance-2.5-flash', resolution: '480p', duration_sec: 12, billed_credits: 24 },
      { id: 2, cut_no: 2, title: 'Draft', status: 'draft', credit_cost: 24, model: 'seedance-2.5-flash', resolution: '480p', duration_sec: 12, billed_credits: 0 },
      { id: 3, cut_no: 3, title: 'Big draft', status: 'defect', credit_cost: 60, model: 'seedance-2.5-flash', resolution: '1080p', duration_sec: 12, billed_credits: 24 },
    ],
    120,
  )
  assert.equal(forecast.rows.length, 2)
  assert.equal(forecast.rows[0].credits, 24)
  assert.equal(forecast.rows[1].level, 'blocked')
  assert.equal(forecast.fits, false)
})

test('prompt similarity separates an edit from a different shot', () => {
  const a = 'Close medium shot of a woman in a beige coat turning toward camera on a rooftop at dusk, neon reflections, 9:16 vertical, 12 seconds.'
  const b = 'Close medium shot of a woman in a beige coat turning toward camera on a rooftop at dusk, neon reflections, 9:16 vertical, 12 seconds!'
  const c = 'Wide aerial shot of a container port at noon, cranes, flat light, 16:9, 6 seconds.'
  assert.equal(promptSimilarity(a, a), 1)
  assert.ok(promptSimilarity(a, b) > 0.9, 'punctuation-only edit stays near 1')
  assert.ok(promptSimilarity(a, c) < 0.25, 'a different shot scores low')
  assert.ok(tokenize(a).includes('rooftop'))
  assert.ok(!tokenize(a).includes('the'), 'stop words are dropped')
})

test('preflight blocks an exact paid duplicate before any credit is spent', async () => {
  const prompt =
    'Insert close-up, both hands holding a phone with a cracked screen, rooftop wind, neon light across fingers, slow tilt up, 9:16 vertical, 12 seconds.'
  const promptHash = await computePromptHash(prompt)
  const result = await analyzePrompt(
    {
      prompt,
      negativePrompt: 'no extra fingers',
      model: 'seedance-2.5-flash',
      resolution: '480p',
      durationSec: 12,
      aspectRatio: '9:16',
      seedLabel: 'seed-1',
      refLabel: 'prop-phone-v1',
    },
    [
      {
        id: 4,
        cut_no: 4,
        title: 'Hands — phone reveal',
        status: 'defect',
        prompt_excerpt: prompt.slice(0, 180),
        prompt_hash: promptHash,
        billed_credits: 24,
        prompt,
      },
    ],
  )
  assert.equal(result.level, 'stop')
  const codes = result.findings.map((finding) => finding.code)
  assert.ok(codes.includes('duplicate_exact'))
  assert.equal(result.similar[0].exact, true)
  assert.equal(result.similar[0].billedCredits, 24)
})

test('preflight catches a near-duplicate and the four continuity traps', async () => {
  const base =
    'Close medium shot, young woman in an oversized beige coat turns toward camera on a rooftop, wind lifts her hair, neon reflections catch in her eyes, expression shifts from surprise to resolve, 9:16 vertical, natural motion blur, consistent face and wardrobe.'
  const result = await analyzePrompt(
    {
      prompt: base,
      negativePrompt: '',
      model: 'seedance-2.5-flash',
      resolution: '480p',
      durationSec: 12,
      aspectRatio: '9:16',
      seedLabel: 'seed-9',
      refLabel: '',
    },
    [
      {
        id: 2,
        cut_no: 2,
        title: 'Chaerin turns',
        status: 'approved',
        prompt_excerpt: base.slice(0, 180),
        prompt_hash: 'b'.repeat(64),
        billed_credits: 24,
        prompt: base.replace('turns toward camera', 'turns to the camera'),
      },
    ],
  )
  const codes = result.findings.map((finding) => finding.code)
  assert.ok(codes.includes('duplicate_near') || codes.includes('duplicate_exact'), codes.join(','))
  assert.ok(codes.includes('missing_duration'), 'duration is not named')
  assert.ok(codes.includes('missing_negative_prompt'))
  assert.ok(result.level === 'caution' || result.level === 'stop')
})

test('preflight flags a camera jump, physics risk, and a missing aspect ratio', async () => {
  const result = await analyzePrompt({
    prompt: 'Rooftop scene, jump cut to a close-up of hands holding a glass, sudden zoom, dramatic light.',
    negativePrompt: 'no text overlays',
    model: 'seedance-2.5-flash',
    resolution: '480p',
    durationSec: 12,
    aspectRatio: '9:16',
    seedLabel: '',
    refLabel: '',
  })
  const codes = result.findings.map((finding) => finding.code)
  assert.ok(codes.includes('camera_jump'))
  assert.ok(codes.includes('physics_risk'))
  assert.ok(codes.includes('missing_aspect_ratio'))
  assert.ok(codes.includes('missing_character_lock'))
  assert.ok(codes.includes('prompt_too_short'))
  assert.ok(codes.includes('missing_seed'))
})

test('preflight leaves a well-specified shot clear, and respects the hard cap', async () => {
  const prompt =
    'Wide establishing shot of a neon Seoul skyline at dawn, 9:16 vertical, slow drone push over the river, warm streetlights fading, consistent colour grade, 12 seconds, wardrobe lock from the character sheet.'
  const clear = await analyzePrompt(
    {
      prompt,
      negativePrompt: 'no text overlays, no warped architecture',
      model: 'seedance-2.5-flash',
      resolution: '480p',
      durationSec: 12,
      aspectRatio: '9:16',
      seedLabel: 'seed-1',
      refLabel: 'char-sheet-chaerin-v3',
    },
    [],
  )
  assert.equal(clear.level, 'clear')
  assert.equal(clear.findings.length, 0)

  const overCap = await analyzePrompt(
    {
      prompt,
      negativePrompt: 'no text overlays',
      model: 'seedance-2.5-flash',
      resolution: '1080p',
      durationSec: 12,
      aspectRatio: '9:16',
      seedLabel: 'seed-1',
      refLabel: 'char-sheet-chaerin-v3',
      budget: 120,
      spent: 96,
    },
    [],
  )
  assert.equal(overCap.level, 'stop')
  assert.ok(overCap.findings.some((finding) => finding.code === 'budget_cap'))
  assert.equal(overCap.quote?.credits, 60)
})

function fakeProof() {
  return {
    project: {
      id: 1,
      title: 'EP08 · Rooftop Reunion',
      client_name: 'Lumen Reels',
      kind: 'short-drama',
      aspect_ratio: '9:16',
      is_public: true,
      public_slug: 'ep08-rooftop-reunion',
      proof_summary: 'A production record.',
      published_at: '2026-12-17T01:00:00.000Z',
      created_at: '2026-12-17T00:00:00.000Z',
    },
    cuts: [
      {
        id: 1,
        project_id: 1,
        owner_id: 'u1',
        cut_no: 1,
        title: 'Rooftop wide — dusk',
        model: 'seedance-2.5-flash',
        resolution: '480p',
        duration_sec: 12,
        credit_cost: 24,
        billed_credits: 24,
        attempt_count: 1,
        status: 'approved',
        prompt_excerpt: 'Rooftop at dusk',
        prompt_hash: 'c'.repeat(64),
        fingerprint: 'd'.repeat(64),
        include_in_proof: true,
        defect_note: '',
        media_sha256: SAMPLE_MEDIA_LIST[0].sha256,
        media_filename: SAMPLE_MEDIA_LIST[0].filename,
        media_size_bytes: SAMPLE_MEDIA_LIST[0].size_bytes,
        media_mime_type: SAMPLE_MEDIA_LIST[0].mime_type,
        media_storage_key: SAMPLE_MEDIA_LIST[0].storage_key,
        media_preview: '',
        created_at: '2026-12-17T00:10:00.000Z',
        updated_at: '2026-12-17T00:30:00.000Z',
      },
    ],
    events: [
      {
        id: 1,
        project_id: 1,
        owner_id: 'u1',
        cut_id: null,
        event_type: 'project.created',
        payload: { title: 'EP08 · Rooftop Reunion' },
        prev_hash: GENESIS_HASH,
        event_hash: 'e'.repeat(64),
        digest_input: 'first',
        created_at: '2026-12-17T00:00:00.000Z',
      },
      {
        id: 2,
        project_id: 1,
        owner_id: 'u1',
        cut_id: 1,
        event_type: 'cut.approved',
        payload: { cut_no: 1, status: 'approved' },
        prev_hash: 'e'.repeat(64),
        event_hash: 'f'.repeat(64),
        digest_input: 'second',
        created_at: '2026-12-17T00:30:00.000Z',
      },
    ],
    reviews: [
      {
        id: 1,
        project_id: 1,
        cut_id: 1,
        owner_id: 'u1',
        reviewer_name: 'Mina Park',
        reviewer_org: 'Lumen Reels',
        status: 'approved',
        comment: 'Approved for delivery.',
        created_at: '2026-12-17T01:00:00.000Z',
      },
    ],
  }
}

test('provenance manifest seals the chain, media, credits and disclosure', async () => {
  const proof = fakeProof()
  const chain = { valid: true, brokenAt: null, eventCount: 2, lastHash: 'f'.repeat(64) }
  const manifest = await buildProvenanceManifest(proof, chain, {
    site: 'https://cutproof.example',
    now: new Date('2026-12-17T02:00:00.000Z'),
  })

  assert.equal(manifest.schema, 'cutproof.provenance/1')
  assert.equal(manifest.project.slug, 'ep08-rooftop-reunion')
  assert.equal(manifest.production.totals.credits, 24)
  assert.equal(manifest.production.cuts[0].media?.sha256, SAMPLE_MEDIA_LIST[0].sha256)
  assert.equal(manifest.chain.verification, 'valid')
  assert.equal(manifest.chain.event_count, 2)
  assert.equal(manifest.chain.last_hash, 'f'.repeat(64))
  assert.equal(manifest.client_reviews[0].reviewer_name, 'Mina Park')
  assert.equal(manifest.client_reviews[0].cut_no, 1)
  assert.equal(manifest.ai_disclosure.ai_generated, true)
  assert.match(manifest.ai_disclosure.statement, /generative AI/)
  assert.equal(manifest.ai_disclosure.models[0].label, 'Seedance 2.5 Flash')
  assert.equal(manifest.integrity.algorithm, 'SHA-256')

  // The seal recomputes over the document minus the seal itself.
  const { integrity, ...body } = manifest
  assert.equal(await sha256Hex(stableStringify(body)), integrity.digest)

  // A single changed credit changes the digest.
  const tampered = { ...body, production: { ...body.production, totals: { ...body.production.totals, credits: 25 } } }
  assert.notEqual(await sha256Hex(stableStringify(tampered)), integrity.digest)

  assert.equal(manifestFilename('ep08-rooftop-reunion'), 'ep08-rooftop-reunion.provenance.json')
})

test('stableStringify is order-independent', () => {
  assert.equal(stableStringify({ a: 1, b: [2, { d: 4, c: 3 }] }), stableStringify({ b: [2, { c: 3, d: 4 }], a: 1 }))
})
