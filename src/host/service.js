import { promises as fs } from 'node:fs'
import { existsSync } from 'node:fs'
import { join } from 'node:path'
import {
  CREDENTIAL_KEY,
  DEFAULT_VIDEO_ASPECTS,
  DEFAULT_VIDEO_RESOLUTIONS,
  DEFAULT_QUALITIES,
  DEFAULT_SIZES,
  VIDEO_CREDENTIAL_KEY,
  deleteCredential,
  deleteApiKey,
  loadSettings,
  readCredentialBundle,
  readApiKey,
  saveSettings,
  settingsSummary,
  validateVideoOutputDirectory,
  validateOutputDirectory,
  writeCredential,
  writeApiKey,
} from './settings.js'
import {
  BoardStore,
  ensureDirs,
  normalizeBoard,
  pluginPaths,
  readJson,
  SerialWriter,
  writeJsonAtomic,
} from './storage.js'
import {
  baseOrigin,
  clipText,
  decodeBase64,
  fail,
  ImageError,
  inspectImage,
  newId,
  normalizeBaseUrl,
  normalizeDirectory,
  outputFilename,
  sha256,
  validateImage,
  validateMask,
} from './util.js'
import {
  downloadProviderImage,
  editImages,
  generateImages,
  listModels,
} from './provider.js'
import { videoApiRoot } from './video-provider.js'

const JOB_HISTORY_LIMIT = 100
const NODE_WIDTH = 340

function publicJob(job) {
  if (!job) return null
  return {
    id: job.id,
    sessionId: job.sessionId,
    type: job.type,
    status: job.status,
    phase: job.phase,
    createdAt: job.createdAt,
    startedAt: job.startedAt,
    finishedAt: job.finishedAt,
    params: job.params,
    result: job.result,
    warnings: job.warnings || [],
    error: job.error || null,
    outcomeUnknown: Boolean(job.outcomeUnknown),
  }
}

function publicAsset(asset) {
  return {
    id: asset.id,
    kind: asset.kind,
    sessionId: asset.sessionId,
    mime: asset.mime,
    width: asset.width,
    height: asset.height,
    bytes: asset.bytes,
    prompt: asset.prompt || '',
    instruction: asset.instruction || '',
    sourceAssetId: asset.sourceAssetId || null,
    source: asset.source || '',
    model: asset.model || '',
    createdAt: asset.createdAt,
    exportedPath: asset.exportedPath || '',
    exportError: asset.exportError || '',
    jobId: asset.jobId || null,
    url: `/ph-image/file/${asset.id}`,
  }
}

export class ImageStudio {
  constructor(ctx, options = {}) {
    this.ctx = ctx
    this.paths = pluginPaths()
    this.pluginVersion = options.pluginVersion || '0.0.0'
    this.dshVersion = options.dshVersion || ''
    this.settings = null
    this.assets = new Map()
    this.jobs = new Map()
    this.active = new Map()
    this.jobPromises = new Map()
    this.boards = new BoardStore(this.paths)
    this.writer = new SerialWriter()
    this.jobsWriter = new SerialWriter()
    this.assetsWriter = new SerialWriter()
    this._jobReconciled = false
  }

  async init() {
    ensureDirs(this.paths)
    this.settings = await loadSettings(this.paths.settings)
    await this.loadAssets()
    await this.loadJobs()
  }

  async loadAssets() {
    const doc = await readJson(this.paths.assets, { schemaVersion: 1, items: [] })
    const items = Array.isArray(doc?.items) ? doc.items : []
    for (const asset of items) {
      if (asset && typeof asset.id === 'string' && this.assetFileExists(asset)) {
        this.assets.set(asset.id, asset)
      }
    }
  }

  assetFileExists(asset) {
    try {
      return existsSync(this.assetPath(asset))
    } catch {
      return false
    }
  }

  assetPath(asset) {
    return join(this.paths.assetsDir, asset.file)
  }

  async saveAssets() {
    const items = Array.from(this.assets.values()).sort((a, b) => a.createdAt.localeCompare(b.createdAt))
    await this.assetsWriter.run(() => writeJsonAtomic(this.paths.assets, { schemaVersion: 1, items }))
  }

  async loadJobs() {
    const doc = await readJson(this.paths.jobs, { schemaVersion: 1, items: [] })
    const items = Array.isArray(doc?.items) ? doc.items : []
    for (const job of items.slice(-JOB_HISTORY_LIMIT)) {
      if (!job || typeof job.id !== 'string') continue
      if (job.status === 'queued' || job.status === 'running') {
        job.status = 'failed'
        job.phase = 'interrupted'
        job.finishedAt = new Date().toISOString()
        job.outcomeUnknown = true
        job.error = { code: 'HOST_INTERRUPTED', message: 'DSH 在任务完成前退出；供应商可能已经处理并计费，结果未知。不会自动重试。' }
      }
      this.jobs.set(job.id, job)
    }
    await this.saveJobs()
    this._jobReconciled = true
  }

  async saveJobs() {
    const items = Array.from(this.jobs.values())
      .sort((a, b) => String(a.createdAt).localeCompare(String(b.createdAt)))
      .slice(-JOB_HISTORY_LIMIT)
    await this.jobsWriter.run(() => writeJsonAtomic(this.paths.jobs, { schemaVersion: 1, items }))
  }

  async credentials() {
    return readApiKey(this.ctx, CREDENTIAL_KEY)
  }

  async settingsView() {
    const credential = await readCredentialBundle(this.ctx)
    return {
      ...settingsSummary(this.settings, credential, this.pluginVersion, this.dshVersion),
      sizes: DEFAULT_SIZES,
      qualities: DEFAULT_QUALITIES,
      videoAspects: DEFAULT_VIDEO_ASPECTS,
      videoResolutions: DEFAULT_VIDEO_RESOLUTIONS,
    }
  }

