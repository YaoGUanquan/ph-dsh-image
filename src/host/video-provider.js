import { existsSync } from 'node:fs'
import { mkdir, open, rename, rm } from 'node:fs/promises'
import { dirname } from 'node:path'
import { networkSignal } from './provider.js'
import { fail, ImageError, normalizeBaseUrl } from './util.js'

const USER_AGENT = 'ph-dsh-image/0.1.0'

export const MODEL = 'muse-video-2.0'
export const PRICE_PER_SECOND = 0.15
export const MIN_DURATION = 4
export const MAX_DURATION = 30
export const ASPECT_RATIOS = Object.freeze(['21:9', '16:9', '4:3', '1:1', '3:4', '9:16'])
export const RESOLUTIONS = Object.freeze(['720p', '1080p', 'auto'])

const DEFAULT_DURATION = 6
const MAX_PROMPT_CHARS = 20000
const MATERIAL_FIELDS = ['images', 'videos', 'audios']
const MATERIAL_LIMITS = { images: 20, videos: 5, audios: 5 }
const MAX_TOTAL_MATERIALS = 30
const MAX_ROLE_CHARS = 32
const VIDEO_MODES = ['edit', 'extend']
const FORBIDDEN_PAYLOAD_KEYS = [
  'first_frame_url',
  'last_frame_url',
  'files',
  'seed',
  'fps',
  'negative_prompt',
  'steps',
  'stream',
]
const DEFAULT_QUERY_RETRY_DELAYS = [5000, 10000, 20000]
const DEFAULT_DOWNLOAD_RETRY_DELAYS = [5000, 10000, 20000]
const RETRYABLE_QUERY_STATUSES = new Set([429, 500, 502, 503, 504])
const MAX_RETRY_AFTER_MS = 5 * 60 * 1000
const DEFAULT_MAX_VIDEO_BYTES = 2 * 1024 * 1024 * 1024
const MAX_SPEECH_BYTES = 64 * 1024 * 1024
const RUNNING_STATUSES = new Set(['queued', 'in_progress'])

function invalid(message) {
  throw new ImageError('INVALID_VIDEO_PARAMS', message, 400)
}

function createUnknownError(message, status) {
  const error = new ImageError('VIDEO_CREATE_UNKNOWN', message, status)
  error.outcomeUnknown = true
  return error
}

function cancelled() {
  return new ImageError('CANCELLED', '请求已取消', 499)
}

function errorMessage(error) {
  return error instanceof Error ? error.message : String(error ?? '')
}

function redact(text, apiKey) {
  let value = String(text ?? '')
  const secrets = new Set()
  if (typeof apiKey === 'string' && apiKey) {
    secrets.add(apiKey)
    const trimmed = apiKey.trim()
    if (trimmed) secrets.add(trimmed)
  }
  for (const secret of secrets) value = value.split(secret).join('[redacted]')
  return value.slice(0, 4000)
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

function safeDetail(raw, apiKey) {
  if (raw === undefined || raw === null || raw === '') return ''
  const text = typeof raw === 'string' ? raw : JSON.stringify(raw)
  if (!text) return ''
  return redact(text, apiKey).replace(/\s+/g, ' ').trim().slice(0, 500)
}

function resolveFetch(fetchImpl) {
  const fn = fetchImpl ?? globalThis.fetch
  if (typeof fn !== 'function') {
    throw new ImageError('PROVIDER_ERROR', '当前运行环境不支持 fetch', 500)
  }
  return fn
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

function requireApiKey(apiKey) {
  if (typeof apiKey !== 'string' || !apiKey.trim()) {
    fail('NOT_CONFIGURED', '尚未配置 new-api API Key，请先在设置中填写')
  }
  return apiKey.trim()
}

function requireTaskId(taskId) {
  const raw = typeof taskId === 'number' ? String(taskId) : taskId
  if (typeof raw !== 'string' || !raw.trim()) invalid('任务 ID 不能为空')
  return raw.trim()
}

function redirectError(label) {
  return new ImageError(
    'PROVIDER_REDIRECT',
    `${label}被重定向。为避免把密钥转发到其他站点，请在设置中直接填写最终可用的服务地址`,
    502,
  )
}

function discardBody(response) {
  try {
    const pending = response?.body?.cancel?.()
    if (pending && typeof pending.catch === 'function') pending.catch(() => {})
  } catch {
    // Ignore a body that cannot be cancelled.
  }
}

async function readErrorBody(response) {
  try {
    const text = await response.text()
    if (!text) return ''
    try {
      return JSON.parse(text)
    } catch {
      return text
    }
  } catch {
    return ''
  }
}

function mappedHttpError(status, detail, label, { httpCode = false, notFound = '找不到接口或资源' } = {}) {
  const suffix = detail ? `：${detail}` : ''
  if (status === 401) {
    return new ImageError('PROVIDER_AUTH', 'new-api 鉴权失败（HTTP 401），请检查设置中的 API Key 是否与当前服务匹配', 502)
  }
  if (status === 403) {
    return new ImageError('PROVIDER_FORBIDDEN', `new-api 拒绝访问（HTTP 403）${suffix}`, 502)
  }
  if (status === 404) {
    return new ImageError('PROVIDER_NOT_FOUND', `new-api ${notFound}（HTTP 404）${suffix}`, 502)
  }
  if (status === 429) {
    return new ImageError('PROVIDER_RATE_LIMIT', `new-api 限流或额度不足（HTTP 429）${suffix}`, 429)
  }
  return new ImageError(httpCode ? `PROVIDER_HTTP_${status}` : 'PROVIDER_ERROR', `${label}失败（HTTP ${status}）${suffix}`, 502)
}

function parseRetryAfterMs(response) {
  let header
  try {
    header = response?.headers?.get?.('retry-after')
  } catch {
    header = null
  }
  if (header === null || header === undefined) return 0
  const raw = String(header).trim()
  if (!raw) return 0
  const seconds = Number(raw)
  if (Number.isFinite(seconds)) {
    if (seconds <= 0) return 0
    return Math.min(MAX_RETRY_AFTER_MS, Math.ceil(seconds * 1000))
  }
  const date = Date.parse(raw)
  if (Number.isFinite(date)) {
    return Math.min(MAX_RETRY_AFTER_MS, Math.max(0, date - Date.now()))
  }
  return 0
}

function normalizeDelays(retryDelays, fallback) {
  if (retryDelays === undefined || retryDelays === null) return [...fallback]
  if (!Array.isArray(retryDelays)) invalid('retryDelays 必须是数组')
  return retryDelays.map((value) => {
    const ms = Number(value)
    return Number.isFinite(ms) && ms > 0 ? ms : 0
  })
}

function defaultSleep(ms, signal) {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      reject(cancelled())
      return
    }
    let timer
    const onAbort = () => {
      clearTimeout(timer)
      reject(cancelled())
    }
    timer = setTimeout(() => {
      signal?.removeEventListener('abort', onAbort)
      resolve()
    }, ms)
    signal?.addEventListener('abort', onAbort, { once: true })
  })
}

