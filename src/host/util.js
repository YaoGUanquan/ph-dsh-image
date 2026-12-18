import { createHash } from 'node:crypto'
import { existsSync, statSync } from 'node:fs'
import { homedir } from 'node:os'
import { basename, join, resolve } from 'node:path'

export const MAX_IMAGE_BYTES = 40 * 1024 * 1024
export const MAX_MASK_BYTES = 10 * 1024 * 1024
export const MAX_UPLOAD_BYTES = 30 * 1024 * 1024

export class ImageError extends Error {
  constructor(code, message, status = 400) {
    super(message)
    this.name = 'ImageError'
    this.code = code
    this.status = status
  }
}

export function fail(code, message, status = 400) {
  throw new ImageError(code, message, status)
}

export function newId(prefix = '') {
  return prefix + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 10)
}

export function sha256(buffer) {
  return createHash('sha256').update(buffer).digest('hex')
}

export function expandHome(value) {
  const raw = String(value ?? '').trim()
  if (raw === '~') return homedir()
  if (raw.startsWith('~/') || raw.startsWith('~\\')) return join(homedir(), raw.slice(2))
  return raw
}

export function normalizeDirectory(value) {
  const expanded = expandHome(value)
  if (!expanded) return ''
  return resolve(expanded)
}

export function normalizeBaseUrl(value) {
  const raw = String(value ?? '').trim()
  if (!raw) return ''
  let url
  try {
    url = new URL(raw)
  } catch {
    fail('INVALID_BASE_URL', '服务地址不是有效的 URL')
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') {
    fail('INVALID_BASE_URL', '服务地址只支持 http 或 https')
  }
  if (url.username || url.password) {
    fail('INVALID_BASE_URL', '服务地址不能内嵌用户名或密码；密钥请填在 API Key 字段')
  }
  if (url.search || url.hash) {
    fail('INVALID_BASE_URL', '服务地址不能包含查询参数或片段')
  }
  return url.toString().replace(/\/+$/, '')
}

export function endpoint(baseUrl, path) {
  if (!baseUrl) fail('NOT_CONFIGURED', '尚未配置 new-api 服务地址，请先在设置中填写')
  return new URL(baseUrl.replace(/\/+$/, '') + '/' + path.replace(/^\/+/, '')).toString()
}

export function baseOrigin(baseUrl) {
  try {
    return new URL(baseUrl).origin.toLowerCase()
  } catch {
    return ''
  }
}

export function isLoopbackUrl(urlString) {
  try {
    const host = new URL(urlString).hostname.toLowerCase()
    return host === 'localhost' || host === '127.0.0.1' || host === '::1' || host === '[::1]'
  } catch {
    return false
  }
}

export function decodeBase64(data) {
  if (typeof data !== 'string') fail('INVALID_BASE64', '图片数据必须是 base64 字符串')
  const normalized = data.replace(/^data:[^,]*,/, '')
  if (!/^[A-Za-z0-9+/]*={0,2}$/.test(normalized) || normalized.length % 4 !== 0) {
    fail('INVALID_BASE64', '图片数据不是有效的 base64')
  }
  return Buffer.from(normalized, 'base64')
}

/**
 * Identify the image from its contents. SVG and other active formats are
 * deliberately not accepted.
 */
export function inspectImage(buffer) {
  if (!Buffer.isBuffer(buffer) || buffer.length < 12) return null
  if (
    buffer[0] === 0x89 && buffer[1] === 0x50 && buffer[2] === 0x4e && buffer[3] === 0x47
    && buffer[4] === 0x0d && buffer[5] === 0x0a && buffer[6] === 0x1a && buffer[7] === 0x0a
  ) {
    if (buffer.length < 24) return null
    const width = buffer.readUInt32BE(16)
    const height = buffer.readUInt32BE(20)
    if (!width || !height) return null
    return { mime: 'image/png', ext: 'png', width, height }
  }
  if (buffer[0] === 0xff && buffer[1] === 0xd8) {
    let offset = 2
    while (offset + 9 < buffer.length) {
      if (buffer[offset] !== 0xff) {
        offset++
        continue
      }
      let marker = buffer[offset + 1]
      while (marker === 0xff && offset + 2 < buffer.length) {
        offset++
        marker = buffer[offset + 1]
      }
      if (marker === 0xd8 || marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) {
        offset += 2
        continue
      }
      if (marker === 0xd9 || marker === 0xda) break
      if (offset + 4 > buffer.length) break
      const length = buffer.readUInt16BE(offset + 2)
      if (length < 2) break
      if ([0xc0, 0xc1, 0xc2, 0xc3, 0xc5, 0xc6, 0xc7, 0xc9, 0xca, 0xcb, 0xcd, 0xce, 0xcf].includes(marker)) {
        if (offset + 9 > buffer.length) break
        const height = buffer.readUInt16BE(offset + 5)
        const width = buffer.readUInt16BE(offset + 7)
        if (!width || !height) break
        return { mime: 'image/jpeg', ext: 'jpg', width, height }
      }
      offset += 2 + length
    }
    return null
  }
  if (
    buffer.length >= 16 && buffer.toString('ascii', 0, 4) === 'RIFF'
    && buffer.toString('ascii', 8, 12) === 'WEBP'
  ) {
    let offset = 12
    while (offset + 8 <= buffer.length) {
      const fourcc = buffer.toString('ascii', offset, offset + 4)
      const size = buffer.readUInt32LE(offset + 4)
      const data = offset + 8
      if (fourcc === 'VP8X' && data + 10 <= buffer.length) {
        const width = 1 + (buffer[data + 4] | (buffer[data + 5] << 8) | (buffer[data + 6] << 16))
        const height = 1 + (buffer[data + 7] | (buffer[data + 8] << 8) | (buffer[data + 9] << 16))
        if (width && height) return { mime: 'image/webp', ext: 'webp', width, height }
      }
      if (fourcc === 'VP8 ' && data + 10 <= buffer.length) {
        if (buffer[data + 3] === 0x9d && buffer[data + 4] === 0x01 && buffer[data + 5] === 0x2a) {
          const width = buffer.readUInt16LE(data + 6) & 0x3fff
          const height = buffer.readUInt16LE(data + 8) & 0x3fff
          if (width && height) return { mime: 'image/webp', ext: 'webp', width, height }
        }
      }
      if (fourcc === 'VP8L' && data + 5 <= buffer.length && buffer[data] === 0x2f) {
        const bits = buffer.readUInt32LE(data + 1)
        const width = (bits & 0x3fff) + 1
        const height = ((bits >>> 14) & 0x3fff) + 1
        if (width && height) return { mime: 'image/webp', ext: 'webp', width, height }
      }
      offset = data + size + (size & 1)
    }
  }
  return null
}

