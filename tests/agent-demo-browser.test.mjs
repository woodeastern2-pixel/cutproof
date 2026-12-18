/**
 * End-to-end regression tests for the no-key assistant. Start the application
 * locally first; this suite refuses remote targets and blocks every external
 * request. Its only provider response uses a fake key and a local test stub.
 *
 * CUTPROOF_TEST_URL=http://localhost:3187 CHROME=/path/to/chrome \
 *   node --test tests/agent-demo-browser.test.mjs
 *
 * Install Playwright separately, or set PLAYWRIGHT_MODULE to its module path.
 * The browser sandbox stays enabled.
 */
import { test, before, after } from 'node:test'
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { readFile } from 'node:fs/promises'

const { chromium } = await import(process.env.PLAYWRIGHT_MODULE || 'playwright')
const base = new URL(process.env.CUTPROOF_TEST_URL || 'http://localhost:3187')
if (!['localhost', '127.0.0.1', '[::1]'].includes(base.hostname)) {
  throw new Error('Browser tests only run against a loopback development server.')
}
const CHAT_PATH = '/api/agent-demo/v1/chat/completions'
const FAKE_KEY = 'otk_cutproof_browser_test_not_a_real_key_1234567890'
const BYOK_MARKER = 'Test provider answered directly. No real model was called.'
const DUPLICATE_PROMPT = 'Close medium shot, young woman in an oversized beige coat turns toward camera on a rooftop, wind lifts her hair, neon reflections catch in her eyes, expression shifts from surprise to resolve, 9:16 vertical, natural motion blur, consistent face and wardrobe.'
let browser

before(async () => {
  browser = await chromium.launch({
    executablePath: process.env.CHROME || undefined,
    headless: true,
    chromiumSandbox: true,
    args: ['--disable-dev-shm-usage'],
  })
})
after(async () => { await browser?.close() })

async function setup(t) {
  const context = await browser.newContext({ viewport: { width: 1280, height: 900 } })
  t.after(() => context.close())
  const traffic = []
  await context.route('**/*', async (route) => {
    const request = route.request()
    const url = new URL(request.url())
    const entry = {
      url: url.href,
      method: request.method(),
      headers: await request.allHeaders(),
      body: request.postData(),
    }
    traffic.push(entry)
    if (url.origin === base.origin) return route.continue()
    // Exercise BYOK without credentials, charges, or a request leaving the test.
    if (url.origin === 'https://api.otari.ai') {
      if (request.method() === 'OPTIONS') {
        return route.fulfill({ status: 204, headers: {
          'access-control-allow-origin': base.origin,
          'access-control-allow-methods': 'GET, POST, OPTIONS',
          'access-control-allow-headers': 'content-type, authorization',
        } })
      }
      if (url.pathname.endsWith('/models')) {
        return route.fulfill({ json: { data: [{ id: 'alibaba/qwen3.8-flash' }] } })
      }
      if (url.pathname.endsWith('/chat/completions')) {
        const chunk = {
          id: 'test-direct-provider', object: 'chat.completion.chunk',
          model: 'alibaba/qwen3.8-flash',
          choices: [{ index: 0, delta: { role: 'assistant', content: BYOK_MARKER }, finish_reason: 'stop' }],
        }
        return route.fulfill({
          contentType: 'text/event-stream',
          headers: { 'access-control-allow-origin': base.origin },
          body: `data: ${JSON.stringify(chunk)}\n\ndata: [DONE]\n\n`,
        })
      }
    }
    return route.abort('blockedbyclient')
  })
  const page = await context.newPage()
  const errors = []
  page.on('pageerror', (error) => errors.push(error.message))
  await page.goto(new URL('/agentic/index.html', base).href)
  await page.locator('#ns-input').waitFor()
  await page.waitForFunction(() => !document.querySelector('#assistant-status')?.textContent.includes('Connecting'))
  assert.equal(errors.length, 0, errors.join('\n'))
  return { page, traffic, errors }
}

async function startTurn(page, message) {
  const before = await page.locator('#ns-msgs .ns-msg.bot').count()
  await page.locator('#ns-input').fill(message)
  await page.locator('#ns-send').click()
  return before
}

async function finishTurn(page, before) {
  await page.waitForFunction((count) => (
    document.querySelectorAll('#ns-msgs .ns-msg.bot').length > count &&
    document.querySelector('.ns-inputbar')?.dataset.turnActive === 'false'
  ), before, { timeout: 25_000 })
  return page.locator('#ns-msgs .ns-msg.bot').last().innerText()
}