  async saveSettingsWithSecret(input) {
    const candidateBase = String(input.baseUrl ?? this.settings.baseUrl ?? '').trim()
    const baseUrl = candidateBase ? normalizeBaseUrl(candidateBase) : ''
    const origin = baseOrigin(baseUrl)
    const credential = await readCredentialBundle(this.ctx)
    const newKey = typeof input.apiKey === 'string' ? input.apiKey.trim() : ''
    const clearKey = input.clearKey === true
    const newVideoKey = typeof input.videoApiKey === 'string' ? input.videoApiKey.trim() : ''
    const clearVideoKey = input.clearVideoKey === true
    if (newKey && /[\r\n]/.test(newKey)) fail('INVALID_API_KEY', 'API Key 不能包含换行符')
    if (newKey.length > 8000) fail('INVALID_API_KEY', 'API Key 过长')
    if (newKey && clearKey) fail('INVALID_SETTINGS', '不能同时设置和清除 API Key')
    if (newVideoKey && /[\r\n]/.test(newVideoKey)) fail('INVALID_API_KEY', '视频 API Key 不能包含换行符')
    if (newVideoKey.length > 8000) fail('INVALID_API_KEY', '视频 API Key 过长')
    if (newVideoKey && clearVideoKey) fail('INVALID_SETTINGS', '不能同时设置和清除视频 API Key')
    const storedOrigin = baseOrigin(credential?.origin || '')
    if (!newKey && !clearKey && credential?.apiKey && origin && origin !== storedOrigin) {
      fail('API_KEY_REQUIRED_FOR_NEW_ORIGIN', '服务地址的主机已更改，请重新输入 API Key 后再保存')
    }
    if (newKey && !baseUrl) fail('INVALID_SETTINGS', '填写 API Key 前请先填写服务地址')
    const candidateVideoBase = String(input.videoBaseUrl ?? this.settings.videoBaseUrl ?? '').trim()
    const videoBaseUrl = candidateVideoBase ? normalizeBaseUrl(candidateVideoBase) : ''
    const effectiveVideoOrigin = baseOrigin(videoBaseUrl || baseUrl)
    const storedVideoOrigin = baseOrigin(credential?.videoOrigin || '')
    if (videoBaseUrl && !newVideoKey && !clearVideoKey && credential?.videoApiKey && effectiveVideoOrigin && effectiveVideoOrigin !== storedVideoOrigin) {
      fail('VIDEO_API_KEY_REQUIRED_FOR_NEW_ORIGIN', '视频服务地址的主机已更改，请重新输入视频 API Key 后再保存')
    }
    if (newVideoKey && !effectiveVideoOrigin) fail('INVALID_SETTINGS', '填写视频 API Key 前请先填写视频服务地址或共用服务地址')
    const current = this.settings
    const next = {
      baseUrl,
      generateModel: input.generateModel ?? current.generateModel,
      editModel: input.editModel ?? current.editModel,
      outputDir: input.outputDir ?? current.outputDir,
      defaultSize: input.defaultSize ?? current.defaultSize,
      defaultQuality: input.defaultQuality ?? current.defaultQuality,
      defaultCount: input.defaultCount ?? current.defaultCount,
      videoBaseUrl,
      videoModel: input.videoModel ?? current.videoModel,
      videoOutputDir: input.videoOutputDir ?? current.videoOutputDir,
      videoDefaultDuration: input.videoDefaultDuration ?? current.videoDefaultDuration,
      videoDefaultAspect: input.videoDefaultAspect ?? current.videoDefaultAspect,
      videoDefaultResolution: input.videoDefaultResolution ?? current.videoDefaultResolution,
      videoPricePerSecond: input.videoPricePerSecond ?? current.videoPricePerSecond,
      ttsModel: input.ttsModel ?? current.ttsModel,
      ttsVoice: input.ttsVoice ?? current.ttsVoice,
      ffmpegPath: input.ffmpegPath ?? current.ffmpegPath,
      ffprobePath: input.ffprobePath ?? current.ffprobePath,
    }
    await validateOutputDirectory({ outputDir: normalizeDirectory(next.outputDir) })
    await validateVideoOutputDirectory({ videoOutputDir: normalizeDirectory(next.videoOutputDir) })
    const persisted = await saveSettings(this.paths.settings, next)
    if (clearKey) await deleteApiKey(this.ctx, CREDENTIAL_KEY)
    else if (newKey) await writeApiKey(this.ctx, CREDENTIAL_KEY, newKey, origin)
    if (clearVideoKey) await deleteCredential(this.ctx, VIDEO_CREDENTIAL_KEY)
    else if (newVideoKey) await writeCredential(this.ctx, VIDEO_CREDENTIAL_KEY, newVideoKey, effectiveVideoOrigin)
    this.settings = persisted
    return this.settingsView()
  }

  async clearApiKey() {
    await deleteApiKey(this.ctx, CREDENTIAL_KEY)
    return this.settingsView()
  }

  async clearVideoApiKey() {
    await deleteCredential(this.ctx, VIDEO_CREDENTIAL_KEY)
    return this.settingsView()
  }

  async resolveApiKeyFor(baseUrl, explicitKey) {
    if (!baseUrl) fail('NOT_CONFIGURED', '尚未配置 new-api 服务地址，请先在设置中填写')
    const key = String(explicitKey ?? '').trim()
    if (key) return key
    const credential = await this.credentials()
    if (!credential?.apiKey) {
      fail('API_KEY_MISSING', '尚未配置 API Key，请在设置中填写')
    }
    if (baseOrigin(credential.origin) !== baseOrigin(baseUrl)) {
      fail('API_KEY_REQUIRED_FOR_NEW_ORIGIN', '服务地址的主机与保存密钥时不同，请重新输入该服务的 API Key')
    }
    return credential.apiKey
  }

