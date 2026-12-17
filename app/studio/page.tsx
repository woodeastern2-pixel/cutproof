'use client'

import { useCallback, useEffect, useMemo, useState } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { Brand } from '@/components/Brand'
import {
  IconAlert,
  IconArrowRight,
  IconChain,
  IconCheck,
  IconExternal,
  IconFilm,
  IconLink,
  IconLock,
  IconPlus,
  IconShield,
  IconSparkles,
  IconWallet,
} from '@/components/Icons'
import { CutCard } from '@/components/studio/CutCard'
import { CutDrawer } from '@/components/studio/CutDrawer'
import { EditBudgetModal } from '@/components/studio/EditBudgetModal'
import { NewCutModal } from '@/components/studio/NewCutModal'
import { NewProjectModal } from '@/components/studio/NewProjectModal'
import { PublishModal } from '@/components/studio/PublishModal'
import { isDemoMode, sandboxApi, studioApi } from '@/lib/studio-api'
import { budgetState, countDuplicateRisks, findDuplicateHits, nextCutNo, statusCounts, sumBilled } from '@/lib/domain'
import {
  creditsToUsd,
  formatUsd,
} from '@/lib/pricing'
import { forecastRuns } from '@/lib/cost-guard'
import {
  STATUS_LABELS,
  STATUS_ORDER,
  daysUntil,
  eventLabel,
  formatNumber,
  formatTimeShort,
  kindLabel,
  userFacingError,
} from '@/lib/format'
import { shortHash, verifyProofChain, type ChainVerification } from '@/lib/hash'
import type { MediaAttachment } from '@/lib/media'
import type {
  CreateProjectInput,
  CutInput,
  CutPatch,
  CutStatus,
  GenerationRunInput,
  ProjectDetail,
  ProjectPrivatePatch,
  ProjectSummary,
  StudioUser,
} from '@/lib/types'

type Filter = 'all' | CutStatus

/**
 * The studio board. `sandbox` switches to the no-sign-in judge workspace
 * (`/demo`): same UI, separate local store, four-cut sample episode, and a
 * banner with a reset button so every judge starts from the same state.
 */
