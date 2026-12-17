-- CutProof: AI production ledger, credit guard, and tamper-evident proof page.
--
-- Security model in one paragraph:
--   * Private working data (full prompts, budgets, internal notes) lives in
--     *_private tables with owner-only RLS and no anon grant.
--   * Public proof data lives in projects / cuts / proof_events with a public
--     SELECT policy gated by projects.is_public and a non-null public_slug.
--   * proof_events is append-only: clients have SELECT only. Database triggers
--     append events and compute an SHA-256 hash chain in a private schema.
--   * Cut status changes are validated in the database, and moving to
--     'generating' must commit exactly one attempt's credit cost.

create schema if not exists private;

-- ---------------------------------------------------------------------------
-- Tables
-- ---------------------------------------------------------------------------

-- projects holds only the columns that are safe to show on a public proof page.
create table public.projects (
  id            bigint generated always as identity primary key,
  owner_id      text not null default auth.uid()
                references auth."user"(id) on delete cascade,
  title         text not null check (char_length(trim(title)) between 1 and 120),
  client_name   text not null default '' check (char_length(client_name) <= 120),
  kind          text not null default 'short-drama'
                check (kind in ('short-drama', 'webtoon', 'ad', 'other')),
  aspect_ratio  text not null default '9:16'
                check (aspect_ratio in ('9:16', '16:9', '1:1', '4:5')),
  is_public     boolean not null default false,
  public_slug   text unique,
  proof_summary text not null default '' check (char_length(proof_summary) <= 500),
  published_at  timestamptz,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  constraint projects_public_slug_format check (
    public_slug is null
    or (public_slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$' and char_length(public_slug) between 3 and 80)
  )
);

create index projects_owner_idx on public.projects (owner_id);

-- project_private holds budget and scheduling details kept out of the public API.
create table public.project_private (
  project_id       bigint primary key references public.projects(id) on delete cascade,
  owner_id         text not null default auth.uid()
                   references auth."user"(id) on delete cascade,
  budget_credits   integer not null default 240 check (budget_credits between 0 and 1000000),
  credit_usd_cents integer not null default 660 check (credit_usd_cents between 0 and 100000),
  due_date         date,
  notes            text not null default '' check (char_length(notes) <= 2000),
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now()
);

create index project_private_owner_idx on public.project_private (owner_id);

-- cuts holds the public-safe storyboard record. Full prompts stay in cut_private.
create table public.cuts (
  id              bigint generated always as identity primary key,
  project_id      bigint not null references public.projects(id) on delete cascade,
  owner_id        text not null default auth.uid()
                  references auth."user"(id) on delete cascade,
  cut_no          integer not null check (cut_no between 1 and 9999),
  title           text not null check (char_length(trim(title)) between 1 and 120),
  model           text not null
                  check (model in ('seedance-2.5-flash', 'runway-gen4-turbo', 'veo-3-fast', 'kling-2.1-pro', 'manual')),
  resolution      text not null check (resolution in ('480p', '720p', '1080p')),
  duration_sec    integer not null check (duration_sec between 3 and 60),
  credit_cost     integer not null check (credit_cost between 0 and 100000),
  billed_credits  integer not null default 0 check (billed_credits between 0 and 100000),
  attempt_count   integer not null default 0 check (attempt_count between 0 and 1000),
  status          text not null default 'draft'
                  check (status in ('draft', 'generating', 'review', 'approved', 'defect')),
  prompt_excerpt  text not null default '' check (char_length(prompt_excerpt) <= 200),
  prompt_hash     text not null check (prompt_hash ~ '^[0-9a-f]{64}$'),
  fingerprint     text not null check (fingerprint ~ '^[0-9a-f]{64}$'),
  include_in_proof boolean not null default true,
  defect_note     text not null default '' check (char_length(defect_note) <= 500),
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),
  unique (project_id, cut_no)
);

create index cuts_project_idx on public.cuts (project_id);
create index cuts_owner_idx on public.cuts (owner_id);
create index cuts_fingerprint_idx on public.cuts (project_id, fingerprint);

