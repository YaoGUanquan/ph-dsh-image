import { createReadStream } from 'node:fs'
import { promises as fs } from 'node:fs'
import { ImageError, fail } from './util.js'

const MAX_BODY_BYTES = 46 * 1024 * 1024

function writeJson(res, status, payload) {
  const text = JSON.stringify(payload)
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
    'Content-Length': Buffer.byteLength(text),
  })
  res.end(text)
}

function writeSuccess(res, value) {
  writeJson(res, 200, { ok: true, value: value === undefined ? null : value })
}

function writeFailure(res, error) {
  if (error instanceof ImageError) {
    writeJson(res, error.status >= 400 && error.status < 600 ? error.status : 400, {
      ok: false,
      error: { code: error.code, message: error.message },
    })
    return
  }
  writeJson(res, 500, { ok: false, error: { code: 'INTERNAL', message: '图片插件内部错误，请查看 DSH 日志。' } })
}

async function readJsonBody(req) {
  const length = Number(req.headers['content-length'] || 0)
  if (length > MAX_BODY_BYTES) fail('BODY_TOO_LARGE', '请求内容过大', 413)
  const chunks = []
  let total = 0
  for await (const chunk of req) {
    total += chunk.length
    if (total > MAX_BODY_BYTES) fail('BODY_TOO_LARGE', '请求内容过大', 413)
    chunks.push(Buffer.from(chunk))
  }
  if (!chunks.length) return {}
  let parsed
  try {
    parsed = JSON.parse(Buffer.concat(chunks, total).toString('utf8'))
  } catch {
    fail('INVALID_JSON', '请求内容不是有效的 JSON')
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) fail('INVALID_JSON', '请求内容必须是 JSON 对象')
  return parsed
}

function methodMap(studio, updates) {
  return {
    'status': async () => ({
      settings: await studio.settingsView(),
      update: await updates.lastState(),
    }),
    'settings.get': async () => studio.settingsView(),
    'settings.save': async body => studio.saveSettingsWithSecret(body),
    'settings.clearKey': async () => studio.clearApiKey(),
    'settings.test': async body => studio.testConnection(body),
    'models.list': async () => ({ models: await studio.listModels() }),
    'generate': async body => studio.startGeneration({
      sessionId: body.sessionId,
      prompt: body.prompt,
      n: body.count,
      size: body.size,
      quality: body.quality,
      requestId: body.requestId,
    }),
    'edit': async body => studio.startEdit({
      sessionId: body.sessionId,
      assetId: body.assetId,
      instruction: body.instruction,
      useAnnotations: body.useAnnotations === true,
      n: body.count,
      size: body.size,
      quality: body.quality,
      requestId: body.requestId,
    }),
    'jobs.get': async body => {
      const job = studio.getJob(String(body.jobId || ''))
      if (!job) fail('JOB_NOT_FOUND', '任务不存在', 404)
      return job
    },
    'jobs.list': async body => studio.listJobs(typeof body.sessionId === 'string' ? body.sessionId : ''),
    'jobs.cancel': async body => studio.cancelJob(String(body.jobId || '')),
    'assets.list': async body => studio.listAssets(typeof body.sessionId === 'string' ? body.sessionId : ''),
    'assets.upload': async body => studio.uploadAsset(body),
    'assets.reexport': async body => studio.reexportAsset(body),
    'board.get': async body => studio.getBoard(String(body.sessionId || '')),
    'board.save': async body => studio.saveBoard(body),
    'board.annotations': async body => studio.setAnnotations(body),
    'update.state': async () => updates.lastState(),
    'update.check': async () => updates.check(),
    'update.apply': async body => updates.apply(body),
  }
}

export function registerRoutes(ctx, { studio, updates, fence, ready = Promise.resolve() }) {
  const methods = methodMap(studio, updates)
  return ctx.effect(() => ctx.webServer.register({
    auth: 'anonymous',
    kind: 'prefix',
    path: '/ph-image',
    handler: async (req, res) => {
      try {
        if (!fence(req)) {
          writeJson(res, 403, { ok: false, error: { code: 'FORBIDDEN', message: 'forbidden' } })
          return
        }
        await ready
        const pathname = new URL(req.url || '/', 'http://dsh.internal').pathname
        if (pathname.startsWith('/ph-image/file/')) {
          if (req.method !== 'GET' && req.method !== 'HEAD') {
            writeJson(res, 405, { ok: false, error: { code: 'METHOD_NOT_ALLOWED', message: 'method not allowed' } })
            return
          }
          const id = decodeURIComponent(pathname.slice('/ph-image/file/'.length))
          if (!/^[A-Za-z0-9_-]+$/.test(id)) {
            writeJson(res, 404, { ok: false, error: { code: 'NOT_FOUND', message: 'not found' } })
            return
          }
          const asset = studio.getAsset(id)
          if (!asset) {
            writeJson(res, 404, { ok: false, error: { code: 'NOT_FOUND', message: 'not found' } })
            return
          }
          const file = studio.assetPath(asset)
          const stat = await fs.stat(file).catch(() => null)
          if (!stat || !stat.isFile()) {
            writeJson(res, 404, { ok: false, error: { code: 'NOT_FOUND', message: 'not found' } })
            return
          }
          res.writeHead(200, {
            'Content-Type': asset.mime,
            'Content-Length': stat.size,
            'Cache-Control': 'private, max-age=3600, immutable',
            'X-Content-Type-Options': 'nosniff',
            'Content-Disposition': 'inline',
          })
          if (req.method === 'HEAD') {
            res.end()
            return
          }
          const stream = createReadStream(file)
          stream.on('error', () => {
            try {
              res.destroy()
            } catch {}
          })
          stream.pipe(res)
          return
        }
        if (!pathname.startsWith('/ph-image/api/')) {
          writeJson(res, 404, { ok: false, error: { code: 'NOT_FOUND', message: 'not found' } })
          return
        }
        if (req.method !== 'POST') {
          writeJson(res, 405, { ok: false, error: { code: 'METHOD_NOT_ALLOWED', message: 'method not allowed' } })
          return
        }
        const method = pathname.slice('/ph-image/api/'.length)
        if (!Object.prototype.hasOwnProperty.call(methods, method)) {
          writeJson(res, 404, { ok: false, error: { code: 'NOT_FOUND', message: 'unknown method' } })
          return
        }
        const body = await readJsonBody(req)
        const value = await methods[method](body)
        writeSuccess(res, value)
      } catch (error) {
        if (!res.headersSent) writeFailure(res, error)
        else res.destroy()
        if (!(error instanceof ImageError)) {
          try {
            console.error('[ph-dsh-image] request failed:', error instanceof Error ? error.name : 'error')
          } catch {}
        }
      }
    },
  }))
}
