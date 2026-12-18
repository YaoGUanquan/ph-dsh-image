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
export const DEFAULT_SIZES = ['auto', '1024x1024', '1536x1024', '1024x1536']
export const DEFAULT_QUALITIES = ['auto', 'low', 'medium', 'high']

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
  const settings = {
    schemaVersion: 1,
    baseUrl,
    generateModel,
    editModel,
    outputDir,
    defaultSize: DEFAULT_SIZES.includes(value.defaultSize) ? value.defaultSize : 'auto',
    defaultQuality: DEFAULT_QUALITIES.includes(value.defaultQuality) ? value.defaultQuality : 'auto',
    defaultCount: clampCount(value.defaultCount),
  }
  await writeJsonAtomic(path, settings)
  return settings
}

export function settingsSummary(settings, credential, pluginVersion, dshVersion) {
  const origin = baseOrigin(settings.baseUrl)
  const credOrigin = baseOrigin(credential?.origin || '')
  const keyConfigured = Boolean(credential?.apiKey) && Boolean(origin) && origin === credOrigin
  return {
    ...settings,
    keyConfigured,
    keyOriginMismatch: Boolean(credential?.apiKey) && Boolean(origin) && origin !== credOrigin,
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

function clampCount(value) {
  const n = Number(value)
  if (!Number.isFinite(n)) return 1
  return Math.min(4, Math.max(1, Math.round(n)))
}
