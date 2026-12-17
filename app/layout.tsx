import type { Metadata, Viewport } from 'next'
import './globals.css'

export const metadata: Metadata = {
  title: {
    default: 'CutProof — Every AI cut, accounted for',
    template: '%s · CutProof',
  },
  description:
    'A production ledger, credit guard, and tamper-evident proof page for AI video and webtoon studios.',
  applicationName: 'CutProof',
  openGraph: {
    title: 'CutProof — Every AI cut, accounted for',
    description:
      'Storyboard cuts, prompts, credit budgets, duplicate-generation guards, and a public SHA-256 proof page backed by PostgreSQL RLS.',
    type: 'website',
  },
}

export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
  themeColor: '#0f1210',
}

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  )
}
