import { endpoint, ImageError, MAX_IMAGE_BYTES } from './util.js'

const USER_AGENT = 'ph-dsh-image/0.1.0'

function redact(text, apiKey) {
  const value = String(text ?? '')
  if (!apiKey) return value.slice(0, 4000)
  return value.split(apiKey).join('[redacted]').slice(0, 4000)
}

function providerMessage(body) {
  if (!body) return ''
  if (typeof body === 'string') return body
  if (typeof body.error === 'string') return body.error
  if (body.error && typeof body.error === 'object') {
    return body.error.message || body.error.code || JSON.stringify(body.error)
  }
  if (typeof body.message === 'string') return body.message
  return ''
}

export function networkSignal(parent, timeoutMs) {
  const controller = new AbortController()
  let timedOut = false
  const timer = setTimeout(() => {
    timedOut = true
    controller.abort(new Error('timeout'))
  }, timeoutMs)
  timer.unref?.()
  const onAbort = () => controller.abort(parent.reason)
  if (parent) {
    if (parent.aborted) onAbort()
    else parent.addEventListener('abort', onAbort, { once: true })
  }
  return {
    signal: controller.signal,
    timedOut: () => timedOut,
    cleanup() {
      clearTimeout(timer)
      parent?.removeEventListener('abort', onAbort)
    },
  }
}

async function readBytes(response, maxBytes) {
  if (response.body && typeof response.body.getReader === 'function') {
    const reader = response.body.getReader()
    const chunks = []
    let total = 0
    try {
      for (;;) {
        const { done, value } = await reader.read()
        if (done) break
        total += value.byteLength
        if (total > maxBytes) {
          await reader.cancel().catch(() => {})
          throw new ImageError('DOWNLOAD_TOO_LARGE', '返回内容超过大小上限', 502)
        }
        chunks.push(Buffer.from(value))
      }
    } finally {
      reader.releaseLock?.()
    }
    return Buffer.concat(chunks, total)
  }
  const buffer = Buffer.from(await response.arrayBuffer())
  if (buffer.length > maxBytes) throw new ImageError('DOWNLOAD_TOO_LARGE', '返回内容超过大小上限', 502)
  return buffer
}

async function parseErrorBody(response) {
  const text = await response.text().catch(() => '')
  try {
    return JSON.parse(text)
  } catch {
    return text
  }
}

async function requestJson(url, options, { apiKey, parentSignal, timeoutMs, label }) {
  const guard = networkSignal(parentSignal, timeoutMs)
  let response
  try {
    response = await fetch(url, { ...options, signal: guard.signal, redirect: 'manual' })
  } catch (error) {
    if (parentSignal?.aborted) throw new ImageError('CANCELLED', '请求已取消', 499)
    if (guard.timedOut()) {
      throw new ImageError('PROVIDER_TIMEOUT', `${label}超时，供应商可能已经受理，结果未知；请先检查供应商记录再决定是否重试`, 504)
    }
    const message = error instanceof Error ? error.message : String(error)
    throw new ImageError('PROVIDER_NETWORK', `${label}无法连接：${redact(message, apiKey)}；结果未知，请先检查供应商记录`, 502)
  } finally {
    guard.cleanup()
  }
  if (response.status >= 300 && response.status < 400) {
    throw new ImageError('PROVIDER_REDIRECT', `${label}被重定向。为避免把密钥转发到其他站点，请在设置中直接填写最终可用的服务地址`, 502)
  }
  if (!response.ok) {
    const body = await parseErrorBody(response)
    const raw = providerMessage(body)
    const detail = redact(raw, apiKey)
    let code = 'PROVIDER_ERROR'
    let message = `${label}失败（HTTP ${response.status}）${detail ? '：' + detail : ''}`
    if (response.status === 401) {
      code = 'PROVIDER_AUTH'
      message = 'new-api 鉴权失败（HTTP 401），请检查设置中的 API Key 是否与当前服务匹配'
    } else if (response.status === 403) {
      code = 'PROVIDER_FORBIDDEN'
      message = `new-api 拒绝访问（HTTP 403）${detail ? '：' + detail : ''}`
    } else if (response.status === 404) {
      code = 'PROVIDER_NOT_FOUND'
      message = `new-api 找不到接口或模型（HTTP 404）${detail ? '：' + detail : ''}`
    } else if (response.status === 429) {
      code = 'PROVIDER_RATE_LIMIT'
      message = `new-api 限流或额度不足（HTTP 429）${detail ? '：' + detail : ''}`
    }
    throw new ImageError(code, message, response.status === 429 ? 429 : 502)
  }
  let text
  try {
    text = await response.text()
  } catch (error) {
    if (parentSignal?.aborted) throw new ImageError('CANCELLED', '请求已取消', 499)
    throw new ImageError('PROVIDER_RESPONSE', `${label}响应读取失败：${redact(error instanceof Error ? error.message : String(error), apiKey)}`, 502)
  }
  try {
    return JSON.parse(text)
  } catch {
    throw new ImageError('PROVIDER_RESPONSE', `${label}返回了非 JSON 内容：${redact(text, apiKey).slice(0, 300)}`, 502)
  }
}

