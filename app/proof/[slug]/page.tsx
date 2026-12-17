import type { Metadata } from 'next'
import { ProofView } from '@/components/ProofView'

type Props = {
  params: Promise<{ slug: string }>
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { slug } = await params
  return {
    title: `Proof · ${slug}`,
    description:
      'A read-only, tamper-evident production proof for an AI video or webtoon project, with a SHA-256 chain of custody.',
  }
}

export default async function ProofPage({ params }: Props) {
  const { slug } = await params
  return <ProofView slug={slug} />
}