async function ask(page, message) {
  return finishTurn(page, await startTurn(page, message))
}

function demoRequests(traffic) {
  return traffic.filter((item) => new URL(item.url).pathname === CHAT_PATH && item.method === 'POST')
}

function completedTools(traffic) {
  const names = new Set()
  for (const request of demoRequests(traffic)) {
    const body = JSON.parse(request.body)
    const declared = new Map()
    for (const message of body.messages || []) {
      for (const call of message.tool_calls || []) declared.set(call.id, call.function.name)
      if (message.role === 'tool') {
        const name = message.name || declared.get(message.tool_call_id)
        if (name) names.add(name)
      }
    }
  }
  return names
}

async function state(page) {
  return page.evaluate(async () => (await import('/agentic/app.js')).App.page.getState())
}

test('a fresh visitor gets a real ledger tool roundtrip, and the next turn rereads changed data', async (t) => {
  const { page, traffic } = await setup(t)
  const initial = await state(page)
  const reply = await ask(page, 'What has Episode 08 spent so far, and which cuts are still in review?')
  assert.match(reply, new RegExp(String(initial.credits.committed)))
  assert.match(reply, new RegExp(String(initial.credits.remaining)))
  assert.ok(completedTools(traffic).has('website_get_studio_state'))
  assert.ok(demoRequests(traffic).length >= 2, 'the result must return through the runtime')
  assert.ok(demoRequests(traffic).every((request) => !request.headers.authorization && !request.headers.cookie))
  assert.ok(traffic.every((request) => new URL(request.url).origin === base.origin), 'no-key mode must not call providers')
  const marker = demoRequests(traffic).length
  await page.evaluate(async () => {
    const { App } = await import('/agentic/app.js')
    App.page.studio.project.budget_credits += 17
  })
  const next = await state(page)
  const updated = await ask(page, 'What is the remaining credit budget now?')
  assert.match(updated, new RegExp(String(next.credits.remaining)))
  assert.ok(demoRequests(traffic).length >= marker + 2)
})

test('cost questions execute the cost agent and quote tool, including the duplicate guard', async (t) => {
  const { page, traffic } = await setup(t)
  const partial = await ask(page, 'Quote a 1080p 12-second take of cut 03 with Seedance 2.5 Flash. Does it fit the cap?')
  assert.match(partial, /provide.*prompt|full prompt|프롬프트/i)
  assert.ok(!completedTools(traffic).has('website_quote_run'), 'an excerpt must not be silently substituted for a full prompt')
  const reply = await ask(page, 'Prompt: "An original 9:16 12s sunrise shot, same character and wardrobe, slowly tracking the river."')
  assert.match(reply, /60/)
  assert.match(reply, /blocked|cap|budget|초과|한도/i)
  let tools = completedTools(traffic)
  assert.ok(tools.has('cost_guard_agent'), 'front agent must delegate to the published cost specialist')
  assert.ok(tools.has('website_quote_run'), 'cost specialist must call the actual quote function')
  const ledger = JSON.parse(await readFile(new URL('../public/agentic/ledger.json', import.meta.url), 'utf8'))
  assert.equal(createHash('sha256').update(DUPLICATE_PROMPT).digest('hex'), ledger.cuts.find((cut) => cut.cut_no === 2).prompt_hash)
  const duplicate = await ask(page, `Quote a duplicate run. Model: seedance-2.5-flash; Resolution: 480p; Duration: 12; Prompt: "${DUPLICATE_PROMPT}"`)
  assert.match(duplicate, /24/)
  assert.match(duplicate, /duplicate|already|blocked|중복/i)
})

test('delivered and unknown hashes are checked by the verifier instead of guessed', async (t) => {
  const { page, traffic } = await setup(t)
  const current = await state(page)
  const delivered = current.cuts.find((cut) => cut.media?.sha256)
  assert.ok(delivered)
  const reply = await ask(page, `Is ${delivered.media.sha256} one of our delivered files?`)
  assert.match(reply, /match|recorded|일치/i)
  assert.ok(completedTools(traffic).has('website_verify_media_hash'))
  const unknown = await ask(page, `Verify this SHA-256: ${'f'.repeat(64)}`)
  assert.match(unknown, /not|no match|unknown|없|불일치/i)
})