function apiHeaders(apiKey, withJson = true) {
  const headers = {
    Authorization: `Bearer ${apiKey}`,
    Accept: 'application/json',
    'User-Agent': USER_AGENT,
  }
  if (withJson) headers['Content-Type'] = 'application/json'
  return headers
}

export async function listModels({ baseUrl, apiKey, signal, timeoutMs = 20000 }) {
  const url = endpoint(baseUrl, 'models')
  const body = await requestJson(url, { method: 'GET', headers: apiHeaders(apiKey, false) }, {
    apiKey,
    parentSignal: signal,
    timeoutMs,
    label: '读取模型列表',
  })
  const rows = Array.isArray(body?.data) ? body.data : Array.isArray(body) ? body : []
  const models = []
  for (const row of rows) {
    const id = typeof row === 'string' ? row : row?.id
    if (typeof id === 'string' && id && !models.includes(id)) models.push(id)
  }
  models.sort((a, b) => a.localeCompare(b))
  return models
}

export async function generateImages({ baseUrl, apiKey, model, prompt, n, size, quality, signal, timeoutMs = 300000 }) {
  const url = endpoint(baseUrl, 'images/generations')
  const payload = { model, prompt, n }
  if (size && size !== 'auto') payload.size = size
  if (quality && quality !== 'auto') payload.quality = quality
  const body = await requestJson(url, {
    method: 'POST',
    headers: apiHeaders(apiKey),
    body: JSON.stringify(payload),
  }, {
    apiKey,
    parentSignal: signal,
    timeoutMs,
    label: '图片生成',
  })
  return normalizeImageResponse(body, apiKey)
}

export async function editImages({ baseUrl, apiKey, model, prompt, source, mask, n, size, quality, signal, timeoutMs = 300000 }) {
  const url = endpoint(baseUrl, 'images/edits')
  const form = new FormData()
  form.append('model', model)
  form.append('prompt', prompt)
  form.append('n', String(n))
  form.append('image', new Blob([source.buffer], { type: source.mime }), `source.${source.ext || 'png'}`)
  if (mask) form.append('mask', new Blob([mask.buffer], { type: 'image/png' }), 'mask.png')
  if (size && size !== 'auto') form.append('size', size)
  if (quality && quality !== 'auto') form.append('quality', quality)
  const body = await requestJson(url, {
    method: 'POST',
    headers: apiHeaders(apiKey, false),
    body: form,
  }, {
    apiKey,
    parentSignal: signal,
    timeoutMs,
    label: '图片修改',
  })
  return normalizeImageResponse(body, apiKey)
}

function normalizeImageResponse(body, apiKey) {
  const rows = Array.isArray(body?.data) ? body.data : []
  const images = []
  for (const row of rows) {
    if (!row || typeof row !== 'object') continue
    if (typeof row.b64_json === 'string' && row.b64_json) {
      images.push({ kind: 'b64', data: row.b64_json, revisedPrompt: typeof row.revised_prompt === 'string' ? row.revised_prompt : undefined })
    } else if (typeof row.url === 'string' && row.url) {
      images.push({ kind: 'url', url: row.url, revisedPrompt: typeof row.revised_prompt === 'string' ? row.revised_prompt : undefined })
    }
  }
  if (!images.length) {
    const hint = providerMessage(body)
    throw new ImageError('PROVIDER_EMPTY', `new-api 没有返回可用图片${hint ? '：' + redact(hint, apiKey) : ''}`, 502)
  }
  return images
}

export async function downloadProviderImage(url, { signal, timeoutMs = 60000 } = {}) {
  let parsed
  try {
    parsed = new URL(url)
  } catch {
    throw new ImageError('PROVIDER_URL', '供应商返回了无效的图片地址', 502)
  }
  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
    throw new ImageError('PROVIDER_URL', '供应商返回的图片地址协议不受支持', 502)
  }
  const guard = networkSignal(signal, timeoutMs)
  let response
  try {
    response = await fetch(parsed, {
      method: 'GET',
      redirect: 'follow',
      signal: guard.signal,
      headers: { Accept: 'image/*', 'User-Agent': USER_AGENT },
    })
  } catch {
    if (signal?.aborted) throw new ImageError('CANCELLED', '请求已取消', 499)
    if (guard.timedOut()) throw new ImageError('DOWNLOAD_TIMEOUT', '下载供应商返回的图片超时', 504)
    throw new ImageError('DOWNLOAD_FAILED', '无法下载供应商返回的图片', 502)
  } finally {
    guard.cleanup()
  }
  if (!response.ok) throw new ImageError('DOWNLOAD_FAILED', `下载供应商返回的图片失败（HTTP ${response.status}）`, 502)
  return readBytes(response, MAX_IMAGE_BYTES)
}
