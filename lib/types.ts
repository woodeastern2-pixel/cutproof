export type CutStatus = 'draft' | 'generating' | 'review' | 'approved' | 'defect'

export type ProjectKind = 'short-drama' | 'webtoon' | 'ad' | 'other'

export type AspectRatio = '9:16' | '16:9' | '1:1' | '4:5'

export type ModelId =
  | 'seedance-2.5-flash'
  | 'seedance-2.0-mini'
  | 'kling-1.6'
  | 'kling-2.1-pro'
  | 'runway-gen4-turbo'
  | 'nano-banana'
  | 'veo-3-fast'
  | 'manual'

export type ResolutionId = '480p' | '720p' | '1080p'

export type EventType =
  | 'project.created'
  | 'proof.published'
  | 'proof.unpublished'
  | 'cut.created'
  | 'cut.updated'
  | 'cut.deleted'
  | 'generation.started'
  | 'generation.completed'
  | 'generation.failed'
  | 'cut.review_ready'
  | 'cut.approved'
  | 'cut.defect_flagged'
  | 'media.attached'
  | 'review.submitted'

export type StudioUser = {
  id: string
  email: string
  name: string
}

export type Project = {
  id: number
  owner_id: string
  title: string
  client_name: string
  kind: ProjectKind
  aspect_ratio: AspectRatio
  is_public: boolean
  public_slug: string | null
  proof_summary: string
  published_at: string | null
  created_at: string
  updated_at: string
}

export type ProjectPrivate = {
  project_id: number
  budget_credits: number
  credit_usd_cents: number
  due_date: string | null
  notes: string
}

/**
 * Media provenance recorded on a public-safe cut row. The digest is the real
 * SHA-256 of the delivered file; the preview is a bounded thumbnail data URL.
 */
export type MediaColumns = {
  media_sha256: string | null
  media_filename: string
  media_size_bytes: number
  media_mime_type: string
  media_storage_key: string
  media_preview: string
}

/**
 * Where the delivered file came from. '' means the cut was recorded before this
 * column existed or the file was attached by hand.
 */
export type GenerationProviderId =
  | ''
  | 'bedrock'
  | 'byok-openai'
  | 'byok-fal'
  | 'byok-webhook'
  | 'demo'
  | 'manual'

export type Cut = MediaColumns & {
  id: number
  project_id: number
  owner_id: string
  cut_no: number
  title: string
  model: ModelId
  resolution: ResolutionId
  duration_sec: number
  credit_cost: number
  billed_credits: number
  attempt_count: number
  status: CutStatus
  prompt_excerpt: string
  prompt_hash: string
  fingerprint: string
  include_in_proof: boolean
  defect_note: string
  generation_provider: GenerationProviderId
  created_at: string
  updated_at: string
}

/** Owner-only record of one generation run. Never publicly readable. */
export type CutGeneration = {
  cut_id: number
  project_id: number
  owner_id: string
  provider: Exclude<GenerationProviderId, ''>
  model_id: string
  job_id: string
  output_sha256: string | null
  storage_key: string
  started_at: string
  finished_at: string | null
  error_code: string
  error_note: string
}

export type GenerationRunInput = {
  provider: Exclude<GenerationProviderId, '' | 'manual'>
  /** BYOK only. Held in memory in the browser, sent per request, never stored. */
  apiKey?: string
  webhookUrl?: string
  falModel?: string
  seed?: number
}

export type GenerationRunResult = {
  provider: Exclude<GenerationProviderId, '' | 'manual'>
  storage: 's3' | 'local'
  simulated: boolean
  note: string
  sha256: string
  filename: string
  mimeType: string
  sizeBytes: number
  storageKey: string
  downloadUrl: string | null
  jobId: string
  modelId: string
}

export type ReviewStatus = 'approved' | 'revision_requested'

/** A client or contest sign-off. Append-only: no update or delete exists. */
export type ClientReview = {
  id: number
  project_id: number
  cut_id: number | null
  owner_id: string
  reviewer_name: string
  reviewer_org: string
  status: ReviewStatus
  comment: string
  created_at: string
}

export type ReviewInput = {
  project_id: number
  cut_id: number | null
  reviewer_name: string
  reviewer_org: string
  status: ReviewStatus
  comment: string
  /** Proof slug, when submitting from a public page (routes local stores). */
  slug?: string
}

export type CutPrivate = {
  cut_id: number
  project_id: number
  prompt: string
  negative_prompt: string
  seed_label: string
  ref_label: string
  notes: string
}

export type CutWithPrivate = Cut & {
  private: CutPrivate
}

export type ProofEventPayload = {
  cut_no?: number
  title?: string
  kind?: string
  aspect_ratio?: string
  model?: string
  resolution?: string
  duration_sec?: number
  credit_cost?: number
  billed_credits?: number
  status?: string
  previous_status?: string
  attempt_count?: number
  prompt_hash?: string
  fingerprint?: string
  defect_note?: string
  include_in_proof?: boolean
  public_slug?: string | null
  media_sha256?: string
  media_filename?: string
  media_size_bytes?: number
  media_mime_type?: string
  reviewer_name?: string
  reviewer_org?: string
  comment?: string
  [key: string]: unknown
}

export type ProofEvent = {
  id: number
  project_id: number
  owner_id?: string
  cut_id: number | null
  event_type: EventType
  payload: ProofEventPayload
  prev_hash: string
  event_hash: string
  digest_input: string
  created_at: string
}