  async testConnection(input = {}) {
    const baseUrl = String(input.baseUrl ?? this.settings.baseUrl ?? '').trim()
      ? normalizeBaseUrl(input.baseUrl ?? this.settings.baseUrl)
      : ''
    if (!baseUrl) fail('NOT_CONFIGURED', '请先填写 new-api 服务地址')
    const apiKey = await this.resolveApiKeyFor(baseUrl, input.apiKey)
    const models = await listModels({ baseUrl, apiKey })
    return {
      ok: true,
      models,
      message: models.length
        ? `连接成功，读取到 ${models.length} 个模型。模型存在不代表它支持图片编辑，编辑能力会在实际修改时由上游确认。`
        : '连接成功，但服务没有返回模型列表；请手动填写模型名称。',
      warning: baseUrl.startsWith('http:') && !/\/\/(localhost|127\.0\.0\.1|\[::1\])(:|\/|$)/i.test(baseUrl)
        ? '服务地址使用明文 HTTP；如非本机或可信内网，建议改用 HTTPS。'
        : '',
    }
  }

  async listModels() {
    const baseUrl = this.settings.baseUrl
    const apiKey = await this.resolveApiKeyFor(baseUrl)
    return listModels({ baseUrl, apiKey })
  }

  async resolveVideoRuntime() {
    if (!this.settings.videoBaseUrl && !this.settings.baseUrl) {
      fail('NOT_CONFIGURED', '尚未配置 new-api 服务地址，请先在设置中填写')
    }
    const baseUrl = this.settings.videoBaseUrl || this.settings.baseUrl
    const credential = await readCredentialBundle(this.ctx)
    const origin = baseOrigin(baseUrl)
    let apiKey = ''
    if (credential.videoApiKey && baseOrigin(credential.videoOrigin) === origin) apiKey = credential.videoApiKey
    else if (credential.apiKey && baseOrigin(credential.origin) === origin) apiKey = credential.apiKey
    if (!apiKey) {
      fail('VIDEO_API_KEY_MISSING', '尚未配置可用的视频 API Key。请在设置中填写视频 API Key，或让视频服务与图片服务共用同一地址和密钥')
    }
    await validateVideoOutputDirectory(this.settings)
    return {
      baseUrl,
      apiKey,
      model: this.settings.videoModel || 'muse-video-2.0',
      outputDir: this.settings.videoOutputDir,
      pricePerSecond: this.settings.videoPricePerSecond || 0.15,
      ttsModel: this.settings.ttsModel || 'tts-1',
      ttsVoice: this.settings.ttsVoice || 'alloy',
    }
  }

  async testVideoConnection(input = {}) {
    const candidate = String(input.videoBaseUrl ?? this.settings.videoBaseUrl ?? this.settings.baseUrl ?? '').trim()
    if (!candidate) fail('NOT_CONFIGURED', '请先填写视频服务地址')
    const baseUrl = normalizeBaseUrl(candidate)
    const explicitVideoKey = typeof input.videoApiKey === 'string' ? input.videoApiKey.trim() : ''
    let apiKey = explicitVideoKey
    if (!apiKey) {
      const credential = await readCredentialBundle(this.ctx)
      const origin = baseOrigin(baseUrl)
      if (credential.videoApiKey && baseOrigin(credential.videoOrigin) === origin) apiKey = credential.videoApiKey
      else if (credential.apiKey && baseOrigin(credential.origin) === origin) apiKey = credential.apiKey
    }
    if (!apiKey) fail('VIDEO_API_KEY_MISSING', '尚未配置可用的视频 API Key')
    const models = await listModels({ baseUrl: videoApiRoot(baseUrl), apiKey })
    return {
      ok: true,
      models,
      message: models.length
        ? `连接成功，读取到 ${models.length} 个模型。视频生成固定使用 /videos 异步接口；模型存在不代表该分组已开通视频权限。`
        : '连接成功，但服务没有返回模型列表；请手动填写视频模型名称。',
      warning: baseUrl.startsWith('http:') && !/\/\/(localhost|127\.0\.0\.1|\[::1\])(:|\/|$)/i.test(baseUrl)
        ? '服务地址使用明文 HTTP；如非本机或可信内网，建议改用 HTTPS。'
        : '',
    }
  }

  async requireReady() {
    if (!this.settings.baseUrl) fail('NOT_CONFIGURED', '尚未配置 new-api 服务地址，请先在设置中填写')
    await this.credentialsForCurrent()
    await validateOutputDirectory(this.settings)
  }

  async credentialsForCurrent() {
    if (!this.settings.baseUrl) fail('NOT_CONFIGURED', '尚未配置 new-api 服务地址，请先在设置中填写')
    const credential = await this.credentials()
    if (!credential?.apiKey) fail('API_KEY_MISSING', '尚未配置 API Key，请在设置中填写')
    if (baseOrigin(credential.origin) !== baseOrigin(this.settings.baseUrl)) {
      fail('API_KEY_REQUIRED_FOR_NEW_ORIGIN', '服务地址的主机与保存密钥时不同，请在设置中重新输入该服务的 API Key')
    }
    return credential.apiKey
  }

  sessionActiveCount(sessionId) {
    let count = 0
    for (const active of this.active.values()) {
      if (active.sessionId === sessionId) count++
    }
    return count
  }

  findRecentByRequest(sessionId, requestId) {
    if (!requestId) return null
    for (const job of this.jobs.values()) {
      if (job.sessionId === sessionId && job.requestId === requestId) return job
    }
    return null
  }

