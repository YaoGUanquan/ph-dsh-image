import test, { before, after } from 'node:test'
import assert from 'node:assert/strict'
import http from 'node:http'
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { promises as fs } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { makePng, makeMockContext } from './helpers.js'
import { ImageStudio } from '../src/host/service.js'
import { VideoStudio } from '../src/host/video-service.js'
import { ImageError } from '../src/host/util.js'
import { probeMedia, resolveMediaTools, runFfmpeg } from '../src/host/media.js'

const KEY_IMAGE = 'sk-feedback-image-secret'
const KEY_VIDEO = 'sk-feedback-video-secret'
const SESSION = 'session-feedback'
// Two-paragraph story -> two shots; deliberately free of 主角/角色/人物/男主/女主 keywords.
const STORY = [
  '清晨的森林里薄雾流动，林夏背着行囊穿过石桥，她望向远方的山顶。“我们一定要在天黑前赶到。”她轻声说。',
  '黄昏时山顶忽然燃起大火，火焰映红天空，守卫大喊：“快撤！山体要崩塌了！”巨石滚落，尘土冲天。',
].join('\n')
// One-sentence story -> one shot, no character keywords.
const SHORT_STORY = '清晨的森林里薄雾流动，林夏背着行囊穿过石桥。'
const THREE_SCENE_STORY = [
  '清晨的森林里薄雾流动，林夏背着行囊穿过石桥。',
  '午后的山谷中溪水流淌，林夏坐在石头上休息。',
  '黄昏时山顶燃起篝火，林夏和同伴围坐取暖。',
].join('\n')

let fixtures = null

before(async () => {
  const tools = resolveMediaTools()
  assert.equal(tools.available, true, `bundled FFmpeg/FFprobe is required: ${tools.error}`)
  const dir = mkdtempSync(join(tmpdir(), 'ph-video-feedback-fixtures-'))
  const mp4 = join(dir, 'fixture.mp4')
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
  const info = await probeMedia(mp4)
  assert.equal(info.hasVideo, true)
  assert.equal(info.hasAudio, true)
  assert.ok(Math.abs(info.duration - 2) < 0.1)
  // 2 second still image with an audio track: the exact failure mode we must reject.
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
    mp4Bytes: readFileSync(mp4),
    staticMp4,
    staticBytes: readFileSync(staticMp4),
    png,
    pngBytes: png,
  }
})

after(() => {
  if (fixtures) rmSync(fixtures.dir, { recursive: true, force: true })
})

/* ------------------------------- mock server ------------------------------ */

