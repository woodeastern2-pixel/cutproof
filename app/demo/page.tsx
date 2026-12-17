import type { Metadata } from 'next'
import StudioPage from '@/app/studio/page'

export const metadata: Metadata = {
  title: 'Interactive demo — no sign-in',
  description:
    'A judge sandbox for CutProof: a four-cut AI short-drama episode with real SHA-256 media digests, a duplicate-generation guard, a hard-cap cost preflight, and a downloadable provenance certificate.',
}

/**
 * Zero-friction judge demo.
 *
 * Renders the real studio board against the local sandbox store: no account,
 * no backend, no setup. `StudioPage` seeds a four-cut episode on mount and
 * offers a reset button.
 */
export default function DemoPage() {
  return <StudioPage sandbox />
}
