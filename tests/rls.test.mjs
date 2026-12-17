// End-to-end RLS check through the real Amplify Gen 3 local Data API.
//
// Run `aws amplifygen3 local run` in one terminal, then in another:
//   npm run test:rls
//
// It creates two throwaway users, verifies private/public boundaries, and
// deletes its own rows and users. Refuses to run against anything but loopback.

import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { existsSync, readFileSync } from 'node:fs'
import { createClient } from '@aws-amplifygen3/backend-client-js'
import { createServerAdmin } from '@aws-amplifygen3/auth-js/server'

function loadLocalEndpoint() {
  if (!existsSync('amplify.local.json')) {
    throw new Error(
      'amplify.local.json not found. Start `aws amplifygen3 local run` in this folder first.',
    )
  }
  const local = JSON.parse(readFileSync('amplify.local.json', 'utf8'))
  const url = local?.local?.endpoint
  if (typeof url !== 'string' || !/^http:\/\/(localhost|127\.0\.0\.1):\d+$/.test(url)) {
    throw new Error(`Refusing to run against ${url}: this test only runs against the local backend.`)
  }
  return url
}

test('CutProof RLS end-to-end through the local Amplify Data API', async () => {
  const url = loadLocalEndpoint()
  const key = 'hpk_v1.local'
  const password = 'cutproof-test-password'
  const stamp = Date.now()
  const admin = createServerAdmin({ baseUrl: `${url}/auth` })
  const createdUsers = []
  let ownerClient = null
  let projectId = null

  try {
    const owner = createClient(url, key)
    const other = createClient(url, key)
    const anon = createClient(url, key)

    const ownerSignUp = await owner.auth.signUp.email({
      email: `cutproof-owner-${stamp}@test.dev`,
      password,
      name: 'Owner',
    })
    assert.equal(ownerSignUp.error, null, ownerSignUp.error?.message)
    assert.ok(ownerSignUp.data.user?.id)
    createdUsers.push(ownerSignUp.data.user.id)
    ownerClient = owner

    const otherSignUp = await other.auth.signUp.email({
      email: `cutproof-other-${stamp}@test.dev`,
      password,
      name: 'Other',
    })
    assert.equal(otherSignUp.error, null, otherSignUp.error?.message)
    assert.ok(otherSignUp.data.user?.id)
    createdUsers.push(otherSignUp.data.user.id)

    // --- Owner creates a private project, cut, and private prompt -------------
    const projectInsert = await owner
      .from('projects')
      .insert({
        title: 'RLS test · Rooftop',
        client_name: 'Test slate',
        kind: 'short-drama',
        aspect_ratio: '9:16',
        proof_summary: 'Temporary proof used by tests/rls.test.mjs.',
      })
      .select('*')
      .single()
    assert.equal(projectInsert.error, null, projectInsert.error?.message)
    const project = projectInsert.data
    projectId = project.id
    assert.equal(project.owner_id, ownerSignUp.data.user.id)

    const privateInsert = await owner
      .from('project_private')
      .insert({ project_id: project.id, budget_credits: 120, credit_usd_cents: 660 })
      .select('project_id')
    assert.equal(privateInsert.error, null, privateInsert.error?.message)

    const cutInsert = await owner
      .from('cuts')
      .insert({
        project_id: project.id,
        cut_no: 1,
        title: 'Wide shot',
        model: 'seedance-2.5-flash',
        resolution: '480p',
        duration_sec: 12,
        credit_cost: 24,
        prompt_excerpt: 'Rooftop at dusk',
        prompt_hash: 'a'.repeat(64),
        fingerprint: 'b'.repeat(64),
        include_in_proof: true,
      })
      .select('*')
      .single()
    assert.equal(cutInsert.error, null, cutInsert.error?.message)
    const cut = cutInsert.data

    const cutPrivateInsert = await owner
      .from('cut_private')
      .insert({
        cut_id: cut.id,
        project_id: project.id,
        prompt: 'SECRET-PROMPT should stay owner-only',
        negative_prompt: 'no extra hands',
        seed_label: 'seed-1',
        ref_label: 'char-a',
      })
      .select('cut_id')
    assert.equal(cutPrivateInsert.error, null, cutPrivateInsert.error?.message)

    // --- Other signed-in user sees none of the private workspace --------------
    const otherProjects = await other.from('projects').select('*').eq('id', project.id)
    assert.deepEqual(otherProjects.data, [])
    const otherCuts = await other.from('cuts').select('*').eq('project_id', project.id)
    assert.deepEqual(otherCuts.data, [])
    const otherCutPrivate = await other.from('cut_private').select('*').eq('cut_id', cut.id)
    assert.deepEqual(otherCutPrivate.data, [])
    const otherProjectPrivate = await other.from('project_private').select('*').eq('project_id', project.id)
    assert.deepEqual(otherProjectPrivate.data, [])
    const otherEvents = await other.from('proof_events').select('*').eq('project_id', project.id)
    assert.deepEqual(otherEvents.data, [])

    const otherUpdate = await other
      .from('projects')
      .update({ title: 'Hijacked' })
      .eq('id', project.id)
      .select('id')
    assert.deepEqual(otherUpdate.data, [], 'RLS filters update to zero rows')

    // --- Signed-out visitor cannot read private tables ------------------------
    const anonCutPrivate = await anon.from('cut_private').select('*').eq('cut_id', cut.id)
    assert.equal(anonCutPrivate.error?.code, '42501')
    const anonProjectPrivate = await anon.from('project_private').select('*').eq('project_id', project.id)
    assert.equal(anonProjectPrivate.error?.code, '42501')
    const anonBefore = await anon.from('cuts').select('id').eq('project_id', project.id)
    assert.deepEqual(anonBefore.data, [], 'private project cuts are invisible to anon')

    // --- Credit guard: conditional update succeeds once -----------------------
    const start = await owner
      .from('cuts')
      .update({ status: 'generating', billed_credits: 24, attempt_count: 1 })
      .eq('id', cut.id)
      .eq('status', 'draft')
      .select('*')
    assert.equal(start.error, null, start.error?.message)
    assert.equal(start.data.length, 1)
    assert.equal(start.data[0].billed_credits, 24)

    const secondStart = await owner
      .from('cuts')
      .update({ status: 'generating', billed_credits: 48, attempt_count: 2 })
      .eq('id', cut.id)
      .eq('status', 'draft')
      .select('*')
    assert.deepEqual(secondStart.data, [], 'a duplicate click cannot charge twice')

    const review = await owner.from('cuts').update({ status: 'review' }).eq('id', cut.id).select('status')
    assert.equal(review.error, null, review.error?.message)
    assert.equal(review.data[0].status, 'review')
    const approved = await owner.from('cuts').update({ status: 'approved' }).eq('id', cut.id).select('status')
    assert.equal(approved.error, null, approved.error?.message)
    assert.equal(approved.data[0].status, 'approved')

    // --- Publish proof and read it as anon ------------------------------------
    const slug = `rls-test-${stamp}`
    const published = await owner
      .from('projects')
      .update({ is_public: true, public_slug: slug, published_at: new Date().toISOString() })
      .eq('id', project.id)
      .select('*')
      .single()
    assert.equal(published.error, null, published.error?.message)
    assert.equal(published.data.public_slug, slug)

    const publicProject = await anon
      .from('projects')
      .select('id, title, public_slug, is_public')
      .eq('public_slug', slug)
      .maybeSingle()
    assert.equal(publicProject.error, null, publicProject.error?.message)
    assert.equal(publicProject.data?.id, project.id)

    const publicCuts = await anon
      .from('cuts')
      .select('id, cut_no, title, prompt_excerpt, status, billed_credits')
      .eq('project_id', project.id)
      .eq('include_in_proof', true)
    assert.equal(publicCuts.error, null, publicCuts.error?.message)
    assert.equal(publicCuts.data.length, 1)

    const publicEvents = await anon
      .from('proof_events')
      .select('id, event_type, payload, prev_hash, event_hash, digest_input')
      .eq('project_id', project.id)
      .order('id', { ascending: true })
    assert.equal(publicEvents.error, null, publicEvents.error?.message)
    const eventTypes = publicEvents.data.map((event) => event.event_type)
    for (const expected of ['project.created', 'cut.created', 'generation.started', 'cut.review_ready', 'cut.approved', 'proof.published']) {
      assert.ok(eventTypes.includes(expected), `missing event type ${expected}`)
    }
    for (const event of publicEvents.data) {
      if (event.payload && typeof event.payload === 'object' && 'cut_no' in event.payload) {
        assert.equal('title' in event.payload, false)
        assert.equal('prompt' in event.payload, false)
      }
    }
    assert.equal(JSON.stringify(publicEvents.data).includes('SECRET-PROMPT'), false)

    let expectedPrev = '0'.repeat(64)
    for (const event of publicEvents.data) {
      assert.equal(event.prev_hash, expectedPrev)
      const digest = createHash('sha256').update(event.digest_input, 'utf8').digest('hex')
      assert.equal(event.event_hash, digest)
      expectedPrev = event.event_hash
    }

    // --- Public cannot read private tables/columns or write the chain ---------
    const anonPrivateAgain = await anon.from('cut_private').select('*').eq('cut_id', cut.id)
    assert.equal(anonPrivateAgain.error?.code, '42501')
    const anonPromptColumn = await anon.from('cuts').select('prompt').eq('id', cut.id)
    assert.ok(anonPromptColumn.error, 'cuts has no public prompt column')

    const anonEventWrite = await anon
      .from('proof_events')
      .insert({
        project_id: project.id,
        owner_id: ownerSignUp.data.user.id,
        event_type: 'cut.created',
        prev_hash: 'x',
        event_hash: 'y',
        digest_input: 'z',
      })
    assert.equal(anonEventWrite.error?.code, '42501')

    const ownerEventWrite = await owner
      .from('proof_events')
      .insert({
        project_id: project.id,
        owner_id: ownerSignUp.data.user.id,
        event_type: 'cut.created',
        prev_hash: 'x',
        event_hash: 'y',
        digest_input: 'z',
      })
    assert.equal(ownerEventWrite.error?.code, '42501', 'proof_events is trigger-only')

    // --- Cleanup: delete the project (cascade) and the test users -------------
    const deleted = await owner.from('projects').delete().eq('id', project.id).select('id')
    assert.equal(deleted.error, null, deleted.error?.message)
    assert.equal(deleted.data.length, 1)
  } finally {
    if (projectId && ownerClient) {
      await ownerClient.from('projects').delete().eq('id', projectId)
    }
    for (const userId of createdUsers) {
      try {
        await admin.deleteUser({ userId })
      } catch {
        // Best-effort cleanup; the user may already be gone.
      }
    }
  }
})
