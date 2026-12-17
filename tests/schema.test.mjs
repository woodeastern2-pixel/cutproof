// Runs the real CutProof migration in PGlite (PostgreSQL compiled to WASM).
// This checks the SQL, RLS policies, append-only grants, trigger chain, and
// cascade behaviour without Docker or an AWS account.
//
// For the Data API + Better Auth round trip, run tests/rls.test.mjs against
// `aws amplifygen3 local run` instead.

import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { readdirSync, readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { PGlite } from '@electric-sql/pglite'

// Apply every migration in filename order, exactly as `aws amplifygen3 deploy`
// does. New migrations must stay additive on top of the first one.
const migrationsDir = fileURLToPath(new URL('../migrations/', import.meta.url))
const migrationFiles = readdirSync(migrationsDir)
  .filter((name) => name.endsWith('.sql'))
  .sort()
const migrations = migrationFiles.map((name) => ({
  name,
  sql: readFileSync(`${migrationsDir}${name}`, 'utf8'),
}))

const db = new PGlite()

async function rows(sql, params = []) {
  const result = await db.query(sql, params)
  return result.rows
}

async function asUser(userId, action) {
  await db.exec('begin')
  try {
    await db.query(`select set_config('request.jwt.claim.sub', $1, true)`, [userId ?? ''])
    await db.exec(`set local role ${userId ? 'authenticated' : 'anon'}`)
    const value = await action()
    await db.exec('commit')
    return value
  } catch (error) {
    await db.exec('rollback')
    throw error
  }
}

async function expectError(userId, action, pattern) {
  let caught = null
  try {
    await asUser(userId, action)
  } catch (error) {
    caught = error
  }
  assert.ok(caught, `expected an error matching ${pattern}`)
  assert.match(caught.message, pattern)
}

test('CutProof migration: private RLS, public proof projection, append-only chain, cascade', async () => {
  await db.exec(`
    create role anon nologin;
    create role authenticated nologin;
    create schema auth;
    create table auth."user" (id text primary key, email text, name text);
    create function auth.uid() returns text language sql stable as $$
      select nullif(current_setting('request.jwt.claim.sub', true), '')
    $$;
    grant usage on schema auth to anon, authenticated;
    grant execute on function auth.uid() to anon, authenticated;
  `)
  assert.ok(migrations.length >= 2, 'expected the base schema and the upgrade migration')
  for (const migration of migrations) {
    try {
      await db.exec(migration.sql)
    } catch (error) {
      throw new Error(`migration ${migration.name} failed: ${error.message}`)
    }
  }

  await rows(
    `insert into auth."user"(id, email, name) values ('user-a','a@test.dev','A'), ('user-b','b@test.dev','B')`,
  )

  // --- Owner A creates a project, a public cut, and a hidden draft cut --------
  const project = (
    await asUser('user-a', () =>
      rows(
        `insert into public.projects(title, client_name, kind, aspect_ratio, proof_summary)
         values ('EP08 · Rooftop Reunion', 'Studio slate', 'short-drama', '9:16', 'public summary')
         returning *`,
      ),
    )
  )[0]
  assert.equal(project.owner_id, 'user-a')
  assert.equal(project.is_public, false)

  await asUser('user-a', () =>
    rows(
      `insert into public.project_private(project_id, budget_credits, credit_usd_cents)
       values ($1, 120, 660) returning *`,
      [project.id],
    ),
  )

  const cut = (
    await asUser('user-a', () =>
      rows(
        `insert into public.cuts(project_id, cut_no, title, model, resolution, duration_sec,
                                 credit_cost, prompt_excerpt, prompt_hash, fingerprint, include_in_proof)
         values ($1, 1, 'Rooftop wide', 'seedance-2.5-flash', '480p', 12, 24, 'excerpt',
                 repeat('a', 64), repeat('b', 64), true)
         returning *`,
        [project.id],
      ),
    )
  )[0]
  assert.equal(cut.status, 'draft')
  assert.equal(cut.billed_credits, 0)

  await asUser('user-a', () =>
    rows(
      `insert into public.cut_private(cut_id, project_id, prompt, negative_prompt, seed_label, ref_label)
       values ($1, $2, 'full secret prompt for the wide shot', 'no extra hands', 'seed-1', 'char-a')
       returning cut_id`,
      [cut.id, project.id],
    ),
  )

  const hiddenCut = (
    await asUser('user-a', () =>
      rows(
        `insert into public.cuts(project_id, cut_no, title, model, resolution, duration_sec,
                                 credit_cost, prompt_excerpt, prompt_hash, fingerprint, include_in_proof)
         values ($1, 2, 'Hidden draft', 'seedance-2.5-flash', '480p', 12, 24, 'hidden excerpt',
                 repeat('c', 64), repeat('d', 64), false)
         returning *`,
        [project.id],
      ),
    )
  )[0]
  await asUser('user-a', () =>
    rows(
      `insert into public.cut_private(cut_id, project_id, prompt)
       values ($1, $2, 'SECRET-DRAFT-PROMPT')`,
      [hiddenCut.id, project.id],
    ),
  )

  // --- State machine + credit commitment are enforced in the database ---------
  await expectError(
    'user-a',
    () => rows(`update public.cuts set status = 'approved' where id = $1`, [cut.id]),
    /invalid_status_transition/,
  )

  const generating = await asUser('user-a', () =>
    rows(
      `update public.cuts
         set status = 'generating',
             billed_credits = billed_credits + credit_cost,
             attempt_count = attempt_count + 1
       where id = $1 and status = 'draft'
       returning *`,
      [cut.id],
    ),
  )
  assert.equal(generating.length, 1)
  assert.equal(generating[0].status, 'generating')
  assert.equal(generating[0].billed_credits, 24)
  assert.equal(generating[0].attempt_count, 1)

  // A concurrent or double-clicked request matching status = 'draft' changes 0 rows.
  const duplicateClick = await asUser('user-a', () =>
    rows(
      `update public.cuts
         set status = 'generating',
             billed_credits = billed_credits + credit_cost,
             attempt_count = attempt_count + 1
       where id = $1 and status = 'draft'
       returning *`,
      [cut.id],
    ),
  )
  assert.equal(duplicateClick.length, 0, 'conditional update blocks a second charge')

  await asUser('user-a', () => rows(`update public.cuts set status = 'review' where id = $1`, [cut.id]))
  const approved = await asUser('user-a', () =>
    rows(`update public.cuts set status = 'approved' where id = $1 returning *`, [cut.id]),
  )
  assert.equal(approved[0].status, 'approved')

  await expectError(
    'user-a',
    () => rows(`update public.cuts set billed_credits = 0 where id = $1`, [cut.id]),
    /billing_fields_locked_without_status_transition/,
  )

  // --- User B cannot see or alter A's private work ---------------------------
  for (const table of ['projects', 'project_private', 'cuts', 'cut_private', 'proof_events']) {
    const visible = await asUser('user-b', () => rows(`select * from public.${table}`))
    assert.equal(visible.length, 0, `user B sees no rows in ${table}`)
  }

  await expectError(
    'user-b',
    () =>
      rows(
        `insert into public.cuts(project_id, cut_no, title, model, resolution, duration_sec,
                                 credit_cost, prompt_excerpt, prompt_hash, fingerprint)
         values ($1, 9, 'Planted', 'seedance-2.5-flash', '480p', 12, 24, 'x',
                 repeat('e', 64), repeat('f', 64))`,
        [project.id],
      ),
    /row-level security|permission denied|violates/i,
  )

  const bUpdate = await asUser('user-b', () =>
    rows(`update public.projects set title = 'Hijacked' where id = $1 returning id`, [project.id]),
  )
  assert.equal(bUpdate.length, 0, 'RLS filters the update to 0 rows')

  const bPrivate = await asUser('user-b', () =>
    rows(`select * from public.project_private where project_id = $1`, [project.id]),
  )
  assert.equal(bPrivate.length, 0)

  // --- Signed-out visitors see nothing until publication ----------------------
  assert.equal((await asUser(null, () => rows(`select * from public.projects`))).length, 0)
  assert.equal((await asUser(null, () => rows(`select * from public.cuts`))).length, 0)
  assert.equal((await asUser(null, () => rows(`select * from public.proof_events`))).length, 0)
  await expectError(
    null,
    () => rows(`select * from public.cut_private`),
    /permission denied/,
  )
  await expectError(
    null,
    () => rows(`select * from public.project_private`),
    /permission denied/,
  )

  // --- Publish the proof page -------------------------------------------------
  await asUser('user-a', () =>
    rows(
      `update public.projects
         set is_public = true, public_slug = 'ep08-rooftop', published_at = now()
       where id = $1`,
      [project.id],
    ),
  )

  const publicProjects = await asUser(null, () =>
    rows(`select id, title, public_slug, is_public from public.projects`),
  )
  assert.equal(publicProjects.length, 1)
  assert.equal(publicProjects[0].public_slug, 'ep08-rooftop')

  const publicCuts = await asUser(null, () =>
    rows(`select id, cut_no, title, prompt_excerpt, status, billed_credits from public.cuts order by cut_no`),
  )
  assert.equal(publicCuts.length, 1, 'only include_in_proof cuts are public')
  assert.equal(publicCuts[0].cut_no, 1)

  const publicEvents = await asUser(null, () =>
    rows(`select id, event_type, payload, prev_hash, event_hash, digest_input from public.proof_events order by id`),
  )
  assert.deepEqual(
    publicEvents.map((event) => event.event_type),
    [
      'project.created',
      'cut.created',
      'cut.created',
      'generation.started',
      'cut.review_ready',
      'cut.approved',
      'proof.published',
    ],
  )

  // Cut events never carry cut titles or prompt text (opaque chain only).
  // project.created may carry the public project title, which is already public.
  for (const event of publicEvents) {
    if ('cut_no' in event.payload) {
      assert.equal('title' in event.payload, false)
      assert.equal('prompt' in event.payload, false)
    }
  }
  const serializedEvents = JSON.stringify(publicEvents)
  assert.equal(serializedEvents.includes('SECRET-DRAFT-PROMPT'), false)
  assert.equal(serializedEvents.includes('full secret prompt'), false)
  assert.equal(serializedEvents.includes('Hidden draft'), false)

  // Public visitors cannot read private columns or tables.
  await expectError(
    null,
    () => rows(`select prompt, negative_prompt from public.cuts`),
    /column "prompt" does not exist/,
  )
  await expectError(
    null,
    () => rows(`select * from public.cut_private`),
    /permission denied/,
  )
  await expectError(
    null,
    () => rows(`select * from public.project_private`),
    /permission denied/,
  )

  // The hash chain recomputes exactly.
  let expectedPrev = '0'.repeat(64)
  for (const event of publicEvents) {
    assert.equal(event.prev_hash, expectedPrev)
    const computed = createHash('sha256').update(event.digest_input, 'utf8').digest('hex')
    assert.equal(event.event_hash, computed)
    expectedPrev = event.event_hash
  }

  // proof_events is append-only: no client (anon or authenticated) can write it.
  await expectError(
    null,
    () =>
      rows(
        `insert into public.proof_events(project_id, owner_id, event_type, prev_hash, event_hash, digest_input)
         values ($1, 'user-a', 'cut.created', 'x', 'y', 'z')`,
        [project.id],
      ),
    /permission denied/,
  )
  await expectError(
    'user-a',
    () =>
      rows(
        `insert into public.proof_events(project_id, owner_id, event_type, prev_hash, event_hash, digest_input)
         values ($1, 'user-a', 'cut.created', 'x', 'y', 'z')`,
        [project.id],
      ),
    /permission denied/,
  )
  await expectError(
    'user-a',
    () => rows(`update public.proof_events set payload = '{}' where id = $1`, [publicEvents[0].id]),
    /permission denied/,
  )
  await expectError(
    'user-a',
    () => rows(`delete from public.proof_events where id = $1`, [publicEvents[0].id]),
    /permission denied/,
  )

  // --- Upgrade: delivered media joins the public record and the chain --------
  const mediaSha = 'a'.repeat(63) + 'b'
  const media = await asUser('user-a', () =>
    rows(
      `update public.cuts
          set media_sha256 = $2,
              media_filename = 'ep08-cut-01.png',
              media_size_bytes = 51234,
              media_mime_type = 'image/png',
              media_storage_key = '/demo/ep08-cut-01.png',
              media_preview = 'data:image/jpeg;base64,AAAA'
        where id = $1
        returning media_sha256, media_filename, media_size_bytes, media_mime_type`,
      [cut.id, mediaSha],
    ),
  )
  assert.equal(media.length, 1)
  assert.equal(media[0].media_size_bytes, 51234)

  await expectError(
    'user-a',
    () => rows(`update public.cuts set media_sha256 = 'not-a-digest' where id = $1`, [cut.id]),
    /cuts_media_sha256_format/,
  )

  const afterMedia = await asUser(null, () =>
    rows(`select id, event_type, payload, prev_hash, event_hash, digest_input from public.proof_events order by id`),
  )
  const mediaEvents = afterMedia.filter((event) => event.event_type === 'media.attached')
  assert.equal(mediaEvents.length, 1, 'attaching media appends one media.attached event')
  assert.equal(mediaEvents[0].payload.media_sha256, mediaSha)
  assert.equal(mediaEvents[0].payload.media_filename, 'ep08-cut-01.png')

  // Visitors read the media digest through the public cut projection.
  const publicCutMedia = await asUser(null, () =>
    rows(`select media_sha256, media_filename, media_size_bytes from public.cuts where id = $1`, [cut.id]),
  )
  assert.equal(publicCutMedia[0].media_sha256, mediaSha)

  // --- Upgrade: anonymous client sign-off on a published proof --------------
  const review = await asUser(null, () =>
    rows(
      `insert into public.cut_reviews(project_id, cut_id, reviewer_name, reviewer_org, status, comment)
       values ($1, $2, 'Mina Park', 'Lumen Reels', 'approved', 'Cuts 01–02 approved for the client cut.')
       returning id, owner_id, reviewer_name, status`,
      [project.id, cut.id],
    ),
  )
  assert.equal(review.length, 1)
  assert.equal(review[0].owner_id, 'user-a', 'owner is resolved from the project, not the visitor')

  const publicReviews = await asUser(null, () =>
    rows(`select id, reviewer_name, reviewer_org, status, comment from public.cut_reviews order by id`),
  )
  assert.equal(publicReviews.length, 1)
  assert.equal(publicReviews[0].status, 'approved')

  const afterReview = await asUser(null, () =>
    rows(`select id, event_type, payload, prev_hash, event_hash, digest_input from public.proof_events order by id`),
  )
  const reviewEvents = afterReview.filter((event) => event.event_type === 'review.submitted')
  assert.equal(reviewEvents.length, 1)
  assert.equal(reviewEvents[0].payload.reviewer_name, 'Mina Park')
  assert.equal(reviewEvents[0].payload.cut_no, 1)

  // The whole chain still recomputes after the new events.
  let chainPrev = '0'.repeat(64)
  for (const event of afterReview) {
    assert.equal(event.prev_hash, chainPrev, 'chain link intact after media/review events')
    const digest = createHash('sha256').update(event.digest_input, 'utf8').digest('hex')
    assert.equal(event.event_hash, digest)
    chainPrev = event.event_hash
  }

  // Reviews are append-only for everyone.
  await expectError(
    null,
    () => rows(`update public.cut_reviews set status = 'revision_requested' where id = $1`, [review[0].id]),
    /permission denied/,
  )
  await expectError(
    'user-a',
    () => rows(`delete from public.cut_reviews where id = $1`, [review[0].id]),
    /permission denied/,
  )

  // A private project accepts no anonymous sign-off, and reveals no history.
  const privateProject = (
    await asUser('user-a', () =>
      rows(
        `insert into public.projects(title, client_name, kind) values ('Private slate', 'Internal', 'webtoon')
         returning id`,
      ),
    )
  )[0]
  await expectError(
    null,
    () =>
      rows(
        `insert into public.cut_reviews(project_id, reviewer_name, status, comment)
         values ($1, 'Anonymous', 'approved', 'should be blocked')`,
        [privateProject.id],
      ),
    /row-level security|permission denied/,
  )
  const privateReviews = await asUser(null, () =>
    rows(`select id from public.cut_reviews where project_id = $1`, [privateProject.id]),
  )
  assert.equal(privateReviews.length, 0)
  await asUser('user-a', () => rows(`delete from public.projects where id = $1`, [privateProject.id]))

  // --- Deleting the project cascades cleanly (no orphan event-trigger write) --
  const deleted = await asUser('user-a', () =>
    rows(`delete from public.projects where id = $1 returning id`, [project.id]),
  )
  assert.equal(deleted.length, 1)
  for (const table of ['projects', 'project_private', 'cuts', 'cut_private', 'proof_events', 'cut_reviews']) {
    const remaining = await rows(`select count(*)::int as count from public.${table}`)
    assert.equal(remaining[0].count, 0, `${table} is empty after cascade`)
  }

  await db.close()
})
