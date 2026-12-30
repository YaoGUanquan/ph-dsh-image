import { promises as fs } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { readJson, writeJsonAtomic } from './storage.js'
import {
  baseOrigin,
  fail,
  ImageError,
  isLoopbackUrl,
  normalizeBaseUrl,
  normalizeDirectory,
} from './util.js'

export const CREDENTIAL_KEY = 'ph-dsh-image/new-api'
export const VIDEO_CREDENTIAL_KEY = 'ph-dsh-image/new-api-video'
export const DEFAULT_SIZES = ['auto', '1024x1024', '1536x1024', '1024x1536']
export const DEFAULT_QUALITIES = ['auto', 'low', 'medium', 'high']
export const DEFAULT_VIDEO_ASPECTS = ['21:9', '16:9', '4:3', '1:1', '3:4', '9:16']
export const DEFAULT_VIDEO_RESOLUTIONS = ['720p', '1080p', 'auto']

export function defaultSettings() {
  return {
    schemaVersion: 1,
    baseUrl: '',
    generateModel: 'gpt-image-1',
    editModel: 'gpt-image-1',
    outputDir: join(homedir(), 'Pictures', 'ph-dsh-image'),
    defaultSize: 'auto',
    defaultQuality: 'auto',
    defaultCount: 1,
    videoBaseUrl: '',
    videoModel: 'muse-video-2.0',
    videoOutputDir: join(homedir(), 'Videos', 'ph-dsh-image'),
    videoDefaultDuration: 6,
    videoDefaultAspect: '16:9',
    videoDefaultResolution: '1080p',
    videoPricePerSecond: 0.15,
    ttsModel: 'tts-1',
    ttsVoice: 'alloy',
    ffmpegPath: '',
    ffprobePath: '',
  }
}

export async function loadSettings(path) {
  const raw = await readJson(path, null)
  if (!raw || typeof raw !== 'object') return defaultSettings()
  const defaults = defaultSettings()
  return {
    ...defaults,
    baseUrl: typeof raw.baseUrl === 'string' ? raw.baseUrl : defaults.baseUrl,
    generateModel: typeof raw.generateModel === 'string' && raw.generateModel.trim() ? raw.generateModel.trim() : defaults.generateModel,
    editModel: typeof raw.editModel === 'string' && raw.editModel.trim() ? raw.editModel.trim() : defaults.editModel,
    outputDir: typeof raw.outputDir === 'string' && raw.outputDir.trim() ? raw.outputDir : defaults.outputDir,
    defaultSize: DEFAULT_SIZES.includes(raw.defaultSize) ? raw.defaultSize : defaults.defaultSize,
    defaultQuality: DEFAULT_QUALITIES.includes(raw.defaultQuality) ? raw.defaultQuality : defaults.defaultQuality,
    defaultCount: clampCount(raw.defaultCount),
    videoBaseUrl: typeof raw.videoBaseUrl === 'string' ? raw.videoBaseUrl : '',
    videoModel: typeof raw.videoModel === 'string' && raw.videoModel.trim() ? raw.videoModel.trim() : defaults.videoModel,
    videoOutputDir: typeof raw.videoOutputDir === 'string' && raw.videoOutputDir.trim() ? raw.videoOutputDir : defaults.videoOutputDir,
    videoDefaultDuration: clampVideoDuration(raw.videoDefaultDuration, defaults.videoDefaultDuration),
    videoDefaultAspect: DEFAULT_VIDEO_ASPECTS.includes(raw.videoDefaultAspect) ? raw.videoDefaultAspect : defaults.videoDefaultAspect,
    videoDefaultResolution: DEFAULT_VIDEO_RESOLUTIONS.includes(raw.videoDefaultResolution) ? raw.videoDefaultResolution : defaults.videoDefaultResolution,
    videoPricePerSecond: clampPrice(raw.videoPricePerSecond, defaults.videoPricePerSecond),
    ttsModel: typeof raw.ttsModel === 'string' && raw.ttsModel.trim() ? raw.ttsModel.trim() : defaults.ttsModel,
    ttsVoice: typeof raw.ttsVoice === 'string' && raw.ttsVoice.trim() ? raw.ttsVoice.trim() : defaults.ttsVoice,
    ffmpegPath: typeof raw.ffmpegPath === 'string' ? raw.ffmpegPath.trim() : '',
    ffprobePath: typeof raw.ffprobePath === 'string' ? raw.ffprobePath.trim() : '',
  }
}

