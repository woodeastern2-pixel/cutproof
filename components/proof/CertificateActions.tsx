'use client'

import { useState } from 'react'
import { IconAlert, IconCheck, IconCopy, IconLock } from '@/components/Icons'
import { buildProvenanceManifest, downloadJsonFile, manifestFilename } from '@/lib/certificate'
import type { ChainVerification } from '@/lib/hash'
import type { PublicProof } from '@/lib/types'

/**
 * One-click export of the AI disclosure & provenance certificate:
 *   - "Print / save as PDF" renders the certificate view through @media print
 *   - "Download JSON manifest" seals every field with its own SHA-256
 */
export function CertificateActions({
  proof,
  chain,
}: {
  proof: PublicProof
  chain: ChainVerification | null
}) {
  const [busy, setBusy] = useState<'json' | 'copy' | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [exported, setExported] = useState<{ digest: string; filename: string } | null>(null)

  async function prepareExport() {
    const manifest = await buildProvenanceManifest(proof, chain, {
      site: typeof window !== 'undefined' ? window.location.origin : null,
    })
    return manifest
  }

  async function download() {
    setError(null)
    setBusy('json')
    try {
      const manifest = await prepareExport()
      const filename = manifestFilename(proof.project.public_slug)
      downloadJsonFile(filename, manifest)
      setExported({ digest: manifest.integrity.digest, filename })
    } catch {
      setError('Could not build the manifest in this browser.')
    } finally {
      setBusy(null)
    }
  }

  async function copyDigest() {
    setError(null)
    setBusy('copy')
    try {
      const manifest = await prepareExport()
      await navigator.clipboard.writeText(manifest.integrity.digest)
      setExported({ digest: manifest.integrity.digest, filename: manifestFilename(proof.project.public_slug) })
    } catch {
      setError('Clipboard is not available in this browser.')
    } finally {
      setBusy(null)
    }
  }

  return (
    <div className="cert-actions">
      <div className="cert-actions-head">
        <span className="guard-icon">
          <IconLock width={17} height={17} />
        </span>
        <div>
          <p className="kicker">AI DISCLOSURE & PROVENANCE CERTIFICATE</p>
          <strong>Export for the client, the contest, or the platform.</strong>
        </div>
      </div>

      <div className="cert-actions-buttons">
        <button type="button" className="btn btn-primary" onClick={() => window.print()}>
          Print / save as PDF certificate
        </button>
        <button type="button" className="btn btn-ghost" onClick={download} disabled={busy !== null}>
          {busy === 'json' ? 'Sealing…' : 'Download JSON manifest'}
        </button>
        <button type="button" className="btn btn-ghost btn-mini" onClick={copyDigest} disabled={busy !== null}>
          <IconCopy width={14} height={14} />
          {busy === 'copy' ? 'Copying…' : 'Copy manifest SHA-256'}
        </button>
      </div>

      <p className="micro-copy cert-actions-note">
        The manifest carries the full SHA-256 event chain, every cut&apos;s model, credits and media digest, the
        client sign-off history, and the AI-use statement — sealed with its own digest so an edit is visible.
      </p>

      {exported && (
        <div className="cert-exported" role="status">
          <IconCheck width={15} height={15} />
          <div>
            <strong>{exported.filename}</strong>
            <code className="mono">{exported.digest}</code>
          </div>
        </div>
      )}
      {error && (
        <div className="form-error" role="alert">
          <IconAlert width={15} height={15} />
          {error}
        </div>
      )}
    </div>
  )
}
