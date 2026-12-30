import test, { before, after } from 'node:test'
import assert from 'node:assert/strict'
import http from 'node:http'
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { promises as fs } from 'node:fs'
import { tmpdir } from 'node:os'
import { basename, dirname, join, resolve, sep } from 'node:path'
import { makePng, makeMockContext } from './helpers.js'
import { ImageStudio } from '../src/host/service.js'
import { VideoStudio } from '../src/host/video-service.js'
import { ImageError } from '../src/host/util.js'
import { probeMedia, resolveMediaTools, runFfmpeg } from '../src/host/media.js'

const KEY_IMAGE = 'sk-test'
const KEY_VIDEO = 'sk-video-secret'
const SESSION = 'session-video'
const STORY = [
  '清晨的森林里薄雾流动，林夏背着行囊穿过石桥，她望向远方的山顶。“我们一定要在天黑前赶到。”她轻声说。',
  '黄昏时山顶忽然燃起大火，火焰映红天空，守卫大喊：“快撤！山体要崩塌了！”巨石滚落，尘土冲天。',
].join('\n')

let fixtures = null

before(async () => {
  const tools = resolveMediaTools()
  assert.equal(tools.available, true, `bundled FFmpeg/FFprobe is required: ${tools.error}`)
  const dir = mkdtempSync(join(tmpdir(), 'ph-video-fixtures-'))
  const mp4 = join(dir, 'fixture.mp4')
  const mp3 = join(dir, 'fixture.mp3')
  const staticMp4 = join(dir, 'static.mp4')
  // 2 second, 320x180 h264 video with an AAC sine wave audio track.
  await runFfmpeg([
    '-hide_banner', '-loglevel', 'error', '-y',
    '-f', 'lavfi', '-t', '2', '-i', 'testsrc2=size=320x180:rate=30',
    '-f', 'lavfi', '-t', '2', '-i', 'sine=frequency=440:sample_rate=44100',
    '-c:v', 'libx264', '-preset', 'ultrafast', '-pix_fmt', 'yuv420p',
    '-c:a', 'aac', '-b:a', '128k', '-ac', '2', '-t', '2',
    '-movflags', '+faststart', mp4,
  ])
  // 1.5 second MP3 used as the mocked /audio/speech response.
  await runFfmpeg([
    '-hide_banner', '-loglevel', 'error', '-y',
    '-f', 'lavfi', '-t', '1.5', '-i', 'sine=frequency=440:sample_rate=44100',
    '-c:a', 'libmp3lame', '-b:a', '96k', mp3,
  ])
  // 2 second still image with an audio track (must be detected as static).
  await runFfmpeg([
    '-hide_banner', '-loglevel', 'error', '-y',
    '-f', 'lavfi', '-t', '2', '-i', 'color=c=blue:size=320x180:rate=30',
    '-f', 'lavfi', '-t', '2', '-i', 'sine=frequency=440:sample_rate=44100',
    '-c:v', 'libx264', '-preset', 'ultrafast', '-pix_fmt', 'yuv420p',
    '-c:a', 'aac', '-b:a', '128k', '-ac', '2', '-t', '2',
    '-movflags', '+faststart', staticMp4,
  ])
  const png = makePng(64, 48)
  fixtures = {
    dir,
    mp4,
    mp3,
    mp4Bytes: readFileSync(mp4),
    mp3Bytes: readFileSync(mp3),
    staticBytes: readFileSync(staticMp4),
    png,
    pngBytes: png,
  }
  const info = await probeMedia(mp4)
  assert.equal(info.hasVideo, true)
  assert.equal(info.hasAudio, true)
  assert.ok(Math.abs(info.duration - 2) < 0.1)
})

after(() => {
  if (fixtures) rmSync(fixtures.dir, { recursive: true, force: true })
})

/* ------------------------------- mock server ------------------------------ */

async function startMock(assets) {
  const state = {
    modelCalls: [],
    imageCalls: [],
    videoCreates: [],
    videoPolls: [],
    videoContentCalls: [],
    speechCalls: [],
    tasks: new Map(),
    nextTask: 0,
    nextTaskFinal: null,
    contentQueue: [],
    otherCalls: [],
  }
  const sendJson = (res, status, value) => {
    res.writeHead(status, { 'content-type': 'application/json' })
    res.end(JSON.stringify(value))
  }
  const server = http.createServer(async (req, res) => {
    res.on('error', () => {})
    req.on('error', () => {})
    const chunks = []
    for await (const chunk of req) chunks.push(chunk)
    const raw = Buffer.concat(chunks)
    const url = new URL(req.url, 'http://127.0.0.1')
    const method = req.method || 'GET'
    const pathname = url.pathname
    try {
      if (pathname === '/v1/models' && method === 'GET') {
        state.modelCalls.push({ headers: req.headers })
        sendJson(res, 200, { data: [{ id: 'gpt-image-1' }, { id: 'gpt-image-1-mini' }, { id: 'muse-video-2.0' }] })
        return
      }
      if (pathname === '/v1/images/generations' && method === 'POST') {
        let parsed = null
        try {
          parsed = JSON.parse(raw.toString('utf8'))
        } catch {}
        state.imageCalls.push({ headers: req.headers, raw, json: parsed })
        sendJson(res, 200, { data: [{ b64_json: assets.pngBytes.toString('base64'), revised_prompt: 'mock storyboard' }] })
        return
      }
      if (pathname === '/v1/videos' && method === 'POST') {
        const contentType = String(req.headers['content-type'] || '')
        let parsed = null
        if (contentType.includes('application/json')) {
          try {
            parsed = JSON.parse(raw.toString('utf8'))
          } catch {}
        }
        state.nextTask += 1
        const id = `prov-${state.nextTask}`
        const final = state.nextTaskFinal
        state.nextTaskFinal = null
        state.tasks.set(id, { polls: 0, final })
        state.videoCreates.push({
          headers: req.headers,
          contentType,
          raw,
          latin1: raw.toString('latin1'),
          utf8: raw.toString('utf8'),
          json: parsed,
          taskId: id,
        })
        sendJson(res, 200, { id, object: 'video', model: 'muse-video-2.0', status: 'queued', progress: 0 })
        return
      }
      const contentMatch = /^\/v1\/videos\/([^/]+)\/content$/.exec(pathname)
      if (contentMatch && (method === 'GET' || method === 'HEAD')) {
        const taskId = decodeURIComponent(contentMatch[1])
        state.videoContentCalls.push({ headers: req.headers, taskId, method })
        if (!state.tasks.has(taskId)) {
          sendJson(res, 404, { error: { message: 'task not found' } })
          return
        }
        const body = state.contentQueue.length ? state.contentQueue.shift() : assets.mp4Bytes
        res.writeHead(200, { 'content-type': 'video/mp4', 'content-length': String(body.length) })
        res.end(method === 'HEAD' ? undefined : body)
        return
      }
      const pollMatch = /^\/v1\/videos\/([^/]+)$/.exec(pathname)
      if (pollMatch && method === 'GET') {
        const taskId = decodeURIComponent(pollMatch[1])
        state.videoPolls.push({ headers: req.headers, taskId })
        const task = state.tasks.get(taskId)
        if (!task) {
          sendJson(res, 404, { error: { message: 'task not found' } })
          return
        }
        task.polls += 1
        if (task.polls <= 1) {
          sendJson(res, 200, { id: taskId, object: 'video', model: 'muse-video-2.0', status: 'in_progress', progress: 50 })
          return
        }
        if (task.final) {
          sendJson(res, 200, { id: taskId, object: 'video', model: 'muse-video-2.0', ...task.final })
          return
        }
        sendJson(res, 200, { id: taskId, object: 'video', model: 'muse-video-2.0', status: 'completed', progress: 100, delivery_status: 'ready' })
        return
      }
      if (pathname === '/v1/audio/speech' && method === 'POST') {
        let parsed = null
        try {
          parsed = JSON.parse(raw.toString('utf8'))
        } catch {}
        state.speechCalls.push({ headers: req.headers, json: parsed })
        res.writeHead(200, { 'content-type': 'audio/mpeg', 'content-length': String(assets.mp3Bytes.length) })
        res.end(assets.mp3Bytes)
        return
      }
      state.otherCalls.push({ method, pathname })
      sendJson(res, 404, { error: { message: 'not found' } })
    } catch (error) {
      if (!res.headersSent) res.statusCode = 500
      if (!res.writableEnded) res.end(String(error?.message || error))
    }
  })
  await new Promise(resolveListen => server.listen(0, '127.0.0.1', resolveListen))
  const port = server.address().port
  return {
    state,
    port,
    url: `http://127.0.0.1:${port}/v1`,
    close: async () => {
      server.closeAllConnections?.()
      await new Promise(resolveClose => server.close(() => resolveClose()))
    },
  }
}

/* --------------------------------- helpers -------------------------------- */