async function sleepWithSignal(sleepFn, ms, signal) {
  if (signal?.aborted) throw cancelled()
  if (typeof sleepFn !== 'function') return defaultSleep(ms, signal)
  const pending = Promise.resolve().then(() => sleepFn(ms, signal))
  if (!signal) return pending
  return new Promise((resolve, reject) => {
    const onAbort = () => reject(cancelled())
    if (signal.aborted) {
      onAbort()
      return
    }
    signal.addEventListener('abort', onAbort, { once: true })
    pending.then(
      (value) => {
        signal.removeEventListener('abort', onAbort)
        resolve(value)
      },
      (error) => {
        signal.removeEventListener('abort', onAbort)
        reject(error)
      },
    )
  })
}

export function videoApiRoot(baseUrl) {
  const normalized = normalizeBaseUrl(baseUrl)
  if (!normalized) fail('NOT_CONFIGURED', '尚未配置 new-api 服务地址，请先在设置中填写')
  const url = new URL(normalized)
  const pathname = url.pathname.replace(/\/+$/, '')
  url.pathname = /\/v1$/i.test(pathname) ? pathname : `${pathname}/v1`
  return url.toString().replace(/\/+$/, '')
}

function parseHttpUrl(value, label) {
  if (typeof value !== 'string') invalid(`${label} 必须是 http(s) 链接`)
  const raw = value.trim()
  if (!raw) invalid(`${label} 不能为空`)
  let parsed
  try {
    parsed = new URL(raw)
  } catch {
    invalid(`${label} 不是有效的链接`)
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    invalid(`${label} 只支持 http 或 https 链接`)
  }
  return raw
}

function normalizeMaterialEntry(entry, label) {
  if (typeof entry === 'string') return parseHttpUrl(entry, label)
  if (!entry || typeof entry !== 'object' || Array.isArray(entry)) {
    invalid(`${label} 必须是 http(s) 链接字符串或 { url, role } 对象`)
  }
  const normalized = { url: parseHttpUrl(entry.url, `${label}.url`) }
  if (entry.role !== undefined && entry.role !== null) {
    if (typeof entry.role !== 'string') invalid(`${label}.role 必须是字符串`)
    const role = entry.role.trim()
    if (!role) invalid(`${label}.role 不能为空`)
    if (/[\u0000-\u001f\u007f]/.test(role)) invalid(`${label}.role 不能包含控制字符`)
    if (Array.from(role).length > MAX_ROLE_CHARS) invalid(`${label}.role 不能超过 ${MAX_ROLE_CHARS} 个字符`)
    normalized.role = role
  }
  return normalized
}

function normalizeMaterialList(value, field) {
  if (value === undefined || value === null) return []
  if (!Array.isArray(value)) invalid(`${field} 必须是数组`)
  if (value.length > MATERIAL_LIMITS[field]) {
    invalid(`${field} 最多 ${MATERIAL_LIMITS[field]} 项`)
  }
  return value.map((entry, index) => normalizeMaterialEntry(entry, `${field}[${index}]`))
}

