import { getAmplifyClient, getPublicAmplifyClient } from './backend'
import type { TablesUpdate } from './db.types'
import {
  canTransition,
  countDuplicateRisks,
  findDuplicateHits,
  nextCutNo,
  statusCounts,
  sumBilled,
} from './domain'
import { randomSuffix, slugify } from './format'
import { computeFingerprint, computePromptHash, promptExcerpt } from './hash'
import { estimateCost } from './pricing'
import { SAMPLE_PROJECTS } from './sample-data'
import {
  StudioError,
  type CreateProjectInput,
  type CutGeneration,
  type GenerationProviderId,
  type GenerationRunInput,
  type GenerationRunResult,
  type CutMediaInput,
  type Cut,
  type CutInput,
  type CutPatch,
  type CutPrivate,
  type CutStatus,
  type CutWithPrivate,
  type ClientReview,
  type Project,
  type ProjectDetail,
  type ProjectPatch,
  type ProjectPrivate,
  type ProjectPrivatePatch,
  type ProjectSummary,
  type ProofEvent,
  type PublicProof,
  type ReviewInput,
  type StudioApi,
  type StudioUser,
} from './types'

type PgError = {
  code?: string
  message?: string
  details?: string
  hint?: string
  status?: number
}

type PgResult<T> = {
  data: T | null
  error: PgError | null
}

function dataError(error: PgError | null, fallback: string): StudioError {
  if (!error) return new StudioError('UNKNOWN', fallback)
  if (error.code === '42501') {
    return new StudioError(
      'AUTH',
      'This request was blocked by the database permissions. Sign in again or refresh the page.',
    )
  }
  if (error.code === 'PGRST116') {
    return new StudioError('NOT_FOUND', 'That item no longer exists. Refresh and try again.')
  }
  if (error.code === 'WRITE_CONFLICT' || error.code === '23505' || error.code === '23514') {
    return new StudioError('CONFLICT', error.message || 'The change conflicted with existing data.')
  }
  if (error.code === 'P0001' && error.message?.includes('invalid_status_transition')) {
    return new StudioError('INVALID_STATE', 'That status change is not allowed for this cut.')
  }
  return new StudioError('UNKNOWN', error.message || fallback)
}

function check<T>(result: PgResult<T>, fallback: string): T {
  if (result.error) throw dataError(result.error, fallback)
  return result.data as T
}

function authError(error: unknown, fallback: string): StudioError {
  const err = error as PgError & { name?: string }
  if (!err) return new StudioError('AUTH', fallback)
  const code = err.code ?? ''
  if (err.status === 0) {
    return new StudioError(
      'AUTH',
      'Cannot reach the Amplify backend. Check your connection and try again.',
    )
  }
  const messages: Record<string, string> = {
    INVALID_EMAIL_OR_PASSWORD: 'Email or password is incorrect.',
    USER_ALREADY_EXISTS_USE_ANOTHER_EMAIL: 'That email already has an account. Try signing in instead.',
    PASSWORD_TOO_SHORT: 'Password must be at least 8 characters.',
    INVALID_EMAIL: 'Enter a valid email address.',
    EMAIL_NOT_VERIFIED: 'Verify your email before signing in.',
    INVALID_ORIGIN: 'This site is not trusted by the backend yet. Add its origin in amplify.jsonc.',
  }
  return new StudioError('AUTH', messages[code] ?? err.message ?? fallback)
}

function toUser(user: { id: string; email?: string | null; name?: string | null }): StudioUser {
  return {
    id: user.id,
    email: user.email ?? '',
    name: user.name || user.email?.split('@')[0] || 'Studio member',
  }
}

function emptyPrivate(projectId: number): ProjectPrivate {
  return {
    project_id: projectId,
    budget_credits: 240,
    credit_usd_cents: 660,
    due_date: null,
    notes: '',
  }
}

function emptyCutPrivate(cut: Cut): CutPrivate {
  return {
    cut_id: cut.id,
    project_id: cut.project_id,
    prompt: '',
    negative_prompt: '',
    seed_label: '',
    ref_label: '',
    notes: '',
  }
}

function mergeCuts(cuts: Cut[], privates: CutPrivate[]): CutWithPrivate[] {
  const privateByCut = new Map(privates.map((row) => [row.cut_id, row]))
  return cuts.map((cut) => ({
    ...cut,
    private: privateByCut.get(cut.id) ?? emptyCutPrivate(cut),
  }))
}

async function currentUser(): Promise<StudioUser> {
  const user = await amplifyApi.getSession()
  if (!user) throw new StudioError('AUTH', 'Sign in to continue.')
  return user
}

