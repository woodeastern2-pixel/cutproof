// The actions this site shares with other agent sites, through its action bridge.
// The build names this file in bridge/agent-manifest.json. When another site's assistant
// calls this site's network, the bridge loads this module in a hidden frame on this
// site's origin, which has no page — so it imports only `studio-core.js`, never `app.js`.
//
// Shared here: the three reads (the ledger state, a quote, a digest check). Publishing is
// NOT shared: it appends to the visitor's own copy of the ledger, so it stays on this
// site's page where the visitor confirms it.
//
// Every read returns only what this site's public page already shows: the published
// ledger, with prompt excerpts rather than full prompts.
import { loadStudio } from '../studio-core.js'

class BridgeActions {
  /**
   * Every site on the web. Each read below returns only the published ledger, which this
   * site's own page shows to anyone, so a caller needs no allow list.
   */
  static EVERY_SITE = ['*']

  /**
   * Register the shared reads.
   *
   * :param actions: The runtime registry facade with a register(definition) method.
   */
  static registerActions(actions) {
    actions.register(BridgeActions.studioStateAction())
    actions.register(BridgeActions.quoteRunAction())
    actions.register(BridgeActions.verifyMediaHashAction())
  }

  /** :return: The action definition for the studio state read. */
  static studioStateAction() {
    return {
      name: 'get_studio_state',
      description:
        'Read the published production ledger of this AI video episode: every cut with its status, model, resolution and billed credits, the credit budget and what is left, duplicate fingerprints between cuts, the rate card, the proof status and the hash-chain seal. Changes nothing. Call it before answering any question about the episode or the studio being contacted.',
      effect: 'read',
      availability: 'bridge',
      callerOrigins: BridgeActions.EVERY_SITE,
      inputSchema: { type: 'object', properties: {}, additionalProperties: false },
      execute: BridgeActions.studioState,
    }
  }

  static async studioState() {
    const studio = await loadStudio()
    const state = studio.state()
    return {
      site: state.site,
      episode: state.episode,
      credits: state.credits,
      cuts: state.cuts,
      duplicate_risks: state.duplicate_risks,
      rate_card: state.rate_card,
      proof: state.proof,
      version: state.version,
      what_this_cannot_do: state.what_this_cannot_do,
      note: 'A read from another agent site. Nothing was changed, and no generation can be started from here.',
    }
  }

  /** :return: The action definition for the quote read. */
  static quoteRunAction() {
    return {
      name: 'quote_run',
      description:
        'Price one planned generation against this studio episode\'s remaining credit cap and the cuts already paid for, and report duplicate or continuity findings. Needs the model id, resolution id, seconds and the exact prompt. Changes nothing and starts nothing.',
      effect: 'read',
      availability: 'bridge',
      callerOrigins: BridgeActions.EVERY_SITE,
      inputSchema: {
        type: 'object',
        additionalProperties: false,
        required: ['model', 'resolution', 'duration_sec', 'prompt'],
        properties: {
          model: { type: 'string', minLength: 2, maxLength: 40, description: 'Model id from the rate card.' },
          resolution: { type: 'string', enum: ['480p', '720p', '1080p'], description: 'Frame to price at.' },
          duration_sec: { type: 'integer', minimum: 3, maximum: 30, description: 'Shot length in seconds.' },
          prompt: { type: 'string', minLength: 8, maxLength: 2000, description: 'The exact prompt to price.' },
          negative_prompt: { type: 'string', maxLength: 500, description: 'Optional negative prompt.' },
          ref_label: { type: 'string', maxLength: 200, description: 'Optional reference label.' },
          seed_label: { type: 'string', maxLength: 80, description: 'Optional seed label.' },
        },
      },
      execute: BridgeActions.quoteRun,
    }
  }

  static async quoteRun(args) {
    const studio = await loadStudio()
    return studio.quoteRun(args)
  }

  /** :return: The action definition for the digest check read. */
  static verifyMediaHashAction() {
    return {
      name: 'verify_media_hash',
      description:
        'Compare one SHA-256 with the digests this studio episode recorded for the files it delivered. Returns the matching cut, or the digests it was compared with when nothing matches. Changes nothing.',
      effect: 'read',
      availability: 'bridge',
      callerOrigins: BridgeActions.EVERY_SITE,
      inputSchema: {
        type: 'object',
        additionalProperties: false,
        required: ['sha256'],
        properties: {
          sha256: { type: 'string', minLength: 64, maxLength: 71, description: 'The 64-character hex SHA-256.' },
          cut_no: { type: 'integer', minimum: 1, maximum: 60, description: 'Optional: check only this cut.' },
        },
      },
      execute: BridgeActions.verifyMediaHash,
    }
  }

  static async verifyMediaHash(args) {
    const studio = await loadStudio()
    return studio.verifyMediaHash(args)
  }
}

// The bridge calls the module's registerActions export.
export const registerActions = BridgeActions.registerActions
