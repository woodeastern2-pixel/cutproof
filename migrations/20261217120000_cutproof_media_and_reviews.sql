-- CutProof upgrade: delivered-media provenance and client sign-off.
--
-- Adds to the original schema:
--   1. Real media fingerprints on cuts (SHA-256 of the delivered file, file
--      metadata, storage key, bounded thumbnail) published on the proof page
--      and carried in the hash chain as a `media.attached` event.
--   2. A `cut_reviews` table for client / contest sign-off. Reviews are
--      append-only and — uniquely in this schema — may be inserted by a signed
--      out visitor, but only against a published public project. The project
--      owner is resolved by trigger, never supplied by the client.
--   3. New model ids for the multi-model rate card.
--
-- Nothing here relaxes the existing boundary: private prompts and budgets stay
-- in owner-only tables with no anon grant, and proof_events still cannot be
-- written by any client role.

-- ---------------------------------------------------------------------------
-- 1. Media provenance columns on the public-safe cuts table
-- ---------------------------------------------------------------------------

alter table public.cuts
  add column media_sha256       text,
  add column media_filename     text not null default '' check (char_length(media_filename) <= 180),
  add column media_size_bytes   bigint not null default 0 check (media_size_bytes between 0 and 5368709120),
  add column media_mime_type    text not null default ''
                                check (media_mime_type in ('', 'image/png', 'image/jpeg', 'image/webp', 'video/mp4')),
  add column media_storage_key  text not null default '' check (char_length(media_storage_key) <= 400),
  add column media_preview      text not null default '' check (char_length(media_preview) <= 60000);

alter table public.cuts
  add constraint cuts_media_sha256_format
  check (media_sha256 is null or media_sha256 ~ '^[0-9a-f]{64}$');

-- A hex digest without a filename would be unusable on a proof page.
alter table public.cuts
  add constraint cuts_media_pairing
  check (media_sha256 is null or char_length(media_filename) > 0);

create index cuts_media_sha_idx on public.cuts (media_sha256) where media_sha256 is not null;

-- New rate-card models (older ids stay valid for existing rows).
alter table public.cuts drop constraint cuts_model_check;
alter table public.cuts
  add constraint cuts_model_check
  check (model in (
    'seedance-2.5-flash',
    'seedance-2.0-mini',
    'kling-1.6',
    'kling-2.1-pro',
    'runway-gen4-turbo',
    'nano-banana',
    'veo-3-fast',
    'manual'
  ));

-- Column-level write grants for the new public-safe media columns.
grant insert (media_sha256, media_filename, media_size_bytes, media_mime_type,
              media_storage_key, media_preview)
  on public.cuts to authenticated;
grant update (media_sha256, media_filename, media_size_bytes, media_mime_type,
              media_storage_key, media_preview)
  on public.cuts to authenticated;

-- ---------------------------------------------------------------------------
-- 2. Event types for media and client review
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
    'cut.review_ready',
    'cut.approved',
    'cut.defect_flagged',
    'media.attached',
    'review.submitted'
  ));

-- ---------------------------------------------------------------------------
-- 3. Chain payloads now carry the media digest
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
begin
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

  -- UPDATE
  media_changed := new.media_sha256 is distinct from old.media_sha256;

  if new.status is distinct from old.status then
    ev := case new.status
      when 'generating' then 'generation.started'
      when 'review' then 'cut.review_ready'
      when 'approved' then 'cut.approved'
      when 'defect' then 'cut.defect_flagged'
      else 'cut.updated'
    end;
  elsif media_changed and new.media_sha256 is not null then
    ev := 'media.attached';
  else
    ev := 'cut.updated';
  end if;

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
  if new.media_sha256 is not null then
    p := p || jsonb_build_object(
      'media_sha256', new.media_sha256,
      'media_filename', new.media_filename,
      'media_size_bytes', new.media_size_bytes,
      'media_mime_type', new.media_mime_type
    );
  end if;
  if new.defect_note <> '' then
    p := p || jsonb_build_object('defect_note', new.defect_note);
  end if;
  if new.include_in_proof is distinct from old.include_in_proof then
    p := p || jsonb_build_object('include_in_proof', new.include_in_proof);
  end if;

  insert into public.proof_events (project_id, owner_id, cut_id, event_type, payload)
  values (new.project_id, new.owner_id, new.id, ev, p);
  return new;
end;
$$;

