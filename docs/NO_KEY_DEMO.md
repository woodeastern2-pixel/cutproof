# CutProof no-key chat patch — 2026-12-18

## Scope and source

Prepared against `woodeastern2-pixel/cutproof` main commit
`aa51457b20e86808b4ac0fe34a585be892603356` (read from GitHub before editing).
The patch is local and has not been pushed, deployed to Amplify, or used to change
the Devpost submission.

References checked:

- [Devpost Dec 17 office-hour FAQ, received Dec 18](https://cognizant-agenticweb.devpost.com/updates/48335-office-hour-dec-17-summary-faq)
  (content read from the corresponding Devpost email).
- [Official rules](https://cognizant-agenticweb.devpost.com/rules).
- [Official conformance checker](https://github.com/cognizant-ai-labs/agentic-web/tree/0cd82ff6903be79df42efb6abe1b42741f71594b/conformance),
  checked at commit `0cd82ff6903be79df42efb6abe1b42741f71594b`.

The FAQ allows a scripted no-key demo that executes the published agent network,
with direct BYOK available for running the same network with a model. It does not
say every site without no-key chat automatically fails Stage 1. A site's functional
UI, network execution and credential handling still matter.

## Behavior

Open `/agentic/index.html` with a fresh browser profile. The assistant is ready
without a key and visibly says **No-key demo · scripted**. English and Korean
questions are supported within the studio's bounded operations:

| Request | Actual network/tool path | Result |
| --- | --- | --- |
| Production status, credits, cuts in review | Front agent → `website_get_studio_state` | Current browser ledger, re-read every turn |
| Cost quote / duplicate check | Front agent → `cost_guard_agent` → `website_get_studio_state` → `website_quote_run` | The existing rate card, hard cap, duplicate and continuity results |
| SHA-256 verification | Front agent → state → `website_verify_media_hash` | Exact matching file, or a non-match limited to the files actually compared |
| Publish proof | Front agent → fresh state → `website_publish_proof` | Existing browser confirmation, current version and one local ledger event |
| Start generation / spend / approve or edit cuts | State read, then capability explanation | No fabricated operation and no ledger mutation |

The script returns OpenAI-compatible tool calls. The browser runtime executes the
published network, including its cost specialist, action registry and confirmation
dialog. The server script does not execute website actions, call a model, read a
private account, or recalculate prices itself.

Every price is from the bundled **sample rate card**, not a live provider quote.
For the unchanged sample ledger the state is 72 of 120 credits spent, 48 remaining,
and cut 03 in review. A 1080p 12-second Seedance 2.5 Flash quote is 60 credits and
is blocked because it would leave −12. A repeat of the supplied cut-03 sample
prompt at 480p is 24 credits and is blocked as a paid duplicate.

Missing quote fields cause a clarification. A public 180-character excerpt is
never silently substituted for a full prompt. You can supply a prompt on the next
turn or change the previous quote's resolution. Sample queries include explicit
prompts so the quote examples can run immediately. The duplicate example uses a
174-character prompt already fully present in the public sample ledger; no private
prompt or truncated cut-02 prompt was added to the published network.

## Try it locally

```text
What has Episode 08 spent so far, and which cuts are still in review?

Quote Seedance 2.5 Flash, 1080p, 12 seconds. Prompt: "An original 9:16 12s sunrise shot, same character and wardrobe, slowly tracking the river."

Make it 720p instead.

Verify "270188f0e06555e499a562dd829511a10f73ed5eed8526135fb8ee4d22512c3a"

현재 제작 현황과 남은 크레딧을 알려 주세요.
```

`Publish the proof page and give me the URL.` opens the existing browser dialog.
Decline leaves the ledger unchanged. Confirmation appends one event to the
browser's copy. Cancellation, refusal, stale version and unknown outcome are
reported accurately and are not automatically retried.

## Routing and keys

```json
{
  "llm_router": {
    "base_url": "/api/agent-demo/v1",
    "mock": true,
    "byok_router": "https://api.otari.ai/api/v1"
  }
}
```

The no-key endpoint is `POST /api/agent-demo/v1/chat/completions` and supports JSON
or SSE (`stream: true`). It returns model `cutproof-demo-script`, zero token usage,
`X-Nsdeploy-LLM-Route: mock` and `Cache-Control: no-store`. Zero token usage means
no LLM inference was used; normal application hosting still applies.

`deployment.browser_mock` remains `false`: this feature uses the real HTTP
script endpoint rather than the reference runtime's generic browser-only mock.
The public network/runtime remain browser assets, but serving only the `public/`
folder on a static file server is insufficient for no-key chat. Use the Next.js
application so the route exists.

Adding a key in **AI model settings** selects the existing direct Otari route, or
the visitor's chosen OpenAI-compatible provider URL. The same network and actions
continue to run in the browser. **Use no-key demo** clears the active tab's key,
router and model while preserving saved provider profiles.

Credential protections:

- Mock calls strip a supplied key and omit cookies. Real BYOK calls go directly
  from the browser to the chosen provider.
- The upstream localhost-only cookie mirror is disabled as well. Provider profiles
  remain in localStorage/sessionStorage; an old mirror cookie is expired at startup.
- Relative and saved absolute demo URLs are compared consistently before BYOK
  selection. Same-origin BYOK is rejected before any request, including query
  variants of the demo URL.
- The demo endpoint rejects credential headers and top-level key fields without
  echoing them. It does not log request contents, forward them, or persist them.
- Request bodies are bounded to 512 KiB and 128 text messages. Malformed or
  oversized HTTP input is rejected; unsupported ordinary chat receives a normal
  HTTP 200 explanation.

In demo mode, conversation messages and the public tool results reach this site's
stateless script endpoint. With BYOK, they instead reach the selected provider.
The page discloses this distinction.

## Reproduce validation

Node.js 22.12+ is required by the existing application; this patch was tested with
Node.js 24.24.0. No new application dependencies or schema migrations were added.

```bash
npm ci
npm test
npm run lint
npm run build
npm run start -- --hostname 127.0.0.1 --port 3187
```

In another terminal, use a local Playwright installation and a sandbox-capable
Chrome/Chromium. These integration tests reject remote target URLs, block external
traffic and stub BYOK with a fake test key. They make no paid provider requests.

```bash
CUTPROOF_TEST_URL=http://127.0.0.1:3187 CHROME=/absolute/path/to/chrome \
  npm run test:agent-demo:browser
```

Install Playwright separately if it is not available. `PLAYWRIGHT_MODULE` can
point to an existing Playwright module without changing application dependencies.

Run the official checker from a clone of the pinned official repository:

```bash
node /path/to/agentic-web/conformance/check_site.mjs \
  http://127.0.0.1:3187/agentic/index.html \
  --local-site --chrome /absolute/path/to/chrome --json
```

The official checker has file checks and browser checks. `--files-only` does not
establish full Stage 1 conformance. No real provider key was used in this patch's
tests: BYOK request routing is tested with a stub, not paid model inference.
The delivery report and included raw logs identify the actual results and any
environment-specific limitation of the official command.

### Results for this patch

| Check | Observed result |
| --- | --- |
| `npm test` | 78 passed, 0 failed; includes existing regressions and new router/transport/key-safety tests |
| `npm run lint` | Exit 0 |
| `npm run build` | Exit 0, including the new dynamic API route |
| Sandboxed Chromium integration | 7 passed, 0 failed; real browser no-key tool loops, clarification, duplicate guard, hashes, publish deny/accept, direct stubbed BYOK and return to demo |
| Official checks, explicit `--scripted-only` isolated run | PASS: 26 pass, 1 local-HTTP warning, 1 information item for skipped real-model request |
| Official checks, normal isolated run | Final FAIL because the provider request could not complete: Otari CORS preflight was blocked with `net::ERR_TUNNEL_CONNECTION_FAILED` after 3 attempts; individual checks still had 26 pass, 1 warning and 1 information item |

The official source was unmodified. The managed execution sandbox blocks
`os.networkInterfaces()`, so the stock CLI could not initialize. The additional
isolated runs used the upstream constructors' supported test interface input with
the namespace's actual addresses read from procfs. The adapter rejects unexpected
non-loopback interfaces and retains all address guards and Chromium sandboxing.
Its source and the interface evidence are included in the delivery bundle.

These are local checks, not a live deployment verdict or a judge's acceptance.
In particular, the real Otari/model request remains unverified. The normal-run
FAIL report is preserved alongside the explicitly limited scripted PASS report.

## Applying and reverting

The downloadable patch is based on the full source commit above. In a clean local
checkout, review and apply it with:

```bash
git rev-parse HEAD
git apply --check /path/to/cutproof-no-key.patch
git apply /path/to/cutproof-no-key.patch
```

Use an isolated branch for review. Applying the patch changes local files only.
Do not push an auto-deploying branch as part of this review step. No migrations,
cloud configuration changes or submission changes are necessary to test locally.

To revert only these unchanged patch edits later, first run
`git apply --reverse --check /path/to/cutproof-no-key.patch`, then the same command
with `--reverse` and without `--check`. If the check fails, inspect intervening edits
instead of forcing an overwrite.
