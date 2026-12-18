// Mounts the assistant inside this page. Load it with:
//   <script type="module" src="site.js"></script>
// The page needs the mount markup with #agent-app and #assistant-status.
// reviewDetails() below uses App, the page object app.js exports, so the dialog and the
// page's own buttons read the same studio.
import { App } from './app.js'
import { saveTabByokSetup } from './runtime/byok.js'

/**
 * Boots the browser runtime in the page's assistant section.
 *
 * It points the runtime at this folder, so the manifest, the network and the actions
 * module load from the same place as the page. Before the one irreversible action it
 * shows this site's own confirmation dialog, written for the visitor.
 */
export class AssistantMount {
  /**
   * The first chat message: the same actions are available in both inference modes.
   */
  static GREETING =
    'I read the Episode 08 production ledger on this page. Ask me what a cut cost, what is left in the budget, what a new shot would cost and whether it duplicates one already paid for, or whether a file digest is one this studio delivered. I can also publish the proof page — I will ask you first.'

  /**
   * The confirmation dialog's words for each irreversible action. publish_proof is the
   * only one: it appends an event to the chain, so it cannot be undone by editing.
   */
  static DIALOGS = {
    publish_proof: {
      title: 'Publish this proof page?',
      sentence:
        'This appends one proof.published event to the chain, re-seals the ledger in this browser and opens the proof page.',
      confirm: 'Publish the proof',
      decline: 'Do not publish',
    },
  }

  /**
   * Boot the runtime and report the result in the status line.
   *
   * :return: The runtime engine, or null when boot failed.
   */
  static async start() {
    const status = document.querySelector('#assistant-status')
    const siteBase = new URL('./', import.meta.url).href
    try {
      // Load the runtime here, so a missing or broken runtime is reported too.
      const { boot } = await import('./runtime/index.js')
      const booted = await boot('#agent-app', {
        originUrl: siteBase.replace(/\/$/, ''),
        sandboxWorkerUrl: new URL('runtime/sandbox-worker.js', siteBase).href,
      })
      AssistantMount.engine = booted.engine
      AssistantMount.defaultReview = booted.engine.onActionConfirm
      booted.engine.onActionConfirm = AssistantMount.review
      const needsKey = AssistantMount.needsKey(booted.engine)
      if (status) {
        status.textContent = needsKey
          ? 'Your chosen AI provider needs a key. Add it in AI model settings, or use the no-key demo.'
          : booted.engine.mockLLM
            ? 'No-key demo ready. Ask about production, quotes or file hashes. Add your own key for an LLM.'
            : 'Assistant connected to your AI provider. Your key goes directly to that provider.'
      }
      const demoButton = document.querySelector('#assistant-demo-mode')
      if (demoButton) {
        demoButton.hidden = booted.engine.mockLLM
        demoButton.addEventListener('click', () => {
          // An empty tab setup overrides a saved profile without deleting it.
          saveTabByokSetup({ key: '', router: '', model: '' })
          location.reload()
        })
      }
      AssistantMount.showDemoMode()
      booted.trace.addEventListener('event', (event) => {
        if (event.detail.kind === 'model_call' && event.detail.phase === 'end' && event.detail.status !== 'error') {
          AssistantMount.showDemoMode()
        }
      })
      if (!needsKey) AssistantMount.greet()
      return booted.engine
    } catch (error) {
      // The page must keep working without the assistant.
      if (status) {
        status.textContent =
          'The assistant could not load. The studio board, the quote form, the verifier and publishing still work.'
      }
      console.error('Assistant startup failed', error)
      return null
    }
  }

  /**
   * Tell whether the chat needs the visitor's key before it can answer. This is the same
   * test as the runtime's "API key required" badge in runtime/ui.js.
   *
   * :param engine: The runtime's engine.
   * :return: True when the site uses a real model, does not pay for it, and has no key.
   */
  static needsKey(engine) {
    return (
      !engine.mockLLM &&
      !engine.publisherFundedLLM &&
      (!engine.byokKey || engine.byokKey === 'demo')
    )
  }

  /**
   * Replace the runtime's general first chat message with GREETING. "New chat" keeps the
   * first message, so the greeting stays for the whole visit.
   */
  static greet() {
    const first = document.querySelector('#ns-msgs .ns-msg.bot')
    if (first) first.textContent =
      (AssistantMount.engine?.mockLLM ? 'No-key scripted demo — no LLM is running. ' : '') + AssistantMount.GREETING
  }

  /** Label the script honestly while keeping the runtime's real-provider/error badges. */
  static showDemoMode() {
    if (!AssistantMount.engine?.mockLLM) return
    const badge = document.querySelector('#agent-app .ns-llmbadge')
    if (badge && !badge.classList.contains('error')) {
      badge.textContent = 'No-key demo · scripted'
      badge.title = 'Runs this published agent network with a scripted router and real website tools. No LLM or API key is used.'
    }
    const inUse = document.querySelector('#ns-in-use')
    if (inUse) inUse.textContent = 'No API key · scripted demo · website tools enabled'
  }