function normalizeUploadFiles(files) {
  if (files === undefined || files === null) return []
  if (!Array.isArray(files)) invalid('files 必须是数组')
  return files.map((file, index) => {
    if (!file || typeof file !== 'object') invalid(`files[${index}] 必须是 { field, name, mime, buffer } 对象`)
    if (!MATERIAL_FIELDS.includes(file.field)) {
      invalid(`files[${index}].field 只支持 images / videos / audios`)
    }
    const buffer = file.buffer
    if (!(buffer instanceof Uint8Array)) invalid(`files[${index}].buffer 必须是二进制数据（Buffer 或 Uint8Array）`)
    let name = typeof file.name === 'string' ? file.name.trim() : ''
    if (!name) invalid(`files[${index}].name 不能为空`)
    name = name.replace(/[\\/\u0000-\u001f\u007f]/g, '_').slice(0, 200) || `upload-${index + 1}`
    let mime = typeof file.mime === 'string' ? file.mime.trim().toLowerCase() : ''
    mime = mime.replace(/[^\w.+\/-]/g, '') || 'application/octet-stream'
    return {
      field: file.field,
      name,
      mime,
      buffer: Buffer.isBuffer(buffer) ? buffer : Buffer.from(buffer),
    }
  })
}

function buildPayload(input, extraCounts = {}) {
  const source = input === undefined || input === null ? {} : input
  if (typeof source !== 'object' || Array.isArray(source)) invalid('视频参数必须是对象')

  for (const key of FORBIDDEN_PAYLOAD_KEYS) {
    if (Object.prototype.hasOwnProperty.call(source, key) && source[key] !== undefined) {
      invalid(`不支持参数 ${key}；请使用 images / videos / audios 与 video_mode 等视频接口字段`)
    }
  }

  let model = MODEL
  if (source.model !== undefined && source.model !== null) {
    if (typeof source.model !== 'string' || !source.model.trim()) invalid('model 必须是非空字符串')
    model = source.model.trim()
  }

  if (typeof source.prompt !== 'string') invalid('prompt 必填，且必须是字符串')
  const prompt = source.prompt.trim()
  if (!prompt) invalid('prompt 必填，不能为空')
  if (prompt.length > MAX_PROMPT_CHARS) invalid(`prompt 不能超过 ${MAX_PROMPT_CHARS} 个字符`)

  let duration = DEFAULT_DURATION
  if (source.duration !== undefined && source.duration !== null) {
    const value = source.duration
    if (typeof value !== 'number' || !Number.isInteger(value) || value < MIN_DURATION || value > MAX_DURATION) {
      invalid(`duration 必须是 ${MIN_DURATION}-${MAX_DURATION} 之间的整数秒`)
    }
    duration = value
  }

  let aspectRatio
  if (source.aspect_ratio !== undefined && source.aspect_ratio !== null) {
    if (typeof source.aspect_ratio !== 'string' || !ASPECT_RATIOS.includes(source.aspect_ratio.trim())) {
      invalid(`aspect_ratio 只支持 ${ASPECT_RATIOS.join(' / ')}`)
    }
    aspectRatio = source.aspect_ratio.trim()
  }

  let resolution
  if (source.resolution !== undefined && source.resolution !== null) {
    if (typeof source.resolution !== 'string' || !RESOLUTIONS.includes(source.resolution.trim())) {
      invalid(`resolution 只支持 ${RESOLUTIONS.join(' / ')}`)
    }
    resolution = source.resolution.trim()
  }

  const images = normalizeMaterialList(source.images, 'images')
  const videos = normalizeMaterialList(source.videos, 'videos')
  const audios = normalizeMaterialList(source.audios, 'audios')

  const extra = {
    images: Number(extraCounts?.images) || 0,
    videos: Number(extraCounts?.videos) || 0,
    audios: Number(extraCounts?.audios) || 0,
  }
  const totals = {
    images: images.length + extra.images,
    videos: videos.length + extra.videos,
    audios: audios.length + extra.audios,
  }
  for (const field of MATERIAL_FIELDS) {
    if (totals[field] > MATERIAL_LIMITS[field]) {
      invalid(`${field} 素材合计最多 ${MATERIAL_LIMITS[field]} 项（含本地上传文件）`)
    }
  }
  const total = totals.images + totals.videos + totals.audios
  if (total > MAX_TOTAL_MATERIALS) invalid(`图片、视频、音频素材合计不能超过 ${MAX_TOTAL_MATERIALS} 项`)

  let videoMode
  if (source.video_mode !== undefined && source.video_mode !== null) {
    if (!VIDEO_MODES.includes(source.video_mode)) invalid("video_mode 只支持 'edit' 或 'extend'")
    if (totals.videos < 1) invalid('video_mode 为 edit / extend 时至少需要 1 个 videos 素材')
    videoMode = source.video_mode
  }

  const payload = { model, prompt, duration }
  if (aspectRatio !== undefined) payload.aspect_ratio = aspectRatio
  if (resolution !== undefined) payload.resolution = resolution
  if (images.length) payload.images = images
  if (videos.length) payload.videos = videos
  if (audios.length) payload.audios = audios
  if (videoMode !== undefined) payload.video_mode = videoMode
  return payload
}