  async startGeneration(input, options = {}) {
    const sessionId = String(input.sessionId ?? '').trim()
    if (!sessionId) fail('INVALID_REQUEST', '缺少会话 ID')
    const prompt = clipText(input.prompt, 8000).trim()
    if (!prompt) fail('INVALID_REQUEST', '请填写图片描述')
    const n = clampCount(input.n ?? this.settings.defaultCount)
    const size = DEFAULT_SIZES.includes(input.size) ? input.size : this.settings.defaultSize
    const quality = DEFAULT_QUALITIES.includes(input.quality) ? input.quality : this.settings.defaultQuality
    const requestId = typeof input.requestId === 'string' ? input.requestId.slice(0, 200) : ''
    const existing = this.findRecentByRequest(sessionId, requestId)
    if (existing) return publicJob(existing)
    if (this.sessionActiveCount(sessionId) >= 2 && input.batch !== true) fail('BUSY', '当前会话已有两个任务在进行，请等待完成或取消其中一个', 429)
    const runtime = await this.captureRuntimeProfile('generate')
    const job = this.createJob({
      sessionId,
      type: 'generate',
      requestId,
      params: { prompt, n, size, quality, model: runtime.model },
    })
    this.startRun(job, options.signal, async ({ signal }) => {
      const images = await generateImages({
        baseUrl: runtime.baseUrl,
        apiKey: runtime.apiKey,
        model: runtime.model,
        prompt,
        n,
        size,
        quality,
        signal,
      })
      return { images, prompt, instruction: '', kind: 'generated', sourceAssetId: null, model: runtime.model, params: { n, size, quality }, outputDir: runtime.outputDir }
    })
    return publicJob(job)
  }

  async startEdit(input, options = {}) {
    const sessionId = String(input.sessionId ?? '').trim()
    if (!sessionId) fail('INVALID_REQUEST', '缺少会话 ID')
    const instruction = clipText(input.instruction, 8000).trim()
    if (!instruction) fail('INVALID_REQUEST', '请填写修改要求')
    const source = this.requireSessionAsset(input.assetId, sessionId)
    const useAnnotations = input.useAnnotations === true
    const n = clampCount(input.n ?? 1)
    const size = DEFAULT_SIZES.includes(input.size) ? input.size : this.settings.defaultSize
    const quality = DEFAULT_QUALITIES.includes(input.quality) ? input.quality : this.settings.defaultQuality
    const requestId = typeof input.requestId === 'string' ? input.requestId.slice(0, 200) : ''
    const existing = this.findRecentByRequest(sessionId, requestId)
    if (existing) return publicJob(existing)
    if (this.sessionActiveCount(sessionId) >= 2 && input.batch !== true) fail('BUSY', '当前会话已有两个任务在进行，请等待完成或取消其中一个', 429)
    const runtime = await this.captureRuntimeProfile('edit')
    const annotation = useAnnotations ? await this.resolveAnnotations(sessionId, source) : null
    const prompt = annotation ? composeAnnotationPrompt(instruction, annotation.items, source) : instruction
    const job = this.createJob({
      sessionId,
      type: 'edit',
      requestId,
      params: {
        prompt,
        instruction,
        assetId: source.id,
        useAnnotations,
        n,
        size,
        quality,
        model: runtime.model,
      },
    })
    this.startRun(job, options.signal, async ({ signal }) => {
      const bytes = await fs.readFile(this.assetPath(source))
      const info = validateImage(bytes)
      const mask = annotation?.mask
      const images = await editImages({
        baseUrl: runtime.baseUrl,
        apiKey: runtime.apiKey,
        model: runtime.model,
        prompt,
        source: { buffer: bytes, mime: info.mime, ext: info.ext },
        mask: mask ? { buffer: mask.buffer } : null,
        n,
        size,
        quality,
        signal,
      })
      return {
        images,
        prompt,
        instruction,
        kind: 'edited',
        sourceAssetId: source.id,
        model: runtime.model,
        params: { n, size, quality, useAnnotations, annotationCount: annotation?.items.length || 0 },
        outputDir: runtime.outputDir,
      }
    })
    return publicJob(job)
  }

  createJob({ sessionId, type, requestId, params }) {
    const job = {
      id: newId('job-'),
      sessionId,
      type,
      requestId,
      params,
      status: 'queued',
      phase: 'queued',
      createdAt: new Date().toISOString(),
      startedAt: null,
      finishedAt: null,
      result: { assetIds: [] },
      warnings: [],
      error: null,
      outcomeUnknown: false,
    }
    this.jobs.set(job.id, job)
    if (this.jobs.size > JOB_HISTORY_LIMIT) {
      const sorted = Array.from(this.jobs.values()).sort((a, b) => String(a.createdAt).localeCompare(String(b.createdAt)))
      for (const old of sorted.slice(0, sorted.length - JOB_HISTORY_LIMIT)) {
        if (!this.active.has(old.id)) this.jobs.delete(old.id)
      }
    }
    return job
  }

  async captureRuntimeProfile(kind) {
    if (!this.settings.baseUrl) fail('NOT_CONFIGURED', '尚未配置 new-api 服务地址，请先在设置中填写')
    const apiKey = await this.credentialsForCurrent()
    await validateOutputDirectory(this.settings)
    return {
      baseUrl: this.settings.baseUrl,
      apiKey,
      model: kind === 'edit' ? this.settings.editModel : this.settings.generateModel,
      outputDir: this.settings.outputDir,
    }
  }

