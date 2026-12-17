#!/usr/bin/env node
/**
 * Builds `public/agentic/ledger.json` — the public studio ledger the agentic
 * surface reads.
 *
 * The fixture is the four-cut Episode 08 sample the app already ships (the same
 * episode as `/demo` and `/proof/judge-demo`), with the real SHA-256 of the four
 * files in `public/demo/`. Nothing is invented: the digests, the rate card, the
 * credits and the chain all come from code the rest of the app uses, and
 * `tests/agentic.test.mjs` re-hashes the files on disk to prove it.
 *
 * The chain events are written here, once, with fixed timestamps, then sealed.
 * A visitor's later publish appends to a browser-local copy; this file is only
 * ever the published starting point.
 *
 * Usage:
 *   node scripts/build-agentic-ledger.mjs           # write the ledger
 *   node scripts/build-agentic-ledger.mjs --check   # exit 1 when it would change
 */
import { readFile, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

import {
  DURATION_MAX,
  DURATION_MIN,
  GENESIS_HASH,
  MODEL_PRESETS,
  RESOLUTION_PRESETS,
  chainDigestInput,
  computeFingerprint,
  computePromptHash,
  promptExcerpt,
  sealLedger,
  sha256Hex,
  stableStringify,
} from '../public/agentic/studio-core.js'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const outputPath = path.join(root, 'public', 'agentic', 'ledger.json')
const checkOnly = process.argv.includes('--check')

/**
 * Episode 08, the judge sandbox cut list. Full prompts live only here and in
 * `lib/sample-data.ts`; the ledger publishes an excerpt, a hash and a
 * fingerprint, the same rule the database applies to the public cut row.
 */
const CHAERIN_TURN_PROMPT =
  'Close medium shot, young woman in an oversized beige coat turns toward camera on a rooftop, wind lifts her hair, neon reflections catch in her eyes, expression shifts from surprise to resolve, 9:16 vertical, natural motion blur, consistent face and wardrobe.'

const CUTS = [
  {
    cut_no: 1,
    title: 'Rooftop wide — dusk',
    prompt:
      'Cinematic vertical 9:16 rooftop at dusk, wet concrete reflecting neon signage, two figures facing each other at a distance, slow push-in, anamorphic flare, handheld micro-shake, 12 seconds.',
    negative_prompt: 'no extra hands, no text overlays, no warped architecture',
    model: 'seedance-2.5-flash',
    resolution: '480p',
    duration_sec: 12,
    seed_label: 'seed-8a21',
    ref_label: 'char-sheet-chaerin-v3 + rooftop-location-02',
    status: 'approved',
    include_in_proof: true,
    spent: true,
    media: {
      filename: 'ep08-cut-01.png',
      sha256: '270188f0e06555e499a562dd829511a10f73ed5eed8526135fb8ee4d22512c3a',
      size_bytes: 75658,
      mime_type: 'image/png',
      url: '/demo/ep08-cut-01.png',
    },
  },
  {
    cut_no: 2,
    title: 'Chaerin turns',
    prompt: CHAERIN_TURN_PROMPT,
    negative_prompt: 'no warped face, no extra limbs',
    model: 'seedance-2.5-flash',
    resolution: '480p',
    duration_sec: 12,
    seed_label: 'seed-8a22',
    ref_label: 'char-sheet-chaerin-v3',
    status: 'approved',
    include_in_proof: true,
    spent: true,
    media: {
      filename: 'ep08-cut-02.png',
      sha256: '85a617082b2f8eaec414a6a465d26dfda909e4b0972c1280764c6ea00296eadb',
      size_bytes: 64527,
      mime_type: 'image/png',
      url: '/demo/ep08-cut-02.png',
    },
  },
  {
    cut_no: 3,
    title: 'Hands — phone reveal',
    prompt:
      'Insert close-up, both hands holding a phone with a cracked screen, rooftop wind, neon light across fingers, slow tilt up, 9:16 vertical, realistic anatomy, natural hand grip.',
    negative_prompt: 'no extra fingers, no hand passing through phone, no floating phone',
    model: 'seedance-2.5-flash',
    resolution: '480p',
    duration_sec: 12,
    seed_label: 'seed-8a24',
    ref_label: 'prop-phone-v1',
    status: 'review',
    include_in_proof: true,
    spent: true,
    media: {
      filename: 'ep08-cut-hands.mp4',
      sha256: '9cee7ac2019e6f77bc19b2af2c164b1aa8bb35455a764d88d2ecbcd88d23c89b',
      size_bytes: 12059,
      mime_type: 'video/mp4',
      url: '/demo/ep08-cut-hands.mp4',
    },
  },
  {
    cut_no: 4,
    title: 'Alt — Chaerin turns (draft)',
    prompt: CHAERIN_TURN_PROMPT,
    negative_prompt: 'no warped face, no extra limbs',
    model: 'seedance-2.5-flash',
    resolution: '480p',
    duration_sec: 12,
    seed_label: 'seed-8a22',
    ref_label: 'char-sheet-chaerin-v3',
    status: 'draft',
    include_in_proof: false,
    spent: false,
    media: null,
  },
]

const PROJECT = {
  slug: 'ep08-rooftop-reunion',
  title: 'EP08 · Rooftop Reunion',
  client: 'Short drama · Studio slate',
  kind: 'short-drama',
  aspect_ratio: '9:16',
  budget_credits: 120,
  credit_usd_cents: 660,
  due_date: '2027-01-08',
  summary:
    'Production record for Episode 08, a vertical AI short-drama sequence built from reference-locked shots. Every paid generation, its model, credits and delivered file are recorded below.',
}

/** Fixed start of the fixture's history (UTC); every event moves one minute. */
const START = Date.parse('2026-12-15T01:10:00.000Z')

function stamp(minutes) {
  return new Date(START + minutes * 60_000).toISOString().replace(/Z$/, '000Z')
}

function rateFor(model, resolution, duration) {
  const preset = MODEL_PRESETS.find((entry) => entry.id === model)
  const frame = RESOLUTION_PRESETS.find((entry) => entry.id === resolution)
  if (!preset || !frame) throw new Error(`No rate for ${model} / ${resolution}.`)
  return Math.round(preset.creditsPerSecond * duration * frame.multiplier)
}

function assertFixture() {
  for (const cut of CUTS) {
    if (cut.duration_sec < DURATION_MIN || cut.duration_sec > DURATION_MAX) {
      throw new Error(`Cut ${cut.cut_no} duration ${cut.duration_sec}s is outside ${DURATION_MIN}–${DURATION_MAX}.`)
    }
    if (cut.media && !/^[0-9a-f]{64}$/.test(cut.media.sha256)) {
      throw new Error(`Cut ${cut.cut_no} media digest is not 64 lowercase hex characters.`)
    }
  }
}

/** Build the cut rows and the chain in one pass; both depend on each other. */
async function buildLedger() {
  assertFixture()
  const cuts = []
  const events = []
  let prev = GENESIS_HASH
  let minute = 0

  const append = async (type, cutNo, payload) => {
    const createdAt = stamp(minute)
    minute += 1
    const digestInput = chainDigestInput({
      prevHash: prev,
      project: PROJECT.slug,
      type,
      cutNo,
      payload,
      createdAt,
    })
    const event = {
      seq: events.length + 1,
      type,
      cut_no: cutNo,
      payload,
      created_at: createdAt,
      prev_hash: prev,
      digest_input: digestInput,
      event_hash: await sha256Hex(digestInput),
    }
    events.push(event)
    prev = event.event_hash
    return event
  }

  await append('project.created', null, {
    slug: PROJECT.slug,
    kind: PROJECT.kind,
    aspect_ratio: PROJECT.aspect_ratio,
    budget_credits: PROJECT.budget_credits,
  })

  for (const cut of CUTS) {
    const creditCost = rateFor(cut.model, cut.resolution, cut.duration_sec)
    const promptHash = await computePromptHash(cut.prompt)
    const fingerprint = await computeFingerprint({
      prompt: cut.prompt,
      model: cut.model,
      resolution: cut.resolution,
      durationSec: cut.duration_sec,
      seedLabel: cut.seed_label,
      refLabel: cut.ref_label,
    })
    const row = {
      cut_no: cut.cut_no,
      title: cut.title,
      status: cut.status,
      model: cut.model,
      resolution: cut.resolution,
      duration_sec: cut.duration_sec,
      attempts: cut.spent ? 1 : 0,
      billed_credits: cut.spent ? creditCost : 0,
      include_in_proof: cut.include_in_proof,
      prompt_excerpt: promptExcerpt(cut.prompt),
      prompt_hash: promptHash,
      fingerprint,
      media: cut.media,
      defect_note: cut.defect_note ?? null,
    }
    cuts.push(row)

    await append('cut.created', cut.cut_no, {
      cut_no: cut.cut_no,
      model: cut.model,
      resolution: cut.resolution,
      duration_sec: cut.duration_sec,
      credit_cost: creditCost,
    })
    if (!cut.spent) continue

    await append('generation.started', cut.cut_no, { cut_no: cut.cut_no, attempt: 1 })
    await append('media.attached', cut.cut_no, {
      cut_no: cut.cut_no,
      sha256: cut.media.sha256,
      filename: cut.media.filename,
      size_bytes: cut.media.size_bytes,
    })
    await append('generation.completed', cut.cut_no, {
      cut_no: cut.cut_no,
      model: cut.model,
      billed_credits: creditCost,
      sha256: cut.media.sha256,
    })
    if (cut.status === 'approved') await append('cut.approved', cut.cut_no, { cut_no: cut.cut_no, status: 'approved' })
    else await append('cut.review_ready', cut.cut_no, { cut_no: cut.cut_no, status: cut.status })
  }

  const committed = cuts.reduce((sum, cut) => sum + cut.billed_credits, 0)
  const included = cuts.filter((cut) => cut.include_in_proof).length
  await append('proof.published', null, {
    slug: PROJECT.slug,
    cuts_in_proof: included,
    cuts_total: cuts.length,
    credits_committed: committed,
    budget_credits: PROJECT.budget_credits,
    head_before: events[events.length - 1].event_hash,
  })

  const ledger = {
    chain_spec: 'cutproof-proof-chain/v1',
    generated: '2026-12-17T00:00:00.000000Z',
    version: 1,
    project: {
      ...PROJECT,
      published: true,
      published_at: events[events.length - 1].created_at,
    },
    cuts,
    events,
  }
  ledger.sealed = await sealLedger(ledger)
  return ledger
}

const ledger = await buildLedger()
const text = `${JSON.stringify(ledger, null, 2)}\n`

let existing = null
try {
  existing = await readFile(outputPath, 'utf8')
} catch {
  existing = null
}

if (checkOnly) {
  const same = existing === text
  console.log(
    same
      ? `ledger.json is current: ${ledger.events.length} events, head ${ledger.sealed.head_hash.slice(0, 12)}…`
      : 'ledger.json is stale: run node scripts/build-agentic-ledger.mjs',
  )
  process.exit(same ? 0 : 1)
}

if (existing === text) {
  console.log(`ledger.json unchanged (${ledger.events.length} events, head ${ledger.sealed.head_hash.slice(0, 12)}…)`)
} else {
  await writeFile(outputPath, text, 'utf8')
  console.log(`wrote public/agentic/ledger.json — ${ledger.events.length} events, head ${ledger.sealed.head_hash.slice(0, 12)}…`)
}

// The seal must be reproducible from the file itself, or the proof page would
// report a broken chain. Cheap check, every build.
const reloaded = JSON.parse(text)
const resealed = await sealLedger(reloaded)
if (resealed.snapshot_sha256 !== reloaded.sealed.snapshot_sha256) {
  throw new Error('The ledger seal does not match its own content after a JSON round trip.')
}
if (stableStringify(ledger) !== stableStringify(reloaded)) {
  throw new Error('The ledger changed across a JSON round trip; the chain would not verify.')
}