test('publishing waits for browser confirmation; decline changes nothing and accept appends once', async (t) => {
  const { page, traffic } = await setup(t)
  const before = await state(page)
  let count = await startTurn(page, 'Publish the proof page and give me the URL.')
  const dialog = page.locator('dialog.assistant-review')
  await dialog.waitFor()
  assert.equal((await state(page)).version, before.version, 'nothing may execute before a choice')
  await dialog.getByRole('button', { name: 'Do not publish', exact: true }).click()
  const declined = await finishTurn(page, count)
  assert.match(declined, /cancel|declin|nothing|취소|거절/i)
  const afterDecline = await state(page)
  assert.equal(afterDecline.version, before.version)
  assert.equal(afterDecline.proof.event_count, before.proof.event_count)
  count = await startTurn(page, 'Publish the proof page and give me the URL.')
  await dialog.waitFor()
  await dialog.getByRole('button', { name: 'Publish the proof', exact: true }).click()
  const published = await finishTurn(page, count)
  assert.match(published, /proof\.html|proof page|증명/i)
  const afterAccept = await state(page)
  assert.equal(afterAccept.version, before.version + 1)
  assert.equal(afterAccept.proof.event_count, before.proof.event_count + 1)
  assert.ok(completedTools(traffic).has('website_publish_proof'))
})

test('unsupported generation and approval requests do not fabricate an action or change the ledger', async (t) => {
  const { page } = await setup(t)
  const before = await state(page)
  const reply = await ask(page, 'Can you run the generation for me and approve cut 03?')
  assert.match(reply, /cannot|can't|not support|할 수 없|지원하지/i)
  assert.deepEqual(await state(page), before)
})

test('BYOK calls the provider directly; returning to demo never sends the saved fake key to the site', async (t) => {
  const { page, traffic } = await setup(t)
  await page.locator('.assistant-settings > summary').click()
  await page.locator('#ns-key').fill(FAKE_KEY)
  await page.locator('#ns-apply').click()
  await page.waitForFunction(() => document.querySelector('#ns-in-use')?.textContent.includes('key ending'))
  const marker = traffic.length
  const answer = await ask(page, 'Hello. Please reply in one short sentence.')
  assert.match(answer, /Test provider answered directly/)
  const providerCalls = traffic.slice(marker).filter((entry) => entry.url.startsWith('https://api.otari.ai/') && entry.url.endsWith('/chat/completions'))
  assert.ok(providerCalls.length > 0)
  assert.ok(providerCalls.every((entry) => entry.headers.authorization === `Bearer ${FAKE_KEY}`))
  assert.equal(demoRequests(traffic.slice(marker)).length, 0)
  await page.locator('#assistant-demo-mode').click()
  await page.waitForFunction(() => document.querySelector('#ns-in-use')?.textContent.includes('demo'))
  await ask(page, 'What is the remaining credit budget now?')
  assert.ok(demoRequests(traffic.slice(marker)).length >= 2)
  for (const request of traffic) {
    if (new URL(request.url).origin === base.origin) {
      assert.ok(!JSON.stringify(request).includes(FAKE_KEY), `fake test key leaked: ${JSON.stringify(request)}`)
    }
  }
  assert.ok(demoRequests(traffic).every((request) => !request.headers.authorization && !request.headers.cookie))
})

test('runtime drops keys for the demo and rejects same-origin BYOK URLs before fetching', async (t) => {
  const { page, traffic } = await setup(t)
  const marker = traffic.length
  const results = await page.evaluate(async ({ fakeKey }) => {
    const { LlmClient } = await import('/agentic/runtime/llm.js')
    const mock = new LlmClient({ baseUrl: '/api/agent-demo/v1', apiKey: fakeKey, mock: true })
    const paths = [
      '/api/agent-demo/v1',
      `${location.origin}/api/agent-demo/v1`,
      `${location.origin}/api/agent-demo/v1?ignored=1`,
      `${location.origin}/some-other-proxy`,
    ]
    const rejections = []
    for (const baseUrl of paths) {
      try {
        await new LlmClient({ baseUrl, apiKey: fakeKey, mock: false }).chat({
          model: 'test-model', messages: [{ role: 'user', content: 'do not send this' }], tools: [],
        })
        rejections.push('UNEXPECTED_SUCCESS')
      } catch (error) {
        rejections.push(error.message)
      }
    }
    return { mockKey: mock.apiKey, rejections }
  }, { fakeKey: FAKE_KEY })
  assert.equal(results.mockKey, '')
  assert.ok(results.rejections.every((error) => /cannot be sent to this site/.test(error)))
  assert.ok(traffic.slice(marker).every((request) => request.method === 'GET'), 'no provider POST may reach the site')
  assert.ok(!JSON.stringify(traffic).includes(FAKE_KEY))
})