export function buildVideoPayload(input, options = {}) {
  const extra = { images: 0, videos: 0, audios: 0 }
  if (Array.isArray(options?.files)) {
    for (const file of options.files) {
      if (file && MATERIAL_FIELDS.includes(file.field)) extra[file.field] += 1
    }
  } else if (options?.extraCounts && typeof options.extraCounts === 'object') {
    for (const field of MATERIAL_FIELDS) extra[field] = Number(options.extraCounts[field]) || 0
  }
  return buildPayload(input, extra)
}

export function estimateVideoCost(duration, pricePerSecond = PRICE_PER_SECOND) {
  const d = typeof duration === 'string' && duration.trim() ? Number(duration) : duration
  if (typeof d !== 'number' || !Number.isFinite(d) || d <= 0) invalid('duration 必须是正数')
  const p = pricePerSecond === undefined || pricePerSecond === null ? PRICE_PER_SECOND : Number(pricePerSecond)
  if (!Number.isFinite(p) || p < 0) invalid('pricePerSecond 必须是非负数')
  const usd = Math.round(d * p * 100) / 100
  return {
    duration: d,
    pricePerSecond: p,
    usd,
    formula: `${d}s × $${p}/s = $${usd.toFixed(2)}`,
  }
}

export async function createVideoTask({ baseUrl, apiKey, payload, files, signal, timeoutMs = 120000, fetchImpl } = {}) {
  const root = videoApiRoot(baseUrl)
  const key = requireApiKey(apiKey)
  const url = `${root}/videos`
  const fetchFn = resolveFetch(fetchImpl)

  const localFiles = normalizeUploadFiles(files)
  const fileCounts = { images: 0, videos: 0, audios: 0 }
  for (const file of localFiles) fileCounts[file.field] += 1
  const body = buildPayload(payload, fileCounts)

  const headers = apiHeaders(key, localFiles.length === 0)
  let requestBody
  if (localFiles.length) {
    const form = new FormData()
    form.append('model', body.model)
    form.append('prompt', body.prompt)
    form.append('duration', String(body.duration))
    if (body.aspect_ratio !== undefined) form.append('aspect_ratio', body.aspect_ratio)
    if (body.resolution !== undefined) form.append('resolution', body.resolution)
    if (body.video_mode !== undefined) form.append('video_mode', body.video_mode)
    for (const field of MATERIAL_FIELDS) {
      for (const entry of body[field] || []) {
        form.append(field, typeof entry === 'string' ? entry : JSON.stringify(entry))
      }
    }
    for (const file of localFiles) {
      form.append(file.field, new Blob([file.buffer], { type: file.mime }), file.name)
    }
    requestBody = form
  } else {
    requestBody = JSON.stringify(body)
  }

  const unknownMessage = '提交结果未知，请先核对任务记录，不要直接重新提交'
  const guard = networkSignal(signal, timeoutMs)
  try {
    let response
    try {
      response = await fetchFn(url, {
        method: 'POST',
        headers,
        body: requestBody,
        signal: guard.signal,
        redirect: 'manual',
      })
    } catch (error) {
      if (signal?.aborted) throw cancelled()
      const timedOut = guard.timedOut()
      const reason = timedOut ? '请求超时' : `网络错误：${redact(errorMessage(error), key)}`
      throw createUnknownError(`视频任务提交失败（${reason}），${unknownMessage}`, timedOut ? 504 : 502)
    }
    if (response.status >= 300 && response.status < 400) {
      discardBody(response)
      throw redirectError('提交视频任务')
    }
    if (!response.ok) {
      const raw = await readErrorBody(response)
      const detail = safeDetail(providerMessage(raw), key)
      throw mappedHttpError(response.status, detail, '提交视频任务', { notFound: '找不到视频生成接口' })
    }
    let text
    try {
      text = await response.text()
    } catch (error) {
      if (signal?.aborted) throw cancelled()
      const timedOut = guard.timedOut()
      const reason = timedOut ? '读取响应超时' : `读取响应失败：${redact(errorMessage(error), key)}`
      throw createUnknownError(`视频任务提交后未能确认结果（${reason}），${unknownMessage}`, timedOut ? 504 : 502)
    }
    let data
    try {
      data = JSON.parse(text)
    } catch {
      throw createUnknownError(`视频任务提交返回了非 JSON 内容，${unknownMessage}`, 502)
    }
    if (!data || typeof data !== 'object' || Array.isArray(data) || typeof data.id !== 'string' || !data.id.trim()) {
      const hint = safeDetail(providerMessage(data), key)
      throw createUnknownError(`视频任务提交响应缺少任务 ID${hint ? `（${hint}）` : ''}，${unknownMessage}`, 502)
    }
    return data
  } finally {
    guard.cleanup()
  }
}

