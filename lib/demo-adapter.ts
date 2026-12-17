import {
  canTransition,
  countDuplicateRisks,
  findDuplicateHits,
  nextCutNo,
  statusCounts,
  sumBilled,
} from './domain'
import { randomSuffix, slugify } from './format'
import {
  GENESIS_HASH,
  computeFingerprint,
  computePromptHash,
  promptExcerpt,
  sha256Hex,
} from './hash'
import { estimateCost } from './pricing'
import { JUDGE_SANDBOX, SAMPLE_PROJECTS, type SampleProject } from './sample-data'
import {
  StudioError,
  type ClientReview,
  type CreateProjectInput,
  type Cut,
  type CutInput,
  type CutMediaInput,
  type CutPatch,
  type CutPrivate,
  type CutStatus,
  type CutWithPrivate,
  type EventType,
  type Project,
  type ProjectDetail,
  type ProjectPatch,
  type ProjectPrivate,
  type ProjectPrivatePatch,
  type ProjectSummary,
  type ProofEvent,
  type ProofEventPayload,
  type PublicProof,
  type ReviewInput,
  type StudioApi,
  type StudioUser,
  type CutGeneration,
  type GenerationProviderId,
  type GenerationRunInput,
  type GenerationRunResult,
} from './types'
import { generationNote, pickSampleAsset } from './generation-meta'

/**
 * Browser-local studio used in two shapes:
 *
 *  - `demoApi` — the signed-in "sample studio" used by the UI-only build.
 *  - `sandboxApi` — the no-sign-in judge sandbox behind `/demo`. It has its own
 *    storage key, seeds a four-cut episode, and never touches the other store.
 *
 * The adapters mirror the live Amplify path: same credit commitment rule, same
 * duplicate and budget guards, same hash-chain construction, same media and
 * review records. What is different is only where the rows live.
 */

type DemoDB = {
  version: 1
  seeded: boolean
  session: StudioUser | null
  seq: { project: number; cut: number; event: number; review: number }
  projects: Project[]
  project_private: ProjectPrivate[]
  cuts: Cut[]
  cut_private: CutPrivate[]
  proof_events: ProofEvent[]
  cut_reviews: ClientReview[]
}

function emptyDb(): DemoDB {
  return {
    version: 1,
    seeded: false,
    session: null,
    seq: { project: 0, cut: 0, event: 0, review: 0 },
    projects: [],
    project_private: [],
    cuts: [],
    cut_private: [],
    proof_events: [],
    cut_reviews: [],
  }
}

function nextTimestamp(after?: string): string {
  const now = Date.now()
  if (!after) return new Date(now).toISOString()
  const previous = Date.parse(after)
  return new Date(Number.isFinite(previous) && previous >= now ? previous + 1 : now).toISOString()
}

const MEDIA_EMPTY = {
  generation_provider: '' as GenerationProviderId,
  media_sha256: null,
  media_filename: '',
  media_size_bytes: 0,
  media_mime_type: '',
  media_storage_key: '',
  media_preview: '',
} as const

function mediaColumns(media: CutMediaInput | null | undefined) {
  if (!media) return { ...MEDIA_EMPTY }
  return {
    media_sha256: media.sha256,
    media_filename: media.filename,
    media_size_bytes: media.size_bytes,
    media_mime_type: media.mime_type,
    media_storage_key: media.storage_key,
    media_preview: media.preview ?? '',
  }
}

function cutPayload(cut: Cut): ProofEventPayload {
  const payload: ProofEventPayload = {
    cut_no: cut.cut_no,
    model: cut.model,
    ...(cut.generation_provider ? { generation_provider: cut.generation_provider } : {}),
    resolution: cut.resolution,
    duration_sec: cut.duration_sec,
    credit_cost: cut.credit_cost,
    billed_credits: cut.billed_credits,
    status: cut.status,
    prompt_hash: cut.prompt_hash,
    fingerprint: cut.fingerprint,
  }
  if (cut.media_sha256) {
    payload.media_sha256 = cut.media_sha256
    payload.media_filename = cut.media_filename
    payload.media_size_bytes = cut.media_size_bytes
    payload.media_mime_type = cut.media_mime_type
  }
  return payload
}