-- cut_private holds the full prompt, seed, reference labels, and notes.
create table public.cut_private (
  cut_id          bigint primary key references public.cuts(id) on delete cascade,
  project_id      bigint not null references public.projects(id) on delete cascade,
  owner_id        text not null default auth.uid()
                  references auth."user"(id) on delete cascade,
  prompt          text not null check (char_length(trim(prompt)) between 1 and 4000),
  negative_prompt text not null default '' check (char_length(negative_prompt) <= 2000),
  seed_label      text not null default '' check (char_length(seed_label) <= 80),
  ref_label       text not null default '' check (char_length(ref_label) <= 160),
  notes           text not null default '' check (char_length(notes) <= 2000),
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now()
);

create index cut_private_project_idx on public.cut_private (project_id);
create index cut_private_owner_idx on public.cut_private (owner_id);

-- proof_events is an append-only hash chain. Clients may only SELECT.
create table public.proof_events (
  id           bigint generated always as identity primary key,
  project_id   bigint not null references public.projects(id) on delete cascade,
  owner_id     text not null default auth.uid()
               references auth."user"(id) on delete cascade,
  cut_id       bigint references public.cuts(id) on delete set null,
  event_type   text not null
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
                 'cut.defect_flagged'
               )),
  payload      jsonb not null default '{}'::jsonb,
  prev_hash    text not null,
  event_hash   text not null,
  digest_input text not null,
  created_at   timestamptz not null default now()
);

create index proof_events_project_idx on public.proof_events (project_id, id);
create index proof_events_owner_idx on public.proof_events (owner_id);
create index proof_events_cut_idx on public.proof_events (cut_id);

-- ---------------------------------------------------------------------------
-- Private trigger functions (never served by /rest/rpc)
-- ---------------------------------------------------------------------------

create function private.touch_updated_at()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

-- Validates the cut state machine and the credit commitment on generation.
create function private.guard_cut_transition()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.status is distinct from old.status then
    if new.status = 'generating' then
      if old.status not in ('draft', 'defect') then
        raise exception 'invalid_status_transition: % -> generating', old.status
          using errcode = 'P0001';
      end if;
      if new.billed_credits <> old.billed_credits + new.credit_cost then
        raise exception 'generation_must_commit_exactly_one_credit_cost'
          using errcode = 'P0001';
      end if;
      if new.attempt_count <> old.attempt_count + 1 then
        raise exception 'generation_must_increment_attempt_count_by_one'
          using errcode = 'P0001';
      end if;
    elsif new.status = 'review' and old.status = 'generating' then
      null;
    elsif new.status = 'approved' and old.status = 'review' then
      null;
    elsif new.status = 'defect' and old.status in ('generating', 'review') then
      null;
    else
      raise exception 'invalid_status_transition: % -> %', old.status, new.status
        using errcode = 'P0001';
    end if;
  else
    if new.billed_credits is distinct from old.billed_credits
       or new.attempt_count is distinct from old.attempt_count then
      raise exception 'billing_fields_locked_without_status_transition'
        using errcode = 'P0001';
    end if;
  end if;
  return new;
end;
$$;