export async function saveSettings(path, value) {
  const baseUrl = String(value.baseUrl ?? '').trim() ? normalizeBaseUrl(value.baseUrl) : ''
  const generateModel = String(value.generateModel ?? '').trim()
  const editModel = String(value.editModel ?? '').trim() || generateModel
  if (!generateModel) fail('INVALID_SETTINGS', '请填写生成模型名称')
  if (generateModel.length > 200 || editModel.length > 200) fail('INVALID_SETTINGS', '模型名称过长')
  const outputDir = normalizeDirectory(value.outputDir)
  if (!outputDir) fail('INVALID_SETTINGS', '请填写输出文件夹')
  const videoBase = String(value.videoBaseUrl ?? '').trim()
  const videoBaseUrl = videoBase ? normalizeBaseUrl(videoBase) : ''
  const videoModel = String(value.videoModel ?? 'muse-video-2.0').trim() || 'muse-video-2.0'
  if (videoModel.length > 200) fail('INVALID_SETTINGS', '视频模型名称过长')
  const videoOutputDir = normalizeDirectory(value.videoOutputDir ?? join(homedir(), 'Videos', 'ph-dsh-image'))
  if (!videoOutputDir) fail('INVALID_SETTINGS', '请填写视频输出文件夹')
  const ttsModel = String(value.ttsModel ?? 'tts-1').trim() || 'tts-1'
  const ttsVoice = String(value.ttsVoice ?? 'alloy').trim() || 'alloy'
  if (ttsModel.length > 200 || ttsVoice.length > 80) fail('INVALID_SETTINGS', '配音模型或音色名称过长')
  const settings = {
    schemaVersion: 1,
    baseUrl,
    generateModel,
    editModel,
    outputDir,
    defaultSize: DEFAULT_SIZES.includes(value.defaultSize) ? value.defaultSize : 'auto',
    defaultQuality: DEFAULT_QUALITIES.includes(value.defaultQuality) ? value.defaultQuality : 'auto',
    defaultCount: clampCount(value.defaultCount),
    videoBaseUrl,
    videoModel,
    videoOutputDir,
    videoDefaultDuration: clampVideoDuration(value.videoDefaultDuration, 6),
    videoDefaultAspect: DEFAULT_VIDEO_ASPECTS.includes(value.videoDefaultAspect) ? value.videoDefaultAspect : '16:9',
    videoDefaultResolution: DEFAULT_VIDEO_RESOLUTIONS.includes(value.videoDefaultResolution) ? value.videoDefaultResolution : '1080p',
    videoPricePerSecond: clampPrice(value.videoPricePerSecond, 0.15),
    ttsModel,
    ttsVoice,
    ffmpegPath: String(value.ffmpegPath ?? '').trim(),
    ffprobePath: String(value.ffprobePath ?? '').trim(),
  }
  await writeJsonAtomic(path, settings)
  return settings
}

export function settingsSummary(settings, credential, pluginVersion, dshVersion) {
  const origin = baseOrigin(settings.baseUrl)
  const credOrigin = baseOrigin(credential?.origin || '')
  const keyConfigured = Boolean(credential?.apiKey) && Boolean(origin) && origin === credOrigin
  const videoOrigin = baseOrigin(settings.videoBaseUrl || settings.baseUrl)
  const videoCredOrigin = baseOrigin(credential?.videoOrigin || '')
  const ownVideoKey = Boolean(credential?.videoApiKey) && Boolean(videoOrigin) && videoOrigin === videoCredOrigin
  const fallbackVideoKey = !settings.videoBaseUrl && Boolean(credential?.apiKey) && Boolean(videoOrigin) && videoOrigin === credOrigin
  const videoKeyConfigured = ownVideoKey || fallbackVideoKey
  return {
    ...settings,
    videoCredentialFallback: fallbackVideoKey,
    keyConfigured,
    keyOriginMismatch: Boolean(credential?.apiKey) && Boolean(origin) && origin !== credOrigin,
    videoKeyConfigured,
    videoKeyOriginMismatch: Boolean(credential?.videoApiKey) && Boolean(videoOrigin) && videoOrigin !== videoCredOrigin && !videoKeyConfigured,
    videoServiceUrl: settings.videoBaseUrl || settings.baseUrl,
    warnings: settings.baseUrl && !isLoopbackUrl(settings.baseUrl) && settings.baseUrl.startsWith('http:')
      ? ['服务地址使用明文 HTTP；如非本机或可信内网，建议改用 HTTPS。']
      : [],
    pluginVersion,
    dshVersion,
  }
}

