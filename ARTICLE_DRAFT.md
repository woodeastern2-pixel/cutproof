# CutProof: Every AI Cut, Accounted For

> **Draft notes — remove this block before publishing.**
> - [ ] Run `aws agent-toolkit add-skill --skill-name aws-amplify`, restart the agent, and capture the required screenshot/proof for the submission.
> - [ ] Deploy with `aws amplifygen3 deploy`, add the live preview URL below, and test the sign-up flow on the deployed site.
> - [ ] Confirm the cost section against your final Amplify plan and any later changes.
> - [ ] Replace `[LIVE URL]` in the links at the end (the GitHub repository URL is already filled in).

**Category:** `#commercial-potential`
**Live app:** [LIVE URL] · **Code:** https://github.com/woodeastern2-pixel/cutproof

---

## The 74-credit mistake that started this

A few weeks before this hackathon, my studio was producing Episode 08 of an AI short drama. Four 12-second vertical cuts, 48 seconds in total. Each generation cost 24 credits at 480p with Seedance 2.5 Flash. I pressed the "Generate" button, the interface did not react quickly, and I pressed it again. The first request had already gone through. By the time the clip appeared, I had paid 74 credits for one shot I only wanted once.

That is not the only place the workflow leaks. While producing the episode, I was juggling prompts in one document, reference packs in another, seed numbers in a folder name, credit totals in my head, and notes like "right hand passes through the phone at 00:07" in a chat window. The delivered files sat in a downloads folder with names like `final_final_v3.mp4`. And when a client or a contest asked how the work was made — which model, how many attempts, how many credits, whether AI was used, whether a human approved it — I had to reconstruct the answer after the fact.

So I built **CutProof**: a production ledger, credit guard, and tamper-evident proof page for solo AI studios and small commercial AI content teams.

## What it does

CutProof organizes each production into a project with a credit budget and a board of storyboard cuts. Each cut carries its cut number, title, model, resolution, duration, full prompt, negative prompt, seed and reference labels, planned cost, attempts, billed credits, and review status:

`draft → generating → review → approved`, with a `defect` branch that lets a bad generation be flagged with a reason and retried as a new paid attempt.

The board shows a credit budget meter, per-cut cost previews, duplicate-risk badges, and a live hash-chain status. On top of that, a single read-only link opens a public **production proof page** with the project summary, the included cuts, AI usage by model, credit totals, the SHA-256 digest of each delivered file, the client's sign-off history, and a chain of custody that anyone can recompute in their browser.

## The four upgrades that made it commercial

**1. The file itself is part of the record.** A cut is no longer a description of a shot; it is the shot. Dropping a generated `.png`, `.jpg`, `.webp` or `.mp4` on a cut hashes the raw bytes with the browser's `crypto.subtle.digest('SHA-256')`, renders a small thumbnail, and stores the digest, filename, size, MIME type, storage key and preview on the cut. Attaching or replacing a file appends a `media.attached` event carrying the digest into the hash chain. On the proof page, a **Verify media file** dropzone re-hashes any file the recipient has — the exact asset, not a screenshot — and says whether it matches Cut 02's immutable record, with both digests side by side. The file never leaves their browser. This is the difference between "trust us, this is the render" and a verifiable claim a client or contest organiser can check in three seconds.

**2. Preflight instead of regret.** Before a credit is committed, CutProof runs two checks. The first is a cost quote across a real rate card — Seedance 2.5 Flash, Seedance 2.0 Mini, Kling 1.6, Runway Gen-4, Nano Banana and friends — priced by duration and resolution against the *remaining* budget, not the total. Runs are classified `ok`, `warning` (little headroom left) or `blocked` (cost exceeds what remains), and a **Hard-cap forecast** projects every pending cut in order so you can answer "can I actually finish this episode with the budget I sold the client?" The second is a prompt preflight: exact duplicate via prompt SHA-256, near-duplicate via token and word-pair similarity, and continuity checks for missing aspect ratio, missing duration, missing character/wardrobe lock, hard camera moves, physics traps (hands, props, liquids, mouths, mirrors) without a negative guard, and prompts too short to hold a shot. The heuristic engine is deterministic and needs no network. If a deployment sets `OPENAI_API_KEY` or points at a model proxy, a server route adds findings on top and says so; without a key it returns the heuristic report and is honest about it.