async function setup(t) {
  const home = mkdtempSync(join(tmpdir(), 'ph-video-service-'))
  const imageOut = join(home, 'image-out')
  const videoOut = join(home, 'video-out')
  const previousHome = process.env.DSH_HOME
  process.env.DSH_HOME = home
  const mock = await startMock(fixtures)
  let studio = null
  let videoStudio = null
  const cleanups = []
  t.after(async () => {
    for (const fn of cleanups.reverse()) {
      try {
        await fn()
      } catch {}
    }
    if (videoStudio) {
      try {
        await videoStudio.dispose()
      } catch {}
    }
    if (studio) {
      try {
        await studio.dispose()
      } catch {}
    }
    try {
      await mock.close()
    } catch {}
    if (previousHome === undefined) delete process.env.DSH_HOME
    else process.env.DSH_HOME = previousHome
    await fs.rm(home, { recursive: true, force: true })
  })
  const ctx = makeMockContext()
  // The shared helper stores a single credential record and ignores the key, which would
  // make the video key overwrite the image key. Real DSH credentials are per key, so keep
  // a separate record per credential key here.
  const records = new Map()
  ctx.credentials = {
    async readRecord(key) {
      return records.has(key) ? JSON.parse(JSON.stringify(records.get(key))) : null
    },
    async modifyRecord(key, mutate) {
      const current = records.has(key) ? JSON.parse(JSON.stringify(records.get(key))) : null
      const next = await mutate(current)
      records.set(key, next)
      return next
    },
    async deleteRecord(key) {
      records.delete(key)
    },
  }
  studio = new ImageStudio(ctx, { pluginVersion: '0.1.0', dshVersion: '0.3.0-rc.1' })
  await studio.init()
  await studio.saveSettingsWithSecret({
    baseUrl: mock.url,
    generateModel: 'gpt-image-1',
    editModel: 'gpt-image-1',
    outputDir: imageOut,
    defaultSize: 'auto',
    defaultQuality: 'auto',
    defaultCount: 1,
    apiKey: KEY_IMAGE,
    videoBaseUrl: mock.url,
    videoModel: 'muse-video-2.0',
    videoOutputDir: videoOut,
    videoDefaultDuration: 4,
    videoDefaultAspect: '16:9',
    videoDefaultResolution: '720p',
    videoPricePerSecond: 0.15,
    ttsModel: 'tts-1',
    ttsVoice: 'alloy',
    videoApiKey: KEY_VIDEO,
  })
  videoStudio = new VideoStudio(ctx, studio, { pluginVersion: '0.1.0', dshVersion: '0.3.0-rc.1' })
  await videoStudio.init()
  return { home, imageOut, videoOut, mock, ctx, studio, videoStudio, cleanups }
}

function expectImageError(fn, code, pattern) {
  return assert.rejects(fn, error => {
    assert.ok(error instanceof ImageError, `expected ImageError ${code}, got ${error?.name}: ${error?.message}`)
    assert.equal(error.code, code, `unexpected error code ${error.code}: ${error.message}`)
    if (pattern) assert.match(error.message, pattern)
    assert.equal(error.message.includes(KEY_IMAGE), false, 'error message must not leak the image API key')
    assert.equal(error.message.includes(KEY_VIDEO), false, 'error message must not leak the video API key')
    return true
  })
}

function assertNoSecrets(value, label = 'value') {
  const serialized = JSON.stringify(value)
  assert.ok(typeof serialized === 'string', `${label} must be serializable`)
  assert.equal(serialized.includes(KEY_IMAGE), false, `${label} must not contain the image API key`)
  assert.equal(serialized.includes(KEY_VIDEO), false, `${label} must not contain the video API key`)
}

function assertInside(base, target, label) {
  const baseResolved = resolve(base)
  const targetResolved = resolve(target)
  assert.ok(
    targetResolved === baseResolved || targetResolved.startsWith(baseResolved + sep),
    `${label} escaped ${baseResolved}: ${targetResolved}`,
  )
}

async function createStoryProject(videoStudio, overrides = {}) {
  return await videoStudio.createProject({ sessionId: SESSION, title: '雾岭短片', sourceText: STORY, ...overrides })
}

async function imagesApprovedProject(videoStudio) {
  const created = await createStoryProject(videoStudio)
  const projectId = created.id
  const approved = await videoStudio.approveScript({ projectId })
  assert.equal(approved.stage, 'script_approved')
  await videoStudio.generateImages({ projectId })
  const waited = await videoStudio.waitForProjectImages({ projectId, intervalMs: 200, timeoutSeconds: 20 })
  assert.equal(waited.timedOut, false, 'waitForProjectImages timed out')
  const imagesApproved = await videoStudio.approveImages({ projectId })
  assert.equal(imagesApproved.stage, 'images_approved')
  return imagesApproved
}

async function clipsReadyProject(videoStudio) {
  const project = await imagesApprovedProject(videoStudio)
  await videoStudio.generateClips({ projectId: project.id, confirmPaid: true })
  const waited = await videoStudio.waitForProjectClips({ projectId: project.id, intervalMs: 500, timeoutSeconds: 20 })
  assert.equal(waited.timedOut, false, 'waitForProjectClips timed out')
  return waited.project
}

function assertVideoAuth(state) {
  for (const call of state.videoCreates) assert.equal(call.headers.authorization, `Bearer ${KEY_VIDEO}`)
  for (const call of state.videoPolls) assert.equal(call.headers.authorization, `Bearer ${KEY_VIDEO}`)
  for (const call of state.videoContentCalls) assert.equal(call.headers.authorization, `Bearer ${KEY_VIDEO}`)
  for (const call of state.speechCalls) assert.equal(call.headers.authorization, `Bearer ${KEY_VIDEO}`)
}

/* ---------------------------------- tests --------------------------------- */

test('project creation creates a fresh folder, persists project/script files and lists without secrets', async t => {
  const { videoStudio, videoOut, home } = await setup(t)
  const initial = await fs.readdir(videoOut)
  assert.deepEqual(initial, [], 'configured video output directory should start empty')

  const project = await videoStudio.createProject({ sessionId: SESSION, title: '雾岭短片', sourceText: STORY })
  assert.equal(project.sessionId, SESSION)
  assert.equal(project.title, '雾岭短片')
  assert.equal(project.stage, 'draft')
  assert.equal(project.sourceText, STORY)
  assert.equal(project.script.sourceText, STORY)
  assert.ok(project.id.startsWith('vid-'))
  assert.equal(dirname(resolve(project.folder)), resolve(videoOut))
  assertInside(videoOut, project.folder, 'project folder')
  assert.ok(project.folder.startsWith(resolve(videoOut) + sep))
  assert.deepEqual(await fs.readdir(videoOut), [basename(project.folder)], 'a NEW project folder must be created')
  for (const sub of ['images', 'clips', 'audio', 'final', 'inputs']) {
    const stat = await fs.stat(join(project.folder, sub))
    assert.equal(stat.isDirectory(), true, `${sub} must be a directory inside the project folder`)
  }

  // project.json and script.json are mirrored inside the project folder.
  const projectJson = JSON.parse(await fs.readFile(join(project.folder, 'project.json'), 'utf8'))
  assert.equal(projectJson.id, project.id)
  assert.equal(projectJson.folder, project.folder)
  assert.equal(projectJson.outputDir, resolve(videoOut))
  assert.equal(projectJson.sourceText, STORY)
  assert.equal(projectJson.approvals.scriptAt, null)
  assert.equal(projectJson.approvals.imagesAt, null)
  assert.equal(projectJson.folder, project.folder)
  const scriptJson = JSON.parse(await fs.readFile(join(project.folder, 'script.json'), 'utf8'))
  assert.equal(scriptJson.title, '雾岭短片')
  assert.equal(scriptJson.sourceText, STORY)
  assert.ok(scriptJson.scenes.length >= 2)
  assert.ok(scriptJson.scenes.every(scene => scene.shots.length >= 1))
  const storeFile = join(home, 'data', 'ph-dsh-image', 'video-projects', `${project.id}.json`)
  assert.equal(existsSync(storeFile), true, 'project state must be stored in video-projects')
  const stored = JSON.parse(await fs.readFile(storeFile, 'utf8'))
  assert.equal(stored.id, project.id)
  assert.equal(stored.stage, undefined, 'derived stage must not be persisted')

  // sourceText becomes an editable draft script with shots.
  assert.ok(project.shots.length >= 2)
  assert.ok(project.shots.some(shot => shot.dialogue.includes('天黑前赶到')))
  for (const shot of project.shots) {
    assert.ok(shot.duration >= 4 && shot.duration <= 30)
    assert.ok(shot.summary.length > 0)
    assert.ok(shot.videoPrompt.includes('@Image1'))
    assert.ok(shot.imagePrompt.includes('电影分镜关键帧'))
    assert.equal(shot.image.status, 'none')
    assert.equal(shot.clip.status, 'none')
  }

  // listProjects(sessionId) returns the project and never leaks keys.
  const rows = videoStudio.listProjects(SESSION)
  assert.equal(rows.length, 1)
  assert.equal(rows[0].id, project.id)
  assert.equal(rows[0].title, '雾岭短片')
  assert.equal(rows[0].folder, project.folder)
  assert.equal(rows[0].stage, 'draft')
  assert.equal(rows[0].summary.shotCount, project.shots.length)
  assert.equal(rows[0].summary.readyImages, 0)
  assert.equal(rows[0].summary.readyClips, 0)
  assert.equal(rows[0].latestRenderId, null)
  assert.deepEqual(videoStudio.listProjects('other-session'), [])
  assert.equal(videoStudio.listProjects().length, 1)
  assertNoSecrets(project, 'created project')
  assertNoSecrets(rows, 'project listing')
  assertNoSecrets(stored, 'stored project file')

  // The draft script is editable through saveScript.
  const script = JSON.parse(JSON.stringify(project.script))
  script.scenes[0].shots[0].summary = '手工修改后的镜头摘要'
  const saved = await videoStudio.saveScript({ projectId: project.id, script })
  assert.equal(saved.id, project.id)
  assert.equal(saved.folder, project.folder)
  assert.equal(saved.stage, 'draft')
  assert.equal(saved.shots[0].summary, '手工修改后的镜头摘要')
  assert.equal(existsSync(join(project.folder, 'project.json')), true)
  assertNoSecrets(saved, 'saved draft project')
})

test('previewProjectClips reports blockers before approvals without cost or paid tasks', async t => {
  const { videoStudio, mock } = await setup(t)
  const created = await createStoryProject(videoStudio)
  assert.equal(created.stage, 'draft')
  const preview = await videoStudio.previewProjectClips({ projectId: created.id })
  assert.ok(preview.blockers.includes('脚本尚未确认'))
  assert.ok(preview.blockers.includes('分镜图尚未确认'))
  assert.equal(preview.items.length, created.shots.length)
  assert.ok(preview.items.every(item => item.action === 'blocked'))
  assert.ok(preview.items.every(item => item.reasons.includes('image-not-ready')))
  assert.equal(preview.totalDuration, 0)
  assert.equal(preview.totalEstimatedCostUsd, 0)
  assert.equal(mock.state.videoCreates.length, 0)
  assert.equal(mock.state.videoPolls.length, 0)
  assert.equal(mock.state.videoContentCalls.length, 0)
  assertNoSecrets(preview, 'clip preview')
})