export async function readApiKey(ctx, credentialKey) {
  try {
    const record = await ctx.credentials.readRecord(credentialKey)
    if (record && record.kind === 'grant' && record.payload && typeof record.payload === 'object') {
      return {
        apiKey: typeof record.payload.apiKey === 'string' ? record.payload.apiKey : '',
        origin: typeof record.payload.origin === 'string' ? record.payload.origin : '',
      }
    }
    return null
  } catch (error) {
    throw new ImageError('CREDENTIALS_UNAVAILABLE', `无法读取 DSH 凭据：${error instanceof Error ? error.message : String(error)}`, 500)
  }
}

export async function readCredentialBundle(ctx) {
  const image = await readApiKey(ctx, CREDENTIAL_KEY)
  let video = null
  try {
    const record = await ctx.credentials.readRecord(VIDEO_CREDENTIAL_KEY)
    if (record && record.kind === 'grant' && record.payload && typeof record.payload === 'object') {
      video = {
        apiKey: typeof record.payload.apiKey === 'string' ? record.payload.apiKey : '',
        origin: typeof record.payload.origin === 'string' ? record.payload.origin : '',
      }
    }
  } catch (error) {
    throw new ImageError('CREDENTIALS_UNAVAILABLE', `无法读取 DSH 凭据：${error instanceof Error ? error.message : String(error)}`, 500)
  }
  return {
    apiKey: image?.apiKey || '',
    origin: image?.origin || '',
    videoApiKey: video?.apiKey || '',
    videoOrigin: video?.origin || '',
  }
}

export async function writeCredential(ctx, credentialKey, apiKey, origin) {
  return writeApiKey(ctx, credentialKey, apiKey, origin)
}

export async function deleteCredential(ctx, credentialKey) {
  return deleteApiKey(ctx, credentialKey)
}

export async function writeApiKey(ctx, credentialKey, apiKey, origin) {
  try {
    await ctx.credentials.modifyRecord(credentialKey, async () => ({
      kind: 'grant',
      payload: { apiKey, origin },
    }))
  } catch (error) {
    throw new ImageError('CREDENTIALS_UNAVAILABLE', `无法保存 DSH 凭据：${error instanceof Error ? error.message : String(error)}`, 500)
  }
}

export async function deleteApiKey(ctx, credentialKey) {
  try {
    await ctx.credentials.deleteRecord(credentialKey)
  } catch (error) {
    throw new ImageError('CREDENTIALS_UNAVAILABLE', `无法清除 DSH 凭据：${error instanceof Error ? error.message : String(error)}`, 500)
  }
}

export async function validateOutputDirectory(settings) {
  if (!settings.outputDir) fail('INVALID_SETTINGS', '请填写输出文件夹')
  try {
    await fs.mkdir(settings.outputDir, { recursive: true })
    await fs.access(settings.outputDir, 2)
  } catch (error) {
    fail('OUTPUT_DIR_UNWRITABLE', `输出文件夹不可写：${settings.outputDir}（${error instanceof Error ? error.message : String(error)}）`)
  }
}

export async function validateVideoOutputDirectory(settings) {
  const dir = settings.videoOutputDir
  if (!dir) fail('INVALID_SETTINGS', '请填写视频输出文件夹')
  try {
    await fs.mkdir(dir, { recursive: true })
    await fs.access(dir, 2)
  } catch (error) {
    fail('VIDEO_OUTPUT_DIR_UNWRITABLE', `视频输出文件夹不可写：${dir}（${error instanceof Error ? error.message : String(error)}）`)
  }
}

function clampCount(value) {
  const n = Number(value)
  if (!Number.isFinite(n)) return 1
  return Math.min(4, Math.max(1, Math.round(n)))
}

function clampVideoDuration(value, fallback = 6) {
  const n = Number(value)
  if (!Number.isFinite(n)) return fallback
  return Math.min(30, Math.max(4, Math.round(n)))
}

function clampPrice(value, fallback = 0.15) {
  const n = Number(value)
  if (!Number.isFinite(n) || n <= 0) return fallback
  return Math.min(100, Math.round(n * 100000) / 100000)
}