async function startMock(assets) {
  const state = {
    imageCalls: [],
    editCallsLog: [],
    videoCreates: [],
    videoPolls: [],
    videoContentCalls: [],
    tasks: new Map(),
    nextTask: 0,
    videoCreateDelayMs: 0,
    videoCreateInFlight: 0,
    maxVideoCreateConcurrency: 0,
    // Outcomes consumed in creation order: the provider task for the next POST /v1/videos
    // returns this payload from its 2nd poll onward (default: completed).
    nextCreateOutcomes: [],
    // Content payloads consumed in download order; falls back to the animated fixture.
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
        sendJson(res, 200, { data: [{ id: 'gpt-image-1' }, { id: 'muse-video-2.0' }] })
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
      if (pathname === '/v1/images/edits' && method === 'POST') {
        state.editCallsLog.push({
          headers: req.headers,
          raw,
          utf8: raw.toString('utf8'),
          latin1: raw.toString('latin1'),
          contentType: String(req.headers['content-type'] || ''),
        })
        sendJson(res, 200, { data: [{ b64_json: assets.pngBytes.toString('base64'), revised_prompt: 'mock edit' }] })
        return
      }
      if (pathname === '/v1/videos' && method === 'POST') {
        state.videoCreateInFlight += 1
        state.maxVideoCreateConcurrency = Math.max(state.maxVideoCreateConcurrency, state.videoCreateInFlight)
        try {
          const contentType = String(req.headers['content-type'] || '')
          if (state.videoCreateDelayMs > 0) await new Promise(resolveDelay => setTimeout(resolveDelay, state.videoCreateDelayMs))
          let parsed = null
          if (contentType.includes('application/json')) {
            try {
              parsed = JSON.parse(raw.toString('utf8'))
            } catch {}
          }
          state.nextTask += 1
          const id = `prov-${state.nextTask}`
          state.tasks.set(id, { polls: 0, outcome: state.nextCreateOutcomes.shift() || null })
          state.videoCreates.push({
            headers: req.headers,
            contentType,
            raw,
            utf8: raw.toString('utf8'),
            json: parsed,
            taskId: id,
          })
          sendJson(res, 200, { id, object: 'video', model: 'muse-video-2.0', status: 'queued', progress: 0 })
        } finally {
          state.videoCreateInFlight -= 1
        }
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
        const outcome = task.outcome || { status: 'completed', progress: 100, delivery_status: 'ready' }
        sendJson(res, 200, { id: taskId, object: 'video', model: 'muse-video-2.0', ...outcome })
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
  const home = mkdtempSync(join(tmpdir(), 'ph-video-feedback-'))
  const imageOut = join(home, 'image-out')
  const videoOut = join(home, 'video-out')
  const previousHome = process.env.DSH_HOME
  process.env.DSH_HOME = home
  const mock = await startMock(fixtures)
  let studio = null
  let videoStudio = null
  t.after(async () => {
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
  // makeMockContext keeps a single credential record and ignores the key, which would let the
  // video key overwrite the image key. Real DSH credentials are per key, so keep one record per key.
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
  return { home, imageOut, videoOut, mock, ctx, studio, videoStudio }
}

function expectError(fn, code, pattern) {
  return assert.rejects(fn, error => {
    assert.ok(error instanceof ImageError, `expected ImageError ${code}, got ${error?.name}: ${error?.message}`)
    assert.equal(error.code, code, `unexpected error code ${error.code}: ${error.message}`)
    if (pattern) assert.match(error.message, pattern)
    return true
  })
}

function assertNoSecrets(value, label = 'value') {
  const serialized = JSON.stringify(value)
  assert.ok(typeof serialized === 'string', `${label} must be serializable`)
  assert.equal(serialized.includes(KEY_IMAGE), false, `${label} must not contain the image API key`)
  assert.equal(serialized.includes(KEY_VIDEO), false, `${label} must not contain the video API key`)
}

async function createStudioAsset(studio, prompt, requestId) {
  const started = await studio.startGeneration({ sessionId: SESSION, prompt, requestId })
  const job = await studio.waitForJob(started.id)
  assert.equal(job.status, 'succeeded', `fixture studio asset generation failed: ${job.error?.message || ''}`)
  const assetId = job.result.assetIds[0]
  const asset = studio.getAsset(assetId)
  assert.ok(asset, 'fixture studio asset must exist')
  return asset
}

test('knowledge enriches auto drafts; list summaries skip media and timeline expansion', async t => {
  const { videoStudio } = await setup(t)
  const input = { sessionId: SESSION, title: '厨房收纳', videoType: 'ecommerce', sourceText: '商品展示：收纳盒。', targetDuration: 15 }
  const draft = await videoStudio.createProject(input)
  assert.ok(draft.knowledge.matches.length)
  assert.ok(draft.knowledge.candidates.length)
  assert.equal(draft.shots.length, 1)
  assert.ok(draft.shots[0].videoPrompt.includes(draft.knowledge.prompt))
  assert.ok((await videoStudio.knowledgeStore.get()).history.includes(draft.knowledge.matches[0].id))
  await videoStudio.knowledgeStore.save({ settings: { enabled: false } })
  assert.equal((await videoStudio.createProject(input)).knowledge, null)
  videoStudio.publicProject = () => { throw new Error('unexpected detail expansion') }
  const row = videoStudio.listProjects(SESSION).find(item => item.id === draft.id)
  assert.deepEqual(row.summary, draft.summary)
  assert.equal(row.stage, draft.stage)
})

function sumDurations(project) {
  return project.shots.reduce((sum, shot) => sum + shot.duration, 0)
}

async function uploadFixturePng(videoStudio, projectId, name = 'storyboard.png') {
  const uploaded = await videoStudio.uploadMedia({ projectId, name, data: fixtures.pngBytes.toString('base64') })
  assert.equal(uploaded.media.kind, 'image')
  return uploaded
}

async function approvedThreeShotProject(videoStudio, title) {
  const created = await videoStudio.createProject({ sessionId: SESSION, title, sourceText: THREE_SCENE_STORY, targetDuration: 15 })
  assert.equal(created.shots.length, 3)
  await videoStudio.approveScript({ projectId: created.id })
  const board = await uploadFixturePng(videoStudio, created.id)
  for (const shot of created.shots) {
    await videoStudio.setShotImage({ projectId: created.id, shotId: shot.id, mediaId: board.media.id })
  }
  const approved = await videoStudio.approveImages({ projectId: created.id })
  assert.equal(approved.stage, 'images_approved')
  assert.equal(approved.shots.every(shot => shot.image.status === 'ready' && !shot.image.stale), true)
  return approved
}

async function approvedSingleShotProject(videoStudio, title) {
  const created = await videoStudio.createProject({ sessionId: SESSION, title, sourceText: SHORT_STORY })
  assert.equal(created.shots.length, 1)
  await videoStudio.approveScript({ projectId: created.id })
  const board = await uploadFixturePng(videoStudio, created.id)
  await videoStudio.setShotImage({ projectId: created.id, shotId: created.shots[0].id, mediaId: board.media.id })
  const approved = await videoStudio.approveImages({ projectId: created.id })
  assert.equal(approved.stage, 'images_approved')
  return approved
}

// Directly seed per-shot clip state to emulate: shot-1 ready, shot-2 failed, shot-3 in progress.
// Only shot-2 has a (failed) task record; the in-progress shot is a leftover clip status without a
// pending task record so waitForProjectClips only waits on the newly created retry task.
test('timeline audit reports repeats; continuation preview uses trimmed end without replacing storyboard', async t => {
  const { videoStudio } = await setup(t)
  const { id: projectId } = await videoStudio.createProject({ sessionId: SESSION, sourceText: '沿海岸一直向前走。', targetDuration: 39 })
  const { media } = await videoStudio.uploadMedia({ projectId, name: 'sample.mp4', data: fixtures.mp4Bytes.toString('base64') })
  const project = videoStudio.getMutable(projectId)
  const [first, second] = project.script.scenes.flatMap(scene => scene.shots)
  const duration = media.duration / 2
  project.edit.clips = [first, second].map((shot, i) => {
    shot.clip = { status: 'ready', mediaId: media.id, stale: false }
    return { id: `clip-${i}`, shotId: shot.id, mediaId: media.id, start: 0, duration, speed: 2 }
  })
  const report = await videoStudio.auditProject({ projectId })
  assert.equal(report.clipCount, 2)
  assert.equal(report.issues[0].kind, 'duplicate')
  const image = structuredClone(second.image)
  const result = await videoStudio.extractFrame({ projectId, continuationShotId: second.id })
  assert.equal(result.media.sourceTime, duration - 0.05)
  assert.deepEqual(second.image, image)
  await assert.rejects(videoStudio.extractFrame({ projectId, continuationShotId: first.id }), /续拍/)
})

async function seedFailedRetryState(videoStudio, projectId) {
  const view = await videoStudio.getProject(projectId, { sync: false })
  const [readyShot, failedShot, activeShot] = view.shots
  const uploaded = await videoStudio.uploadMedia({ projectId, name: 'ready-clip.mp4', data: fixtures.mp4Bytes.toString('base64') })
  assert.equal(uploaded.media.kind, 'video')
  const project = videoStudio.getMutable(projectId)
  const mutableShots = project.script.scenes.flatMap(scene => scene.shots)
  const mutableOf = id => mutableShots.find(shot => shot.id === id)
  const stamp = new Date().toISOString()
  mutableOf(readyShot.id).clip = {
    status: 'ready', taskRecordId: 'task-ready-1', mediaId: uploaded.media.id, mode: 'image_to_video',
    prompt: readyShot.videoPrompt, error: '', stale: false, startedAt: stamp, finishedAt: stamp,
  }
  mutableOf(failedShot.id).clip = {
    status: 'failed', taskRecordId: 'task-failed-2', mediaId: null, mode: 'image_to_video',
    prompt: failedShot.videoPrompt, error: '视频生成失败', stale: false, startedAt: stamp,
  }
  mutableOf(activeShot.id).clip = {
    status: 'in_progress', taskRecordId: 'task-active-3', mediaId: null, mode: 'image_to_video',
    prompt: activeShot.videoPrompt, error: '', stale: false, startedAt: stamp,
  }
  project.tasks.push({
    id: 'task-failed-2', shotId: failedShot.id, providerTaskId: 'prov-failed-2', status: 'failed', progress: 0,
    deliveryStatus: null, model: 'muse-video-2.0', prompt: failedShot.videoPrompt, duration: failedShot.duration,
    aspectRatio: '16:9', resolution: '720p', mode: 'image_to_video', estimatedCostUsd: 0.75,
    createdAt: stamp, updatedAt: stamp, error: { code: 'video_generation_failed', message: 'mock provider failure' },
    outcomeUnknown: false, downloadError: '', mediaId: null, outputFile: '', outputPath: '', downloadedAt: null,
  })
  await videoStudio.persist(project)
  return { readyShot, failedShot, activeShot, readyMediaId: uploaded.media.id }
}

function clipState(shot) {
  return { status: shot.clip.status, taskRecordId: shot.clip.taskRecordId, mediaId: shot.clip.mediaId, error: shot.clip.error }
}

// Decode a rendered video's first audio stream to mono 16-bit PCM and return its RMS (0..1).
async function audioRms(videoPath, label) {
  const pcmPath = join(fixtures.dir, `audio-${label}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}.pcm`)
  await runFfmpeg([
    '-hide_banner', '-loglevel', 'error', '-y',
    '-i', videoPath,
    '-vn', '-ac', '1', '-ar', '8000', '-f', 's16le', pcmPath,
  ])
  const buffer = await fs.readFile(pcmPath)
  await fs.rm(pcmPath, { force: true })
  const samples = Math.floor(buffer.length / 2)
  if (!samples) return 0
  let sum = 0
  for (let i = 0; i < samples; i++) {
    const value = buffer.readInt16LE(i * 2) / 32768
    sum += value * value
  }
  return Math.sqrt(sum / samples)
}

/* ---------------------------------- tests --------------------------------- */

test('custom project folder: exact folder, subdirs, mirror files, collision rejection, rename and delete semantics', async t => {
  const { videoStudio, home, videoOut } = await setup(t)

  // --- create into an exact custom folder (not managed, lives outside videoOutputDir) ---
  const customDir = join(home, 'custom-project-alpha')
  const created = await videoStudio.createProject({
    sessionId: SESSION,
    title: 'Custom Folder Project',
    sourceText: SHORT_STORY,
    folder: customDir,
  })
  assert.equal(created.folder, resolve(customDir), 'project must use the exact custom folder')
  assert.equal(created.managedFolder, false)
  assert.equal(created.outputDir, resolve(videoOut))
  for (const name of ['images', 'clips', 'audio', 'final', 'inputs', 'frames']) {
    const stat = await fs.stat(join(customDir, name)).catch(() => null)
    assert.ok(stat && stat.isDirectory(), `custom project folder must contain ${name}/`)
  }
  assert.equal(existsSync(join(customDir, 'project.json')), true, 'project.json must be persisted inside the custom folder')
  assert.equal(existsSync(join(customDir, 'script.json')), true, 'script.json must be persisted inside the custom folder')
  const disk = JSON.parse(await fs.readFile(join(customDir, 'project.json'), 'utf8'))
  assert.equal(disk.id, created.id)
  assert.equal(disk.title, 'Custom Folder Project')
  assert.equal(disk.folder, resolve(customDir))
  assert.equal(disk.managedFolder, false)
  const central = JSON.parse(await fs.readFile(videoStudio.projectFile(created.id), 'utf8'))
  assert.equal(central.id, created.id)
  assert.equal(central.folder, resolve(customDir))
  assertNoSecrets(created, 'created custom project')
  assertNoSecrets(disk, 'persisted project.json')

  // --- creating another project into the same folder must be rejected ---
  await expectError(
    () => videoStudio.createProject({ sessionId: SESSION, title: 'Intruder', sourceText: SHORT_STORY, folder: customDir }),
    'PROJECT_FOLDER_IN_USE',
    /已经被另一个视频项目使用/,
  )
  assert.equal(videoStudio.listProjects(SESSION).filter(p => p.id === created.id).length, 1)
  assert.deepEqual(JSON.parse(await fs.readFile(join(customDir, 'project.json'), 'utf8')).id, created.id, 'existing project.json must be untouched')

  // --- rename a custom-folder project: title + script.title change, folder stays ---
  const renamed = await videoStudio.renameProject({ projectId: created.id, title: 'Custom Renamed' })
  assert.equal(renamed.title, 'Custom Renamed')
  assert.equal(renamed.script.title, 'Custom Renamed')
  assert.equal(renamed.folder, resolve(customDir), 'custom folders must not be renamed/moved')
  assert.equal(existsSync(join(customDir, 'project.json')), true)
  assert.equal(JSON.parse(await fs.readFile(join(customDir, 'project.json'), 'utf8')).title, 'Custom Renamed')
  await expectError(
    () => videoStudio.renameProject({ projectId: created.id, title: '' }),
    'INVALID_REQUEST',
  )

  // --- delete requires explicit confirmation ---
  await expectError(() => videoStudio.deleteProject({ projectId: created.id }), 'CONFIRMATION_REQUIRED', /confirmDelete/)
  await expectError(() => videoStudio.deleteProject({ projectId: created.id, confirmDelete: false }), 'CONFIRMATION_REQUIRED')
  assert.equal(videoStudio.listProjects(SESSION).some(p => p.id === created.id), true, 'unconfirmed delete must keep the project')

  // --- refuse to delete while a task is active (simulated queued task record) ---
  const mutable = videoStudio.getMutable(created.id)
  mutable.tasks.push({ id: 'task-queued-fake', shotId: null, status: 'queued', providerTaskId: null, createdAt: new Date().toISOString() })
  await expectError(() => videoStudio.deleteProject({ projectId: created.id, confirmDelete: true }), 'PROJECT_BUSY', /正在进行的视频任务/)
  assert.equal(videoStudio.listProjects(SESSION).some(p => p.id === created.id), true, 'busy project must not be deleted')
  assert.equal(existsSync(join(customDir, 'project.json')), true)
  mutable.tasks = mutable.tasks.filter(task => task.id !== 'task-queued-fake')

  // --- deleteFiles:false removes the record only and keeps every file ---
  const kept = await videoStudio.deleteProject({ projectId: created.id, confirmDelete: true, deleteFiles: false })
  assert.equal(kept.ok, true)
  assert.equal(kept.projectId, created.id)
  assert.equal(kept.deletedFiles, false)
  assert.equal(kept.folder, resolve(customDir))
  await expectError(() => videoStudio.getProject(created.id, { sync: false }), 'VIDEO_PROJECT_NOT_FOUND', /找不到指定的视频项目/)
  assert.equal(existsSync(videoStudio.projectFile(created.id)), false, 'central project record must be removed')
  assert.equal(videoStudio.listProjects(SESSION).some(p => p.id === created.id), false)
  assert.equal(existsSync(join(customDir, 'project.json')), true, 'deleteFiles:false must keep project.json')
  assert.equal(existsSync(join(customDir, 'script.json')), true, 'deleteFiles:false must keep script.json')
  assert.equal(existsSync(join(customDir, 'images')), true, 'deleteFiles:false must keep project subdirs')

  // --- default managed project under videoOutputDir: rename moves folder, delete removes folder ---
  const managed = await videoStudio.createProject({ sessionId: SESSION, title: 'Managed Original', sourceText: SHORT_STORY })
  const short = managed.id.split('-').pop().slice(0, 8)
  assert.equal(managed.managedFolder, true)
  const originalFolder = join(resolve(videoOut), `managed-original-${short}`)
  assert.equal(managed.folder, originalFolder)
  assert.equal(existsSync(originalFolder), true)
  assert.equal(existsSync(join(originalFolder, 'project.json')), true)
  const moved = await videoStudio.renameProject({ projectId: managed.id, title: 'Managed Renamed' })
  const renamedFolder = join(resolve(videoOut), `managed-renamed-${short}`)
  assert.equal(moved.title, 'Managed Renamed')
  assert.equal(moved.script.title, 'Managed Renamed')
  assert.equal(moved.folder, renamedFolder, 'managed project folder must follow the new title slug + id short')
  assert.equal(existsSync(originalFolder), false, 'old managed folder must be moved away')
  assert.equal(existsSync(join(renamedFolder, 'project.json')), true, 'project.json must move with the folder')
  const movedDisk = JSON.parse(await fs.readFile(join(renamedFolder, 'project.json'), 'utf8'))
  assert.equal(movedDisk.title, 'Managed Renamed')
  assert.equal(movedDisk.folder, renamedFolder)
  const deletedManaged = await videoStudio.deleteProject({ projectId: managed.id, confirmDelete: true })
  assert.equal(deletedManaged.ok, true)
  assert.equal(deletedManaged.deletedFiles, true)
  assert.equal(existsSync(renamedFolder), false, 'managed folder must be removed as a whole')
  assert.equal(existsSync(videoStudio.projectFile(managed.id)), false)
  await expectError(() => videoStudio.getProject(managed.id, { sync: false }), 'VIDEO_PROJECT_NOT_FOUND')
})

test('deleteFiles:true on a custom folder removes every plugin-managed entry but preserves unrelated files', async t => {
  const { videoStudio, home } = await setup(t)
  const customDir = join(home, 'custom-project-beta')
  await fs.mkdir(customDir, { recursive: true })
  const sentinelPath = join(customDir, 'sentinel.txt')
  await fs.writeFile(sentinelPath, 'keep me: user notes')
  const created = await videoStudio.createProject({ sessionId: SESSION, title: 'Sentinel Project', sourceText: SHORT_STORY, folder: customDir })
  for (const name of ['images', 'clips', 'audio', 'renders', 'final', 'inputs']) {
    assert.equal(existsSync(join(customDir, name)), true, `createProject must prepare ${name}/ before cleanup is tested`)
  }
  const removed = await videoStudio.deleteProject({ projectId: created.id, confirmDelete: true })
  assert.equal(removed.ok, true)
  assert.equal(removed.deletedFiles, true)
  assert.equal(removed.folder, resolve(customDir))
  await expectError(() => videoStudio.getProject(created.id, { sync: false }), 'VIDEO_PROJECT_NOT_FOUND')
  assert.equal(existsSync(videoStudio.projectFile(created.id)), false)
  assert.equal(existsSync(sentinelPath), true, 'unrelated sentinel file must be preserved')
  assert.equal(await fs.readFile(sentinelPath, 'utf8'), 'keep me: user notes')
  for (const name of ['images', 'clips', 'audio', 'renders', 'final', 'inputs', 'frames']) {
    assert.equal(existsSync(join(customDir, name)), false, `deleteFiles:true should remove managed subdir ${name}/`)
  }
  assert.equal(existsSync(join(customDir, 'project.json')), false, 'deleteFiles:true must remove project.json')
  assert.equal(existsSync(join(customDir, 'script.json')), false, 'deleteFiles:true must remove script.json')
  // Only user-owned files may remain in the folder.
  const remaining = (await fs.readdir(customDir)).sort()
  assert.deepEqual(remaining, ['sentinel.txt'], `custom folder should only keep unrelated user files, found: ${remaining.join(', ')}`)
})

test('targetDuration plans 4/15/30s projects, setTargetDuration re-plans and resets approvals; invalid values rejected', async t => {
  const { videoStudio } = await setup(t)

  for (const [targetDuration, expectedShots] of [[4, 1], [15, 1], [30, 1]]) {
    const project = await videoStudio.createProject({
      sessionId: SESSION, title: `Duration ${targetDuration}`, sourceText: SHORT_STORY, targetDuration,
    })
    assert.equal(project.targetDuration, targetDuration)
    assert.equal(project.shots.length, expectedShots, `targetDuration=${targetDuration} should plan ${expectedShots} shots`)
    assert.equal(sumDurations(project), targetDuration, `shot durations must sum exactly to ${targetDuration}`)
    assert.equal(project.summary.shotCount, expectedShots)
    assert.equal(project.summary.totalDuration, targetDuration)
    for (const shot of project.shots) {
      assert.ok(shot.duration >= 4 && shot.duration <= 30, `shot duration ${shot.duration} out of 4..30`)
      assert.ok(shot.summary.length > 0, 're-planned shot must keep a story summary')
      assert.ok(shot.imagePrompt.length > 0, 'image prompt must be regenerated')
      assert.ok(shot.videoPrompt.includes(`生成 ${shot.duration} 秒`), `video prompt must be regenerated for the ${shot.duration}s duration`)
      assert.ok(shot.videoPrompt.includes('@Image1'))
    }
  }

  // createProject clamps out-of-range targetDuration instead of rejecting (observable contract).
  const clampedLow = await videoStudio.createProject({ sessionId: SESSION, title: 'Clamp Low', sourceText: SHORT_STORY, targetDuration: 1 })
  assert.equal(clampedLow.targetDuration, 4)
  assert.equal(sumDurations(clampedLow), 4)
  assert.equal(clampedLow.shots.length, 1)
  const clampedHigh = await videoStudio.createProject({ sessionId: SESSION, title: 'Clamp High', sourceText: SHORT_STORY, targetDuration: 1000 })
  assert.equal(clampedHigh.targetDuration, 900)
  assert.equal(clampedHigh.shots.length, 30)
  assert.equal(sumDurations(clampedHigh), 900)
  assert.ok(clampedHigh.shots.every(shot => shot.duration >= 4 && shot.duration <= 30))

  // --- setTargetDuration on an approved project ---
  const created = await videoStudio.createProject({ sessionId: SESSION, title: 'Replan', sourceText: SHORT_STORY, targetDuration: 15 })
  assert.equal(created.shots.length, 1)
  await videoStudio.approveScript({ projectId: created.id })
  const uploaded = await uploadFixturePng(videoStudio, created.id)
  for (const shot of created.shots) {
    await videoStudio.setShotImage({ projectId: created.id, shotId: shot.id, mediaId: uploaded.media.id })
  }
  const approved = await videoStudio.approveImages({ projectId: created.id })
  assert.notEqual(approved.approvals.scriptAt, null)
  assert.notEqual(approved.approvals.imagesAt, null)
  assert.equal(approved.stage, 'images_approved')

  // invalid values are rejected and leave the project untouched
  for (const bad of [3.9, 0, -5, 901, 5000, 'abc', null, undefined]) {
    await expectError(
      () => videoStudio.setTargetDuration({ projectId: created.id, targetDuration: bad }),
      'INVALID_REQUEST',
      /4–900/,
    )
  }
  const untouched = await videoStudio.getProject(created.id, { sync: false })
  assert.equal(untouched.targetDuration, 15)
  assert.equal(untouched.shots.length, 1)
  assert.notEqual(untouched.approvals.imagesAt, null, 'rejected setTargetDuration must not clear approvals')
  assert.notEqual(untouched.approvals.scriptAt, null)

  // valid re-plan to 30s
  const replanned = await videoStudio.setTargetDuration({ projectId: created.id, targetDuration: 30 })
  assert.equal(replanned.targetDuration, 30)
  assert.equal(replanned.shots.length, 1)
  assert.equal(sumDurations(replanned), 30)
  assert.ok(replanned.shots.every(shot => shot.duration >= 4 && shot.duration <= 30))
  assert.ok(replanned.shots.every(shot => shot.imagePrompt.length > 0 && shot.videoPrompt.includes(`生成 ${shot.duration} 秒`)))
  assert.equal(replanned.approvals.scriptAt, null, 'script approval must be reset')
  assert.equal(replanned.approvals.imagesAt, null, 'image approval must be reset')
  assert.equal(replanned.script.approvedAt, null)
  assert.equal(replanned.stage, 'draft')
  // In scene-first planning a duration-only change keeps the same image prompt, so the
  // existing keyframe stays valid (no false stale); its video prompt is regenerated.
  let staleReady = 0
  let freshImages = 0
  for (const shot of replanned.shots) {
    if (shot.image.status === 'ready' && !shot.image.stale) {
      freshImages += 1
      assert.equal(shot.image.prompt, shot.imagePrompt, `shot ${shot.id} kept a non-stale image although its prompt changed`)
    }
    if (shot.image.status === 'ready' && shot.image.stale) staleReady += 1
  }
  assert.equal(staleReady, 0, 'duration-only replanning must not falsely invalidate keyframes')
  assert.equal(freshImages, replanned.shots.length, 'existing keyframes remain usable for a duration-only replan')
  const persisted = JSON.parse(await fs.readFile(videoStudio.projectFile(created.id), 'utf8'))
  assert.equal(persisted.targetDuration, 30)
  assert.equal(persisted.approvals.scriptAt, null)
  assert.equal(persisted.approvals.imagesAt, null)

  // --- saveScript(targetDuration) through autoScript on a saved project ---
  const savedProject = await videoStudio.createProject({ sessionId: SESSION, title: 'Saved Duration', sourceText: SHORT_STORY })
  assert.equal(savedProject.targetDuration, null)
  assert.equal(savedProject.shots.length, 1)
  const saved = await videoStudio.saveScript({ projectId: savedProject.id, sourceText: SHORT_STORY, targetDuration: 15 })
  assert.equal(saved.targetDuration, 15)
  assert.equal(saved.shots.length, 1)
  assert.equal(sumDurations(saved), 15)
  for (const shot of saved.shots) {
    assert.ok(shot.videoPrompt.includes(`生成 ${shot.duration} 秒`))
    assert.ok(shot.imagePrompt.includes('【镜头】'))
  }
  // Resaving the same project without arguments keeps the saved target duration.
  const resaved = await videoStudio.saveScript({ projectId: savedProject.id })
  assert.equal(resaved.targetDuration, 15)
  assert.equal(resaved.shots.length, 1)
  assert.equal(sumDurations(resaved), 15)

  // saveScript with an explicit structured script + targetDuration re-plans that script.
  const scriptProject = await videoStudio.createProject({ sessionId: SESSION, title: 'Script Duration', sourceText: SHORT_STORY })
  const customScript = {
    title: 'Script Duration',
    scenes: [{
      id: 'scene-1',
      title: '剧情',
      shots: [
        { id: 'shot-a', title: '甲', summary: '甲在桥上看日出', duration: 20 },
        { id: 'shot-b', title: '乙', summary: '乙在山顶看日落', duration: 20 },
      ],
    }],
  }
  const adapted = await videoStudio.saveScript({ projectId: scriptProject.id, script: customScript, targetDuration: 15 })
  assert.equal(adapted.targetDuration, 15)
  assert.equal(adapted.shots.length, 2)
  assert.equal(sumDurations(adapted), 15)
  assert.ok(adapted.shots.every(shot => shot.duration >= 4 && shot.duration <= 30))
  assert.ok(adapted.shots.every(shot => shot.imagePrompt.length > 0 && shot.videoPrompt.includes(`生成 ${shot.duration} 秒`)))
})

test('character auto-fill, studio reference asset import, addCharacter and reference-driven generateImages', async t => {
  const { videoStudio, studio, mock, home } = await setup(t)
  const asset = await createStudioAsset(studio, '蓝发女仆角色设定', 'char-asset-1')
  const assetBytes = await fs.readFile(studio.assetPath(asset))
  const asset2 = await createStudioAsset(studio, '第二张角色参考', 'char-asset-2')

  // --- explicit character asset + name/description ---
  const created = await videoStudio.createProject({
    sessionId: SESSION,
    title: '鲸鱼女仆短片',
    sourceText: '主角是一名蓝色长发的女仆，她在清晨的森林里穿过石桥。',
    characterAssetIds: [asset.id],
    characterName: '鲸鱼女仆',
    characterDescription: '蓝色长发女仆',
  })
  assert.equal(created.shots.length, 1, 'fixture story should plan one shot')
  assert.equal(created.script.characters.length, 1)
  const character = created.script.characters[0]
  assert.equal(character.id, 'char-main')
  assert.equal(character.name, '鲸鱼女仆')
  assert.equal(character.description, '蓝色长发女仆')
  assert.ok(character.referenceMediaId, 'character must reference an imported project media')
  assert.equal(character.referenceAssetId, asset.id)
  const refMedia = created.media.find(media => media.id === character.referenceMediaId)
  assert.ok(refMedia, 'imported reference media must be listed on the project')
  assert.equal(refMedia.kind, 'image')
  assert.equal(refMedia.role, 'character')
  assert.equal(refMedia.sourceAssetId, asset.id)
  assert.ok(refMedia.file.startsWith('images/characters/'), `reference image must be copied into images/characters/, got ${refMedia.file}`)
  const copiedPath = join(created.folder, refMedia.file)
  assert.equal(existsSync(copiedPath), true, 'copied reference image must exist on disk')
  assert.deepEqual(await fs.readFile(copiedPath), assetBytes, 'copied reference bytes must equal the studio asset')
  assert.equal(created.referenceAssets[asset.id], refMedia.id)
  for (const shot of created.shots) {
    assert.ok(shot.imagePrompt.includes('【角色设定】鲸鱼女仆：蓝色长发女仆'), 'compiled image prompt must include the character description')
  }
  assertNoSecrets(created, 'character project')

  // --- 主角 mention without explicit assets auto-fills a placeholder character ---
  const auto = await videoStudio.createProject({
    sessionId: SESSION,
    title: '森林晨雾',
    sourceText: '清晨的森林里薄雾流动，主角背着行囊穿过石桥，她望向远方的山顶。',
  })
  assert.equal(auto.script.characters.length, 1, '主角 mention must auto-add a placeholder character')
  const main = auto.script.characters[0]
  assert.equal(main.id, 'char-main')
  assert.equal(main.name, '主角')
  assert.equal(main.referenceMediaId, null)
  assert.equal(main.referenceAssetId, null)
  assert.ok(main.description.includes('主角背着行囊穿过石桥'), `auto character description should quote the source sentence, got: ${main.description}`)
  assert.ok(auto.shots[0].imagePrompt.includes('【角色设定】主角：'))

  // --- story without character keywords and no assets stays character-free ---
  const plain = await videoStudio.createProject({ sessionId: SESSION, title: 'Forest Dawn', sourceText: SHORT_STORY })
  assert.equal(plain.script.characters.length, 0)

  // --- addCharacter with referenceAssetId updates the character and copies its reference ---
  const added = await videoStudio.addCharacter({
    projectId: plain.id,
    characterId: 'char-main',
    name: '林夏',
    description: '背着行囊的少女',
    wardrobe: '浅灰斗篷与棕色行囊',
    referenceAssetId: asset2.id,
  })
  assert.equal(added.character.id, 'char-main')
  assert.equal(added.character.name, '林夏')
  assert.equal(added.character.description, '背着行囊的少女')
  assert.equal(added.character.wardrobe, '浅灰斗篷与棕色行囊')
  assert.equal(added.character.referenceAssetId, asset2.id)
  const charMedia = added.media.find(media => media.id === added.character.referenceMediaId)
  assert.ok(charMedia, 'addCharacter(referenceAssetId) must import a project media')
  assert.equal(charMedia.role, 'character')
  assert.equal(charMedia.kind, 'image')
  assert.ok(charMedia.file.startsWith('images/characters/'))
  assert.equal(existsSync(join(added.folder, charMedia.file)), true)
  assert.ok(
    added.shots[0].imagePrompt.includes('【角色设定】林夏：背着行囊的少女；服装：浅灰斗篷与棕色行囊'),
    `compiled prompt must include description and wardrobe, got: ${added.shots[0].imagePrompt}`,
  )

  // --- addCharacter with referenceMediaId (project image upload) ---
  const uploaded = await uploadFixturePng(videoStudio, plain.id, 'ref-upload.png')
  const rebound = await videoStudio.addCharacter({ projectId: plain.id, characterId: 'char-main', referenceMediaId: uploaded.media.id })
  assert.equal(rebound.character.referenceMediaId, uploaded.media.id)
  assert.equal(rebound.character.referenceAssetId, null, 'a plain upload has no studio source asset')
  assert.equal(rebound.character.description, '背着行囊的少女', 'omitted fields must keep their previous values')
  assert.equal(rebound.character.wardrobe, '浅灰斗篷与棕色行囊')
  // non-image media and unknown media are rejected
  const videoUpload = await videoStudio.uploadMedia({ projectId: plain.id, name: 'clip.mp4', data: fixtures.mp4Bytes.toString('base64') })
  await expectError(
    () => videoStudio.addCharacter({ projectId: plain.id, characterId: 'char-main', referenceMediaId: videoUpload.media.id }),
    'INVALID_MEDIA',
    /图片素材/,
  )
  await expectError(
    () => videoStudio.addCharacter({ projectId: plain.id, characterId: 'char-main', referenceMediaId: 'media-missing' }),
    'MEDIA_NOT_FOUND',
  )
  // wardrobe/description-only update keeps the reference binding and recompiles prompts
  const reworded = await videoStudio.addCharacter({ projectId: plain.id, characterId: 'char-main', wardrobe: '深蓝女仆装与白色围裙' })
  assert.equal(reworded.character.referenceMediaId, uploaded.media.id)
  assert.ok(reworded.shots[0].imagePrompt.includes('服装：深蓝女仆装与白色围裙'))
  // Rebind to the imported character image and recompile prompts.
  const recompiled = await videoStudio.addCharacter({ projectId: plain.id, characterId: 'char-main', referenceMediaId: charMedia.id })
  assert.equal(recompiled.character.referenceMediaId, charMedia.id)
  assert.ok(recompiled.shots[0].imagePrompt.includes('深蓝女仆装与白色围裙'))
  assert.ok(recompiled.shots[0].imagePrompt.includes('服装：'))

  // --- generateImages with a bound character reference uses the image-edit endpoint ---
  await videoStudio.approveScript({ projectId: created.id })
  const genBefore = mock.state.imageCalls.length
  const editsBefore = mock.state.editCallsLog.length
  await videoStudio.generateImages({ projectId: created.id })
  const waited = await videoStudio.waitForProjectImages({ projectId: created.id, intervalMs: 200, timeoutSeconds: 20 })
  assert.equal(waited.timedOut, false, 'waitForProjectImages timed out')
  assert.equal(mock.state.editCallsLog.length, editsBefore + 1, 'reference character must drive an /images/edits call')
  assert.equal(mock.state.imageCalls.length, genBefore, 'reference character flow must not fall back to /images/generations')
  const edit = mock.state.editCallsLog[editsBefore]
  assert.match(edit.utf8, /name="image"/, 'edit request must send the reference image')
  assert.match(edit.utf8, /鲸鱼女仆/, 'edit instruction must name the reference character')
  assert.match(edit.utf8, /蓝色长发女仆/, 'edit instruction must carry the storyboard prompt with character description')
  assert.equal(edit.headers.authorization, `Bearer ${KEY_IMAGE}`, 'image edit must use the image API key')
  const shot = waited.project.shots[0]
  assert.equal(shot.image.status, 'ready')
  assert.equal(shot.image.referenceMediaId, character.referenceMediaId, 'shot must record the character reference media id')
  assert.ok(shot.image.referenceStudioAssetId, 'shot must record the studio reference asset used for the edit')
  assert.ok(shot.image.assetId, 'shot image must reference the generated studio asset')
  const editedAsset = studio.getAsset(shot.image.assetId)
  assert.equal(editedAsset.kind, 'edited')
  assert.equal(editedAsset.sourceAssetId, asset.id, 'edit must be conditioned on the character reference asset')
  assert.ok(shot.image.file.startsWith('images/'), `shot image must be saved under images/, got ${shot.image.file}`)
  assert.equal(existsSync(join(waited.project.folder, shot.image.file)), true)
  assert.equal(waited.project.referenceAssets[`media:${character.referenceMediaId}`], asset.id, 'reference asset cache must map the project media to the studio asset')
  assertNoSecrets(waited.project, 'project after reference image generation')

  // --- useReference:false goes through /images/generations instead of edits ---
  const noRef = await videoStudio.createProject({
    sessionId: SESSION,
    title: '纯文生图',
    sourceText: '清晨的森林里薄雾流动，主角背着行囊穿过石桥。',
    characterAssetIds: [asset.id],
    characterName: '鲸鱼女仆',
    characterDescription: '蓝色长发女仆',
  })
  assert.equal(noRef.shots.length, 1)
  assert.ok(noRef.script.characters[0].referenceMediaId)
  await videoStudio.approveScript({ projectId: noRef.id })
  const genBefore2 = mock.state.imageCalls.length
  const editsBefore2 = mock.state.editCallsLog.length
  await videoStudio.generateImages({ projectId: noRef.id, useReference: false })
  const waited2 = await videoStudio.waitForProjectImages({ projectId: noRef.id, intervalMs: 200, timeoutSeconds: 20 })
  assert.equal(waited2.timedOut, false, 'waitForProjectImages (useReference:false) timed out')
  assert.equal(mock.state.imageCalls.length, genBefore2 + 1, 'useReference:false must call /images/generations once')
  assert.equal(mock.state.editCallsLog.length, editsBefore2, 'useReference:false must not call /images/edits')
  const shot2 = waited2.project.shots[0]
  assert.equal(shot2.image.status, 'ready')
  assert.equal(shot2.image.referenceMediaId, null, 'useReference:false must not bind a reference media to the shot image')
  assert.equal(shot2.image.referenceStudioAssetId, null)
  assert.equal(studio.getAsset(shot2.image.assetId).kind, 'generated')
  assert.equal(existsSync(join(waited2.project.folder, shot2.image.file)), true)
})

test('project reloaded from disk auto-fills 主角 only when characters were empty', async t => {
  const { videoStudio, studio, ctx } = await setup(t)
  const plain = await videoStudio.createProject({ sessionId: SESSION, title: 'Forest Dawn', sourceText: SHORT_STORY })
  assert.equal(plain.script.characters.length, 0)

  // Simulate a project persisted by an older version: keywords in source/title, characters stripped.
  const storeFile = videoStudio.projectFile(plain.id)
  const raw = JSON.parse(await fs.readFile(storeFile, 'utf8'))
  raw.title = '主角的冒险'
  raw.script.title = '主角的冒险'
  raw.script.sourceText = '主角站在海边，海风吹起长发。'
  raw.sourceText = '主角站在海边，海风吹起长发。'
  raw.script.characters = []
  await fs.writeFile(storeFile, JSON.stringify(raw, null, 2))

  // A second project that already has an explicit character must keep it after reload.
  const named = await videoStudio.createProject({
    sessionId: SESSION,
    title: '主角的约定',
    sourceText: '主角站在屋顶，望着远处的灯塔。',
    characterName: '鲸鱼女仆',
    characterDescription: '蓝色长发女仆',
  })
  assert.equal(named.script.characters[0].name, '鲸鱼女仆')

  await videoStudio.dispose()
  const reloaded = new VideoStudio(ctx, studio, { pluginVersion: '0.1.0', dshVersion: '0.3.0-rc.1' })
  await reloaded.init()
  t.after(async () => {
    try {
      await reloaded.dispose()
    } catch {}
  })

  const fromDisk = await reloaded.getProject(plain.id, { sync: false })
  assert.equal(fromDisk.script.characters.length, 1, 'loading a character-less project mentioning 主角 must auto-fill one character')
  const filled = fromDisk.script.characters[0]
  assert.equal(filled.id, 'char-main')
  assert.equal(filled.name, '主角')
  assert.equal(filled.referenceMediaId, null)
  assert.equal(filled.referenceAssetId, null)
  assert.ok(filled.description.includes('主角站在海边'), `auto-filled description should quote the source, got: ${filled.description}`)

  const kept = await reloaded.getProject(named.id, { sync: false })
  assert.equal(kept.script.characters.length, 1)
  assert.equal(kept.script.characters[0].name, '鲸鱼女仆')
  assert.equal(kept.script.characters[0].description, '蓝色长发女仆')
})

test('generateClips submits shot tasks concurrently (worker pool) and waitForProjectClips downloads them all', async t => {
  const { videoStudio, mock } = await setup(t)
  mock.state.videoCreateDelayMs = 150
  const created = await videoStudio.createProject({
    sessionId: SESSION, title: 'Parallel Clips', sourceText: THREE_SCENE_STORY, targetDuration: 15,
  })
  assert.equal(created.shots.length, 3, 'targetDuration=15 must plan 3 shots')
  await videoStudio.approveScript({ projectId: created.id })
  // Use uploaded storyboard images (setShotImage) so this test exercises clip creation only.
  const uploaded = await uploadFixturePng(videoStudio, created.id)
  for (const shot of created.shots) {
    await videoStudio.setShotImage({ projectId: created.id, shotId: shot.id, mediaId: uploaded.media.id })
  }
  const approved = await videoStudio.approveImages({ projectId: created.id })
  assert.equal(approved.stage, 'images_approved')

  await expectError(() => videoStudio.generateClips({ projectId: created.id }), 'PAYMENT_CONFIRMATION_REQUIRED', /confirmPaid=true/)
  assert.equal(mock.state.videoCreates.length, 0, 'unconfirmed generateClips must not call the provider')

  const started = await videoStudio.generateClips({ projectId: created.id, confirmPaid: true })
  assert.equal(mock.state.videoCreates.length, 3, 'all three shots must be submitted to the provider')
  assert.ok(
    mock.state.maxVideoCreateConcurrency >= 2,
    `expected parallel provider create calls, observed max concurrency ${mock.state.maxVideoCreateConcurrency}`,
  )
  assert.ok(mock.state.maxVideoCreateConcurrency <= 3, `worker pool must cap concurrency at 3, observed ${mock.state.maxVideoCreateConcurrency}`)
  assert.equal(started.tasks.length, 3)
  const providerIds = started.tasks.map(task => task.providerTaskId)
  assert.ok(providerIds.every(Boolean), 'every task record must carry a provider task id')
  assert.equal(new Set(providerIds).size, 3, 'each shot must map to its own provider task')
  const providerIdSet = new Set(mock.state.videoCreates.map(call => call.taskId))
  assert.ok(providerIds.every(id => providerIdSet.has(id)), 'recorded provider ids must match the mock provider tasks')
  assert.ok(started.tasks.every(task => ['queued', 'in_progress', 'completed'].includes(task.status)))
  for (const call of mock.state.videoCreates) {
    assert.equal(call.headers.authorization, `Bearer ${KEY_VIDEO}`, 'video create must use the video API key')
  }

  const waited = await videoStudio.waitForProjectClips({ projectId: created.id, intervalMs: 500, timeoutSeconds: 25 })
  assert.equal(waited.timedOut, false, 'waitForProjectClips timed out')
  const project = waited.project
  assert.equal(mock.state.videoContentCalls.filter(call => call.method === 'GET').length, 3, 'all three clips must be downloaded')
  assert.equal(project.tasks.filter(task => task.status === 'completed' && task.outputFile).length, 3)
  assert.equal(project.shots.length, 3)
  for (const shot of project.shots) {
    assert.equal(shot.clip.status, 'ready', `shot ${shot.id} clip should be ready`)
    assert.ok(shot.clip.mediaId)
    const media = project.media.find(item => item.id === shot.clip.mediaId)
    assert.ok(media, 'clip media record must exist')
    assert.equal(media.kind, 'video')
    assert.equal(media.role, 'clip')
    assert.equal(media.hasAudio, true, 'downloaded fixture clip must keep its native audio')
    assert.ok(media.file.startsWith('clips/'), `clip must be saved under clips/, got ${media.file}`)
    const file = join(project.folder, media.file)
    assert.equal(existsSync(file), true, `clip file missing: ${media.file}`)
    assert.ok((await fs.stat(file)).size > 0)
    const info = await probeMedia(file)
    assert.equal(info.hasVideo, true)
    assert.equal(info.hasAudio, true)
  }
  assert.equal(project.edit.clips.length, 3, 'all three clips must automatically enter the timeline')
  assert.equal(project.timeline.clips.length, 3)
  assert.ok(Math.abs(project.timeline.duration - 6) < 0.3, `timeline duration ${project.timeline.duration} should be about 3 x 2s`)
  assert.equal(project.stage, 'clips_ready')
  assertNoSecrets(project, 'parallel clips project')
})

test('native clip audio: volume/mute edit ops persist, surface on timeline/render, and mute renders silence', async t => {
  const { videoStudio } = await setup(t)
  const project = await videoStudio.createProject({ sessionId: SESSION, title: 'Native Audio', sourceText: SHORT_STORY })
  const uploaded = await videoStudio.uploadMedia({ projectId: project.id, name: 'fixture.mp4', data: fixtures.mp4Bytes.toString('base64') })
  assert.equal(uploaded.media.kind, 'video')
  assert.equal(uploaded.media.hasAudio, true)
  const added = await videoStudio.editProject({ projectId: project.id, operations: [{ op: 'add_clip', mediaId: uploaded.media.id, title: '原声片段' }] })
  const clipId = added.project.edit.clips[0].id
  assert.equal(added.project.timeline.clips.length, 1)
  assert.equal(added.project.timeline.clips[0].volume, 1, 'clip audio defaults to full volume')
  assert.equal(added.project.timeline.clips[0].muted, false, 'clip audio defaults to unmuted')
  assert.equal(added.project.timeline.clips[0].hasAudio, true)

  // --- default render preserves the clip's own audio ---
  const first = await videoStudio.renderProject({ projectId: project.id })
  assert.equal(existsSync(first.render.outputPath), true)
  assert.equal(first.render.clips.length, 1)
  assert.equal(first.render.clips[0].volume, 1)
  assert.equal(first.render.clips[0].muted, false)
  const firstInfo = await probeMedia(first.render.outputPath)
  assert.equal(firstInfo.hasVideo, true)
  assert.equal(firstInfo.hasAudio, true, 'native clip audio must be preserved in the render')
  const rmsDefault = await audioRms(first.render.outputPath, 'default')
  assert.ok(rmsDefault > 0.02, `unmuted render should contain audible sine audio, RMS=${rmsDefault}`)

  // --- volume 0.25 ---
  const lowered = await videoStudio.editProject({ projectId: project.id, operations: [{ op: 'set_clip_audio', clipId, volume: 0.25 }] })
  assert.equal(lowered.project.edit.clips[0].volume, 0.25)
  assert.equal(lowered.project.edit.clips[0].muted, false)
  assert.equal(lowered.project.timeline.clips[0].volume, 0.25)
  assert.equal(lowered.project.timeline.clips[0].muted, false)
  const second = await videoStudio.renderProject({ projectId: project.id })
  assert.equal(second.render.clips[0].volume, 0.25)
  assert.equal(second.render.clips[0].muted, false)
  const rmsQuarter = await audioRms(second.render.outputPath, 'quarter')
  assert.ok(
    rmsQuarter < rmsDefault * 0.5 && rmsQuarter > rmsDefault * 0.1,
    `volume 0.25 should render at roughly a quarter of the default loudness (default RMS=${rmsDefault}, quarter RMS=${rmsQuarter})`,
  )

  // --- muted:true keeps the stored volume but silences the render ---
  const muted = await videoStudio.editProject({ projectId: project.id, operations: [{ op: 'set_clip_audio', clipId, muted: true }] })
  assert.equal(muted.project.edit.clips[0].muted, true)
  assert.equal(muted.project.edit.clips[0].volume, 0.25, 'muting must not overwrite the stored volume')
  assert.equal(muted.project.timeline.clips[0].muted, true)
  assert.equal(muted.project.timeline.clips[0].volume, 0.25)
  const disk = JSON.parse(await fs.readFile(join(muted.project.folder, 'project.json'), 'utf8'))
  assert.equal(disk.edit.clips[0].muted, true)
  assert.equal(disk.edit.clips[0].volume, 0.25)
  const third = await videoStudio.renderProject({ projectId: project.id })
  assert.equal(third.render.clips[0].muted, true)
  assert.equal(third.render.clips[0].volume, 0.25)
  const thirdInfo = await probeMedia(third.render.outputPath)
  assert.equal(thirdInfo.hasVideo, true)
  assert.equal(thirdInfo.hasAudio, true, 'muted render keeps a silent audio stream')
  const rmsMuted = await audioRms(third.render.outputPath, 'muted')
  assert.ok(rmsMuted < 0.002 && rmsMuted < rmsDefault * 0.01, `muted render must be near silence, RMS=${rmsMuted} (default RMS=${rmsDefault})`)

  // unmute restores the stored volume, and out-of-range values clamp to 0..4
  const unmuted = await videoStudio.editProject({ projectId: project.id, operations: [{ op: 'set_clip_audio', clipId, muted: false, volume: 9 }] })
  assert.equal(unmuted.project.edit.clips[0].muted, false)
  assert.equal(unmuted.project.edit.clips[0].volume, 4)
  assert.equal(unmuted.project.timeline.clips[0].volume, 4)
  const clampedLow = await videoStudio.editProject({ projectId: project.id, operations: [{ op: 'set_clip_audio', clipId, volume: -3 }] })
  assert.equal(clampedLow.project.edit.clips[0].volume, 0)
  assert.equal(clampedLow.project.timeline.clips[0].volume, 0)
})

test('regression: full story flow (script -> images -> clips -> render) still works and the render keeps clip audio', async t => {
  const { videoStudio, mock } = await setup(t)
  const created = await videoStudio.createProject({ sessionId: SESSION, title: '雾岭短片', sourceText: STORY })
  assert.equal(created.shots.length, 2)
  assert.equal(created.script.characters.length, 0, 'story without character keywords must not invent a character')
  const approvedScript = await videoStudio.approveScript({ projectId: created.id })
  assert.equal(approvedScript.stage, 'script_approved')

  await videoStudio.generateImages({ projectId: created.id })
  const imagesWaited = await videoStudio.waitForProjectImages({ projectId: created.id, intervalMs: 200, timeoutSeconds: 20 })
  assert.equal(imagesWaited.timedOut, false, 'waitForProjectImages timed out')
  assert.equal(mock.state.imageCalls.length, 2)
  assert.equal(mock.state.editCallsLog.length, 0, 'no character reference means plain text-to-image generation')
  for (const shot of imagesWaited.project.shots) {
    assert.equal(shot.image.status, 'ready')
    assert.equal(shot.image.referenceMediaId, null)
    assert.equal(existsSync(join(created.folder, shot.image.file)), true)
  }
  const approvedImages = await videoStudio.approveImages({ projectId: created.id })
  assert.equal(approvedImages.stage, 'images_approved')

  const preview = await videoStudio.previewProjectClips({ projectId: created.id })
  assert.deepEqual(preview.blockers, [])
  assert.equal(preview.items.every(item => item.action === 'generate'), true)
  assert.equal(preview.totalDuration, sumDurations(created))

  await videoStudio.generateClips({ projectId: created.id, confirmPaid: true })
  assert.equal(mock.state.videoCreates.length, 2)
  const clipsWaited = await videoStudio.waitForProjectClips({ projectId: created.id, intervalMs: 500, timeoutSeconds: 25 })
  assert.equal(clipsWaited.timedOut, false, 'waitForProjectClips timed out')
  const clipsProject = clipsWaited.project
  assert.equal(clipsProject.stage, 'clips_ready')
  assert.equal(clipsProject.shots.every(shot => shot.clip.status === 'ready' && shot.clip.mediaId), true)
  assert.equal(clipsProject.timeline.clips.length, 2)
  assert.ok(clipsProject.timeline.clips.every(clip => clip.hasAudio === true))

  const rendered = await videoStudio.renderProject({ projectId: created.id })
  assert.equal(rendered.render.clipCount, 2)
  assert.equal(rendered.render.audioTrackCount, 0)
  assert.equal(rendered.render.clips.length, 2)
  assert.ok(rendered.render.clips.every(clip => clip.volume === 1 && clip.muted === false), 'renders must default to native audio at volume 1, unmuted')
  assert.equal(existsSync(rendered.render.outputPath), true)
  const info = await probeMedia(rendered.render.outputPath)
  assert.equal(info.hasVideo, true)
  assert.equal(info.hasAudio, true, 'merged render must preserve the clips native audio stream')
  assert.ok(Math.abs(info.duration - 3.5) < 0.4, `render duration ${info.duration} should be about 2 x 2s minus the 0.5s scene dissolve`)
  assert.equal(rendered.project.stage, 'rendered')
  assertNoSecrets(rendered.project, 'regressed project')
})

test('regression: auto-applied main character does not break custom prompts through save/compile/generate', async t => {
  const { videoStudio, mock } = await setup(t)
  const created = await videoStudio.createProject({
    sessionId: SESSION,
    title: '主角短片',
    sourceText: '主角站在海边，海风吹起长发。',
  })
  assert.equal(created.shots.length, 1)
  assert.equal(created.script.characters.length, 1, '主角 mention auto-applies the main character')
  const auto = created.script.characters[0]
  assert.equal(auto.name, '主角')
  assert.ok(auto.description.includes('主角站在海边'))

  const customImage = 'CUSTOM IMAGE PROMPT: lone lighthouse at dusk, 35mm lens, no text, no watermark'
  const customVideo = 'CUSTOM VIDEO PROMPT: slow dolly in on the lighthouse while waves roll in, 4 seconds'
  const customScript = {
    title: 'Custom Title',
    style: { ...created.script.style },
    // Characters are intentionally omitted: the auto-applied main character must survive the save.
    scenes: [{
      id: 'scene-custom',
      title: 'Custom Scene',
      summary: '主角站在灯塔下',
      shots: [{
        id: created.shots[0].id,
        title: 'Custom Shot',
        summary: '主角站在灯塔下，海风吹起长发',
        duration: 4,
        imagePrompt: customImage,
        videoPrompt: customVideo,
      }],
    }],
  }
  const saved = await videoStudio.saveScript({ projectId: created.id, script: customScript })
  assert.equal(saved.shots.length, 1)
  assert.equal(saved.shots[0].imagePrompt, customImage, 'saveScript must keep an explicit custom imagePrompt untouched')
  assert.equal(saved.shots[0].videoPrompt, customVideo, 'saveScript must keep an explicit custom videoPrompt untouched')
  assert.equal(saved.script.characters.length, 1, 'saving a script without characters must keep the auto-applied main character')
  assert.equal(saved.script.characters[0].name, '主角')
  assert.equal(saved.title, 'Custom Title')
  assert.equal(saved.shots[0].duration, 4)

  // compile_prompts regenerates from structured fields and re-injects the character description/wardrobe.
  await videoStudio.addCharacter({ projectId: created.id, characterId: 'char-main', wardrobe: '白色衬衫与深蓝长裙' })
  const compiled = await videoStudio.compilePrompts({ projectId: created.id })
  const compiledPrompt = compiled.shots[0].imagePrompt
  assert.notEqual(compiledPrompt, customImage, 'compilePrompts must regenerate the image prompt')
  assert.ok(compiledPrompt.includes('【角色设定】主角：'), 'compiled prompt must include the character block')
  assert.ok(compiledPrompt.includes('服装：白色衬衫与深蓝长裙'), 'compiled prompt must include the character wardrobe')
  assert.ok(compiled.shots[0].videoPrompt.includes('生成 4 秒'), 'compiled video prompt must reflect the shot duration')
  assert.equal(compiled.shots[0].summary, '主角站在灯塔下，海风吹起长发', 'structured fields survive compilePrompts')
  assert.equal(compiled.approvals.scriptAt, null, 'compilePrompts resets script approval')

  await videoStudio.approveScript({ projectId: created.id })
  const genBefore = mock.state.imageCalls.length
  await videoStudio.generateImages({ projectId: created.id })
  const waited = await videoStudio.waitForProjectImages({ projectId: created.id, intervalMs: 200, timeoutSeconds: 20 })
  assert.equal(waited.timedOut, false, 'waitForProjectImages timed out')
  assert.equal(mock.state.imageCalls.length, genBefore + 1, 'auto character without a reference image uses text-to-image')
  assert.equal(waited.project.shots[0].image.status, 'ready')
  assert.equal(waited.project.shots[0].image.referenceMediaId, null)
  const approvedImages = await videoStudio.approveImages({ projectId: created.id })
  assert.equal(approvedImages.stage, 'images_approved')

  await videoStudio.generateClips({ projectId: created.id, confirmPaid: true })
  assert.equal(mock.state.videoCreates.length, 1)
  const createCall = mock.state.videoCreates[0]
  assert.ok(createCall.utf8.includes('【角色设定】') === false, 'video prompts stay character-free (characters only feed the image prompt)')
  assert.ok(createCall.utf8.includes('生成 4 秒'), 'video create payload must carry the compiled 4s video prompt')
  const clipsWaited = await videoStudio.waitForProjectClips({ projectId: created.id, intervalMs: 500, timeoutSeconds: 25 })
  assert.equal(clipsWaited.timedOut, false, 'waitForProjectClips timed out')
  assert.equal(clipsWaited.project.shots[0].clip.status, 'ready')
  assert.equal(clipsWaited.project.timeline.clips.length, 1)
})

test('generateImages plans every shot of a multi-shot project with a reference character', async t => {
  const { videoStudio, studio, mock } = await setup(t)
  const asset = await createStudioAsset(studio, '蓝发女仆角色设定', 'char-asset-multi')
  const created = await videoStudio.createProject({
    sessionId: SESSION,
    title: '三镜头角色短片',
    sourceText: THREE_SCENE_STORY,
    targetDuration: 15,
    characterAssetIds: [asset.id],
    characterName: '鲸鱼女仆',
    characterDescription: '蓝色长发女仆',
  })
  assert.equal(created.shots.length, 3, 'targetDuration=15 must plan 3 shots')
  assert.ok(created.script.characters[0].referenceMediaId)
  await videoStudio.approveScript({ projectId: created.id })
  const editsBefore = mock.state.editCallsLog.length
  await videoStudio.generateImages({ projectId: created.id })
  const waited = await videoStudio.waitForProjectImages({ projectId: created.id, intervalMs: 200, timeoutSeconds: 25 })
  assert.equal(waited.timedOut, false, 'waitForProjectImages timed out')
  assert.equal(mock.state.editCallsLog.length, editsBefore + 3, 'each of the three shots should get its own reference-driven edit')
  for (const shot of waited.project.shots) {
    assert.equal(shot.image.status, 'ready', `shot ${shot.id} image should be ready`)
    assert.equal(shot.image.referenceMediaId, created.script.characters[0].referenceMediaId)
    assert.equal(studio.getAsset(shot.image.assetId).kind, 'edited')
  }
  const approved = await videoStudio.approveImages({ projectId: created.id })
  assert.equal(approved.stage, 'images_approved')
})

test('failed clip retry: preview marks only the failed shot, generateClips creates one new provider task and wait downloads it (no shotIds and explicit shotIds)', async t => {
  const { videoStudio, mock } = await setup(t)

  // ----- flow 1: generateClips without shotIds retries only the failed shot -----
  const p1 = await approvedThreeShotProject(videoStudio, 'Retry Failed Shot')
  const seeded1 = await seedFailedRetryState(videoStudio, p1.id)
  const before1 = await videoStudio.getProject(p1.id, { sync: false })
  const readyBefore1 = clipState(before1.shots.find(shot => shot.id === seeded1.readyShot.id))
  const failedBefore1 = clipState(before1.shots.find(shot => shot.id === seeded1.failedShot.id))
  const activeBefore1 = clipState(before1.shots.find(shot => shot.id === seeded1.activeShot.id))
  assert.deepEqual(readyBefore1, { status: 'ready', taskRecordId: 'task-ready-1', mediaId: seeded1.readyMediaId, error: '' })
  assert.deepEqual(failedBefore1, { status: 'failed', taskRecordId: 'task-failed-2', mediaId: null, error: '视频生成失败' })
  assert.deepEqual(activeBefore1, { status: 'in_progress', taskRecordId: 'task-active-3', mediaId: null, error: '' })

  const preview = await videoStudio.previewProjectClips({ projectId: p1.id })
  assert.deepEqual(preview.blockers, [])
  assert.equal(preview.items.length, 3)
  const previewOf = id => preview.items.find(item => item.shotId === id)
  const readyItem = previewOf(seeded1.readyShot.id)
  const failedItem = previewOf(seeded1.failedShot.id)
  const activeItem = previewOf(seeded1.activeShot.id)
  assert.equal(readyItem.action, 'skip', 'ready shot must be skipped')
  assert.ok(readyItem.reasons.includes('existing-ready'))
  assert.equal(activeItem.action, 'skip', 'in-progress shot must be skipped')
  assert.ok(activeItem.reasons.includes('active-task'))
  assert.equal(failedItem.action, 'generate', 'failed clip must be retryable')
  assert.deepEqual(failedItem.reasons, [], 'failed clip must not carry readiness or active-task blockers')
  assert.equal(failedItem.mode, 'image_to_video')
  assert.equal(failedItem.duration, seeded1.failedShot.duration)
  assert.equal(preview.totalDuration, seeded1.failedShot.duration, 'only the failed shot is planned for paid generation')
  assert.ok(preview.totalEstimatedCostUsd > 0)
  assert.equal(mock.state.videoCreates.length, 0, 'preview must not create provider tasks')

  const createsBefore1 = mock.state.videoCreates.length
  const started1 = await videoStudio.generateClips({ projectId: p1.id, confirmPaid: true })
  assert.equal(mock.state.videoCreates.length, createsBefore1 + 1, 'exactly one NEW provider task must be created (shot-2 only)')
  const newCreate1 = mock.state.videoCreates[createsBefore1]
  assert.notEqual(newCreate1.taskId, 'prov-failed-2', 'retry must create a fresh provider task, not reuse the failed one')
  assert.ok(newCreate1.utf8.includes(seeded1.failedShot.videoPrompt.slice(0, 24)), 'provider payload must carry the failed shot prompt')
  const shot2Tasks1 = started1.tasks.filter(task => task.shotId === seeded1.failedShot.id)
  assert.equal(shot2Tasks1.length, 2, 'failed task is kept as history and a new task is appended')
  const newTask1 = shot2Tasks1.find(task => task.id !== 'task-failed-2')
  assert.ok(newTask1, 'a new task record must be created for the failed shot')
  assert.equal(newTask1.providerTaskId, newCreate1.taskId)
  assert.equal(newTask1.prompt, seeded1.failedShot.videoPrompt)
  assert.ok(['queued', 'in_progress', 'completed'].includes(newTask1.status))
  const oldFailedTask1 = started1.tasks.find(task => task.id === 'task-failed-2')
  assert.equal(oldFailedTask1.status, 'failed')
  assert.equal(oldFailedTask1.providerTaskId, 'prov-failed-2', 'the old failed task record must stay untouched')
  const startedShot2 = started1.shots.find(shot => shot.id === seeded1.failedShot.id)
  assert.equal(startedShot2.clip.taskRecordId, newTask1.id)
  assert.ok(['queued', 'in_progress', 'completed'].includes(startedShot2.clip.status))
  assert.deepEqual(clipState(started1.shots.find(shot => shot.id === seeded1.readyShot.id)), readyBefore1, 'ready shot-1 must be untouched')
  assert.deepEqual(clipState(started1.shots.find(shot => shot.id === seeded1.activeShot.id)), activeBefore1, 'in-progress shot-3 must be untouched')

  const waited1 = await videoStudio.waitForProjectClips({ projectId: p1.id, intervalMs: 500, timeoutSeconds: 25 })
  assert.equal(waited1.timedOut, false, 'waitForProjectClips timed out')
  assert.equal(mock.state.videoCreates.length, createsBefore1 + 1, 'waiting must not submit additional provider tasks')
  const doneShot2 = waited1.project.shots.find(shot => shot.id === seeded1.failedShot.id)
  assert.equal(doneShot2.clip.status, 'ready', 'retried shot must finish downloading')
  assert.ok(doneShot2.clip.mediaId)
  const doneMedia = waited1.project.media.find(media => media.id === doneShot2.clip.mediaId)
  assert.ok(doneMedia)
  assert.equal(doneMedia.role, 'clip')
  assert.ok(doneMedia.file.startsWith('clips/'))
  assert.equal(existsSync(join(waited1.project.folder, doneMedia.file)), true)
  const doneInfo = await probeMedia(join(waited1.project.folder, doneMedia.file))
  assert.equal(doneInfo.hasVideo, true)
  assert.equal(doneInfo.hasAudio, true)
  const doneNewTask1 = waited1.project.tasks.find(task => task.id === newTask1.id)
  assert.equal(doneNewTask1.status, 'completed')
  assert.equal(doneNewTask1.providerTaskId, newCreate1.taskId)
  assert.ok(doneNewTask1.outputFile)
  assert.deepEqual(clipState(waited1.project.shots.find(shot => shot.id === seeded1.readyShot.id)), readyBefore1, 'ready shot-1 must stay untouched after wait/download')
  assert.deepEqual(clipState(waited1.project.shots.find(shot => shot.id === seeded1.activeShot.id)), activeBefore1, 'in-progress shot-3 must stay untouched after wait/download')
  assert.equal(
    mock.state.videoContentCalls.filter(call => call.method === 'GET' && call.taskId === newCreate1.taskId).length,
    1,
    'the new provider task content must be downloaded exactly once',
  )
  assert.equal(
    mock.state.videoContentCalls.filter(call => call.taskId === 'prov-failed-2').length,
    0,
    'the failed provider task must not be downloaded',
  )
  assert.equal(
    mock.state.videoPolls.filter(call => call.taskId === 'prov-failed-2').length,
    0,
    'the failed provider task must not be re-polled',
  )

  // ----- flow 2: explicit shotIds:[shot-2] -----
  const p2 = await approvedThreeShotProject(videoStudio, 'Retry Explicit Shot')
  const seeded2 = await seedFailedRetryState(videoStudio, p2.id)
  const before2 = await videoStudio.getProject(p2.id, { sync: false })
  const readyBefore2 = clipState(before2.shots.find(shot => shot.id === seeded2.readyShot.id))
  const activeBefore2 = clipState(before2.shots.find(shot => shot.id === seeded2.activeShot.id))
  const explicitPreview = await videoStudio.previewProjectClips({ projectId: p2.id, shotIds: [seeded2.failedShot.id] })
  assert.equal(explicitPreview.items.length, 1, 'preview with shotIds must only include the selected shot')
  assert.equal(explicitPreview.items[0].shotId, seeded2.failedShot.id)
  assert.equal(explicitPreview.items[0].action, 'generate')
  assert.equal(explicitPreview.totalDuration, seeded2.failedShot.duration)
  assert.equal(mock.state.videoCreates.length, createsBefore1 + 1, 'explicit preview must not create provider tasks')

  const createsBefore2 = mock.state.videoCreates.length
  const started2 = await videoStudio.generateClips({ projectId: p2.id, confirmPaid: true, shotIds: [seeded2.failedShot.id] })
  assert.equal(mock.state.videoCreates.length, createsBefore2 + 1, 'explicit shotIds:[shot-2] must create exactly one provider task')
  const newCreate2 = mock.state.videoCreates[createsBefore2]
  assert.notEqual(newCreate2.taskId, 'prov-failed-2')
  assert.ok(newCreate2.utf8.includes(seeded2.failedShot.videoPrompt.slice(0, 24)))
  const shot2Tasks2 = started2.tasks.filter(task => task.shotId === seeded2.failedShot.id)
  assert.equal(shot2Tasks2.length, 2)
  const newTask2 = shot2Tasks2.find(task => task.id !== 'task-failed-2')
  assert.ok(newTask2, 'explicit retry must create a new task record for the failed shot')
  assert.equal(newTask2.providerTaskId, newCreate2.taskId)
  assert.equal(started2.tasks.find(task => task.id === 'task-failed-2').status, 'failed')
  assert.deepEqual(clipState(started2.shots.find(shot => shot.id === seeded2.readyShot.id)), readyBefore2, 'explicit shotIds must not touch the ready shot')
  assert.deepEqual(clipState(started2.shots.find(shot => shot.id === seeded2.activeShot.id)), activeBefore2, 'explicit shotIds must not touch the in-progress shot')
  assert.equal(started2.shots.find(shot => shot.id === seeded2.failedShot.id).clip.taskRecordId, newTask2.id)

  const waited2 = await videoStudio.waitForProjectClips({ projectId: p2.id, intervalMs: 500, timeoutSeconds: 25 })
  assert.equal(waited2.timedOut, false, 'waitForProjectClips (explicit shotIds) timed out')
  assert.equal(mock.state.videoCreates.length, createsBefore2 + 1, 'explicit retry wait must not create extra provider tasks')
  const explicitDone = waited2.project.shots.find(shot => shot.id === seeded2.failedShot.id)
  assert.equal(explicitDone.clip.status, 'ready')
  const explicitMedia = waited2.project.media.find(media => media.id === explicitDone.clip.mediaId)
  assert.ok(explicitMedia)
  assert.ok(explicitMedia.file.startsWith('clips/'))
  assert.equal(existsSync(join(waited2.project.folder, explicitMedia.file)), true)
  assert.equal(waited2.project.tasks.find(task => task.id === newTask2.id).status, 'completed')
  assert.equal(waited2.project.tasks.find(task => task.id === 'task-failed-2').status, 'failed')
  assert.deepEqual(clipState(waited2.project.shots.find(shot => shot.id === seeded2.readyShot.id)), readyBefore2)
  assert.deepEqual(clipState(waited2.project.shots.find(shot => shot.id === seeded2.activeShot.id)), activeBefore2)
  assertNoSecrets(waited2.project, 'explicit retry project')
})

test('auto-retry: provider failure on the first task is retried automatically and waitForProjectClips downloads the retry', async t => {
  const { videoStudio, mock } = await setup(t)
  mock.state.nextCreateOutcomes.push({
    status: 'failed',
    error: { code: 'video_generation_failed', message: 'mock provider transient failure' },
  })
  const project = await approvedSingleShotProject(videoStudio, 'Auto Retry Shot')
  const shot = project.shots[0]
  const started = await videoStudio.generateClips({ projectId: project.id, confirmPaid: true })
  assert.equal(started.tasks.length, 1, 'initial submit must create one task record')
  const firstTask = started.tasks[0]
  assert.equal(firstTask.attempt, 1)
  assert.equal(firstTask.maxAttempts, 3, 'default maxAttempts = 1 attempt + 2 auto retries')
  assert.equal(firstTask.parentTaskId, null)
  assert.equal(firstTask.shotId, shot.id)
  assert.equal(started.shots[0].clip.taskRecordId, firstTask.id)
  assert.equal(mock.state.videoCreates.length, 1, 'initial submit posts once')
  assert.equal(mock.state.nextCreateOutcomes.length, 0, 'the failed outcome must be consumed by the first provider task')

  // No second generateClips call: waiting must drive the auto-retry and the download.
  const waited = await videoStudio.waitForProjectClips({ projectId: project.id, intervalMs: 500, timeoutSeconds: 30 })
  assert.equal(waited.timedOut, false, 'waitForProjectClips timed out')
  assert.equal(mock.state.videoCreates.length, 2, 'auto-retry must create exactly one new provider task (2 provider POSTs total)')
  const createdCallA = mock.state.videoCreates[0]
  const createdCallB = mock.state.videoCreates[1]
  assert.notEqual(createdCallA.taskId, createdCallB.taskId)
  assert.equal(createdCallB.headers.authorization, `Bearer ${KEY_VIDEO}`)
  assert.ok(createdCallB.utf8.includes(shot.videoPrompt.slice(0, 24)), 'retry provider payload must carry the same shot prompt')

  const done = waited.project
  assert.equal(done.tasks.length, 2, 'old failed task record is preserved and the retry task is appended')
  const oldTask = done.tasks.find(task => task.id === firstTask.id)
  assert.ok(oldTask, 'old failed task record must be preserved')
  assert.equal(oldTask.status, 'failed')
  assert.equal(oldTask.attempt, 1)
  assert.equal(oldTask.maxAttempts, 3)
  assert.equal(oldTask.parentTaskId, null)
  assert.equal(oldTask.error.code, 'video_generation_failed')
  assert.equal(oldTask.error.message, 'mock provider transient failure')
  assert.equal(oldTask.providerTaskId, createdCallA.taskId)
  const newTask = done.tasks.find(task => task.id !== firstTask.id)
  assert.ok(newTask, 'retry task record must be appended')
  assert.equal(newTask.parentTaskId, firstTask.id, 'retry task must chain parentTaskId to the failed task')
  assert.equal(newTask.attempt, 2)
  assert.equal(newTask.maxAttempts, 3)
  assert.equal(newTask.shotId, shot.id)
  assert.equal(newTask.providerTaskId, createdCallB.taskId)
  assert.equal(newTask.status, 'completed')
  assert.ok(newTask.outputFile, 'retry task must record the downloaded output file')
  assert.equal(newTask.prompt, firstTask.prompt, 'retry must rebuild the same prompt')
  assert.equal(newTask.duration, firstTask.duration)
  assert.deepEqual(done.tasks.map(task => task.id), [firstTask.id, newTask.id], 'task order: old failed record then retry record')
  assert.equal(done.tasks.some(task => task.parentTaskId === newTask.id), false, 'a successful retry must not spawn further tasks')

  const doneShot = done.shots[0]
  assert.equal(doneShot.clip.status, 'ready')
  assert.equal(doneShot.clip.taskRecordId, newTask.id, 'shot.clip must point at the retry task')
  assert.ok(doneShot.clip.mediaId)
  const media = done.media.find(item => item.id === doneShot.clip.mediaId)
  assert.ok(media, 'retry clip media record must exist')
  assert.equal(media.role, 'clip')
  assert.equal(media.kind, 'video')
  assert.ok(media.file.startsWith('clips/'), `retry clip must be stored under clips/, got ${media.file}`)
  const clipPath = join(done.folder, media.file)
  assert.equal(existsSync(clipPath), true)
  const info = await probeMedia(clipPath)
  assert.equal(info.hasVideo, true)
  assert.equal(info.hasAudio, true)
  assert.equal(done.timeline.clips.length, 1)
  assert.equal(done.stage, 'clips_ready')
  assert.equal(mock.state.videoContentCalls.filter(call => call.method === 'GET' && call.taskId === createdCallB.taskId).length, 1, 'retry task content must be downloaded once')
  assert.equal(mock.state.videoContentCalls.filter(call => call.taskId === createdCallA.taskId).length, 0, 'failed task content must never be downloaded')
  assertNoSecrets(done, 'auto-retry project')
})

test('auto-retry: autoRetries:0 and non-retryable provider error codes leave the shot failed after one create', async t => {
  const { videoStudio, mock } = await setup(t)

  // ----- autoRetries:0 -> single attempt, failed shot, no second provider task -----
  mock.state.nextCreateOutcomes.push({
    status: 'failed',
    error: { code: 'video_generation_failed', message: 'mock provider failure' },
  })
  const p1 = await approvedSingleShotProject(videoStudio, 'No Auto Retry Shot')
  const started1 = await videoStudio.generateClips({ projectId: p1.id, confirmPaid: true, autoRetries: 0 })
  assert.equal(mock.state.videoCreates.length, 1)
  assert.equal(started1.tasks.length, 1)
  assert.equal(started1.tasks[0].attempt, 1)
  assert.equal(started1.tasks[0].maxAttempts, 1, 'autoRetries:0 means maxAttempts=1')
  const waited1 = await videoStudio.waitForProjectClips({ projectId: p1.id, intervalMs: 500, timeoutSeconds: 20 })
  assert.equal(waited1.timedOut, false, 'waitForProjectClips should settle once the only task has failed')
  assert.equal(mock.state.videoCreates.length, 1, 'autoRetries:0 must not create a second provider task')
  const failedProject1 = waited1.project
  assert.equal(failedProject1.tasks.length, 1, 'no retry task record may be created with autoRetries:0')
  const failedTask1 = failedProject1.tasks[0]
  assert.equal(failedTask1.id, started1.tasks[0].id)
  assert.equal(failedTask1.status, 'failed')
  assert.equal(failedTask1.attempt, 1)
  assert.equal(failedTask1.maxAttempts, 1)
  assert.equal(failedTask1.parentTaskId, null)
  assert.equal(failedTask1.providerTaskId, mock.state.videoCreates[0].taskId)
  assert.equal(failedTask1.error.code, 'video_generation_failed')
  const failedShot1 = failedProject1.shots[0]
  assert.equal(failedShot1.clip.status, 'failed')
  assert.equal(failedShot1.clip.taskRecordId, failedTask1.id)
  assert.equal(failedShot1.clip.mediaId, null)
  assert.ok(
    failedShot1.clip.error.includes('已自动重试 0 次仍失败'),
    `expected exhausted-retries message, got: ${failedShot1.clip.error}`,
  )
  assert.ok(failedShot1.clip.error.includes('mock provider failure'), `expected provider message, got: ${failedShot1.clip.error}`)
  assert.equal(failedProject1.tasks.some(task => task.parentTaskId === failedTask1.id), false, 'no child retry task may exist')
  assert.equal(mock.state.videoContentCalls.filter(call => call.taskId === failedTask1.providerTaskId).length, 0, 'failed task must not be downloaded')
  assert.equal(mock.state.tasks.size, 1, 'provider received exactly one create request')

  // ----- non-retryable provider error code (content_policy) -> no retry despite remaining attempts -----
  const createsBefore2 = mock.state.videoCreates.length
  mock.state.nextCreateOutcomes.push({
    status: 'failed',
    error: { code: 'content_policy', message: 'prompt rejected by content policy' },
  })
  const p2 = await approvedSingleShotProject(videoStudio, 'Content Policy Shot')
  const started2 = await videoStudio.generateClips({ projectId: p2.id, confirmPaid: true })
  assert.equal(mock.state.videoCreates.length, createsBefore2 + 1, 'initial submit posts once')
  assert.equal(started2.tasks.length, 1)
  assert.equal(started2.tasks[0].attempt, 1)
  assert.equal(started2.tasks[0].maxAttempts, 3, 'default retries are configured but must not be used for non-retryable errors')
  const waited2 = await videoStudio.waitForProjectClips({ projectId: p2.id, intervalMs: 500, timeoutSeconds: 20 })
  assert.equal(waited2.timedOut, false, 'waitForProjectClips should settle once the non-retryable task has failed')
  assert.equal(mock.state.videoCreates.length, createsBefore2 + 1, 'content_policy failure must not trigger an auto-retry create')
  const failedProject2 = waited2.project
  assert.equal(failedProject2.tasks.length, 1, 'non-retryable failure must not append a retry task record')
  const failedTask2 = failedProject2.tasks[0]
  assert.equal(failedTask2.id, started2.tasks[0].id)
  assert.equal(failedTask2.status, 'failed')
  assert.equal(failedTask2.error.code, 'content_policy')
  assert.equal(failedTask2.attempt, 1)
  assert.equal(failedTask2.maxAttempts, 3)
  assert.equal(failedTask2.parentTaskId, null)
  const failedShot2 = failedProject2.shots[0]
  assert.equal(failedShot2.clip.status, 'failed')
  assert.equal(failedShot2.clip.taskRecordId, failedTask2.id)
  assert.equal(failedShot2.clip.mediaId, null)
  assert.ok(
    failedShot2.clip.error.includes('该错误不适合自动重试'),
    `expected non-retryable message, got: ${failedShot2.clip.error}`,
  )
  assert.ok(
    failedShot2.clip.error.includes('prompt rejected by content policy'),
    `expected provider message, got: ${failedShot2.clip.error}`,
  )
  assert.equal(failedProject2.tasks.some(task => task.parentTaskId === failedTask2.id), false, 'no child retry task may exist')
  assert.equal(mock.state.tasks.size, createsBefore2 + 1, 'only the two initial provider tasks exist (one per project), no retry task')
  assert.equal(mock.state.videoContentCalls.filter(call => call.taskId === failedTask2.providerTaskId).length, 0, 'non-retryable failed task must not be downloaded')
  assertNoSecrets(failedProject2, 'non-retryable failure project')
})

test('static clip (still image + audio) is rejected and auto-retried with a stronger motion prompt', async t => {
  const { videoStudio, mock } = await setup(t)
  mock.state.contentQueue.push(fixtures.staticBytes, fixtures.mp4Bytes)
  const project = await approvedSingleShotProject(videoStudio, 'Static Retry')
  const started = await videoStudio.generateClips({ projectId: project.id, confirmPaid: true })
  assert.equal(started.tasks.length, 1)
  const firstTask = started.tasks[0]
  assert.ok(firstTask.prompt.includes('【运动硬性要求】'), 'initial prompt must enforce continuous motion')
  assert.equal(mock.state.videoCreates.length, 1)

  const waited = await videoStudio.waitForProjectClips({ projectId: project.id, intervalMs: 500, timeoutSeconds: 30 })
  assert.equal(waited.timedOut, false, 'waitForProjectClips timed out')
  assert.equal(mock.state.videoCreates.length, 2, 'static output must trigger exactly one auto retry')
  const retryCreate = mock.state.videoCreates[1]
  assert.ok(retryCreate.utf8.includes('【动态重试·必须明显运动】'), 'retry payload must carry the stronger motion-retry block')

  const done = waited.project
  const oldTask = done.tasks.find(task => task.id === firstTask.id)
  assert.equal(oldTask.status, 'failed')
  assert.equal(oldTask.error.code, 'video_static_output')
  assert.equal(oldTask.motion.static, true)
  const retryTask = done.tasks.find(task => task.id !== firstTask.id)
  assert.ok(retryTask, 'a retry task record must be appended')
  assert.equal(retryTask.parentTaskId, firstTask.id)
  assert.equal(retryTask.attempt, 2)
  assert.equal(retryTask.status, 'completed')
  assert.equal(retryTask.motion.static, false)
  assert.ok(retryTask.prompt.includes('【动态重试·必须明显运动】'))

  const shot = done.shots[0]
  assert.equal(shot.clip.status, 'ready', 'the animated retry result must be accepted')
  assert.equal(shot.clip.taskRecordId, retryTask.id)
  const media = done.media.find(item => item.id === shot.clip.mediaId)
  assert.ok(media)
  assert.equal(media.motion.static, false)
  assert.equal(done.media.some(item => item.motion?.static), false, 'the rejected static clip must not enter project media or the timeline')
  assertNoSecrets(done, 'static retry project')
})

test('static clip with autoRetries:0 is rejected as failed without creating another paid task', async t => {
  const { videoStudio, mock } = await setup(t)
  mock.state.contentQueue.push(fixtures.staticBytes)
  const project = await approvedSingleShotProject(videoStudio, 'Static No Retry')
  const started = await videoStudio.generateClips({ projectId: project.id, confirmPaid: true, autoRetries: 0 })
  assert.equal(started.tasks[0].maxAttempts, 1)
  const waited = await videoStudio.waitForProjectClips({ projectId: project.id, intervalMs: 500, timeoutSeconds: 20 })
  assert.equal(waited.timedOut, false)
  assert.equal(mock.state.videoCreates.length, 1, 'autoRetries:0 must not resubmit a static result')
  const done = waited.project
  const task = done.tasks[0]
  assert.equal(task.status, 'failed')
  assert.equal(task.error.code, 'video_static_output')
  assert.equal(task.motion.static, true)
  assert.equal(task.outputFile, '')
  const shot = done.shots[0]
  assert.equal(shot.clip.status, 'failed')
  assert.equal(shot.clip.mediaId, null)
  assert.match(shot.clip.error, /静态画面/)
  assert.equal(done.media.filter(item => item.role === 'clip').length, 0)
  assert.equal(done.edit.clips.length, 0, 'a rejected static clip must not be added to the timeline')
  assertNoSecrets(done, 'static no-retry project')
})

test('style and character consistency: locks, per-shot references, composed reference sheets and video prompt guards', async t => {
  const { videoStudio, studio, mock } = await setup(t)
  const maidAsset = await createStudioAsset(studio, '鲸鱼女仆角色设定', 'consistency-maid')
  const linxiaAsset = await createStudioAsset(studio, '林夏角色设定', 'consistency-linxia')
  const created = await videoStudio.createProject({
    sessionId: SESSION,
    title: 'Consistency Project',
    shotPlan: 'lines',
    sourceText: '鲸鱼女仆在客厅展示抱枕。\n林夏开心地接过抱枕。',
    targetDuration: 10,
    characterAssetIds: [maidAsset.id],
    characterName: '鲸鱼女仆',
    characterDescription: '蓝发Q版女仆',
    characterWardrobe: '深蓝白色女仆装',
  })
  assert.equal(created.shots.length, 2)
  const withLinxia = await videoStudio.addCharacter({
    projectId: created.id,
    name: '林夏',
    description: '黑发年轻女性',
    wardrobe: '米色针织开衫',
    referenceAssetId: linxiaAsset.id,
  })
  assert.equal(withLinxia.character.name, '林夏')
  assert.notEqual(withLinxia.character.id, 'char-main', 'adding a named character must not rename the existing main character')
  assert.equal(withLinxia.script.characters.length, 2)
  const maid = withLinxia.script.characters.find(character => character.name === '鲸鱼女仆')
  const linxia = withLinxia.script.characters.find(character => character.name === '林夏')
  assert.ok(maid.referenceMediaId && linxia.referenceMediaId)
  assert.equal(withLinxia.warnings.some(warning => warning.includes('尚未绑定参考图')), false)

  const [shotA, shotB] = created.shots
  const customA = 'CUSTOM-IMG-A: 竖屏画面，鲸鱼女仆举起抱枕'
  const customB = 'CUSTOM-IMG-B: 竖屏画面，林夏抱着抱枕'
  const customVideoA = 'CUSTOM-VID-A: 鲸鱼女仆举起抱枕轻轻晃动'
  const customVideoB = 'CUSTOM-VID-B: 林夏抱着抱枕转头微笑'
  const saved = await videoStudio.saveScript({
    projectId: created.id,
    title: 'Consistency Project',
    script: {
      title: 'Consistency Project',
      logline: '鲸鱼女仆与林夏展示抱枕',
      style: {
        visualStyle: '高质量2D动画电影风格，干净深色线稿与赛璐璐上色',
        colorPalette: '奶油白与海洋蓝',
        lighting: '柔和暖光',
        lens: '50mm 电影定焦镜头',
        film: '24fps 电影节奏',
        aspectRatio: '9:16',
        resolution: '720p',
        negative: '字幕、水印',
        continuity: '保持角色、服装与场景一致',
      },
      characters: withLinxia.script.characters,
      scenes: [{
        id: 'scene-consistency',
        title: '客厅',
        summary: '鲸鱼女仆向林夏展示抱枕',
        location: '客厅',
        timeOfDay: '傍晚',
        shots: [
          { id: shotA.id, title: '女仆展示', summary: '鲸鱼女仆在客厅举起奶油白抱枕', subjectAction: '鲸鱼女仆举起抱枕微笑', duration: 5, imagePrompt: customA, videoPrompt: customVideoA },
          { id: shotB.id, title: '林夏接过', summary: '林夏抱着奶油白抱枕微笑', subjectAction: '林夏接过抱枕微笑', duration: 5, imagePrompt: customB, videoPrompt: customVideoB },
        ],
      }],
    },
  })
  assert.equal(saved.shots[0].imagePrompt, customA, 'custom prompt stays untouched in the script')
  await videoStudio.approveScript({ projectId: created.id })
  const product = await videoStudio.uploadMedia({
    projectId: created.id,
    name: 'product.png',
    kind: 'image',
    data: makePng(80, 80, [235, 225, 210, 255]).toString('base64'),
  })
  assert.equal(product.media.kind, 'image')
  const editsBefore = mock.state.editCallsLog.length
  await videoStudio.generateImages({ projectId: created.id, referenceMediaId: product.media.id })
  const waited = await videoStudio.waitForProjectImages({ projectId: created.id, intervalMs: 200, timeoutSeconds: 25 })
  assert.equal(waited.timedOut, false, 'waitForProjectImages timed out')
  assert.equal(mock.state.editCallsLog.length, editsBefore + 2, 'each shot must use a reference-driven edit')
  const edits = mock.state.editCallsLog.slice(editsBefore)
  assert.ok(edits[0].utf8.includes('CUSTOM-IMG-A'))
  assert.ok(edits[0].utf8.includes('全局画风锁定'), 'generation must append the global style lock even to custom prompts')
  assert.ok(edits[0].utf8.includes('角色一致性锁定'), 'generation must append the character lock')
  assert.ok(edits[0].utf8.includes('鲸鱼女仆'))
  assert.ok(edits[0].utf8.includes('参考素材'))
  assert.equal(edits[0].utf8.includes('林夏：黑发年轻女性'), false, 'shot without 林夏 must not receive her character lock')
  assert.ok(edits[1].utf8.includes('林夏'))
  assert.ok(edits[1].utf8.includes('CUSTOM-IMG-B'))

  const project = waited.project
  const [finalA, finalB] = project.shots
  assert.deepEqual(
    finalA.image.referenceMediaIds.slice().sort(),
    [maid.referenceMediaId, product.media.id].sort(),
    'shot A must combine its character reference with the explicit product reference',
  )
  assert.deepEqual(
    finalB.image.referenceMediaIds.slice().sort(),
    [linxia.referenceMediaId, product.media.id].sort(),
    'shot B must combine its own character reference with the product reference',
  )
  assert.ok(finalA.image.prompt.includes('【全局画风锁定】'))
  assert.ok(finalA.image.prompt.includes('【角色一致性锁定】'))
  assert.ok(Object.keys(project.referenceAssets).filter(key => key.startsWith('sheet:')).length >= 2, 'composed reference sheets must be cached')
  const refFiles = await fs.readdir(join(project.folder, 'images', 'references'))
  assert.ok(refFiles.length >= 2, `expected composed reference sheets on disk, got ${refFiles.join(', ')}`)
  assertNoSecrets(project, 'consistency project after images')

  await videoStudio.approveImages({ projectId: created.id })
  const createsBefore = mock.state.videoCreates.length
  await videoStudio.generateClips({ projectId: created.id, confirmPaid: true })
  assert.equal(mock.state.videoCreates.length, createsBefore + 2)
  const videoCreates = mock.state.videoCreates.slice(createsBefore)
  const videoCall = videoCreates.find(call => call.utf8.includes('CUSTOM-VID-A'))
  assert.ok(videoCall, 'one clip payload must carry CUSTOM-VID-A')
  const otherVideoCall = videoCreates.find(call => call !== videoCall)
  assert.ok(otherVideoCall && otherVideoCall.utf8.includes('CUSTOM-VID-B'))
  assert.ok(videoCall.utf8.includes('【全局画风锁定】'), 'video payload must carry the style lock')
  assert.ok(videoCall.utf8.includes('【角色一致性锁定】'), 'video payload must carry the character lock')
  assert.ok(videoCall.utf8.includes('【运动硬性要求】'), 'video payload must still carry the motion guard')
})

test('missing character reference triggers a warning and never borrows another character reference', async t => {
  const { videoStudio, studio } = await setup(t)
  const maidAsset = await createStudioAsset(studio, '鲸鱼女仆角色设定', 'warn-maid')
  const created = await videoStudio.createProject({
    sessionId: SESSION,
    title: 'Missing Ref',
    sourceText: '鲸鱼女仆向林夏展示抱枕。',
    targetDuration: 8,
    characterAssetIds: [maidAsset.id],
    characterName: '鲸鱼女仆',
    characterDescription: '蓝发女仆',
  })
  assert.equal(created.warnings.some(warning => warning.includes('鲸鱼女仆') && warning.includes('尚未绑定参考图')), false)
  const withMissing = await videoStudio.addCharacter({ projectId: created.id, name: '林夏', description: '黑发女孩' })
  assert.equal(withMissing.character.referenceMediaId, null, 'a new character must not silently borrow another character reference')
  assert.ok(
    withMissing.warnings.some(warning => warning.includes('林夏') && warning.includes('尚未绑定参考图')),
    `expected missing-reference warning for 林夏, got: ${withMissing.warnings.join(' | ')}`,
  )
  const linxiaAsset = await createStudioAsset(studio, '林夏角色设定', 'warn-linxia')
  const fixed = await videoStudio.addCharacter({ projectId: created.id, name: '林夏', referenceAssetId: linxiaAsset.id })
  assert.ok(fixed.character.referenceMediaId)
  assert.equal(fixed.warnings.some(warning => warning.includes('林夏') && warning.includes('尚未绑定参考图')), false)
})

test('scene locks reach video prompts and per-shot transitions drive rendering until overridden', async t => {
  const { videoStudio, mock } = await setup(t)
  const created = await videoStudio.createProject({
    sessionId: SESSION,
    title: 'Scene Consistency',
    sourceText: '清晨的森林里薄雾流动。\n夜晚的营地里篝火燃起。',
    targetDuration: 10,
  })
  assert.equal(created.shots.length, 2)
  const [shotA, shotB] = created.shots
  await videoStudio.saveScript({
    projectId: created.id,
    title: 'Scene Consistency',
    script: {
      title: 'Scene Consistency',
      style: { visualStyle: '高质量2D动画电影', aspectRatio: '16:9', resolution: '720p' },
      scenes: [
        {
          id: 'scene-a', title: '清晨森林', location: '森林石桥', timeOfDay: '清晨', summary: '薄雾笼罩的森林石桥。',
          shots: [{ id: shotA.id, title: '入林', summary: '林夏走过石桥。', duration: 5, transition: '淡入淡出 0.4s', imagePrompt: 'CUSTOM SCENE A', videoPrompt: 'CUSTOM VIDEO A' }],
        },
        {
          id: 'scene-b', title: '夜晚营地', location: '营地', timeOfDay: '夜晚', summary: '篝火旁的营地。',
          shots: [{ id: shotB.id, title: '篝火', summary: '林夏坐在篝火旁。', duration: 5, transition: '硬切', imagePrompt: 'CUSTOM SCENE B', videoPrompt: 'CUSTOM VIDEO B' }],
        },
      ],
    },
  })
  await videoStudio.approveScript({ projectId: created.id })
  const board = await uploadFixturePng(videoStudio, created.id)
  for (const shot of created.shots) {
    await videoStudio.setShotImage({ projectId: created.id, shotId: shot.id, mediaId: board.media.id })
  }
  await videoStudio.approveImages({ projectId: created.id })
  await videoStudio.generateClips({ projectId: created.id, confirmPaid: true })
  assert.equal(mock.state.videoCreates.length, 2)
  assert.ok(mock.state.videoCreates[0].utf8.includes('清晨森林'))
  assert.ok(mock.state.videoCreates[0].utf8.includes('森林石桥'))
  assert.ok(mock.state.videoCreates[0].utf8.includes('【场景一致性锁定】'))
  assert.equal(mock.state.videoCreates[0].utf8.includes('夜晚营地'), false)
  assert.ok(mock.state.videoCreates[1].utf8.includes('夜晚营地'))
  assert.ok(mock.state.videoCreates[1].utf8.includes('【场景一致性锁定】'))
  const waited = await videoStudio.waitForProjectClips({ projectId: created.id, intervalMs: 500, timeoutSeconds: 25 })
  assert.equal(waited.timedOut, false)
  assert.equal(waited.project.shots.every(shot => shot.clip.status === 'ready'), true)

  const first = await videoStudio.renderProject({ projectId: created.id })
  assert.equal(first.render.transitions.length, 1)
  assert.equal(first.render.transitions[0].type, 'dissolve')
  assert.equal(first.render.transitions[0].duration, 0.4)
  assert.equal(existsSync(first.render.outputPath), true)

  const overridden = await videoStudio.editProject({
    projectId: created.id,
    operations: [{ op: 'set_transition', type: 'fade', duration: 0.8 }],
    render: true,
  })
  assert.equal(overridden.render.transitions.length, 1)
  assert.equal(overridden.render.transitions[0].duration, 0.8)
  const restored = await videoStudio.editProject({
    projectId: created.id,
    operations: [{ op: 'set_transition', useScript: true }],
    render: true,
  })
  assert.equal(restored.render.transitions[0].type, 'dissolve')
  assert.equal(restored.render.transitions[0].duration, 0.4)
  assert.equal(restored.project.edit.transitionCustomized, false)
})

test('project list can include all conversations and relocateProject moves files to default and custom locations', async t => {
  const { videoStudio, home, videoOut } = await setup(t)
  const main = await videoStudio.createProject({ sessionId: SESSION, title: 'Main Session Project', sourceText: SHORT_STORY })
  const other = await videoStudio.createProject({ sessionId: 'session-other', title: 'Other Session Project', sourceText: SHORT_STORY })
  const customSource = join(home, 'custom-source')
  const project = await videoStudio.createProject({ sessionId: 'session-other', title: 'Movable Project', sourceText: SHORT_STORY, folder: customSource })
  await fs.writeFile(join(customSource, 'clips', 'marker.txt'), 'hello')
  const mutable = videoStudio.getMutable(project.id)
  mutable.renders.push({
    id: 'render-test',
    mediaId: null,
    file: 'final/marker.mp4',
    outputPath: join(customSource, 'final', 'marker.mp4'),
    createdAt: new Date().toISOString(),
  })
  await videoStudio.persist(mutable)

  // 默认仍按对话过滤；all=true 时返回所有对话的项目（界面据此跨对话展示）。
  assert.equal(videoStudio.listProjects(SESSION).some(row => row.id === other.id), false)
  const all = videoStudio.listProjects(SESSION, { all: true })
  assert.equal(all.some(row => row.id === main.id), true)
  assert.equal(all.some(row => row.id === other.id), true)
  assert.equal(all.some(row => row.id === project.id), true)

  // 不能移动到另一个项目正在使用的文件夹。
  await expectError(() => videoStudio.relocateProject({ projectId: project.id, folder: main.folder }), 'PROJECT_FOLDER_IN_USE')
  // 新位置不能在当前项目文件夹内部。
  await expectError(() => videoStudio.relocateProject({ projectId: project.id, folder: join(customSource, 'inside') }), 'INVALID_SETTINGS')

  // 移动到默认位置：在设置里的 videoOutputDir 下自动建立独立子文件夹。
  const movedDefault = await videoStudio.relocateProject({ projectId: project.id, mode: 'default' })
  assert.equal(movedDefault.relocated, true)
  assert.equal(movedDefault.managedFolder, true)
  assert.equal(resolve(movedDefault.outputDir), resolve(videoOut))
  assert.equal(resolve(movedDefault.folder).startsWith(resolve(videoOut)), true)
  assert.ok(movedDefault.folder.includes(project.id.split('-').pop().slice(0, 8)))
  assert.equal(existsSync(join(movedDefault.folder, 'clips', 'marker.txt')), true)
  assert.equal(existsSync(customSource), false, '旧文件夹应在移动后移除')
  assert.equal(movedDefault.renders.find(render => render.id === 'render-test').outputPath, join(movedDefault.folder, 'final', 'marker.mp4'))
  assert.equal(videoStudio.listProjects(SESSION, { all: true }).find(row => row.id === project.id).folder, movedDefault.folder)

  // 已经在默认位置时再次移动是安全的 no-op。
  const noop = await videoStudio.relocateProject({ projectId: project.id, mode: 'default' })
  assert.equal(noop.relocated, false)
  assert.equal(noop.folder, movedDefault.folder)

  // 自定义位置：已有非空文件夹被拒绝，空文件夹可用。
  const occupied = join(home, 'occupied-target')
  await fs.mkdir(occupied, { recursive: true })
  await fs.writeFile(join(occupied, 'occupied.txt'), 'x')
  await expectError(() => videoStudio.relocateProject({ projectId: project.id, folder: occupied }), 'PROJECT_FOLDER_IN_USE')
  const newHome = join(home, 'new-home-for-project')
  await fs.mkdir(newHome, { recursive: true })
  const movedCustom = await videoStudio.relocateProject({ projectId: project.id, folder: newHome })
  assert.equal(movedCustom.relocated, true)
  assert.equal(movedCustom.folder, resolve(newHome))
  assert.equal(movedCustom.managedFolder, false)
  assert.equal(existsSync(join(newHome, 'clips', 'marker.txt')), true)
  assert.equal(existsSync(join(newHome, 'project.json')), true)
  assert.equal(existsSync(movedDefault.folder), false)
  assert.equal(movedCustom.renders.find(render => render.id === 'render-test').outputPath, join(newHome, 'final', 'marker.mp4'))

  // 有进行中的任务时拒绝移动。
  const busyProject = videoStudio.getMutable(project.id)
  busyProject.tasks.push({ id: 'task-active', shotId: null, status: 'in_progress', createdAt: new Date().toISOString() })
  await expectError(() => videoStudio.relocateProject({ projectId: project.id, folder: join(home, 'blocked') }), 'PROJECT_BUSY')
})

test('video types drive createProject style/duration and setProjectVideoType reapplies the style template', async t => {
  const { videoStudio } = await setup(t)
  const typed = await videoStudio.createProject({
    sessionId: SESSION,
    title: '带货测试',
    sourceText: SHORT_STORY,
    videoType: '带货视频',
  })
  assert.equal(typed.videoType, 'ecommerce')
  assert.equal(typed.videoTypeLabel, '带货视频')
  assert.equal(typed.videoTypeInfo.label, '带货视频')
  assert.match(typed.videoTypeInfo.voiceGuide, /旁白/)
  assert.equal(typed.script.videoType, 'ecommerce')
  assert.equal(typed.targetDuration, 25)
  assert.equal(typed.styleDefaults.aspectRatio, '9:16')
  assert.equal(typed.script.style.aspectRatio, '9:16')
  assert.match(typed.script.style.visualStyle, /商业广告/)
  assert.equal(typed.shots.reduce((sum, shot) => sum + shot.duration, 0), 25)
  for (const shot of typed.shots) {
    assert.ok(shot.imagePrompt.includes('【视频类型】带货视频'))
    assert.ok(shot.videoPrompt.includes('【视频类型】带货视频'))
    assert.ok(shot.imagePrompt.includes('商业广告'))
  }

  const overridden = await videoStudio.createProject({
    sessionId: SESSION,
    title: '短剧覆盖',
    sourceText: SHORT_STORY,
    videoType: '短剧',
    aspectRatio: '16:9',
    targetDuration: 30,
  })
  assert.equal(overridden.videoType, 'short_drama')
  assert.equal(overridden.styleDefaults.aspectRatio, '16:9')
  assert.equal(overridden.script.style.aspectRatio, '16:9')
  assert.equal(overridden.targetDuration, 30)
  assert.match(overridden.script.style.visualStyle, /影视剧/)

  await expectError(
    () => videoStudio.createProject({ sessionId: SESSION, title: '无类型', sourceText: SHORT_STORY, videoType: '不存在的类型' }),
    'INVALID_REQUEST',
    /未知的视频类型/,
  )
  const listed = videoStudio.listProjects(SESSION).find(row => row.id === typed.id)
  assert.equal(listed.videoType, 'ecommerce')
  assert.equal(listed.videoTypeLabel, '带货视频')

  const plain = await videoStudio.createProject({ sessionId: SESSION, title: '通用项目', sourceText: SHORT_STORY })
  assert.equal(plain.videoType, '')
  assert.equal(plain.videoTypeInfo, null)
  assert.equal('videoType' in plain.script, false)
  assert.equal(plain.script.style.visualStyle.includes('商业广告'), false)
  const mutable = videoStudio.getMutable(plain.id)
  const shot0 = mutable.script.scenes[0].shots[0]
  shot0.image = { ...shot0.image, status: 'ready', prompt: shot0.imagePrompt, stale: false, file: 'images/fake.png' }
  mutable.approvals.scriptAt = new Date().toISOString()
  mutable.approvals.imagesAt = new Date().toISOString()
  await videoStudio.persist(mutable)
  const applied = await videoStudio.setProjectVideoType({ projectId: plain.id, videoType: '搞怪短视频' })
  assert.equal(applied.videoType, 'funny_short')
  assert.equal(applied.videoTypeLabel, '搞怪短视频')
  assert.equal(applied.script.videoType, 'funny_short')
  assert.match(applied.script.style.visualStyle, /夸张搞怪/)
  assert.equal(applied.styleDefaults.aspectRatio, '9:16')
  assert.ok(applied.shots.every(shot => shot.imagePrompt.includes('【视频类型】搞怪短视频')))
  assert.ok(applied.shots.every(shot => shot.videoPrompt.includes('【视频类型】搞怪短视频')))
  assert.equal(applied.approvals.scriptAt, null)
  assert.equal(applied.approvals.imagesAt, null)
  assert.equal(applied.shots[0].image.stale, true)

  // applyStyle:false keeps the custom style fields but switches the type label and prompt genre note.
  const labelOnly = await videoStudio.setProjectVideoType({ projectId: plain.id, videoType: '知识口播', applyStyle: false })
  assert.equal(labelOnly.videoType, 'knowledge')
  assert.equal(labelOnly.videoTypeInfo.label, '知识口播')
  assert.match(labelOnly.script.style.visualStyle, /夸张搞怪/)
  assert.ok(labelOnly.shots.every(shot => shot.imagePrompt.includes('【视频类型】知识口播')))

  const cleared = await videoStudio.setProjectVideoType({ projectId: plain.id, videoType: '', applyStyle: true })
  assert.equal(cleared.videoType, '')
  assert.equal(cleared.videoTypeInfo, null)
  assert.equal('videoType' in cleared.script, false)
  assert.match(cleared.script.style.visualStyle, /夸张搞怪/)
  assert.ok(cleared.shots.every(shot => shot.imagePrompt.includes('【视频类型】') === false))
  await expectError(
    () => videoStudio.setProjectVideoType({ projectId: plain.id, videoType: '不存在' }),
    'INVALID_REQUEST',
    /未知的视频类型/,
  )
})