test('approval and payment gates guard image/clip generation, downloads land in the project and renders never overwrite', async t => {
  const { videoStudio, mock } = await setup(t)
  const created = await createStoryProject(videoStudio)
  const projectId = created.id
  const shotCount = created.shots.length
  assert.ok(shotCount >= 2)
  assert.equal(created.stage, 'draft')

  // Gate 1: images require an approved script and make zero image calls on rejection.
  await expectImageError(() => videoStudio.generateImages({ projectId }), 'SCRIPT_NOT_APPROVED', /确认脚本/)
  assert.equal(mock.state.imageCalls.length, 0)
  assert.equal(mock.state.videoCreates.length, 0)

  const approved = await videoStudio.approveScript({ projectId })
  assert.equal(approved.stage, 'script_approved')
  assert.ok(approved.approvals.scriptAt)
  assert.equal(approved.approvals.imagesAt, null)
  assertNoSecrets(approved, 'approved script project')

  // Images are generated per shot, wait yields ready storyboards copied into images/.
  const generated = await videoStudio.generateImages({ projectId })
  assert.equal(generated.shots.every(shot => shot.image.status === 'queued' || shot.image.status === 'running'), true)
  assert.equal(generated.shots.every(shot => typeof shot.image.jobId === 'string' && shot.image.jobId.length > 0), true)
  assert.equal(mock.state.videoCreates.length, 0, 'generating storyboards must not create paid video tasks')
  const imagesWait = await videoStudio.waitForProjectImages({ projectId, intervalMs: 200, timeoutSeconds: 20 })
  assert.equal(imagesWait.timedOut, false)
  const imagesReady = imagesWait.project
  assert.equal(imagesReady.shots.length, shotCount)
  assert.equal(imagesReady.stage, 'images_ready')
  assert.equal(mock.state.imageCalls.length, shotCount, 'one image generation call per shot')
  for (const call of mock.state.imageCalls) {
    assert.equal(call.headers.authorization, `Bearer ${KEY_IMAGE}`)
    assert.equal(call.json.model, 'gpt-image-1')
    assert.equal(call.json.n, 1)
    assert.equal(call.json.size, '1536x1024')
    assert.ok(call.json.prompt.includes('电影分镜关键帧'))
  }
  assert.equal(mock.state.videoCreates.length, 0, 'generating storyboards must not create paid video tasks')
  const originalClipIds = new Map()
  for (const shot of imagesReady.shots) {
    assert.equal(shot.image.status, 'ready')
    assert.equal(shot.image.stale, false)
    assert.ok(shot.image.assetId)
    assert.ok(shot.image.file.startsWith('images/'))
    const file = join(imagesReady.folder, shot.image.file)
    assertInside(join(imagesReady.folder, 'images'), file, 'storyboard image')
    assert.equal(existsSync(file), true)
    assert.deepEqual(await fs.readFile(file), fixtures.pngBytes)
    assert.equal(shot.clip.status, 'none')
  }

  // Gate 2: clips require approved images even with confirmPaid.
  await expectImageError(() => videoStudio.generateClips({ projectId, confirmPaid: true }), 'IMAGES_NOT_APPROVED', /确认分镜图片/)
  assert.equal(mock.state.videoCreates.length, 0)
  // Gate 3: without confirmPaid no paid request is made.
  await expectImageError(() => videoStudio.generateClips({ projectId }), 'PAYMENT_CONFIRMATION_REQUIRED', /confirmPaid=true/)
  assert.equal(mock.state.videoCreates.length, 0)

  // Preview after images are ready but before approval: still blocked, shows cost, creates nothing.
  const pendingPreview = await videoStudio.previewProjectClips({ projectId })
  assert.ok(pendingPreview.blockers.includes('分镜图尚未确认'))
  assert.equal(pendingPreview.blockers.includes('脚本尚未确认'), false)
  assert.ok(pendingPreview.items.every(item => item.action === 'generate'))
  const expectedDuration = created.shots.reduce((sum, shot) => sum + shot.duration, 0)
  assert.equal(pendingPreview.totalDuration, expectedDuration)
  assert.equal(pendingPreview.totalEstimatedCostUsd, Math.round(expectedDuration * 0.15 * 100) / 100)
  assert.equal(mock.state.videoCreates.length, 0)

  const imagesApproved = await videoStudio.approveImages({ projectId })
  assert.equal(imagesApproved.stage, 'images_approved')
  assert.ok(imagesApproved.approvals.imagesAt)

  // Paid clip creation: exactly one multipart POST per shot with local storyboard upload.
  const clipsCreated = await videoStudio.generateClips({ projectId, confirmPaid: true })
  assert.equal(mock.state.videoCreates.length, shotCount)
  assert.equal(clipsCreated.tasks.length, shotCount)
  assert.equal(clipsCreated.stage, 'clips_in_progress')
  const createdByShot = new Map(clipsCreated.tasks.map(task => [task.shotId, task]))
  for (const task of clipsCreated.tasks) {
    const shot = clipsCreated.shots.find(item => item.id === task.shotId)
    assert.ok(shot)
    assert.equal(task.status, 'queued')
    assert.match(task.providerTaskId, /^prov-\d+$/)
    assert.equal(task.mode, 'image_to_video')
    assert.equal(task.model, 'muse-video-2.0')
    assert.equal(task.duration, shot.duration)
    assert.equal(task.estimatedCostUsd, Math.round(shot.duration * 0.15 * 100) / 100)
    assert.ok(task.prompt.includes('@Image1'))
    assert.ok(task.prompt.includes('无字幕'))
    assert.equal(task.prompt, shot.videoPrompt)
    assert.equal(shot.clip.status, 'queued')
    assert.equal(shot.clip.taskRecordId, task.id)
    assert.equal(shot.clip.mode, 'image_to_video')
    assert.equal(shot.clip.prompt, shot.videoPrompt)
  }
  const creates = mock.state.videoCreates.slice()
  assert.equal(new Set(creates.map(call => call.taskId)).size, shotCount, 'each POST must create a new provider task id')
  const seenFiles = new Set()
  for (const call of creates) {
    assert.equal(call.headers.authorization, `Bearer ${KEY_VIDEO}`)
    assert.match(call.contentType, /^multipart\/form-data; boundary=/)
    assert.match(call.latin1, /name="model"\r\n\r\nmuse-video-2\.0/)
    assert.match(call.latin1, /name="duration"\r\n\r\n\d+/)
    assert.match(call.latin1, /name="aspect_ratio"\r\n\r\n16:9/)
    assert.match(call.latin1, /name="resolution"\r\n\r\n720p/)
    assert.match(call.latin1, /name="images"; filename="shot-\d+-first\.png"\r\nContent-Type: image\/png/)
    assert.equal((call.latin1.match(/name="images"/g) || []).length, 1, 'storyboard must be uploaded once as a local file')
    assert.equal(call.json, null, 'multipart request must not be JSON')
    assert.ok(call.raw.includes(fixtures.pngBytes), 'multipart body must contain the local storyboard PNG bytes')
    assert.ok(call.latin1.includes('@Image1'))
    const filename = /name="images"; filename="([^"]+)"/.exec(call.latin1)?.[1]
    assert.ok(filename)
    seenFiles.add(filename)
  }
  assert.equal(seenFiles.size, shotCount)

  // waitForProjectClips downloads clips to clips/, records media, fills edit.clips and shot.clip.
  const clipsWait = await videoStudio.waitForProjectClips({ projectId, intervalMs: 500, timeoutSeconds: 20 })
  assert.equal(clipsWait.timedOut, false)
  const clipsReady = clipsWait.project
  assert.equal(clipsReady.stage, 'clips_ready')
  assert.equal(mock.state.videoCreates.length, shotCount, 'polling must not create extra paid tasks')
  for (const shot of clipsReady.shots) {
    assert.equal(shot.clip.status, 'ready')
    assert.equal(shot.clip.stale, false)
    assert.equal(shot.clip.mode, 'image_to_video')
    assert.ok(shot.clip.mediaId)
    assert.equal(shot.clip.taskRecordId, createdByShot.get(shot.id).id)
    const media = clipsReady.media.find(item => item.id === shot.clip.mediaId)
    assert.ok(media, 'clip media record must exist')
    assert.equal(media.kind, 'video')
    assert.equal(media.role, 'clip')
    assert.ok(media.file.startsWith('clips/'))
    assert.equal(media.mime, 'video/mp4')
    assert.equal(media.hasAudio, true)
    const clipPath = join(clipsReady.folder, media.file)
    assertInside(join(clipsReady.folder, 'clips'), clipPath, 'downloaded clip')
    assert.equal(existsSync(clipPath), true)
    assert.deepEqual(await fs.readFile(clipPath), fixtures.mp4Bytes, 'downloaded clip must equal /content bytes')
    assert.ok(media.duration > 1.8 && media.duration < 2.2)
    originalClipIds.set(shot.id, media.id)
  }
  assert.equal(clipsReady.edit.clips.length, shotCount)
  for (const clip of clipsReady.edit.clips) {
    assert.ok(clip.id.startsWith('clip-'))
    assert.ok(clipsReady.shots.some(shot => shot.id === clip.shotId))
    assert.ok(clipsReady.media.some(item => item.id === clip.mediaId))
    assert.equal(clip.mediaId, originalClipIds.get(clip.shotId))
    assert.equal(clip.start, 0)
    assert.equal(clip.duration, null)
    assert.equal(clip.speed, 1)
  }
  for (const task of clipsReady.tasks) {
    assert.equal(task.status, 'completed')
    assert.equal(task.progress, 100)
    assert.equal(task.deliveryStatus, 'ready')
    assert.ok(task.outputFile.startsWith('clips/'))
    assert.ok(task.outputPath.startsWith(resolve(clipsReady.folder) + sep))
    assertInside(clipsReady.folder, task.outputPath, 'clip task output')
    assert.equal(existsSync(task.outputPath), true)
    assert.equal(basename(task.outputPath), task.outputFile.split('/').pop())
    assert.ok(task.mediaId)
    assert.equal(mock.state.tasks.get(task.providerTaskId).polls, 2)
  }
  assert.equal(mock.state.videoPolls.length, shotCount * 2)
  assert.equal(mock.state.videoContentCalls.length, shotCount)
  assertVideoAuth(mock.state)
  assertNoSecrets(clipsReady, 'clips-ready project')

  // First render: new MP4 under <project>/final, probed video+audio, duration ~ shots * fixture.
  const first = await videoStudio.renderProject({ projectId })
  assert.ok(first.render)
  assert.equal(first.project.stage, 'rendered')
  assert.equal(first.project.renders.length, 1)
  assert.equal(first.project.latestRenderId, first.render.id)
  assert.equal(first.project.renders[0].id, first.render.id)
  assert.equal(first.render.clipCount, shotCount)
  assert.equal(first.render.audioTrackCount, 0)
  assert.equal(first.render.subtitleCueCount, 0)
  assert.equal(first.render.clips.length, shotCount)
  assert.equal(first.render.width, 1280)
  assert.equal(first.render.height, 720)
  const firstPath = first.render.outputPath
  assert.ok(firstPath.startsWith(join(first.project.folder, 'final') + sep))
  assertInside(join(first.project.folder, 'final'), firstPath, 'first render output')
  assert.equal(existsSync(firstPath), true)
  assert.ok(first.render.file.startsWith('final/'))
  assert.equal(first.render.url, `/ph-image/video-file/${projectId}/${first.render.mediaId}`)
  const renderMedia = first.project.media.find(item => item.id === first.render.mediaId)
  assert.ok(renderMedia)
  assert.equal(renderMedia.kind, 'video')
  assert.equal(renderMedia.role, 'render')
  assert.equal(renderMedia.file, first.render.file)
  assert.equal(renderMedia.hasAudio, true)
  const firstInfo = await probeMedia(firstPath)
  assert.equal(firstInfo.hasVideo, true)
  assert.equal(firstInfo.hasAudio, true)
  assert.equal(firstInfo.width, 1280)
  assert.equal(firstInfo.height, 720)
  const expectedSceneDuration = shotCount * 2 - (shotCount - 1) * 0.5
  assert.ok(
    Math.abs(firstInfo.duration - expectedSceneDuration) < 0.5,
    `render duration ${firstInfo.duration} should be about ${expectedSceneDuration}s after scene dissolves`,
  )

  // Second render: distinct file, previous preserved, no new video POSTs.
  const second = await videoStudio.renderProject({ projectId })
  assert.notEqual(second.render.id, first.render.id)
  assert.notEqual(second.render.outputPath, firstPath)
  assert.equal(existsSync(firstPath), true, 'earlier render must not be overwritten')
  assert.equal(existsSync(second.render.outputPath), true)
  assert.ok(second.render.outputPath.startsWith(join(second.project.folder, 'final') + sep))
  assert.equal(second.project.renders.length, 2)
  assert.equal(second.project.latestRenderId, second.render.id)
  assert.equal(second.project.stage, 'rendered')
  assert.equal(mock.state.videoCreates.length, shotCount, 'rendering must not create paid video tasks')
  assert.equal((await fs.readdir(join(second.project.folder, 'final'))).length, 2)
  assertVideoAuth(mock.state)
  assertNoSecrets(second.project, 'rendered project')
  assertNoSecrets(second.project.tasks, 'rendered project tasks')
  assertNoSecrets(second.render, 'render record')
})

