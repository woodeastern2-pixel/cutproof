-- CutProof upgrade 3: original-file storage and real generation execution.
--
-- Adds:
--   1. `cuts.generation_provider` — a public-safe enum naming which engine
--      produced the delivered file ('bedrock', 'byok-openai', 'byok-fal',
--      'byok-webhook', 'demo', 'manual'). It joins the chain payload, so a
--      proof says whether a frame came from Bedrock, the studio's own key, or
--      the sandbox — without exposing keys, endpoints, or account ids.
--   2. `public.cut_generation` — owner-only run bookkeeping: provider, model,
--      provider job id, the stored object key, and the error of a failed run.
--      It has NO anonymous grant at all, so job ids and storage keys for
--      private cuts never reach a public proof.
--   3. Two new chain event types, `generation.completed` and `generation.failed`,
--      plus a trigger that appends `media.attached` *and* the terminal
--      generation event when one update attaches the output and moves the cut
--      to review.
--
-- The existing boundary is unchanged: prompts stay in cut_private, budgets in
-- project_private, and proof_events is still append-only and trigger-written.
-- Original bytes live in S3 under a content-addressed key; the database stores
-- only that key plus the digest the proof page re-checks.

-- ---------------------------------------------------------------------------
-- 1. Public-safe generation provider on the cut
-- ---------------------------------------------------------------------------

alter table public.cuts
  add column generation_provider text not null default ''
  check (generation_provider in ('', 'bedrock', 'byok-openai', 'byok-fal', 'byok-webhook', 'demo', 'manual'));

grant insert (generation_provider) on public.cuts to authenticated;
grant update (generation_provider) on public.cuts to authenticated;

create index cuts_generation_provider_idx on public.cuts (generation_provider)
  where generation_provider <> '';

-- ---------------------------------------------------------------------------
-- 2. Owner-only run record
-- ---------------------------------------------------------------------------

create table public.cut_generation (
  cut_id        bigint primary key references public.cuts(id) on delete cascade,
  project_id    bigint not null references public.projects(id) on delete cascade,
  owner_id      text not null default auth.uid()
                references auth."user"(id) on delete cascade,
  provider      text not null
                check (provider in ('bedrock', 'byok-openai', 'byok-fal', 'byok-webhook', 'demo', 'manual')),
  model_id      text not null default '' check (char_length(model_id) <= 120),
  -- Provider-side identifier (Bedrock request id, Fal request_id, webhook job id).
  -- Owner-only: it can name an account or an endpoint, so no anon grant exists.
  job_id        text not null default '' check (char_length(job_id) <= 200),
  output_sha256 text check (output_sha256 is null or output_sha256 ~ '^[0-9a-f]{64}$'),
  storage_key   text not null default '' check (char_length(storage_key) <= 400),
  started_at    timestamptz not null default now(),
  finished_at   timestamptz,
  error_code    text not null default '' check (char_length(error_code) <= 80),
  error_note    text not null default '' check (char_length(error_note) <= 500),
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now()
);

create index cut_generation_project_idx on public.cut_generation (project_id);
create index cut_generation_owner_idx on public.cut_generation (owner_id);

create trigger cut_generation_touch_updated_at
  before update on public.cut_generation
  for each row execute function private.touch_updated_at();

alter table public.cut_generation enable row level security;

create policy "cut_generation_select_own" on public.cut_generation
  for select to authenticated
  using ((select auth.uid()) = owner_id);

create policy "cut_generation_insert_own" on public.cut_generation
  for insert to authenticated
  with check (
    (select auth.uid()) = owner_id
    and exists (
      select 1 from public.cuts c
      where c.id = cut_id
        and c.project_id = project_id
        and c.owner_id = (select auth.uid())
    )
  );

create policy "cut_generation_update_own" on public.cut_generation
  for update to authenticated
  using ((select auth.uid()) = owner_id)
  with check (
    (select auth.uid()) = owner_id
    and exists (
      select 1 from public.cuts c
      where c.id = cut_id
        and c.project_id = project_id
        and c.owner_id = (select auth.uid())
    )
  );

-- Owner-only: no anon grant, no anon policy.
grant select on public.cut_generation to authenticated;
grant insert (cut_id, project_id, provider, model_id, job_id, output_sha256,
              storage_key, started_at, finished_at, error_code, error_note)
  on public.cut_generation to authenticated;
grant update (provider, model_id, job_id, output_sha256, storage_key,
              finished_at, error_code, error_note)
  on public.cut_generation to authenticated;

-- ---------------------------------------------------------------------------
-- 3. Event types for a finished or failed run
-- ---------------------------------------------------------------------------

alter table public.proof_events drop constraint proof_events_event_type_check;
alter table public.proof_events
  add constraint proof_events_event_type_check
  check (event_type in (
    'project.created',
    'proof.published',
    'proof.unpublished',
    'cut.created',
    'cut.updated',
    'cut.deleted',
    'generation.started',
    'generation.completed',
    'generation.failed',
    'cut.review_ready',
    'cut.approved',
    'cut.defect_flagged',
    'media.attached',
    'review.submitted'
  ));

