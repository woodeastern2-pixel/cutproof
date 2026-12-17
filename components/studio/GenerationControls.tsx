'use client'

import { useEffect, useMemo, useState } from 'react'
import { IconAlert, IconKey, IconShield, IconSparkles } from '@/components/Icons'
import {
  GENERATION_PROVIDERS,
  getGenerationProvider,
  needsApiKey,
  needsWebhookUrl,
  type GenerationProvider,
} from '@/lib/generation-meta'
import type { GenerationRunInput } from '@/lib/types'

/**
 * Provider picker for "Run AI generation".
 *
 * Two things this component is careful about:
 *   - A BYOK key lives in React state (memory) unless the user explicitly asks
 *     to remember it on this device, in which case it goes to localStorage —
 *     never to the database, the chain, or a log line.
 *   - It only offers providers the deployment can serve, read from
 *     `/api/media/config`. If Bedrock is off, the default is a BYOK path.
 */

type Capabilities = {
  bedrock: boolean
  storage: boolean
  bucket: string | null
  loaded: boolean
}

const STORAGE_PREFIX = 'cutproof.byok.'

export function GenerationControls({
  sandbox,
  busy,
  creditCost,
  onRun,
  disabled,
}: {
  sandbox: boolean
  busy: boolean
  creditCost: number
  onRun: (input: GenerationRunInput) => Promise<void>
  disabled?: boolean
}) {
  const [caps, setCaps] = useState<Capabilities>({ bedrock: false, storage: false, bucket: null, loaded: false })
  const [provider, setProvider] = useState<GenerationProvider>(sandbox ? 'demo' : 'byok-openai')
  const [apiKey, setApiKey] = useState('')
  const [webhookUrl, setWebhookUrl] = useState('')
  const [falModel, setFalModel] = useState('')
  const [remember, setRemember] = useState(false)
  const [localError, setLocalError] = useState<string | null>(null)

  useEffect(() => {
    let alive = true
    fetch('/api/media/config')
      .then((response) => (response.ok ? response.json() : null))
      .then((data: { storage?: { configured?: boolean; bucket?: string | null }; generation?: { bedrock?: boolean } } | null) => {
        if (!alive) return
        const bedrock = Boolean(data?.generation?.bedrock)
        setCaps({
          bedrock,
          storage: Boolean(data?.storage?.configured),
          bucket: data?.storage?.bucket ?? null,
          loaded: true,
        })
        if (!sandbox && bedrock) setProvider('bedrock')
        if (!sandbox && !bedrock) setProvider('byok-openai')
      })
      .catch(() => {
        if (alive) setCaps({ bedrock: false, storage: false, bucket: null, loaded: true })
      })
    return () => {
      alive = false
    }
  }, [sandbox])

  const options = useMemo(
    () =>
      GENERATION_PROVIDERS.filter((option) => {
        if (option.id === 'manual') return false
        if (option.sandboxOnly) return sandbox
        if (option.id === 'bedrock') return caps.bedrock || sandbox
        return true
      }),
    [sandbox, caps.bedrock],
  )

  const active = getGenerationProvider(provider)

  // A remembered key is a convenience on this device only. It is never sent
  // anywhere except the provider call it belongs to.
  useEffect(() => {
    if (typeof window === 'undefined') return
    if (!needsApiKey(provider)) return
    const stored = window.localStorage.getItem(`${STORAGE_PREFIX}${provider}`)
    if (stored) {
      setApiKey(stored)
      setRemember(true)
    } else {
      setApiKey('')
      setRemember(false)
    }
  }, [provider])

  function updateRemember(next: boolean) {
    setRemember(next)
    if (typeof window === 'undefined') return
    if (!needsApiKey(provider)) return
    if (next && apiKey) window.localStorage.setItem(`${STORAGE_PREFIX}${provider}`, apiKey)
    if (!next) window.localStorage.removeItem(`${STORAGE_PREFIX}${provider}`)
  }

  async function submit() {
    setLocalError(null)
    if (needsApiKey(provider) && !apiKey.trim()) {
      setLocalError('Add your API key for this run, or switch to another provider.')
      return
    }
    if (needsWebhookUrl(provider) && !/^https:\/\//i.test(webhookUrl.trim())) {
      setLocalError('The webhook must be an https URL.')
      return
    }
    if (needsApiKey(provider) && remember && typeof window !== 'undefined') {
      window.localStorage.setItem(`${STORAGE_PREFIX}${provider}`, apiKey.trim())
    }
    await onRun({
      provider: provider as GenerationRunInput['provider'],
      ...(needsApiKey(provider) ? { apiKey: apiKey.trim() } : {}),
      ...(needsWebhookUrl(provider) ? { webhookUrl: webhookUrl.trim() } : {}),
      ...(provider === 'byok-fal' && falModel.trim() ? { falModel: falModel.trim() } : {}),
      ...(provider === 'byok-webhook' && apiKey.trim() ? { apiKey: apiKey.trim() } : {}),
    })
  }

  return (
    <div className="gen-controls">
      <div className="gen-head">
        <span className="gen-head-icon">
          <IconSparkles width={16} height={16} />
        </span>
        <div>
          <strong>Run AI generation</strong>
          <p className="micro-copy">
            The credit is committed first, then the model runs, then the file is hashed and chained.
          </p>
        </div>
      </div>

      <div className="gen-providers" role="radiogroup" aria-label="Generation provider">
        {options.map((option) => (
          <label
            key={option.id}
            className={`gen-provider ${provider === option.id ? 'gen-provider-active' : ''}`}
          >
            <input
              type="radio"
              name="generation-provider"
              value={option.id}
              checked={provider === option.id}
              onChange={() => setProvider(option.id)}
              disabled={busy}
            />
            <span>
              <strong>{option.shortLabel}</strong>
              <small>{option.runs}</small>
            </span>
          </label>
        ))}
      </div>

      {active && <p className="gen-needs micro-copy">{active.needs}</p>}

      {needsApiKey(provider) && (
        <label className="field gen-key-field">
          <span>
            {provider === 'byok-fal' ? 'Fal API key' : 'OpenAI API key'}
            <em className="gen-key-note"> · used for this call only, never stored in the ledger</em>
          </span>
          <span className="gen-key-input">
            <IconKey width={14} height={14} />
            <input
              type="password"
              autoComplete="off"
              value={apiKey}
              onChange={(event) => setApiKey(event.target.value)}
              placeholder={provider === 'byok-fal' ? 'key_id:key_secret' : 'sk-…'}
              disabled={busy}
            />
          </span>
        </label>
      )}

      {provider === 'byok-fal' && (
        <label className="field">
          <span>Fal model (optional)</span>
          <input
            type="text"
            value={falModel}
            onChange={(event) => setFalModel(event.target.value)}
            placeholder="fal-ai/flux/schnell"
            disabled={busy}
          />
        </label>
      )}

      {needsWebhookUrl(provider) && (
        <>
          <label className="field">
            <span>Webhook URL (https)</span>
            <input
              type="url"
              value={webhookUrl}
              onChange={(event) => setWebhookUrl(event.target.value)}
              placeholder="https://your-model.example.com/generate"
              disabled={busy}
            />
          </label>
          <label className="field">
            <span>Bearer token (optional)</span>
            <input
              type="password"
              autoComplete="off"
              value={apiKey}
              onChange={(event) => setApiKey(event.target.value)}
              disabled={busy}
            />
          </label>
        </>
      )}

      {provider === 'demo' && (
        <p className="gen-simulation micro-copy">
          Sandbox mode runs the full flow — lock, digest, chain, review — over the bundled sample
          frames. No model is called and nothing is charged beyond this tab.
        </p>
      )}

      {provider !== 'demo' && !caps.storage && caps.loaded && (
        <p className="gen-warning micro-copy">
          <IconAlert width={13} height={13} /> S3 is not configured on this deployment: the digest
          will be recorded, but the original file cannot be downloaded from the proof page.
        </p>
      )}

      {localError && (
        <div className="form-error" role="alert">
          <IconAlert width={14} height={14} />
          {localError}
        </div>
      )}

      <button
        type="button"
        className="btn btn-primary btn-wide"
        disabled={busy || disabled}
        onClick={() => void submit()}
      >
        <IconShield width={16} height={16} />
        {busy
          ? 'Running…'
          : provider === 'demo'
            ? `Run sandbox generation · ${creditCost} cr`
            : `Run generation · ${creditCost} cr`}
      </button>

      {needsApiKey(provider) && (
        <label className="gen-remember">
          <input
            type="checkbox"
            checked={remember}
            onChange={(event) => updateRemember(event.target.checked)}
            disabled={busy}
          />
          <span>Remember this key on this device only</span>
        </label>
      )}
    </div>
  )
}