export function validateImage(buffer, { maxBytes = MAX_IMAGE_BYTES, maxSide = 16384, maxPixels = 64 * 1024 * 1024 } = {}) {
  if (!Buffer.isBuffer(buffer) || buffer.length === 0) fail('INVALID_IMAGE', '图片内容为空')
  if (buffer.length > maxBytes) {
    fail('IMAGE_TOO_LARGE', `图片超过 ${Math.round(maxBytes / 1024 / 1024)} MB 上限`)
  }
  const info = inspectImage(buffer)
  if (!info) fail('UNSUPPORTED_IMAGE', '只支持真实的 PNG、JPEG 或 WebP 图片')
  if (info.width > maxSide || info.height > maxSide || info.width * info.height > maxPixels) {
    fail('IMAGE_DIMENSIONS', `图片尺寸过大（${info.width} × ${info.height}）`)
  }
  return info
}

export function validateMask(buffer, source) {
  const info = validateImage(buffer, { maxBytes: MAX_MASK_BYTES })
  if (info.mime !== 'image/png') fail('INVALID_MASK', '蒙版必须是 PNG')
  if (source && (info.width !== source.width || info.height !== source.height)) {
    fail('INVALID_MASK', `蒙版尺寸 ${info.width}×${info.height} 与原图 ${source.width}×${source.height} 不一致`)
  }
  return info
}

export function slugifyPrompt(prompt, fallback = 'image') {
  let slug = String(prompt ?? '')
    .normalize('NFKD')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, '-')
    .replace(/^-+|-+$/g, '')
  slug = Array.from(slug).slice(0, 36).join('').replace(/-+$/g, '')
  return slug || fallback
}

export function outputFilename({ createdAt, kind, prompt, id, ext }) {
  const d = new Date(createdAt)
  const pad = n => String(n).padStart(2, '0')
  const stamp = `${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}-${pad(d.getHours())}${pad(d.getMinutes())}${pad(d.getSeconds())}`
  const shortId = String(id).split('-').pop().slice(0, 6) || 'img'
  const prefix = kind === 'edited' ? 'edit' : kind === 'generated' ? 'gen' : 'img'
  return `${stamp}-${prefix}-${slugifyPrompt(prompt)}-${shortId}.${ext}`
}

export function parseSemver(value) {
  const match = /^v?(\d+)\.(\d+)\.(\d+)(?:-([0-9A-Za-z.-]+))?(?:\+[0-9A-Za-z.-]+)?$/.exec(String(value ?? '').trim())
  if (!match) return null
  return {
    major: Number(match[1]),
    minor: Number(match[2]),
    patch: Number(match[3]),
    prerelease: match[4] ? match[4].split('.') : [],
  }
}

export function compareSemver(a, b) {
  const pa = typeof a === 'string' ? parseSemver(a) : a
  const pb = typeof b === 'string' ? parseSemver(b) : b
  if (!pa || !pb) return 0
  for (const key of ['major', 'minor', 'patch']) {
    if (pa[key] !== pb[key]) return pa[key] < pb[key] ? -1 : 1
  }
  if (!pa.prerelease.length && !pb.prerelease.length) return 0
  if (!pa.prerelease.length) return 1
  if (!pb.prerelease.length) return -1
  const length = Math.max(pa.prerelease.length, pb.prerelease.length)
  for (let i = 0; i < length; i++) {
    const x = pa.prerelease[i]
    const y = pb.prerelease[i]
    if (x === undefined) return -1
    if (y === undefined) return 1
    if (x === y) continue
    if (/^\d+$/.test(x) && /^\d+$/.test(y)) return Number(x) < Number(y) ? -1 : 1
    if (/^\d+$/.test(x)) return -1
    if (/^\d+$/.test(y)) return 1
    return x < y ? -1 : 1
  }
  return 0
}

export function clipText(value, max = 2000) {
  return Array.from(String(value ?? '')).slice(0, max).join('')
}

export function cleanSessionKey(sessionId) {
  return sha256(String(sessionId)).slice(0, 24)
}

export function existingFile(path) {
  try {
    return existsSync(path) && statSync(path).isFile()
  } catch {
    return false
  }
}

export function safeFilename(value) {
  return basename(String(value || 'image')).replace(/[<>:"/\\|?*\u0000-\u001f]/g, '_').slice(0, 80) || 'image'
}