-- Computes prev_hash, digest_input and event_hash for every appended event.
-- Advisory xact lock serializes appends per project.
create function private.proof_event_chain()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  last_hash text;
begin
  perform pg_advisory_xact_lock(
    hashtextextended('cutproof:proof_events:' || new.project_id::text, 0)
  );

  select e.event_hash
    into last_hash
    from public.proof_events e
   where e.project_id = new.project_id
   order by e.id desc
   limit 1;

  new.created_at := clock_timestamp();
  new.prev_hash := coalesce(last_hash, repeat('0', 64));
  new.digest_input :=
    new.prev_hash || '|' ||
    new.project_id::text || '|' ||
    new.event_type || '|' ||
    coalesce(new.cut_id::text, '-') || '|' ||
    new.payload::text || '|' ||
    to_char(new.created_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"');
  new.event_hash := encode(sha256(convert_to(new.digest_input, 'UTF8')), 'hex');
  return new;
end;
$$;

-- Appends proof events when a project is created, published, or unpublished.
create function private.log_project_event()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if tg_op = 'INSERT' then
    insert into public.proof_events (project_id, owner_id, cut_id, event_type, payload)
    values (
      new.id,
      new.owner_id,
      null,
      'project.created',
      jsonb_build_object(
        'title', new.title,
        'kind', new.kind,
        'aspect_ratio', new.aspect_ratio
      )
    );
  elsif tg_op = 'UPDATE' then
    if old.is_public is distinct from new.is_public
       or old.public_slug is distinct from new.public_slug then
      if new.is_public then
        insert into public.proof_events (project_id, owner_id, cut_id, event_type, payload)
        values (
          new.id,
          new.owner_id,
          null,
          'proof.published',
          jsonb_build_object('public_slug', new.public_slug, 'proof_summary', new.proof_summary)
        );
      else
        insert into public.proof_events (project_id, owner_id, cut_id, event_type, payload)
        values (
          new.id,
          new.owner_id,
          null,
          'proof.unpublished',
          jsonb_build_object('public_slug', old.public_slug)
        );
      end if;
    end if;
  end if;
  return new;
end;
$$;

-- Appends proof events when a cut is created, changed, or deleted.
-- Skips writes caused by a parent project cascade delete.
create function private.log_cut_event()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  ev text;
  p jsonb;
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
    insert into public.proof_events (project_id, owner_id, cut_id, event_type, payload)
    values (new.project_id, new.owner_id, new.id, 'cut.created', p);
    return new;
  end if;

  -- UPDATE
  if new.status is distinct from old.status then
    ev := case new.status
      when 'generating' then 'generation.started'
      when 'review' then 'cut.review_ready'
      when 'approved' then 'cut.approved'
      when 'defect' then 'cut.defect_flagged'
      else 'cut.updated'
    end;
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

-- ---------------------------------------------------------------------------
-- Triggers
-- ---------------------------------------------------------------------------

create trigger projects_touch_updated_at
  before update on public.projects
  for each row execute function private.touch_updated_at();

create trigger projects_log_event
  after insert or update on public.projects
  for each row execute function private.log_project_event();

create trigger project_private_touch_updated_at
  before update on public.project_private
  for each row execute function private.touch_updated_at();

create trigger cuts_guard_transition
  before update on public.cuts
  for each row execute function private.guard_cut_transition();

create trigger cuts_touch_updated_at
  before update on public.cuts
  for each row execute function private.touch_updated_at();

create trigger cuts_log_event
  after insert or update or delete on public.cuts
  for each row execute function private.log_cut_event();

create trigger cut_private_touch_updated_at
  before update on public.cut_private
  for each row execute function private.touch_updated_at();

create trigger proof_events_compute_chain
  before insert on public.proof_events
  for each row execute function private.proof_event_chain();

-- Trigger functions in the private schema are reachable only by the trigger
-- machinery. They are not exposed by the public Data API.
revoke all on schema private from public;
grant usage on schema private to authenticated;
revoke all on function private.touch_updated_at() from public;
revoke all on function private.guard_cut_transition() from public;
revoke all on function private.proof_event_chain() from public;
revoke all on function private.log_project_event() from public;
revoke all on function private.log_cut_event() from public;
grant execute on function private.touch_updated_at() to authenticated;
grant execute on function private.guard_cut_transition() to authenticated;
grant execute on function private.proof_event_chain() to authenticated;
grant execute on function private.log_project_event() to authenticated;
grant execute on function private.log_cut_event() to authenticated;

-- ---------------------------------------------------------------------------
-- Row-level security
-- ---------------------------------------------------------------------------

alter table public.projects enable row level security;
alter table public.project_private enable row level security;
alter table public.cuts enable row level security;
alter table public.cut_private enable row level security;
alter table public.proof_events enable row level security;

-- projects: owner sees everything they own; visitors see only public projects.
create policy "projects_select_own" on public.projects
  for select to authenticated
  using ((select auth.uid()) = owner_id);

create policy "projects_select_public" on public.projects
  for select to anon, authenticated
  using (is_public and public_slug is not null);

create policy "projects_insert_own" on public.projects
  for insert to authenticated
  with check ((select auth.uid()) = owner_id);

create policy "projects_update_own" on public.projects
  for update to authenticated
  using ((select auth.uid()) = owner_id)
  with check ((select auth.uid()) = owner_id);

create policy "projects_delete_own" on public.projects
  for delete to authenticated
  using ((select auth.uid()) = owner_id);

-- project_private: owner only.
create policy "project_private_select_own" on public.project_private
  for select to authenticated
  using ((select auth.uid()) = owner_id);

create policy "project_private_insert_own" on public.project_private
  for insert to authenticated
  with check (
    (select auth.uid()) = owner_id
    and exists (
      select 1 from public.projects p
      where p.id = project_id and p.owner_id = (select auth.uid())
    )
  );

create policy "project_private_update_own" on public.project_private
  for update to authenticated
  using ((select auth.uid()) = owner_id)
  with check (
    (select auth.uid()) = owner_id
    and exists (
      select 1 from public.projects p
      where p.id = project_id and p.owner_id = (select auth.uid())
    )
  );

create policy "project_private_delete_own" on public.project_private
  for delete to authenticated
  using ((select auth.uid()) = owner_id);

-- cuts: owner sees all their cuts; visitors see included cuts of public projects.
create policy "cuts_select_own" on public.cuts
  for select to authenticated
  using ((select auth.uid()) = owner_id);

create policy "cuts_select_public" on public.cuts
  for select to anon, authenticated
  using (
    include_in_proof
    and exists (
      select 1 from public.projects p
      where p.id = cuts.project_id
        and p.is_public
        and p.public_slug is not null
    )
  );

create policy "cuts_insert_own" on public.cuts
  for insert to authenticated
  with check (
    (select auth.uid()) = owner_id
    and exists (
      select 1 from public.projects p
      where p.id = project_id and p.owner_id = (select auth.uid())
    )
  );

create policy "cuts_update_own" on public.cuts
  for update to authenticated
  using ((select auth.uid()) = owner_id)
  with check (
    (select auth.uid()) = owner_id
    and exists (
      select 1 from public.projects p
      where p.id = project_id and p.owner_id = (select auth.uid())
    )
  );

create policy "cuts_delete_own" on public.cuts
  for delete to authenticated
  using ((select auth.uid()) = owner_id);

-- cut_private: owner only; no anon grant.
create policy "cut_private_select_own" on public.cut_private
  for select to authenticated
  using ((select auth.uid()) = owner_id);

create policy "cut_private_insert_own" on public.cut_private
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

create policy "cut_private_update_own" on public.cut_private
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

create policy "cut_private_delete_own" on public.cut_private
  for delete to authenticated
  using ((select auth.uid()) = owner_id);

-- proof_events: owner sees own events; visitors see events of public projects.
-- There are intentionally no INSERT/UPDATE/DELETE policies or grants.
create policy "proof_events_select_own" on public.proof_events
  for select to authenticated
  using ((select auth.uid()) = owner_id);

create policy "proof_events_select_public" on public.proof_events
  for select to anon, authenticated
  using (
    exists (
      select 1 from public.projects p
      where p.id = proof_events.project_id
        and p.is_public
        and p.public_slug is not null
    )
  );

-- ---------------------------------------------------------------------------
-- Grants
-- ---------------------------------------------------------------------------

-- Public-safe tables: readable by visitors, writable only by owners (RLS).
grant select on public.projects to anon, authenticated;
grant insert (title, client_name, kind, aspect_ratio, proof_summary) on public.projects to authenticated;
grant update (title, client_name, kind, aspect_ratio, proof_summary, is_public, public_slug, published_at)
  on public.projects to authenticated;
grant delete on public.projects to authenticated;

-- Private tables: authenticated only; RLS limits rows to the owner.
grant select, delete on public.project_private to authenticated;
grant insert (project_id, budget_credits, credit_usd_cents, due_date, notes)
  on public.project_private to authenticated;
grant update (budget_credits, credit_usd_cents, due_date, notes)
  on public.project_private to authenticated;

grant select on public.cuts to anon, authenticated;
grant insert (project_id, cut_no, title, model, resolution, duration_sec, credit_cost,
              prompt_excerpt, prompt_hash, fingerprint, include_in_proof, defect_note)
  on public.cuts to authenticated;
grant update (cut_no, title, model, resolution, duration_sec, credit_cost, status,
              billed_credits, attempt_count, prompt_excerpt, prompt_hash, fingerprint,
              include_in_proof, defect_note)
  on public.cuts to authenticated;
grant delete on public.cuts to authenticated;

grant select, delete on public.cut_private to authenticated;
grant insert (cut_id, project_id, prompt, negative_prompt, seed_label, ref_label, notes)
  on public.cut_private to authenticated;
grant update (prompt, negative_prompt, seed_label, ref_label, notes)
  on public.cut_private to authenticated;

-- Append-only hash chain: clients only read; triggers append.
grant select on public.proof_events to anon, authenticated;