test('timeline editing (trim, speed, transition, subtitles, reorder, audio update/remove) and TTS voiceover render a new final file', async t => {
  const { videoStudio, mock } = await setup(t)
  const clipsReady = await clipsReadyProject(videoStudio)
  const projectId = clipsReady.id
  assert.ok(clipsReady.shots.length >= 2)
  assert.ok(clipsReady.shots[0].dialogue.length > 0)
  const firstShot = clipsReady.shots[0]
  const secondShot = clipsReady.shots[1]
  const firstClip = clipsReady.edit.clips.find(clip => clip.shotId === firstShot.id)
  const secondClip = clipsReady.edit.clips.find(clip => clip.shotId === secondShot.id)
  assert.ok(firstClip)
  assert.ok(secondClip)
  const createsAfterClips = mock.state.videoCreates.length
  const speechBefore = mock.state.speechCalls.length

  // Voiceover requires explicit payment confirmation and makes no speech call.
  await expectImageError(
    () => videoStudio.generateVoiceover({ projectId, text: '旁白测试文本' }),
    'PAYMENT_CONFIRMATION_REQUIRED',
    /confirmPaid=true/,
  )
  assert.equal(mock.state.speechCalls.length, speechBefore)

  const voice = await videoStudio.generateVoiceover({ projectId, text: '旁白测试文本', voice: 'alloy', start: 0.2, confirmPaid: true })
  assert.equal(mock.state.speechCalls.length, speechBefore + 1)
  const speechCall = mock.state.speechCalls.at(-1)
  assert.equal(speechCall.headers.authorization, `Bearer ${KEY_VIDEO}`)
  assert.deepEqual(speechCall.json, { model: 'tts-1', voice: 'alloy', input: '旁白测试文本', response_format: 'mp3' })
  assert.equal(voice.media.kind, 'audio')
  assert.equal(voice.media.role, 'voiceover')
  assert.equal(voice.media.mime, 'audio/mpeg')
  assert.ok(voice.media.file.startsWith('audio/voiceover-'))
  assert.equal(voice.media.tts.model, 'tts-1')
  assert.equal(voice.media.tts.voice, 'alloy')
  assert.ok(Math.abs(voice.media.duration - 1.541) < 0.25)
  const voiceFile = join(voice.project.folder, voice.media.file)
  assertInside(join(voice.project.folder, 'audio'), voiceFile, 'voiceover file')
  assert.equal(existsSync(voiceFile), true)
  assert.deepEqual(await fs.readFile(voiceFile), fixtures.mp3Bytes)
  const voiceMedia = voice.project.media.find(item => item.id === voice.media.id)
  assert.ok(voiceMedia)
  assert.equal(voiceMedia.role, 'voiceover')
  const voiceTrack = voice.project.edit.audioTracks.find(track => track.id === voice.trackId)
  assert.ok(voiceTrack)
  assert.equal(voiceTrack.kind, 'voiceover')
  assert.equal(voiceTrack.mediaId, voice.media.id)
  assert.equal(voiceTrack.title, '配音 alloy')
  assert.equal(voiceTrack.start, 0.2)
  assert.equal(voiceTrack.volume, 1)
  assert.equal(voiceTrack.loop, false)
  assert.ok(voice.project.edit.revision > clipsReady.edit.revision)
  assert.equal(mock.state.videoCreates.length, createsAfterClips, 'TTS must not create video tasks')
  assertNoSecrets(voice, 'voiceover result')

  // Second voiceover: TTS again; the second track is removed through remove_audio while the first remains.
  const extraVoice = await videoStudio.generateVoiceover({ projectId, text: '第二段旁白', confirmPaid: true })
  assert.equal(mock.state.speechCalls.length, speechBefore + 2)
  assert.equal(extraVoice.project.edit.audioTracks.length, 2)
  assert.ok(extraVoice.trackId)

  // 带角色、情绪说明与语速的配音会把 instructions/speed 转发给 /audio/speech 并记录到媒体的 tts 元数据。
  const styledVoice = await videoStudio.generateVoiceover({
    projectId,
    text: '别丧啦！看我的——柔软魔法，登场！',
    voice: 'nova',
    model: 'gpt-4o-mini-tts',
    speaker: '鲸鱼女仆',
    instructions: '元气俏皮的少女音，兴奋上扬、尾音轻快',
    speed: 1.15,
    start: 0.5,
    confirmPaid: true,
  })
  assert.equal(mock.state.speechCalls.length, speechBefore + 3)
  assert.deepEqual(mock.state.speechCalls.at(-1).json, {
    model: 'gpt-4o-mini-tts',
    voice: 'nova',
    input: '别丧啦！看我的——柔软魔法，登场！',
    response_format: 'mp3',
    speed: 1.15,
    instructions: '元气俏皮的少女音，兴奋上扬、尾音轻快',
  })
  assert.equal(styledVoice.media.tts.model, 'gpt-4o-mini-tts')
  assert.equal(styledVoice.media.tts.voice, 'nova')
  assert.equal(styledVoice.media.tts.speaker, '鲸鱼女仆')
  assert.equal(styledVoice.media.tts.instructions, '元气俏皮的少女音，兴奋上扬、尾音轻快')
  assert.equal(styledVoice.media.tts.speed, 1.15)
  const styledTrack = styledVoice.project.edit.audioTracks.find(track => track.id === styledVoice.trackId)
  assert.equal(styledTrack.title, '鲸鱼女仆 · nova')
  assert.equal(styledTrack.start, 0.5)
  await expectImageError(
    () => videoStudio.generateVoiceover({ projectId, text: '语速错误', speed: 9, confirmPaid: true }),
    'INVALID_REQUEST',
    /0\.25–4/,
  )

  // Edit: trim + speed + fade transition + script subtitles + update voiceover + remove track + reorder, render:true.
  const edited = await videoStudio.editProject({
    projectId,
    operations: [
      { op: 'trim', clipId: firstClip.id, start: 0, duration: 0.6 },
      { op: 'speed', clipId: firstClip.id, speed: 1.5 },
      { op: 'set_transition', type: 'fade', duration: 0.3, color: 'black' },
      { op: 'set_subtitles', fromScript: true },
      { op: 'update_audio', trackId: voice.trackId, volume: 0.8, start: 0.1, fadeIn: 0.1, fadeOut: 0.2 },
      { op: 'remove_audio', trackId: extraVoice.trackId },
      { op: 'remove_audio', trackId: styledVoice.trackId },
      { op: 'reorder_clips', clipIds: [secondClip.id, firstClip.id] },
    ],
    render: true,
  })
  assert.ok(edited.render)
  const project2 = edited.project
  assert.deepEqual(project2.edit.clips.map(clip => clip.id), [secondClip.id, firstClip.id])
  assert.equal(project2.edit.clips.length, 2)
  const trimmedAfter = project2.edit.clips.find(clip => clip.id === firstClip.id)
  assert.ok(trimmedAfter)
  assert.equal(trimmedAfter.start, 0)
  assert.equal(trimmedAfter.duration, 0.6)
  assert.equal(trimmedAfter.speed, 1.5)
  assert.equal(project2.edit.transition.type, 'fade')
  assert.equal(project2.edit.transition.duration, 0.3)
  assert.equal(project2.edit.transition.color, 'black')
  assert.equal(project2.edit.subtitles.enabled, true)
  assert.equal(project2.edit.subtitles.source, 'script')
  assert.equal(project2.edit.audioTracks.length, 1)
  assert.equal(project2.edit.audioTracks.some(track => track.id === extraVoice.trackId), false)
  assert.equal(project2.edit.audioTracks.some(track => track.id === styledVoice.trackId), false)
  const updatedVoice = project2.edit.audioTracks.find(track => track.id === voice.trackId)
  assert.ok(updatedVoice)
  assert.equal(updatedVoice.kind, 'voiceover')
  assert.equal(updatedVoice.volume, 0.8)
  assert.equal(updatedVoice.start, 0.1)
  assert.equal(updatedVoice.fadeIn, 0.1)
  assert.equal(updatedVoice.fadeOut, 0.2)

  const render = edited.render
  assert.ok(render.audioTrackCount >= 1)
  assert.equal(render.audioTrackCount, 1)
  assert.ok(render.subtitleCueCount >= 1)
  assert.equal(render.subtitleCueCount, 2)
  assert.equal(render.clipCount, 2)
  assert.equal(render.clips.length, 2)
  assert.deepEqual(render.clips.map(item => item.clipId), [secondClip.id, firstClip.id])
  const trimmedRenderClip = render.clips.find(item => item.clipId === firstClip.id)
  assert.equal(trimmedRenderClip.start, 0)
  assert.equal(trimmedRenderClip.duration, 0.6)
  assert.equal(trimmedRenderClip.speed, 1.5)
  assert.equal(render.transition.type, 'fade')
  assert.equal(render.transition.duration, 0.3)
  assert.equal(project2.renders.length, 1)
  assert.equal(project2.latestRenderId, render.id)
  assert.equal(project2.stage, 'rendered')
  const finalDir = join(project2.folder, 'final')
  assert.ok(render.outputPath.startsWith(finalDir + sep))
  assertInside(finalDir, render.outputPath, 'edited render output')
  assert.equal(existsSync(render.outputPath), true)
  assert.equal(render.outputPath.endsWith('.mp4'), true)
  assert.deepEqual(await fs.readdir(finalDir), [basename(render.outputPath)], 'render must be a NEW file in final/')
  const info = await probeMedia(render.outputPath)
  assert.equal(info.hasVideo, true)
  assert.equal(info.hasAudio, true)
  assert.equal(info.width, 1280)
  assert.equal(info.height, 720)
  // 2.0s (second clip at 1x) + 0.4s (0.6s at 1.5x) ≈ 2.4s
  assert.ok(Math.abs(info.duration - 2.4) < 0.45, `edited render duration ${info.duration} should be about 2.4s`)
  // Project media paths stay inside the project folder.
  for (const media of project2.media) {
    assert.equal(media.file.includes('..'), false, `media path must stay relative: ${media.file}`)
    assertInside(project2.folder, join(project2.folder, media.file), `media ${media.id}`)
  }
  assert.equal(mock.state.videoCreates.length, createsAfterClips, 'editing/rendering must not create paid video tasks')
  assertVideoAuth(mock.state)
  assertNoSecrets(project2, 'edited project')
})

