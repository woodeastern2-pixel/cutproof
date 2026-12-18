/** HTTP transport for the keyless, scripted agent router. No provider or database calls. */
import { createDemoCompletion } from './agent-demo.mjs'

const MAX_BODY_BYTES = 512 * 1024
const MAX_MESSAGES = 128
const RESPONSE_HEADERS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type',
  'Access-Control-Expose-Headers': 'X-Nsdeploy-LLM-Route',
  'Cache-Control': 'no-store',
  'X-Content-Type-Options': 'nosniff',
  'X-Nsdeploy-LLM-Route': 'mock',
}

class InvalidRequest extends Error {
  readonly status: number
  constructor(message: string, status = 400) {
    super(message)
    this.status = status
  }
}

function reject(message: string, status = 400) {
  return Response.json(
    { error: { message, type: 'invalid_request_error' } },
    { status, headers: RESPONSE_HEADERS },
  )
}

async function readBody(request: Request) {
  if (Number(request.headers.get('content-length')) > MAX_BODY_BYTES) {
    throw new InvalidRequest('The demo conversation is too large. Please start a new chat.', 413)
  }
  const reader = request.body?.getReader()
  if (!reader) throw new InvalidRequest('A JSON request body is required.')
  const decoder = new TextDecoder()
  let size = 0
  let text = ''
  try {
    for (;;) {
      const chunk = await reader.read()
      if (chunk.done) break
      size += chunk.value.byteLength
      if (size > MAX_BODY_BYTES) {
        await reader.cancel()
        throw new InvalidRequest('The demo conversation is too large. Please start a new chat.', 413)
      }
      text += decoder.decode(chunk.value, { stream: true })
    }
    text += decoder.decode()
  } finally {
    reader.releaseLock()
  }
  try {
    return JSON.parse(text)
  } catch {
    throw new InvalidRequest('The request body must be valid JSON.')
  }
}

function validRequest(body: unknown): body is Record<string, unknown> & { messages: unknown[]; stream?: boolean } {
  if (!body || typeof body !== 'object' || Array.isArray(body)) return false
  const value = body as Record<string, unknown>
  if (!Array.isArray(value.messages) || !value.messages.length || value.messages.length > MAX_MESSAGES) return false
  if (value.stream !== undefined && typeof value.stream !== 'boolean') return false
  if (value.tools !== undefined && (!Array.isArray(value.tools) || value.tools.length > 32)) return false
  return value.messages.every((message) => {
    if (!message || typeof message !== 'object' || Array.isArray(message)) return false
    if (!['system', 'developer', 'user', 'assistant', 'tool'].includes(message.role)) return false
    return typeof message.content === 'string' || message.content === null ||
      (message.role === 'assistant' && message.content === undefined && Array.isArray(message.tool_calls))
  }) && (value.tools === undefined || (value.tools as unknown[]).every((tool) => {
    if (!tool || typeof tool !== 'object' || Array.isArray(tool)) return false
    const entry = tool as { type?: unknown; function?: { name?: unknown } }
    return entry.type === 'function' && typeof entry.function?.name === 'string'
  }))
}

export async function handleDemoPost(request: Request) {
  // Never echo, store, forward or use a visitor credential on this public route.
  if (['authorization', 'x-api-key', 'api-key'].some((name) => request.headers.has(name))) {
    return reject('This demo does not accept API keys. Choose your provider in AI model settings.', 400)
  }
  if (!(request.headers.get('content-type') || '').toLowerCase().startsWith('application/json')) {
    return reject('Use Content-Type: application/json.', 415)
  }
  try {
    const body = await readBody(request)
    if (!validRequest(body)) return reject('Send a messages array (1–128 text messages) and optional function tools.')
    if (['key', 'api_key', 'apiKey', 'authorization'].some((name) => Object.hasOwn(body, name))) {
      return reject('API keys must be sent directly to your chosen provider, not to this demo.')
    }
    const completion = createDemoCompletion(body)
    if (!body.stream) return Response.json(completion, { headers: RESPONSE_HEADERS })

    const choice = completion.choices[0]
    const base = {
      id: completion.id,
      object: 'chat.completion.chunk',
      created: completion.created,
      model: completion.model,
    }
    const delta: Record<string, unknown> = { role: 'assistant' }
    if (choice.message.content) delta.content = choice.message.content
    if ('tool_calls' in choice.message && choice.message.tool_calls?.length) {
      delta.tool_calls = choice.message.tool_calls.map((call: object, index: number) => ({ index, ...call }))
    }
    const chunks = [
      { ...base, choices: [{ index: 0, delta, finish_reason: null }] },
      { ...base, choices: [{ index: 0, delta: {}, finish_reason: choice.finish_reason }], usage: completion.usage },
    ]
    return new Response(`${chunks.map((chunk) => `data: ${JSON.stringify(chunk)}\n\n`).join('')}data: [DONE]\n\n`, {
      headers: { ...RESPONSE_HEADERS, 'Content-Type': 'text/event-stream; charset=utf-8' },
    })
  } catch (error) {
    if (error instanceof InvalidRequest) return reject(error.message, error.status)
    // Bodies can contain prompts or tool data, so do not log them or exception details.
    return reject('The demo could not read this request. Please start a new chat and try again.', 400)
  }
}

export function handleDemoOptions() {
  return new Response(null, { status: 204, headers: RESPONSE_HEADERS })
}