async function getTaskAttempt({ fetchFn, url, apiKey, signal, timeoutMs }) {
  const guard = networkSignal(signal, timeoutMs)
  try {
    let response
    try {
      response = await fetchFn(url, {
        method: 'GET',
        headers: apiHeaders(apiKey, false),
        signal: guard.signal,
        redirect: 'manual',
      })
    } catch {
      if (signal?.aborted) throw cancelled()
      return { kind: 'network', timedOut: guard.timedOut() }
    }
    if (response.status >= 300 && response.status < 400) {
      discardBody(response)
      throw redirectError('查询视频任务')
    }
    if (response.ok) {
      let text
      try {
        text = await response.text()
      } catch {
        if (signal?.aborted) throw cancelled()
        return { kind: 'network', timedOut: guard.timedOut() }
      }
      let data
      try {
        data = JSON.parse(text)
      } catch {
        throw new ImageError('PROVIDER_RESPONSE', `查询视频任务返回了非 JSON 内容：${redact(text, apiKey).slice(0, 300)}`, 502)
      }
      if (!data || typeof data !== 'object' || Array.isArray(data)) {
        throw new ImageError('PROVIDER_RESPONSE', '查询视频任务返回了无法识别的数据结构', 502)
      }
      return { kind: 'ok', data }
    }
    const retryAfterMs = parseRetryAfterMs(response)
    const raw = await readErrorBody(response)
    if (signal?.aborted) throw cancelled()
    const detail = safeDetail(providerMessage(raw), apiKey)
    if (RETRYABLE_QUERY_STATUSES.has(response.status)) {
      return { kind: 'http', status: response.status, detail, retryAfterMs }
    }
    throw mappedHttpError(response.status, detail, '查询视频任务', {
      httpCode: true,
      notFound: '找不到视频任务或接口',
    })
  } finally {
    guard.cleanup()
  }
}

export async function getVideoTask({
  baseUrl,
  apiKey,
  taskId,
  signal,
  timeoutMs = 30000,
  retryDelays = DEFAULT_QUERY_RETRY_DELAYS,
  fetchImpl,
  sleep,
} = {}) {
  const root = videoApiRoot(baseUrl)
  const key = requireApiKey(apiKey)
  const id = requireTaskId(taskId)
  const url = `${root}/videos/${encodeURIComponent(id)}`
  const fetchFn = resolveFetch(fetchImpl)
  const delays = normalizeDelays(retryDelays, DEFAULT_QUERY_RETRY_DELAYS)

  for (let attempt = 0; attempt <= delays.length; attempt++) {
    if (signal?.aborted) throw cancelled()
    const outcome = await getTaskAttempt({ fetchFn, url, apiKey: key, signal, timeoutMs })
    if (outcome.kind === 'ok') return outcome.data
    if (attempt < delays.length) {
      const wait = Math.max(delays[attempt], outcome.retryAfterMs || 0)
      await sleepWithSignal(sleep, wait, signal)
      continue
    }
    if (outcome.kind === 'http') {
      throw mappedHttpError(outcome.status, outcome.detail, '查询视频任务', {
        httpCode: true,
        notFound: '找不到视频任务或接口',
      })
    }
    throw new ImageError('VIDEO_QUERY_FAILED', '查询暂时失败，请保留任务 ID 稍后继续查询', 504)
  }
  throw new ImageError('VIDEO_QUERY_FAILED', '查询暂时失败，请保留任务 ID 稍后继续查询', 504)
}

function failureDetail(data) {
  const parts = []
  const error = data?.error
  if (error && typeof error === 'object' && !Array.isArray(error)) {
    if (error.code !== undefined && error.code !== null && error.code !== '') parts.push(`错误码 ${error.code}`)
    if (error.message !== undefined && error.message !== null && error.message !== '') {
      parts.push(`错误信息 ${error.message}`)
    }
    if (!parts.length) {
      const serialized = safeDetail(JSON.stringify(error), '')
      if (serialized) parts.push(`错误信息 ${serialized}`)
    }
  } else if (typeof error === 'string' && error.trim()) {
    parts.push(`错误信息 ${error.trim()}`)
  }
  if (!parts.length) {
    if (typeof data?.message === 'string' && data.message.trim()) parts.push(`错误信息 ${data.message.trim()}`)
    else if (typeof data?.fail_reason === 'string' && data.fail_reason.trim()) {
      parts.push(`错误信息 ${data.fail_reason.trim()}`)
    }
  }
  return parts.join('；')
}

function waitTimeoutError(taskId) {
  return new ImageError('VIDEO_WAIT_TIMEOUT', `等待超时，任务可能仍在生成，请继续查询：${taskId}`, 504)
}

