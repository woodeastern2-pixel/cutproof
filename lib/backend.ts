import { createClient } from '@aws-amplifygen3/backend-client-js'
import type { Database } from './db.types'

const backendUrl = process.env.AMPLIFY_BACKEND_URL
const publishableKey = process.env.AMPLIFY_BACKEND_PUBLISHABLE_KEY

/**
 * True when Amplify Gen 3 injected the backend URL and publishable key at build
 * time (local `aws amplifygen3 local run` or a deployed Amplify environment).
 * Both values are public; the database roles and RLS policies do the protecting.
 */
export const amplifyConfigured = Boolean(backendUrl && publishableKey)

let client: ReturnType<typeof createClient<Database>> | null = null

export function getAmplifyClient() {
  if (!backendUrl || !publishableKey) {
    throw new Error('Amplify backend is not configured in this build.')
  }
  client ??= createClient<Database>(backendUrl, publishableKey)
  return client
}

/**
 * A fresh client for public proof pages. It starts as `anon` and reads only
 * rows allowed by the public RLS policies; the publishable key is safe to ship
 * to the browser.
 */
export function getPublicAmplifyClient() {
  if (!backendUrl || !publishableKey) {
    throw new Error('Amplify backend is not configured in this build.')
  }
  return createClient<Database>(backendUrl, publishableKey)
}

export const amplifyBackendUrl = backendUrl ?? null
