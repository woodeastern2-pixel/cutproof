# CutProof — Every AI cut, accounted for

**Category:** `#commercial-potential` · **Event:** AWS Amplify Your Ideas Hackathon (2027)

CutProof is a production ledger, credit guard, and tamper-evident proof page for solo AI video / webtoon studios and small commercial AI content agencies. It turns scattered prompts, seeds, model settings, credit spend, review status, delivered files, and client approvals into one calm production board — then publishes a read-only proof page that anyone can verify and a signed provenance certificate a client can file.

Built on **Next.js 16 + AWS Amplify Gen 3** (managed PostgreSQL, Better Auth sign-in, and a PostgREST-compatible Data API) with **row-level security**, **database triggers**, a **SHA-256 hash chain**, and **real file fingerprinting in the browser**.

![CutProof judge sandbox](docs/screenshots/12-judge-demo-studio.png)

More screenshots: [landing with the no-sign-in demo](docs/screenshots/11-landing-demo-cta.png) · [duplicate guard](docs/screenshots/13-duplicate-guard-drawer.png) · [prompt preflight blocking a paid duplicate](docs/screenshots/14-preflight-duplicate.png) · [hard-cap preflight refusing a 1080p run](docs/screenshots/15-preflight-hardcap.png) · [media attached and hashed](docs/screenshots/16-media-attached.png) · [proof page with verifier, sign-off and export](docs/screenshots/17-proof-upgrade-overview.png) · [file verified against the cut record](docs/screenshots/18-verify-media-match.png) · [client sign-off in the chain](docs/screenshots/19-client-signoff.png) · [print certificate](docs/screenshots/20-certificate-print-preview.png) · [mobile demo](docs/screenshots/21-demo-mobile.png) · [mobile proof](docs/screenshots/22-proof-mobile.png)

---

## Try it in one click

Open `/` and press **Launch Interactive Demo (No Sign-in)**. It opens a fully interactive studio sandbox with a four-cut vertical AI short-drama episode — no account, no backend, no setup:

| What a judge can test | Where |
|---|---|
| Real SHA-256 file hashing | Drop a frame on any cut's *Delivered media* box, or download `/demo/ep08-cut-02.png` and verify it on the proof page |
| Duplicate-click / duplicate-prompt guard | Cut 04 is a draft that duplicates Cut 02 — *Start generation* is disabled. Pasting Cut 02's prompt into **New cut** blocks *Add cut* too |
| Prompt preflight | **New cut** → type a prompt: duplicate similarity, missing aspect ratio/duration, character lock, camera jump, physics risk |
| Hard-cap cost guard | Switch the new cut to 1080p (60 cr against 48 cr left) — the run is refused before spend |
| Client sign-off | Proof page → *Client review & sign-off* → submit a decision; it appears in the history and the hash chain |
| AI disclosure & provenance certificate | Proof page → *Print / save as PDF* or *Download JSON manifest* (sealed with its own SHA-256) |
| Reset | **Reset sandbox** in the header restores the four-cut episode |

The sandbox stores everything in `localStorage` under `cutproof.sandbox.v1`, separate from the signed-in sample studio (`cutproof.demo.v1`), and never touches a server.

---

## What it does

1. **Studio accounts** — email/password sign-up and sign-in through Amplify Gen 3's managed Better Auth backend. Sessions are sent as short-lived JWTs to the Data API, so `auth.uid()` and `TO authenticated` RLS policies apply to every query.
2. **Storyboard cut management** — each project holds cuts with cut number, title, model, resolution, duration, full prompt, negative prompt, seed/reference labels, credit cost, attempt count, and a review state:
   `draft → generating → review → approved` with `defect` branches.