  /**
   * Ask the visitor to confirm an action before it runs. This page's publish_proof gets
   * this page's dialog, with the studio's own details; anything else gets the runtime's.
   *
   * :param items: The actions waiting for confirmation, each with action, origin, effect
   *   and arguments.
   * :return: True when the visitor confirms.
   * :raises Error: The site's reason, when its own check refuses the action, or when a
   *   chat form bundles publish_proof with other actions.
   */
  static async review(items) {
    const pageOrigin = new URL(document.URL).origin
    if (items.length > 1) {
      for (const item of items) {
        if (item.origin === pageOrigin && Object.hasOwn(AssistantMount.DIALOGS, item.action)) {
          throw new Error(
            'Nothing ran. "Publish the proof" needs its own confirmation, so ask the assistant to do that on its own.',
          )
        }
      }
    }
    const own = items.length === 1 && items[0].origin === pageOrigin
    let confirmed = false
    if (own && Object.hasOwn(AssistantMount.DIALOGS, items[0].action)) {
      const content = AssistantMount.dialogContent(items[0])
      if (content.refusal) {
        // A dialog would offer a button that cannot work. The runtime runs nothing and
        // gives the agent this reason as an "Error from tool" message.
        throw new Error(content.refusal)
      }
      confirmed = await new Promise(AssistantMount.openDialog.bind(null, content))
    } else {
      confirmed = await AssistantMount.defaultReview(items)
    }
    AssistantMount.keepFocusInChat()
    return confirmed
  }

  /**
   * Work out what the dialog says for one action: its words from DIALOGS, the readable
   * details from the studio's own read-only check, and the exact call. Plain data, so
   * tests can check it.
   *
   * :param item: An action waiting for confirmation, with action, origin, effect and
   *   arguments.
   * :return: The title, sentence, button labels, details, exact call text and the
   *   studio's refusal, if any.
   */
  static dialogContent(item) {
    let details = {}
    try {
      details = AssistantMount.reviewDetails(item.action, item.arguments) || {}
    } catch (error) {
      console.error('Could not add details to the confirmation dialog', error)
    }
    return {
      ...AssistantMount.DIALOGS[item.action],
      details,
      refusal: details.refusal,
      exact: `${item.action} on ${item.origin} (${item.effect})\n${JSON.stringify(item.arguments, null, 2)}`,
    }
  }

  /**
   * Give the readable details of the publish, from the studio's own check, so no rule is
   * copied here. When the check refuses the call, return {refusal: reason} and no dialog
   * opens.
   *
   * :param action: The action name.
   * :param args: The action's arguments.
   * :return: Details by label, {refusal: reason}, or {} when the action has none.
   */
  static reviewDetails(action, args) {
    if (action === 'publish_proof') {
      const check = App.page.checkPublish(args)
      if (!check.ok) return { refusal: check.reason }
      return check.details
    }
    return {}
  }

  /**
   * Open the confirmation dialog: a question, a plain sentence, the readable details,
   * the exact call under "Technical details", and two buttons.
   *
   * :param content: What the dialog says, from dialogContent().
   * :param resolve: Receives true when the visitor confirms, and false otherwise.
   */
  static openDialog(content, resolve) {
    const dialog = document.createElement('dialog')
    dialog.className = 'assistant-review'
    dialog.setAttribute('aria-labelledby', 'assistant-review-title')
    const heading = document.createElement('h2')
    heading.id = 'assistant-review-title'
    heading.textContent = content.title
    // Start on the heading, which Enter cannot activate, so a stray Enter confirms nothing.
    heading.tabIndex = -1
    heading.autofocus = true
    const sentence = document.createElement('p')
    sentence.textContent = content.sentence
    dialog.append(heading, sentence)
    const exact = document.createElement('details')
    const exactLabel = document.createElement('summary')
    exactLabel.textContent = 'Technical details'
    const exactText = document.createElement('pre')
    exactText.textContent = content.exact
    exact.append(exactLabel, exactText)
    const entries = Object.entries(content.details)
    if (entries.length) {
      const list = document.createElement('dl')
      for (const [label, value] of entries) {
        const term = document.createElement('dt')
        term.textContent = label
        const description = document.createElement('dd')
        description.textContent = String(value)
        list.append(term, description)
      }
      dialog.append(list)
    } else {
      // Without readable details, open the exact call, so the visitor still sees it.
      exact.open = true
    }
    const confirmButton = document.createElement('button')
    confirmButton.textContent = content.confirm
    confirmButton.addEventListener('click', dialog.close.bind(dialog, 'confirm'))
    const declineButton = document.createElement('button')
    declineButton.className = 'assistant-decline'
    declineButton.textContent = content.decline
    declineButton.addEventListener('click', dialog.close.bind(dialog, 'decline'))
    // Escape also closes the dialog, without "confirm".
    dialog.addEventListener('close', AssistantMount.finishDialog.bind(null, dialog, resolve))
    dialog.append(exact, confirmButton, declineButton)
    document.body.append(dialog)
    dialog.showModal()
  }

  /**
   * Remove the closed dialog and report the visitor's choice.
   *
   * :param dialog: The dialog that just closed.
   * :param resolve: Receives true when the visitor pressed the confirm button.
   */
  static finishDialog(dialog, resolve) {
    dialog.remove()
    resolve(dialog.returnValue === 'confirm')
  }

  /**
   * Put focus back in the chat input when a dialog left it on the page body. A chat form
   * disables its controls when it is sent, so focus can fall to the body, and the next
   * Tab would start at the top of the page.
   */
  static keepFocusInChat() {
    if (document.activeElement === document.body || document.activeElement === null) {
      document.querySelector('#ns-input')?.focus()
    }
  }
}

// Boot only in a browser. Node tests import this file to check the dialog's words.
if (typeof window !== 'undefined') {
  await AssistantMount.start()
}
