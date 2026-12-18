/**
 * The no-key router for CutProof's published agent network.
 *
 * This is a bounded, deterministic script, not an LLM. It returns OpenAI tool
 * calls; the existing browser runtime still runs the network, its specialist,
 * the page actions and the confirmation dialog. This module never fetches a
 * provider, reads a private account, executes an action or calculates a price.
 * Every reported ledger value comes from a tool receipt in the CURRENT turn.
 */

const MODEL = 'cutproof-demo-script'
const MARKER_EN = 'Scripted demo · no API key'
const MARKER_KO = '스크립트 데모 · API 키 없음'
const QUOTE_KEYS = ['model', 'resolution', 'duration_sec', 'prompt', 'negative_prompt', 'ref_label', 'seed_label']
const REQUIRED_QUOTE_KEYS = ['model', 'resolution', 'duration_sec', 'prompt']

function textOf(value) {
  if (typeof value === 'string') return value
  if (Array.isArray(value)) return value.filter((part) => part?.type === 'text').map((part) => part.text || '').join('\n')
  return ''
}

function plain(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

function rows(value) {
  return Array.isArray(value) ? value.filter(plain) : []
}

function parseJson(text) {
  try { return JSON.parse(text) } catch { return null }
}

function escapeRegex(text) {
  return String(text).replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

function safeText(value, max = 500) {
  // Render data as inert Markdown text, including malicious ledger field values.
  return String(value ?? '').replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '')
    .replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/[\[\]`*_\\|]/g, '\\$&')
    .replace(/\r?\n/g, ' ').slice(0, max)
}

function number(value) {
  return typeof value === 'number' && Number.isFinite(value) ? String(value) : '?'
}

function cutNumber(value) {
  return Number.isInteger(value) ? String(value).padStart(2, '0') : '?'
}

function done(content, korean) {
  const marker = korean ? MARKER_KO : MARKER_EN
  return { role: 'assistant', content: `${marker}\n\n${content}` }
}

function call(name, args, sequence) {
  return {
    role: 'assistant', content: null,
    tool_calls: [{
      id: `call_cutproof_demo_${sequence}_${name}`,
      type: 'function',
      function: { name, arguments: JSON.stringify(args) },
    }],
  }
}

function currentTurn(messages) {
  let start = -1
  for (let i = messages.length - 1; i >= 0; i -= 1) {
    if (messages[i]?.role === 'user') { start = i; break }
  }
  const calls = new Map()
  const results = new Map()
  for (const message of messages.slice(start + 1)) {
    if (message?.role === 'assistant') {
      for (const item of message.tool_calls || []) {
        if (item?.id && item?.function?.name) calls.set(item.id, item.function.name)
      }
    }
    if (message?.role === 'tool') {
      const name = message.name || calls.get(message.tool_call_id)
      if (name) results.set(name, readReceipt(textOf(message.content)))
    }
  }
  return { start, request: textOf(messages[start]?.content), results }
}

function readReceipt(raw) {
  const parsed = parseJson(raw)
  if (!plain(parsed)) return { status: 'error', message: raw || 'Empty tool result.' }
  if (parsed.status === 'cancelled') return { status: 'cancelled' }
  if (parsed.status === 'unknown' || parsed.status === 'not_started') return { status: parsed.status }
  if (parsed.status && parsed.status !== 'succeeded') return { status: 'error', message: parsed.reason || parsed.error || 'The tool did not complete.' }
  const data = parsed.status === 'succeeded' ? parsed.result : parsed
  if (!plain(data)) return { status: 'error', message: 'The tool returned no usable result.' }
  if (data.ok === false) return { status: 'refused', message: data.reason || 'The site refused this request.' }
  return { status: 'succeeded', data }
}

function failure(receipt, korean, write = false) {
  if (receipt.status === 'succeeded') return null
  if (receipt.status === 'cancelled') return korean
    ? '게시를 취소하셨습니다. 아무것도 변경하지 않았습니다. 다시 요청하시기 전에는 재시도하지 않습니다.'
    : 'You declined the action. Nothing changed. I will not retry unless you ask again.'
  if (receipt.status === 'unknown') return korean
    ? (write ? '게시가 완료되었는지 확인할 수 없습니다. 페이지에서 현재 상태를 확인해 주세요. 자동으로 다시 게시하지 않습니다.' : '현재 도구 결과를 확인할 수 없습니다. 페이지에서 상태를 확인해 주세요.')
    : (write ? 'The publish outcome is unknown. Please check the page before trying again. I will not retry automatically.' : 'I could not read the current tool result. Please check the page.')
  if (receipt.status === 'not_started') return korean ? '이 작업은 실행되지 않았습니다.' : 'This action was not started.'
  return korean
    ? `도구가 요청을 완료하지 못했습니다. ${safeText(receipt.message)} 추가 작업은 실행하지 않았습니다.`
    : `The tool did not complete the request: ${safeText(receipt.message)} No further action was run.`
}

/** Explicitly labelled values keep exact prompts intact; unlabelled prose is never a prompt. */
function labelledFields(text) {
  const names = {
    model: 'model', '모델': 'model', resolution: 'resolution', '해상도': 'resolution',
    duration_sec: 'duration_sec', duration: 'duration_sec', '길이': 'duration_sec',
    prompt: 'prompt', '프롬프트': 'prompt', negative_prompt: 'negative_prompt',
    'negative prompt': 'negative_prompt', '네거티브 프롬프트': 'negative_prompt',
    ref_label: 'ref_label', reference: 'ref_label', '레퍼런스': 'ref_label',
    seed_label: 'seed_label', seed: 'seed_label',
  }
  const labels = /\b(negative_prompt|negative prompt|duration_sec|ref_label|seed_label|resolution|reference|duration|prompt|model|seed)\s*[:=]\s*|(네거티브 프롬프트|프롬프트|레퍼런스|해상도|모델|길이)\s*[:=]\s*/gi
  const matches = [...text.matchAll(labels)]
  const fields = {}
  const ranges = []
  for (let i = 0; i < matches.length; i += 1) {
    const match = matches[i]
    // A label inside a previously quoted field is prompt data, not a new field.
    if (ranges.some(([a, b]) => match.index >= a && match.index < b)) continue
    const key = names[(match[1] || match[2]).toLowerCase()]
    const start = match.index + match[0].length
    const tail = text.slice(start)
    let raw
    let length
    const quoted = tail.match(/^("(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|“[^”]*”)/s)
    if (quoted) {
      length = quoted[0].length
      raw = quoted[0][0] === '"' ? parseJson(quoted[0]) : quoted[0].slice(1, -1)
    } else {
      const next = matches[i + 1]?.index ?? text.length
      const end = Math.min(next, start + (tail.search(/[;\n]/) < 0 ? tail.length : tail.search(/[;\n]/)))
      raw = text.slice(start, end).trim()
      length = end - start
    }
    if (typeof raw === 'string') fields[key] = key === 'duration_sec' ? Number(raw.replace(/\s*(?:seconds?|sec|s|초)\s*$/i, '')) : raw
    ranges.push([match.index, start + length])
  }
  let unlabelled = text
  for (const [start, end] of [...ranges].sort((a, b) => b[0] - a[0])) unlabelled = unlabelled.slice(0, start) + ' ' + unlabelled.slice(end)
  return { fields, unlabelled }
}

function quoteFields(text, state) {
  const fenced = text.match(/^\s*```(?:json)?\s*([\s\S]*?)```\s*$/i)
  const object = parseJson(fenced ? fenced[1] : text.trim())
  const fields = {}
  let prose = text
  if (plain(object)) {
    const input = plain(object.quote) ? object.quote : object
    for (const key of QUOTE_KEYS) if (Object.hasOwn(input, key)) fields[key] = input[key]
    for (const row of rows(state?.rate_card)) {
      if (typeof fields.model === 'string' && [row.model, row.label].some((name) => typeof name === 'string' && name.toLowerCase() === fields.model.toLowerCase())) fields.model = row.model
    }
    return fields
  }
  const labelled = labelledFields(text)
  Object.assign(fields, labelled.fields)
  prose = labelled.unlabelled.replace(/"(?:\\.|[^"\\])*"|“[^”]*”/g, ' ')
  if (!Object.hasOwn(fields, 'resolution')) {
    const match = prose.match(/\b(480p|720p|1080p)\b/i)
    if (match) fields.resolution = match[1].toLowerCase()
  }
  if (!Object.hasOwn(fields, 'duration_sec')) {
    const match = prose.match(/(?:^|[^\d.])(\d+(?:\.\d+)?)\s*(?:-?\s*seconds?\b|sec\b|s\b|초)/i)
    if (match) fields.duration_sec = Number(match[1])
  }
  for (const row of rows(state?.rate_card)) {
    if (typeof row.model !== 'string' || typeof row.label !== 'string') continue
    const labels = [row.model, row.label]
    if (row.model === 'runway-gen4-turbo') labels.push('Runway Gen-4 Turbo', 'Runway Gen4 Turbo')
    if (labels.some((label) => new RegExp(`(?:^|[^a-z0-9])${escapeRegex(label)}(?=$|[^a-z0-9])`, 'i').test(prose))) {
      fields.model ??= row.model
    }
    if (typeof fields.model === 'string' && labels.some((label) => label.toLowerCase() === fields.model.toLowerCase())) fields.model = row.model
  }
  return fields
}

function isQuoteFollowup(messages, start) {
  const previous = messages.slice(0, start).findLast((message) => message?.role === 'assistant' && typeof message.content === 'string')
  return /For a quote, please provide|견적을 내려면|Quote:|견적:/i.test(textOf(previous?.content))
}

function quoteContext(messages, start) {
  const selected = [textOf(messages[start]?.content)]
  let cursor = start
  for (let count = 0; count < 6 && isQuoteFollowup(messages, cursor); count += 1) {
    let previousUser = -1
    for (let i = cursor - 1; i >= 0; i -= 1) {
      if (messages[i]?.role === 'user') { previousUser = i; break }
    }
    if (previousUser < 0) break
    selected.unshift(textOf(messages[previousUser].content))
    cursor = previousUser
  }
  return selected
}

function mergeQuoteFields(messages, start, state) {
  const fields = {}
  for (const text of quoteContext(messages, start)) Object.assign(fields, quoteFields(text, state))
  return fields
}

function missingQuote(fields, korean) {
  const missing = REQUIRED_QUOTE_KEYS.filter((key) => fields[key] === undefined || fields[key] === null || fields[key] === '')
  if (!missing.length) return null
  const labels = korean
    ? { model: '모델명', resolution: '해상도(480p/720p/1080p)', duration_sec: '길이(3–30초)', prompt: '생성할 정확한 전체 프롬프트' }
    : { model: 'model', resolution: 'resolution (480p/720p/1080p)', duration_sec: 'duration (3–30 seconds)', prompt: 'the exact full prompt' }
  const names = missing.map((key) => labels[key]).join(', ')
  return korean
    ? `견적을 내려면 다음 내용을 알려 주세요: ${names}. 프롬프트는 Prompt: "전체 문장" 형식으로 입력해 주세요. 공개된 요약문만으로 원본 프롬프트를 추측하지 않습니다. 아직 새 견적을 계산하거나 생성 작업을 시작하지 않았습니다.`
    : `For a quote, please provide: ${names}. Write the prompt as Prompt: "your full text". The public excerpt is not the full prompt, so I will not guess it. No new quote has been calculated and no generation has started.`
}

function intentText(request) {
  const trimmed = request.trim()
  if (plain(parseJson(trimmed)) || /^```/.test(trimmed)) return ''
  return labelledFields(request).unlabelled.replace(/"(?:\\.|[^"\\])*"|“[^”]*”|'[^'\n]{3,}'/g, ' ').trim()
}