3. **Credit budget tracker** — a visible budget meter (credits committed, remaining, percentage, dollar equivalent), per-cut unit-cost preview before spend, and warnings at 75% and over budget.
4. **Multi-model cost calculator** — eight rate-card presets including Seedance 2.5 Flash, Seedance 2.0 Mini, Kling 1.6, Runway Gen-4 and Nano Banana, each priced by duration × resolution multiplier. `lib/cost-guard.ts` turns that into a quote against the *remaining* budget.
5. **Hard-cap project budget guard** — `quoteRun()` classifies every planned run as `ok`, `warning` (≤ 20% of the cap would remain) or `blocked` (cost > remaining). The **Hard-cap forecast** rail card projects every pending cut in cut order, and the guard is enforced again at *Start generation* in the adapter and by the database transition trigger.
6. **Prompt preflight** — a deterministic engine (`lib/preflight.ts`) that always works offline:
   - exact duplicate (prompt SHA-256 match against recent cuts) and near-duplicate (token + bigram Jaccard similarity ≥ 0.82 warn, ≥ 0.94 block) detection against paid cuts;
   - continuity risks: missing aspect ratio, missing/contradictory duration, missing character or wardrobe lock, hard camera moves (“jump cut”, “whip pan”), physics traps (hands, props, liquids, mouths, mirrors) without a negative guard, short prompts, missing seed;
   - the hard-cap quote in the same panel.
   Optional server-side enrichment (`app/api/preflight/route.ts`) adds model findings when `OPENAI_API_KEY` or `PREFLIGHT_LLM_URL` is configured; without a key it returns the heuristic report and says so.
7. **Real media fingerprinting** — drop a `.png`, `.jpg`, `.webp` or `.mp4` on a cut and the browser hashes it with `crypto.subtle.digest('SHA-256')`, renders a bounded thumbnail, and records `media_sha256`, `media_filename`, `media_size_bytes`, `media_mime_type`, `media_storage_key` and the preview on the cut. Attaching or replacing a file appends a `media.attached` event carrying the digest to the hash chain.
8. **Public proof page** (`/proof/<slug>`) — title, public summary, included cuts, AI usage by model, credit totals, the delivered-file digest per cut, client sign-offs, and a SHA-256 chain of custody that the page recomputes in the browser.
9. **Verify media file** — a dropzone on the proof page re-hashes any file a client or contest organiser drops and tells them whether it is *exactly* the asset recorded on a cut, with both digests side by side. The file is never uploaded.
10. **Client review & sign-off** — reviewers record a name, organisation, decision (Approved / Revision requested), optional cut, and comment. Sign-offs are append-only, open without an account on published proofs only, and enter the same hash chain as production events.
11. **AI disclosure & provenance certificate** — a print-to-PDF certificate view and a downloadable JSON manifest carrying the full chain, every cut's model/credits/media digest, the sign-off history, and the AI-use statement, sealed with its own SHA-256.
12. **Database-enforced integrity** — triggers validate status transitions, require exactly one attempt's credit cost when entering `generating`, lock billing fields at all other times, resolve review ownership, and append hash-chained proof events. Clients have `SELECT` only on `proof_events`.

### The real problem behind it

The studio this was built for runs AI short dramas through Higgsfield and similar tools. On an actual Episode 08 production, pressing a slow "Generate" button more than once wasted 74 credits; physics defects (a hand passing through a phone) had to be tracked per cut; prompts, seeds, references, and credits were scattered across tools; clients approved work in chat threads; and contests now require clear AI-use disclosure and proof of the creative process. CutProof makes that workflow first-class — including the file itself.

---

## Architecture

```text
Browser (Next.js 16 App Router, React 19)
│
├── @aws-amplifygen3/backend-client-js
│     ├── /auth  →  Better Auth (email + password, session cookie / JWT)
│     └── /rest  →  PostgREST-compatible Data API (apikey + Bearer JWT)
│                         │
│                         ▼
│            PostgreSQL 17 (Amplify Gen 3 backend)
│              ├── projects, cuts                 public-safe columns (+ media digests)
│              ├── cut_reviews                    append-only client sign-off
│              ├── project_private, cut_private   owner-only RLS, no anon grant
│              ├── proof_events                   append-only SHA-256 chain
│              └── triggers (private schema)
│                    ├── guard_cut_transition   state machine + credit commit
│                    ├── log_project_event      project / publish events
│                    ├── log_cut_event          cut lifecycle + media.attached
│                    ├── set_review_owner       resolves owner from the project
│                    ├── log_review_event       review.submitted events
│                    ├── proof_event_chain      prev_hash + digest + SHA-256
│                    └── touch_updated_at
│
├── Browser-side crypto (lib/media.ts)
│     crypto.subtle.digest('SHA-256') over the dropped file + canvas thumbnail
│
└── Demo adapters (used ONLY when AMPLIFY_BACKEND_URL is absent at build time)
      ├── signed-in sample studio  — localStorage `cutproof.demo.v1`
      └── no-sign-in judge sandbox — localStorage `cutproof.sandbox.v1`
```

### Project shape