export default function StudioPage({ sandbox = false }: { sandbox?: boolean }) {
  const router = useRouter()
  const api = sandbox ? sandboxApi : studioApi
  const [user, setUser] = useState<StudioUser | null>(null)
  const [booting, setBooting] = useState(true)
  const [projects, setProjects] = useState<ProjectSummary[]>([])
  const [activeId, setActiveId] = useState<number | null>(null)
  const [detail, setDetail] = useState<ProjectDetail | null>(null)
  const [detailLoading, setDetailLoading] = useState(false)
  const [tick, setTick] = useState(0)
  const [filter, setFilter] = useState<Filter>('all')
  const [activeCutId, setActiveCutId] = useState<number | null>(null)
  const [chain, setChain] = useState<ChainVerification | null>(null)

  const [newProjectOpen, setNewProjectOpen] = useState(false)
  const [newCutOpen, setNewCutOpen] = useState(false)
  const [publishOpen, setPublishOpen] = useState(false)
  const [budgetOpen, setBudgetOpen] = useState(false)
  const [sampleBusy, setSampleBusy] = useState(false)

  const [toast, setToast] = useState<string | null>(null)
  const [globalError, setGlobalError] = useState<string | null>(null)
  const [resetting, setResetting] = useState(false)
  const [sandboxReady, setSandboxReady] = useState(false)

  const notify = useCallback((message: string) => setToast(message), [])

  useEffect(() => {
    if (!toast) return
    const timer = window.setTimeout(() => setToast(null), 3600)
    return () => window.clearTimeout(timer)
  }, [toast])

  const reload = useCallback(async (preferId?: number) => {
    const list = await api.loadStudio()
    setProjects(list)
    setActiveId((previous) => {
      if (preferId && list.some((item) => item.project.id === preferId)) return preferId
      if (previous && list.some((item) => item.project.id === previous)) return previous
      return list[0]?.project.id ?? null
    })
    setTick((value) => value + 1)
  }, [api])

  useEffect(() => {
    let alive = true
    ;(async () => {
      try {
        if (sandbox) {
          if (!sandboxApi.isSeeded()) await sandboxApi.startSandbox()
          if (alive) setSandboxReady(true)
        }
        const session = await api.getSession()
        if (!session) {
          router.replace('/')
          return
        }
        if (!alive) return
        setUser(session)
        await reload()
      } catch (err) {
        if (alive) setGlobalError(userFacingError(err))
      } finally {
        if (alive) setBooting(false)
      }
    })()
    return () => {
      alive = false
    }
  }, [router, reload, sandbox, api])

  useEffect(() => {
    if (!activeId) {
      setDetail(null)
      setChain(null)
      return
    }
    let alive = true
    setDetailLoading(true)
    setChain(null)
    api
      .loadProject(activeId)
      .then(async (loaded) => {
        if (!alive) return
        setDetail(loaded)
        setDetailLoading(false)
        if (loaded) {
          const verified = await verifyProofChain(loaded.events)
          if (alive) setChain(verified)
        }
      })
      .catch((err) => {
        if (!alive) return
        setDetailLoading(false)
        setGlobalError(userFacingError(err))
      })
    return () => {
      alive = false
    }
  }, [activeId, tick, api])

  useEffect(() => {
    setFilter('all')
    setActiveCutId(null)
  }, [activeId])

  const activeCut = useMemo(
    () => detail?.cuts.find((cut) => cut.id === activeCutId) ?? null,
    [detail, activeCutId],
  )

  const counts = useMemo(() => statusCounts(detail?.cuts ?? []), [detail])
  const billed = useMemo(() => sumBilled(detail?.cuts ?? []), [detail])
  const budget = detail ? budgetState(detail.private.budget_credits, billed) : null
  const duplicateRisks = useMemo(
    () => (detail ? countDuplicateRisks(detail.cuts) : 0),
    [detail],
  )
  const filteredCuts = useMemo(() => {
    if (!detail) return []
    return detail.cuts.filter((cut) => filter === 'all' || cut.status === filter)
  }, [detail, filter])

  const forecast = useMemo(() => {
    if (!detail) return null
    return forecastRuns(detail.cuts, detail.private.budget_credits, detail.private.credit_usd_cents)
  }, [detail])

  const publicPath = detail?.project.public_slug ? `/proof/${detail.project.public_slug}` : ''

  async function handleResetSandbox() {
    setResetting(true)
    setGlobalError(null)
    try {
      await sandboxApi.resetSandbox()
      setDetail(null)
      await reload()
      notify('Sandbox reset to the four-cut sample episode.')
    } catch (err) {
      setGlobalError(userFacingError(err))
    } finally {
      setResetting(false)
    }
  }

  async function handleSignOut() {
    try {
      await api.signOut()
      router.replace('/')
    } catch (err) {
      setGlobalError(userFacingError(err))
    }
  }

  async function handleCreateProject(input: CreateProjectInput) {
    const project = await api.createProject(input)
    setNewProjectOpen(false)
    await reload(project.id)
    notify(`Project “${project.title}” opened.`)
  }

  async function handleLoadSample() {
    setGlobalError(null)
    setSampleBusy(true)
    try {
      const project = await api.loadSampleStudio()
      const list = await api.loadStudio()
      setProjects(list)
      setActiveId(project?.id ?? list[0]?.project.id ?? null)
      setTick((value) => value + 1)
      notify('Sample studio loaded: EP08 · Rooftop Reunion')
    } catch (err) {
      setGlobalError(userFacingError(err))
    } finally {
      setSampleBusy(false)
    }
  }

  async function handleCreateCut(input: CutInput, options: { allowDuplicate?: boolean }) {
    if (!detail) throw new Error('No active project.')
    const projectId = detail.project.id
    const cut = await api.createCut(projectId, input, options)
    setNewCutOpen(false)
    await reload(projectId)
    setActiveCutId(cut.id)
    notify(
      options.allowDuplicate
        ? `Cut ${String(cut.cut_no).padStart(2, '0')} saved as a draft — duplicate guard still blocks generation.`
        : `Cut ${String(cut.cut_no).padStart(2, '0')} added to the board.`,
    )
    return cut
  }

  async function handleStartGeneration(cutId: number, provider?: string) {
    const cut = await api.startGeneration(cutId, {
      provider: (provider as never) || undefined,
    })
    await reload()
    notify(
      `Credit locked for Cut ${String(cut.cut_no).padStart(2, '0')} · ${cut.credit_cost} credits committed. Attach the rendered file when it is ready.`,
    )
  }

  /**
   * Two steps, in this order, always: the credit lock (one conditional DB
   * update) then the model call. A failed run leaves the cut defective with the
   * provider's reason, never stuck in `generating`.
   */
  async function handleRunGeneration(cutId: number, input: GenerationRunInput) {
    const projectId = detail?.project.id
    const locked = await api.startGeneration(cutId, { provider: input.provider })
    try {
      const result = await api.runGeneration(cutId, input)
      await reload(projectId)
      notify(
        result.simulated
          ? `Sandbox generation finished for Cut ${String(locked.cut_no).padStart(2, '0')} · SHA-256 ${shortHash(result.sha256, 10)}… · in review.`
          : `${result.provider} finished Cut ${String(locked.cut_no).padStart(2, '0')} · SHA-256 ${shortHash(result.sha256, 10)}… · ${result.storage === 's3' ? 'stored in S3' : 'digest recorded'} · in review.`,
      )
    } catch (error) {
      await reload(projectId)
      throw error
    }
  }

  async function handleUploadMedia(attachment: MediaAttachment, file: Blob): Promise<MediaAttachment> {
    if (!detail) throw new Error('No active project.')
    const stored = await api.uploadOriginal(
      detail.project.id,
      {
        sha256: attachment.sha256,
        filename: attachment.filename,
        size_bytes: attachment.size_bytes,
        mime_type: attachment.mime_type,
        storage_key: attachment.storage_key,
        preview: attachment.preview,
      },
      file,
    )
    return {
      ...attachment,
      storage_key: stored.attachment.storage_key,
    }
  }

  async function handleSetStatus(cutId: number, status: CutStatus, defectNote?: string) {
    const cut = await api.setCutStatus(cutId, status, defectNote)
    await reload()
    notify(`Cut ${String(cut.cut_no).padStart(2, '0')} → ${STATUS_LABELS[status]}.`)
  }

  async function handleUpdateCut(cutId: number, patch: CutPatch) {
    const cut = await api.updateCut(cutId, patch)
    await reload()
    notify(
      patch.media !== undefined
        ? patch.media
          ? `Media fingerprinted for Cut ${String(cut.cut_no).padStart(2, '0')} · SHA-256 ${shortHash(patch.media.sha256, 10)}…`
          : `Media removed from Cut ${String(cut.cut_no).padStart(2, '0')}.`
        : patch.include_in_proof !== undefined
          ? `Cut ${String(cut.cut_no).padStart(2, '0')} ${patch.include_in_proof ? 'included in' : 'hidden from'} the public proof.`
          : `Cut ${String(cut.cut_no).padStart(2, '0')} updated.`,
    )
  }

  async function handleDeleteCut(cutId: number) {
    await api.deleteCut(cutId)
    await reload()
    notify('Cut deleted. A cut.deleted event was appended to the chain.')
  }

  async function handlePublish(summary: string, slug: string) {
    if (!detail) return
    await api.publishProject(detail.project.id, true, { summary, slug })
    await reload(detail.project.id)
    notify('Proof page is live.')
  }

  async function handleUnpublish() {
    if (!detail) return
    await api.publishProject(detail.project.id, false)
    await reload(detail.project.id)
    notify('Proof page unpublished.')
  }

  async function handleSaveBudget(patch: ProjectPrivatePatch) {
    if (!detail) return
    await api.updateProjectPrivate(detail.project.id, patch)
    setBudgetOpen(false)
    await reload(detail.project.id)
    notify('Budget updated.')
  }

  if (booting) {
    return (
      <div className="studio-booting">
        <Brand />
        <p>Opening your studio…</p>
      </div>
    )
  }

  const dueDays = detail ? daysUntil(detail.private.due_date) : null

  return (
    <div className="studio-shell">
      <header className="studio-top">
        <Brand />
        <div className="studio-top-crumb">
          <span className="tag">STUDIO</span>
          {detail && <span className="crumb-title">{detail.project.title}</span>}
        </div>
        <div className="studio-top-right">
          {sandbox ? (
            <span className="mode-pill mode-demo">
              <span className="mode-dot" />
              Judge sandbox
            </span>
          ) : (
            <span className={`mode-pill ${isDemoMode ? 'mode-demo' : 'mode-live'}`}>
              <span className="mode-dot" />
              {isDemoMode ? 'Browser demo' : 'Amplify Gen 3 live'}
            </span>
          )}
          {sandbox && (
            <button
              type="button"
              className="btn btn-mini btn-ghost"
              onClick={handleResetSandbox}
              disabled={resetting}
            >
              {resetting ? 'Resetting…' : 'Reset sandbox'}
            </button>
          )}
          {user && (
            <div className="user-chip">
              <span className="avatar">{(user.name || user.email || 'S').slice(0, 1).toUpperCase()}</span>
              <span className="user-meta">
                <strong>{user.name}</strong>
                <small>{user.email}</small>
              </span>
            </div>
          )}
          {sandbox ? (
            <Link className="btn btn-mini btn-ghost" href="/">
              Exit demo
            </Link>
          ) : (
            <button type="button" className="btn btn-mini btn-ghost" onClick={handleSignOut}>
              Sign out
            </button>
          )}
        </div>
      </header>

      <div className="studio-layout">
        <aside className="sidebar">
          <div className="sidebar-head">
            <p className="kicker">PROJECTS</p>
            <button
              type="button"
              className="icon-btn icon-btn-lime"
              onClick={() => setNewProjectOpen(true)}
              aria-label="New project"
              title="New project"
            >
              <IconPlus />
            </button>
          </div>

          {projects.length === 0 ? (
            <p className="sidebar-empty">No projects yet.</p>
          ) : (
            <nav className="project-list" aria-label="Projects">
              {projects.map((summary) => {
                const state = budgetState(summary.private.budget_credits, summary.billedCredits)
                return (
                  <button
                    type="button"
                    key={summary.project.id}
                    className={`project-item ${activeId === summary.project.id ? 'active' : ''}`}
                    onClick={() => setActiveId(summary.project.id)}
                  >
                    <span className="project-item-top">
                      <span className="project-kind">{kindLabel(summary.project.kind)}</span>
                      {summary.project.is_public && (
                        <span className="project-live">
                          <IconLink width={12} height={12} /> PROOF LIVE
                        </span>
                      )}
                    </span>
                    <strong>{summary.project.title}</strong>
                    <span className="project-item-stats">
                      <span className="mono">
                        {summary.billedCredits} / {summary.private.budget_credits} cr
                      </span>
                      <span className="mono">{state.percent}%</span>
                    </span>
                    <span className={`mini-bar mini-bar-${state.level}`}>
                      <i style={{ width: `${Math.min(100, state.percent)}%` }} />
                    </span>
                    {summary.duplicateRiskCount > 0 && (
                      <span className="project-risk">
                        <IconShield width={12} height={12} /> {summary.duplicateRiskCount} duplicate risk
                      </span>
                    )}
                  </button>
                )
              })}
            </nav>
          )}

          <div className="sidebar-boundary">
            <div className="boundary-head">
              <IconLock width={15} height={15} />
              <span>DATA BOUNDARY</span>
            </div>
            <p className="boundary-title">Private board. Public proof.</p>
            <ul>
              <li>Full prompts: owner-only RLS</li>
              <li>Proof page: public rows only</li>
              <li>Chain: append-only DB triggers</li>
            </ul>
            <span className="boundary-mode">
              {isDemoMode
                ? 'Demo adapter · browser storage'
                : 'Amplify Data API · PostgREST + RLS'}
            </span>
          </div>
        </aside>

        <main className="studio-main">
          {sandbox && sandboxReady && (
            <div className="sandbox-banner">
              <div>
                <strong>Interactive judge demo · no account needed</strong>
                <p>
                  A four-cut vertical episode with real SHA-256 media digests, a duplicate draft, a live
                  client sign-off, and a verifiable certificate. Everything runs in this browser tab.
                </p>
              </div>
              {detail?.project.public_slug && (
                <a
                  className="btn btn-ghost btn-mini"
                  href={`/proof/${detail.project.public_slug}`}
                  target="_blank"
                  rel="noreferrer"
                >
                  Open proof &amp; certificate <IconExternal width={14} height={14} />
                </a>
              )}
            </div>
          )}

          {globalError && (
            <div className="form-error global-error" role="alert">
              <IconAlert width={16} height={16} />
              <span>{globalError}</span>
              <button type="button" className="link-btn" onClick={() => setGlobalError(null)}>
                Dismiss
              </button>
            </div>
          )}

          {detailLoading && !detail ? (
            <div className="studio-skeleton">
              <div className="skeleton skeleton-title" />
              <div className="skeleton skeleton-line" />
              <div className="kpi-grid">
                {[0, 1, 2, 3].map((index) => (
                  <div className="skeleton skeleton-kpi" key={index} />
                ))}
              </div>
              <div className="skeleton skeleton-board" />
            </div>
          ) : detail && budget ? (
            <>
              <header className="project-header">
                <div className="project-header-copy">
                  <p className="eyebrow">
                    <span className="eyebrow-dot" />
                    {kindLabel(detail.project.kind).toUpperCase()} · {detail.project.aspect_ratio} ·{' '}
                    {detail.private.due_date
                      ? dueDays !== null && dueDays < 0
                        ? `OVERDUE BY ${Math.abs(dueDays)}D`
                        : `${dueDays} DAYS TO DELIVERY`
                      : 'NO DUE DATE'}
                  </p>
                  <h1>{detail.project.title}</h1>
                  <p className="project-sub">
                    {detail.project.client_name || 'Independent production'}
                    {detail.project.is_public && detail.project.public_slug && (
                      <>
                        <span className="dot-sep">·</span>
                        <a href={publicPath} target="_blank" rel="noreferrer" className="inline-link">
                          Proof live <IconExternal width={13} height={13} />
                        </a>
                      </>
                    )}
                  </p>
                </div>
                <div className="project-actions">
                  <button
                    type="button"
                    className="btn btn-ghost"
                    onClick={() => setPublishOpen(true)}
                  >
                    <IconLink width={16} height={16} />
                    {detail.project.is_public ? 'Proof link' : 'Publish proof'}
                  </button>
                  <button
                    type="button"
                    className="btn btn-primary"
                    onClick={() => setNewCutOpen(true)}
                  >
                    <IconPlus width={17} height={17} />
                    New cut
                  </button>
                </div>
              </header>

              <section className="kpi-grid" aria-label="Project overview">
                <article className={`kpi-card kpi-budget kpi-${budget.level}`}>
                  <div className="kpi-head">
                    <span className="kpi-icon">
                      <IconWallet width={17} height={17} />
                    </span>
                    <span>CREDIT BUDGET</span>
                  </div>
                  <div className="kpi-value">
                    <strong>{formatNumber(billed)}</strong>
                    <span>/ {formatNumber(detail.private.budget_credits)} cr</span>
                  </div>
                  <div className={`meter meter-${budget.level}`}>
                    <i style={{ width: `${Math.min(100, budget.percent)}%` }} />
                  </div>
                  <p className="kpi-sub">
                    {budget.percent}% committed · {formatUsd(creditsToUsd(billed, detail.private.credit_usd_cents))}
                  </p>
                </article>

                <article className="kpi-card">
                  <div className="kpi-head">
                    <span className="kpi-icon kpi-icon-blue">
                      <IconFilm width={17} height={17} />
                    </span>
                    <span>CUTS ON BOARD</span>
                  </div>
                  <div className="kpi-value">
                    <strong>{detail.cuts.length}</strong>
                    <span>cuts</span>
                  </div>
                  <div className="status-strip" aria-hidden="true">
                    {STATUS_ORDER.map((status) =>
                      counts[status] > 0 ? (
                        <span
                          key={status}
                          className={`strip-seg strip-${status}`}
                          style={{ flexGrow: counts[status] }}
                          title={`${counts[status]} ${STATUS_LABELS[status]}`}
                        />
                      ) : null,
                    )}
                  </div>
                  <p className="kpi-sub">
                    {counts.approved} approved · {counts.review} review · {counts.generating} generating ·{' '}
                    {counts.defect} defect
                  </p>
                </article>

                <article className={`kpi-card ${duplicateRisks > 0 ? 'kpi-warm' : ''}`}>
                  <div className="kpi-head">
                    <span className="kpi-icon kpi-icon-warm">
                      <IconShield width={17} height={17} />
                    </span>
                    <span>DUPLICATE GUARD</span>
                  </div>
                  <div className="kpi-value">
                    <strong>{duplicateRisks > 0 ? `${duplicateRisks} flagged` : 'Active'}</strong>
                  </div>
                  <p className="kpi-sub">
                    {duplicateRisks > 0
                      ? 'Fingerprint already paid — generation blocked.'
                      : 'Fingerprint check runs before every credit is committed.'}
                  </p>
                </article>

                <article className="kpi-card">
                  <div className="kpi-head">
                    <span className="kpi-icon kpi-icon-lime">
                      <IconChain width={17} height={17} />
                    </span>
                    <span>PROOF CHAIN</span>
                  </div>
                  <div className="kpi-value">
                    <strong className={chain?.valid === false ? 'text-danger' : ''}>
                      {chain ? (chain.valid ? 'Verified' : 'Broken chain') : 'Checking…'}
                    </strong>
                  </div>
                  <p className="kpi-sub">
                    {detail.events.length} events · last {shortHash(chain?.lastHash ?? detail.events.at(-1)?.event_hash ?? '00000000', 10)}
                  </p>
                </article>
              </section>

              <div className="board-head">
                <div className="filter-tabs" role="tablist" aria-label="Filter cuts by status">
                  <button
                    type="button"
                    className={filter === 'all' ? 'active' : ''}
                    onClick={() => setFilter('all')}
                  >
                    All <span>{detail.cuts.length}</span>
                  </button>
                  {STATUS_ORDER.map((status) => (
                    <button
                      type="button"
                      key={status}
                      className={filter === status ? 'active' : ''}
                      onClick={() => setFilter(status)}
                    >
                      {STATUS_LABELS[status]} <span>{counts[status]}</span>
                    </button>
                  ))}
                </div>
                <span className="board-count mono">
                  {filteredCuts.length} shown
                </span>
              </div>

              {detail.cuts.length === 0 ? (
                <div className="empty-board">
                  <IconFilm width={28} height={28} />
                  <h3>No cuts yet</h3>
                  <p>Add the first storyboard cut to start tracking prompts, credits, and proof.</p>
                  <button type="button" className="btn btn-primary" onClick={() => setNewCutOpen(true)}>
                    <IconPlus width={16} height={16} /> Add first cut
                  </button>
                </div>
              ) : filteredCuts.length === 0 ? (
                <div className="empty-board">
                  <p>No cuts with status “{filter === 'all' ? 'all' : STATUS_LABELS[filter]}”.</p>
                  <button type="button" className="btn btn-ghost" onClick={() => setFilter('all')}>
                    Show all cuts
                  </button>
                </div>
              ) : (
                <div className="cut-grid">
                  {filteredCuts.map((cut) => {
                    const hit = findDuplicateHits(detail.cuts, cut.fingerprint, cut.id)[0]
                    return (
                      <CutCard
                        key={cut.id}
                        cut={cut}
                        aspectRatio={detail.project.aspect_ratio}
                        duplicateOf={hit ? { cut_no: hit.cut_no, billed_credits: hit.billed_credits } : undefined}
                        onClick={() => setActiveCutId(cut.id)}
                      />
                    )
                  })}
                </div>
              )}
            </>
          ) : (
            <section className="empty-studio">
              <div className="empty-studio-art" aria-hidden="true">
                <IconSparkles width={30} height={30} />
              </div>
              <p className="kicker">EMPTY STUDIO</p>
              <h1>Start your first production ledger.</h1>
              <p className="empty-lede">
                Track every AI cut, stop duplicate credit spend, and publish a proof page judges and
                clients can verify in one link.
              </p>
              <div className="empty-actions">
                <button type="button" className="btn btn-primary" onClick={handleLoadSample} disabled={sampleBusy}>
                  <IconSparkles width={17} height={17} />
                  {sampleBusy ? 'Building sample studio…' : 'Load the sample studio'}
                </button>
                <button type="button" className="btn btn-ghost" onClick={() => setNewProjectOpen(true)} disabled={sampleBusy}>
                  <IconPlus width={17} height={17} />
                  Create a blank project
                </button>
              </div>
              <ul className="empty-steps">
                <li>
                  <span>01</span> Load the sample: <strong>EP08 · Rooftop Reunion</strong> with a 120-credit budget.
                </li>
                <li>
                  <span>02</span> Try starting the duplicate draft — the guard blocks it before any credit is charged.
                </li>
                <li>
                  <span>03</span> Open the public proof link and inspect the SHA-256 chain.
                </li>
              </ul>
              {sampleBusy && (
                <p className="micro-copy empty-loading-note">
                  Creating the project, private prompt rows, cut events, status transitions, and proof publication through the Data API…
                </p>
              )}
            </section>
          )}
        </main>

        {detail && budget && (
          <aside className="rail" aria-label="Budget and proof status">
            <section className={`rail-card rail-budget rail-${budget.level}`}>
              <div className="rail-card-head">
                <span className="kpi-icon">
                  <IconWallet width={17} height={17} />
                </span>
                <h3>Credit budget</h3>
                <button type="button" className="link-btn" onClick={() => setBudgetOpen(true)}>
                  Edit
                </button>
              </div>
              <div className="rail-big">
                <strong>{detail.private.budget_credits - billed}</strong>
                <span>credits left</span>
              </div>
              <div className={`meter meter-${budget.level}`}>
                <i style={{ width: `${Math.min(100, budget.percent)}%` }} />
              </div>
              <div className="rail-row">
                <span>
                  <strong>{billed}</strong> committed
                </span>
                <span>
                  <strong>{detail.private.budget_credits}</strong> budget
                </span>
              </div>
              <div className="rail-row muted-row">
                <span>{budget.percent}% used</span>
                <span>{formatUsd(creditsToUsd(billed, detail.private.credit_usd_cents))}</span>
              </div>
              {budget.level === 'warning' && (
                <p className="rail-note rail-note-warn">
                  <IconAlert width={14} height={14} /> Near the cap. A duplicate attempt here would
                  waste real credits — guard is watching.
                </p>
              )}
              {budget.level === 'over' && (
                <p className="rail-note rail-note-over">
                  <IconAlert width={14} height={14} /> Over budget by {Math.abs(budget.remaining)} credits.
                </p>
              )}
            </section>

            <section className="rail-card">
              <div className="rail-card-head">
                <span className="kpi-icon kpi-icon-warm">
                  <IconShield width={17} height={17} />
                </span>
                <h3>Duplicate guard</h3>
                <span className="live-tag">ON</span>
              </div>
              <ul className="guard-list">
                <li>
                  <IconCheck width={14} height={14} />
                  <span>
                    <strong>Fingerprint</strong> prompt + model + resolution + duration + seed/refs
                  </span>
                </li>
                <li>
                  <IconCheck width={14} height={14} />
                  <span>
                    <strong>Idempotent start</strong> conditional status update blocks double-clicks
                  </span>
                </li>
                <li>
                  <IconCheck width={14} height={14} />
                  <span>
                    <strong>Budget gate</strong> checks remaining credits before committing
                  </span>
                </li>
              </ul>
              <p className="rail-footnote">
                {duplicateRisks > 0
                  ? `${duplicateRisks} draft${duplicateRisks === 1 ? '' : 's'} share a fingerprint with a paid cut. Starting ${duplicateRisks === 1 ? 'it' : 'them'} is blocked.`
                  : 'No draft currently matches a paid cut fingerprint.'}
              </p>
            </section>

            <section className="rail-card">
              <div className="rail-card-head">
                <span className="kpi-icon kpi-icon-warm">
                  <IconWallet width={17} height={17} />
                </span>
                <h3>Hard-cap forecast</h3>
                <span className={`chain-tag ${forecast?.fits ? 'ok' : 'bad'}`}>
                  {forecast?.fits ? 'FITS' : 'OVER'}
                </span>
              </div>
              {forecast && forecast.rows.length > 0 ? (
                <>
                  <ul className="forecast-list">
                    {forecast.rows.map((row) => (
                      <li key={row.cutId} className={`forecast-row forecast-${row.level}`}>
                        <span className="mono forecast-cut">C{String(row.cutNo).padStart(2, '0')}</span>
                        <span className="forecast-title">{row.title}</span>
                        <span className="mono forecast-credits">{row.credits} cr</span>
                      </li>
                    ))}
                  </ul>
                  <p className="rail-footnote">
                    {forecast.totalCredits} credits across {forecast.rows.length} pending cut
                    {forecast.rows.length === 1 ? '' : 's'} · {Math.max(0, budget?.remaining ?? 0)} left in the cap.
                    {!forecast.fits && ' At least one run is blocked before spend.'}
                  </p>
                </>
              ) : (
                <p className="rail-footnote rail-footnote-top">
                  Every cut is already generated. A new draft will be forecast against the remaining cap here.
                </p>
              )}
            </section>

            <section className="rail-card">
              <div className="rail-card-head">
                <span className="kpi-icon kpi-icon-lime">
                  <IconLink width={17} height={17} />
                </span>
                <h3>Public proof</h3>
                <span className={`public-tag ${detail.project.is_public ? 'live' : ''}`}>
                  {detail.project.is_public ? 'LIVE' : 'PRIVATE'}
                </span>
              </div>
              {detail.project.is_public && detail.project.public_slug ? (
                <>
                  <p className="rail-slug mono">/proof/{detail.project.public_slug}</p>
                  <div className="rail-actions">
                    <a
                      className="btn btn-primary btn-mini"
                      href={publicPath}
                      target="_blank"
                      rel="noreferrer"
                    >
                      <IconExternal width={14} height={14} /> Open proof
                    </a>
                    <button type="button" className="btn btn-ghost btn-mini" onClick={() => setPublishOpen(true)}>
                      <IconLink width={14} height={14} /> Share link
                    </button>
                  </div>
                  <p className="rail-footnote">
                    Read-only. Full prompts and budget stay behind PostgreSQL RLS.
                  </p>
                </>
              ) : (
                <>
                  <p className="rail-footnote rail-footnote-top">
                    Publish a read-only page for a contest or client. Only included cuts and the hash
                    chain are exposed.
                  </p>
                  <button
                    type="button"
                    className="btn btn-primary btn-wide btn-mini"
                    onClick={() => setPublishOpen(true)}
                  >
                    <IconLink width={15} height={15} /> Publish proof page
                  </button>
                </>
              )}
            </section>

            <section className="rail-card">
              <div className="rail-card-head">
                <span className="kpi-icon kpi-icon-blue">
                  <IconChain width={17} height={17} />
                </span>
                <h3>Chain of custody</h3>
                <span className={`chain-tag ${chain?.valid ? 'ok' : chain ? 'bad' : ''}`}>
                  {chain ? (chain.valid ? 'VERIFIED' : 'BROKEN') : '…'}
                </span>
              </div>
              <ol className="event-list">
                {detail.events
                  .slice(-4)
                  .reverse()
                  .map((event) => (
                    <li key={event.id}>
                      <span className={`event-dot event-${event.event_type.split('.')[0]}`} />
                      <div>
                        <strong>{eventLabel(event.event_type)}</strong>
                        <span className="event-meta mono">
                          {event.created_at ? formatTimeShort(event.created_at) : ''} ·{' '}
                          {shortHash(event.event_hash, 8)}
                        </span>
                      </div>
                    </li>
                  ))}
              </ol>
              {publicPath && detail.project.is_public && (
                <a className="rail-link" href={publicPath} target="_blank" rel="noreferrer">
                  See the full chain <IconArrowRight width={14} height={14} />
                </a>
              )}
            </section>
          </aside>
        )}
      </div>

      <NewProjectModal
        open={newProjectOpen}
        onClose={() => setNewProjectOpen(false)}
        onSubmit={handleCreateProject}
      />

      {detail && (
        <>
          <NewCutModal
            open={newCutOpen}
            onClose={() => setNewCutOpen(false)}
            project={detail.project}
            creditUsdCents={detail.private.credit_usd_cents}
            existingCuts={detail.cuts}
            nextNo={nextCutNo(detail.cuts)}
            budget={detail.private.budget_credits}
            spent={billed}
            onSubmit={handleCreateCut}
          />
          <CutDrawer
            cut={activeCut}
            detail={detail}
            onClose={() => setActiveCutId(null)}
            onStartGeneration={handleStartGeneration}
            onRunGeneration={handleRunGeneration}
            onUploadMedia={handleUploadMedia}
            sandbox={sandbox}
            onSetStatus={handleSetStatus}
            onUpdateCut={handleUpdateCut}
            onDeleteCut={handleDeleteCut}
          />
          <PublishModal
            open={publishOpen}
            project={detail.project}
            onClose={() => setPublishOpen(false)}
            onPublish={handlePublish}
            onUnpublish={handleUnpublish}
          />
          <EditBudgetModal
            open={budgetOpen}
            onClose={() => setBudgetOpen(false)}
            budget={detail.private.budget_credits}
            centsPer100={detail.private.credit_usd_cents}
            dueDate={detail.private.due_date}
            notes={detail.private.notes}
            spent={billed}
            onSave={handleSaveBudget}
          />
        </>
      )}

      {toast && (
        <div className="toast" role="status" aria-live="polite">
          <IconCheck width={16} height={16} />
          <span>{toast}</span>
        </div>
      )}
    </div>
  )
}
