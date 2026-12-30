import { createReadStream } from 'node:fs'
import { promises as fs } from 'node:fs'
import { ImageError, fail } from './util.js'

const MAX_BODY_BYTES = 72 * 1024 * 1024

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

function methodMap(studio, video, updates) {
  return {
    'status': async () => ({
      settings: await studio.settingsView(),
      update: await updates.lastState(),
      installed: await updates.installed(),
      video: await video.status(),
    }),
    'settings.get': async () => studio.settingsView(),
    'settings.save': async body => studio.saveSettingsWithSecret(body),
    'settings.clearKey': async () => studio.clearApiKey(),
    'settings.clearVideoKey': async () => studio.clearVideoApiKey(),
    'settings.test': async body => studio.testConnection(body),
    'settings.testVideo': async body => studio.testVideoConnection(body),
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
    'video.projects.list': async body => video.listProjects(typeof body.sessionId === 'string' ? body.sessionId : '', { all: body.all === true }),
    'video.knowledge.get': async () => video.knowledgeStore.get(),
    'video.knowledge.save': async body => video.knowledgeStore.save(body),
    'video.project.create': async body => video.createProject(body),
    'video.project.audit': async body => video.auditProject({ projectId: body.projectId }),
    'video.project.rename': async body => video.renameProject(body),
    'video.project.relocate': async body => video.relocateProject(body),
    'video.project.setType': async body => video.setProjectVideoType(body),
    'video.project.delete': async body => video.deleteProject(body),
    'video.project.get': async body => video.getProject(body.projectId, { sync: body.sync !== false }),
    'video.project.saveScript': async body => video.saveScript(body),
    'video.project.setDuration': async body => video.setTargetDuration(body),
    'video.project.compilePrompts': async body => video.compilePrompts(body),
    'video.project.approveScript': async body => video.approveScript(body),
    'video.project.generateImages': async body => video.generateImages(body),
    'video.project.waitImages': async body => video.waitForProjectImages(body),
    'video.project.approveImages': async body => video.approveImages(body),
    'video.project.setShotImage': async body => video.setShotImage(body),
    'video.project.addCharacter': async body => video.addCharacter(body),
    'video.project.previewClips': async body => video.previewProjectClips(body),
    'video.project.generateClips': async body => video.generateClips(body),
    'video.project.waitClips': async body => video.waitForProjectClips(body),
    'video.project.uploadMedia': async body => video.uploadMedia(body),
    'video.project.extractFrame': async body => video.extractFrame(body),
    'video.project.timelineAssets': async body => video.ensureTimelineAssets(body),
    'video.project.voiceover': async body => video.generateVoiceover(body),
    'video.project.edit': async body => video.editProject(body),
    'video.project.render': async body => video.renderProject(body),
    'video.generate.preview': async body => video.previewStandalone(body),
    'video.generate': async body => video.createStandaloneVideo(body),
    'video.vfxCatalog': async body => video.vfxCatalog({ query: body.query, category: body.category }),
    'video.tasks.list': async body => video.listStandaloneTasks(typeof body.sessionId === 'string' ? body.sessionId : ''),
    'video.tasks.get': async body => video.getStandaloneTask(body.taskId),
    'video.tasks.wait': async body => video.waitForStandaloneTask(body.taskId, body),
  }
}

export function registerRoutes(ctx, { studio, video, updates, fence, ready = Promise.resolve() }) {
  const methods = methodMap(studio, video, updates)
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
        if (pathname.startsWith('/ph-image/video-file/')) {
          if (req.method !== 'GET' && req.method !== 'HEAD') {
            writeJson(res, 405, { ok: false, error: { code: 'METHOD_NOT_ALLOWED', message: 'method not allowed' } })
            return
          }
          const rest = pathname.slice('/ph-image/video-file/'.length).split('/')
          if (rest.length !== 2 || !rest.every(part => /^[A-Za-z0-9_-]+$/.test(part))) {
            writeJson(res, 404, { ok: false, error: { code: 'NOT_FOUND', message: 'not found' } })
            return
          }
          let resolved
          try {
            resolved = await video.resolveMediaFile(decodeURIComponent(rest[0]), decodeURIComponent(rest[1]))
          } catch (error) {
            if (error instanceof ImageError && error.status === 404) {
              writeJson(res, 404, { ok: false, error: { code: 'NOT_FOUND', message: 'not found' } })
              return
            }
            throw error
          }
          const { media, file, stat } = resolved
          const headers = {
            'Content-Type': media.mime || 'application/octet-stream',
            'Cache-Control': 'private, max-age=3600',
            'X-Content-Type-Options': 'nosniff',
            'Content-Disposition': 'inline',
            'Accept-Ranges': 'bytes',
          }
          const range = req.headers.range
          if (range) {
            const match = /^bytes=(\d*)-(\d*)$/.exec(String(range).trim())
            if (!match || (match[1] === '' && match[2] === '')) {
              res.writeHead(416, { ...headers, 'Content-Range': `bytes */${stat.size}` })
              res.end()
              return
            }
            let start
            let end
            if (match[1] === '') {
              const suffix = Number(match[2])
              start = Math.max(0, stat.size - suffix)
              end = stat.size - 1
            } else {
              start = Number(match[1])
              end = match[2] === '' ? stat.size - 1 : Math.min(stat.size - 1, Number(match[2]))
            }
            if (!Number.isFinite(start) || !Number.isFinite(end) || start > end || start >= stat.size) {
              res.writeHead(416, { ...headers, 'Content-Range': `bytes */${stat.size}` })
              res.end()
              return
            }
            res.writeHead(206, {
              ...headers,
              'Content-Range': `bytes ${start}-${end}/${stat.size}`,
              'Content-Length': end - start + 1,
            })
            if (req.method === 'HEAD') {
              res.end()
              return
            }
            const stream = createReadStream(file, { start, end })
            stream.on('error', () => { try { res.destroy() } catch {} })
            stream.pipe(res)
            return
          }
          res.writeHead(200, { ...headers, 'Content-Length': stat.size })
          if (req.method === 'HEAD') {
            res.end()
            return
          }
          const stream = createReadStream(file)
          stream.on('error', () => { try { res.destroy() } catch {} })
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