- `amplify.jsonc` — Amplify Gen 3 configuration (`name`, `deploy`, `backend.auth`). Gen 3 uses this file instead of a legacy `amplify.yml`.
- `migrations/20261217093000_create_cutproof_schema.sql` — tables, indexes, grants, RLS, triggers, hash-chain functions.
- `migrations/20261217120000_cutproof_media_and_reviews.sql` — media columns, new model ids, `media.attached` / `review.submitted` event types, `cut_reviews` table, review triggers and policies.
- `lib/backend.ts` — Amplify backend client from `AMPLIFY_BACKEND_URL` and `AMPLIFY_BACKEND_PUBLISHABLE_KEY`.
- `lib/amplify-adapter.ts` — all live queries and mutations through the SDK.
- `lib/demo-adapter.ts` — one factory, two local studios (sample studio and judge sandbox).
- `lib/hash.ts` — prompt hash, generation fingerprint, chain verification (Web Crypto).
- `lib/media.ts` — file SHA-256, MIME resolution, thumbnails, verification.
- `lib/pricing.ts` / `lib/cost-guard.ts` — rate card, quotes, forecasts.
- `lib/preflight.ts` — duplicate similarity and continuity/physics heuristics.
- `lib/certificate.ts` — manifest builder, disclosure statement, stable JSON sealing.
- `lib/sample-media.ts` — the real digests of the four sample files shipped in `public/demo/`.
- `app/` — `/` landing, `/demo` judge sandbox, `/studio`, `/proof/[slug]`, `/api/preflight`.
- `tests/` — unit tests, upgrade tests, PGlite SQL/RLS/chain test, live local-backend RLS test.

---

## Data model and RLS boundary

| Table | Contents | Client access |
|---|---|---|
| `projects` | title, client/slate, kind, aspect ratio, public summary, `is_public`, `public_slug`, timestamps | owner read/write; visitors read only rows with `is_public = true AND public_slug IS NOT NULL` |
| `project_private` | budget credits, USD cents per 100 credits, due date, private notes | **authenticated owner only**; no `anon` grant |
| `cuts` | cut no, title, model, resolution, duration, cost, billed credits, attempts, status, **prompt excerpt** (≤ 180 chars), prompt hash, fingerprint, `include_in_proof`, **media digest, filename, size, MIME, storage key, bounded thumbnail** | owner read/write; visitors read only `include_in_proof = true` cuts of public projects |
| `cut_private` | **full prompt**, negative prompt, seed label, reference pack, private notes | **authenticated owner only**; no `anon` grant |
| `cut_reviews` | project, cut, reviewer name/org, decision, comment, timestamp | owner read; visitors read published proofs; **insert allowed for published proofs only**; no update/delete grant |
| `proof_events` | project id, cut id, event type, public-safe payload, `prev_hash`, `event_hash`, `digest_input`, timestamp | read-only for everyone allowed by policy; **no INSERT/UPDATE/DELETE grant for any client** — only `SECURITY DEFINER` triggers append |

Key points:

- Full prompts are not a column on the public-safe `cuts` table at all. An anonymous `select prompt from cuts` fails with "column does not exist"; `cut_private` has no anonymous grant.
- The one anonymous write is a **sign-off on a published proof**: `cut_reviews` has an INSERT policy gated by `is_public AND public_slug IS NOT NULL`, no UPDATE/DELETE policy and no such grants. The studio owner is resolved by `private.set_review_owner()` from the project row — a visitor cannot choose whose review it is.
- Delivered media is published as data, not bytes: the digest, filename, size, MIME and a thumbnail live on the public cut row (thumbnail capped at 60,000 chars). Uploaded bytes stay in the browser in this build; wired S3/Amplify Storage is the next step.
- `media_sha256` is constrained to 64 lowercase hex characters and must be paired with a filename.
- RLS policies use `(select auth.uid())` wrapped in a subquery for one evaluation per statement, and every owner column is indexed.
- Cut event payloads omit cut titles and prompt text. Chain events stay opaque (`cut_no`, model, credits, status, hashes, media digest), so an excluded draft never leaks its name through the chain while the chain remains continuous.
- All trigger functions that bypass RLS live in a `private` schema the Data API does not expose. `EXECUTE` is revoked from `PUBLIC`; the review triggers are granted to `anon` as well because a visitor sign-off fires them.

### Status machine and credit commitment (database trigger)

`private.guard_cut_transition()` rejects:

