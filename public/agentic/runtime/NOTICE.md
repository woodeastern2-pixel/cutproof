# Vendored runtime — provenance and license

This directory is a **verbatim copy** of the browser runtime from the Cognizant AI Lab
`agentify-website` skill, distributed with the Worldwide Agentic Web MVP examples.

- Source: `https://github.com/cognizant-ai-labs/agentic-web`
- Source path: `skills/agentify-website/runtime/`
- Commit copied: `295c757a81b70408c2fc8dce4f69ebde1fa45461` (2026-12-16)
- License: **Apache License 2.0** — the full text is in `LICENSE.txt` beside this file.
- Changes: none to the runtime itself. Every `.js` file and `README.md` here is
  byte-identical to the source; this `NOTICE.md` is CutProof's only addition.
  CutProof's own agent layer (`../app.js`, `../site.js`, `../site-actions.js`,
  `../studio-core.js`, `../proof.js`, `../index.html`, `../styles.css`) is a separate
  work under the repository's MIT license and is not part of this copy.

Apache-2.0 requires the license and attribution to travel with the code; `LICENSE.txt`
does that, and this notice records where the copy came from. Nothing in this directory
is modified by CutProof, and `npm run lint` skips it for that reason
(`eslint.config.mjs` → `globalIgnores`).
