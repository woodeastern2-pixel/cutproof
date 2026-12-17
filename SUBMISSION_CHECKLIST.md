# Amplify Your Ideas — submission checklist

**Deadline:** January 15, 2027, 11:59 PM PST = **January 16, 2027, 16:59 KST**
**Category tag:** `#commercial-potential`
**App name:** CutProof

## Already done in this workspace

- [x] Next.js 16 app in `work/aws-amplify-hackathon/` (landing, no-sign-in judge demo, studio board, proof page).
- [x] AWS Amplify Gen 3 configuration (`amplify.jsonc`) with managed Postgres + Better Auth + Data API.
- [x] Three SQL migrations: base schema (grants, RLS, private tables, triggers, SHA-256 chain), the media/review upgrade, and the S3 + generation upgrade (`cuts.generation_provider`, owner-only `cut_generation`, `generation.completed` / `generation.failed` events).
- [x] Real media fingerprinting **and original-file storage**: drag-and-drop `.png/.jpg/.webp/.mp4`, browser `crypto.subtle` SHA-256, thumbnail, presigned S3 upload under a content-addressed key, `media.attached` chain event, and a **Download original file** button on the proof page next to **Verify media file**.
- [x] Real AI generation runs: AWS Bedrock (`amazon.nova-canvas-v1:0`), BYOK OpenAI/Fal/custom webhook, and a sandbox simulation — all behind the credit lock, with `generation.completed` and `in review` written in one update.
- [x] Multi-model credit/USD calculator, hard-cap budget guard with a pending-cut forecast, and a deterministic prompt preflight (duplicates, continuity, physics) with optional server-side model enrichment.
- [x] Client review & sign-off (append-only, anonymous insert on published proofs only, chained `review.submitted` events).
- [x] AI disclosure & provenance certificate: print-to-PDF view and a downloadable JSON manifest sealed with its own SHA-256.
- [x] Zero-friction judge demo at `/demo`, with a four-cut episode, real sample media in `public/demo/`, and a reset button.
- [x] Unit tests (33, including S3 keys, provider catalog, mocked BYOK calls and the sandbox run), upgrade tests including sample-media digest integrity, two PGlite schema/RLS/chain tests, live local RLS test.
- [x] Headless browser walkthrough verified and fresh screenshots saved in `docs/screenshots/` (11–22).
- [x] English article (500+ words, ~1,700): `ARTICLE_DRAFT.md`.
- [x] Under-3-minute demo video script: `DEMO_SCRIPT.md`.
- [x] Demo video recorded from the live deployment and produced: `downloads/CutProof_Hackathon_Demo.mp4` — 2:15.5 (135.52 s), 1920×1080, H.264 High + AAC 48 kHz stereo, 25 fps, 25.8 MiB. English voiceover (5 scenes) + burned-in English subtitles, 1.25× crop-zoom on the certificate scenes. The closing scene **names the competition out loud** (“Built for the AWS Amplify Your Ideas Competition.”), both spoken and subtitled, and the closing card carries the same line. Reproducible from `video/` (`build_timeline.py` → `record.mjs` parts A/B → `record-outro.mjs` → `assemble.py`), which drives the live URL in headless Chromium at 1920×1080 and muxes the TTS narration, a quiet music bed and the subtitle overlays.
- [x] OSI open-source license: `LICENSE` (MIT, `Copyright (c) 2026 Junghwan Han (Eastern Wood Studio)`), `"license": "MIT"` in `package.json`, a License section in `README.md`, and GitHub detects the repository as MIT.
- [x] README with architecture, data model, cost guard, preflight, media + S3 flow, generation providers, local run, tests, and deploy steps (including the exact S3 bucket, CORS, IAM policy and Bedrock model-access setup).

## Needs the user's AWS account / GitHub / recording (not done here)

**Deployed build vs this commit:** the preview was redeployed after the S3/generation upgrade — deployment **`xh4kvya0km`**, **3 migrations applied**, with the S3 bucket and Bedrock turned on. Verified on the live app: `GET /api/media/config` → `storage.configured: true` (`cutproof-media-042070369452-us-east-1`, `us-east-1`, prefix `cutproof`, 50 MB limit) and `generation.bedrock: true` (`amazon.nova-canvas-v1:0`, providers `bedrock, byok-openai, byok-fal, byok-webhook, demo, manual`). `npm run test:rls` is still unrun (needs `aws amplifygen3 local run`).

**Known gap to fix in code (needs a redeploy):** on a configured build `proofApi` in `lib/studio-api.ts` reads only the Data API and never falls back to the browser sandbox store, so `/demo`'s four proof links (`Open proof & certificate`, `Proof live`, `Open proof`, `See the full chain`) 404 with “This proof is private or does not exist” unless a project happens to be published at slug `judge-demo`. That is currently the case (see step 7), so the links work, but the durable fix is the fallback — mirror the demo-mode behaviour when the live read returns nothing. Until then, unpublishing that proof breaks the judge demo's proof links again.