- any transition outside `draft → generating`, `defect → generating`, `generating → review|defect`, `review → approved|defect`;
- entering `generating` unless `billed_credits = old.billed_credits + credit_cost` and `attempt_count = old.attempt_count + 1`;
- changing `billed_credits` or `attempt_count` while status is unchanged.

Together with the client's conditional update, this makes start-generation idempotent: two requests cannot both charge.

### Proof chain specification

For each project, events form an append-only chain:

```text
genesis_prev_hash = "0000…0000" (64 zeroes)

digest_input = prev_hash + "|" + project_id + "|" + event_type + "|"
             + (cut_id or "-") + "|" + payload::jsonb::text + "|"
             + created_at_utc (YYYY-MM-DDTHH:MI:SS.ffffffZ)

event_hash   = SHA-256_hex(digest_input)
```

`private.proof_event_chain()` runs before every insert into `proof_events`, takes a per-project `pg_advisory_xact_lock`, computes `prev_hash` from the last event, stores `digest_input`, and hashes with PostgreSQL's `sha256()`. The proof page, the studio, and the JSON manifest all recompute every hash in the browser to display **Chain verified**.

Event types: `project.created`, `proof.published`, `proof.unpublished`, `cut.created`, `cut.updated`, `cut.deleted`, `generation.started`, `cut.review_ready`, `cut.approved`, `cut.defect_flagged`, `media.attached`, `review.submitted`.

---

## Duplicate guard and preflight details

The generation fingerprint is a SHA-256 over:

```text
normalize(prompt) | model | resolution | duration_sec | normalize(seed_label) | normalize(ref_label)
```

`normalize()` trims, lowercases, and collapses whitespace, so casing/spacing changes cannot disguise the same paid generation.

| Stage | Behaviour |
|---|---|
| New cut modal | Computes the fingerprint live and warns if it matches any cut with `billed_credits > 0`. Saving as a draft requires an explicit checkbox; the "Add cut" button is disabled until then. |
| Prompt preflight | Adds near-duplicate detection (token + word-pair similarity) and continuity/physics findings, including the hard-cap quote. Advisory only — it never blocks a save, it informs it. |
| `createCut` | Repeats the duplicate check against the project's cuts. Throws `DUPLICATE_BLOCKED` unless `{ allowDuplicate: true }` was chosen for a draft. |
| `startGeneration` | Checks duplicate paid fingerprints **and** remaining project budget. Then updates with `.eq('id', cut.id).eq('status', cut.status)`; a second request or double-click matches 0 rows and returns a clear "already started" message without charging. |
| DB trigger | Re-validates the transition and the exact credit/attempt delta. |
| Proof chain | Every accepted transition is appended as a hash-chained event. |

Our sample episode demonstrates it: `EP08 · Rooftop Reunion` has a 120-credit budget, 96 credits committed (4 paid 24-credit cuts), and an alternate draft `Cut 05` that matches `Cut 02`'s fingerprint. The board flags 1 duplicate risk and blocks starting it. The judge sandbox carries the same construction at 72/120 credits so a new 24-credit cut lands exactly on the cap and a 60-credit 1080p cut is refused.

---

## Rate card assumptions

The cost calculator uses `lib/pricing.ts` (credits per second at 480p × resolution multiplier):

| Model | Vendor | cr/s | Note |
|---|---|---|---|
| Seedance 2.5 Flash | ByteDance | 2 | lowest cost · reference preserving (studio default) |
| Seedance 2.0 Mini | ByteDance | 1.2 | cheapest drafts |
| Kling 1.6 | Kuaishou | 2.5 | character consistency, mid rate |
| Kling 2.1 Pro | Kuaishou | 3.5 | character consistency, pro rate |
| Runway Gen-4 | Runway | 5 | strong motion, premium |
| Nano Banana | Google | 1.5 | keyframe stills |
| Veo 3 Fast | Google | 4 | fast draft |
| Manual | Custom | 1 | placeholder |

Resolution multipliers: 480p 1×, 720p 1.5×, 1080p 2.5×. 100 credits = $6.60 in the sample budget (24 credits ≈ $1.58). These are editable planning assumptions, not vendor quotes. The published certificate quotes a transparent $5–$8 per 100 credits band because the studio's private unit price is not public.

---

## Run locally

### Requirements

- Node.js 22.12+ (tested with Node 24.24 LTS) and npm.
- For the real local backend: Docker or Finch, and the latest **AWS CLI v2** (2.43.0+ includes `aws amplifygen3`). No AWS account is needed for `local run`.
- For deployment: AWS account credentials (`aws login` / `aws sso login`) and permissions for Amplify.
- For the hackathon's Agent Toolkit proof: install the skill with `aws agent-toolkit add-skill --skill-name aws-amplify` and restart your coding agent.

