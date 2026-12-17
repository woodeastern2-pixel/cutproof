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
- [x] README with architecture, data model, cost guard, preflight, media + S3 flow, generation providers, local run, tests, and deploy steps (including the exact S3 bucket, CORS, IAM policy and Bedrock model-access setup).

## Needs the user's AWS account / GitHub / recording (not done here)

**Deployed build vs this commit:** the preview URL above was deployed from commit `fa9eae4`. This S3/generation upgrade is committed and pushed but **not yet redeployed** — the live site does not show the new download/generation features until `aws amplifygen3 deploy` runs and the S3/Bedrock env vars are set. The third migration will be applied by that deploy.

The build sandbox had no `aws` CLI, no `aws agent-toolkit`, no Docker, and no AWS credentials, so the build itself was verified locally only. Since then: the preview backend is deployed and verified, the repo is pushed, and `npm run test:rls` is still unrun (needs `aws amplifygen3 local run`).

1. **Install prerequisites** (latest AWS CLI v2, Node 22.12+, Docker or Finch).
2. **Install the Amplify skill and capture proof** (hackathon requirement #1):
   ```bash
   aws agent-toolkit add-skill --skill-name aws-amplify
   ```
   Restart the coding agent, then take the screenshot that shows the skill installed in AWS Agent Toolkit. Keep it for the Builder Center submission.
3. **Verify AWS credentials**:
   ```bash
   aws login          # or: aws sso login
   aws amplifygen3 app list
   ```
4. ~~**Deploy to preview** from `work/aws-amplify-hackathon/`~~ — **done:**
   - Live preview: https://preview-o3ht--cutproof.amplify.app (`us-east-1`, http 200)
   - Judge demo: https://preview-o3ht--cutproof.amplify.app/demo
   - `DeploymentID 60thwmwizm`, preview environment; two migrations applied in filename order (`✓ Migrations applied (2 applied)`, `✓ Built`).
   - To redeploy: `aws amplifygen3 deploy` from `work/aws-amplify-hackathon/`. Remaining checks from this step worth re-running before submission:
     - sign up with a fresh account and **Load the sample studio**;
     - the EP08 proof page shows the four media blocks and **Chain verified**;
     - drop `public/demo/ep08-cut-02.png` on **Verify media file** and confirm the match;
     - submit a client sign-off and confirm it appears in the review history and in the chain;
     - press **Download original file** on a cut and confirm the bytes hash to the recorded digest;
     - download the JSON manifest and confirm `"verification": "valid"` and four media entries;
     - open the proof URL in a signed-out incognito window.
   - On the free Basic plan Amplify pauses a backend after 7 days without traffic; a request does not wake it — run `aws amplifygen3 backend resume` before judging/demoing again.
   - If `aws amplifygen3 deploy` reports the app name `cutproof` already exists from a different project, choose a new name in `amplify.jsonc` or create under a new app name first.
5. **Optional local RLS test** (with `aws amplifygen3 local run` active):
   ```bash
   npm run test:rls
   ```
   The live test creates its own throwaway users and deletes them; if it is interrupted, remove the `cutproof-owner-*` / `cutproof-other-*` users manually.
6. ~~**Push to a public GitHub repository** (hackathon requirement #4)~~ — **done:** https://github.com/woodeastern2-pixel/cutproof (public, `main`, `README.md` at the root, 88 files). `.gitignore` keeps `.env*`, `.secrets/`, `amplify.local.json`, `.amplify/`, `node_modules/`, `.next/`, and `*.tsbuildinfo` out; the sample media in `public/demo/` (~230 KB) is committed so the demo digests stay verifiable.
7. **Record the demo video** using `DEMO_SCRIPT.md` (under 3 minutes; target 2:50). Use the judge demo for a repeatable state, and the live preview URL plus the real proof slug in the closing card.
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
11. **Optional production deploy** (only after preview is verified and you explicitly approve):
    ```bash
    aws amplifygen3 deploy -e production
    ```
