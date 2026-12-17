# CutProof — 3-minute demo video script

**Target runtime:** 2:50 (hard limit: under 3:00)
**Aspect:** 1920×1080, 30 fps, browser at 100% zoom
**Goal:** the 74-credit problem → the judge demo → file verification → duplicate + cost preflight → client sign-off and certificate → the Amplify/RLS architecture.

---

## Recording checklist (before you press record)

- [ ] Use a clean browser profile with no extensions, notifications, or bookmarks bar visible.
- [ ] **Option A (recommended):** run the app without `AMPLIFY_BACKEND_URL` (`npm run build && npm run start`) and open `http://localhost:3000`. Use the **no-sign-in judge demo**, so the state is identical on every take.
- [ ] **Option B (live Amplify deployment):** open the preview `Visit:` URL, sign up, choose **Load the sample studio**, and publish a proof page. Use that real slug where `judge-demo` appears below.
- [ ] Press **Reset sandbox** (header) right before recording so the board opens at 72/120 credits with Cut 04 as the duplicate draft.
- [ ] Have `public/demo/ep08-cut-02.png` in a visible folder in case you prefer dragging a file; the recommended path is **Download original file** on the proof page, which proves the download and the digest in one move.
- [ ] Run `npm run test:schema` once beforehand so the terminal output is cached and the command looks instant.
- [ ] Terminal font ≥ 16 pt, dark background, no personal paths or tokens on screen.
- [ ] Close all other tabs/apps. Turn on Do Not Disturb. Record with system audio off; add voiceover and a quiet music bed in editing.

---

## Shot-by-shot script

### 0:00 – 0:12 · Cold open: the 74-credit mistake

**Screen:** Start on the judge demo board, dimmed slightly. Push toward Cut 03 (“Hands — phone reveal”, in review) and then to the budget card reading **72 / 120 cr**.

**On-screen text:** `74 credits. One accidental double-click.`

**Voiceover:**
> "This is Episode 08 of an AI short drama. One slow Generate button and a second click burned 74 credits. And when a contest asked how it was made, the proof was scattered across five tools. So I built CutProof."

---

### 0:12 – 0:30 · What CutProof is

**Screen:** Cut to the landing page. Let “Every AI cut, accounted for.” sit. Move the cursor over the new fourth point, **“Verify the file, not the story.”** Then click **Launch Interactive Demo (No Sign-in)**.

**On-screen text:** `Production ledger · Credit guard · Tamper-evident proof page`

**Voiceover:**
> "CutProof is a production ledger, a credit guard, and a tamper-evident proof page. And you don't need an account to judge it — this button opens a fully interactive sandbox with a four-cut episode, no sign-up."

---

### 0:30 – 0:52 · Duplicate guard and preflight

**Screen:** In `/demo`, open **Cut 04 — Alt — Chaerin turns (draft)**. Hold on the red **“Blocked — duplicate of Cut 02”** panel and the disabled *Start generation* button. Close the drawer, press **New cut**, paste Cut 02's prompt, set the same seed/ref, and let the **Prompt preflight** card fill: *100% match*, *Same prompt as Cut 02*, *Add cut* greyed out.

**On-screen text:** `Same fingerprint = no second charge`

**Voiceover:**
> "Every cut is fingerprinted over prompt, model, resolution, duration, seed and references. A paid duplicate is blocked before a credit moves — and the new preflight checks similarity too. Here it catches a pasted prompt, disables the save, and explains exactly which cut already paid for that shot."

---

### 0:52 – 1:10 · Hard cap

**Screen:** In the same modal, replace the prompt with a stairwell shot, clear the seed, click **1080p**. The preflight turns red: **“Hard cap would be exceeded — 60 credits needed, 48 left.”** Point at the quote line `60 cr ≈ $3.96 · 12 cr over the cap`. Switch back to **480p**: the warning turns to a fit. Add the cut.

**On-screen text:** `Blocked before spend, not after`

**Voiceover:**
> "The cost guard quotes every run against what is actually left. A 1080p version of this shot needs sixty credits; forty-eight remain. It refuses. At 480p it fits — so this is the only version that can be paid for."

---

### 1:10 – 1:34 · The file itself