```bash
cd work/aws-amplify-hackathon
npm install
```

### Option A — full local Amplify Gen 3 stack (recommended)

```bash
aws amplifygen3 local run
```

This boots the local backend container, applies every migration in `migrations/` in filename order, and starts the Next.js dev server at `http://localhost:3000`. Sign up, then choose **Load the sample studio**.

Run the end-to-end RLS/Data API test while it is up:

```bash
npm run test:rls
```

### Option B — UI-only demo (no Docker / no AWS account)

If `AMPLIFY_BACKEND_URL` and `AMPLIFY_BACKEND_PUBLISHABLE_KEY` are not set at build/start time, the app uses the browser-local adapters: the signed-in sample studio and the no-sign-in judge sandbox. The UI is identical, including the proof page with a verified local hash chain and the media verifier. This is for reviewing the interface; the live Amplify path is what is deployed.

```bash
npm run dev          # or: npm run build && npm run start
```

Open `http://localhost:3000`; press **Launch Interactive Demo (No Sign-in)** for the sandbox or **Open the sample studio** for the signed-in demo. To reset, use **Reset sandbox** or clear site data for localhost.

### Optional AI enrichment

```bash
# server-side only; never exposed to the browser
OPENAI_API_KEY=sk-...            # direct OpenAI chat completion
OPENAI_PREFLIGHT_MODEL=gpt-4o-mini
# or any Bedrock-compatible proxy/Lambda that accepts {system, prompt}
PREFLIGHT_LLM_URL=https://...    PREFLIGHT_LLM_API_KEY=...
```

Without either variable the deterministic engine is used and the panel says "Heuristic engine only".

### Tests and checks

```bash
npm run lint          # ESLint, clean
npm run build         # Next.js 16 production build
npm test              # 21 unit tests: hashing, fingerprint, pricing, guard, chain,
                      # media digests, cost guard, preflight, manifest sealing
npm run test:schema   # PGlite (PostgreSQL WASM): runs both migrations, RLS, triggers,
                      # media events, anonymous review inserts, chain, cascade
npm run test:rls      # requires `aws amplifygen3 local run` (Data API + Better Auth round trip)
```

`test:schema` needs no Docker: it runs against PGlite, a real PostgreSQL engine compiled to WebAssembly, and verifies owner/second-user/anon permissions, private grants, public projection, chain hashing, media `media.attached` events, anonymous sign-off on a published project, refusal on a private one, append-only reviews, and cascade deletion.

`tests/upgrade.test.mjs` also re-hashes the four files in `public/demo/` and asserts they equal the digests recorded in `lib/sample-media.ts`, so the sample proof can never drift from the files it ships.

### Verified in this build

- `npm run lint` — passed with no warnings/errors.
- `npm run build` — passed (Next.js 16.4.6; routes `/`, `/demo`, `/studio`, `/proof/[slug]`, `/api/preflight`).
- `npm test` — 21/21 passing.
- `npm run test:schema` — 1/1 passing (both migrations + RLS + media events + review policies + chain).
- Headless Chromium walkthrough (desktop 1440×1000 and mobile 390×844), zero console/page errors:
  landing demo CTA → `/demo` sandbox (72/120 cr, 4 cuts, 1 duplicate risk) → duplicate drawer blocked → preflight flags an exact duplicate and disables *Add cut* → 1080p run blocked by the hard cap → 480p cut saved → PNG hashed and attached (`media.attached` in the chain) → `/proof/judge-demo` chain verified → dropped `ep08-cut-02.png` matched Cut 02 → client sign-off recorded → JSON manifest downloaded (chain valid, 4 media, 2 reviews, seal present) → print stylesheet rendered.
- Not run here: `npm run test:rls` and real AWS deployment (no Docker, AWS CLI, or AWS credentials in the build sandbox).

---

## Deploy to AWS Amplify Gen 3

```bash
aws amplifygen3 app list                 # verify credentials
aws amplifygen3 deploy                   # preview environment (default)
# open the Visit: URL, create an account, load sample studio, publish a proof page
aws amplifygen3 deploy -e production     # only after you confirm production
```

What `deploy` does:

