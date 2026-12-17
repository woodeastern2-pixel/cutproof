// Migration 3 in PGlite: the S3/generation upgrade.
//
// Checks that:
//   * `generation_provider` only accepts the six engines the app knows;
//   * `cut_generation` (provider job id, model, output key) is owner-only and
//     has no anonymous path at all;
//   * one completion update appends `media.attached` and then
//     `generation.completed`, and the chain still recomputes;
//   * a failed run from `generating` without a file appends `generation.failed`;
//   * a public visitor reads the provider on the cut but never the job id.

import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { readdirSync, readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { PGlite } from '@electric-sql/pglite'

const migrationsDir = fileURLToPath(new URL('../migrations/', import.meta.url))
const migrations = readdirSync(migrationsDir)
  .filter((name) => name.endsWith('.sql'))
  .sort()
  .map((name) => ({ name, sql: readFileSync(`${migrationsDir}${name}`, 'utf8') }))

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

test('generation upgrade: provider enum, private run record, completion events', async () => {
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
  assert.equal(migrations.length, 3, 'base schema plus two upgrades')
  for (const migration of migrations) {
    try {
      await db.exec(migration.sql)
    } catch (error) {
      throw new Error(`migration ${migration.name} failed: ${error.message}`)
    }
  }

  await rows(`insert into auth."user"(id, email, name) values ('user-a','a@test.dev','A'), ('user-b','b@test.dev','B')`)

  const project = (
    await asUser('user-a', () =>
      rows(
        `insert into public.projects(title, client_name, kind, aspect_ratio)
         values ('EP09 · Rooftop Return', 'Lumen Reels', 'short-drama', '9:16')
         returning *`,
      ),
    )
  )[0]

  await asUser('user-a', () =>
    rows(
      `update public.projects set is_public = true, public_slug = 'ep09-rooftop-return', published_at = now()
        where id = $1`,
      [project.id],
    ),
  )

  const cut = (
    await asUser('user-a', () =>
      rows(
        `insert into public.cuts(project_id, cut_no, title, model, resolution, duration_sec,
                                 credit_cost, prompt_excerpt, prompt_hash, fingerprint, include_in_proof)
         values ($1, 1, 'Rooftop wide', 'seedance-2.5-flash', '480p', 12, 24, 'wide shot',
                 repeat('a', 64), repeat('b', 64), true)
         returning *`,
        [project.id],
      ),
    )
  )[0]
  await asUser('user-a', () =>
    rows(
      `insert into public.cut_private(cut_id, project_id, prompt, negative_prompt)
       values ($1, $2, 'Cinematic 9:16 rooftop at dusk, slow push-in, 12 seconds.', 'no extra hands')`,
      [cut.id, project.id],
    ),
  )

  // --- Only the six known engines are allowed -------------------------------
  await expectError(
    'user-a',
    () => rows(`update public.cuts set generation_provider = 'midjourney' where id = $1`, [cut.id]),
    /cuts_generation_provider_check/,
  )
  const provider = await asUser('user-a', () =>
    rows(`update public.cuts set generation_provider = 'bedrock' where id = $1 returning generation_provider`, [cut.id]),
  )
  assert.equal(provider[0].generation_provider, 'bedrock')

  // --- Lock: credits committed exactly once, run record created -------------
  const generating = await asUser('user-a', () =>
    rows(
      `update public.cuts set status = 'generating',
              billed_credits = billed_credits + credit_cost,
              attempt_count = attempt_count + 1
        where id = $1 and status = 'draft' returning *`,
      [cut.id],
    ),
  )
  assert.equal(generating.length, 1)

  const run = await asUser('user-a', () =>
    rows(
      `insert into public.cut_generation(cut_id, project_id, provider, model_id, started_at)
       values ($1, $2, 'bedrock', 'amazon.nova-canvas-v1:0', now())
       returning cut_id, provider, job_id`,
      [cut.id, project.id],
    ),
  )
  assert.equal(run.length, 1)
  assert.equal(run[0].job_id, '')

  // --- Completion: one update attaches the file and closes the run ----------
  const sha = 'd'.repeat(64)
  const completed = await asUser('user-a', () =>
    rows(
      `update public.cuts
          set media_sha256 = $2,
              media_filename = 'cut-01-bedrock.png',
              media_size_bytes = 90122,
              media_mime_type = 'image/png',
              media_storage_key = $3,
              status = 'review'
        where id = $1 and status = 'generating'
        returning status, generation_provider`,
      [cut.id, sha, `cutproof/media/${project.id}/${sha}/cut-01-bedrock.png`],
    ),
  )
  assert.equal(completed.length, 1)
  assert.equal(completed[0].status, 'review')

  const events = await rows(`select event_type, payload from public.proof_events order by id`)
  const types = events.map((event) => event.event_type)
  assert.deepEqual(types.slice(-2), ['media.attached', 'generation.completed'])
  const completedEvent = events.at(-1)
  assert.equal(completedEvent.payload.generation_provider, 'bedrock')
  assert.equal(completedEvent.payload.media_sha256, sha)
  assert.equal(completedEvent.payload.previous_status, 'generating')

  // The whole chain still recomputes.
  const chain = await rows(`select prev_hash, event_hash, digest_input from public.proof_events order by id`)
  let expectedPrev = '0'.repeat(64)
  for (const event of chain) {
    assert.equal(event.prev_hash, expectedPrev)
    assert.equal(event.event_hash, createHash('sha256').update(event.digest_input, 'utf8').digest('hex'))
    expectedPrev = event.event_hash
  }

  // --- A failed run from generating without a file ------------------------
  const second = (
    await asUser('user-a', () =>
      rows(
        `insert into public.cuts(project_id, cut_no, title, model, resolution, duration_sec,
                                 credit_cost, prompt_excerpt, prompt_hash, fingerprint, include_in_proof,
                                 generation_provider)
         values ($1, 2, 'Hands', 'seedance-2.5-flash', '480p', 12, 24, 'hands',
                 repeat('e', 64), repeat('f', 64), true, 'byok-openai')
         returning *`,
        [project.id],
      ),
    )
  )[0]
  await asUser('user-a', () =>
    rows(
      `insert into public.cut_private(cut_id, project_id, prompt)
       values ($1, $2, 'Insert close-up of hands holding a cracked phone, 9:16, 12 seconds.')`,
      [second.id, project.id],
    ),
  )
  await asUser('user-a', () =>
    rows(
      `update public.cuts set status = 'generating',
              billed_credits = billed_credits + credit_cost, attempt_count = attempt_count + 1
        where id = $1`,
      [second.id],
    ),
  )
  await asUser('user-a', () =>
    rows(
      `update public.cuts set status = 'defect',
              defect_note = 'Generation failed: OpenAI rejected that API key.'
        where id = $1`,
      [second.id],
    ),
  )
  const failed = await rows(`select event_type, payload from public.proof_events order by id desc limit 1`)
  assert.equal(failed[0].event_type, 'generation.failed')
  assert.equal(failed[0].payload.generation_provider, 'byok-openai')
  assert.match(failed[0].payload.defect_note, /rejected that API key/)

  // --- The run record is owner-only ---------------------------------------
  const ownRun = await asUser('user-a', () => rows(`select cut_id, provider, job_id from public.cut_generation`))
  assert.equal(ownRun.length, 1)
  const otherRun = await asUser('user-b', () => rows(`select * from public.cut_generation`))
  assert.equal(otherRun.length, 0, 'user B sees no run records')
  await expectError(null, () => rows(`select * from public.cut_generation`), /permission denied/)

  // --- Public projection ---------------------------------------------------
  const publicCuts = await asUser(null, () =>
    rows(`select cut_no, generation_provider, media_sha256 from public.cuts order by cut_no`),
  )
  assert.equal(publicCuts.length, 2)
  assert.equal(publicCuts[0].generation_provider, 'bedrock')
  assert.equal(publicCuts[0].media_sha256, sha)

  // A visitor cannot read the job id or the storage key of the run record.
  await expectError(null, () => rows(`select job_id from public.cut_generation`), /permission denied/)

  // The owner cannot plant a review row for someone else's project.
  await expectError(
    'user-b',
    () =>
      rows(
        `insert into public.cut_generation(cut_id, project_id, provider)
         values ($1, $2, 'bedrock')`,
        [cut.id, project.id],
      ),
    /row-level security|permission denied/,
  )

  await db.exec(`delete from public.projects where id = ${project.id}`)
  const remaining = await rows(
    `select (select count(*) from public.cut_generation)::int as runs,
            (select count(*) from public.cuts)::int as cuts`,
  )
  assert.equal(remaining[0].runs, 0)
  assert.equal(remaining[0].cuts, 0)

  await db.close()
})
