/**
 * The published proof page.
 *
 * Reads the ledger the site ships (or the sealed copy a visitor published in this
 * browser), recomputes every link of the SHA-256 chain here, and lets a client drop
 * the file they received to check it against the digest the ledger recorded.
 */
import { loadStudio, sha256File, stableStringify, verifyChain } from './studio-core.js'

const STATUS_LABEL = {
  draft: 'Draft',
  generating: 'Generating',
  review: 'In review',
  approved: 'Approved',
  defect: 'Defect',
}

const STATUS_CLASS = {
  draft: 'grey',
  generating: 'blue',
  review: 'amber',
  approved: 'lime',
  defect: 'coral',
}

function esc(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
}

function short(hash, length = 16) {
  return hash ? `${String(hash).slice(0, length)}…` : '—'
}

function kpi(value, label, sub) {
  return `<div class="kpi"><span class="kpi-value">${esc(value)}</span><span class="kpi-label">${esc(
    label,
  )}</span><span class="kpi-sub">${esc(sub)}</span></div>`
}

async function main() {
  const params = new URLSearchParams(location.search)
  const requested = params.get('slug')
  let studio
  try {
    studio = await loadStudio()
  } catch (error) {
    document.getElementById('proof-title').textContent = 'This proof could not be read'
    document.getElementById('chain-state').textContent =
      error instanceof Error ? error.message : 'The ledger is unavailable.'
    return
  }

  const state = studio.state()
  const episode = state.episode
  if (requested && requested !== episode.slug) {
    document.getElementById('proof-title').textContent = 'No proof with that name'
    document.getElementById('proof-summary').textContent =
      `This site publishes one sample proof, for "${episode.slug}". Nothing is stored for "${requested}".`
    document.getElementById('chain-state').textContent = 'Not found'
    return
  }
  if (!episode.published) {
    document.getElementById('chain-state').textContent = 'This episode is not published.'
  }

  document.title = `CutProof · ${episode.title}`
  document.getElementById('proof-title').textContent = episode.title
  document.getElementById('proof-summary').textContent = episode.summary
  document.getElementById('proof-meta').textContent = `${episode.client} · ${episode.aspect_ratio} · due ${
    episode.due_date
  } · published ${studio.project.published_at ?? '—'}`

  const included = state.cuts.filter((cut) => cut.include_in_proof)
  document.getElementById('proof-kpis').innerHTML = [
    kpi(String(included.length), 'cuts on this proof', `of ${state.cuts.length} on the episode`),
    kpi(String(state.credits.committed), 'credits committed', `of ${state.credits.budget} budgeted`),
    kpi(String(state.proof.event_count), 'chain events', `head ${short(state.proof.head_hash, 10)}`),
    kpi(String(included.filter((cut) => cut.media).length), 'delivered files', 'each with a recorded SHA-256'),
  ].join('')

  const table = document.getElementById('proof-cuts')
  table.innerHTML = included
    .map((cut) => {
      const media = cut.media
        ? `<span class="mono small">${esc(cut.media.filename)}</span>
           <span class="muted small">sha256 ${esc(cut.media.sha256)}</span>
           <span class="muted small">${cut.media.size_bytes.toLocaleString('en-US')} bytes · ${esc(cut.media.mime_type)}</span>
           <a class="small" href="${esc(cut.media.url)}" download>Download original file</a>`
        : '<span class="muted small">No file recorded</span>'
      return `<tr>
        <td><span class="cut-no">${String(cut.cut_no).padStart(2, '0')}</span><span class="cut-title">${esc(
          cut.title,
        )}</span><span class="muted small">${esc(cut.prompt_excerpt)}</span></td>
        <td><span class="chip ${STATUS_CLASS[cut.status] ?? 'grey'}">${esc(STATUS_LABEL[cut.status] ?? cut.status)}</span></td>
        <td><span class="small">${esc(cut.model_label)}</span><span class="muted small">${esc(
          cut.resolution,
        )} · ${cut.duration_sec}s</span></td>
        <td class="num">${cut.billed_credits || '—'}</td>
        <td>${media}</td>
      </tr>`
    })
    .join('')

  // Recompute the chain from the record, here, in this browser.
  const verified = await verifyChain(studio.ledger.events, episode.slug)
  const chainState = document.getElementById('chain-state')
  chainState.textContent = verified.valid
    ? `Chain verified · ${verified.event_count} events · head ${short(verified.head_hash, 12)}`
    : `Chain broken at event ${Number(verified.broken_at) + 1} of ${verified.event_count}`
  chainState.className = `pill ${verified.valid ? 'ok-pill' : 'bad-pill'}`
  document.getElementById('chain-detail').textContent = verified.valid
    ? 'Every digest input was rebuilt from its event and every hash matched, from the genesis event to the newest link.'
    : 'A digest or a linkage does not match the record, so this copy has been changed since it was sealed.'

  document.getElementById('chain-facts').innerHTML = [
    ['Chain', 'cutproof-proof-chain/v1'],
    ['Events', String(verified.event_count)],
    ['Head hash', short(verified.head_hash, 24)],
    ['Sealed snapshot', short(state.proof.snapshot_sha256, 24)],
    ['Ledger version', String(state.version)],
    ['Sealed at', studio.project.published_at ?? '—'],
  ]
    .map(([term, value]) => `<dt>${esc(term)}</dt><dd class="mono">${esc(value)}</dd>`)
    .join('')

  document.getElementById('disclosure').textContent =
    `Every cut below was generated with an AI video model, listed per cut with its resolution and credits. ` +
    `${included.filter((cut) => cut.media).length} delivered file${included.filter((cut) => cut.media).length === 1 ? '' : 's'} ` +
    'are recorded by SHA-256 so a client can confirm the file they hold is the file that was delivered.'

  // Verifier: hash the dropped file here and compare it with the recorded digests.
  const drop = document.getElementById('proof-drop')
  const fileInput = document.getElementById('proof-file')
  const out = document.getElementById('proof-verify')
  const verify = async (file) => {
    out.className = 'result'
    out.textContent = `Hashing ${file.name}…`
    const digest = await sha256File(file)
    const result = studio.verifyMediaHash({ sha256: digest })
    out.className = `result ${result.match ? 'ok' : 'bad'}`
    out.innerHTML = `<p class="small mono">${esc(file.name)} · ${file.size.toLocaleString('en-US')} bytes</p>
      <p class="small mono">sha256 ${esc(digest)}</p>
      <p class="result-head">${result.match ? 'Match' : 'No match'}</p>
      <p class="small">${esc(result.note)}</p>`
  }
  drop.addEventListener('click', () => fileInput.click())
  drop.addEventListener('keydown', (event) => {
    if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault()
      fileInput.click()
    }
  })
  drop.addEventListener('dragover', (event) => {
    event.preventDefault()
    drop.classList.add('over')
  })
  drop.addEventListener('dragleave', () => drop.classList.remove('over'))
  drop.addEventListener('drop', (event) => {
    event.preventDefault()
    drop.classList.remove('over')
    const file = event.dataTransfer?.files?.[0]
    if (file) void verify(file)
  })
  fileInput.addEventListener('change', () => {
    const file = fileInput.files?.[0]
    if (file) void verify(file)
  })

  // A sealed copy of everything on this page, with its own digest.
  document.getElementById('download-manifest').addEventListener('click', async () => {
    const manifest = {
      product: 'CutProof',
      chain_spec: studio.ledger.chain_spec,
      project: studio.ledger.project,
      cuts: studio.ledger.cuts,
      events: studio.ledger.events,
      sealed: studio.ledger.sealed,
      chain_verified_in_browser: verified.valid,
      ai_use_statement:
        'All cuts in this proof were generated with the AI video models named per cut. Delivered files are recorded by SHA-256. This manifest carries the full event chain and its seal.',
    }
    const body = stableStringify(manifest)
    const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(body))
    const hex = [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, '0')).join('')
    const payload = JSON.stringify({ ...manifest, manifest_sha256: hex }, null, 2)
    const url = URL.createObjectURL(new Blob([payload], { type: 'application/json' }))
    const link = document.createElement('a')
    link.href = url
    link.download = `${episode.slug}-proof.json`
    link.click()
    URL.revokeObjectURL(url)
  })
}

void main()
