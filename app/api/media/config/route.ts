import { NextResponse } from 'next/server'

import { GENERATION_PROVIDER_IDS } from '@/lib/generation-meta'
import { isStorageConfigured, storageConfig } from '@/lib/storage'

/**
 * What this deployment can actually do, so the studio can say it plainly
 * ("S3 connected" / "files stay local") instead of discovering it mid-upload.
 * Public: it names no credentials, only which switches are on.
 */

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

export async function GET() {
  const storage = storageConfig()
  const bedrock =
    (process.env.CUTPROOF_GENERATION_PROVIDER ?? '').toLowerCase() === 'bedrock' ||
    process.env.CUTPROOF_BEDROCK_ENABLED === '1'
  return NextResponse.json({
    storage: {
      configured: isStorageConfigured(),
      bucket: storage.bucket,
      region: storage.region,
      prefix: storage.prefix,
      maxBytes: 50 * 1024 * 1024,
    },
    generation: {
      bedrock,
      demo: process.env.CUTPROOF_ALLOW_DEMO_GENERATION !== '0',
      providers: GENERATION_PROVIDER_IDS,
      imageModel: process.env.CUTPROOF_BEDROCK_IMAGE_MODEL || 'amazon.nova-canvas-v1:0',
    },
  })
}