**3. The client sign-off lives in the same chain as the generation.** A proof page has a review panel: reviewer name, organisation, decision (Approved / Revision requested), optional cut, and a comment. This is the one write CutProof accepts from a signed-out visitor, and it is deliberately narrow: an INSERT into an append-only `cut_reviews` table, allowed only when the project is published, with the studio owner resolved by a database trigger rather than supplied by the visitor. No update, no delete, no grant. The sign-off is appended to the hash chain as a `review.submitted` event, so a decision cannot quietly change after delivery.

**4. One-click AI disclosure and provenance certificate.** The proof page prints as a clean PDF certificate and downloads as a JSON manifest carrying the full event chain, every cut's model, credits and media digest, the sign-off history, and the AI-use statement — then seals the document with its own SHA-256 so an edit is visible. That is the artifact an agency attaches to a client delivery or a contest submission.

There is also a **judge demo**: a "Launch Interactive Demo (No Sign-in)" button on the landing page opens a sandbox loaded with a four-cut episode, real sample frames and a clip, a duplicate draft, a sign-off and a published proof. Everything — hashing, the duplicate guard, the hard-cap refusal, the certificate export — is testable in about a minute without an account.

## Under the hood: AWS Amplify Gen 3

CutProof is a Next.js 16 app deployed with **AWS Amplify Gen 3**, which gives it managed PostgreSQL 17, Better Auth email/password sign-in, and a PostgREST-compatible Data API without wiring a separate auth or API stack.

The most interesting design work was deciding what is public, what is private, and enforcing that in PostgreSQL rather than in a UI check.

- **Public-safe tables:** `projects` and `cuts` hold only columns safe for a proof page. `cuts` exposes a bounded `prompt_excerpt`, a SHA-256 `prompt_hash`, a generation `fingerprint`, and the delivered-file digest and thumbnail — never the full prompt.
- **Private tables:** `project_private` (budget, unit price, due date, notes) and `cut_private` (full prompt, negative prompt, seed, references, notes) are owner-only, with no `anon` grant at all.
- **RLS policies:** owners see their own rows; visitors see only projects with `is_public = true` and a non-null `public_slug`, only cuts with `include_in_proof = true`, and only the public-safe columns granted to `anon`.
- **Append-only audit table:** `proof_events` has `SELECT` grants only for clients. Triggers in a `private` schema the Data API does not expose append every project, publish, cut, status, media and review event.
- **The chain:** `private.proof_event_chain()` takes a per-project advisory lock, links `prev_hash` to the previous event's hash, builds a canonical digest string, and hashes it with PostgreSQL's `sha256()`. The browser recomputes every link and displays "Chain verified".
- **Database-enforced money:** moving a cut to `generating` must commit exactly one attempt's credit cost and increment the attempt count, and billing fields are locked at all other times. Combined with a conditional `UPDATE ... WHERE status = 'draft'`, a double-click cannot charge twice even if the client misbehaves.

## Running cost

The whole thing fits inside the Amplify **Basic (free)** plan: hosting, managed PostgreSQL, Better Auth and the Data API incur no charge there. Preflight heuristics run in the browser; the proof page's chain verification and file hashing run in the visitor's browser, so traffic to a published proof costs nothing beyond the page itself. The optional model enrichment is the only usage-based line item, and it is off by default.

On the production side, the numbers are the studio's own: 24 credits per 12-second 480p Seedance cut at $6.60 per 100 credits — about $1.58 a shot. A four-cut 48-second episode is roughly $6.30 of generation. One accidental duplicate burned 74 credits, over $4.80, in a single click. That is the unit economics: the guard pays for itself the first time someone is impatient.

## Why it matters commercially

AI video and webtoon production is moving from "look what AI can make" to "make this commercially, on time, on budget, and be able to prove how." Two pressures arrive at once. Margins are thin, so an accidental duplicate generation is direct money. And proof is becoming part of the deliverable: competitions, clients, platforms and audiences increasingly ask for AI-use disclosure, model and prompt provenance, and evidence of human review. A screenshot folder does not scale; a verifiable record does.

Agencies feel this more sharply: they bill per project, manage several models, hand work to clients who forward it onward, and need a clean, client-facing artifact that does not expose their private prompt library or internal budgets. CutProof is built to be that artifact — with the file digest, the reviewer's name, and the chain all in one link.

## Links

- Live app: [LIVE URL]
- Code: https://github.com/woodeastern2-pixel/cutproof
