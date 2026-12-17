/**
 * Sample delivered media that ships with the app in `public/demo/`.
 *
 * Both demo workspaces (the signed-in sample studio and the no-sign-in judge
 * sandbox) record the *real* SHA-256 of these files, so a judge can download a
 * frame, drop it on the proof page's verifier, and watch the digest match the
 * chain. `tests/upgrade.test.mjs` re-hashes the files from disk to prove the
 * constants below are the actual digests — if a file changes, the test fails.
 */

export type SampleMedia = {
  filename: string
  sha256: string
  size_bytes: number
  mime_type: string
  storage_key: string
}

export const SAMPLE_MEDIA = {
  cut01: {
    filename: 'ep08-cut-01.png',
    sha256: '270188f0e06555e499a562dd829511a10f73ed5eed8526135fb8ee4d22512c3a',
    size_bytes: 75658,
    mime_type: 'image/png',
    storage_key: '/demo/ep08-cut-01.png',
  },
  cut02: {
    filename: 'ep08-cut-02.png',
    sha256: '85a617082b2f8eaec414a6a465d26dfda909e4b0972c1280764c6ea00296eadb',
    size_bytes: 64527,
    mime_type: 'image/png',
    storage_key: '/demo/ep08-cut-02.png',
  },
  cut03: {
    filename: 'ep08-cut-03.png',
    sha256: '0f5d76c2cb12121c9965c2ce346be3b35a45d48cd3c565285afe50425b684434',
    size_bytes: 78163,
    mime_type: 'image/png',
    storage_key: '/demo/ep08-cut-03.png',
  },
  cut04: {
    filename: 'ep08-cut-hands.mp4',
    sha256: '9cee7ac2019e6f77bc19b2af2c164b1aa8bb35455a764d88d2ecbcd88d23c89b',
    size_bytes: 12059,
    mime_type: 'video/mp4',
    storage_key: '/demo/ep08-cut-hands.mp4',
  },
} satisfies Record<string, SampleMedia>

export const SAMPLE_MEDIA_LIST: SampleMedia[] = Object.values(SAMPLE_MEDIA)
