# Vendored runtime — provenance and license

This directory is a copy of the browser runtime from the Cognizant AI Lab
`agentify-website` skill, distributed with the Worldwide Agentic Web MVP examples.

- Source: `https://github.com/cognizant-ai-labs/agentic-web`
- Source path: `skills/agentify-website/runtime/`
- Commit copied: `295c757a81b70408c2fc8dce4f69ebde1fa45461` (2026-12-16)
- License: **Apache License 2.0** — the full text is in `LICENSE.txt` beside this file.
- CutProof changes (2026-12-18): `engine.js` resolves relative router URLs when
  comparing them with saved setups, so a key upgrades the demo to direct BYOK.
  `llm.js` strips credentials from mock calls, refuses same-origin BYOK requests,
  and sends chat requests without cookies or caching. `byok.js` disables the
  upstream localhost cookie mirror and expires its legacy cookie; saved profiles
  stay in localStorage/sessionStorage. Other runtime files retain
  their upstream implementation.
  CutProof's own agent layer (`../app.js`, `../site.js`, `../site-actions.js`,
  `../studio-core.js`, `../proof.js`, `../index.html`, `../styles.css`) is a separate
  work under the repository's MIT license and is not part of this copy.

Apache-2.0 requires the license and attribution to travel with the code; `LICENSE.txt`
does that, and this notice records where the copy came from and the local changes.
The vendored directory retains its upstream style and is excluded from ESLint
(`eslint.config.mjs` → `globalIgnores`). The changed routing behavior is covered
by CutProof's no-key/BYOK regression tests.