export async function waitForVideoTask({
  baseUrl,
  apiKey,
  taskId,
  signal,
  intervalMs = 10000,
  timeoutMs = 1800000,
  onProgress,
  poll,
  sleep,
  retryDelays,
  queryTimeoutMs,
  fetchImpl,
} = {}) {
  const id = requireTaskId(taskId)
  const interval = Number(intervalMs)
  if (!Number.isFinite(interval) || interval <= 0) invalid('intervalMs 必须是正数')
  const total = Number(timeoutMs)
  if (!Number.isFinite(total) || total <= 0) invalid('timeoutMs 必须是正数')

  const pollFn = typeof poll === 'function'
    ? poll
    : (args) => getVideoTask({
      ...args,
      ...(retryDelays !== undefined ? { retryDelays } : {}),
      ...(queryTimeoutMs !== undefined ? { timeoutMs: queryTimeoutMs } : {}),
      ...(fetchImpl !== undefined ? { fetchImpl } : {}),
      ...(sleep !== undefined ? { sleep } : {}),
    })

  let lastKey = null
  let waited = 0
  const startedAt = Date.now()
  const elapsed = () => Math.max(Date.now() - startedAt, waited)

  for (;;) {
    if (signal?.aborted) throw cancelled()
    const data = await pollFn({ baseUrl, apiKey, taskId: id, signal })
    if (signal?.aborted) throw cancelled()
    if (!data || typeof data !== 'object' || Array.isArray(data)) {
      throw new ImageError('VIDEO_UNKNOWN_STATUS', `视频任务返回格式异常，请保留任务 ID 稍后继续查询：${id}`, 502)
    }

    const status = typeof data.status === 'string' ? data.status.trim().toLowerCase() : ''
    const progressKey = [
      status,
      data.progress ?? '',
      data.delivery_status ?? '',
      data.error?.code ?? '',
      data.error?.message ?? '',
    ].join('|')
    if (progressKey !== lastKey) {
      lastKey = progressKey
      if (typeof onProgress === 'function') onProgress(data)
    }

    if (status === 'completed') {
      const delivery = data.delivery_status
      const deliveryText = delivery === undefined || delivery === null ? '' : String(delivery).trim().toLowerCase()
      if (!deliveryText || deliveryText === 'ready') return data
      if (deliveryText === 'failed' || deliveryText === 'error') {
        const detail = failureDetail(data)
        throw new ImageError(
          'VIDEO_GENERATION_FAILED',
          `视频已生成但交付失败（任务 ${id}）${detail ? `：${detail}` : ''}`,
          502,
        )
      }
      // Completed status but delivery is not ready yet: keep polling.
    } else if (status === 'failed') {
      const detail = failureDetail(data)
      throw new ImageError('VIDEO_GENERATION_FAILED', `视频生成失败（任务 ${id}）${detail ? `：${detail}` : ''}`, 502)
    } else if (!RUNNING_STATUSES.has(status)) {
      throw new ImageError('VIDEO_UNKNOWN_STATUS', `未知的视频任务状态：${status || '空'}（任务 ${id}）`, 502)
    }

    const remaining = total - elapsed()
    if (remaining <= 0) throw waitTimeoutError(id)
    const wait = Math.min(interval, remaining)
    await sleepWithSignal(sleep, wait, signal)
    waited += wait
    if (signal?.aborted) throw cancelled()
    if (elapsed() >= total) throw waitTimeoutError(id)
  }
}

async function cleanupPart(partPath) {
  try {
    await rm(partPath, { force: true })
  } catch {
    // Best effort cleanup of the temporary .part file.
  }
}

async function downloadAttempt({ fetchFn, url, apiKey, partPath, signal, timeoutMs, maxBytes }) {
  const guard = networkSignal(signal, timeoutMs)
  let partOpen = false
  try {
    let response
    try {
      response = await fetchFn(url, {
        method: 'GET',
        headers: {
          Authorization: `Bearer ${apiKey}`,
          Accept: 'video/*, application/octet-stream',
          'User-Agent': USER_AGENT,
        },
        signal: guard.signal,
        redirect: 'manual',
      })
    } catch (error) {
      if (signal?.aborted) throw cancelled()
      return { kind: 'network', timedOut: guard.timedOut(), reason: redact(errorMessage(error), apiKey) }
    }
    if (response.status >= 300 && response.status < 400) {
      discardBody(response)
      throw redirectError('下载视频内容')
    }
    if (response.status !== 200) {
      const retryAfterMs = parseRetryAfterMs(response)
      const raw = await readErrorBody(response)
      if (signal?.aborted) throw cancelled()
      const detail = safeDetail(providerMessage(raw), apiKey)
      if (response.status === 409 || response.status === 429 || response.status >= 500) {
        return { kind: 'http', status: response.status, detail, retryAfterMs }
      }
      throw mappedHttpError(response.status, detail, '下载视频内容', {
        httpCode: true,
        notFound: '找不到视频内容或任务',
      })
    }
    const contentType = String(response.headers.get('content-type') || '').split(';')[0].trim().toLowerCase()
    if (!(contentType.startsWith('video/') || contentType === 'application/octet-stream')) {
      discardBody(response)
      throw new ImageError('DOWNLOAD_INVALID_CONTENT', `视频内容的类型不受支持（Content-Type: ${contentType || '未知'}）`, 502)
    }
    let expected = null
    const lengthHeader = response.headers.get('content-length')
    if (lengthHeader !== null && lengthHeader !== '') {
      const parsed = Number(lengthHeader)
      if (Number.isFinite(parsed) && parsed >= 0) expected = Math.floor(parsed)
    }
    if (expected !== null && expected > maxBytes) {
      discardBody(response)
      throw new ImageError('DOWNLOAD_TOO_LARGE', `视频内容超过大小上限（${maxBytes} 字节）`, 502)
    }

    let handle
    try {
      handle = await open(partPath, 'w')
      partOpen = true
    } catch (error) {
      discardBody(response)
      throw new ImageError('DOWNLOAD_FAILED', `无法创建临时文件：${redact(errorMessage(error), apiKey)}`, 502)
    }
    let bytes = 0
    try {
      if (response.body && typeof response.body.getReader === 'function') {
        const reader = response.body.getReader()
        try {
          for (;;) {
            const { done, value } = await reader.read()
            if (done) break
            if (!value || !value.byteLength) continue
            bytes += value.byteLength
            if (bytes > maxBytes) {
              await reader.cancel().catch(() => {})
              throw new ImageError('DOWNLOAD_TOO_LARGE', `视频内容超过大小上限（${maxBytes} 字节）`, 502)
            }
            await handle.write(value)
          }
        } finally {
          try {
            reader.releaseLock?.()
          } catch {
            // Ignore a released reader.
          }
        }
      } else {
        const buffer = Buffer.from(await response.arrayBuffer())
        bytes = buffer.length
        if (bytes > maxBytes) throw new ImageError('DOWNLOAD_TOO_LARGE', `视频内容超过大小上限（${maxBytes} 字节）`, 502)
        if (bytes > 0) await handle.write(buffer)
      }
      await handle.close()
      handle = null
    } catch (error) {
      try {
        await handle?.close()
      } catch {
        // Ignore close failures while handling the original error.
      }
      handle = null
      await cleanupPart(partPath)
      partOpen = false
      if (signal?.aborted) throw cancelled()
      if (error instanceof ImageError) throw error
      return { kind: 'network', timedOut: guard.timedOut(), reason: redact(errorMessage(error), apiKey) }
    }
    if (bytes === 0) {
      await cleanupPart(partPath)
      partOpen = false
      throw new ImageError('DOWNLOAD_EMPTY', '视频内容为空', 502)
    }
    if (expected !== null && bytes !== expected) {
      await cleanupPart(partPath)
      partOpen = false
      throw new ImageError('DOWNLOAD_INCOMPLETE', `视频内容长度不完整（应为 ${expected} 字节，实际 ${bytes} 字节）`, 502)
    }
    return { kind: 'done', bytes }
  } catch (error) {
    if (partOpen) await cleanupPart(partPath)
    throw error
  } finally {
    guard.cleanup()
  }
}

