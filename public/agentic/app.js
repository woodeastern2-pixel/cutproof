/**
 * The agentic page's own script.
 *
 * It is the page's page object: every button and the agent's `website_*` tools
 * call the same methods on `App.page`, so the studio's rules live in one place
 * (`studio-core.js`) and the manual UI and the assistant cannot drift apart.
 *
 * The board renders itself from `getState()`; nothing here invents a value.
 */
import { MODEL_PRESETS, RESOLUTION_PRESETS, loadStudio, proofUrl, sha256File } from './studio-core.js'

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

function short(hash, length = 12) {
  return hash ? `${String(hash).slice(0, length)}…` : '—'
}

export class StudioPage {
  constructor() {
    this.studio = null
    this.loadError = null
    this.lastQuote = null
  }

  // --- the studio itself ---------------------------------------------------

  /** Load the published ledger (or the visitor's own copy) and draw the board. */
  async boot() {
    try {
      this.studio = await loadStudio()
      this.loadError = null
    } catch (error) {
      this.loadError = error instanceof Error ? error.message : String(error)
    }
    this.render()
    this.bind()
    return this
  }

  /** The read action: the whole public studio state. */
  async getState() {
    if (!this.studio) return { ok: false, reason: 'The studio ledger is still loading. Try again in a moment.' }
    return this.studio.state()
  }

  /** The quote action: price one run and check it against the paid cuts. */
  async quoteRun(args) {
    if (!this.studio) return { ok: false, reason: 'The studio ledger is still loading. Try again in a moment.' }
    return this.studio.quoteRun(args)
  }

  /** The verify action: compare one digest with the delivered files on this episode. */
  async verifyMediaHash(args) {
    if (!this.studio) return { ok: false, reason: 'The studio ledger is still loading. Try again in a moment.' }
    return this.studio.verifyMediaHash(args)
  }

  /** The read-only check the confirmation dialog and the write both go through. */
  checkPublish(args) {
    if (!this.studio) return { ok: false, reason: 'The studio ledger is still loading. Try again in a moment.' }
    return this.studio.checkPublish(args)
  }

  /** The write action: append `proof.published` and re-seal the ledger. */
  async publishProof(args) {
    if (!this.studio) return { ok: false, reason: 'The studio ledger is still loading. Try again in a moment.' }
    const result = await this.studio.publishProof(args ?? {})
    if (result.ok) {
      this.render()
      this.showPublish(result)
    }
    return result
  }

  /** The current version a write must quote, so a stale publish is refused. */
  async currentVersion() {
    if (!this.studio) return 0
    return this.studio.version
  }

  /** Hash a dropped file in the browser. */
  async hashFile(file) {
    return sha256File(file)
  }

  // --- the board -----------------------------------------------------------

