# Amplify Your Ideas — submission checklist

**Deadline:** January 15, 2027, 11:59 PM PST = **January 16, 2027, 16:59 KST**
**Category tag:** `#commercial-potential`
**App name:** CutProof

## Already done in this workspace

- [x] Next.js 16 app in `work/aws-amplify-hackathon/` (landing, no-sign-in judge demo, studio board, proof page).
- [x] AWS Amplify Gen 3 configuration (`amplify.jsonc`) with managed Postgres + Better Auth + Data API.
- [x] Two SQL migrations: base schema (grants, RLS, private tables, triggers, SHA-256 chain) and the upgrade (media provenance columns, `cut_reviews`, new event types and model ids).
- [x] Real media fingerprinting: drag-and-drop `.png/.jpg/.webp/.mp4`, browser `crypto.subtle` SHA-256, thumbnail, `media.attached` chain event, public **Verify media file** dropzone.
- [x] Multi-model credit/USD calculator, hard-cap budget guard with a pending-cut forecast, and a deterministic prompt preflight (duplicates, continuity, physics) with optional server-side model enrichment.
- [x] Client review & sign-off (append-only, anonymous insert on published proofs only, chained `review.submitted` events).
- [x] AI disclosure & provenance certificate: print-to-PDF view and a downloadable JSON manifest sealed with its own SHA-256.
- [x] Zero-friction judge demo at `/demo`, with a four-cut episode, real sample media in `public/demo/`, and a reset button.
- [x] Unit tests (21), upgrade tests including sample-media digest integrity, PGlite schema/RLS/chain test, live local RLS test.
- [x] Headless browser walkthrough verified and fresh screenshots saved in `docs/screenshots/` (11–22).
- [x] English article (500+ words, ~1,400): `ARTICLE_DRAFT.md`.
- [x] Under-3-minute demo video script: `DEMO_SCRIPT.md`.
- [x] README with architecture, data model, cost guard, preflight, media flow, local run, tests, and deploy steps.

## Needs the user's AWS account / GitHub / recording (not done here)

The build sandbox had no `aws` CLI, no `aws agent-toolkit`, no Docker, and no AWS credentials, so nothing was deployed or pushed, and `npm run test:rls` was not run.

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
4. **Deploy to preview** from `work/aws-amplify-hackathon/`:
   ```bash
   aws amplifygen3 deploy
   ```
   Two migrations must both apply in filename order (the deploy does this automatically). Then open the `Visit:` URL and check, in order:
   - sign up with a fresh account and **Load the sample studio**;
   - the EP08 proof page shows the four media blocks and **Chain verified**;
   - drop `public/demo/ep08-cut-02.png` on **Verify media file** and confirm the match;
   - submit a client sign-off and confirm it appears in the review history and in the chain;
   - download the JSON manifest and confirm `"verification": "valid"` and four media entries;
   - open the proof URL in a signed-out incognito window.
   - If `aws amplifygen3 deploy` reports the app name `cutproof` already exists from a different project, choose a new name in `amplify.jsonc` or create under a new app name first.
5. **Optional local RLS test** (with `aws amplifygen3 local run` active):
   ```bash
   npm run test:rls
   ```
   The live test creates its own throwaway users and deletes them; if it is interrupted, remove the `cutproof-owner-*` / `cutproof-other-*` users manually.
6. ~~**Push to a public GitHub repository** (hackathon requirement #4)~~ — **done:** https://github.com/woodeastern2-pixel/cutproof (public, `main`, `README.md` at the root, 88 files). `.gitignore` keeps `.env*`, `.secrets/`, `amplify.local.json`, `.amplify/`, `node_modules/`, `.next/`, and `*.tsbuildinfo` out; the sample media in `public/demo/` (~230 KB) is committed so the demo digests stay verifiable.
7. **Record the demo video** using `DEMO_SCRIPT.md` (under 3 minutes; target 2:50). Use the judge demo for a repeatable state, and the live preview URL plus the real proof slug in the closing card.
8. **Finalize `ARTICLE_DRAFT.md`**:
   - remove the draft-notes block,
   - fill `[LIVE URL]` and `[GITHUB REPO URL]`,
   - confirm the cost section against the final Amplify plan,
   - keep it above 500 words (currently ~1,400).
9. **Optional before a public launch**:
   - turn on `requireEmailVerification` and a custom SMTP sender,
   - add rate limiting in front of anonymous sign-off,
   - wire Amplify Storage (S3) if the proof page should serve the delivered file bytes rather than only its digest and thumbnail.
10. **Submit on AWS Builder Center**:
    - app name, live URL, GitHub URL,
    - category `#commercial-potential`,
    - demo video, article, Agent Toolkit proof screenshot.
11. **Optional production deploy** (only after preview is verified and you explicitly approve):
    ```bash
    aws amplifygen3 deploy -e production
    ```