1. **Install prerequisites** (latest AWS CLI v2, Node 22.12+, Docker or Finch).
2. ~~**Install the Amplify skill and capture proof** (hackathon requirement #1)~~ — **done:**
   ```bash
   aws agent-toolkit add-skill --skill-name aws-amplify
   ```
   Screenshot of the skill installed in AWS Agent Toolkit captured for the Builder Center submission: `downloads/aws-amplify-skill-installed.png` (62 KB).
3. **Verify AWS credentials**:
   ```bash
   aws login          # or: aws sso login
   aws amplifygen3 app list
   ```
4. ~~**Deploy to preview** from `work/aws-amplify-hackathon/`~~ — **done:**
   - Live preview: https://preview-o3ht--cutproof.amplify.app (`us-east-1`, http 200)
   - Judge demo: https://preview-o3ht--cutproof.amplify.app/demo
   - `DeploymentID 60thwmwizm`, preview environment; two migrations applied in filename order (`✓ Migrations applied (2 applied)`, `✓ Built`).
   - To redeploy: `aws amplifygen3 deploy` from `work/aws-amplify-hackathon/`. Remaining checks from this step were re-run against the live build and pass (2026-12-17):
     - sign up with a fresh account and **Load the sample studio** — done, seeds 6 cuts / 96 cr and publishes the proof; it lands as the 5 public cuts at `/proof/judge-demo`;
     - the EP08 proof page shows the media blocks and **Chain verified** (every hash recomputed);
     - drop a downloaded original on **Verify media file** and confirm the match, and an edited copy to confirm “No match”;
     - submit a client sign-off and confirm it appears in the review history and as a new `Client sign-off recorded` chain event;
     - press **Download original file** on a cut — the bytes hash to the recorded digest (75,658 B → `270188f0…`);
     - download the JSON manifest — top-level keys `schema, generated_at, issuer, project, ai_disclosure, production, client_reviews, chain, media, integrity` (the validity flag lives in `integrity`, not a `verification` field);
     - open the proof URL in a signed-out incognito window — done, loads without an account.
   - On the free Basic plan Amplify pauses a backend after 7 days without traffic; a request does not wake it — run `aws amplifygen3 backend resume` before judging/demoing again.
   - If `aws amplifygen3 deploy` reports the app name `cutproof` already exists from a different project, choose a new name in `amplify.jsonc` or create under a new app name first.
5. **Optional local RLS test** (with `aws amplifygen3 local run` active):
   ```bash
   npm run test:rls
   ```
   The live test creates its own throwaway users and deletes them; if it is interrupted, remove the `cutproof-owner-*` / `cutproof-other-*` users manually.
6. ~~**Push to a public GitHub repository** (hackathon requirement #4)~~ — **done:** https://github.com/woodeastern2-pixel/cutproof (public, `main`, `README.md` at the root, 88 files, **MIT license** in `LICENSE` — GitHub reports `MIT` for the repo). `.gitignore` keeps `.env*`, `.secrets/`, `amplify.local.json`, `.amplify/`, `node_modules/`, `.next/`, and `*.tsbuildinfo` out; the sample media in `public/demo/` (~230 KB) is committed so the demo digests stay verifiable.
7. ~~**Record the demo video** using `DEMO_SCRIPT.md` (under 3 minutes; target 2:50)~~ — **done:**
   `downloads/CutProof_Hackathon_Demo.mp4` (2:15.5 / 135.52 s, 1920×1080, H.264 + AAC, 25.8 MiB), recorded end to end against the live deployment. The closing narration says “Built for the AWS Amplify Your Ideas Competition.” out loud, which satisfies the rule that the demo video must mention the competition verbally. Shot list actually used: landing (`Amplify live`, “Every AI cut, accounted for”) → `/demo` board with Cut 04 blocked by the duplicate guard → new cut with the pasted-prompt preflight (100% match, Cut 02, 24 cr already spent) → hard cap refused at 1080p (60 needed / 48 left, 12 over) and fitting at 480p → **Run sandbox generation** → in review with the delivered-file SHA-256 and `Sandbox simulation` provider, generate button gone → `/proof/judge-demo` with **Chain verified**, ledger digests, **Download original file**, a matching re-drop, an edited-pixel copy that returns “No match”, a client sign-off written into the chain, and the JSON manifest download → closing card with the live URL, `/demo`, `/proof/judge-demo`, GitHub and `#commercial-potential`.
   To make the proof half recordable on the live build, a studio account was created on the preview (`woodeastern2@gmail.com`, password saved in the vault under `preview-o3ht--cutproof.amplify.app`) and the sample studio was loaded, which seeds and publishes “EP08 · Rooftop Reunion” (5 cuts, 96/120 cr, real sample-media digests) at **https://preview-o3ht--cutproof.amplify.app/proof/judge-demo**. The demo sign-off written during recording is part of that public review history; the proof can be unpublished/re-published from the studio if a clean chain is wanted before judging.
8. ~~**Finalize `ARTICLE_DRAFT.md`**~~ — **done:**
   - draft-notes block removed,
   - `[LIVE URL]` filled with https://preview-o3ht--cutproof.amplify.app (plus the `/demo` judge link) and the GitHub URL in place,
   - cost section rewritten against the final Amplify plan: free **Basic** plan ($0/month, allowances pause instead of billing), with no reliance on the $200 new-account promotional credit,
   - word count ~1,700 (requirement: 500+).
9. **Optional before a public launch**:
   - turn on `requireEmailVerification` and a custom SMTP sender,
   - add rate limiting in front of anonymous sign-off,
   - provision the S3 bucket + IAM policy and enable Bedrock model access (steps 1–4 under *Deploy → AWS setup for storage and generation* in `README.md`), then set `CUTPROOF_S3_BUCKET` / `CUTPROOF_GENERATION_PROVIDER=bedrock` on the app and redeploy.
10. **Submit on AWS Builder Center**:
    - app name, live URL, GitHub URL,
    - category `#commercial-potential`,
    - demo video, article, Agent Toolkit proof screenshot.
    - the video has to be hosted on YouTube, Vimeo, Facebook or Youku, and its description must start with `#AWSAmplifyCompetition` (per the published rules summary — re-check on the official rules page before submitting).
11. **Optional production deploy** (only after preview is verified and you explicitly approve):
    ```bash
    aws amplifygen3 deploy -e production
    ```
