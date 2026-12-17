/**
 * The four site actions an agent may call on this page.
 *
 * `agent-manifest.json` lists this module and the four names in
 * `actions.agentTools`; the runtime turns each into a `website_<name>` tool for
 * the agents whose `tools` list names it. Every definition wraps a method on
 * `App.page`, which is also what the page's own buttons call, so the assistant
 * and the manual controls share one set of rules.
 *
 * Effects:
 *   - get_studio_state    read
 *   - verify_media_hash   read
 *   - quote_run           read (prices a run; never starts or spends one)
 *   - publish_proof       irreversible (appends to the chain; the visitor confirms)
 */
import { App } from './app.js'
import { DURATION_MAX, DURATION_MIN, MODEL_PRESETS, RESOLUTION_PRESETS } from './studio-core.js'

class SiteActions {
  /**
   * Register every action with the runtime.
   *
   * :param actions: The runtime registry facade with a register(definition) method.
   */
  static registerActions(actions) {
    actions.register(SiteActions.getStudioStateAction())
    actions.register(SiteActions.quoteRunAction())
    actions.register(SiteActions.verifyMediaHashAction())
    actions.register(SiteActions.publishProofAction())
  }

  /**
   * Read the whole public studio state.
   *
   * :return: The action definition.
   */
  static getStudioStateAction() {
    return {
      name: 'get_studio_state',
      description:
        'Read the studio ledger this page shows: the episode, every cut with its status, model, resolution and billed credits, the credit budget and what is left, duplicate fingerprints between cuts, the rate card, the proof status and the hash-chain seal, plus the list of things this site cannot do. Call it before answering any question about the episode, its cuts, credits, duplicate risks or the proof, and again in each turn that needs current values: a visitor can change the page between turns.',
      effect: 'read',
      inputSchema: {
        type: 'object',
        properties: {},
        additionalProperties: false,
      },
      execute: SiteActions.getStudioState,
    }
  }

  static getStudioState() {
    return App.page.getState()
  }

  /**
   * Price one planned run and check it against the paid cuts.
   *
   * :return: The action definition.
   */
  static quoteRunAction() {
    return {
      name: 'quote_run',
      description:
        'Price one planned generation before anyone spends credits: returns the credit cost and its arithmetic, whether it fits the remaining hard cap (decision ok, warning or blocked), and whether the prompt duplicates a cut that was already paid for or is a near-copy of one, plus continuity findings. Changes nothing and starts nothing. Call it whenever a visitor asks what a shot would cost or whether it is safe to run, with the model id, resolution id, duration in seconds and the prompt they intend to use.',
      effect: 'read',
      inputSchema: {
        type: 'object',
        additionalProperties: false,
        required: ['model', 'resolution', 'duration_sec', 'prompt'],
        properties: {
          model: {
            type: 'string',
            enum: MODEL_PRESETS.map((preset) => preset.id),
            description: 'Model id from the rate card in website_get_studio_state.',
          },
          resolution: {
            type: 'string',
            enum: RESOLUTION_PRESETS.map((preset) => preset.id),
            description: 'Frame: 480p (1× rate), 720p (1.5×) or 1080p (2.5×).',
          },
          duration_sec: {
            type: 'integer',
            minimum: DURATION_MIN,
            maximum: DURATION_MAX,
            description: `Shot length in seconds, ${DURATION_MIN}–${DURATION_MAX}.`,
          },
          prompt: {
            type: 'string',
            minLength: 8,
            maxLength: 2000,
            description: 'The exact prompt that would be generated, so the duplicate check can compare it.',
          },
          negative_prompt: {
            type: 'string',
            maxLength: 500,
            description: 'Optional negative prompt; a physics guard here clears that finding.',
          },
          ref_label: {
            type: 'string',
            maxLength: 200,
            description: 'Optional reference or character sheet label, such as char-sheet-chaerin-v3.',
          },
          seed_label: {
            type: 'string',
            maxLength: 80,
            description: 'Optional seed label; the same seed with the same shot is the same fingerprint.',
          },
        },
      },
      execute: SiteActions.quoteRun,
    }
  }

  static quoteRun(args) {
    return App.page.quoteRun(args)
  }

  /**
   * Compare one SHA-256 with the files this episode delivered.
   *
   * :return: The action definition.
   */
  static verifyMediaHashAction() {
    return {
      name: 'verify_media_hash',
      description:
        'Compare one SHA-256 digest with the digests recorded in the ledger for the files this episode delivered. Returns whether it matches a cut, which cut, the filename and size, or the list of digests it was compared with when it matches nothing. Call it when a visitor or a client gives a file digest and asks whether it is the file the studio delivered. It needs the digest as text; it cannot read a file from the visitor\'s computer.',
      effect: 'read',
      inputSchema: {
        type: 'object',
        additionalProperties: false,
        required: ['sha256'],
        properties: {
          sha256: {
            type: 'string',
            minLength: 64,
            maxLength: 71,
            description: 'The 64-character lowercase hex SHA-256 of the delivered file (a leading "sha256:" is ignored).',
          },
          cut_no: {
            type: 'integer',
            minimum: 1,
            maximum: 60,
            description: 'Optional: check only this cut, instead of every delivered file on the episode.',
          },
        },
      },
      execute: SiteActions.verifyMediaHash,
    }
  }

  static verifyMediaHash(args) {
    return App.page.verifyMediaHash(args)
  }

  /**
   * Publish the proof page: one chained event, a re-seal, the page's URL.
   *
   * :return: The action definition.
   */
  static publishProofAction() {
    return {
      name: 'publish_proof',
      description:
        'Publish (or re-publish) the episode\'s proof page: appends a proof.published event to the SHA-256 chain, re-seals the ledger in the visitor\'s browser and returns the proof page URL with the new event count and head hash. In the turn you call it, first call website_get_studio_state and wait for its result, then pass that version as expected_version: the site refuses a stale version and nothing is written. The browser asks the visitor to confirm before it runs.',
      effect: 'irreversible',
      inputSchema: {
        type: 'object',
        additionalProperties: false,
        required: ['expected_version'],
        properties: {
          expected_version: {
            type: 'integer',
            minimum: 0,
            description: 'The ledger version from website_get_studio_state in this same turn.',
          },
        },
      },
      execute: SiteActions.publishProof,
    }
  }

  static publishProof(args) {
    return App.page.publishProof(args)
  }
}

// The runtime calls the module's registerActions export.
export const registerActions = SiteActions.registerActions