test('uploadMedia plus add_clip, add_audio, update_audio, replace_clip, remove_clip and remove_audio still render', async t => {
  const { videoStudio, mock } = await setup(t)
  const clipsReady = await clipsReadyProject(videoStudio)
  const projectId = clipsReady.id
  assert.ok(clipsReady.shots.length >= 2)
  const firstClip = clipsReady.edit.clips.find(clip => clip.shotId === clipsReady.shots[0].id)
  const secondClip = clipsReady.edit.clips.find(clip => clip.shotId === clipsReady.shots[1].id)
  assert.ok(firstClip)
  assert.ok(secondClip)
  const createsAfterClips = mock.state.videoCreates.length

  // Upload a local video and audio material via base64.
  const uploadedVideo = await videoStudio.uploadMedia({
    projectId,
    name: 'extra.mp4',
    data: fixtures.mp4Bytes.toString('base64'),
  })
  assert.equal(uploadedVideo.media.kind, 'video')
  assert.equal(uploadedVideo.media.role, 'upload')
  assert.equal(uploadedVideo.media.hasAudio, true)
  assert.ok(uploadedVideo.media.file.startsWith('inputs/'))
  assert.ok(Math.abs(uploadedVideo.media.duration - 2) < 0.2)
  const uploadedVideoFile = join(uploadedVideo.project.folder, uploadedVideo.media.file)
  assertInside(join(uploadedVideo.project.folder, 'inputs'), uploadedVideoFile, 'uploaded video')
  assert.equal(existsSync(uploadedVideoFile), true)
  assert.deepEqual(await fs.readFile(uploadedVideoFile), fixtures.mp4Bytes)

  const uploadedAudio = await videoStudio.uploadMedia({
    projectId,
    name: 'bgm.mp3',
    data: fixtures.mp3Bytes.toString('base64'),
  })
  assert.equal(uploadedAudio.media.kind, 'audio')
  assert.equal(uploadedAudio.media.role, 'upload')
  assert.equal(uploadedAudio.media.hasAudio, true)
  assert.ok(uploadedAudio.media.file.startsWith('audio/'))
  assert.ok(Math.abs(uploadedAudio.media.duration - 1.541) < 0.25)
  const uploadedAudioFile = join(uploadedAudio.project.folder, uploadedAudio.media.file)
  assertInside(join(uploadedAudio.project.folder, 'audio'), uploadedAudioFile, 'uploaded audio')
  assert.equal(existsSync(uploadedAudioFile), true)
  assert.deepEqual(await fs.readFile(uploadedAudioFile), fixtures.mp3Bytes)

  // Edit 1: add_clip + add_audio (bgm and sfx) using uploaded materials.
  const edited1 = await videoStudio.editProject({
    projectId,
    operations: [
      { op: 'add_clip', mediaId: uploadedVideo.media.id, title: '上传片段', insertAt: 0 },
      { op: 'add_audio', mediaId: uploadedAudio.media.id, kind: 'bgm', title: '背景音乐', volume: 0.3, start: 0 },
      { op: 'add_audio', mediaId: uploadedAudio.media.id, kind: 'sfx', title: '音效', volume: 0.4, start: 0.1 },
    ],
  })
  assert.equal(edited1.render, null)
  const project1 = edited1.project
  assert.equal(project1.edit.clips.length, 3)
  const extraClip = project1.edit.clips[0]
  assert.equal(extraClip.title, '上传片段')
  assert.equal(extraClip.shotId, null)
  assert.equal(extraClip.mediaId, uploadedVideo.media.id)
  assert.equal(extraClip.speed, 1)
  assert.equal(project1.edit.clips[1].id, firstClip.id)
  assert.equal(project1.edit.clips[2].id, secondClip.id)
  assert.equal(project1.edit.audioTracks.length, 2)
  const bgmTrack = project1.edit.audioTracks.find(track => track.kind === 'bgm')
  const sfxTrack = project1.edit.audioTracks.find(track => track.kind === 'sfx')
  assert.ok(bgmTrack)
  assert.ok(sfxTrack)
  assert.equal(bgmTrack.title, '背景音乐')
  assert.equal(bgmTrack.mediaId, uploadedAudio.media.id)
  assert.equal(bgmTrack.volume, 0.3)
  assert.equal(bgmTrack.start, 0)
  assert.equal(bgmTrack.loop, false)
  assert.equal(sfxTrack.title, '音效')
  assert.equal(sfxTrack.volume, 0.4)
  assert.equal(sfxTrack.start, 0.1)
  assert.notEqual(bgmTrack.id, sfxTrack.id)

  // Edit 2: update_audio, remove_audio, replace_clip, remove_clip, reorder_clips then render.
  const edited2 = await videoStudio.editProject({
    projectId,
    operations: [
      { op: 'update_audio', trackId: bgmTrack.id, volume: 0.5, start: 0.2, fadeIn: 0.1, fadeOut: 0.2 },
      { op: 'remove_audio', trackId: sfxTrack.id },
      { op: 'replace_clip', clipId: extraClip.id, mediaId: uploadedVideo.media.id, start: 0, duration: 1, speed: 1 },
      { op: 'remove_clip', clipId: secondClip.id },
      { op: 'reorder_clips', clipIds: [firstClip.id, extraClip.id] },
    ],
    render: true,
  })
  assert.ok(edited2.render)
  const project2 = edited2.project
  assert.deepEqual(project2.edit.clips.map(clip => clip.id), [firstClip.id, extraClip.id])
  assert.equal(project2.edit.clips.length, 2)
  const replaced = project2.edit.clips.find(clip => clip.id === extraClip.id)
  assert.ok(replaced)
  assert.equal(replaced.mediaId, uploadedVideo.media.id)
  assert.equal(replaced.start, 0)
  assert.equal(replaced.duration, 1)
  assert.equal(replaced.speed, 1)
  assert.equal(project2.edit.audioTracks.length, 1)
  assert.equal(project2.edit.audioTracks.some(track => track.id === sfxTrack.id), false)
  const updatedBgm = project2.edit.audioTracks.find(track => track.id === bgmTrack.id)
  assert.ok(updatedBgm)
  assert.equal(updatedBgm.volume, 0.5)
  assert.equal(updatedBgm.start, 0.2)
  assert.equal(updatedBgm.fadeIn, 0.1)
  assert.equal(updatedBgm.fadeOut, 0.2)

  const render = edited2.render
  assert.equal(render.audioTrackCount, 1)
  assert.equal(render.subtitleCueCount, 0)
  assert.equal(render.clipCount, 2)
  assert.deepEqual(render.clips.map(item => item.clipId), [firstClip.id, extraClip.id])
  const replacedRenderClip = render.clips.find(item => item.clipId === extraClip.id)
  assert.equal(replacedRenderClip.start, 0)
  assert.equal(replacedRenderClip.duration, 1)
  assert.equal(replacedRenderClip.speed, 1)
  assert.equal(project2.renders.length, 1)
  assert.equal(project2.latestRenderId, render.id)
  assert.equal(project2.stage, 'rendered')
  const finalDir = join(project2.folder, 'final')
  assert.ok(render.outputPath.startsWith(finalDir + sep))
  assertInside(finalDir, render.outputPath, 'media-op render output')
  assert.equal(existsSync(render.outputPath), true)
  assert.deepEqual(await fs.readdir(finalDir), [basename(render.outputPath)], 'render must be a NEW file in final/')
  const info = await probeMedia(render.outputPath)
  assert.equal(info.hasVideo, true)
  assert.equal(info.hasAudio, true)
  assert.equal(info.width, 1280)
  assert.equal(info.height, 720)
  // 2.0s first clip + 1.0s replaced clip minus the shot's 0.5s dissolve = ~2.5s
  assert.ok(Math.abs(info.duration - 2.5) < 0.45, `media-op render duration ${info.duration} should be about 2.5s`)
  for (const media of project2.media) {
    assert.equal(media.file.includes('..'), false, `media path must stay relative: ${media.file}`)
    assertInside(project2.folder, join(project2.folder, media.file), `media ${media.id}`)
  }
  assert.equal(mock.state.videoCreates.length, createsAfterClips, 'editing/rendering must not create paid video tasks')
  assertVideoAuth(mock.state)
  assertNoSecrets(project2, 'media-op edited project')
})