-- ---------------------------------------------------------------------------
-- 4. Chain: attach the file and close the run in one update
-- ---------------------------------------------------------------------------

create or replace function private.log_cut_event()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  ev text;
  p jsonb;
  media_changed boolean;
  media_payload jsonb;
begin
  if tg_op = 'UPDATE' then
    media_changed := new.media_sha256 is distinct from old.media_sha256;
  end if;

  if tg_op = 'DELETE' then
    if not exists (select 1 from public.projects pr where pr.id = old.project_id) then
      return old;
    end if;
    p := jsonb_build_object(
      'cut_no', old.cut_no,
      'status', old.status,
      'credit_cost', old.credit_cost,
      'billed_credits', old.billed_credits,
      'fingerprint', old.fingerprint
    );
    if old.media_sha256 is not null then
      p := p || jsonb_build_object('media_sha256', old.media_sha256);
    end if;
    insert into public.proof_events (project_id, owner_id, cut_id, event_type, payload)
    values (old.project_id, old.owner_id, null, 'cut.deleted', p);
    return old;
  end if;

  if tg_op = 'INSERT' then
    p := jsonb_build_object(
      'cut_no', new.cut_no,
      'model', new.model,
      'resolution', new.resolution,
      'duration_sec', new.duration_sec,
      'credit_cost', new.credit_cost,
      'billed_credits', new.billed_credits,
      'status', new.status,
      'prompt_hash', new.prompt_hash,
      'fingerprint', new.fingerprint
    );
    if new.generation_provider <> '' then
      p := p || jsonb_build_object('generation_provider', new.generation_provider);
    end if;
    if new.media_sha256 is not null then
      p := p || jsonb_build_object(
        'media_sha256', new.media_sha256,
        'media_filename', new.media_filename,
        'media_size_bytes', new.media_size_bytes,
        'media_mime_type', new.media_mime_type
      );
    end if;
    insert into public.proof_events (project_id, owner_id, cut_id, event_type, payload)
    values (new.project_id, new.owner_id, new.id, 'cut.created', p);
    return new;
  end if;

  -- UPDATE ------------------------------------------------------------------
  p := jsonb_build_object(
    'cut_no', new.cut_no,
    'model', new.model,
    'resolution', new.resolution,
    'duration_sec', new.duration_sec,
    'credit_cost', new.credit_cost,
    'billed_credits', new.billed_credits,
    'status', new.status,
    'previous_status', old.status,
    'attempt_count', new.attempt_count,
    'prompt_hash', new.prompt_hash,
    'fingerprint', new.fingerprint
  );
  if new.generation_provider <> '' then
    p := p || jsonb_build_object('generation_provider', new.generation_provider);
  end if;
  if new.defect_note <> '' then
    p := p || jsonb_build_object('defect_note', new.defect_note);
  end if;
  if new.include_in_proof is distinct from old.include_in_proof then
    p := p || jsonb_build_object('include_in_proof', new.include_in_proof);
  end if;

  media_payload := null;
  if new.media_sha256 is not null then
    media_payload := jsonb_build_object(
      'media_sha256', new.media_sha256,
      'media_filename', new.media_filename,
      'media_size_bytes', new.media_size_bytes,
      'media_mime_type', new.media_mime_type
    );
    p := p || media_payload;
  end if;

  -- Attaching (or replacing) the delivered file is its own event, even when the
  -- same statement also moves the cut to review.
  if media_changed and new.media_sha256 is not null then
    insert into public.proof_events (project_id, owner_id, cut_id, event_type, payload)
    values (new.project_id, new.owner_id, new.id, 'media.attached', media_payload || p);
  end if;

  if new.status is distinct from old.status then
    ev := case new.status
      when 'generating' then 'generation.started'
      when 'review' then
        case
          when old.status = 'generating' and new.generation_provider <> ''
            then 'generation.completed'
          else 'cut.review_ready'
        end
      when 'defect' then
        case
          when old.status = 'generating'
           and new.generation_provider <> ''
           and new.media_sha256 is null
            then 'generation.failed'
          else 'cut.defect_flagged'
        end
      when 'approved' then 'cut.approved'
      else 'cut.updated'
    end;

    insert into public.proof_events (project_id, owner_id, cut_id, event_type, payload)
    values (new.project_id, new.owner_id, new.id, ev, p);
  elsif not (media_changed and new.media_sha256 is not null) then
    insert into public.proof_events (project_id, owner_id, cut_id, event_type, payload)
    values (new.project_id, new.owner_id, new.id, 'cut.updated', p);
  end if;

  return new;
end;
$$;

revoke all on function private.log_cut_event() from public;
grant execute on function private.log_cut_event() to authenticated;