export type ProjectSummary = {
  project: Project
  private: ProjectPrivate
  totalCuts: number
  billedCredits: number
  approvedCuts: number
  reviewCuts: number
  generatingCuts: number
  defectCuts: number
  draftCuts: number
  duplicateRiskCount: number
}

export type ProjectDetail = {
  project: Project
  private: ProjectPrivate
  cuts: CutWithPrivate[]
  events: ProofEvent[]
}

export type PublicProject = Pick<
  Project,
  | 'id'
  | 'title'
  | 'client_name'
  | 'kind'
  | 'aspect_ratio'
  | 'is_public'
  | 'public_slug'
  | 'proof_summary'
  | 'published_at'
  | 'created_at'
>

export type PublicProof = {
  project: PublicProject
  cuts: Cut[]
  events: ProofEvent[]
  reviews: ClientReview[]
}

export type CreateProjectInput = {
  title: string
  client_name: string
  kind: ProjectKind
  aspect_ratio: AspectRatio
  budget_credits: number
  credit_usd_cents: number
  due_date: string | null
  proof_summary: string
  notes: string
}

export type ProjectPatch = {
  title?: string
  client_name?: string
  kind?: ProjectKind
  aspect_ratio?: AspectRatio
  proof_summary?: string
}

export type ProjectPrivatePatch = {
  budget_credits?: number
  credit_usd_cents?: number
  due_date?: string | null
  notes?: string
}

export type CutInput = {
  cut_no?: number
  title: string
  prompt: string
  negative_prompt: string
  model: ModelId
  resolution: ResolutionId
  duration_sec: number
  seed_label: string
  ref_label: string
  notes: string
  include_in_proof: boolean
  credit_cost?: number
  media?: CutMediaInput | null
}

export type CutMediaInput = {
  sha256: string
  filename: string
  size_bytes: number
  mime_type: string
  storage_key: string
  preview?: string
}

export type CutPatch = {
  title?: string
  prompt?: string
  negative_prompt?: string
  notes?: string
  model?: ModelId
  resolution?: ResolutionId
  duration_sec?: number
  seed_label?: string
  ref_label?: string
  credit_cost?: number
  include_in_proof?: boolean
  defect_note?: string
  /** Attach a generated file; `null` clears the recorded media. */
  media?: CutMediaInput | null
}

export type DuplicateHit = {
  id: number
  cut_no: number
  title: string
  status: CutStatus
  billed_credits: number
}

export type ErrorCode =
  | 'AUTH'
  | 'VALIDATION'
  | 'NOT_FOUND'
  | 'DUPLICATE_BLOCKED'
  | 'BUDGET_EXCEEDED'
  | 'ALREADY_GENERATING'
  | 'INVALID_STATE'
  | 'CONFLICT'
  | 'UNKNOWN'

export class StudioError extends Error {
  code: ErrorCode
  duplicateOf?: DuplicateHit
  remaining?: number

  constructor(
    code: ErrorCode,
    message: string,
    extra?: { duplicateOf?: DuplicateHit; remaining?: number },
  ) {
    super(message)
    this.name = 'StudioError'
    this.code = code
    this.duplicateOf = extra?.duplicateOf
    this.remaining = extra?.remaining
  }
}

export interface StudioApi {
  readonly mode: 'amplify' | 'demo'
  getSession(): Promise<StudioUser | null>
  signIn(email: string, password: string): Promise<StudioUser>
  signUp(email: string, password: string, name: string): Promise<StudioUser>
  signOut(): Promise<void>
  loadStudio(): Promise<ProjectSummary[]>
  loadProject(projectId: number): Promise<ProjectDetail | null>
  createProject(input: CreateProjectInput): Promise<Project>
  updateProject(projectId: number, patch: ProjectPatch): Promise<Project>
  updateProjectPrivate(projectId: number, patch: ProjectPrivatePatch): Promise<void>
  publishProject(
    projectId: number,
    isPublic: boolean,
    options?: { summary?: string; slug?: string },
  ): Promise<Project>
  loadSampleStudio(): Promise<Project | null>
  createCut(
    projectId: number,
    input: CutInput,
    options?: { allowDuplicate?: boolean },
  ): Promise<Cut>
  updateCut(cutId: number, patch: CutPatch): Promise<Cut>
  deleteCut(cutId: number): Promise<void>
  startGeneration(
    cutId: number,
    options?: { provider?: Exclude<GenerationProviderId, ''>; modelId?: string },
  ): Promise<Cut>
  /**
   * Run the model for a cut that is already locked in `generating`. The live
   * adapter calls /api/generate (server-side provider, S3 write, DB completion);
   * the demo adapter simulates deterministically over the bundled sample files.
   */
  runGeneration(cutId: number, input: GenerationRunInput): Promise<GenerationRunResult>
  loadGeneration(cutId: number): Promise<CutGeneration | null>
  /** The Better Auth JWT, for route handlers. Null in the browser-local demo. */
  getAuthToken(): Promise<string | null>
  /** Upload an original file to S3 when configured; otherwise keep the local key. */
  uploadOriginal(
    projectId: number,
    attachment: CutMediaInput,
    file: Blob,
  ): Promise<{ attachment: CutMediaInput; storage: 's3' | 'local'; reason?: string }>
  setCutStatus(cutId: number, status: CutStatus, defectNote?: string): Promise<Cut>
  loadPublicProof(slug: string): Promise<PublicProof | null>
  submitReview(input: ReviewInput): Promise<ClientReview>
}
