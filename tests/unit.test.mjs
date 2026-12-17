import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  GENESIS_HASH,
  computeFingerprint,
  computePromptHash,
  promptExcerpt,
  sha256Hex,
  verifyProofChain,
} from '../lib/hash.ts'
import { creditsToUsd, estimateCost } from '../lib/pricing.ts'
import {
  budgetState,
  canTransition,
  countDuplicateRisks,
  findDuplicateHits,
  nextCutNo,
  statusCounts,
} from '../lib/domain.ts'

function makeCut(overrides) {
  return {
    id: 1,
    project_id: 1,
    owner_id: 'u1',
    cut_no: 1,
    title: 'Cut',
    model: 'seedance-2.5-flash',
    resolution: '480p',
    duration_sec: 12,
    credit_cost: 24,
    billed_credits: 0,
    attempt_count: 0,
    status: 'draft',
    prompt_excerpt: '',
    prompt_hash: '',
    fingerprint: 'a'.repeat(64),
    include_in_proof: true,
    defect_note: '',
    created_at: '',
    updated_at: '',
    ...overrides,
  }
}

test('SHA-256 hex matches the standard test vector', async () => {
  assert.equal(
    await sha256Hex('abc'),
    'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad',
  )
})

test('generation fingerprint ignores case and whitespace, but catches seed changes', async () => {
  const base = {
    prompt: '  A rooftop wide shot at dusk  ',
    model: 'seedance-2.5-flash',
    resolution: '480p',
    durationSec: 12,
    seedLabel: 'seed-01',
    refLabel: 'char-a',
  }
  const a = await computeFingerprint(base)
  const b = await computeFingerprint({ ...base, prompt: 'a ROOFTOP   wide shot at dusk' })
  const c = await computeFingerprint({ ...base, seedLabel: 'seed-02' })
  const d = await computeFingerprint({ ...base, resolution: '720p' })
  assert.equal(a, b)
  assert.notEqual(a, c)
  assert.notEqual(a, d)
  assert.match(a, /^[0-9a-f]{64}$/)
})

test('prompt hash changes with any prompt edit', async () => {
  const a = await computePromptHash('same prompt')
  const b = await computePromptHash('same prompt.')
  assert.notEqual(a, b)
})

test('prompt excerpt is single-line and bounded', () => {
  const excerpt = promptExcerpt('one\n\ntwo   three', 10)
  assert.equal(excerpt.length, 10)
  assert.ok(!excerpt.includes('\n'))
  assert.equal(promptExcerpt('short prompt', 40), 'short prompt')
})

test('rate card: Seedance Flash 480p 12s is 24 credits ($1.58 at $6.60 per 100)', () => {
  assert.equal(estimateCost({ model: 'seedance-2.5-flash', resolution: '480p', durationSec: 12 }), 24)
  assert.equal(estimateCost({ model: 'seedance-2.5-flash', resolution: '720p', durationSec: 12 }), 36)
  assert.equal(estimateCost({ model: 'seedance-2.5-flash', resolution: '1080p', durationSec: 12 }), 60)
  assert.equal(estimateCost({ model: 'runway-gen4-turbo', resolution: '480p', durationSec: 10 }), 50)
  assert.equal(creditsToUsd(100, 660), 6.6)
  assert.ok(Math.abs(creditsToUsd(24, 660) - 1.584) < 1e-9)
})

test('duplicate guard: a paid cut blocks the same fingerprint; a draft does not', () => {
  const fp = 'b'.repeat(64)
  const paid = makeCut({ id: 2, cut_no: 2, status: 'approved', billed_credits: 24, fingerprint: fp })
  const draft = makeCut({ id: 3, cut_no: 3, status: 'draft', billed_credits: 0, fingerprint: fp })
  const hits = findDuplicateHits([paid, draft], fp)
  assert.equal(hits.length, 1)
  assert.equal(hits[0].id, 2)
  assert.equal(findDuplicateHits([paid, draft], fp, 2).length, 0, 'excludeCutId skips itself')
  assert.equal(countDuplicateRisks([paid, draft]), 1)
  assert.equal(countDuplicateRisks([paid, makeCut({ id: 4, fingerprint: 'c'.repeat(64) })]), 0)
})

test('budget thresholds: 80% is warning, beyond 100% is over', () => {
  assert.deepEqual(budgetState(120, 96), { ratio: 0.8, percent: 80, remaining: 24, level: 'warning' })
  const over = budgetState(120, 144)
  assert.equal(over.level, 'over')
  assert.equal(over.remaining, -24)
  assert.equal(budgetState(120, 24).level, 'ok')
})

test('status transitions match the database state machine', () => {
  assert.equal(canTransition('draft', 'generating'), true)
  assert.equal(canTransition('defect', 'generating'), true)
  assert.equal(canTransition('generating', 'review'), true)
  assert.equal(canTransition('review', 'defect'), true)
  assert.equal(canTransition('review', 'approved'), true)
  assert.equal(canTransition('draft', 'approved'), false)
  assert.equal(canTransition('approved', 'generating'), false)
  assert.equal(canTransition('generating', 'generating'), false)
})

test('cut numbering and status counts', () => {
  const cuts = [
    makeCut({ id: 1, cut_no: 1, status: 'approved' }),
    makeCut({ id: 2, cut_no: 4, status: 'approved' }),
    makeCut({ id: 3, cut_no: 2, status: 'draft' }),
  ]
  assert.equal(nextCutNo(cuts), 5)
  assert.deepEqual(statusCounts(cuts), {
    draft: 1,
    generating: 0,
    review: 0,
    approved: 2,
    defect: 0,
  })
})

test('chain verification catches tampering and broken links', async () => {
  const e1 = {
    prev_hash: GENESIS_HASH,
    digest_input: 'first digest',
    event_hash: '',
  }
  e1.event_hash = await sha256Hex(e1.digest_input)
  const e2 = {
    prev_hash: e1.event_hash,
    digest_input: 'second digest',
    event_hash: '',
  }
  e2.event_hash = await sha256Hex(e2.digest_input)

  const ok = await verifyProofChain([e1, e2])
  assert.equal(ok.valid, true)
  assert.equal(ok.brokenAt, null)
  assert.equal(ok.lastHash, e2.event_hash)

  const tampered = await verifyProofChain([e1, { ...e2, digest_input: 'changed' }])
  assert.equal(tampered.valid, false)
  assert.equal(tampered.brokenAt, 1)

  const detached = await verifyProofChain([{ ...e1, prev_hash: 'f'.repeat(64) }])
  assert.equal(detached.valid, false)
  assert.equal(detached.brokenAt, 0)
})
