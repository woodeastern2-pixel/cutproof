import type { CutStatus, EventType, ProjectKind } from './types'

export const STATUS_ORDER: CutStatus[] = ['draft', 'generating', 'review', 'approved', 'defect']

export const STATUS_LABELS: Record<CutStatus, string> = {
  draft: 'Draft',
  generating: 'Generating',
  review: 'In review',
  approved: 'Approved',
  defect: 'Defect',
}

export const KIND_LABELS: Record<ProjectKind, string> = {
  'short-drama': 'Short drama',
  webtoon: 'Webtoon',
  ad: 'Commercial',
  other: 'Other',
}

export const EVENT_LABELS: Record<EventType, string> = {
  'project.created': 'Project opened',
  'proof.published': 'Proof page published',
  'proof.unpublished': 'Proof page unpublished',
  'cut.created': 'Cut added to board',
  'cut.updated': 'Cut details updated',
  'cut.deleted': 'Cut removed',
  'generation.started': 'Generation started · credits committed',
  'generation.completed': 'AI generation completed · file hashed',
  'generation.failed': 'AI generation failed · credits already committed',
  'cut.review_ready': 'Generation ready for review',
  'cut.approved': 'Cut approved',
  'cut.defect_flagged': 'Defect flagged',
  'media.attached': 'Delivered media fingerprinted · SHA-256',
  'review.submitted': 'Client sign-off recorded',
}

export function eventLabel(type: string): string {
  return EVENT_LABELS[type as EventType] ?? type.replaceAll('.', ' ')
}

export function statusLabel(status: string): string {
  return STATUS_LABELS[status as CutStatus] ?? status
}

export function kindLabel(kind: string): string {
  return KIND_LABELS[kind as ProjectKind] ?? kind
}

export function formatNumber(value: number): string {
  return new Intl.NumberFormat('en-US').format(value)
}

export function formatDateShort(iso: string | null | undefined): string {
  if (!iso) return '—'
  const date = new Date(iso)
  if (Number.isNaN(date.getTime())) return '—'
  return date.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })
}

export function formatDateTime(iso: string | null | undefined): string {
  if (!iso) return '—'
  const date = new Date(iso)
  if (Number.isNaN(date.getTime())) return '—'
  return date.toLocaleString('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  })
}

export function formatTimeShort(iso: string | null | undefined): string {
  if (!iso) return '—'
  const date = new Date(iso)
  if (Number.isNaN(date.getTime())) return '—'
  return date.toLocaleString('en-US', {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  })
}

export function daysUntil(date: string | null | undefined): number | null {
  if (!date) return null
  const target = new Date(`${date}T23:59:59`)
  if (Number.isNaN(target.getTime())) return null
  const now = new Date()
  return Math.ceil((target.getTime() - now.getTime()) / 86_400_000)
}

export function slugify(input: string): string {
  return input
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .replace(/-{2,}/g, '-')
    .slice(0, 56)
}

export function randomSuffix(length = 6): string {
  const alphabet = 'abcdefghjkmnpqrstuvwxyz23456789'
  let result = ''
  for (let i = 0; i < length; i += 1) {
    result += alphabet[Math.floor(Math.random() * alphabet.length)]
  }
  return result
}

export function userFacingError(error: unknown): string {
  if (error instanceof Error) return error.message
  return 'Something went wrong. Please try again.'
}