export async function downloadVideoContent({
  baseUrl,
  apiKey,
  taskId,
  destPath,
  signal,
  timeoutMs = 120000,
  maxBytes = DEFAULT_MAX_VIDEO_BYTES,
  retryDelays = DEFAULT_DOWNLOAD_RETRY_DELAYS,
  fetchImpl,
  sleep,
} = {}) {
  const root = videoApiRoot(baseUrl)
  const key = requireApiKey(apiKey)
  const id = requireTaskId(taskId)
  if (typeof destPath !== 'string' || !destPath.trim()) invalid('保存路径不能为空')
  const target = destPath
  if (existsSync(target)) {
    throw new ImageError('FILE_EXISTS', `目标文件已存在，不会覆盖：${target}`, 409)
  }

  const limit = Number.isFinite(maxBytes) && maxBytes > 0 ? Math.floor(maxBytes) : DEFAULT_MAX_VIDEO_BYTES
  const fetchFn = resolveFetch(fetchImpl)
  const delays = normalizeDelays(retryDelays, DEFAULT_DOWNLOAD_RETRY_DELAYS)
  const partPath = `${target}.part`
  const url = `${root}/videos/${encodeURIComponent(id)}/content`

  await mkdir(dirname(target), { recursive: true })
  await cleanupPart(partPath)

  for (let attempt = 0; attempt <= delays.length; attempt++) {
    if (signal?.aborted) {
      await cleanupPart(partPath)
      throw cancelled()
    }
    let outcome
    try {
      outcome = await downloadAttempt({ fetchFn, url, apiKey: key, partPath, signal, timeoutMs, maxBytes: limit })
    } catch (error) {
      await cleanupPart(partPath)
      throw error
    }
    if (outcome.kind === 'done') {
      try {
        if (existsSync(target)) {
          throw new ImageError('FILE_EXISTS', `目标文件已存在，不会覆盖：${target}`, 409)
        }
        await rename(partPath, target)
      } catch (error) {
        await cleanupPart(partPath)
        if (error instanceof ImageError) throw error
        throw new ImageError('DOWNLOAD_FAILED', `保存视频文件失败：${redact(errorMessage(error), key)}`, 502)
      }
      return { path: target, bytes: outcome.bytes }
    }
    if (attempt < delays.length) {
      const wait = Math.max(delays[attempt], outcome.retryAfterMs || 0)
      try {
        await sleepWithSignal(sleep, wait, signal)
      } catch (error) {
        await cleanupPart(partPath)
        throw error
      }
      continue
    }
    await cleanupPart(partPath)
    if (outcome.kind === 'http') {
      throw mappedHttpError(outcome.status, outcome.detail, '下载视频内容', {
        httpCode: true,
        notFound: '找不到视频内容或任务',
      })
    }
    if (outcome.timedOut) throw new ImageError('DOWNLOAD_TIMEOUT', '下载视频内容超时，请稍后重试', 504)
    throw new ImageError('DOWNLOAD_FAILED', `下载视频内容失败${outcome.reason ? `：${outcome.reason}` : ''}`, 502)
  }
  throw new ImageError('DOWNLOAD_FAILED', '下载视频内容失败', 502)
}