1. Uploads the working tree (minus `.gitignore` paths such as `node_modules`, `.next`, `.amplify`, `.secrets`, `amplify.local.json`).
2. Runs `deploy.install` (`npm ci`) and `deploy.build` (`npx @aws-amplifygen3/adapter-nextjs`) on the build service.
3. Creates/updates the Amplify Gen 3 backend: PostgreSQL 17, Better Auth sign-in, and the PostgREST-compatible Data API, applying `migrations/` in filename order.
4. Injects `AMPLIFY_BACKEND_URL` and `AMPLIFY_BACKEND_PUBLISHABLE_KEY` into the build. `next.config.ts` inlines both for the browser client; the publishable key only grants the `anon` role and is safe to ship.

The app fits the Amplify **Basic (free)** plan: hosting, PostgreSQL, Better Auth, and the Data API incur no charges on that plan. The judge sandbox needs no backend at all.

After changing a migration locally, regenerate the client types if you have the local stack running:

```bash
aws amplifygen3 local gen-types --output-file lib/db.types.ts
```

`lib/db.types.ts` in this repo is hand-maintained to mirror both migrations so the project builds without Docker.

### Before public launch

- Consider `"requireEmailVerification": true` in `amplify.jsonc` `backend.auth` (currently off, the Amplify default) and configure a custom SMTP sender for auth email if you expect more than a handful of sign-ups.
- Anonymous sign-off is open on published proofs by design. Add rate limiting (e.g. a Lambda authorizer or an Amplify rule) before promoting a busy public proof URL.
- Media bytes are not stored server-side in this build. Add Amplify Storage (S3) and write the object key into `media_storage_key` if you need the file itself served from the proof page; the digest and thumbnail already work without it.
- Never commit `.secrets/`, `.env*`, or `amplify.local.json`; delete test users created by `tests/rls.test.mjs` if a run is interrupted before its cleanup.
- Keep private data out of `projects` / `cuts` columns: add new sensitive fields to a `*_private` table with owner-only RLS and no `anon` grant.

---

## Environment variables and secrets

| Variable | Where it comes from | Secret? |
|---|---|---|
| `AMPLIFY_BACKEND_URL` | injected by `aws amplifygen3 local run` / `deploy` | No |
| `AMPLIFY_BACKEND_PUBLISHABLE_KEY` | injected by Amplify (local value: `hpk_v1.local`) | No — publishable key only |
| `OPENAI_API_KEY` / `OPENAI_PREFLIGHT_MODEL` | optional, server-side only | Yes — set in the Amplify console |
| `PREFLIGHT_LLM_URL` / `PREFLIGHT_LLM_API_KEY` | optional Bedrock proxy/Lambda | The key is secret |
| Any AWS credentials / SMTP secrets | never in this repo | Yes — keep in AWS/CLI/`.secrets/` (gitignored) |

No secrets are committed. `.env*`, `.secrets/`, `amplify.local.json`, and `.amplify/` are in `.gitignore`.

---

## Security headers

`next.config.ts` sets:

- `Content-Security-Policy` (scripts/styles limited to self + Next's inline needs; `img-src` allows `data:`/`blob:` for thumbnails and previews; `connect-src` allows the Amplify backend, HTTPS, and localhost dev ports);
- `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, `Referrer-Policy: strict-origin-when-cross-origin`;
- `Permissions-Policy: camera=(), microphone=(), geolocation=()`;
- `Strict-Transport-Security` (ignored on localhost HTTP, active on Amplify HTTPS).

## Limitations and next steps

- CutProof records and guards production; it does **not** call Higgsfield/Runway/Veo APIs itself. Provider calls stay in each tool, and the operator presses *Start generation* in CutProof at the moment of spend. A future version could wrap provider generation behind the same idempotent action.
- Delivered files are hashed and thumbnailed in the browser; the bytes are not uploaded to this deployment. S3/Amplify Storage is the natural next integration for serving the originals.
- The rate card is static presets in `lib/pricing.ts` rather than per-workspace editable pricing.
- Prompt similarity is lexical (tokens + word pairs), not embedding-based. It catches paste/one-word-edit duplicates, which is the expensive case; the optional model route adds semantic notes.
- Anonymous sign-off has no rate limiting in this build (see *Before public launch*).
- Auth is email/password only (the simplest Amplify Gen 3 path); social providers can be added in `amplify.jsonc` `backend.auth.socialProviders`.
- The browser demo adapters are intentionally local-only and not a substitute for the RLS-backed Amplify path.