**Screen:** The new Cut 05 drawer is open. Drag `ep08-cut-02.png`… actually drag `ep08-cut-03.png` onto **Delivered media**. Show the thumbnail, filename, size and the truncated SHA-256, and the green **SHA-256 recorded** chip. Close the drawer; the rail's chain shows **Delivered media fingerprinted** as the newest event.

**On-screen text:** `crypto.subtle.digest('SHA-256') · in the browser`

**Voiceover:**
> "A cut is not a description of a shot, it's the shot. Dropping the render hashes the raw bytes in the browser, stores the digest, filename and size on the cut, and appends a media event to the hash chain. The file never leaves this machine."

---

### 1:34 – 2:00 · Verify the file on the proof page

**Screen:** Click **Open proof & certificate**. On `/proof/judge-demo`, hold on the verified seal and **Chain verified — all hashes recomputed**. Scroll to the ledger and press **Download original file** on Cut 01 — the browser downloads `ep08-cut-01.png` (75,658 bytes) from the proof itself. Drop that downloaded file into **Verify media file** and show the green result: *Match — this file is Cut 01 “Rooftop wide — dusk”* with **Your SHA-256** and **Recorded SHA-256** identical. Then drop a different frame to prove the check discriminates.

**On-screen text:** `Drop the file. Get a yes or no.`

**Voiceover:**
> "This is what a client or a contest organiser actually wants. Drop the delivered file and the page recomputes its SHA-256 and compares it to the immutable cut record. Match, with both digests side by side. No trust required, no upload, no account."

---

### 2:00 – 2:24 · Sign-off and certificate

**Screen:** Scroll to **Client review & sign-off**. Fill *Daniel Cho / Amplify judging panel*, choose **Approved**, add a one-line comment, submit. Show the toast **Sign-off recorded in the hash chain**, the new entry at the top of **Review history**, and the chain timeline gaining **Client sign-off recorded**. Then press **Download JSON manifest**; flash the downloaded file's chain, media and disclosure fields (a text editor at 130% zoom is fine).

**On-screen text:** `Append-only · hash-chained · sealed with its own SHA-256`

**Voiceover:**
> "Approvals used to live in a chat thread. Here a reviewer signs off on the public page — the one write CutProof accepts without an account, append-only and chained, so a decision cannot change after delivery. And the whole record exports as a sealed JSON manifest, plus a print-to-PDF certificate: chain, models, credits, media digests and the AI-use statement."

---

### 2:24 – 2:44 · Under the hood

**Screen:** Cut to a terminal in the project folder:

```bash
npm test && npm run test:schema
```

Then a quick architecture card (text on screen, no scrolling):

```text
Next.js 16 · AWS Amplify Gen 3
PostgreSQL 17 · Better Auth · Data API
RLS: public proof rows vs owner-only prompts & budgets
Triggers in a private schema: state machine, credit commit, SHA-256 chain
Browser: crypto.subtle file digests + chain re-verification
```

**Voiceover:**
> "Under the hood it's Next.js 16 on AWS Amplify Gen 3: managed Postgres, Better Auth and a Data API. Row-level security splits the public proof from private prompts and budgets. Database triggers own the status machine, the credit commit and the hash chain. And everything fits the Amplify free plan — the judge demo needs no backend at all."

---

### 2:44 – 2:50 · Close

**Screen:** Back on the proof page hero: project title, **CHAIN VERIFIED** seal, the manifest digest. Fade to the landing page.

**On-screen text:** `CutProof — every AI cut, accounted for.`

**Voiceover:**
> "CutProof. Every AI cut — and every delivered file — accounted for. Built for the AWS Amplify Your Ideas Competition."

(The last sentence is required: the rules ask the demo video to mention the competition verbally. The closing card repeats it as `AWS AMPLIFY YOUR IDEAS COMPETITION`.)

---

## Fallback if something misbehaves on camera

- If the sandbox is in a strange state, press **Reset sandbox**. It restores exactly the state this script assumes.
- If the file drop is slow to hash, cut the clip; the SHA-256 chip appears within a second or two for a 64 KB PNG.
- If the JSON download is blocked by the browser, use **Copy manifest SHA-256** and show the seal instead; mention the manifest in voiceover.
- Never show real client names, live AWS account IDs, or `.env` files on screen.
