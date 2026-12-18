import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { selectTopRouter } from '../public/agentic/runtime/engine.js'
import { LlmClient } from '../public/agentic/runtime/llm.js'
import { saveTabByokSetup, loadTabByokSetup, canUseByokCookie, upsertByokProfile, loadByokStore } from '../public/agentic/runtime/byok.js'

const manifest = JSON.parse(readFileSync(new URL('../public/agentic/agent-manifest.json', import.meta.url), 'utf8'))
const fakeKey = 'sentinel-not-a-real-key'

test('new visitor uses the declared HTTP demo; loose key upgrades to direct BYOK', () => {
  const demo = selectTopRouter(manifest, '', '')
  assert.equal(demo.baseUrl, '/api/agent-demo/v1')
  assert.equal(demo.mock, true)
  const real = selectTopRouter(manifest, '', fakeKey)
  assert.equal(real.baseUrl, 'https://api.otari.ai/api/v1')
  assert.equal(real.mock, false)
})

test('a saved absolute demo URL cannot catch a new visitor key', () => {
  const previous = globalThis.location
  globalThis.location = new URL('https://cutproof.example/agentic/index.html')
  try {
    const result = selectTopRouter(manifest, 'https://cutproof.example/api/agent-demo/v1/', fakeKey)
    assert.equal(result.baseUrl, 'https://api.otari.ai/api/v1')
    assert.equal(result.mock, false)
    assert.equal(result.upgradedToByok, true)
    const custom = selectTopRouter(manifest, 'https://provider.example/v1', fakeKey, 'chosen-model')
    assert.equal(custom.baseUrl, 'https://provider.example/v1')
    assert.equal(custom.mock, false)
  } finally { globalThis.location = previous }
})

test('mock calls carry no key or cookies even if a key was accidentally passed to the client', async () => {
  const previous = globalThis.fetch
  let observed
  globalThis.fetch = async (url, init) => {
    observed = { url, ...init }
    return new Response('data: {"model":"cutproof-demo-script","choices":[{"delta":{"content":"demo"},"finish_reason":"stop"}]}\n\ndata: [DONE]\n\n', {
      headers: { 'content-type': 'text/event-stream', 'x-nsdeploy-llm-route': 'mock' },
    })
  }
  try {
    const client = new LlmClient({ baseUrl: '/api/agent-demo/v1', apiKey: fakeKey, mock: true })
    const result = await client.chat({ model: 'mock-1', messages: [{ role: 'user', content: 'hello' }] })
    assert.equal(result.content, 'demo')
    assert.equal(observed.headers.Authorization, undefined)
    assert.equal(observed.credentials, 'omit')
    assert.equal(observed.cache, 'no-store')
    assert.ok(!JSON.stringify(observed).includes(fakeKey))
  } finally { globalThis.fetch = previous }
})

test('real BYOK goes only to the selected direct provider', async () => {
  const previousFetch = globalThis.fetch
  const previousLocation = globalThis.location
  globalThis.location = new URL('https://cutproof.example/agentic/index.html')
  const requests = []
  globalThis.fetch = async (url, init) => {
    requests.push({ url, ...init })
    return new Response('data: {"model":"provider-test-model","choices":[{"delta":{"content":"provider"},"finish_reason":"stop"}]}\n\ndata: [DONE]\n\n')
  }
  try {
    await new LlmClient({ baseUrl: 'https://api.otari.ai/api/v1', apiKey: fakeKey }).chat({
      model: 'provider-test-model', messages: [{ role: 'user', content: 'hello' }],
    })
    assert.equal(requests.length, 1)
    assert.equal(requests[0].url, 'https://api.otari.ai/api/v1/chat/completions')
    assert.equal(requests[0].headers.Authorization, `Bearer ${fakeKey}`)
    assert.ok(!requests[0].body.includes(fakeKey))
    assert.equal(requests[0].credentials, 'omit')
    await assert.rejects(new LlmClient({ baseUrl: 'https://cutproof.example/api/agent-demo/v1?custom=1', apiKey: fakeKey }).chat({
      model: 'provider-test-model', messages: [],
    }), /cannot be sent to this site's server/)
    assert.equal(requests.length, 1, 'misconfigured own-server BYOK failed before fetch')
  } finally {
    globalThis.fetch = previousFetch
    globalThis.location = previousLocation
  }
})

test('returning to demo clears the applied tab key without deleting a saved provider setup', () => {
  const previous = globalThis.sessionStorage
  const store = new Map()
  globalThis.sessionStorage = { getItem: key => store.get(key) ?? null, setItem: (key, value) => store.set(key, value), removeItem: key => store.delete(key) }
  try {
    saveTabByokSetup({ key: fakeKey, router: 'https://api.otari.ai/api/v1', model: 'provider-test-model' })
    assert.equal(loadTabByokSetup().key, fakeKey)
    saveTabByokSetup({ key: '', router: '', model: '' })
    assert.deepEqual(loadTabByokSetup({ key: fakeKey, router: 'https://api.otari.ai/api/v1', model: 'saved-model' }), {
      key: '', router: '', model: '',
    })
    assert.ok(![...store.values()].includes(fakeKey))
  } finally { globalThis.sessionStorage = previous }
})

test('saving BYOK on localhost never mirrors a key to a cookie and retires the old mirror', () => {
  const previous = { location: globalThis.location, document: globalThis.document, localStorage: globalThis.localStorage }
  const store = new Map()
  const writes = []
  globalThis.location = new URL('http://localhost:3187/agentic/index.html')
  globalThis.localStorage = { getItem: key => store.get(key) ?? null, setItem: (key, value) => store.set(key, value) }
  let cookie = 'nsweb_byok_profiles_v1=legacy-cookie-value'
  globalThis.document = {
    get cookie() { return cookie },
    set cookie(value) { writes.push(value); cookie = '' },
  }
  try {
    assert.equal(canUseByokCookie(), false)
    const saved = upsertByokProfile({ key: fakeKey, router: 'https://api.otari.ai/api/v1', name: 'Test provider' })
    assert.equal(saved.profile.key, fakeKey)
    assert.equal(loadByokStore().profiles[0].key, fakeKey)
    assert.equal(writes.length, 1)
    assert.match(writes[0], /Max-Age=0/)
    assert.ok(!writes.some((value) => value.includes(fakeKey)))
  } finally {
    globalThis.location = previous.location
    globalThis.document = previous.document
    globalThis.localStorage = previous.localStorage
  }
})
