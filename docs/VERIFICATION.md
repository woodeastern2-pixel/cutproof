# Verification log — award upgrade

Run on 2026-12-17 in the build sandbox (Node 24.24.0, no Docker, no AWS credentials).

## Static checks

| Command | Result |
|---|---|
| `npm run lint` | clean, no warnings |
| `npm test` | 21 / 21 passing (10 original + 11 upgrade) |
| `npm run test:schema` | 1 / 1 passing — applies **both** migrations in PGlite |
| `npm run build` | success; routes `/`, `/demo`, `/studio`, `/proof/[slug]`, `/api/preflight` |
| `npm run test:rls` | **not run** — needs `aws amplifygen3 local run` (Docker + AWS CLI) |

The schema test now also asserts: attaching media appends exactly one `media.attached`
event with the digest; a malformed digest is rejected (`cuts_media_sha256_format`);
an anonymous sign-off succeeds on a published project and is owned by the studio
owner (`user-a`), appends a `review.submitted` event with `cut_no`, and fails on a
private project; reviews cannot be updated or deleted by anon **or** the owner; and
the whole chain recomputes after the new events.

`tests/upgrade.test.mjs` re-hashes the four files in `public/demo/` and compares
them to `lib/sample-media.ts`, so the sample proof can never drift from the files
it ships.

## Headless browser walkthrough

Chromium (headless shell), 1440×1000 and 390×844, zero console errors and zero page
errors on every page.

### Judge sandbox (`/demo`)

| Assertion | Result |
|---|---|
| Landing has **Launch Interactive Demo (No Sign-in)** | pass |
| Demo opens the 4-cut episode at 72 / 120 cr with 1 duplicate risk | pass |
| Media chips present on cuts with a delivered file | pass |
| Cut 04 drawer shows “Blocked — duplicate of Cut 02” and *Start generation* is disabled | pass |
| Pasting Cut 02's prompt + seed/ref into **New cut** shows 100% match and disables *Add cut* | pass |
| Switching that shot to 1080p shows “Blocked: 60 credits needed, 48 left in the hard cap” | pass |
| 480p cut saves; dropping `ep08-cut-03.png` records its SHA-256 and shows `SHA-256 recorded` | pass |
| The studio chain shows **Delivered media fingerprinted** | pass |
| `/proof/judge-demo` shows **Chain verified** | pass |
| Dropping `ep08-cut-02.png` → “Match — this file is Cut 02” with identical digests | pass |
| Dropping `ep08-cut-01.png` matches Cut 01 (the check discriminates) | pass |
| Client sign-off (Daniel Cho / Amplify judging panel) appears in history and as a chain event | pass |
| **Download JSON manifest** produces a sealed document (see below) | pass |
| Print media renders the certificate without app chrome | pass |
| Mobile demo and mobile proof render without layout breakage | pass |

### Signed-in sample studio (`/` → Open the sample studio)

| Assertion | Result |
|---|---|
| EP08 board at 96 / 120 cr with 1 duplicate risk, media chips, chain verified | pass |
| `/proof/ep08-rooftop-reunion` shows 4 delivered files, the seeded sign-off, and no private prompt/negative/ref text | pass |
| A revision-request sign-off from the proof page lands in the history and the chain | pass |

## Exported manifest (sandbox run)

```json
{
  "schema": "cutproof.provenance/1",
  "chain": { "verification": "valid", "event_count": 18 },
  "production": { "totals": { "cuts": 4, "credits": 72, "usd_low": 3.6, "usd_high": 5.76 } },
  "media": [
    { "cut_no": 1, "filename": "ep08-cut-01.png", "sha256": "270188f0e0…" },
    { "cut_no": 2, "filename": "ep08-cut-02.png", "sha256": "85a617082b…" },
    { "cut_no": 3, "filename": "ep08-cut-hands.mp4", "sha256": "9cee7ac201…" },
    { "cut_no": 5, "filename": "ep08-cut-03.png", "sha256": "0f5d76c2cb…" }
  ],
  "client_reviews": [
    { "reviewer_name": "Mina Park", "status": "approved", "cut_no": 1 },
    { "reviewer_name": "Daniel Cho", "status": "approved", "cut_no": null }
  ],
  "integrity": { "algorithm": "SHA-256", "digest": "643f47c428785287b7c1fe4d5c0e36e58a552bd0fa9c200be381863c720e6d31" }
}
```

The digest recomputes over the document minus `integrity` (`stableStringify`), which
`tests/upgrade.test.mjs` checks, including a tamper case.

## Not verified here

- `npm run test:rls` and a real `aws amplifygen3 deploy` (no Docker / AWS CLI / credentials).
- The optional model enrichment path with a live key (the route returns the heuristic
  report and an honest note when no key is configured; the OpenAI and proxy request
  shapes were reviewed, not exercised).
- Anonymous sign-off rate limiting and email verification settings (documented as
  pre-launch steps).