test('saving a modified script resets approvals and marks changed shots stale; stale images block image approval', async t => {
  const { videoStudio, mock } = await setup(t)
  const clipsReady = await clipsReadyProject(videoStudio)
  const projectId = clipsReady.id
  const rendered = await videoStudio.renderProject({ projectId })
  assert.equal(rendered.project.stage, 'rendered')
  const before = rendered.project
  const originalShot = before.shots[0]
  assert.ok(originalShot)
  const beforeClip = originalShot.clip
  const beforeClipTask = before.tasks.find(task => task.id === beforeClip.taskRecordId)
  assert.ok(beforeClipTask)
  const untouchedShots = before.shots.filter(shot => shot.id !== originalShot.id)
  assert.ok(untouchedShots.length >= 1)

  // Modify the first shot text and drop its prompts so they are recompiled from the new text.
  const script = JSON.parse(JSON.stringify(before.script))
  const target = script.scenes.flatMap(scene => scene.shots).find(shot => shot.id === originalShot.id)
  assert.ok(target)
  const originalImagePrompt = target.imagePrompt
  const originalVideoPrompt = target.videoPrompt
  target.summary = '暴雨倾盆，林夏逆着人流冲向山顶，雨水顺着衣襟往下淌。'
  target.subjectAction = '暴雨中林夏奋力冲向山顶，水花四溅，远处闪电照亮山脊'
  target.vfx = ''
  delete target.imagePrompt
  delete target.videoPrompt

  const imageCallsBefore = mock.state.imageCalls.length
  const videoCreatesBefore = mock.state.videoCreates.length
  const saved = await videoStudio.saveScript({ projectId, script })
  assert.equal(saved.approvals.scriptAt, null)
  assert.equal(saved.approvals.imagesAt, null)
  assert.equal(saved.script.approvedAt ?? null, null)
  assert.equal(saved.stage, 'draft')
  assert.equal(saved.latestRenderId, before.latestRenderId)

  const changed = saved.shots.find(shot => shot.id === originalShot.id)
  assert.ok(changed)
  assert.notEqual(changed.imagePrompt, originalImagePrompt)
  assert.notEqual(changed.videoPrompt, originalVideoPrompt)
  assert.equal(changed.image.status, 'ready')
  assert.equal(changed.image.stale, true)
  assert.equal(changed.clip.status, 'ready')
  assert.equal(changed.clip.stale, true)
  for (const shot of saved.shots.filter(item => item.id !== originalShot.id)) {
    assert.equal(shot.image.stale, false, 'unchanged shots must not be marked stale')
    assert.equal(shot.clip.stale, false, 'unchanged shots must not be marked stale')
  }
  const disk = JSON.parse(await fs.readFile(join(saved.folder, 'project.json'), 'utf8'))
  assert.equal(disk.approvals.scriptAt, null)
  assert.equal(disk.approvals.imagesAt, null)
  assertNoSecrets(saved, 'project after script edit')

  // Image approval requires an approved script first.
  await expectImageError(() => videoStudio.approveImages({ projectId }), 'SCRIPT_NOT_APPROVED', /确认脚本/)

  // Re-approving the script is allowed, but stale images still block approveImages.
  const scriptApproved = await videoStudio.approveScript({ projectId })
  assert.ok(scriptApproved.approvals.scriptAt)
  assert.equal(scriptApproved.approvals.imagesAt, null)
  assert.equal(scriptApproved.stage, 'script_approved')
  await expectImageError(() => videoStudio.approveImages({ projectId }), 'IMAGES_NOT_READY', new RegExp(originalShot.id))
  assert.equal(mock.state.imageCalls.length, imageCallsBefore)

  // Preview lists the stale shot as blocked and costs 0 when nothing can be generated.
  const preview = await videoStudio.previewProjectClips({ projectId })
  assert.ok(preview.blockers.includes('分镜图尚未确认'))
  assert.equal(preview.blockers.includes('脚本尚未确认'), false)
  const staleItem = preview.items.find(item => item.shotId === originalShot.id)
  assert.ok(staleItem)
  assert.equal(staleItem.action, 'blocked')
  assert.ok(staleItem.reasons.includes('image-not-ready'))
  assert.equal(staleItem.estimatedCostUsd, Math.round(originalShot.duration * 0.15 * 100) / 100)
  assert.equal(preview.totalDuration, 0)
  assert.equal(preview.totalEstimatedCostUsd, 0)
  assert.equal(mock.state.videoCreates.length, videoCreatesBefore)

  // Paid clip creation is still gated on image approval.
  await expectImageError(() => videoStudio.generateClips({ projectId, confirmPaid: true }), 'IMAGES_NOT_APPROVED', /确认分镜图片/)
  assert.equal(mock.state.videoCreates.length, videoCreatesBefore)

  // Regenerate only the stale storyboard, then image approval succeeds.
  await videoStudio.generateImages({ projectId, shotIds: [originalShot.id] })
  assert.equal(mock.state.imageCalls.length, imageCallsBefore + 1)
  assert.equal(mock.state.imageCalls.at(-1).json.model, 'gpt-image-1')
  const regenImages = await videoStudio.waitForProjectImages({ projectId, shotIds: [originalShot.id], intervalMs: 200, timeoutSeconds: 20 })
  assert.equal(regenImages.timedOut, false)
  const refreshedShot = regenImages.project.shots.find(shot => shot.id === originalShot.id)
  assert.equal(refreshedShot.image.status, 'ready')
  assert.equal(refreshedShot.image.stale, false)
  assert.notEqual(refreshedShot.image.assetId, originalShot.image.assetId)
  for (const shot of regenImages.project.shots.filter(item => item.id !== originalShot.id)) {
    assert.equal(shot.image.status, 'ready')
    assert.equal(shot.image.stale, false)
    assert.equal(shot.image.assetId, before.shots.find(item => item.id === shot.id).image.assetId)
  }
  const approvedAgain = await videoStudio.approveImages({ projectId })
  assert.ok(approvedAgain.approvals.imagesAt)
  assert.equal(approvedAgain.stage, 'images_approved')

  // Only the stale clip is regenerated; existing tasks stay untouched and no duplicate is created.
  const clipsRegenerated = await videoStudio.generateClips({ projectId, confirmPaid: true })
  assert.equal(mock.state.videoCreates.length, videoCreatesBefore + 1, 'only stale clips may create a new paid task')
  const newTask = clipsRegenerated.tasks.find(task => task.shotId === originalShot.id && task.id !== beforeClipTask.id)
  assert.ok(newTask)
  assert.match(newTask.providerTaskId, /^prov-\d+$/)
  assert.notEqual(newTask.providerTaskId, beforeClipTask.providerTaskId)
  assert.equal(clipsRegenerated.shots.find(shot => shot.id === originalShot.id).clip.status, 'queued')
  assert.equal(mock.state.videoCreates.filter(call => call.taskId === newTask.providerTaskId).length, 1)
  const regenClips = await videoStudio.waitForProjectClips({ projectId, intervalMs: 500, timeoutSeconds: 20 })
  assert.equal(regenClips.timedOut, false)
  const refreshedClip = regenClips.project.shots.find(shot => shot.id === originalShot.id)
  assert.equal(refreshedClip.clip.status, 'ready')
  assert.equal(refreshedClip.clip.stale, false)
  assert.notEqual(refreshedClip.clip.mediaId, beforeClip.mediaId)
  assert.equal(refreshedClip.clip.taskRecordId, newTask.id)
  for (const shot of untouchedShots) {
    const afterShot = regenClips.project.shots.find(item => item.id === shot.id)
    assert.equal(afterShot.clip.status, 'ready')
    assert.equal(afterShot.clip.stale, false)
    assert.equal(afterShot.clip.mediaId, shot.clip.mediaId, 'untouched clips must be reused')
  }
  assert.equal(mock.state.videoCreates.length, videoCreatesBefore + 1)
  // The fresh clip invalidates the old render; project returns to clips_ready.
  assert.equal(regenClips.project.stage, 'clips_ready')
  assert.notEqual(regenClips.project.latestRenderId, null)
  assertVideoAuth(mock.state)
  assertNoSecrets(regenClips.project, 'project after script edit recovery')
})