  render() {
    this.renderFacts()
    if (!this.studio) {
      const subtitle = document.getElementById('state-subtitle')
      if (subtitle) subtitle.textContent = `The ledger could not be read: ${this.loadError ?? 'unknown error'}`
      return
    }
    const state = this.studio.state()
    const credits = state.credits

    const subtitle = document.getElementById('state-subtitle')
    if (subtitle) {
      subtitle.textContent = `${state.episode.title} · ${state.episode.client} · ${state.episode.aspect_ratio} · due ${state.episode.due_date}`
    }
    const version = document.getElementById('state-version')
    if (version) version.textContent = `ledger version ${state.version}`

    const kpis = document.getElementById('state-kpis')
    if (kpis) {
      const duplicates = state.duplicate_risks.filter((risk) => risk.blocked)
      const proof = state.proof
      kpis.innerHTML = [
        kpi(String(credits.committed), 'credits committed', `of ${credits.budget}`),
        kpi(String(credits.remaining), 'credits left', `hard cap ${credits.budget} cr`),
        kpi(
          duplicates.length ? `${duplicates.length} flagged` : 'None',
          'duplicate risks',
          duplicates.length ? `Cut ${duplicates[0].cut_nos.map((n) => String(n).padStart(2, '0')).join(' / ')}` : 'no shared fingerprints',
          duplicates.length ? 'coral' : 'lime',
        ),
        kpi(
          proof.event_count ? String(proof.event_count) : '0',
          'chain events',
          proof.published ? `head ${short(proof.head_hash)}` : 'not published',
          'lime',
        ),
      ].join('')
    }

    const fill = document.getElementById('budget-fill')
    if (fill) {
      fill.style.width = `${Math.min(100, credits.percent_used)}%`
      fill.dataset.level = credits.percent_used >= 100 ? 'over' : credits.percent_used >= 80 ? 'warn' : 'ok'
    }
    const budgetLabel = document.getElementById('budget-label')
    if (budgetLabel) budgetLabel.textContent = `${credits.committed} / ${credits.budget} credits (${credits.percent_used}%)`
    const budgetUsd = document.getElementById('budget-usd')
    if (budgetUsd) {
      budgetUsd.textContent = `≈ $${credits.usd_committed.toFixed(2)} committed · $${credits.usd_remaining.toFixed(
        2,
      )} left at $${(credits.cents_per_100 / 100).toFixed(2)} per 100 credits`
    }
    const budgetNote = document.getElementById('budget-note')
    if (budgetNote) {
      budgetNote.textContent = credits.over
        ? 'This episode is over its hard cap; the guard blocks further runs.'
        : `${credits.remaining} credits remain before the hard cap stops a run.`
    }

    const body = document.getElementById('cuts-body')
    if (body) {
      body.innerHTML = state.cuts
        .map((cut) => {
          const media = cut.media
            ? `<span class="mono small">${esc(cut.media.filename)}</span>
               <span class="muted small">sha256 ${esc(short(cut.media.sha256))} · ${cut.media.size_bytes.toLocaleString('en-US')} bytes</span>
               <a class="small" href="./proof.html?slug=${encodeURIComponent(state.episode.slug)}">download on the proof page</a>`
            : '<span class="muted small">No file recorded</span>'
          return `<tr>
            <td><span class="cut-no">${String(cut.cut_no).padStart(2, '0')}</span><span class="cut-title">${esc(
              cut.title,
            )}</span></td>
            <td><span class="chip ${STATUS_CLASS[cut.status] ?? 'grey'}">${esc(STATUS_LABEL[cut.status] ?? cut.status)}</span></td>
            <td><span class="small">${esc(cut.model_label)}</span><span class="muted small">${esc(
              cut.resolution,
            )} · ${cut.duration_sec}s · ${cut.attempts} attempt${cut.attempts === 1 ? '' : 's'}</span></td>
            <td class="num">${cut.billed_credits || '—'}</td>
            <td>${media}${cut.include_in_proof ? '' : '<span class="muted small">excluded from the proof</span>'}</td>
          </tr>`
        })
        .join('')
    }

    const risks = document.getElementById('state-risks')
    if (risks) {
      const items = state.duplicate_risks.map(
        (risk) =>
          `<li class="${risk.blocked ? 'bad' : 'warn'}"><strong>${risk.blocked ? 'Duplicate risk' : 'Shared fingerprint'}</strong> —
           cuts ${risk.cut_nos.map((n) => String(n).padStart(2, '0')).join(', ')} · ${esc(risk.note)} ${
             risk.paid_credits ? `(${risk.paid_credits} credits already paid)` : ''
           }</li>`,
      )
      risks.innerHTML = items.length ? items.join('') : '<li class="ok">No two cuts share a generation fingerprint.</li>'
    }

    const facts = document.getElementById('publish-facts')
    if (facts) {
      const proof = state.proof
      facts.innerHTML = [
        ['Episode', esc(state.episode.title)],
        ['Cuts on the proof', `${state.cuts.filter((cut) => cut.include_in_proof).length} of ${state.cuts.length}`],
        ['Credit position', `${credits.committed} / ${credits.budget}`],
        ['Chain', `${state.proof.event_count} events · head ${esc(short(proof.head_hash))}`],
        ['Sealed snapshot', esc(short(proof.snapshot_sha256, 16))],
        ['Ledger version', esc(state.version)],
      ]
        .map(([term, value]) => `<dt>${term}</dt><dd>${value}</dd>`)
        .join('')
    }
  }