async function fetchOwnedProject(projectId: number, userId: string): Promise<Project> {
  const client = getAmplifyClient()
  const result = await client
    .from('projects')
    .select('*')
    .eq('id', projectId)
    .eq('owner_id', userId)
    .maybeSingle()
  if (result.error) throw dataError(result.error, 'Could not load the project.')
  if (!result.data) throw new StudioError('NOT_FOUND', 'Project not found.')
  return result.data as Project
}

async function fetchProjectCuts(projectId: number, userId: string): Promise<Cut[]> {
  const client = getAmplifyClient()
  const result = await client
    .from('cuts')
    .select('*')
    .eq('project_id', projectId)
    .eq('owner_id', userId)
    .order('cut_no', { ascending: true })
  if (result.error) throw dataError(result.error, 'Could not load cuts.')
  return (result.data ?? []) as Cut[]
}

function summarize(project: Project, priv: ProjectPrivate, cuts: Cut[]): ProjectSummary {
  const counts = statusCounts(cuts)
  return {
    project,
    private: priv,
    totalCuts: cuts.length,
    billedCredits: sumBilled(cuts),
    approvedCuts: counts.approved,
    reviewCuts: counts.review,
    generatingCuts: counts.generating,
    defectCuts: counts.defect,
    draftCuts: counts.draft,
    duplicateRiskCount: countDuplicateRisks(cuts),
  }
}