  startRun(job, externalSignal, work) {
    const controller = new AbortController()
    const active = { sessionId: job.sessionId, controller, jobId: job.id }
    this.active.set(job.id, active)
    const onAbort = () => controller.abort(externalSignal.reason)
    if (externalSignal) {
      if (externalSignal.aborted) onAbort()
      else externalSignal.addEventListener('abort', onAbort, { once: true })
    }
    const run = (async () => {
      job.status = 'running'
      job.phase = 'requesting'
      job.startedAt = new Date().toISOString()
      await this.saveJobs()
      try {
        const result = await work({ signal: controller.signal })
        const ids = []
        const warnings = []
        for (const item of result.images) {
          if (controller.signal.aborted) throw new ImageError('CANCELLED', '请求已取消', 499)
          try {
            let buffer
            if (item.kind === 'b64') {
              buffer = decodeBase64(item.data)
            } else {
              buffer = await downloadProviderImage(item.url, { signal: controller.signal })
            }
            const asset = await this.storeOutputImage({
              buffer,
              kind: result.kind,
              sessionId: job.sessionId,
              prompt: result.prompt,
              instruction: result.instruction,
              sourceAssetId: result.sourceAssetId,
              model: result.model,
              params: result.params,
              jobId: job.id,
              revisedPrompt: item.revisedPrompt,
              outputDir: result.outputDir,
            })
            ids.push(asset.id)
            if (asset.exportError) warnings.push(asset.exportError)
          } catch (error) {
            if (error instanceof ImageError && (error.code === 'CANCELLED' || controller.signal.aborted)) throw error
            warnings.push(error instanceof Error ? error.message : String(error))
          }
        }
        if (!ids.length) {
          throw new ImageError('IMAGE_SAVE_FAILED', warnings.join('；') || '图片返回后无法保存')
        }
        job.result.assetIds = ids
        job.warnings = warnings
        job.status = 'succeeded'
        job.phase = 'done'
        job.finishedAt = new Date().toISOString()
      } catch (error) {
        const cancelled = controller.signal.aborted || (error instanceof ImageError && error.code === 'CANCELLED')
        job.status = cancelled ? 'cancelled' : 'failed'
        job.phase = 'done'
        job.finishedAt = new Date().toISOString()
        job.error = {
          code: error instanceof ImageError ? error.code : 'INTERNAL',
          message: error instanceof Error ? error.message : String(error),
        }
        job.outcomeUnknown = !cancelled && [
          'PROVIDER_TIMEOUT',
          'PROVIDER_NETWORK',
          'PROVIDER_RESPONSE',
          'IMAGE_SAVE_FAILED',
          'DOWNLOAD_FAILED',
          'DOWNLOAD_TIMEOUT',
          'DOWNLOAD_TOO_LARGE',
        ].includes(job.error.code)
        if (cancelled) job.outcomeUnknown = true
      } finally {
        externalSignal?.removeEventListener('abort', onAbort)
        this.active.delete(job.id)
        await this.saveJobs()
      }
      return publicJob(job)
    })()
    this.jobPromises.set(job.id, run)
    run.finally(() => {
      setTimeout(() => this.jobPromises.delete(job.id), 30000).unref?.()
    })
    this.saveJobs().catch(() => {})
    return run
  }

  async waitForJob(jobId, signal) {
    const running = this.jobPromises.get(jobId)
    if (running) {
      if (!signal) return running
      return await new Promise((resolve, reject) => {
        let settled = false
        const onAbort = () => {
          if (settled) return
          settled = true
          this.cancelJob(jobId).catch(() => {})
          reject(new ImageError('CANCELLED', '请求已取消', 499))
        }
        if (signal.aborted) {
          onAbort()
          return
        }
        signal.addEventListener('abort', onAbort, { once: true })
        running.then(job => {
          if (settled) return
          settled = true
          signal.removeEventListener('abort', onAbort)
          resolve(job)
        }, error => {
          if (settled) return
          settled = true
          signal.removeEventListener('abort', onAbort)
          reject(error)
        })
      })
    }
    const existing = this.jobs.get(jobId)
    if (!existing) fail('JOB_NOT_FOUND', '任务不存在', 404)
    return publicJob(existing)
  }

  async cancelJob(jobId) {
    const active = this.active.get(jobId)
    if (!active) {
      const existing = this.jobs.get(jobId)
      if (!existing) fail('JOB_NOT_FOUND', '任务不存在', 404)
      return publicJob(existing)
    }
    active.controller.abort(new Error('user cancelled'))
    if (this.jobPromises.has(jobId)) {
      await this.jobPromises.get(jobId).catch(() => {})
    } else {
      await new Promise(resolve => setTimeout(resolve, 50))
    }
    return publicJob(this.jobs.get(jobId))
  }

  getJob(jobId) {
    return publicJob(this.jobs.get(jobId))
  }