  renderFacts() {
    const here = new URL('./', document.baseURI)
    const manifest = document.getElementById('fact-manifest')
    if (manifest) manifest.textContent = new URL('agent-manifest.json', here).href
    const network = document.getElementById('fact-network')
    if (network) network.textContent = new URL('cutproof_studio', here).href
  }

  // --- controls ------------------------------------------------------------

  bind() {
    if (this.bound) return
    this.bound = true

    const modelSelect = document.getElementById('quote-model')
    const resolutionSelect = document.getElementById('quote-resolution')
    if (modelSelect && !modelSelect.options.length) {
      modelSelect.innerHTML = MODEL_PRESETS.map(
        (preset) =>
          `<option value="${esc(preset.id)}"${preset.id === 'seedance-2.5-flash' ? ' selected' : ''}>${esc(
            preset.label,
          )} · ${preset.creditsPerSecond} cr/s</option>`,
      ).join('')
    }
    if (resolutionSelect && !resolutionSelect.options.length) {
      resolutionSelect.innerHTML = RESOLUTION_PRESETS.map(
        (preset) =>
          `<option value="${esc(preset.id)}"${preset.id === '480p' ? ' selected' : ''}>${esc(preset.label)} · ${
            preset.multiplier
          }×</option>`,
      ).join('')
    }

    document.getElementById('quote-form')?.addEventListener('submit', (event) => {
      event.preventDefault()
      void this.runQuoteForm()
    })
    document.getElementById('quote-use-cut2')?.addEventListener('click', () => {
      const field = document.getElementById('quote-prompt')
      if (!field || !this.studio) return
      const cut = this.studio.cuts.find((entry) => entry.cut_no === 2)
      if (cut) field.value = cut.prompt_excerpt
    })

    const drop = document.getElementById('verify-drop')
    const fileInput = document.getElementById('verify-file')
    const openPicker = () => fileInput?.click()
    drop?.addEventListener('click', openPicker)
    drop?.addEventListener('keydown', (event) => {
      if (event.key === 'Enter' || event.key === ' ') {
        event.preventDefault()
        openPicker()
      }
    })
    drop?.addEventListener('dragover', (event) => {
      event.preventDefault()
      drop.classList.add('over')
    })
    drop?.addEventListener('dragleave', () => drop.classList.remove('over'))
    drop?.addEventListener('drop', (event) => {
      event.preventDefault()
      drop.classList.remove('over')
      const file = event.dataTransfer?.files?.[0]
      if (file) void this.verifyFile(file)
    })
    fileInput?.addEventListener('change', () => {
      const file = fileInput.files?.[0]
      if (file) void this.verifyFile(file)
    })
    document.getElementById('verify-button')?.addEventListener('click', () => {
      const value = document.getElementById('verify-hash')?.value ?? ''
      void this.verifyPasted(value)
    })
    document.getElementById('publish-button')?.addEventListener('click', () => void this.publishFromPage())
  }

  async runQuoteForm() {
    const out = document.getElementById('quote-result')
    if (!out) return
    out.className = 'result'
    out.textContent = 'Pricing…'
    const args = {
      model: document.getElementById('quote-model')?.value,
      resolution: document.getElementById('quote-resolution')?.value,
      duration_sec: Number(document.getElementById('quote-duration')?.value),
      prompt: document.getElementById('quote-prompt')?.value ?? '',
      negative_prompt: document.getElementById('quote-negative')?.value ?? '',
      ref_label: document.getElementById('quote-ref')?.value ?? '',
    }
    const result = await this.quoteRun(args)
    this.lastQuote = result
    if (!result.ok) {
      out.className = 'result bad'
      out.textContent = result.reason
      return
    }
    const riskRows = result.risks.length
      ? `<ul class="plain-list tight">${result.risks
          .map(
            (risk) =>
              `<li class="sev-${esc(risk.severity)}"><strong>${esc(risk.title)}</strong><br /><span class="muted">${esc(
                risk.detail,
              )}</span></li>`,
          )
          .join('')}</ul>`
      : '<p class="muted small">No duplicate and no continuity finding.</p>'
    out.className = `result ${result.decision === 'blocked' ? 'bad' : result.decision === 'warning' ? 'warn' : 'ok'}`
    out.innerHTML = `<p class="result-head">${
      result.decision === 'blocked' ? 'Blocked' : result.decision === 'warning' ? 'Fits, with a warning' : 'Fits inside the cap'
    } — ${result.quote.credits} credits ($${result.quote.usd.toFixed(2)})</p>
      <p class="small">${esc(result.quote.arithmetic)}</p>
      <p class="small muted">After this run: ${result.budget.remaining_after} of ${result.budget.budget_credits} credits left
      (${result.budget.percent_used_after}% used). Fingerprint ${esc(result.duplicate.fingerprint)}.</p>
      ${riskRows}`
  }