export const amplifyApi: StudioApi = {
  mode: 'amplify',

  async getSession() {
    try {
      const { data, error } = await getAmplifyClient().auth.getSession()
      if (error) {
        const status = (error as { status?: number }).status
        if (status === 401 || status === 403) return null
        throw authError(error, 'Could not check your session.')
      }
      const user = data.session?.user
      return user ? toUser(user) : null
    } catch (error) {
      if (error instanceof StudioError) return null
      return null
    }
  },

  async signIn(email, password) {
    const { data, error } = await getAmplifyClient().auth.signIn.email({ email, password })
    if (error) throw authError(error, 'Sign-in failed.')
    if (!data.session?.user) throw new StudioError('AUTH', 'Sign-in did not return a session.')
    return toUser(data.session.user)
  },

  async signUp(email, password, name) {
    const { data, error } = await getAmplifyClient().auth.signUp.email({ email, password, name })
    if (error) throw authError(error, 'Could not create the account.')
    if (data.session?.user) return toUser(data.session.user)
    // Email verification is off by default in this project; if a backend turns
    // it on, attempt a normal sign-in so the user gets a clear message.
    return amplifyApi.signIn(email, password)
  },

  async signOut() {
    const { error } = await getAmplifyClient().auth.signOut()
    if (error) throw authError(error, 'Sign-out failed.')
  },

  async loadStudio() {
    const user = await currentUser()
    const client = getAmplifyClient()
    const [projectsRes, privRes, cutsRes] = await Promise.all([
      client
        .from('projects')
        .select('*')
        .eq('owner_id', user.id)
        .order('id', { ascending: true }),
      client.from('project_private').select('*'),
      client
        .from('cuts')
        .select('id, project_id, owner_id, cut_no, status, billed_credits, fingerprint')
        .eq('owner_id', user.id),
    ])
    if (projectsRes.error) throw dataError(projectsRes.error, 'Could not load projects.')
    if (privRes.error) throw dataError(privRes.error, 'Could not load project budgets.')
    if (cutsRes.error) throw dataError(cutsRes.error, 'Could not load cut summaries.')
    const privByProject = new Map(
      ((privRes.data ?? []) as ProjectPrivate[]).map((row) => [row.project_id, row]),
    )
    const cuts = (cutsRes.data ?? []) as unknown as Cut[]
    return ((projectsRes.data ?? []) as Project[]).map((project) => {
      const projectCuts = cuts.filter((cut) => cut.project_id === project.id)
      return summarize(project, privByProject.get(project.id) ?? emptyPrivate(project.id), projectCuts)
    })
  },

  async loadProject(projectId) {
    const user = await currentUser()
    const client = getAmplifyClient()
    const projectRes = await client
      .from('projects')
      .select('*')
      .eq('id', projectId)
      .eq('owner_id', user.id)
      .maybeSingle()
    if (projectRes.error) throw dataError(projectRes.error, 'Could not load the project.')
    if (!projectRes.data) return null
    const project = projectRes.data as Project

    const [privRes, cutsRes, cutPrivateRes, eventsRes] = await Promise.all([
      client.from('project_private').select('*').eq('project_id', projectId).maybeSingle(),
      client.from('cuts').select('*').eq('project_id', projectId).eq('owner_id', user.id).order('cut_no', { ascending: true }),
      client.from('cut_private').select('*').eq('project_id', projectId),
      client.from('proof_events').select('*').eq('project_id', projectId).order('id', { ascending: true }).limit(1000),
    ])
    if (privRes.error) throw dataError(privRes.error, 'Could not load the project budget.')
    if (cutsRes.error) throw dataError(cutsRes.error, 'Could not load cuts.')
    if (cutPrivateRes.error) throw dataError(cutPrivateRes.error, 'Could not load private cut details.')
    if (eventsRes.error) throw dataError(eventsRes.error, 'Could not load the proof chain.')

    const cuts = (cutsRes.data ?? []) as Cut[]
    const detail: ProjectDetail = {
      project,
      private: (privRes.data as ProjectPrivate | null) ?? emptyPrivate(projectId),
      cuts: mergeCuts(cuts, (cutPrivateRes.data ?? []) as CutPrivate[]),
      events: (eventsRes.data ?? []) as unknown as ProofEvent[],
    }
    return detail
  },

  async createProject(input: CreateProjectInput) {
    await currentUser()
    const client = getAmplifyClient()
    const insertRes = await client
      .from('projects')
      .insert({
        title: input.title,
        client_name: input.client_name,
        kind: input.kind,
        aspect_ratio: input.aspect_ratio,
        proof_summary: input.proof_summary,
      })
      .select('*')
      .single()
    const project = check(insertRes as PgResult<Project>, 'Could not create the project.') as Project

    const privRes = await client
      .from('project_private')
      .insert({
        project_id: project.id,
        budget_credits: input.budget_credits,
        credit_usd_cents: input.credit_usd_cents,
        due_date: input.due_date,
        notes: input.notes,
      })
      .select('*')
      .single()
    if (privRes.error) {
      await client.from('projects').delete().eq('id', project.id)
      throw dataError(privRes.error, 'Could not create the project budget.')
    }
    return project
  },

  async updateProject(projectId: number, patch: ProjectPatch) {
    const user = await currentUser()
    const client = getAmplifyClient()
    const clean: TablesUpdate<'projects'> = {}
    if (patch.title !== undefined) clean.title = patch.title
    if (patch.client_name !== undefined) clean.client_name = patch.client_name
    if (patch.kind !== undefined) clean.kind = patch.kind
    if (patch.aspect_ratio !== undefined) clean.aspect_ratio = patch.aspect_ratio
    if (patch.proof_summary !== undefined) clean.proof_summary = patch.proof_summary
    if (Object.keys(clean).length === 0) return fetchOwnedProject(projectId, user.id)
    const result = await client
      .from('projects')
      .update(clean)
      .eq('id', projectId)
      .select('*')
      .single()
    return check(result as PgResult<Project>, 'Could not update the project.') as Project
  },

  async updateProjectPrivate(projectId: number, patch: ProjectPrivatePatch) {
    await currentUser()
    const client = getAmplifyClient()
    const clean: TablesUpdate<'project_private'> = {}
    if (patch.budget_credits !== undefined) clean.budget_credits = patch.budget_credits
    if (patch.credit_usd_cents !== undefined) clean.credit_usd_cents = patch.credit_usd_cents
    if (patch.due_date !== undefined) clean.due_date = patch.due_date
    if (patch.notes !== undefined) clean.notes = patch.notes
    if (Object.keys(clean).length === 0) return
    const result = await client
      .from('project_private')
      .update(clean)
      .eq('project_id', projectId)
      .select('project_id')
    const rows = check(result as PgResult<{ project_id: number }[]>, 'Could not update the project budget.')
    if (!rows || rows.length === 0) throw new StudioError('NOT_FOUND', 'Project budget not found.')
  },

  async publishProject(projectId, isPublic, options) {
    const user = await currentUser()
    const client = getAmplifyClient()
    const project = await fetchOwnedProject(projectId, user.id)

    if (!isPublic) {
      const result = await client
        .from('projects')
        .update({ is_public: false, public_slug: null, published_at: null })
        .eq('id', projectId)
        .select('*')
        .single()
      return check(result as PgResult<Project>, 'Could not unpublish the proof page.') as Project
    }

    const base = slugify(options?.slug || project.title).slice(0, 56) || 'proof'
    let lastError: PgError | null = null
    for (let attempt = 0; attempt < 3; attempt += 1) {
      const slug = options?.slug && attempt === 0 ? slugify(options.slug) : `${base}-${randomSuffix(6)}`
      const update: TablesUpdate<'projects'> = {
        is_public: true,
        public_slug: slug,
        published_at: new Date().toISOString(),
      }
      if (options?.summary !== undefined) update.proof_summary = options.summary
      const result = await client
        .from('projects')
        .update(update)
        .eq('id', projectId)
        .select('*')
        .single()
      if (!result.error) return result.data as Project
      lastError = result.error as PgError
      if (lastError.code !== 'WRITE_CONFLICT' && lastError.code !== '23505') {
        throw dataError(lastError, 'Could not publish the proof page.')
      }
    }
    throw dataError(lastError, 'Could not find a unique proof URL. Try a different slug.')
  },

  async loadSampleStudio() {
    await currentUser()
    for (const sample of SAMPLE_PROJECTS) {
      const createdCuts: Cut[] = []
      const project = await amplifyApi.createProject({
        title: sample.title,
        client_name: sample.client_name,
        kind: sample.kind,
        aspect_ratio: sample.aspect_ratio,
        budget_credits: sample.budget_credits,
        credit_usd_cents: sample.credit_usd_cents,
        due_date: sample.due_date,
        proof_summary: sample.proof_summary,
        notes: sample.notes,
      })
      for (const spec of sample.cuts) {
        const cut = await amplifyApi.createCut(
          project.id,
          {
            title: spec.title,
            prompt: spec.prompt,
            negative_prompt: spec.negative_prompt,
            model: spec.model,
            resolution: spec.resolution,
            duration_sec: spec.duration_sec,
            seed_label: spec.seed_label,
            ref_label: spec.ref_label,
            notes: spec.notes,
            include_in_proof: spec.include_in_proof,
            media: spec.media ?? null,
          },
          { allowDuplicate: spec.allowDuplicate },
        )
        createdCuts.push(cut)
        if (spec.finalStatus !== 'draft') {
          await amplifyApi.startGeneration(cut.id, { provider: 'demo' })
          await amplifyApi.setCutStatus(cut.id, 'review')
          if (spec.finalStatus === 'approved') {
            await amplifyApi.setCutStatus(cut.id, 'approved')
          } else if (spec.finalStatus === 'defect') {
            await amplifyApi.setCutStatus(cut.id, 'defect', spec.defectNote)
          }
        }
      }
      if (sample.publish) {
        await amplifyApi.publishProject(project.id, true, {
          summary: sample.proof_summary,
          slug: `${sample.slug}-${randomSuffix(6)}`,
        })
        for (const review of sample.reviews ?? []) {
          await amplifyApi.submitReview({
            project_id: project.id,
            cut_id: createdCuts[review.cutIndex]?.id ?? null,
            reviewer_name: review.reviewer_name,
            reviewer_org: review.reviewer_org,
            status: review.status,
            comment: review.comment,
            slug: project.public_slug ?? undefined,
          })
        }
        return project
      }
    }
    return null
  },

  async createCut(projectId: number, input: CutInput, options) {
    const user = await currentUser()
    const client = getAmplifyClient()
    await fetchOwnedProject(projectId, user.id)
    const existing = await fetchProjectCuts(projectId, user.id)

    const promptHash = await computePromptHash(input.prompt)
    const fingerprint = await computeFingerprint({
      prompt: input.prompt,
      model: input.model,
      resolution: input.resolution,
      durationSec: input.duration_sec,
      seedLabel: input.seed_label,
      refLabel: input.ref_label,
    })
    const hits = findDuplicateHits(existing, fingerprint)
    if (hits.length > 0 && !options?.allowDuplicate) {
      const hit = hits[0]
      throw new StudioError(
        'DUPLICATE_BLOCKED',
        `Cut ${String(hit.cut_no).padStart(2, '0')} already spent ${hit.billed_credits} credits on this exact generation fingerprint. Change the prompt or seed, or save it as a draft without generating.`,
        { duplicateOf: hit },
      )
    }

    const cutNo = input.cut_no && input.cut_no > 0 ? input.cut_no : nextCutNo(existing)
    const cost = input.credit_cost ?? estimateCost({
      model: input.model,
      resolution: input.resolution,
      durationSec: input.duration_sec,
    })

    const insertRes = await client
      .from('cuts')
      .insert({
        project_id: projectId,
        cut_no: cutNo,
        title: input.title,
        model: input.model,
        resolution: input.resolution,
        duration_sec: input.duration_sec,
        credit_cost: cost,
        prompt_excerpt: promptExcerpt(input.prompt),
        prompt_hash: promptHash,
        fingerprint,
        include_in_proof: input.include_in_proof,
        ...(input.media
          ? {
              generation_provider: 'manual',
              media_sha256: input.media.sha256,
              media_filename: input.media.filename,
              media_size_bytes: input.media.size_bytes,
              media_mime_type: input.media.mime_type,
              media_storage_key: input.media.storage_key,
              media_preview: input.media.preview ?? '',
            }
          : {}),
      })
      .select('*')
      .single()
    const cut = check(insertRes as PgResult<Cut>, 'Could not create the cut.') as Cut

    const privRes = await client
      .from('cut_private')
      .insert({
        cut_id: cut.id,
        project_id: projectId,
        prompt: input.prompt,
        negative_prompt: input.negative_prompt,
        seed_label: input.seed_label,
        ref_label: input.ref_label,
        notes: input.notes,
      })
      .select('cut_id')
    if (privRes.error) {
      await client.from('cuts').delete().eq('id', cut.id)
      throw dataError(privRes.error, 'Could not save the private prompt.')
    }
    return cut
  },

  async updateCut(cutId: number, patch: CutPatch) {
    const user = await currentUser()
    const client = getAmplifyClient()
    const cutRes = await client
      .from('cuts')
      .select('*')
      .eq('id', cutId)
      .eq('owner_id', user.id)
      .maybeSingle()
    if (cutRes.error) throw dataError(cutRes.error, 'Could not load the cut.')
    if (!cutRes.data) throw new StudioError('NOT_FOUND', 'Cut not found.')
    const current = cutRes.data as Cut

    const privateRes = await client
      .from('cut_private')
      .select('*')
      .eq('cut_id', cutId)
      .maybeSingle()
    if (privateRes.error) throw dataError(privateRes.error, 'Could not load the private prompt.')
    const priv = (privateRes.data as CutPrivate | null) ?? emptyCutPrivate(current)

    const nextPrompt = patch.prompt ?? priv.prompt
    const nextModel = patch.model ?? current.model
    const nextResolution = patch.resolution ?? current.resolution
    const nextDuration = patch.duration_sec ?? current.duration_sec
    const nextSeed = patch.seed_label ?? priv.seed_label
    const nextRef = patch.ref_label ?? priv.ref_label

    const generationInputsChanged =
      patch.prompt !== undefined ||
      patch.model !== undefined ||
      patch.resolution !== undefined ||
      patch.duration_sec !== undefined ||
      patch.seed_label !== undefined ||
      patch.ref_label !== undefined

    const updateCut: TablesUpdate<'cuts'> = {}
    if (patch.title !== undefined) updateCut.title = patch.title
    if (patch.model !== undefined) updateCut.model = patch.model
    if (patch.resolution !== undefined) updateCut.resolution = patch.resolution
    if (patch.duration_sec !== undefined) updateCut.duration_sec = patch.duration_sec
    if (patch.include_in_proof !== undefined) updateCut.include_in_proof = patch.include_in_proof
    if (patch.defect_note !== undefined) updateCut.defect_note = patch.defect_note
    if (patch.credit_cost !== undefined) updateCut.credit_cost = patch.credit_cost
    if (patch.media !== undefined) {
      updateCut.generation_provider = patch.media ? 'manual' : ''
      updateCut.media_sha256 = patch.media?.sha256 ?? null
      updateCut.media_filename = patch.media?.filename ?? ''
      updateCut.media_size_bytes = patch.media?.size_bytes ?? 0
      updateCut.media_mime_type = patch.media?.mime_type ?? ''
      updateCut.media_storage_key = patch.media?.storage_key ?? ''
      updateCut.media_preview = patch.media?.preview ?? ''
    }

    if (generationInputsChanged) {
      updateCut.prompt_hash = await computePromptHash(nextPrompt)
      updateCut.prompt_excerpt = promptExcerpt(nextPrompt)
      updateCut.fingerprint = await computeFingerprint({
        prompt: nextPrompt,
        model: nextModel,
        resolution: nextResolution,
        durationSec: nextDuration,
        seedLabel: nextSeed,
        refLabel: nextRef,
      })
      if (patch.credit_cost === undefined) {
        updateCut.credit_cost = estimateCost({
          model: nextModel,
          resolution: nextResolution,
          durationSec: nextDuration,
        })
      }
    }

    if (Object.keys(updateCut).length > 0) {
      const result = await client
        .from('cuts')
        .update(updateCut)
        .eq('id', cutId)
        .select('*')
      const rows = check(result as PgResult<Cut[]>, 'Could not update the cut.')
      if (!rows || rows.length === 0) throw new StudioError('NOT_FOUND', 'Cut not found.')
    }

    const privPatch: TablesUpdate<'cut_private'> = {}
    if (patch.prompt !== undefined) privPatch.prompt = patch.prompt
    if (patch.negative_prompt !== undefined) privPatch.negative_prompt = patch.negative_prompt
    if (patch.seed_label !== undefined) privPatch.seed_label = patch.seed_label
    if (patch.ref_label !== undefined) privPatch.ref_label = patch.ref_label
    if (patch.notes !== undefined) privPatch.notes = patch.notes
    if (Object.keys(privPatch).length > 0) {
      const result = await client
        .from('cut_private')
        .update(privPatch)
        .eq('cut_id', cutId)
        .select('cut_id')
      check(result as PgResult<{ cut_id: number }[]>, 'Could not update the private cut details.')
    }

    const fresh = await client.from('cuts').select('*').eq('id', cutId).single()
    return check(fresh as PgResult<Cut>, 'Could not reload the cut.') as Cut
  },

  async deleteCut(cutId: number) {
    const user = await currentUser()
    const client = getAmplifyClient()
    const result = await client
      .from('cuts')
      .delete()
      .eq('id', cutId)
      .eq('owner_id', user.id)
      .select('id')
    const rows = check(result as PgResult<{ id: number }[]>, 'Could not delete the cut.')
    if (!rows || rows.length === 0) throw new StudioError('NOT_FOUND', 'Cut not found.')
  },

  async startGeneration(cutId: number, options?: { provider?: GenerationProviderId; modelId?: string }) {
    const user = await currentUser()
    const client = getAmplifyClient()
    const cutRes = await client.from('cuts').select('*').eq('id', cutId).eq('owner_id', user.id).maybeSingle()
    if (cutRes.error) throw dataError(cutRes.error, 'Could not load the cut.')
    if (!cutRes.data) throw new StudioError('NOT_FOUND', 'Cut not found.')
    const cut = cutRes.data as Cut

    if (cut.status === 'generating') {
      throw new StudioError(
        'ALREADY_GENERATING',
        'Generation was already started for this cut. The guard ignored the repeat click, so no second charge was made.',
      )
    }
    if (!canTransition(cut.status, 'generating')) {
      throw new StudioError('INVALID_STATE', 'Only draft or defect cuts can start a generation.')
    }

    const siblingRes = await client
      .from('cuts')
      .select('*')
      .eq('project_id', cut.project_id)
      .eq('owner_id', user.id)
    if (siblingRes.error) throw dataError(siblingRes.error, 'Could not check duplicate generations.')
    const siblings = (siblingRes.data ?? []) as Cut[]
    const duplicateHits = findDuplicateHits(siblings, cut.fingerprint, cut.id)
    if (duplicateHits.length > 0) {
      const hit = duplicateHits[0]
      throw new StudioError(
        'DUPLICATE_BLOCKED',
        `Blocked: Cut ${String(hit.cut_no).padStart(2, '0')} already spent ${hit.billed_credits} credits on this exact fingerprint. No credits were charged.`,
        { duplicateOf: hit },
      )
    }

    const privRes = await client
      .from('project_private')
      .select('budget_credits')
      .eq('project_id', cut.project_id)
      .maybeSingle()
    if (privRes.error) throw dataError(privRes.error, 'Could not load the project budget.')
    const budget = (privRes.data as { budget_credits: number } | null)?.budget_credits ?? 0
    const spent = sumBilled(siblings)
    const remaining = budget - spent
    if (cut.credit_cost > remaining) {
      throw new StudioError(
        'BUDGET_EXCEEDED',
        `This cut costs ${cut.credit_cost} credits, but only ${Math.max(0, remaining)} credits remain in the project budget. No credits were charged.`,
        { remaining },
      )
    }

    // Conditional update is the idempotency guard: only the first request that
    // still sees status = draft/defect can move the cut to generating.
    const provider = options?.provider ?? ''
    const updateRes = await client
      .from('cuts')
      .update({
        status: 'generating',
        billed_credits: cut.billed_credits + cut.credit_cost,
        attempt_count: cut.attempt_count + 1,
        defect_note: '',
        ...(provider ? { generation_provider: provider } : {}),
      })
      .eq('id', cutId)
      .eq('status', cut.status)
      .select('*')
    const rows = check(updateRes as PgResult<Cut[]>, 'Could not start the generation.')
    if (!rows || rows.length === 0) {
      throw new StudioError(
        'ALREADY_GENERATING',
        'This cut was already started or changed by another request. Nothing was charged twice. Refresh to see the latest status.',
      )
    }

    // Owner-only run record. Best effort: a failure here never undoes the
    // credit lock, so the run still completes and the record can be filled in
    // by the completion step.
    if (provider) {
      try {
        await client.from('cut_generation').insert({
          cut_id: cutId,
          project_id: cut.project_id,
          provider,
          model_id: options?.modelId ?? '',
          started_at: new Date().toISOString(),
        })
      } catch {
        // ignore: the completion update will insert it if missing
      }
    }
    return rows[0]
  },

  async getAuthToken() {
    try {
      const { data } = await getAmplifyClient().auth.getSession()
      return data.session?.access_token ?? null
    } catch {
      return null
    }
  },

  /**
   * Ask the server to run the model. The server re-reads the cut as this user
   * (bearer token + RLS), refuses anything not in `generating`, stores the
   * output in S3 when configured, and writes media + provider + review in one
   * update so the chain gets media.attached and generation.completed.
   */
  async runGeneration(cutId: number, input: GenerationRunInput): Promise<GenerationRunResult> {
    const token = await amplifyApi.getAuthToken()
    if (!token) throw new StudioError('AUTH', 'Sign in again to run a generation.')
    const response = await fetch('/api/generate', {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: `Bearer ${token}` },
      body: JSON.stringify({
        cutId,
        provider: input.provider,
        ...(input.apiKey ? { apiKey: input.apiKey } : {}),
        ...(input.webhookUrl ? { webhookUrl: input.webhookUrl } : {}),
        ...(input.falModel ? { falModel: input.falModel } : {}),
        ...(typeof input.seed === 'number' ? { seed: input.seed } : {}),
      }),
    })
    const data = (await response.json().catch(() => ({}))) as {
      error?: string
      code?: string
      provider?: string
      storage?: 's3' | 'local'
      simulated?: boolean
      note?: string
      jobId?: string
      modelId?: string
      media?: {
        media_sha256: string
        media_filename: string
        media_size_bytes: number
        media_mime_type: string
        media_storage_key: string
        download_url?: string | null
      }
    }
    if (!response.ok || !data.media) {
      const code = data.code
      const message = data.error ?? 'The generation did not run.'
      if (code === 'INVALID_STATE') throw new StudioError('INVALID_STATE', message)
      if (code === 'NOT_FOUND') throw new StudioError('NOT_FOUND', message)
      if (code === 'AUTH') throw new StudioError('AUTH', message)
      if (code === 'INVALID_INPUT') throw new StudioError('VALIDATION', message)
      if (code === 'CONFLICT') throw new StudioError('CONFLICT', message)
      throw new StudioError('UNKNOWN', message)
    }
    return {
      provider: (data.provider ?? input.provider) as GenerationRunResult['provider'],
      storage: data.storage ?? 'local',
      simulated: Boolean(data.simulated),
      note: data.note ?? '',
      sha256: data.media.media_sha256,
      filename: data.media.media_filename,
      mimeType: data.media.media_mime_type,
      sizeBytes: data.media.media_size_bytes,
      storageKey: data.media.media_storage_key,
      downloadUrl: data.media.download_url ?? null,
      jobId: data.jobId ?? '',
      modelId: data.modelId ?? '',
    }
  },

  async loadGeneration(cutId: number): Promise<CutGeneration | null> {
    await currentUser()
    const client = getAmplifyClient()
    const result = await client.from('cut_generation').select('*').eq('cut_id', cutId).maybeSingle()
    if (result.error) return null
    return (result.data as CutGeneration | null) ?? null
  },

  /**
   * Upload an original file to S3 through a presigned PUT. The server checks the
   * project is ours before minting the URL; with no bucket configured it says so
   * and the browser keeps its `local://` key.
   */
  async uploadOriginal(projectId: number, attachment: CutMediaInput, file: Blob) {
    const token = await amplifyApi.getAuthToken()
    if (!token) {
      return { attachment, storage: 'local' as const, reason: 'Sign in again to upload the original file.' }
    }
    let payload: {
      mode?: string
      key?: string
      uploadUrl?: string
      headers?: Record<string, string>
      reason?: string
      error?: string
    }
    try {
      const response = await fetch('/api/media/upload-url', {
        method: 'POST',
        headers: { 'content-type': 'application/json', authorization: `Bearer ${token}` },
        body: JSON.stringify({
          projectId,
          sha256: attachment.sha256,
          filename: attachment.filename,
          mime_type: attachment.mime_type,
          size_bytes: attachment.size_bytes,
        }),
      })
      payload = (await response.json()) as typeof payload
      if (!response.ok) {
        return {
          attachment,
          storage: 'local' as const,
          reason: payload.error ?? 'Storage refused the upload; the digest is still recorded.',
        }
      }
    } catch {
      return {
        attachment,
        storage: 'local' as const,
        reason: 'Could not reach the upload service; the digest is still recorded.',
      }
    }

    if ((payload.mode !== 's3' && !payload.uploadUrl) || !payload.key || !payload.uploadUrl) {
      return {
        attachment,
        storage: 'local' as const,
        reason: payload.reason ?? 'S3 is not configured on this deployment.',
      }
    }

    try {
      const put = await fetch(payload.uploadUrl, {
        method: 'PUT',
        headers: payload.headers ?? { 'content-type': attachment.mime_type },
        body: file,
      })
      if (!put.ok) {
        return {
          attachment,
          storage: 'local' as const,
          reason: `S3 rejected the upload (${put.status}); the digest is still recorded.`,
        }
      }
    } catch {
      return {
        attachment,
        storage: 'local' as const,
        reason: 'The upload was interrupted; the digest is still recorded.',
      }
    }

    return {
      attachment: { ...attachment, storage_key: payload.key },
      storage: 's3' as const,
    }
  },

  async setCutStatus(cutId: number, status: CutStatus, defectNote?: string) {
    const user = await currentUser()
    const client = getAmplifyClient()
    const cutRes = await client.from('cuts').select('*').eq('id', cutId).eq('owner_id', user.id).maybeSingle()
    if (cutRes.error) throw dataError(cutRes.error, 'Could not load the cut.')
    if (!cutRes.data) throw new StudioError('NOT_FOUND', 'Cut not found.')
    const cut = cutRes.data as Cut
    if (!canTransition(cut.status, status)) {
      throw new StudioError('INVALID_STATE', 'That status change is not allowed for this cut.')
    }
    const patch: TablesUpdate<'cuts'> = { status }
    if (status === 'defect') patch.defect_note = defectNote ?? ''
    if (status === 'review' || status === 'approved') patch.defect_note = ''
    const result = await client
      .from('cuts')
      .update(patch)
      .eq('id', cutId)
      .eq('status', cut.status)
      .select('*')
    const rows = check(result as PgResult<Cut[]>, 'Could not update the cut status.')
    if (!rows || rows.length === 0) {
      throw new StudioError('CONFLICT', 'The cut changed in another tab. Refresh and try again.')
    }
    return rows[0]
  },

  async loadPublicProof(slug: string): Promise<PublicProof | null> {
    if (!slug || slug.length > 80) return null
    const client = getPublicAmplifyClient()
    const projectRes = await client
      .from('projects')
      .select('id, title, client_name, kind, aspect_ratio, is_public, public_slug, proof_summary, published_at, created_at')
      .eq('public_slug', slug)
      .eq('is_public', true)
      .maybeSingle()
    if (projectRes.error) throw dataError(projectRes.error, 'Could not load the public proof.')
    if (!projectRes.data) return null
    const project = projectRes.data as PublicProof['project']

    const [cutsRes, eventsRes, reviewsRes] = await Promise.all([
      client
        .from('cuts')
        .select('id, project_id, owner_id, cut_no, title, model, resolution, duration_sec, credit_cost, billed_credits, attempt_count, status, prompt_excerpt, prompt_hash, fingerprint, include_in_proof, defect_note, generation_provider, media_sha256, media_filename, media_size_bytes, media_mime_type, media_storage_key, media_preview, created_at, updated_at')
        .eq('project_id', project.id)
        .eq('include_in_proof', true)
        .order('cut_no', { ascending: true }),
      client
        .from('proof_events')
        .select('id, project_id, cut_id, event_type, payload, prev_hash, event_hash, digest_input, created_at')
        .eq('project_id', project.id)
        .order('id', { ascending: true })
        .limit(1000),
      client
        .from('cut_reviews')
        .select('id, project_id, cut_id, reviewer_name, reviewer_org, status, comment, created_at')
        .eq('project_id', project.id)
        .order('id', { ascending: true }),
    ])
    if (cutsRes.error) throw dataError(cutsRes.error, 'Could not load public cuts.')
    if (eventsRes.error) throw dataError(eventsRes.error, 'Could not load the public chain.')
    const reviews = reviewsRes.error ? [] : ((reviewsRes.data ?? []) as unknown as ClientReview[])
    return {
      project,
      cuts: (cutsRes.data ?? []) as unknown as Cut[],
      events: (eventsRes.data ?? []) as unknown as ProofEvent[],
      reviews: reviews.map((review) => ({ ...review, owner_id: '' })),
    }
  },

  async submitReview(input: ReviewInput) {
    // Client sign-off is the one anonymous write in CutProof: an insert into an
    // append-only table, allowed only for published projects by RLS. The
    // project owner is resolved by a database trigger, never by this client.
    const client = getPublicAmplifyClient()
    const result = await client
      .from('cut_reviews')
      .insert({
        project_id: input.project_id,
        cut_id: input.cut_id,
        reviewer_name: input.reviewer_name.trim(),
        reviewer_org: input.reviewer_org.trim(),
        status: input.status,
        comment: input.comment.trim(),
      })
      .select('id, project_id, cut_id, reviewer_name, reviewer_org, status, comment, created_at')
      .single()
    const review = check(result as PgResult<ClientReview>, 'Could not record the sign-off.')
    return { ...review, owner_id: '' }
  },
}