function statusEventType(
  status: CutStatus,
  previousStatus?: CutStatus,
  provider?: GenerationProviderId,
): EventType {
  switch (status) {
    case 'generating':
      return 'generation.started'
    case 'review':
      return previousStatus === 'generating' && provider ? 'generation.completed' : 'cut.review_ready'
    case 'approved':
      return 'cut.approved'
    case 'defect':
      return 'cut.defect_flagged'
    default:
      return 'cut.updated'
  }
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

const generationLocks = new Set<string>()

export type LocalStudioApi = StudioApi & {
  /** Wipe this store, sign in the built-in sandbox user, and seed the sample project. */
  startSandbox: () => Promise<Project>
  /** Wipe and reseed without leaving the page. */
  resetSandbox: () => Promise<Project>
  /** True when this store already holds the sample project. */
  isSeeded: () => boolean
}

function createLocalApi(config: {
  storageKey: string
  samples: SampleProject[]
  sandboxSession: StudioUser | null
}): LocalStudioApi {
  const { storageKey, samples, sandboxSession } = config

  function storage(): Storage {
    if (typeof window === 'undefined') {
      throw new StudioError('UNKNOWN', 'The local demo workspace is only available in the browser.')
    }
    return window.localStorage
  }

  function loadDb(): DemoDB {
    try {
      const raw = storage().getItem(storageKey)
      if (!raw) return emptyDb()
      const parsed = JSON.parse(raw) as DemoDB
      if (parsed.version !== 1) return emptyDb()
      return {
        ...emptyDb(),
        ...parsed,
        seq: { ...emptyDb().seq, ...(parsed.seq ?? {}) },
        cut_reviews: parsed.cut_reviews ?? [],
        cuts: (parsed.cuts ?? []).map((cut) => ({ ...MEDIA_EMPTY, ...cut })),
      }
    } catch {
      return emptyDb()
    }
  }

  function saveDb(db: DemoDB) {
    try {
      storage().setItem(storageKey, JSON.stringify(db))
    } catch {
      throw new StudioError('UNKNOWN', 'This browser could not store the demo workspace (storage full or blocked).')
    }
  }

  function requireSession(db: DemoDB): StudioUser {
    if (!db.session) throw new StudioError('AUTH', 'Sign in to continue.')
    return db.session
  }

  async function appendEvent(
    db: DemoDB,
    input: {
      project_id: number
      owner_id: string
      cut_id: number | null
      event_type: EventType
      payload: ProofEventPayload
    },
  ): Promise<ProofEvent> {
    const previous = db.proof_events.filter((event) => event.project_id === input.project_id).at(-1)
    const prevHash = previous?.event_hash ?? GENESIS_HASH
    const createdAt = nextTimestamp(db.proof_events.at(-1)?.created_at)
    const digestInput = [
      prevHash,
      String(input.project_id),
      input.event_type,
      input.cut_id === null ? '-' : String(input.cut_id),
      JSON.stringify(input.payload),
      createdAt,
    ].join('|')
    const eventHash = await sha256Hex(digestInput)
    db.seq.event += 1
    const event: ProofEvent = {
      id: db.seq.event,
      project_id: input.project_id,
      owner_id: input.owner_id,
      cut_id: input.cut_id,
      event_type: input.event_type,
      payload: input.payload,
      prev_hash: prevHash,
      event_hash: eventHash,
      digest_input: digestInput,
      created_at: createdAt,
    }
    db.proof_events.push(event)
    return event
  }

  function findProject(db: DemoDB, projectId: number): Project {
    const project = db.projects.find((row) => row.id === projectId)
    if (!project) throw new StudioError('NOT_FOUND', 'Project not found.')
    return project
  }

  function findPrivate(db: DemoDB, projectId: number): ProjectPrivate {
    let priv = db.project_private.find((row) => row.project_id === projectId)
    if (!priv) {
      priv = { project_id: projectId, budget_credits: 240, credit_usd_cents: 660, due_date: null, notes: '' }
      db.project_private.push(priv)
    }
    return priv
  }

  function findCut(db: DemoDB, cutId: number): Cut {
    const cut = db.cuts.find((row) => row.id === cutId)
    if (!cut) throw new StudioError('NOT_FOUND', 'Cut not found.')
    return cut
  }

  function findCutPrivate(db: DemoDB, cut: Cut): CutPrivate {
    let priv = db.cut_private.find((row) => row.cut_id === cut.id)
    if (!priv) {
      priv = {
        cut_id: cut.id,
        project_id: cut.project_id,
        prompt: '',
        negative_prompt: '',
        seed_label: '',
        ref_label: '',
        notes: '',
      }
      db.cut_private.push(priv)
    }
    return priv
  }

  async function seedWorkspace(): Promise<Project | null> {
    let existing = loadDb()
    if (existing.projects.length > 0) {
      existing.seeded = true
      saveDb(existing)
      return existing.projects[0]
    }
    let firstProject: Project | null = null
    for (const sample of samples) {
      const project = await localApi.createProject({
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
      if (!firstProject) firstProject = project
      const createdCuts: Cut[] = []
      for (const spec of sample.cuts) {
        const cut = await localApi.createCut(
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
          await localApi.startGeneration(cut.id, { provider: 'demo' })
          await localApi.setCutStatus(cut.id, 'review')
          if (spec.finalStatus === 'approved') {
            await localApi.setCutStatus(cut.id, 'approved')
          } else if (spec.finalStatus === 'defect') {
            await localApi.setCutStatus(cut.id, 'defect', spec.defectNote)
          }
        }
      }
      if (sample.publish) {
        await localApi.publishProject(project.id, true, {
          summary: sample.proof_summary,
          slug: sample.slug,
        })
      }
      // Client sign-offs are recorded after publication, exactly like a real
      // reviewer opening the shared proof link.
      for (const review of sample.reviews ?? []) {
        await localApi.submitReview({
          project_id: project.id,
          cut_id: createdCuts[review.cutIndex]?.id ?? null,
          reviewer_name: review.reviewer_name,
          reviewer_org: review.reviewer_org,
          status: review.status,
          comment: review.comment,
        })
      }
    }
    existing = loadDb()
    existing.seeded = true
    saveDb(existing)
    return firstProject
  }

  async function ensureSandbox(): Promise<void> {
    if (!sandboxSession) return
    const db = loadDb()
    if (db.projects.length > 0 && db.session) return
    const seeded = loadDb()
    seeded.session = sandboxSession
    saveDb(seeded)
    await seedWorkspace()
  }

  const localApi: LocalStudioApi = {
    mode: 'demo',

    async getSession() {
      const db = loadDb()
      if (!db.session && sandboxSession) {
        db.session = sandboxSession
        saveDb(db)
      }
      return db.session
    },

    async signIn(email, password) {
      const cleanEmail = email.trim().toLowerCase()
      if (!cleanEmail.includes('@')) throw new StudioError('VALIDATION', 'Enter a valid email address.')
      if (password.length < 8) throw new StudioError('AUTH', 'Password must be at least 8 characters.')
      const db = loadDb()
      const user: StudioUser = {
        id: db.session?.email === cleanEmail ? db.session.id : `demo-${cleanEmail}`,
        email: cleanEmail,
        name: db.session?.email === cleanEmail ? db.session.name : cleanEmail.split('@')[0],
      }
      db.session = user
      saveDb(db)
      if (!db.seeded || db.projects.length === 0) {
        await seedWorkspace()
      }
      return user
    },

    async signUp(email, password, name) {
      const cleanEmail = email.trim().toLowerCase()
      if (!cleanEmail.includes('@')) throw new StudioError('VALIDATION', 'Enter a valid email address.')
      if (password.length < 8) throw new StudioError('AUTH', 'Password must be at least 8 characters.')
      const db = loadDb()
      const user: StudioUser = {
        id: `demo-${cleanEmail}`,
        email: cleanEmail,
        name: name.trim() || cleanEmail.split('@')[0],
      }
      db.session = user
      saveDb(db)
      if (!db.seeded || db.projects.length === 0) {
        await seedWorkspace()
      }
      return user
    },

    async signOut() {
      const db = loadDb()
      db.session = null
      saveDb(db)
    },

    isSeeded() {
      const db = loadDb()
      return db.seeded && db.projects.length > 0
    },

    async startSandbox() {
      const db = emptyDb()
      db.session = sandboxSession
      saveDb(db)
      const project = await seedWorkspace()
      if (!project) throw new StudioError('UNKNOWN', 'Could not seed the sandbox.')
      return project
    },

    async resetSandbox() {
      return localApi.startSandbox()
    },

    async loadStudio() {
      const db = loadDb()
      requireSession(db)
      return db.projects
        .slice()
        .sort((a, b) => a.id - b.id)
        .map((project) => {
          const priv = findPrivate(db, project.id)
          return summarize(project, priv, db.cuts.filter((cut) => cut.project_id === project.id))
        })
    },

    async loadProject(projectId: number) {
      const db = loadDb()
      requireSession(db)
      const project = db.projects.find((row) => row.id === projectId)
      if (!project) return null
      const priv = findPrivate(db, projectId)
      const cuts: CutWithPrivate[] = db.cuts
        .filter((cut) => cut.project_id === projectId)
        .sort((a, b) => a.cut_no - b.cut_no)
        .map((cut) => ({ ...cut, private: findCutPrivate(db, cut) }))
      const events = db.proof_events
        .filter((event) => event.project_id === projectId)
        .sort((a, b) => a.id - b.id)
      return { project, private: priv, cuts, events } satisfies ProjectDetail
    },

    async createProject(input: CreateProjectInput) {
      const db = loadDb()
      const user = requireSession(db)
      const now = new Date().toISOString()
      db.seq.project += 1
      const project: Project = {
        id: db.seq.project,
        owner_id: user.id,
        title: input.title.trim(),
        client_name: input.client_name.trim(),
        kind: input.kind,
        aspect_ratio: input.aspect_ratio,
        is_public: false,
        public_slug: null,
        proof_summary: input.proof_summary.trim(),
        published_at: null,
        created_at: now,
        updated_at: now,
      }
      db.projects.push(project)
      db.project_private.push({
        project_id: project.id,
        budget_credits: input.budget_credits,
        credit_usd_cents: input.credit_usd_cents,
        due_date: input.due_date,
        notes: input.notes,
      })
      await appendEvent(db, {
        project_id: project.id,
        owner_id: user.id,
        cut_id: null,
        event_type: 'project.created',
        payload: { title: project.title, kind: project.kind, aspect_ratio: project.aspect_ratio },
      })
      saveDb(db)
      return project
    },

    async updateProject(projectId: number, patch: ProjectPatch) {
      const db = loadDb()
      requireSession(db)
      const project = findProject(db, projectId)
      Object.assign(project, patch, { updated_at: new Date().toISOString() })
      saveDb(db)
      return project
    },

    async updateProjectPrivate(projectId: number, patch: ProjectPrivatePatch) {
      const db = loadDb()
      requireSession(db)
      findProject(db, projectId)
      const priv = findPrivate(db, projectId)
      Object.assign(priv, patch)
      saveDb(db)
    },

    async publishProject(projectId, isPublic, options) {
      const db = loadDb()
      const user = requireSession(db)
      const project = findProject(db, projectId)
      const now = new Date().toISOString()

      if (!isPublic) {
        const oldSlug = project.public_slug
        project.is_public = false
        project.public_slug = null
        project.published_at = null
        project.updated_at = now
        await appendEvent(db, {
          project_id: project.id,
          owner_id: user.id,
          cut_id: null,
          event_type: 'proof.unpublished',
          payload: { public_slug: oldSlug },
        })
        saveDb(db)
        return project
      }

      const base = slugify(options?.slug || project.title).slice(0, 56) || 'proof'
      let slug = base
      for (let attempt = 0; attempt < 4; attempt += 1) {
        const taken = db.projects.some((row) => row.id !== project.id && row.public_slug === slug)
        if (!taken) break
        slug = `${base}-${randomSuffix(6)}`
      }
      if (options?.summary !== undefined) project.proof_summary = options.summary
      project.is_public = true
      project.public_slug = slug
      project.published_at = now
      project.updated_at = now
      await appendEvent(db, {
        project_id: project.id,
        owner_id: user.id,
        cut_id: null,
        event_type: 'proof.published',
        payload: { public_slug: slug, proof_summary: project.proof_summary },
      })
      saveDb(db)
      return project
    },

    async loadSampleStudio() {
      const db = loadDb()
      requireSession(db)
      if (db.projects.length > 0) {
        db.seeded = true
        saveDb(db)
        return db.projects[0]
      }
      return seedWorkspace()
    },

    async createCut(projectId: number, input: CutInput, options) {
      const db = loadDb()
      const user = requireSession(db)
      findProject(db, projectId)
      const existing = db.cuts.filter((cut) => cut.project_id === projectId)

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
      const now = new Date().toISOString()
      db.seq.cut += 1
      const cut: Cut = {
        id: db.seq.cut,
        project_id: projectId,
        owner_id: user.id,
        cut_no: cutNo,
        title: input.title.trim(),
        model: input.model,
        resolution: input.resolution,
        duration_sec: input.duration_sec,
        credit_cost:
          input.credit_cost ??
          estimateCost({
            model: input.model,
            resolution: input.resolution,
            durationSec: input.duration_sec,
          }),
        billed_credits: 0,
        attempt_count: 0,
        status: 'draft',
        prompt_excerpt: promptExcerpt(input.prompt),
        prompt_hash: promptHash,
        fingerprint,
        include_in_proof: input.include_in_proof,
        defect_note: '',
        generation_provider: '',
        ...mediaColumns(input.media),
        created_at: now,
        updated_at: now,
      }
      db.cuts.push(cut)
      db.cut_private.push({
        cut_id: cut.id,
        project_id: projectId,
        prompt: input.prompt,
        negative_prompt: input.negative_prompt,
        seed_label: input.seed_label,
        ref_label: input.ref_label,
        notes: input.notes,
      })
      await appendEvent(db, {
        project_id: projectId,
        owner_id: user.id,
        cut_id: cut.id,
        event_type: 'cut.created',
        payload: cutPayload(cut),
      })
      saveDb(db)
      return cut
    },

    async updateCut(cutId: number, patch: CutPatch) {
      const db = loadDb()
      const user = requireSession(db)
      const cut = findCut(db, cutId)
      const priv = findCutPrivate(db, cut)
      const previousStatus = cut.status
      const previousMedia = cut.media_sha256

      const nextPrompt = patch.prompt ?? priv.prompt
      const nextModel = patch.model ?? cut.model
      const nextResolution = patch.resolution ?? cut.resolution
      const nextDuration = patch.duration_sec ?? cut.duration_sec
      const nextSeed = patch.seed_label ?? priv.seed_label
      const nextRef = patch.ref_label ?? priv.ref_label

      const generationInputsChanged =
        patch.prompt !== undefined ||
        patch.model !== undefined ||
        patch.resolution !== undefined ||
        patch.duration_sec !== undefined ||
        patch.seed_label !== undefined ||
        patch.ref_label !== undefined

      if (patch.title !== undefined) cut.title = patch.title
      if (patch.model !== undefined) cut.model = patch.model
      if (patch.resolution !== undefined) cut.resolution = patch.resolution
      if (patch.duration_sec !== undefined) cut.duration_sec = patch.duration_sec
      if (patch.include_in_proof !== undefined) cut.include_in_proof = patch.include_in_proof
      if (patch.defect_note !== undefined) cut.defect_note = patch.defect_note
      if (patch.credit_cost !== undefined) cut.credit_cost = patch.credit_cost
      if (patch.media !== undefined) Object.assign(cut, mediaColumns(patch.media))

      if (generationInputsChanged) {
        cut.prompt_hash = await computePromptHash(nextPrompt)
        cut.prompt_excerpt = promptExcerpt(nextPrompt)
        cut.fingerprint = await computeFingerprint({
          prompt: nextPrompt,
          model: nextModel,
          resolution: nextResolution,
          durationSec: nextDuration,
          seedLabel: nextSeed,
          refLabel: nextRef,
        })
        if (patch.credit_cost === undefined) {
          cut.credit_cost = estimateCost({
            model: nextModel,
            resolution: nextResolution,
            durationSec: nextDuration,
          })
        }
      }

      if (patch.prompt !== undefined) priv.prompt = patch.prompt
      if (patch.negative_prompt !== undefined) priv.negative_prompt = patch.negative_prompt
      if (patch.seed_label !== undefined) priv.seed_label = patch.seed_label
      if (patch.ref_label !== undefined) priv.ref_label = patch.ref_label
      if (patch.notes !== undefined) priv.notes = patch.notes

      cut.updated_at = new Date().toISOString()
      const mediaAttached = patch.media !== undefined && cut.media_sha256 !== null && previousMedia !== cut.media_sha256
      await appendEvent(db, {
        project_id: cut.project_id,
        owner_id: user.id,
        cut_id: cut.id,
        event_type: mediaAttached ? 'media.attached' : 'cut.updated',
        payload: {
          ...cutPayload(cut),
          previous_status: previousStatus,
          attempt_count: cut.attempt_count,
          ...(cut.include_in_proof ? {} : { include_in_proof: false }),
        },
      })
      saveDb(db)
      return cut
    },

    async deleteCut(cutId: number) {
      const db = loadDb()
      const user = requireSession(db)
      const cut = findCut(db, cutId)
      db.cuts = db.cuts.filter((row) => row.id !== cutId)
      db.cut_private = db.cut_private.filter((row) => row.cut_id !== cutId)
      db.proof_events = db.proof_events.map((event) =>
        event.cut_id === cutId ? { ...event, cut_id: null } : event,
      )
      db.cut_reviews = db.cut_reviews.map((review) =>
        review.cut_id === cutId ? { ...review, cut_id: null } : review,
      )
      await appendEvent(db, {
        project_id: cut.project_id,
        owner_id: user.id,
        cut_id: null,
        event_type: 'cut.deleted',
        payload: {
          cut_no: cut.cut_no,
          status: cut.status,
          credit_cost: cut.credit_cost,
          billed_credits: cut.billed_credits,
          fingerprint: cut.fingerprint,
          ...(cut.media_sha256 ? { media_sha256: cut.media_sha256 } : {}),
        },
      })
      saveDb(db)
    },

    async startGeneration(cutId: number, options?: { provider?: GenerationProviderId; modelId?: string }) {
      const lockKey = `${storageKey}:${cutId}`
      if (generationLocks.has(lockKey)) {
        throw new StudioError(
          'ALREADY_GENERATING',
          'Generation was already started for this cut. The guard ignored the repeat click, so no second charge was made.',
        )
      }
      generationLocks.add(lockKey)
      try {
        const db = loadDb()
        const user = requireSession(db)
        const cut = findCut(db, cutId)
        if (cut.status === 'generating') {
          throw new StudioError(
            'ALREADY_GENERATING',
            'Generation was already started for this cut. The guard ignored the repeat click, so no second charge was made.',
          )
        }
        if (!canTransition(cut.status, 'generating')) {
          throw new StudioError('INVALID_STATE', 'Only draft or defect cuts can start a generation.')
        }
        const siblings = db.cuts.filter((row) => row.project_id === cut.project_id)
        const duplicateHits = findDuplicateHits(siblings, cut.fingerprint, cut.id)
        if (duplicateHits.length > 0) {
          const hit = duplicateHits[0]
          throw new StudioError(
            'DUPLICATE_BLOCKED',
            `Blocked: Cut ${String(hit.cut_no).padStart(2, '0')} already spent ${hit.billed_credits} credits on this exact fingerprint. No credits were charged.`,
            { duplicateOf: hit },
          )
        }
        const priv = findPrivate(db, cut.project_id)
        const spent = sumBilled(siblings)
        const remaining = priv.budget_credits - spent
        if (cut.credit_cost > remaining) {
          throw new StudioError(
            'BUDGET_EXCEEDED',
            `This cut costs ${cut.credit_cost} credits, but only ${Math.max(0, remaining)} credits remain in the project budget. No credits were charged.`,
            { remaining },
          )
        }

        const previousStatus = cut.status
        cut.status = 'generating'
        cut.billed_credits += cut.credit_cost
        cut.attempt_count += 1
        cut.defect_note = ''
        cut.generation_provider = (options?.provider ?? 'demo') as GenerationProviderId
        cut.updated_at = new Date().toISOString()
        await appendEvent(db, {
          project_id: cut.project_id,
          owner_id: user.id,
          cut_id: cut.id,
          event_type: 'generation.started',
          payload: {
            ...cutPayload(cut),
            previous_status: previousStatus,
            attempt_count: cut.attempt_count,
          },
        })
        saveDb(db)
        return cut
      } finally {
        generationLocks.delete(lockKey)
      }
    },

    /**
     * Sandbox generation: deterministic, instant, free.
     *
     * The same flow as the live route — the cut is already in `generating`
     * (credits committed by startGeneration), the asset is chosen from the cut
     * number, its real SHA-256 is attached, and the chain gets `media.attached`
     * followed by `generation.completed` before the cut lands in `review`.
     */
    async runGeneration(cutId: number, input: GenerationRunInput): Promise<GenerationRunResult> {
      const db = loadDb()
      const user = requireSession(db)
      const cut = findCut(db, cutId)
      if (cut.status !== 'generating') {
        throw new StudioError(
          'INVALID_STATE',
          cut.status === 'draft'
            ? 'Start the generation first — the credit lock must commit before any asset is attached.'
            : `This cut is ${cut.status}, so no generation was started.`,
        )
      }
      if (input.provider !== 'demo') {
        throw new StudioError(
          'INVALID_STATE',
          'The browser sandbox can only simulate. Connect the Amplify backend to call Bedrock or your own key.',
        )
      }
      const project = findProject(db, cut.project_id)
      const asset = pickSampleAsset(cut.cut_no, project.aspect_ratio)
      const previousStatus = cut.status
      cut.media_sha256 = asset.sha256
      cut.media_filename = asset.filename
      cut.media_size_bytes = asset.size_bytes
      cut.media_mime_type = asset.mime_type
      cut.media_storage_key = asset.storage_key
      cut.media_preview = ''
      cut.generation_provider = 'demo'
      cut.updated_at = new Date().toISOString()

      await appendEvent(db, {
        project_id: cut.project_id,
        owner_id: user.id,
        cut_id: cut.id,
        event_type: 'media.attached',
        payload: {
          ...cutPayload(cut),
          previous_status: previousStatus,
          attempt_count: cut.attempt_count,
        },
      })

      cut.status = 'review'
      cut.updated_at = new Date().toISOString()
      await appendEvent(db, {
        project_id: cut.project_id,
        owner_id: user.id,
        cut_id: cut.id,
        event_type: 'generation.completed',
        payload: {
          ...cutPayload(cut),
          previous_status: previousStatus,
          attempt_count: cut.attempt_count,
        },
      })
      saveDb(db)

      return {
        provider: 'demo',
        storage: 'local',
        simulated: true,
        note: generationNote({ provider: 'demo', simulated: true }),
        sha256: asset.sha256,
        filename: asset.filename,
        mimeType: asset.mime_type,
        sizeBytes: asset.size_bytes,
        storageKey: asset.storage_key,
        downloadUrl: asset.storage_key,
        jobId: `demo-${asset.sha256.slice(0, 24)}`,
        modelId: 'cutproof-sandbox-asset',
      }
    },

    async loadGeneration(cutId: number): Promise<CutGeneration | null> {
      const db = loadDb()
      requireSession(db)
      const cut = db.cuts.find((row) => row.id === cutId)
      if (!cut) return null
      const provider = (cut.generation_provider || 'demo') as CutGeneration['provider']
      return {
        cut_id: cut.id,
        project_id: cut.project_id,
        owner_id: cut.owner_id,
        provider,
        model_id: 'cutproof-sandbox-asset',
        job_id: cut.media_sha256 ? `demo-${cut.media_sha256.slice(0, 24)}` : '',
        output_sha256: cut.media_sha256,
        storage_key: cut.media_storage_key,
        started_at: cut.updated_at,
        finished_at: cut.status === 'generating' ? null : cut.updated_at,
        error_code: '',
        error_note: '',
      }
    },

    async getAuthToken() {
      return null
    },

    async uploadOriginal(_projectId: number, attachment: CutMediaInput) {
      return {
        attachment,
        storage: 'local' as const,
        reason: 'Browser workspace: the digest is recorded, the bytes stay in this tab.',
      }
    },

    async setCutStatus(cutId: number, status: CutStatus, defectNote?: string) {
      const db = loadDb()
      const user = requireSession(db)
      const cut = findCut(db, cutId)
      if (!canTransition(cut.status, status)) {
        throw new StudioError('INVALID_STATE', 'That status change is not allowed for this cut.')
      }
      const previousStatus = cut.status
      cut.status = status
      if (status === 'defect') cut.defect_note = defectNote ?? ''
      if (status === 'review' || status === 'approved') cut.defect_note = ''
      cut.updated_at = new Date().toISOString()
      await appendEvent(db, {
        project_id: cut.project_id,
        owner_id: user.id,
        cut_id: cut.id,
        event_type: statusEventType(status, previousStatus, cut.generation_provider),
        payload: {
          ...cutPayload(cut),
          previous_status: previousStatus,
          attempt_count: cut.attempt_count,
          ...(cut.defect_note ? { defect_note: cut.defect_note } : {}),
        },
      })
      saveDb(db)
      return cut
    },

    async submitReview(input: ReviewInput) {
      const db = loadDb()
      const project = db.projects.find((row) => row.id === input.project_id)
      if (!project) throw new StudioError('NOT_FOUND', 'Project not found.')
      if (input.slug && project.public_slug !== input.slug) {
        throw new StudioError('NOT_FOUND', 'This proof does not belong to this workspace.')
      }
      if (!project.is_public || !project.public_slug) {
        throw new StudioError('INVALID_STATE', 'Client sign-off is only open on a published proof page.')
      }
      const reviewerName = input.reviewer_name.trim()
      if (!reviewerName) throw new StudioError('VALIDATION', 'Add the reviewer’s name.')
      if (!['approved', 'revision_requested'].includes(input.status)) {
        throw new StudioError('VALIDATION', 'Choose Approved or Revision requested.')
      }
      let cut: Cut | null = null
      if (input.cut_id !== null) {
        cut = findCut(db, input.cut_id)
        if (cut.project_id !== project.id) {
          throw new StudioError('VALIDATION', 'That cut does not belong to this project.')
        }
      }
      db.seq.review += 1
      const review: ClientReview = {
        id: db.seq.review,
        project_id: project.id,
        cut_id: cut?.id ?? null,
        owner_id: project.owner_id,
        reviewer_name: reviewerName.slice(0, 80),
        reviewer_org: input.reviewer_org.trim().slice(0, 120),
        status: input.status,
        comment: input.comment.trim().slice(0, 1000),
        created_at: nextTimestamp(db.proof_events.at(-1)?.created_at),
      }
      db.cut_reviews.push(review)
      await appendEvent(db, {
        project_id: project.id,
        owner_id: project.owner_id,
        cut_id: review.cut_id,
        event_type: 'review.submitted',
        payload: {
          reviewer_name: review.reviewer_name,
          reviewer_org: review.reviewer_org,
          status: review.status,
          ...(cut ? { cut_no: cut.cut_no } : {}),
          ...(review.comment ? { comment: review.comment } : {}),
        },
      })
      saveDb(db)
      return review
    },

    async loadPublicProof(slug: string): Promise<PublicProof | null> {
      if (sandboxSession && samples.some((sample) => sample.slug === slug)) {
        await ensureSandbox()
      }
      const db = loadDb()
      const project = db.projects.find((row) => row.public_slug === slug && row.is_public)
      if (!project) return null
      const cuts = db.cuts
        .filter((cut) => cut.project_id === project.id && cut.include_in_proof)
        .sort((a, b) => a.cut_no - b.cut_no)
      const events = db.proof_events
        .filter((event) => event.project_id === project.id)
        .sort((a, b) => a.id - b.id)
      const reviews = db.cut_reviews
        .filter((review) => review.project_id === project.id)
        .sort((a, b) => a.id - b.id)
      return {
        project: {
          id: project.id,
          title: project.title,
          client_name: project.client_name,
          kind: project.kind,
          aspect_ratio: project.aspect_ratio,
          is_public: project.is_public,
          public_slug: project.public_slug,
          proof_summary: project.proof_summary,
          published_at: project.published_at,
          created_at: project.created_at,
        },
        cuts,
        events,
        reviews,
      }
    },
  }

  return localApi
}

/** Signed-in sample studio used by the UI-only build. */
export const demoApi = createLocalApi({
  storageKey: 'cutproof.demo.v1',
  samples: SAMPLE_PROJECTS,
  sandboxSession: null,
})

/**
 * The no-sign-in judge sandbox. Separate storage, separate session, its own
 * four-cut episode. `startSandbox()` resets it so every visit opens on the same
 * documented state.
 */
export const sandboxApi = createLocalApi({
  storageKey: 'cutproof.sandbox.v1',
  samples: [JUDGE_SANDBOX],
  sandboxSession: { id: 'judge-demo', email: 'judge@cutproof.demo', name: 'Hackathon judge' },
})
