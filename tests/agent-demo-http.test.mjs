import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { handleDemoPost, handleDemoOptions } from '../lib/agent-demo-http.ts'
import { LlmClient } from '../public/agentic/runtime/llm.js'

const endpoint = 'http://localhost:3187/api/agent-demo/v1/chat/completions'
const network = JSON.parse(readFileSync(new URL('../public/agentic/cutproof_studio.network.json', import.meta.url), 'utf8'))
const body = {
  model: 'alibaba/qwen3.8-flash',
  messages: [
    { role: 'system', content: network.tools.find((tool) => tool.name === 'cutproof_studio_agent').instructions.replaceAll('{site_name}', 'CutProof') },
    { role: 'user', content: 'What has Episode 08 spent so far?' },
  ],
  tools: [{ type: 'function', function: {
    name: 'website_get_studio_state', parameters: { type: 'object', properties: {} },
  } }],
}
function request(value = body, headers = {}) {
  return new Request(endpoint, {
    method: 'POST', headers: { 'content-type': 'application/json', ...headers }, body: JSON.stringify(value),
  })
}

test('HTTP JSON demo returns a real tool request without any network or provider call', async () => {
  const previous = globalThis.fetch
  globalThis.fetch = () => { throw new Error('No outbound network is allowed in the scripted router') }
  try {
    const response = await handleDemoPost(request())
    assert.equal(response.status, 200)
    assert.equal(response.headers.get('x-nsdeploy-llm-route'), 'mock')
    assert.equal(response.headers.get('cache-control'), 'no-store')
    const result = await response.json()
    assert.equal(result.choices[0].finish_reason, 'tool_calls')
    assert.equal(result.choices[0].message.tool_calls[0].function.name, 'website_get_studio_state')
    assert.equal(result.model, 'cutproof-demo-script')
  } finally { globalThis.fetch = previous }
})

test('HTTP streaming demo is decoded by the unchanged reference SSE reader', async () => {
  const response = await handleDemoPost(request({ ...body, stream: true }))
  assert.equal(response.status, 200)
  assert.match(response.headers.get('content-type'), /text\/event-stream/)
  const result = await new LlmClient({ mock: true })._readSse(response)
  assert.equal(result.finishReason, 'tool_calls')
  assert.equal(result.toolCalls[0].function.name, 'website_get_studio_state')
  assert.deepEqual(JSON.parse(result.toolCalls[0].function.arguments), {})
})

test('unsupported chat still gives an HTTP 200 answer, not an API-key error', async () => {
  const response = await handleDemoPost(request({ messages: [{ role: 'user', content: 'Hello' }] }))
  assert.equal(response.status, 200)
  const result = await response.json()
  assert.equal(result.choices[0].finish_reason, 'stop')
  assert.ok(result.choices[0].message.content.length > 20)
})

test('demo refuses credentials without echoing them', async () => {
  const marker = 'fake-private-key-for-regression-test'
  for (const headers of [{ authorization: `Bearer ${marker}` }, { 'x-api-key': marker }]) {
    const response = await handleDemoPost(request(body, headers))
    assert.equal(response.status, 400)
    assert.ok(!(await response.text()).includes(marker))
  }
  const response = await handleDemoPost(request({ ...body, api_key: marker }))
  assert.equal(response.status, 400)
  assert.ok(!(await response.text()).includes(marker))
})

test('malformed, oversized and invalid requests fail without leaking their input', async () => {
  const malformed = new Request(endpoint, { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{' })
  assert.equal((await handleDemoPost(malformed)).status, 400)
  assert.equal((await handleDemoPost(request({ messages: 'invalid' }))).status, 400)
  assert.equal((await handleDemoPost(request({ ...body, tools: [null] }))).status, 400)
  assert.equal((await handleDemoPost(request({ ...body, stream: 'yes' }))).status, 400)
  const oversized = request({ messages: [{ role: 'user', content: 'x'.repeat(513 * 1024) }] })
  assert.equal((await handleDemoPost(oversized)).status, 413)
  assert.equal((await handleDemoPost(new Request(endpoint, { method: 'POST', body: 'text' }))).status, 415)
})

test('cross-origin demo preflight allows public JSON calls but no credentials', () => {
  const response = handleDemoOptions()
  assert.equal(response.status, 204)
  assert.equal(response.headers.get('access-control-allow-origin'), '*')
  assert.equal(response.headers.get('access-control-allow-headers'), 'Content-Type')
  assert.equal(response.headers.get('access-control-allow-credentials'), null)
})
