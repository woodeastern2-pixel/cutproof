# CutProof — Every AI cut, accounted for

**Category:** `#commercial-potential` · **Event:** AWS Amplify Your Ideas Hackathon (2027) · **Also entered in:** Open Agentic Web Challenge (Cognizant AI Lab Worldwide Agentic Web MVP profile 0.3)

> **Update 2026-12-17 — agent layer added.** CutProof now publishes its production ledger to AI agents, not only to people. See [Open Agentic Web — the agent layer](#open-agentic-web--the-agent-layer-new-2026-12-17).

CutProof is a production ledger, credit guard, and tamper-evident proof page for solo AI video / webtoon studios and small commercial AI content agencies. It turns scattered prompts, seeds, model settings, credit spend, review status, delivered files, and client approvals into one calm production board — then publishes a read-only proof page that anyone can verify and a signed provenance certificate a client can file.

Built on **Next.js 16 + AWS Amplify Gen 3** (managed PostgreSQL, Better Auth sign-in, and a PostgREST-compatible Data API) with **row-level security**, **database triggers**, a **SHA-256 hash chain**, **real file fingerprinting in the browser**, **original-file storage in Amazon S3**, and **real generation runs** on **Amazon Bedrock** (`amazon.nova-canvas-v1:0`) or the studio's own API key (OpenAI Images, Fal.ai, or a custom webhook).

![CutProof judge sandbox](docs/screenshots/12-judge-demo-studio.png)

More screenshots: [landing with the no-sign-in demo](docs/screenshots/11-landing-demo-cta.png) · [duplicate guard](docs/screenshots/13-duplicate-guard-drawer.png) · [prompt preflight blocking a paid duplicate](docs/screenshots/14-preflight-duplicate.png) · [hard-cap preflight refusing a 1080p run](docs/screenshots/15-preflight-hardcap.png) · [media attached and hashed](docs/screenshots/16-media-attached.png) · [proof page with verifier, sign-off and export](docs/screenshots/17-proof-upgrade-overview.png) · [file verified against the cut record](docs/screenshots/18-verify-media-match.png) · [client sign-off in the chain](docs/screenshots/19-client-signoff.png) · [print certificate](docs/screenshots/20-certificate-print-preview.png) · [mobile demo](docs/screenshots/21-demo-mobile.png) · [mobile proof](docs/screenshots/22-proof-mobile.png)

---

## Try it in one click

Open `/` and press **Launch Interactive Demo (No Sign-in)**. It opens a fully interactive studio sandbox with a four-cut vertical AI short-drama episode — no account, no backend, no setup:

| What a judge can test | Where |
|---|---|
| Run AI generation end to end | Open any draft → **Run sandbox generation**: credits are locked first, the file is hashed and chained, and the cut lands *In review* — reopening it offers no second paid run |
| Real SHA-256 file hashing | Drop a frame on any cut's *Delivered media* box, or press **Download original file** on the proof page and drop that file back into **Verify media file** |
| Duplicate-click / duplicate-prompt guard | Cut 04 is a draft that duplicates Cut 02 — *Start generation* is disabled. Pasting Cut 02's prompt into **New cut** blocks *Add cut* too |
| Prompt preflight | **New cut** → type a prompt: duplicate similarity, missing aspect ratio/duration, character lock, camera jump, physics risk |
| Hard-cap cost guard | Switch the new cut to 1080p (60 cr against 48 cr left) — the run is refused before spend |
| Client sign-off | Proof page → *Client review & sign-off* → submit a decision; it appears in the history and the hash chain |
| AI disclosure & provenance certificate | Proof page → *Print / save as PDF* or *Download JSON manifest* (sealed with its own SHA-256) |
| Reset | **Reset sandbox** in the header restores the four-cut episode |

The sandbox stores everything in `localStorage` under `cutproof.sandbox.v1`, separate from the signed-in sample studio (`cutproof.demo.v1`), and never touches a server.

---

## Open Agentic Web — the agent layer (new, 2026-12-17)

CutProof is now a site an agent can walk into. Alongside the human studio, `/agentic/` publishes the same production ledger through the [Cognizant AI Lab Worldwide Agentic Web MVP profile 0.3](https://github.com/cognizant-ai-labs/agentic-web/blob/main/docs/worldwide_agentic_web_mvp_spec.md): a public manifest, a resolved Neuro SAN network, a browser runtime with a no-key scripted demo and optional direct BYOK inference, and four actions the agent calls on this site.

![CutProof agentic surface](docs/screenshots/30-agentic-hero.png)

More: [the ledger an agent reads](docs/screenshots/31-agentic-board.png) · [a paid duplicate refused](docs/screenshots/32-agentic-quote-blocked.png) · [the publish confirmation](docs/screenshots/33-agentic-publish-dialog.png) · [the proof page the agent published](docs/screenshots/34-agentic-proof.png) · [file verified on that page](docs/screenshots/35-agentic-proof-verify.png) · [mobile](docs/screenshots/36-agentic-mobile.png)

### What was added in this update

| Piece | Where | What it is |
|---|---|---|
| Public manifest | `/agentic/agent-manifest.json` | Brand, network, `front_man` (`cutproof_studio_agent`), sample queries, the LLM router, the `nsdeploy-link/v1` exports, and `actions.agentTools` naming the four actions |
| Network | `/agentic/cutproof_studio.network.json`, `/agentic/cutproof_studio.hocon` | The resolved agent network (HOCON, as the spec asks) with one front agent that owns the four tools |
| Discovery | `/.well-known/nsdeploy.json`, `/.well-known/nsdeploy-agent.json`, `/agentic/links.json` | The link and MCP discovery files another site reads before it resolves this one |
| Runtime | `/agentic/runtime/` | The reference browser runtime (Apache-2.0 — see `public/agentic/runtime/NOTICE.md`), with documented demo/BYOK credential protections: sandboxed tool execution, provider settings, action confirmation |
| Agent page | `/agentic/index.html` | The ledger, four manual controls and chat work without a key. Optional BYOK uses the same network through a real provider |
| No-key router | `/api/agent-demo/v1/chat/completions` | Stateless OpenAI-compatible JSON/SSE script. Returns tool calls for the browser network; never invokes a model, executes website actions, or accepts visitor keys |
| Site actions | `/agentic/site-actions.js`, `/agentic/app.js`, `/agentic/studio-core.js` | The four actions, each wrapping the same function the page's own buttons call |
| Proof page | `/agentic/proof.html` | A static proof page the agent can point at, with the browser-side chain re-computation and file verifier |
| Bridge | `/agentic/bridge/action-bridge.html` | The frame another origin loads to run the reads this site shares, with `frame-ancestors *` on that one document |
| Host headers | `next.config.ts` | `Access-Control-Allow-Origin: *` on `/agentic/*` and `/.well-known/*`, a bridge-only CSP, and a `script-src blob:` policy for the runtime's sandbox worker |
| Ledger build | `scripts/build-agentic-ledger.mjs` | Rebuilds `public/agentic/ledger.json` and its hash chain from the sample episode, so the page never drifts from the studio data |

### The four actions

| Action | Effect | What it does | What it cannot do |
|---|---|---|---|
| `get_studio_state` | read | The episode, every cut with status/model/credits, the budget and what is left, duplicate fingerprints, the rate card, the chain seal, and the list of things this site refuses | change anything |
| `quote_run` | read | Prices one planned run against the remaining hard cap and checks the prompt against cuts already paid for (exact and near-duplicate), plus continuity findings | start, spend, or reserve anything |
| `verify_media_hash` | read | Compares one SHA-256 with the delivered files in the ledger and names the cut, filename and size, or the digests it compared | read a file from the visitor's disk |
| `publish_proof` | irreversible | Appends one `proof.published` event, re-seals the ledger and returns the proof URL — after the visitor confirms in the page's own dialog | rewrite the site's files, or publish over a newer ledger (a stale `expected_version` is refused) |

The agent cannot add, edit, approve or delete a cut, attach a file, change the budget or take payment. Full prompts are never published: each cut carries a 180-character excerpt, a prompt hash and a generation fingerprint — the same rule the database applies to the public cut row.

### What was verified on 2026-12-17

- `npm run lint` — clean. The vendored runtime is excluded from ESLint (`public/agentic/runtime/**`) as third-party build output; every file CutProof wrote is linted.
- `npm test` — 33/33. `npm run test:schema` — 2/2. `npm run build` — passes, six static pages plus the existing API routes.
- Headless Chromium (1440×1000) against `next start`, zero console errors, zero page errors, zero failed requests:
  - the runtime boots on `/agentic/index.html` with network `cutproof_studio` and the four actions in its catalog;
  - `get_studio_state` returns 72/120 credits, 48 left, 4 cuts, 1 duplicate risk, 18 chain events, ledger version 1;
  - `quote_run` at 1080p/12s returns `blocked` — 60 credits against 48 left, and a 100% match with Cut 02's prompt when that prompt is used;
  - the same shot at 480p returns `warning` at 24 credits with 24 left;
  - `verify_media_hash` with Cut 01's digest answers `match: Cut 01 · ep08-cut-01.png`; a random digest matches nothing;
  - `publish_proof` opens the page's confirmation dialog, then appends event 19 and returns the proof page at ledger version 2; a second publish with `expected_version: 1` is refused with *“The ledger moved to version 2 since you read it”*;
  - the published proof page recomputes the chain (19 events) and the file verifier answers *Match — this is exactly the file recorded on Cut 01*;
  - cross-origin fetches from a second origin (`127.0.0.1:3100`) succeed for `agent-manifest.json`, `cutproof_studio.network.json`, `links.json` and `/.well-known/nsdeploy.json`.
- Historical limitation of the 2026-12-17 check: chat then needed BYOK, so that run exercised actions rather than chat. The 2026-12-18 local patch adds no-key chat; its current checks and deployment boundary are documented in `docs/NO_KEY_DEMO.md`.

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
7. **Real media fingerprinting and original-file storage** — drop a `.png`, `.jpg`, `.webp` or `.mp4` on a cut and the browser hashes it with `crypto.subtle.digest('SHA-256')`, renders a bounded thumbnail, and records `media_sha256`, `media_filename`, `media_size_bytes`, `media_mime_type`, `media_storage_key` and the preview on the cut. When `CUTPROOF_S3_BUCKET` is configured the same bytes are PUT to S3 through a short-lived presigned URL issued only to the signed-in owner, under a content-addressed key `cutproof/media/<project>/<sha256>/<name>`. Attaching or replacing a file appends a `media.attached` event carrying the digest to the hash chain.
8. **Run AI generation** (`/api/generate`) — the button runs a real model call, in this order: the credit lock (`draft → generating`, one conditional update) happens **before** any provider is called, then the server re-reads that cut as the signed-in user (bearer JWT + RLS), calls the provider, hashes the output, stores it in S3, and writes media + provider + `in review` in a single update that the trigger turns into `media.attached` + `generation.completed`. Providers: **AWS Bedrock** (Nova Canvas, server IAM role), **BYOK OpenAI `gpt-image-1`**, **BYOK Fal.ai**, **custom webhook**, and a **sandbox simulation** that runs the whole path for free on the bundled sample frames. BYOK keys are sent per request and never written to the database, the chain, or the logs.
9. **Public proof page** (`/proof/<slug>`) — title, public summary, included cuts, AI usage by model and engine, credit totals, the delivered-file digest per cut, a **Download original file** button per cut (presigned S3 GET, or the bundled sample in `/demo`), client sign-offs, and a SHA-256 chain of custody that the page recomputes in the browser.
10. **Verify media file** — a dropzone on the proof page re-hashes any file a client or contest organiser drops and tells them whether it is *exactly* the asset recorded on a cut, with both digests side by side. The file is never uploaded.
11. **Client review & sign-off** — reviewers record a name, organisation, decision (Approved / Revision requested), optional cut, and comment. Sign-offs are append-only, open without an account on published proofs only, and enter the same hash chain as production events.
12. **AI disclosure & provenance certificate** — a print-to-PDF certificate view and a downloadable JSON manifest carrying the full chain, every cut's model/credits/media digest, the sign-off history, and the AI-use statement, sealed with its own SHA-256.
13. **Database-enforced integrity** — triggers validate status transitions, require exactly one attempt's credit cost when entering `generating`, lock billing fields at all other times, resolve review ownership, and append hash-chained proof events. Clients have `SELECT` only on `proof_events`.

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
│              ├── projects, cuts                 public-safe columns (+ media digests, generation_provider)
│              ├── cut_reviews                    append-only client sign-off
│              ├── cut_generation                 owner-only run record (job id, model, object key)
│              ├── project_private, cut_private   owner-only RLS, no anon grant
│              ├── proof_events                   append-only SHA-256 chain
│              └── triggers (private schema)
│                    ├── guard_cut_transition   state machine + credit commit
│                    ├── log_project_event      project / publish events
│                    ├── log_cut_event          cut lifecycle, media.attached,
│                    │                           generation.completed / generation.failed
│                    ├── set_review_owner       resolves owner from the project
│                    ├── log_review_event       review.submitted events
│                    ├── proof_event_chain      prev_hash + digest + SHA-256
│                    └── touch_updated_at
│
├── Route handlers (Node runtime, server-only SDKs)
│     ├── /api/generate        provider call → SHA-256 → S3 → one DB completion
│     ├── /api/media/upload-url presigned PUT for the owner's project only
│     ├── /api/media/download  presigned GET for media on a published proof
│     ├── /api/media/config    which switches are on (no secrets)
│     └── /api/preflight       optional model-assisted prompt review
│
├── Amazon S3 (CUTPROOF_S3_BUCKET)      originals, content-addressed keys
├── Amazon Bedrock (Nova Canvas)        server IAM credentials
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
- `migrations/20261217140000_cutproof_s3_and_generation.sql` — `cuts.generation_provider`, the owner-only `cut_generation` table, and `generation.completed` / `generation.failed` chain events.
- `lib/storage.ts` / `lib/storage-mode.ts` — S3 keys, presigned upload/download, storage-mode helpers for the UI.
- `lib/generator.ts` — provider execution (Bedrock, BYOK OpenAI/Fal/webhook, sandbox) with digest output.
- `lib/generation-meta.ts` — the provider catalog shared by the picker, the routes, and the proof page.
- `lib/server-data.ts` — server-side Data API client scoped to the caller's bearer JWT.
- `lib/backend.ts` — Amplify backend client from `AMPLIFY_BACKEND_URL` and `AMPLIFY_BACKEND_PUBLISHABLE_KEY`.
- `lib/amplify-adapter.ts` — all live queries and mutations through the SDK.
- `lib/demo-adapter.ts` — one factory, two local studios (sample studio and judge sandbox).
- `lib/hash.ts` — prompt hash, generation fingerprint, chain verification (Web Crypto).
- `lib/media.ts` — file SHA-256, MIME resolution, thumbnails, verification.
- `lib/pricing.ts` / `lib/cost-guard.ts` — rate card, quotes, forecasts.
- `lib/preflight.ts` — duplicate similarity and continuity/physics heuristics.
- `lib/certificate.ts` — manifest builder, disclosure statement, stable JSON sealing.
- `lib/sample-media.ts` — the real digests of the four sample files shipped in `public/demo/`.
- `app/` — `/` landing, `/demo` judge sandbox, `/studio`, `/proof/[slug]`, `/api/preflight`, `/api/generate`, `/api/media/*`.
- `tests/` — unit tests, upgrade tests, generation/storage tests, PGlite SQL/RLS/chain tests (base schema + both upgrades), live local-backend RLS test.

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
- Delivered media is published as metadata plus a digest: the digest, filename, size, MIME, storage key and a thumbnail live on the public cut row (thumbnail capped at 60,000 chars). The bytes themselves are served only through `/api/media/download`, which mints a presigned S3 URL **only** when the key belongs to a cut included in a published proof (or to the signed-in owner). A key that is not in a public proof returns 404.
- `media_sha256` is constrained to 64 lowercase hex characters and must be paired with a filename.
- `cut_generation` (provider job id, model, object key, error) is owner-only: no `anon` grant and no `anon` policy, so a public proof can name the engine (`cuts.generation_provider`) but never a provider job id or ARN.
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

Event types: `project.created`, `proof.published`, `proof.unpublished`, `cut.created`, `cut.updated`, `cut.deleted`, `generation.started`, `generation.completed`, `generation.failed`, `cut.review_ready`, `cut.approved`, `cut.defect_flagged`, `media.attached`, `review.submitted`.

One completion update writes two events. When a run finishes, the server sets the media columns, `generation_provider` and `status = review` in a single statement; the trigger appends `media.attached` (the bytes) and then `generation.completed` (the run), so the chain reads:

```text
generation.started → media.attached → generation.completed
```

A run that fails from `generating` without a file appends `generation.failed` instead, and the cut returns to `defect` with the provider's reason — never stuck in `generating`.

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
| `runGeneration` | Refuses a cut that is not already in `generating`, so the lock — and the charge — must have happened first. |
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

### Optional: original-file storage (S3) and real generation (Bedrock)

Both are off by default, and the app says so in the studio. Turn them on with environment variables on the deployment:

```bash
# Original delivered files (presigned upload + presigned download)
CUTPROOF_S3_BUCKET=cutproof-media-042070369452-us-east-1
CUTPROOF_S3_REGION=us-east-1          # falls back to AWS_REGION
CUTPROOF_S3_PREFIX=cutproof           # key prefix, default "cutproof"

# Real generation on the deployment's own AWS credentials
CUTPROOF_GENERATION_PROVIDER=bedrock  # or CUTPROOF_BEDROCK_ENABLED=1
CUTPROOF_BEDROCK_REGION=us-east-1
CUTPROOF_BEDROCK_IMAGE_MODEL=amazon.nova-canvas-v1:0
# CUTPROOF_FAL_MODEL=fal-ai/flux/schnell      # default for BYOK Fal
# CUTPROOF_OPENAI_IMAGE_MODEL=gpt-image-1     # default for BYOK OpenAI
# CUTPROOF_GENERATION_TIMEOUT_MS=120000
```

With no bucket, the studio still hashes and chains every file, keeps the digest, and labels the cut "digest recorded — the original file was not retained". With no Bedrock flag, the Bedrock option is hidden and BYOK/sandbox remain available. The browser-local judge sandbox (`/demo`) never needs either.

### Tests and checks

```bash
npm run lint          # ESLint, clean
npm run build         # Next.js 16 production build
npm test              # 33 unit tests: hashing, fingerprint, pricing, guard, chain,
                      # media digests, cost guard, preflight, manifest sealing,
                      # S3 keys, provider catalog, BYOK calls, sandbox generation
npm run test:schema   # PGlite (PostgreSQL WASM): runs all three migrations, RLS,
                      # triggers, media + generation events, anonymous review
                      # inserts, chain, cascade
npm run test:rls      # requires `aws amplifygen3 local run` (Data API + Better Auth round trip)
```

`test:schema` needs no Docker: it runs against PGlite, a real PostgreSQL engine compiled to WebAssembly, and verifies owner/second-user/anon permissions, private grants, public projection, chain hashing, media `media.attached` events, the `generation_provider` enum, the owner-only `cut_generation` table, `media.attached` + `generation.completed` ordering from one completion update, `generation.failed`, anonymous sign-off on a published project, refusal on a private one, append-only reviews, and cascade deletion.

`tests/generation.test.mjs` covers the storage and generation layer without a network: content-addressed key round-trips, filename traversal rejection, download/preview URL rules, the provider catalog, Nova Canvas/OpenAI/Fal frame presets, the SSRF guard on webhooks, a mocked `gpt-image-1` call (asserting the key never appears in an error), a mocked webhook returning base64 and a file URL, and the sandbox run returning the real digest of a bundled file.

`tests/upgrade.test.mjs` also re-hashes the four files in `public/demo/` and asserts they equal the digests recorded in `lib/sample-media.ts`, so the sample proof can never drift from the files it ships.

### Verified in this build

- `npm run lint` — passed with no warnings/errors.
- `npm run build` — passed (Next.js 16.4.6; routes `/`, `/demo`, `/studio`, `/proof/[slug]`, `/api/preflight`, `/api/generate`, `/api/media/config|upload-url|download`).
- `npm test` — 33/33 passing.
- `npm run test:schema` — 2/2 passing (three migrations + RLS + media/generation events + review policies + chain).
- Headless Chromium walkthrough (1440×1000), zero console/page errors:
  landing → `/demo` sandbox (4 cuts, duplicate draft blocked) → new cut → **Run sandbox generation** → cut lands *In review* with `ep08-cut-02.png`, its digest and the provider shown → reopening the cut offers no second paid run → `/proof/judge-demo` chain verified (19 events) → **Download original file** returns 75,658 bytes whose SHA-256 matches the recorded digest → dropping that file into **Verify media file** answers *Match — Cut 01 “Rooftop wide — dusk”*.
- Not run here: `npm run test:rls`, a real S3 PUT, a real Bedrock call, and an AWS deployment (no Docker, AWS CLI, or AWS credentials in the build sandbox — the Bedrock/BYOK paths are covered by mocked-fetch tests).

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

### AWS setup for storage and generation

The app runs without any of this; each step below switches one capability on.

1. **S3 bucket** (one per environment, private):

   ```bash
   aws s3api create-bucket --bucket cutproof-media-042070369452-us-east-1 \
     --region us-east-1
   aws s3api put-public-access-block --bucket cutproof-media-042070369452-us-east-1 \
     --public-access-block-configuration BlockPublicAcls=true,IgnorePublicAcls=true,BlockPublicPolicy=true,RestrictPublicBuckets=true
   aws s3api put-bucket-cors --bucket cutproof-media-042070369452-us-east-1 \
     --cors-configuration '{"CORSRules":[{"AllowedOrigins":["https://preview-o3ht--cutproof.amplify.app","http://localhost:3000"],"AllowedMethods":["PUT","GET"],"AllowedHeaders":["*"],"ExposeHeaders":["ETag"],"MaxAgeSeconds":3600}]}'
   ```

   Then set `CUTPROOF_S3_BUCKET=cutproof-media-042070369452-us-east-1` and `CUTPROOF_S3_REGION=us-east-1` on the Amplify app.

2. **IAM policy for the Amplify SSR compute role.** The route handlers use the default AWS credential chain, so the role the app runs as needs:

   ```json
   {
     "Version": "2012-10-17",
     "Statement": [
       {
         "Effect": "Allow",
         "Action": ["s3:PutObject", "s3:GetObject", "s3:HeadBucket"],
         "Resource": [
           "arn:aws:s3:::cutproof-media-042070369452-us-east-1",
           "arn:aws:s3:::cutproof-media-042070369452-us-east-1/*"
         ]
       },
       {
         "Effect": "Allow",
         "Action": ["bedrock:InvokeModel"],
         "Resource": ["arn:aws:bedrock:us-east-1::foundation-model/amazon.nova-canvas-v1:0"]
       }
     ]
   }
   ```

   Nothing is deleted by the app, and no `s3:ListBucket` is needed (only `HeadBucket` for the health probe).

3. **Bedrock model access.** In the Bedrock console for `us-east-1`, open *Model access* and request **Amazon Nova Canvas**. Then set `CUTPROOF_GENERATION_PROVIDER=bedrock` (and optionally `CUTPROOF_BEDROCK_REGION`). Until access is granted the route answers 503 with "Enable model access for this account…" instead of hanging.

4. **Redeploy** so the new env vars reach the build/runtime:

   ```bash
   aws amplifygen3 deploy                 # preview
   ```

`/api/media/config` tells you what is actually on: `{"storage":{"configured":true,"bucket":"…"},"generation":{"bedrock":true,…}}`. The studio's provider picker reads it, so a misconfigured deployment hides the option instead of failing mid-run.

After changing a migration locally, regenerate the client types if you have the local stack running:

```bash
aws amplifygen3 local gen-types --output-file lib/db.types.ts
```

`lib/db.types.ts` in this repo is hand-maintained to mirror all three migrations so the project builds without Docker.

### Before public launch

- Consider `"requireEmailVerification": true` in `amplify.jsonc` `backend.auth` (currently off, the Amplify default) and configure a custom SMTP sender for auth email if you expect more than a handful of sign-ups.
- Anonymous sign-off is open on published proofs by design. Add rate limiting (e.g. a Lambda authorizer or an Amplify rule) before promoting a busy public proof URL.
- Originals are served through `/api/media/download`, which presigns only for media on a published proof (or the owner's own cuts). If you later host private proofs, tighten it further with a per-proof signed token; today the rule is "public proof ⇒ downloadable file", which is the point of the product.
- The bucket is private with public access blocked; every download is a short-lived (15 min) presigned GET. Set an S3 lifecycle rule (e.g. expire originals after 180 days) if you do not want to keep every delivered file forever.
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
| `CUTPROOF_S3_BUCKET` / `CUTPROOF_S3_REGION` / `CUTPROOF_S3_PREFIX` | optional S3 bucket for originals | No (bucket name only) |
| `CUTPROOF_GENERATION_PROVIDER=bedrock` / `CUTPROOF_BEDROCK_REGION` / `CUTPROOF_BEDROCK_IMAGE_MODEL` | optional server-side Bedrock generation | No |
| `CUTPROOF_GENERATION_TIMEOUT_MS`, `CUTPROOF_FAL_MODEL`, `CUTPROOF_OPENAI_IMAGE_MODEL` | optional generation tuning | No |
| BYOK API keys (OpenAI, Fal, webhook bearer) | typed by the studio per run, browser memory only | Yes — never stored server-side |
| Any AWS credentials / SMTP secrets | never in this repo | Yes — keep in AWS/CLI/`.secrets/` (gitignored) |

No secrets are committed. `.env*`, `.secrets/`, `amplify.local.json`, and `.amplify/` are in `.gitignore`.

---

## Security headers

`next.config.ts` sets:

- `Content-Security-Policy` (scripts/styles limited to self + Next's inline needs; `img-src`/`media-src` allow `data:`/`blob:`/`https:` because presigned S3 downloads redirect to the bucket host; `connect-src` allows the Amplify backend, HTTPS, and localhost dev ports);
- `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, `Referrer-Policy: strict-origin-when-cross-origin`;
- `Permissions-Policy: camera=(), microphone=(), geolocation=()`;
- `Strict-Transport-Security` (ignored on localhost HTTP, active on Amplify HTTPS).

## Limitations and next steps

- CutProof calls **one** model per run and returns a single still or clip. Bedrock video (`amazon.nova-reel-v1:0`) needs the async control-plane API (`StartAsyncInvoke` → poll → S3 output) and is deliberately not wired yet; video today comes from BYOK Fal or your own webhook, or you attach the render by hand. The `GenerationProvider` enum has room for `bedrock-reel` when that lands.
- The Higgsfield/Runway/Veo rate cards in `lib/pricing.ts` are planning assumptions, not provider quotes; only the Bedrock and BYOK calls are real. Credits are CutProof's ledger unit, not vendor billing.
- Generated images are stored and hashed, but the thumbnail on the public cut row is only produced when the file is dropped in the browser. An API-generated image therefore shows a provider chip and a download button rather than an inline thumbnail until it is re-attached.
- BYOK webhooks are restricted to public https hosts (no private IPs, no credentials in the URL), but they are still user-supplied endpoints; treat them as trusted studio input.
- The rate card is static presets in `lib/pricing.ts` rather than per-workspace editable pricing.
- Prompt similarity is lexical (tokens + word pairs), not embedding-based. It catches paste/one-word-edit duplicates, which is the expensive case; the optional model route adds semantic notes.
- Anonymous sign-off has no rate limiting in this build (see *Before public launch*).
- Auth is email/password only (the simplest Amplify Gen 3 path); social providers can be added in `amplify.jsonc` `backend.auth.socialProviders`.
- The browser demo adapters are intentionally local-only and not a substitute for the RLS-backed Amplify path.

## License

MIT — see [LICENSE](LICENSE). Copyright (c) 2026 Junghwan Han (Eastern Wood Studio).
