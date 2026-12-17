import { amplifyApi } from './amplify-adapter'
import { amplifyConfigured } from './backend'
import { demoApi, sandboxApi } from './demo-adapter'
import { StudioError, type PublicProof, type ReviewInput } from './types'

/**
 * Live builds connected to an Amplify Gen 3 backend use the Data API and
 * Better Auth. Builds without AMPLIFY_BACKEND_URL fall back to a browser-local
 * demo workspace so the UI can be reviewed without Docker or an AWS account.
 */
export const studioApi = amplifyConfigured ? amplifyApi : demoApi
export const isDemoMode = !amplifyConfigured

/** Storage key for the signed-in sample studio, cleared by "reset". */
export const DEMO_STORAGE_KEY = 'cutproof.demo.v1'

/**
 * Public proof reads/writes. The judge sandbox keeps its episode in a separate
 * local store, so a proof slug is looked up in both before giving up. Reviews
 * are routed by slug the same way, then fall through to the live adapter.
 */
export const proofApi = {
  async loadPublicProof(slug: string): Promise<PublicProof | null> {
    if (amplifyConfigured) return amplifyApi.loadPublicProof(slug)
    try {
      const fromDemo = await demoApi.loadPublicProof(slug)
      if (fromDemo) return fromDemo
    } catch {
      // Fall through to the sandbox store.
    }
    try {
      return await sandboxApi.loadPublicProof(slug)
    } catch {
      return null
    }
  },

  async submitReview(input: ReviewInput) {
    if (amplifyConfigured) return amplifyApi.submitReview(input)
    try {
      return await demoApi.submitReview(input)
    } catch (error) {
      if (error instanceof StudioError && error.code === 'NOT_FOUND') {
        return sandboxApi.submitReview(input)
      }
      throw error
    }
  },
}

export { sandboxApi, demoApi }