  listJobs(sessionId) {
    return Array.from(this.jobs.values())
      .filter(job => !sessionId || job.sessionId === sessionId)
      .sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)))
      .slice(0, 20)
      .map(publicJob)
  }

  async storeOutputImage(input) {
    const info = validateImage(input.buffer)
    const id = newId('img-')
    const file = `${id}.${info.ext}`
    await fs.writeFile(join(this.paths.assetsDir, file), input.buffer, { flag: 'wx' })
    const asset = {
      id,
      kind: input.kind,
      sessionId: input.sessionId,
      file,
      mime: info.mime,
      width: info.width,
      height: info.height,
      bytes: input.buffer.length,
      sha256: sha256(input.buffer),
      prompt: input.prompt || '',
      instruction: input.instruction || '',
      sourceAssetId: input.sourceAssetId || null,
      source: input.kind === 'edited' ? 'edit' : 'generation',
      model: input.model || '',
      params: input.params || {},
      revisedPrompt: input.revisedPrompt || '',
      jobId: input.jobId || null,
      createdAt: new Date().toISOString(),
      exportedPath: '',
      exportError: '',
    }
    try {
      asset.exportedPath = await this.exportAsset(asset, input.buffer, input.outputDir)
    } catch (error) {
      asset.exportError = error instanceof Error ? error.message : String(error)
    }
    this.assets.set(asset.id, asset)
    await this.saveAssets()
    await this.addResultToBoard(asset).catch(() => {})
    return asset
  }

  async exportAsset(asset, buffer, dir = this.settings.outputDir) {
    try {
      await fs.mkdir(dir, { recursive: true })
    } catch (error) {
      throw new ImageError('OUTPUT_DIR_UNWRITABLE', `无法创建输出文件夹 ${dir}：${error instanceof Error ? error.message : String(error)}`)
    }
    const ext = asset.mime === 'image/jpeg' ? 'jpg' : asset.mime === 'image/webp' ? 'webp' : 'png'
    const base = outputFilename({ createdAt: asset.createdAt, kind: asset.kind, prompt: asset.prompt || asset.instruction, id: asset.id, ext })
    for (let attempt = 0; attempt < 50; attempt++) {
      const name = attempt === 0 ? base : base.replace(/\.([^.]+)$/, `-${attempt + 1}.$1`)
      const target = join(dir, name)
      try {
        await fs.writeFile(target, buffer, { flag: 'wx' })
        return target
      } catch (error) {
        if (error && error.code === 'EEXIST') continue
        throw new ImageError('OUTPUT_DIR_UNWRITABLE', `无法写入输出文件夹 ${dir}：${error instanceof Error ? error.message : String(error)}`)
      }
    }
    throw new ImageError('OUTPUT_DIR_UNWRITABLE', `输出文件夹中无法生成不重名的文件：${dir}`)
  }

  async addResultToBoard(asset) {
    if (!asset.sessionId) return
    const board = await this.boards.get(asset.sessionId)
    if (board.nodes.some(node => node.assetId === asset.id)) return
    const sourceNode = asset.sourceAssetId ? board.nodes.find(node => node.assetId === asset.sourceAssetId) : null
    let x
    let y
    if (sourceNode) {
      x = sourceNode.x + sourceNode.width + 90
      y = sourceNode.y
    } else {
      const maxX = board.nodes.reduce((max, node) => Math.max(max, node.x + node.width), 0)
      const col = board.nodes.length % 3
      const row = Math.floor(board.nodes.length / 3)
      x = 80 + col * (NODE_WIDTH + 90)
      y = 80 + row * 420
      if (maxX > 0 && board.nodes.length >= 3) {
        x = maxX + 90
        y = 80 + (board.nodes.length % 3) * 300
      }
    }
    board.nodes.push({
      id: newId('node-'),
      assetId: asset.id,
      x,
      y,
      width: NODE_WIDTH,
    })
    if (asset.sourceAssetId) {
      if (!board.nodes.some(node => node.assetId === asset.sourceAssetId)) {
        const info = this.assets.get(asset.sourceAssetId)
        if (info) {
          board.nodes.push({
            id: newId('node-'),
            assetId: info.id,
            x: Math.max(40, x - NODE_WIDTH - 90),
            y,
            width: NODE_WIDTH,
          })
        }
      }
      if (!board.edges.some(edge => edge.from === asset.sourceAssetId && edge.to === asset.id)) {
        board.edges.push({ id: newId('edge-'), from: asset.sourceAssetId, to: asset.id })
      }
    }
    board.selection = asset.id
    board.revision += 1
    board.updatedAt = new Date().toISOString()
    await this.boards.save(board)
  }

  requireSessionAsset(assetId, sessionId) {
    const asset = this.assets.get(String(assetId ?? ''))
    if (!asset) fail('ASSET_NOT_FOUND', '找不到指定的图片', 404)
    if (sessionId && asset.sessionId !== sessionId) fail('ASSET_NOT_IN_SESSION', '该图片不属于当前会话', 403)
    return asset
  }

  listAssets(sessionId) {
    return Array.from(this.assets.values())
      .filter(asset => !sessionId || asset.sessionId === sessionId)
      .sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)))
      .map(publicAsset)
  }

  getAsset(assetId) {
    return this.assets.get(assetId) || null
  }

  async uploadAsset(input) {
    const sessionId = String(input.sessionId ?? '').trim()
    if (!sessionId) fail('INVALID_REQUEST', '缺少会话 ID')
    const buffer = decodeBase64(input.data)
    const info = validateImage(buffer, { maxBytes: 30 * 1024 * 1024 })
    const id = newId('src-')
    const file = `${id}.${info.ext}`
    await fs.writeFile(join(this.paths.assetsDir, file), buffer, { flag: 'wx' })
    const asset = {
      id,
      kind: 'upload',
      sessionId,
      file,
      mime: info.mime,
      width: info.width,
      height: info.height,
      bytes: buffer.length,
      sha256: sha256(buffer),
      prompt: '',
      instruction: '',
      sourceAssetId: null,
      source: 'upload',
      model: '',
      params: {},
      revisedPrompt: '',
      jobId: null,
      createdAt: new Date().toISOString(),
      exportedPath: '',
      exportError: '',
    }
    this.assets.set(id, asset)
    await this.saveAssets()
    return publicAsset(asset)
  }

  /** Store an image as a reusable internal reference asset without exporting or adding it to the canvas board. */
  async importReferenceImage(input) {
    const sessionId = String(input.sessionId ?? '').trim()
    if (!sessionId) fail('INVALID_REQUEST', '缺少会话 ID')
    const buffer = Buffer.isBuffer(input.buffer) ? input.buffer : decodeBase64(input.data)
    const info = validateImage(buffer, { maxBytes: 30 * 1024 * 1024 })
    const id = newId('ref-')
    const file = `${id}.${info.ext}`
    await fs.writeFile(join(this.paths.assetsDir, file), buffer, { flag: 'wx' })
    const asset = {
      id,
      kind: 'upload',
      sessionId,
      file,
      mime: info.mime,
      width: info.width,
      height: info.height,
      bytes: buffer.length,
      sha256: sha256(buffer),
      prompt: '',
      instruction: '',
      sourceAssetId: null,
      source: 'reference',
      model: '',
      params: { reference: true, name: String(input.name || '').slice(0, 200) },
      revisedPrompt: '',
      jobId: null,
      createdAt: new Date().toISOString(),
      exportedPath: '',
      exportError: '',
    }
    this.assets.set(id, asset)
    await this.saveAssets()
    return asset
  }

  async reexportAsset(input) {
    const sessionId = typeof input.sessionId === 'string' ? input.sessionId : ''
    const asset = this.requireSessionAsset(input.assetId, sessionId || undefined)
    const buffer = await fs.readFile(this.assetPath(asset))
    let error = ''
    try {
      asset.exportedPath = await this.exportAsset(asset, buffer)
      asset.exportError = ''
    } catch (exportFailure) {
      error = exportFailure instanceof Error ? exportFailure.message : String(exportFailure)
      asset.exportError = error
    }
    await this.saveAssets()
    if (error) throw new ImageError('OUTPUT_DIR_UNWRITABLE', error)
    return publicAsset(asset)
  }

  async resolveAnnotations(sessionId, source) {
    const board = await this.boards.get(sessionId)
    const entry = board.annotations?.[source.id]
    const items = Array.isArray(entry?.items) ? entry.items : []
    if (!items.length) fail('NO_ANNOTATIONS', '选中图片上没有可用的画布标注；请先标注，或不勾选“使用标注”')
    let mask = null
    const hasShape = items.some(item => item.points?.length >= 2 && (item.type === 'brush' || item.points.length >= 2))
    if (hasShape) {
      if (!entry.maskId) fail('MISSING_MASK', '标注缺少蒙版，请重新保存标注后再试')
      const maskPath = join(this.paths.masksDir, entry.maskId + '.png')
      let buffer
      try {
        buffer = await fs.readFile(maskPath)
      } catch {
        fail('MISSING_MASK', '标注蒙版文件已丢失，请重新保存标注')
      }
      const info = validateMask(buffer, source)
      mask = { buffer, info }
    }
    return { items, mask }
  }

  async getBoard(sessionId) {
    if (!sessionId) fail('INVALID_REQUEST', '缺少会话 ID')
    return this.boards.get(sessionId)
  }

  async saveBoard(input) {
    const sessionId = String(input.sessionId ?? '').trim()
    if (!sessionId) fail('INVALID_REQUEST', '缺少会话 ID')
    const current = await this.boards.get(sessionId)
    const expected = Number(input.expectedRevision)
    if (!Number.isInteger(expected) || expected !== current.revision) {
      return { board: current, conflict: true }
    }
    const proposed = input.board || {}
    for (const node of proposed.nodes || []) {
      if (!this.assets.has(node.assetId) || this.assets.get(node.assetId).sessionId !== sessionId) {
        fail('INVALID_BOARD', '画布引用了不存在或不属于当前会话的图片')
      }
    }
    const nodes = proposed.nodes || []
    const selection = proposed.selection && nodes.some(node => node.assetId === proposed.selection)
      ? proposed.selection
      : null
    const next = normalizeBoard({
      ...current,
      nodes,
      edges: proposed.edges || [],
      selection,
      viewport: proposed.viewport || current.viewport,
      annotations: current.annotations,
    }, sessionId)
    next.revision = current.revision + 1
    next.updatedAt = new Date().toISOString()
    const saved = await this.boards.save(next)
    return { board: saved, conflict: false }
  }

  async setAnnotations(input) {
    const sessionId = String(input.sessionId ?? '').trim()
    const asset = this.requireSessionAsset(input.assetId, sessionId)
    const board = await this.boards.get(sessionId)
    const temp = normalizeBoard({ annotations: { [asset.id]: { items: input.items || [], maskId: null } } }, sessionId)
    const items = temp.annotations[asset.id]?.items || []
    const previous = board.annotations?.[asset.id]
    let maskId = null
    if (items.length) {
      const hasShape = items.some(item => item.points.length >= 2)
      if (hasShape) {
        if (typeof input.maskDataUrl !== 'string' || !input.maskDataUrl) {
          fail('MISSING_MASK', '标注必须同时提交蒙版')
        }
        const buffer = decodeBase64(input.maskDataUrl)
        validateMask(buffer, asset)
        maskId = newId('mask-')
        await fs.writeFile(join(this.paths.masksDir, maskId + '.png'), buffer, { flag: 'wx' })
      }
    }
    if (items.length) {
      board.annotations[asset.id] = { items, maskId, updatedAt: new Date().toISOString() }
    } else {
      delete board.annotations[asset.id]
    }
    board.revision += 1
    board.updatedAt = new Date().toISOString()
    const saved = await this.boards.save(board)
    if (previous?.maskId && previous.maskId !== maskId) {
      fs.rm(join(this.paths.masksDir, previous.maskId + '.png'), { force: true }).catch(() => {})
    }
    return saved
  }

  async latestUserImageCandidates(agent) {
    const session = agent?.session
    if (!session || typeof session.readEvents !== 'function') return []
    let events = []
    try {
      events = await session.readEvents()
    } catch {
      return []
    }
    for (let i = events.length - 1; i >= 0; i--) {
      const event = events[i]
      if (event.type !== 'user/message') continue
      const message = event.data
      if (!message || message.role !== 'user' || message.source?.kind !== 'user') continue
      const images = (message.content || []).filter(block => block && block.type === 'image' && block.attachment)
      if (!images.length) continue
      return images.map((block, index) => ({
        index,
        attachment: block.attachment,
        name: block.attachment.name || `image-${index + 1}`,
        width: block.attachment.width,
        height: block.attachment.height,
      }))
    }
    return []
  }

  async materializeAttachment(candidate, sessionId, signal) {
    let stored
    try {
      stored = await this.ctx.attachments.readImage(candidate.attachment, signal)
    } catch (error) {
      throw new ImageError('ATTACHMENT_READ_FAILED', `无法读取会话中的图片附件：${error instanceof Error ? error.message : String(error)}`)
    }
    const info = validateImage(Buffer.from(stored.data))
    const id = newId('src-')
    const file = `${id}.${info.ext}`
    await fs.writeFile(join(this.paths.assetsDir, file), stored.data, { flag: 'wx' })
    const asset = {
      id,
      kind: 'upload',
      sessionId,
      file,
      mime: info.mime,
      width: info.width,
      height: info.height,
      bytes: stored.data.length,
      sha256: sha256(stored.data),
      prompt: '',
      instruction: '',
      sourceAssetId: null,
      source: 'chat-upload',
      model: '',
      params: {},
      revisedPrompt: '',
      jobId: null,
      createdAt: new Date().toISOString(),
      exportedPath: '',
      exportError: '',
    }
    this.assets.set(id, asset)
    await this.saveAssets()
    return asset
  }

  async resolveToolTarget({ sessionId, target, attachmentIndex, agent, signal }) {
    const selector = String(target ?? '').trim()
    if (!selector) {
      return { ok: false, code: 'NEEDS_TARGET', message: '没有指定要修改哪张图片。请指定图片 ID，或使用 latest-generated、canvas-selected、last-user-upload。' }
    }
    if (selector === 'last-generated' || selector === 'latest-generated') {
      const candidates = Array.from(this.assets.values())
        .filter(asset => asset.sessionId === sessionId && (asset.kind === 'generated' || asset.kind === 'edited'))
        .sort((a, b) => String(a.createdAt).localeCompare(String(b.createdAt)))
      if (!candidates.length) {
        return { ok: false, code: 'NEEDS_TARGET', message: '当前会话还没有生成或修改过的图片。请让用户先发送或生成一张图片。' }
      }
      return { ok: true, asset: candidates[candidates.length - 1] }
    }
    if (selector === 'canvas-selected') {
      const board = await this.boards.get(sessionId)
      if (!board.selection) {
        return { ok: false, code: 'NEEDS_TARGET', message: '图片画布上没有选中的图片。请让用户在画布中选中一张图片。' }
      }
      const asset = this.assets.get(board.selection)
      if (!asset || asset.sessionId !== sessionId) {
        return { ok: false, code: 'NEEDS_TARGET', message: '画布选中的图片已不存在。请让用户重新选择。' }
      }
      return { ok: true, asset }
    }
    if (selector === 'last-user-upload') {
      const candidates = await this.latestUserImageCandidates(agent)
      if (!candidates.length) {
        return { ok: false, code: 'NEEDS_TARGET', message: '当前会话里没有找到用户上传的图片。请让用户重新上传，或提供图片 ID。' }
      }
      if (attachmentIndex !== undefined) {
        const chosen = candidates.find(candidate => candidate.index === Number(attachmentIndex))
        if (!chosen) {
          return { ok: false, code: 'NEEDS_TARGET', message: '指定的图片序号不在最新一条带图消息中。', candidates: candidates.map(publicCandidate) }
        }
        return { ok: true, asset: await this.materializeAttachment(chosen, sessionId, signal) }
      }
      if (candidates.length > 1) {
        return {
          ok: false,
          code: 'AMBIGUOUS_TARGET',
          message: '最新一条带图消息里有不止一张图片。请让用户指定哪一张，或用 attachmentIndex 选择序号。',
          candidates: candidates.map(publicCandidate),
        }
      }
      return { ok: true, asset: await this.materializeAttachment(candidates[0], sessionId, signal) }
    }
    const asset = this.assets.get(selector)
    if (!asset) return { ok: false, code: 'NEEDS_TARGET', message: `找不到图片 ${selector}。请通过 image_assets 查看可用的图片 ID。` }
    if (asset.sessionId !== sessionId) return { ok: false, code: 'NEEDS_TARGET', message: `图片 ${selector} 不属于当前会话，不能在此会话修改。` }
    return { ok: true, asset }
  }

  async dispose() {
    for (const active of this.active.values()) {
      try {
        active.controller.abort(new Error('plugin unloading'))
      } catch {}
    }
    if (this.jobPromises.size) {
      await Promise.race([
        Promise.allSettled(Array.from(this.jobPromises.values())),
        new Promise(resolve => setTimeout(resolve, 1500)),
      ])
    }
    await Promise.allSettled([this.writer.queue, this.jobsWriter.queue, this.assetsWriter.queue])
  }
}