test('standalone generation gates payment, allows regeneration, uploads local materials and downloads to the video root', async t => {
  const { videoStudio, studio, mock, videoOut } = await setup(t)
  assert.equal(mock.state.videoCreates.length, 0)

  // Preview computes 4s * $0.15 = $0.60 without creating tasks.
  const preview = await videoStudio.previewStandalone({ sessionId: SESSION, prompt: '一只猫在窗台上看雨', duration: 4 })
  assert.equal(preview.mode, 'text_to_video')
  assert.equal(preview.duration, 4)
  assert.equal(preview.model, 'muse-video-2.0')
  assert.equal(preview.aspectRatio, '16:9')
  assert.equal(preview.resolution, '720p')
  assert.equal(preview.pricePerSecond, 0.15)
  assert.equal(preview.estimatedCostUsd, 0.6)
  assert.deepEqual(preview.assetCounts, { images: 0, videos: 0, audios: 0 })
  assert.ok(preview.prompt.includes('一只猫在窗台上看雨'))
  assert.equal(mock.state.videoCreates.length, 0)
  assert.equal(mock.state.videoPolls.length, 0)
  assert.equal(mock.state.videoContentCalls.length, 0)

  // Without confirmPaid nothing is created and no billable request is sent.
  await expectImageError(
    () => videoStudio.createStandaloneVideo({ sessionId: SESSION, prompt: '一只猫在窗台上看雨', duration: 4 }),
    'PAYMENT_CONFIRMATION_REQUIRED',
    /confirmPaid=true/,
  )
  assert.equal(mock.state.videoCreates.length, 0)

  // Two identical paid calls create two distinct tasks (regeneration is intentional).
  const textArgs = { sessionId: SESSION, prompt: '一只猫在窗台上看雨', duration: 4, confirmPaid: true }
  const first = await videoStudio.createStandaloneVideo(textArgs)
  const second = await videoStudio.createStandaloneVideo(textArgs)
  assert.equal(first.outcomeUnknown, false)
  assert.equal(second.outcomeUnknown, false)
  assert.equal(first.task.outputPath, '')
  assert.equal(second.task.outputPath, '')
  assert.equal(first.task.outputFile, '')
  assert.match(first.task.providerTaskId, /^prov-\d+$/)
  assert.match(second.task.providerTaskId, /^prov-\d+$/)
  assert.notEqual(first.task.id, second.task.id)
  assert.notEqual(first.task.providerTaskId, second.task.providerTaskId)
  assert.equal(first.task.status, 'queued')
  assert.equal(first.task.mode, 'text_to_video')
  assert.equal(first.task.duration, 4)
  assert.equal(first.task.estimatedCostUsd, 0.6)
  assert.equal(mock.state.videoCreates.length, 2)
  for (const call of mock.state.videoCreates) {
    assert.equal(call.headers.authorization, `Bearer ${KEY_VIDEO}`)
    assert.equal(call.contentType, 'application/json')
    const { prompt, ...rest } = call.json
    assert.deepEqual(rest, {
      model: 'muse-video-2.0',
      duration: 4,
      aspect_ratio: '16:9',
      resolution: '720p',
    })
    assert.ok(prompt.startsWith('一只猫在窗台上看雨'), 'standalone prompt must keep the user prompt')
    assert.ok(prompt.includes('【运动硬性要求】'), 'standalone prompt must require continuous motion')
  }

  // Generate two real image assets through ImageStudio (uses /v1/images/generations).
  const assetIds = []
  for (let i = 1; i <= 2; i++) {
    const started = await studio.startGeneration({ sessionId: SESSION, prompt: `standalone asset ${i}`, requestId: `standalone-asset-${i}`, n: 1 })
    const job = await studio.waitForJob(started.id)
    assert.equal(job.status, 'succeeded')
    const assetId = job.result.assetIds[0]
    assert.ok(assetId)
    assert.ok(studio.getAsset(assetId))
    assert.equal(studio.getAsset(assetId).sessionId, SESSION)
    assetIds.push(assetId)
  }
  assert.equal(mock.state.imageCalls.length, 2)
  for (const call of mock.state.imageCalls) {
    assert.equal(call.headers.authorization, `Bearer ${KEY_IMAGE}`)
    assert.equal(call.json.model, 'gpt-image-1')
  }

  // Local imageAssetIds: multipart upload of the generated asset and an appended @Image1 reference.
  const imageIndex = mock.state.videoCreates.length
  const imageTask = await videoStudio.createStandaloneVideo({
    sessionId: SESSION,
    prompt: '让参考图里的主体缓缓转头',
    duration: 4,
    imageAssetIds: [assetIds[0]],
    confirmPaid: true,
  })
  assert.equal(imageTask.task.mode, 'image_to_video')
  assert.equal(imageTask.task.status, 'queued')
  const imageCreate = mock.state.videoCreates[imageIndex]
  assert.equal(imageCreate.headers.authorization, `Bearer ${KEY_VIDEO}`)
  assert.match(imageCreate.contentType, /^multipart\/form-data; boundary=/)
  assert.equal(imageCreate.json, null)
  assert.match(imageCreate.latin1, /name="images"; filename="[^"]+\.png"\r\nContent-Type: image\/png/)
  assert.equal((imageCreate.latin1.match(/name="images"/g) || []).length, 1)
  assert.ok(imageCreate.raw.includes(fixtures.pngBytes), 'local image asset bytes must be uploaded')
  assert.match(imageCreate.utf8, /name="prompt"\r\n\r\n[\s\S]*?@Image1/)
  assert.ok(imageCreate.utf8.includes('为参考图片'))
  assert.ok(imageCreate.utf8.includes('让参考图里的主体缓缓转头'))

  // mode 'edit' with a local video path: guards local video_mode counting in multipart builds.
  const editIndex = mock.state.videoCreates.length
  const editTask = await videoStudio.createStandaloneVideo({
    sessionId: SESSION,
    prompt: '把画面调成暖色调',
    duration: 4,
    mode: 'edit',
    videoPaths: [fixtures.mp4],
    confirmPaid: true,
  })
  assert.equal(editTask.task.mode, 'edit')
  assert.equal(editTask.task.status, 'queued')
  const editCreate = mock.state.videoCreates[editIndex]
  assert.equal(editCreate.headers.authorization, `Bearer ${KEY_VIDEO}`)
  assert.match(editCreate.contentType, /^multipart\/form-data; boundary=/)
  assert.equal(editCreate.json, null)
  assert.match(editCreate.latin1, /name="video_mode"\r\n\r\nedit/)
  assert.match(editCreate.latin1, /name="videos"; filename="fixture\.mp4"\r\nContent-Type: video\/mp4/)
  assert.ok(editCreate.raw.includes(fixtures.mp4Bytes), 'local reference video bytes must be uploaded')
  assert.ok(editCreate.utf8.includes('@Video1'))
  assert.ok(editCreate.utf8.includes('定向编辑'))
  assert.ok(editCreate.utf8.includes('把画面调成暖色调'))

  // first_last with two local image assets: both uploaded, prompt references @Image1/@Image2.
  const firstLastIndex = mock.state.videoCreates.length
  const firstLastTask = await videoStudio.createStandaloneVideo({
    sessionId: SESSION,
    prompt: '从白昼缓缓过渡到夜晚',
    duration: 4,
    firstFrameAssetId: assetIds[0],
    lastFrameAssetId: assetIds[1],
    confirmPaid: true,
  })
  assert.equal(firstLastTask.task.mode, 'first_last')
  const firstLastCreate = mock.state.videoCreates[firstLastIndex]
  assert.match(firstLastCreate.contentType, /^multipart\/form-data; boundary=/)
  assert.equal((firstLastCreate.latin1.match(/name="images"; filename="[^"]+\.png"/g) || []).length, 2)
  assert.match(firstLastCreate.latin1, /filename="first-[^"]+\.png"/)
  assert.match(firstLastCreate.latin1, /filename="last-[^"]+\.png"/)
  assert.ok(firstLastCreate.utf8.includes('@Image1 为首帧，@Image2 为尾帧'))
  assert.equal(firstLastCreate.latin1.includes('name="video_mode"'), false)
  assert.equal(mock.state.videoCreates.length, 5)

  // Wait for all five tasks concurrently: each polls once (in_progress) then completes and downloads.
  const waits = await Promise.all([
    videoStudio.waitForStandaloneTask(first.task.id, { intervalMs: 500, timeoutSeconds: 20 }),
    videoStudio.waitForStandaloneTask(second.task.id, { intervalMs: 500, timeoutSeconds: 20 }),
    videoStudio.waitForStandaloneTask(imageTask.task.id, { intervalMs: 500, timeoutSeconds: 20 }),
    videoStudio.waitForStandaloneTask(editTask.task.id, { intervalMs: 500, timeoutSeconds: 20 }),
    videoStudio.waitForStandaloneTask(firstLastTask.task.id, { intervalMs: 500, timeoutSeconds: 20 }),
  ])
  for (const waited of waits) {
    assert.equal(waited.timedOut, false)
    assert.equal(waited.task.status, 'completed')
    assert.equal(waited.task.progress, 100)
    assert.equal(waited.task.deliveryStatus, 'ready')
    assert.equal(waited.task.outputFile.endsWith('.mp4'), true)
    assert.ok(waited.task.outputPath.endsWith('.mp4'))
    assert.equal(dirname(resolve(waited.task.outputPath)), resolve(videoOut), 'standalone outputs land in the video output root')
    assert.equal(basename(waited.task.outputPath), waited.task.outputFile)
    assert.equal(existsSync(waited.task.outputPath), true)
    assertNoSecrets(waited.task, 'standalone task')
  }
  const outputPaths = waits.map(waited => resolve(waited.task.outputPath))
  assert.equal(new Set(outputPaths).size, outputPaths.length, 'every standalone task gets its own output file')
  assert.ok(outputPaths.every(path => dirname(path) === resolve(videoOut)), 'outputs must not be nested inside a project folder')
  const textOut = waits[0].task.outputPath
  const secondOut = waits[1].task.outputPath
  assert.notEqual(resolve(textOut), resolve(secondOut))
  const textInfo = await probeMedia(textOut)
  assert.equal(textInfo.hasVideo, true)
  assert.equal(textInfo.hasAudio, true)
  assert.equal(textInfo.width, 320)
  assert.equal(textInfo.height, 180)
  assert.ok(Math.abs(textInfo.duration - 2) < 0.2)
  for (const waited of waits.slice(2)) {
    const info = await probeMedia(waited.task.outputPath)
    assert.equal(info.hasVideo, true, `downloaded file for ${waited.task.id} must be a playable MP4`)
    assert.equal(info.hasAudio, true)
  }

  // Each task was polled exactly twice, downloaded once, and no extra video POSTs were created.
  assert.equal(mock.state.videoCreates.length, 5)
  assert.equal(mock.state.videoContentCalls.length, 5)
  for (const waited of waits) {
    const record = mock.state.tasks.get(waited.task.providerTaskId)
    assert.equal(record.polls, 2)
  }
  const createdIds = mock.state.videoCreates.map(call => call.taskId)
  assert.equal(new Set(createdIds).size, 5, 'each POST must yield a fresh provider task id')
  assert.equal(waits[2].task.providerTaskId, createdIds[imageIndex])
  assert.equal(waits[3].task.providerTaskId, createdIds[editIndex])
  assert.equal(waits[4].task.providerTaskId, createdIds[firstLastIndex])
  assert.equal(mock.state.imageCalls.length, 2, 'tests must not trigger extra image generations')
  assert.equal(videoStudio.listProjects(SESSION).length, 0)
  assertVideoAuth(mock.state)
})

test('restart resumes in-progress project clips without duplicate paid tasks and surfaces failed provider status', async t => {
  const { videoStudio, studio, ctx, mock, cleanups } = await setup(t)
  const created = await createStoryProject(videoStudio, { title: '断点续传' })
  const projectId = created.id
  const shotCount = created.shots.length
  assert.ok(shotCount >= 2)

  const approved = await videoStudio.approveScript({ projectId })
  assert.equal(approved.stage, 'script_approved')
  await videoStudio.generateImages({ projectId })
  const imagesWait = await videoStudio.waitForProjectImages({ projectId, intervalMs: 200, timeoutSeconds: 20 })
  assert.equal(imagesWait.timedOut, false)
  const imagesApproved = await videoStudio.approveImages({ projectId })
  assert.equal(imagesApproved.stage, 'images_approved')

  const clipsCreated = await videoStudio.generateClips({ projectId, confirmPaid: true })
  assert.equal(clipsCreated.tasks.length, shotCount)
  assert.equal(mock.state.videoCreates.length, shotCount)
  assert.equal(mock.state.videoPolls.length, 0)

  // First sync poll records in_progress + providerTaskId and persists it.
  const synced = await videoStudio.getProject(projectId)
  assert.equal(synced.tasks.length, shotCount)
  for (const task of synced.tasks) {
    assert.equal(task.status, 'in_progress')
    assert.equal(task.progress, 50)
    assert.match(task.providerTaskId, /^prov-\d+$/)
    const shot = synced.shots.find(item => item.id === task.shotId)
    assert.ok(shot)
    assert.equal(shot.clip.status, 'in_progress')
    assert.equal(shot.clip.stale, false)
    assert.equal(shot.clip.taskRecordId, task.id)
  }
  assert.equal(synced.stage, 'clips_in_progress')
  assert.equal(mock.state.videoPolls.length, shotCount)
  assert.equal(mock.state.videoCreates.length, shotCount)
  const providerIds = synced.tasks.map(task => task.providerTaskId)
  const persistedFile = join(created.folder, 'project.json')
  const persisted = JSON.parse(await fs.readFile(persistedFile, 'utf8'))
  assert.equal(persisted.tasks.every(task => task.status === 'in_progress' && providerIds.includes(task.providerTaskId)), true)

  // Dispose the old VideoStudio writers and resume with a fresh instance on the same DSH_HOME.
  await videoStudio.dispose()
  const resumed = new VideoStudio(ctx, studio, { pluginVersion: '0.1.0', dshVersion: '0.3.0-rc.1' })
  cleanups.push(() => resumed.dispose())
  await resumed.init()
  const listed = resumed.listProjects(SESSION)
  assert.equal(listed.length, 1)
  assert.equal(listed[0].id, projectId)
  assert.equal(listed[0].stage, 'clips_in_progress')
  const loaded = await resumed.getProject(projectId, { sync: false })
  assert.equal(loaded.tasks.length, shotCount)
  assert.equal(loaded.tasks.every(task => task.status === 'in_progress' && providerIds.includes(task.providerTaskId)), true)
  assert.equal(loaded.shots.every(shot => shot.clip.status === 'in_progress'), true)

  // Concurrently: resume the in-progress project clips, and run a task whose provider reports failure.
  mock.state.nextTaskFinal = {
    status: 'failed',
    progress: 0,
    error: { code: 'CONTENT_POLICY', message: 'mock policy rejection' },
  }
  const failedCreate = await resumed.createStandaloneVideo({
    sessionId: SESSION,
    prompt: '会失败的生成',
    duration: 4,
    confirmPaid: true,
  })
  assert.match(failedCreate.task.providerTaskId, /^prov-\d+$/)
  assert.equal(mock.state.videoCreates.length, shotCount + 1)
  assert.equal(mock.state.tasks.get(failedCreate.task.providerTaskId).final.status, 'failed')

  const [clipsWait, failedWait] = await Promise.all([
    resumed.waitForProjectClips({ projectId, intervalMs: 500, timeoutSeconds: 20 }),
    resumed.waitForStandaloneTask(failedCreate.task.id, { intervalMs: 500, timeoutSeconds: 20 }),
  ])
  assert.equal(clipsWait.timedOut, false, 'resumed waitForProjectClips timed out')
  const resumedProject = clipsWait.project
  for (const shot of resumedProject.shots) {
    assert.equal(shot.clip.status, 'ready')
    assert.equal(shot.clip.stale, false)
    assert.ok(shot.clip.mediaId)
    const media = resumedProject.media.find(item => item.id === shot.clip.mediaId)
    assert.ok(media)
    assert.equal(media.kind, 'video')
    assert.equal(media.role, 'clip')
    assert.ok(media.file.startsWith('clips/'))
    const clipPath = join(resumedProject.folder, media.file)
    assertInside(join(resumedProject.folder, 'clips'), clipPath, 'resumed clip file')
    assert.equal(existsSync(clipPath), true)
    assert.deepEqual(await fs.readFile(clipPath), fixtures.mp4Bytes)
  }
  for (const task of resumedProject.tasks) {
    assert.equal(task.status, 'completed')
    assert.equal(task.progress, 100)
    assert.equal(task.deliveryStatus, 'ready')
    assert.ok(task.outputFile.startsWith('clips/'))
    assert.equal(existsSync(task.outputPath), true)
    assert.ok(providerIds.includes(task.providerTaskId))
    assert.equal(mock.state.tasks.get(task.providerTaskId).polls, 2, 'resumed task must be polled to completion exactly twice')
  }
  assert.equal(resumedProject.tasks.length, shotCount, 'no duplicate task records after restart')
  assert.equal(resumedProject.edit.clips.length, shotCount)
  assert.equal(resumedProject.renders.length, 0)
  assert.equal(resumedProject.stage, 'clips_ready')
  assert.equal(mock.state.videoCreates.length, shotCount + 1, 'resume must not create duplicate paid tasks; only the failed standalone task was added')
  assert.equal(resumedProject.tasks.some(task => task.providerTaskId === failedCreate.task.providerTaskId), false)

  // Failed provider status is surfaced with its error and creates no retry.
  assert.equal(failedWait.timedOut, false)
  assert.equal(failedWait.task.status, 'failed')
  assert.equal(failedWait.task.progress, 0)
  assert.deepEqual(failedWait.task.error, { code: 'CONTENT_POLICY', message: 'mock policy rejection' })
  assert.equal(failedWait.task.outputFile, '')
  assert.equal(failedWait.task.outputPath, '')
  assert.equal(failedWait.task.mediaId, null)
  assert.equal(mock.state.tasks.get(failedWait.task.providerTaskId).polls, 2)
  assert.equal(mock.state.videoCreates.length, shotCount + 1, 'a failed provider task must not trigger a retry create')
  assert.equal(mock.state.videoContentCalls.length, shotCount, 'failed task must not download content')
  const failedFetched = await resumed.getStandaloneTask(failedCreate.task.id)
  assert.equal(failedFetched.status, 'failed')
  assert.equal(failedFetched.error.code, 'CONTENT_POLICY')
  assert.equal(failedFetched.error.message, 'mock policy rejection')
  assert.equal(mock.state.videoCreates.length, shotCount + 1)

  assertVideoAuth(mock.state)
  assertNoSecrets(resumedProject, 'resumed project')
  assertNoSecrets(failedWait.task, 'failed standalone task')
  assertNoSecrets(failedFetched, 'failed standalone task refetch')
  assertInside(resumedProject.folder, persistedFile, 'persisted project file')
})

test('standalone video that is a still image with audio is rejected instead of delivered', async t => {
  const { videoStudio, mock, videoOut } = await setup(t)
  mock.state.contentQueue.push(fixtures.staticBytes)
  const started = await videoStudio.createStandaloneVideo({
    sessionId: SESSION,
    prompt: '一只鸟站在树枝上',
    duration: 4,
    confirmPaid: true,
  })
  const waited = await videoStudio.waitForStandaloneTask(started.task.id, { intervalMs: 500, timeoutSeconds: 20 })
  assert.equal(waited.timedOut, false, 'waitForStandaloneTask timed out')
  const task = waited.task
  assert.equal(task.status, 'failed')
  assert.equal(task.error.code, 'video_static_output')
  assert.equal(task.motion.static, true)
  assert.equal(task.outputFile, '', 'a static result must not be marked as a deliverable outputFile')
  assert.ok(task.outputPath.endsWith('.mp4'))
  assert.equal(dirname(resolve(task.outputPath)), resolve(videoOut))
  assert.equal(existsSync(task.outputPath), true, 'the rejected static file stays on disk for inspection')

  const callsBefore = mock.state.videoContentCalls.length
  const again = await videoStudio.getStandaloneTask(task.id)
  assert.equal(again.status, 'failed')
  assert.equal(again.error.code, 'video_static_output')
  assert.equal(mock.state.videoContentCalls.length, callsBefore, 'a rejected static standalone result must not be downloaded again')
  assert.equal(mock.state.videoCreates.length, 1, 'standalone rejection must not silently create another paid task')
})