async function collectBytes(response, maxBytes) {
  if (response.body && typeof response.body.getReader === 'function') {
    const reader = response.body.getReader()
    const chunks = []
    let total = 0
    try {
      for (;;) {
        const { done, value } = await reader.read()
        if (done) break
        if (!value || !value.byteLength) continue
        total += value.byteLength
        if (total > maxBytes) {
          await reader.cancel().catch(() => {})
          throw new ImageError('DOWNLOAD_TOO_LARGE', '语音合成返回内容超过大小上限', 502)
        }
        chunks.push(Buffer.from(value))
      }
    } finally {
      try {
        reader.releaseLock?.()
      } catch {
        // Ignore a released reader.
      }
    }
    return Buffer.concat(chunks, total)
  }
  const buffer = Buffer.from(await response.arrayBuffer())
  if (buffer.length > maxBytes) throw new ImageError('DOWNLOAD_TOO_LARGE', '语音合成返回内容超过大小上限', 502)
  return buffer
}

export async function synthesizeSpeech({
  baseUrl,
  apiKey,
  model = 'tts-1',
  voice = 'alloy',
  input,
  instructions,
  speed,
  signal,
  timeoutMs = 120000,
  fetchImpl,
} = {}) {
  const root = videoApiRoot(baseUrl)
  const key = requireApiKey(apiKey)
  if (typeof input !== 'string' || !input.trim()) invalid('input 必填，且必须是非空字符串')
  const speechModel = model === undefined || model === null || model === '' ? 'tts-1' : String(model).trim()
  if (!speechModel) invalid('model 不能为空')
  const speechVoice = voice === undefined || voice === null || voice === '' ? 'alloy' : String(voice).trim()
  if (!speechVoice) invalid('voice 不能为空')
  const speechInstructions = typeof instructions === 'string' ? instructions.trim() : ''
  if (speechInstructions.length > 1200) invalid('instructions 情绪/语气说明过长（最多 1200 字）')
  let speechSpeed
  if (speed !== undefined && speed !== null && speed !== '') {
    speechSpeed = Number(speed)
    if (!Number.isFinite(speechSpeed) || speechSpeed < 0.25 || speechSpeed > 4) {
      invalid('speed 语速必须是 0.25–4 之间的数字')
    }
    speechSpeed = Math.round(speechSpeed * 100) / 100
  }

  const url = `${root}/audio/speech`
  const payload = { model: speechModel, voice: speechVoice, input, response_format: 'mp3' }
  if (speechSpeed !== undefined) payload.speed = speechSpeed
  if (speechInstructions) payload.instructions = speechInstructions
  const body = JSON.stringify(payload)
  const fetchFn = resolveFetch(fetchImpl)
  const guard = networkSignal(signal, timeoutMs)
  try {
    let response
    try {
      response = await fetchFn(url, {
        method: 'POST',
        headers: apiHeaders(key, true),
        body,
        signal: guard.signal,
        redirect: 'manual',
      })
    } catch (error) {
      if (signal?.aborted) throw cancelled()
      if (guard.timedOut()) throw new ImageError('PROVIDER_TIMEOUT', '语音合成超时，请稍后重试', 504)
      throw new ImageError('PROVIDER_NETWORK', `语音合成无法连接：${redact(errorMessage(error), key)}`, 502)
    }
    if (response.status >= 300 && response.status < 400) {
      discardBody(response)
      throw redirectError('语音合成')
    }
    if (!response.ok) {
      const raw = await readErrorBody(response)
      const detail = safeDetail(providerMessage(raw), key)
      const error = mappedHttpError(response.status, detail, '语音合成', { notFound: '找不到语音合成接口' })
      if (speechInstructions && response.status === 400) {
        error.message += '；当前 TTS 模型可能不支持情绪/语气说明 instructions，请改用支持 instructions 的模型（如 gpt-4o-mini-tts），或移除 instructions 后重试'
      }
      throw error
    }
    const contentType = String(response.headers.get('content-type') || '').toLowerCase()
    if (contentType.includes('json')) {
      const raw = await readErrorBody(response)
      const detail = safeDetail(providerMessage(raw), key) || safeDetail(raw, key)
      throw new ImageError('PROVIDER_ERROR', `语音合成失败：${detail || '服务返回了 JSON 而不是音频'}`, 502)
    }
    let buffer
    try {
      buffer = await collectBytes(response, MAX_SPEECH_BYTES)
    } catch (error) {
      if (signal?.aborted) throw cancelled()
      if (error instanceof ImageError) throw error
      if (guard.timedOut()) throw new ImageError('PROVIDER_TIMEOUT', '语音合成超时，请稍后重试', 504)
      throw new ImageError('PROVIDER_RESPONSE', `语音合成响应读取失败：${redact(errorMessage(error), key)}`, 502)
    }
    if (!buffer.length) throw new ImageError('PROVIDER_EMPTY', '语音合成返回了空内容', 502)
    return buffer
  } finally {
    guard.cleanup()
  }
}