function publicCandidate(candidate) {
  return {
    index: candidate.index,
    name: candidate.name,
    width: candidate.width,
    height: candidate.height,
  }
}

function clampCount(value) {
  const n = Number(value)
  if (!Number.isFinite(n)) return 1
  return Math.min(4, Math.max(1, Math.round(n)))
}

function composeAnnotationPrompt(instruction, items, asset) {
  const lines = [instruction, '', 'The user marked the following regions on the source image. Apply the instruction only to those marked regions and preserve everything else:']
  items.forEach((item, index) => {
    const points = item.points.map(point => ({ x: point.x * asset.width, y: point.y * asset.height }))
    let description = ''
    if (item.type === 'brush') {
      const xs = points.map(point => point.x)
      const ys = points.map(point => point.y)
      const x = Math.min(...xs)
      const y = Math.min(...ys)
      const w = Math.max(...xs) - x
      const h = Math.max(...ys) - y
      description = `Brush stroke around x=${Math.round(x)}, y=${Math.round(y)}, width=${Math.round(w)}, height=${Math.round(h)} px`
    } else {
      const a = points[0]
      const b = points[points.length - 1]
      const x = Math.min(a.x, b.x)
      const y = Math.min(a.y, b.y)
      const w = Math.abs(a.x - b.x)
      const h = Math.abs(a.y - b.y)
      description = `${item.type === 'ellipse' ? 'Ellipse' : 'Rectangle'} region at x=${Math.round(x)}, y=${Math.round(y)}, width=${Math.round(w)}, height=${Math.round(h)} px`
    }
    lines.push(`${index + 1}. ${description}${item.text ? ` — ${item.text}` : ''}`)
  })
  return lines.join('\n')
}