  async verifyFile(file) {
    const out = document.getElementById('verify-result')
    if (!out) return
    out.className = 'result'
    out.textContent = `Hashing ${file.name}…`
    const digest = await this.hashFile(file)
    const field = document.getElementById('verify-hash')
    if (field) field.value = digest
    const result = await this.verifyMediaHash({ sha256: digest })
    this.showVerify(result, `${file.name} · ${file.size.toLocaleString('en-US')} bytes · sha256 ${digest}`)
  }

  async verifyPasted(value) {
    const out = document.getElementById('verify-result')
    if (!out) return
    const result = await this.verifyMediaHash({ sha256: value })
    this.showVerify(result, null)
  }

  showVerify(result, prefix) {
    const out = document.getElementById('verify-result')
    if (!out) return
    if (!result.ok) {
      out.className = 'result bad'
      out.textContent = result.reason
      return
    }
    out.className = `result ${result.match ? 'ok' : 'bad'}`
    out.innerHTML = `${prefix ? `<p class="small mono">${esc(prefix)}</p>` : ''}
      <p class="result-head">${result.match ? 'Match' : 'No match'}</p>
      <p class="small">${esc(result.note)}</p>
      ${
        result.match
          ? `<p class="small muted">Cut ${String(result.cut_no).padStart(2, '0')} · ${esc(result.title)} · ${esc(
              result.filename,
            )} · ${result.size_bytes.toLocaleString('en-US')} bytes</p>`
          : `<p class="small muted">Compared with ${result.compared.length} recorded file${
              result.compared.length === 1 ? '' : 's'
            }.</p>`
      }`
  }

  async publishFromPage() {
    const version = await this.currentVersion()
    const check = this.checkPublish({ expected_version: version })
    const out = document.getElementById('publish-result')
    if (!check.ok) {
      if (out) {
        out.className = 'result bad'
        out.textContent = check.reason
      }
      return
    }
    const detail = Object.entries(check.details)
      .map(([key, value]) => `${key}: ${value}`)
      .join('\n')
    const confirmed =
      typeof window.confirm === 'function' &&
      window.confirm(`Publish the proof page for this episode?\n\n${detail}\n\nIt appends one event to the chain in your browser's copy of the ledger.`)
    if (!confirmed) return
    const result = await this.publishProof({ expected_version: version })
    this.showPublish(result, out)
  }

  showPublish(result, target) {
    const out = target ?? document.getElementById('publish-result')
    if (!out) return
    if (!result.ok) {
      out.className = 'result bad'
      out.textContent = result.reason
      return
    }
    out.className = 'result ok'
    out.innerHTML = `<p class="result-head">Published at ${esc(result.published_at)}</p>
      <p class="small">${result.event_count} chain events · head <span class="mono">${esc(
        result.head_hash,
      )}</span></p>
      <p class="small muted">Snapshot seal <span class="mono">${esc(result.snapshot_sha256)}</span></p>
      <p><a class="button primary" href="${esc(proofUrl(result.slug))}">Open the proof page</a></p>`
  }
}

function kpi(value, label, sub, tone) {
  return `<div class="kpi${tone ? ` ${tone}` : ''}"><span class="kpi-value">${esc(value)}</span><span class="kpi-label">${esc(
    label,
  )}</span><span class="kpi-sub">${esc(sub)}</span></div>`
}

/** The page object the buttons, `site.js` and `site-actions.js` share. */
export const App = { page: new StudioPage() }

if (typeof document !== 'undefined') {
  const start = () => {
    void App.page.boot()
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start)
  else start()
}
