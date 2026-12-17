import { defineConfig, globalIgnores } from 'eslint/config'
import nextVitals from 'eslint-config-next/core-web-vitals'
import nextTs from 'eslint-config-next/typescript'

const eslintConfig = defineConfig([
  ...nextVitals,
  ...nextTs,
  {
    rules: {
      // Modal forms deliberately reset their local fields when opened, and
      // fetch effects set a loading state before their async request.
      'react-hooks/set-state-in-effect': 'off',
    },
  },
  globalIgnores([
    '.next/**',
    '.amplify/**',
    'out/**',
    'build/**',
    'next-env.d.ts',
    'node_modules/**',
    // Vendored verbatim from the Cognizant AI Lab agentic-web reference runtime
    // (public/agentic/runtime/NOTICE.md). Third-party build output, not ours to restyle.
    'public/agentic/runtime/**',
  ]),
])

export default eslintConfig