function publishRequest(text) {
  if (/\b(?:do not|don't|don’t|never|without)\b|하지\s*마|말아|말고|않|금지/i.test(text)) return false
  // Conditional instructions need open-ended reasoning. A bounded script must
  // not discard the condition and turn the sentence into an immediate write.
  if (/\b(?:if|when|unless|after|once|provided)\b|하면|라면|경우|때|다면|조건|후에/i.test(text)) return false
  return /^(?:(?:please|can you|could you|would you)\s+)*(?:re-?publish|publish)\s+(?:(?:the|this|my)\s+)?proof(?:\s+page)?\b/i.test(text)
    || /^(?:이\s*)?(?:증빙|증명|프루프|proof)(?:\s*페이지)?(?:를|을)?\s*(?:다시\s*)?(?:게시|발행|공개)\s*(?:해|하|부탁)/i.test(text)
}

function unsupportedRequest(text) {
  return /\b(?:run|start|perform|execute)\s+(?:(?:the|a|this)\s+)?(?:generation|render)\b|\bgenerate\s+(?:(?:the|a|this)\s+)?(?:video|image)\b|\bapprove\s+(?:cut|the|this)|\b(?:delete|edit|remove|reorder)\s+(?:the\s+)?(?:cut|shot)\b|(?:영상|이미지).*생성\s*(?:해|하)|(?:생성|렌더링).*시작|승인\s*(?:해|하)|예산.*(?:변경|올려|늘려)/i.test(text)
}

function quoteRequest(text, fields, followup) {
  if (/\b(?:quote|estimate)\b|견적/i.test(text)) return true
  if (fields.prompt !== undefined || (fields.model && fields.resolution && fields.duration_sec !== undefined)) return true
  if (followup && Object.keys(fields).length) return true
  return /\b(?:cost|price|duplicate|blocked)\b|비용|중복|가격/i.test(text)
    && /\b(?:would|will|again|new|run|shot|take|duplicate|blocked)\b|새로|다시|중복|생성|차단/i.test(text)
}

function verificationRequest(text) {
  return /\b[0-9a-f]{64}\b|\b(?:verify|sha-?256|digest|hash|delivered files?)\b|해시|검증|납품\s*파일/i.test(text)
}

function summary(state, korean, request) {
  if (!plain(state?.credits) || !plain(state?.episode) || !Array.isArray(state?.cuts)) return korean
    ? '현재 제작 현황의 필수 값을 읽을 수 없습니다. 페이지의 제작 현황을 확인해 주세요.'
    : 'The current studio result is missing required ledger fields. Please check the studio board.'
  const { credits, episode, proof } = state
  const cuts = rows(state.cuts)
  const lines = korean
    ? [`**${safeText(episode.title)}**`, `사용 ${number(credits.committed)} / 예산 ${number(credits.budget)} 크레딧 · 잔여 ${number(credits.remaining)} 크레딧`, '', '| 컷 | 상태 | 사용 크레딧 |', '| --- | --- | --- |']
    : [`**${safeText(episode.title)}**`, `Spent ${number(credits.committed)} of ${number(credits.budget)} credits · ${number(credits.remaining)} credits remaining`, '', '| Cut | Status | Billed credits |', '| --- | --- | --- |']
  for (const cut of cuts.slice(0, 60)) lines.push(`| ${cutNumber(cut.cut_no)} · ${safeText(cut.title, 120)} | ${safeText(cut.status, 30)} | ${number(cut.billed_credits)} |`)
  const review = cuts.filter((cut) => cut.status === 'review').map((cut) => cutNumber(cut.cut_no))
  lines.push('', korean ? `검토 중인 컷: ${review.join(', ') || '없음'}.` : `Cuts in review: ${review.join(', ') || 'none'}.`)
  for (const risk of rows(state.duplicate_risks).slice(0, 6)) {
    const cutNos = Array.isArray(risk.cut_nos) ? risk.cut_nos : []
    lines.push(korean
      ? `중복 후보 컷 ${cutNos.map(cutNumber).join(', ')} · 이미 사용한 크레딧 ${number(risk.paid_credits)} · ${risk.blocked ? '중복 재결제 차단' : '아직 결제되지 않음'}.`
      : `Duplicate group: cuts ${cutNos.map(cutNumber).join(', ')}; ${number(risk.paid_credits)} credits already billed; ${risk.blocked ? 'repeat payment is blocked' : 'not paid yet'}.`)
  }
  if (plain(proof) && /proof|증빙|증명|프루프|게시|발행|공개/i.test(request)) {
    lines.push('', korean
      ? `증빙 상태: ${proof.published ? '게시됨' : '미게시'} · 이벤트 ${number(proof.event_count)}개 · 현재 버전 ${number(state.version)}. ${safeText(proof.url, 500)}`
      : `Proof: ${proof.published ? 'published' : 'not published'}; ${number(proof.event_count)} events; ledger version ${number(state.version)}. ${safeText(proof.url, 500)}`)
  }
  return lines.join('\n')
}

function quoteSummary(data, korean) {
  if (!plain(data.quote) || !plain(data.budget)) return korean ? '견적 결과에 필수 값이 없습니다.' : 'The quote result is missing required values.'
  const q = data.quote
  const lines = korean
    ? [`**견적: ${number(q.credits)} 크레딧** (${safeText(q.model_label)}, ${safeText(q.resolution)}, ${number(q.duration_sec)}초)`, `계산식: ${safeText(q.arithmetic)}`, `판정: **${safeText(data.decision)}** · 실행 후 잔여 ${number(data.budget.remaining_after)} 크레딧`]
    : [`**Quote: ${number(q.credits)} credits** (${safeText(q.model_label)}, ${safeText(q.resolution)}, ${number(q.duration_sec)} seconds)`, `Arithmetic: ${safeText(q.arithmetic)}`, `Decision: **${safeText(data.decision)}** · ${number(data.budget.remaining_after)} credits remaining after the proposed run`]
  const exact = Array.isArray(data.duplicate?.exact_prompt) ? data.duplicate.exact_prompt : []
  if (exact.length) lines.push(korean ? `같은 프롬프트가 기록된 컷: ${exact.map(cutNumber).join(', ')}.` : `Exact prompt already recorded on cuts: ${exact.map(cutNumber).join(', ')}.`)
  for (const item of rows(data.risks).slice(0, 4)) lines.push(`- ${safeText(item.title)}: ${safeText(item.detail)}`)
  lines.push('', korean ? '견적 조회만 실행했습니다. 생성 작업을 시작하거나 크레딧을 사용하지 않았습니다.' : 'This was a quote only. No generation was started and no credits were spent.')
  return lines.join('\n')
}

function hashSummary(data, korean) {
  if (data.match === true && Number.isInteger(data.cut_no)) return korean
    ? `해시가 **컷 ${cutNumber(data.cut_no)}**의 납품 파일과 일치합니다.\n\n파일: ${safeText(data.filename)} · ${number(data.size_bytes)} 바이트\nSHA-256: ${safeText(data.checked_sha256, 64)}`
    : `The digest **matches cut ${cutNumber(data.cut_no)}**.\n\nFile: ${safeText(data.filename)} · ${number(data.size_bytes)} bytes\nSHA-256: ${safeText(data.checked_sha256, 64)}`
  if (data.match === false && Array.isArray(data.compared)) {
    const compared = rows(data.compared)
    const cuts = compared.map((item) => cutNumber(item.cut_no)).join(', ')
    // A caller can restrict verification to one cut. The receipt's comparison
    // scope, not the whole episode, determines what a negative result means.
    return korean
      ? `비교한 ${compared.length}개 납품 파일에서 일치하는 해시가 없습니다. 비교한 컷: ${cuts || '없음'}. 이 결과는 비교한 파일에만 적용됩니다.`
      : `No match among ${compared.length} recorded files compared. Compared cuts: ${cuts || 'none'}. This result applies only to those files.`
  }
  return korean ? '파일 해시 검증 결과를 확인할 수 없습니다.' : 'The file verification result could not be confirmed.'
}

function publishSummary(data, korean) {
  if (data.ok !== true || typeof data.proof_url !== 'string' || !Number.isInteger(data.event_count)) return korean
    ? '게시 완료를 확인할 수 없습니다. 페이지에서 상태를 확인해 주세요. 자동 재시도하지 않습니다.'
    : 'Publication could not be confirmed. Please check the page; I will not retry automatically.'
  return korean
    ? `확인하신 증빙 게시가 완료되었습니다. 브라우저의 원장 사본에 이벤트가 추가되었습니다.\n\n증빙 페이지: ${safeText(data.proof_url, 700)}\n이벤트 ${number(data.event_count)}개 · 버전 ${number(data.version)}`
    : `The confirmed proof publish completed in this browser's ledger copy.\n\nProof page: ${safeText(data.proof_url, 700)}\n${number(data.event_count)} events · version ${number(data.version)}`
}

function planner(body) {
  const messages = Array.isArray(body?.messages) ? body.messages : []
  const available = new Set((Array.isArray(body?.tools) ? body.tools : []).map((tool) => tool?.function?.name).filter(Boolean))
  const turn = currentTurn(messages)
  const jsonRequest = parseJson(turn.request)
  const korean = /[가-힣]/.test(turn.request) || jsonRequest?.language === 'ko'
  const finish = (content) => done(content, korean)
  const invoke = (name, args) => call(name, args, messages.length)
  if (!turn.request.trim()) return finish(korean ? '제작 현황, 비용 견적 또는 파일 해시 검증을 질문해 주세요.' : 'Ask about the studio ledger, a generation quote, or a delivered file digest.')
  if (!available.has('website_get_studio_state')) return finish(korean
    ? '이 스크립트 데모는 CutProof 에이전트 네트워크의 제작 현황 도구가 필요합니다. 사이트의 스튜디오 어시스턴트에서 다시 질문해 주세요.'
    : 'This scripted demo needs the CutProof network and its studio-state tool. Please use the studio assistant on this site.')

  // The prompt is supplied by the browser's published network, not replaced by
  // this route. Recognise only this network's two bounded agent roles.
  const instructions = messages.filter((message) => message?.role === 'system').map((message) => textOf(message.content)).join('\n')
  if (!/CutProof|studio assistant|price one planned generation/i.test(instructions)) return finish(korean
    ? 'CutProof 네트워크 지침이 없는 요청은 처리할 수 없습니다.'
    : 'This demo handles only requests carrying the published CutProof network instructions.')

  const stateReceipt = turn.results.get('website_get_studio_state')
  if (!stateReceipt) return invoke('website_get_studio_state', {})
  const stateFailure = failure(stateReceipt, korean)
  if (stateFailure) return finish(stateFailure)
  const state = stateReceipt.data
  const fields = mergeQuoteFields(messages, turn.start, state)
  const text = intentText(turn.request)
  const specialist = available.has('website_quote_run') && !available.has('cost_guard_agent')

  if (specialist) {
    const quoted = turn.results.get('website_quote_run')
    if (quoted) return finish(failure(quoted, korean) || quoteSummary(quoted.data, korean))
    const missing = missingQuote(fields, korean)
    if (missing) return finish(missing)
    return invoke('website_quote_run', fields)
  }

  if (unsupportedRequest(text)) return finish(korean
    ? '이 어시스턴트는 생성 시작, 크레딧 결제, 컷 수정·삭제·승인 또는 예산 변경을 할 수 없습니다. 제작 현황, 비용 견적, 파일 해시 검증과 확인 후 증빙 게시를 지원합니다. 실제 제작 작업은 로그인한 /studio에서 진행해 주세요.'
    : 'This assistant cannot start generation, spend credits, edit/delete/approve a cut or change the budget. It supports studio-state reads, quotes, file verification and confirmed proof publishing. Use the signed-in /studio for production changes.')

  if (publishRequest(text)) {
    const published = turn.results.get('website_publish_proof')
    if (published) return finish(failure(published, korean, true) || publishSummary(published.data, korean))
    if (!available.has('website_publish_proof') || !Number.isInteger(state.version)) return finish(korean
      ? '현재 버전 또는 게시 도구를 확인할 수 없어 게시하지 않았습니다.'
      : 'The current version or publish tool is unavailable, so nothing was published.')
    return invoke('website_publish_proof', { expected_version: state.version })
  }

  if (verificationRequest(text)) {
    const verified = turn.results.get('website_verify_media_hash')
    if (verified) return finish(failure(verified, korean) || hashSummary(verified.data, korean))
    // Use unquoted text to decide the operation, but preserve quotation marks
    // around its data: Verify "<digest>" is a normal verification request.
    // Explicit prompt/negative-prompt fields remain excluded, so a digest or
    // operation written inside a generation prompt cannot become an action.
    const verificationSource = labelledFields(turn.request).unlabelled
    const hashes = [...verificationSource.matchAll(/(?:^|[^0-9a-f])([0-9a-f]{64})(?=$|[^0-9a-f])/gi)].map((match) => match[1].toLowerCase())
    if (hashes.length !== 1) return finish(korean
      ? '확인할 SHA-256 해시 하나를 정확히 64자리 16진수로 보내 주세요. 파일을 가지고 계시면 이 페이지의 검증기에 파일을 넣어 브라우저에서 해시를 계산할 수 있습니다.'
      : 'Please provide exactly one SHA-256 digest as 64 hexadecimal characters. If you have the file, the verifier on this page hashes it in your browser.')
    if (!available.has('website_verify_media_hash')) return finish(korean ? '현재 네트워크에 파일 검증 도구가 없습니다.' : 'The file-verification tool is unavailable in this network.')
    const args = { sha256: hashes[0] }
    const match = text.match(/\bcut\s*0?(\d{1,2})\b|컷\s*0?(\d{1,2})\b|0?(\d{1,2})번\s*컷/i)
    if (match) args.cut_no = Number(match[1] || match[2] || match[3])
    return invoke('website_verify_media_hash', args)
  }

  if (quoteRequest(text, quoteFields(turn.request, state), isQuoteFollowup(messages, turn.start))) {
    const guarded = turn.results.get('cost_guard_agent')
    if (guarded) {
      const error = failure(guarded, korean)
      if (error) return finish(error)
      const answer = guarded.data?.text
      if (typeof answer !== 'string' || !answer.trim()) return finish(korean ? '비용 검토 에이전트의 답변을 읽을 수 없습니다.' : 'The cost-guard agent returned no readable answer.')
      return finish(answer.replace(new RegExp(`^(?:${MARKER_EN}|${MARKER_KO})\\s*`), ''))
    }
    if (!available.has('cost_guard_agent')) return finish(korean ? '현재 네트워크에 비용 검토 에이전트가 없습니다.' : 'The cost-guard agent is unavailable in this network.')
    // The specialist has no access to top-level chat history. Send only exact
    // user-supplied fields, never a prompt excerpt from the ledger.
    return invoke('cost_guard_agent', { request: JSON.stringify({ ...fields, language: korean ? 'ko' : 'en' }) })
  }

  if (/episode|studio|ledger|budget|credits?|spent|paid|cuts?|review|proof|duplicate|현황|제작|원장|예산|크레딧|사용|잔여|잔액|얼마|컷|검토|증빙|증명|프루프|중복/i.test(text)) return finish(summary(state, korean, text))
  return finish(korean
    ? '이 데모는 제작 현황, 비용 견적, 파일 해시 검증과 확인 후 증빙 게시를 지원합니다. 예: "현재 제작 현황과 남은 크레딧을 알려 주세요". 더 자유로운 대화는 AI 모델 설정에서 본인의 API 키를 연결해 주세요.'
    : 'This demo supports studio-state questions, generation quotes, file digests and confirmed proof publishing. Try "What has Episode 08 spent so far?" For open-ended conversation, connect your own provider key in AI model settings.')
}

/** Return one normal OpenAI Chat Completions response; the HTTP route adds SSE. */
export function createDemoCompletion(body) {
  const message = planner(body || {})
  return {
    id: `chatcmpl-cutproof-demo-${globalThis.crypto.randomUUID()}`,
    object: 'chat.completion',
    created: Math.floor(Date.now() / 1000),
    model: MODEL,
    choices: [{ index: 0, message, finish_reason: message.tool_calls?.length ? 'tool_calls' : 'stop' }],
    usage: { prompt_tokens: 0, completion_tokens: 0, total_tokens: 0 },
  }
}
