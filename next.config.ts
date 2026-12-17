import type { NextConfig } from 'next'

function backendOrigin(): string {
  const value = process.env.AMPLIFY_BACKEND_URL
  if (!value) return ''
  try {
    return new URL(value).origin
  } catch {
    return ''
  }
}

const connectSources = [
  "'self'",
  'https:',
  'http://localhost:*',
  'http://127.0.0.1:*',
  backendOrigin(),
]
  .filter(Boolean)
  .join(' ')

const contentSecurityPolicy = [
  "default-src 'self'",
  "script-src 'self' 'unsafe-inline' 'unsafe-eval'",
  "style-src 'self' 'unsafe-inline'",
  // S3 presigned GETs redirect to the bucket host, so images and clips must be
  // allowed from https. Only media CutProof itself stored is ever rendered.
  "img-src 'self' data: blob: https:",
  "media-src 'self' blob: https:",
  "font-src 'self' data:",
  `connect-src ${connectSources}`,
  "frame-ancestors 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "object-src 'none'",
].join('; ')

/**
 * The agent sites' bridge page is the one document other origins must be able to frame:
 * a caller loads `bridge/action-bridge.html` in a hidden frame to run the reads this site
 * shares. Everything else keeps `frame-ancestors 'none'` and `X-Frame-Options: DENY`.
 */
const bridgeContentSecurityPolicy = [
  "default-src 'self'",
  "script-src 'self' 'unsafe-inline' 'unsafe-eval'",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob: https:",
  "font-src 'self' data:",
  `connect-src ${connectSources}`,
  'frame-ancestors *',
  "base-uri 'self'",
  "form-action 'self'",
  "object-src 'none'",
].join('; ')

const baseHeaders = [
  { key: 'Content-Security-Policy', value: contentSecurityPolicy },
  { key: 'X-Content-Type-Options', value: 'nosniff' },
  { key: 'X-Frame-Options', value: 'DENY' },
  { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
  { key: 'Permissions-Policy', value: 'camera=(), microphone=(), geolocation=()' },
  { key: 'Strict-Transport-Security', value: 'max-age=31536000; includeSubDomains' },
]

const nextConfig: NextConfig = {
  env: {
    // Safe to inline in browser code: the publishable key only reaches the
    // `anon` role. RLS and grants protect every table.
    AMPLIFY_BACKEND_URL: process.env.AMPLIFY_BACKEND_URL,
    AMPLIFY_BACKEND_PUBLISHABLE_KEY: process.env.AMPLIFY_BACKEND_PUBLISHABLE_KEY,
  },
  async headers() {
    return [
      {
        // Everything except the bridge page, which other agent sites frame.
        source: '/((?!agentic/bridge).*)',
        headers: baseHeaders,
      },
      {
        // The Open Agentic Web bridge: no X-Frame-Options, and any origin may frame it.
        source: '/agentic/bridge/:path*',
        headers: [
          { key: 'Content-Security-Policy', value: bridgeContentSecurityPolicy },
          { key: 'X-Content-Type-Options', value: 'nosniff' },
          { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
          { key: 'Permissions-Policy', value: 'camera=(), microphone=(), geolocation=()' },
        ],
      },
      {
        // Public agent artifacts: another agent site's browser fetches these directly,
        // with no credentials, so they carry the CORS header the spec asks for.
        source: '/agentic/:path*',
        headers: [{ key: 'Access-Control-Allow-Origin', value: '*' }],
      },
      {
        source: '/.well-known/:path*',
        headers: [{ key: 'Access-Control-Allow-Origin', value: '*' }],
      },
      {
        // The runtime's sandbox worker, with the policy the agentify-website skill asks
        // for: it may run blob scripts and reach nothing.
        source: '/agentic/runtime/sandbox-worker.js',
        headers: [
          {
            key: 'Content-Security-Policy',
            value: "default-src 'none'; script-src blob:; connect-src 'none'; worker-src 'none'",
          },
        ],
      },
    ]
  },
}

export default nextConfig
