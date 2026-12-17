export const GENESIS_HASH = '0'.repeat(64)

const encoder = new TextEncoder()

function bytesToHex(bytes: Uint8Array): string {
  let out = ''
  for (let i = 0; i < bytes.length; i += 1) {
    out += bytes[i].toString(16).padStart(2, '0')
  }
  return out
}

export async function sha256Hex(input: string): Promise<string> {
  const digest = await globalThis.crypto.subtle.digest('SHA-256', encoder.encode(input))
  return bytesToHex(new Uint8Array(digest))
}

export function normalizePrompt(prompt: string): string {
  return prompt.trim().toLowerCase().replace(/\s+/g, ' ')
}

export function normalizeLabel(label: string): string {
  return label.trim().toLowerCase().replace(/\s+/g, ' ')
}

export function promptExcerpt(prompt: string, maxLength = 180): string {
  const singleLine = prompt.replace(/\s+/g, ' ').trim()
  if (singleLine.length <= maxLength) return singleLine
  return `${singleLine.slice(0, maxLength - 1).trimEnd()}…`
}

export async function computePromptHash(prompt: string): Promise<string> {
  return sha256Hex(prompt.trim())
}

export type FingerprintInput = {
  prompt: string
  model: string
  resolution: string
  durationSec: number
  seedLabel?: string
  refLabel?: string
}

/**
 * A duplicate-spend fingerprint. Two cuts with the same fingerprint ask the
 * same model for the same shot with the same seed/reference inputs.
 * Whitespace and case differences do not hide a duplicate.
 */
export async function computeFingerprint(input: FingerprintInput): Promise<string> {
  const material = [
    normalizePrompt(input.prompt),
    input.model,
    input.resolution,
    String(input.durationSec),
    normalizeLabel(input.seedLabel ?? ''),
    normalizeLabel(input.refLabel ?? ''),
  ].join('|')
  return sha256Hex(material)
}

export function shortHash(hash: string, length = 8): string {
  return hash.slice(0, length)
}

export type ChainEvent = {
  prev_hash: string
  event_hash: string
  digest_input: string
}

export type ChainVerification = {
  valid: boolean
  brokenAt: number | null
  eventCount: number
  lastHash: string
}

/**
 * Recomputes the chain exactly as the proof page promises:
 *   prev_hash[n] == event_hash[n-1] (genesis = 64 zeroes)
 *   SHA-256(digest_input[n]) == event_hash[n]
 */
export async function verifyProofChain(events: ChainEvent[]): Promise<ChainVerification> {
  let expectedPrev = GENESIS_HASH
  let lastHash = GENESIS_HASH
  for (let i = 0; i < events.length; i += 1) {
    const event = events[i]
    if (event.prev_hash !== expectedPrev) {
      return { valid: false, brokenAt: i, eventCount: events.length, lastHash }
    }
    const computed = await sha256Hex(event.digest_input)
    if (computed !== event.event_hash) {
      return { valid: false, brokenAt: i, eventCount: events.length, lastHash }
    }
    expectedPrev = event.event_hash
    lastHash = event.event_hash
  }
  return { valid: true, brokenAt: null, eventCount: events.length, lastHash }
}