revoke all on function private.log_cut_event() from public;
grant execute on function private.log_cut_event() to authenticated;

-- ---------------------------------------------------------------------------
-- 4. Client review & sign-off
-- ---------------------------------------------------------------------------

create table public.cut_reviews (
  id            bigint generated always as identity primary key,
  project_id    bigint not null references public.projects(id) on delete cascade,
  cut_id        bigint references public.cuts(id) on delete set null,
  -- Always the studio owner (resolved by trigger), never the reviewer.
  owner_id      text not null default auth.uid()
                references auth."user"(id) on delete cascade,
  reviewer_name text not null check (char_length(trim(reviewer_name)) between 1 and 80),
  reviewer_org  text not null default '' check (char_length(reviewer_org) <= 120),
  status        text not null check (status in ('approved', 'revision_requested')),
  comment       text not null default '' check (char_length(comment) <= 1000),
  created_at    timestamptz not null default now()
);

create index cut_reviews_project_idx on public.cut_reviews (project_id, id);
create index cut_reviews_cut_idx on public.cut_reviews (cut_id);
create index cut_reviews_owner_idx on public.cut_reviews (owner_id);

-- The owner of a review is the project owner. A visitor supplies only
-- project_id/cut_id/reviewer/decision/comment.
create function private.set_review_owner()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  select p.owner_id into new.owner_id
    from public.projects p
   where p.id = new.project_id;

  if new.owner_id is null then
    raise exception 'review_project_not_found' using errcode = 'P0001';
  end if;

  if new.cut_id is not null then
    if not exists (
      select 1 from public.cuts c
       where c.id = new.cut_id and c.project_id = new.project_id
    ) then
      raise exception 'review_cut_project_mismatch' using errcode = 'P0001';
    end if;
  end if;

  new.reviewer_name := trim(new.reviewer_name);
  new.created_at := clock_timestamp();
  return new;
end;
$$;

-- Sign-offs join the same append-only hash chain as every other production
-- event, so a client cannot quietly rewrite a decision after delivery.
create function private.log_review_event()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_cut_no integer;
  p jsonb;
begin
  if new.cut_id is not null then
    select c.cut_no into v_cut_no from public.cuts c where c.id = new.cut_id;
  end if;

  p := jsonb_build_object(
    'reviewer_name', new.reviewer_name,
    'reviewer_org', new.reviewer_org,
    'status', new.status
  );
  if v_cut_no is not null then
    p := p || jsonb_build_object('cut_no', v_cut_no);
  end if;
  if new.comment <> '' then
    p := p || jsonb_build_object('comment', new.comment);
  end if;

  insert into public.proof_events (project_id, owner_id, cut_id, event_type, payload)
  values (new.project_id, new.owner_id, new.cut_id, 'review.submitted', p);
  return new;
end;
$$;

create trigger cut_reviews_set_owner
  before insert on public.cut_reviews
  for each row execute function private.set_review_owner();

create trigger cut_reviews_log_event
  after insert on public.cut_reviews
  for each row execute function private.log_review_event();

revoke all on function private.set_review_owner() from public;
revoke all on function private.log_review_event() from public;
-- Visitor sign-off fires these triggers as anon, so both roles need EXECUTE.
grant execute on function private.set_review_owner() to anon, authenticated;
grant execute on function private.log_review_event() to anon, authenticated;

alter table public.cut_reviews enable row level security;

-- Owner sees every review on their own projects.
create policy "cut_reviews_select_own" on public.cut_reviews
  for select to authenticated
  using ((select auth.uid()) = owner_id);

-- Visitors see the sign-off history of a published proof page.
create policy "cut_reviews_select_public" on public.cut_reviews
  for select to anon, authenticated
  using (
    exists (
      select 1 from public.projects p
      where p.id = cut_reviews.project_id
        and p.is_public
        and p.public_slug is not null
    )
  );

-- The only anonymous write in CutProof: a sign-off on a published project.
create policy "cut_reviews_insert_public" on public.cut_reviews
  for insert to anon, authenticated
  with check (
    exists (
      select 1 from public.projects p
      where p.id = cut_reviews.project_id
        and p.is_public
        and p.public_slug is not null
    )
  );

-- No update or delete policy and no grant: reviews are append-only.

grant select on public.cut_reviews to anon, authenticated;
grant insert (project_id, cut_id, reviewer_name, reviewer_org, status, comment)
  on public.cut_reviews to anon, authenticated;
