import test, { before, after } from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { promises as fs } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve, sep } from 'node:path'
import { makeMockContext } from './helpers.js'
import { ImageStudio } from '../src/host/service.js'
import { VideoStudio } from '../src/host/video-service.js'
import { ImageError, inspectImage, validateImage } from '../src/host/util.js'
import { probeMedia, resolveMediaTools, runFfmpeg } from '../src/host/media.js'

const KEY_IMAGE = 'sk-timeline-image-secret'
const KEY_VIDEO = 'sk-timeline-video-secret'
const SESSION = 'session-timeline'
const STORY = [
  '清晨的森林里薄雾流动，林夏背着行囊穿过石桥，她望向远方的山顶。“我们一定要在天黑前赶到。”她轻声说。',
  '黄昏时山顶忽然燃起大火，火焰映红天空，守卫大喊：“快撤！山体要崩塌了！”巨石滚落，尘土冲天。',
].join('\n')

let fixtures = null

before(async () => {
  const tools = resolveMediaTools()
  assert.equal(tools.available, true, `bundled FFmpeg/FFprobe is required: ${tools.error}`)
  const dir = mkdtempSync(join(tmpdir(), 'ph-timeline-fixtures-'))
  const mp4 = join(dir, 'fixture.mp4')
  const mp3 = join(dir, 'fixture.mp3')
  // 2 second, 320x180 h264 video with an AAC sine wave audio track.
  await runFfmpeg([
    '-hide_banner', '-loglevel', 'error', '-y',
    '-f', 'lavfi', '-t', '2', '-i', 'testsrc2=size=320x180:rate=30',
    '-f', 'lavfi', '-t', '2', '-i', 'sine=frequency=440:sample_rate=44100',
    '-c:v', 'libx264', '-preset', 'ultrafast', '-pix_fmt', 'yuv420p',
    '-c:a', 'aac', '-b:a', '128k', '-ac', '2', '-t', '2',
    '-movflags', '+faststart', mp4,
  ])
  // 1.5 second MP3 used as the uploaded audio track.
  await runFfmpeg([
    '-hide_banner', '-loglevel', 'error', '-y',
    '-f', 'lavfi', '-t', '1.5', '-i', 'sine=frequency=440:sample_rate=44100',
    '-c:a', 'libmp3lame', '-b:a', '96k', mp3,
  ])
  const mp4Bytes = readFileSync(mp4)
  const mp3Bytes = readFileSync(mp3)
  const videoInfo = await probeMedia(mp4)
  assert.equal(videoInfo.hasVideo, true)
  assert.equal(videoInfo.hasAudio, true)
  assert.equal(videoInfo.width, 320)
  assert.equal(videoInfo.height, 180)
  assert.ok(Math.abs(videoInfo.duration - 2) < 0.1)
  const audioInfo = await probeMedia(mp3)
  assert.equal(audioInfo.hasAudio, true)
  assert.ok(Math.abs(audioInfo.duration - 1.5) < 0.15)
  fixtures = { dir, mp4, mp3, mp4Bytes, mp3Bytes }
})

after(() => {
  if (fixtures) rmSync(fixtures.dir, { recursive: true, force: true })
})

/* --------------------------------- helpers -------------------------------- */

async function setup(t) {
  const home = mkdtempSync(join(tmpdir(), 'ph-timeline-'))
  const imageOut = join(home, 'image-out')
  const videoOut = join(home, 'video-out')
  const previousHome = process.env.DSH_HOME
  process.env.DSH_HOME = home
  const ctx = makeMockContext()
  // Keep a separate credential record per key so the image and video keys coexist.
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
  let studio = null
  let videoStudio = null
  t.after(async () => {
    if (videoStudio) {
      try { await videoStudio.dispose() } catch {}
    }
    if (studio) {
      try { await studio.dispose() } catch {}
    }
    if (previousHome === undefined) delete process.env.DSH_HOME
    else process.env.DSH_HOME = previousHome
    await fs.rm(home, { recursive: true, force: true })
  })
  studio = new ImageStudio(ctx, { pluginVersion: '0.1.0', dshVersion: '0.3.0-rc.1' })
  await studio.init()
  await studio.saveSettingsWithSecret({
    baseUrl: 'http://127.0.0.1:9/v1',
    generateModel: 'gpt-image-1',
    editModel: 'gpt-image-1',
    outputDir: imageOut,
    defaultSize: 'auto',
    defaultQuality: 'auto',
    defaultCount: 1,
    apiKey: KEY_IMAGE,
    videoBaseUrl: 'http://127.0.0.1:9/v1',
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
  return { home, imageOut, videoOut, ctx, studio, videoStudio }
}

function assertClose(actual, expected, tolerance, label) {
  assert.ok(
    Number.isFinite(actual) && Math.abs(actual - expected) <= tolerance,
    `${label || 'value'}: expected ${expected} ± ${tolerance}, got ${actual}`,
  )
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

function assertAllMediaInside(project, label) {
  for (const media of project.media) {
    assert.equal(media.file.includes('..'), false, `${label}: media path must stay relative (${media.file})`)
    const file = join(project.folder, media.file)
    assertInside(project.folder, file, `${label}: media ${media.id} (${media.file})`)
    assert.equal(existsSync(file), true, `${label}: media file missing ${media.file}`)
  }
}

async function listFilesRecursive(dir) {
  const out = []
  let entries = []
  try {
    entries = await fs.readdir(dir, { withFileTypes: true })
  } catch (error) {
    if (error?.code === 'ENOENT') return out
    throw error
  }
  for (const entry of entries) {
    const full = join(dir, entry.name)
    if (entry.isDirectory()) out.push(...await listFilesRecursive(full))
    else out.push(full)
  }
  return out.sort()
}

function mediaUrl(projectId, mediaId) {
  return `/ph-image/video-file/${projectId}/${mediaId}`
}

async function createTimelineProject(videoStudio) {
  const project = await videoStudio.createProject({ sessionId: SESSION, title: '时间线测试', sourceText: STORY })
  assert.equal(project.timeline.clips.length, 0)
  assert.equal(project.timeline.audioTracks.length, 0)
  assert.equal(project.timeline.duration, 0)
  return project
}

async function uploadVideoMaterial(videoStudio, projectId) {
  const uploaded = await videoStudio.uploadMedia({
    projectId,
    name: 'fixture.mp4',
    data: fixtures.mp4Bytes.toString('base64'),
  })
  assert.equal(uploaded.media.kind, 'video')
  assert.equal(uploaded.media.role, 'upload')
  assert.equal(uploaded.media.hasAudio, true)
  assert.equal(uploaded.media.width, 320)
  assert.equal(uploaded.media.height, 180)
  assert.ok(Math.abs(uploaded.media.duration - 2) < 0.2)
  return uploaded
}

async function uploadAudioMaterial(videoStudio, projectId) {
  const uploaded = await videoStudio.uploadMedia({
    projectId,
    name: 'fixture.mp3',
    data: fixtures.mp3Bytes.toString('base64'),
  })
  assert.equal(uploaded.media.kind, 'audio')
  assert.equal(uploaded.media.role, 'upload')
  assert.ok(Math.abs(uploaded.media.duration - 1.5) < 0.15)
  return uploaded
}

/* ---------------------------------- tests --------------------------------- */

test('project.timeline exposes clip offsets, durations, urls and audio tracks after add_clip/add_audio and trim/speed', async t => {
  const { videoStudio } = await setup(t)
  const created = await createTimelineProject(videoStudio)
  const projectId = created.id
  const video = await uploadVideoMaterial(videoStudio, projectId)
  const audio = await uploadAudioMaterial(videoStudio, projectId)
  const vidDur = video.media.duration
  const audDur = audio.media.duration

  // Uploading media alone does not put anything on the timeline.
  assert.equal(video.project.timeline.clips.length, 0)
  assert.equal(video.project.timeline.duration, 0)

  const edited1 = await videoStudio.editProject({
    projectId,
    operations: [
      { op: 'add_clip', mediaId: video.media.id, title: '开场', insertAt: 0 },
      { op: 'add_audio', mediaId: audio.media.id, kind: 'bgm', title: '背景音乐', volume: 0.6, start: 0.25 },
    ],
  })
  assert.equal(edited1.render, null)
  const project1 = edited1.project
  assert.equal(project1.edit.clips.length, 1)
  assert.equal(project1.edit.audioTracks.length, 1)

  const timeline1 = project1.timeline
  assert.equal(timeline1.clips.length, 1)
  const clip1 = timeline1.clips[0]
  assert.equal(clip1.id, project1.edit.clips[0].id)
  assert.equal(clip1.mediaId, video.media.id)
  assert.equal(clip1.shotId, null)
  assert.equal(clip1.title, '开场')
  assert.equal(clip1.kind, 'video')
  assert.equal(clip1.url, mediaUrl(projectId, video.media.id))
  assert.equal(clip1.offset, 0)
  assert.equal(clip1.sourceStart, 0)
  assert.equal(clip1.speed, 1)
  assertClose(clip1.duration, vidDur, 1e-6, 'timeline clip duration')
  assertClose(clip1.sourceDuration, vidDur, 1e-6, 'timeline clip sourceDuration')
  assertClose(clip1.sourceEnd, vidDur, 1e-6, 'timeline clip sourceEnd')
  assert.equal(clip1.mediaDuration, vidDur)
  assert.equal(clip1.hasAudio, true)
  assert.deepEqual(clip1.thumbnailUrls, [], 'timeline has no thumbnails before ensureTimelineAssets')
  assert.equal(clip1.waveformUrl, '')
  assertClose(timeline1.duration, vidDur, 1e-6, 'timeline duration')

  assert.equal(timeline1.audioTracks.length, 1)
  const track1 = timeline1.audioTracks[0]
  assert.equal(track1.id, project1.edit.audioTracks[0].id)
  assert.equal(track1.mediaId, audio.media.id)
  assert.equal(track1.kind, 'bgm')
  assert.equal(track1.title, '背景音乐')
  assert.equal(track1.start, 0.25)
  assert.equal(track1.volume, 0.6)
  assert.equal(track1.loop, false)
  assertClose(track1.duration, audDur, 1e-6, 'audio track duration')
  assert.equal(track1.url, mediaUrl(projectId, audio.media.id))
  assert.equal(track1.waveformUrl, '')

  assert.equal(timeline1.fps, 30)
  assert.equal(timeline1.width, 1280)
  assert.equal(timeline1.height, 720)
  assertNoSecrets(project1, 'timeline project after add_clip/add_audio')

  // Trim + speed on the first clip, then append a second clip: offsets and durations follow.
  const edited2 = await videoStudio.editProject({
    projectId,
    operations: [
      { op: 'trim', clipId: clip1.id, start: 0.2, duration: 1.2 },
      { op: 'speed', clipId: clip1.id, speed: 2 },
      { op: 'add_clip', mediaId: video.media.id, title: '第二段', start: 0, duration: 1, speed: 1 },
    ],
  })
  const project2 = edited2.project
  assert.equal(project2.edit.clips.length, 2)
  assert.equal(project2.edit.audioTracks.length, 1)
  const timeline2 = project2.timeline
  assert.equal(timeline2.clips.length, 2)
  assert.deepEqual(timeline2.clips.map(clip => clip.id), project2.edit.clips.map(clip => clip.id))

  const [first, second] = timeline2.clips
  assert.equal(first.id, clip1.id)
  assert.equal(first.offset, 0)
  assert.equal(first.sourceStart, 0.2)
  assertClose(first.sourceDuration, 1.2, 1e-9, 'trimmed sourceDuration')
  assert.equal(first.speed, 2)
  assertClose(first.duration, 0.6, 1e-9, 'trimmed + 2x output duration')
  assertClose(first.sourceEnd, 1.4, 1e-9, 'trimmed sourceEnd')

  assert.equal(second.title, '第二段')
  assert.equal(second.mediaId, video.media.id)
  assert.equal(second.sourceStart, 0)
  assertClose(second.sourceDuration, 1, 1e-9, 'second sourceDuration')
  assert.equal(second.speed, 1)
  assertClose(second.duration, 1, 1e-9, 'second clip duration')
  assertClose(second.offset, 0.6, 1e-9, 'second clip offset')
  assertClose(timeline2.duration, 1.6, 1e-9, 'timeline duration after trim/speed + second clip')

  // Audio track is still exposed with the same values after the second edit.
  assert.equal(timeline2.audioTracks.length, 1)
  assert.equal(timeline2.audioTracks[0].id, track1.id)
  assert.equal(timeline2.audioTracks[0].start, 0.25)
  assert.equal(timeline2.audioTracks[0].volume, 0.6)
  assertClose(timeline2.audioTracks[0].duration, audDur, 1e-6, 'audio track duration after second edit')
  assert.equal(timeline2.audioTracks[0].url, mediaUrl(projectId, audio.media.id))

  // The persisted project view recomputes the same timeline.
  const reloaded = await videoStudio.getProject(projectId, { sync: false })
  assert.equal(reloaded.timeline.clips.length, 2)
  assertClose(reloaded.timeline.clips[0].duration, 0.6, 1e-9, 'reloaded first clip duration')
  assertClose(reloaded.timeline.clips[1].offset, 0.6, 1e-9, 'reloaded second clip offset')
  assertClose(reloaded.timeline.duration, 1.6, 1e-9, 'reloaded timeline duration')
  assertNoSecrets(reloaded, 'reloaded timeline project')
})

test('split_clip splits trimmed + speed-adjusted clips on the output timeline and preserves total duration', async t => {
  const { videoStudio } = await setup(t)
  const created = await createTimelineProject(videoStudio)
  const projectId = created.id
  const video = await uploadVideoMaterial(videoStudio, projectId)
  const vidDur = video.media.duration

  // Clip: start 0.2, duration 1.2, speed 1.5 => output duration 0.8s.
  const added = await videoStudio.editProject({
    projectId,
    operations: [{ op: 'add_clip', mediaId: video.media.id, title: '待切分', start: 0.2, duration: 1.2, speed: 1.5 }],
  })
  const clipId = added.project.edit.clips[0].id
  const addedTimeline = added.project.timeline
  assert.equal(addedTimeline.clips.length, 1)
  assert.equal(addedTimeline.clips[0].sourceStart, 0.2)
  assert.equal(addedTimeline.clips[0].speed, 1.5)
  assertClose(addedTimeline.clips[0].duration, 0.8, 1e-9, 'pre-split output duration')
  assertClose(addedTimeline.duration, 0.8, 1e-9, 'pre-split timeline duration')
  const revisionBefore = added.project.edit.revision

  // Invalid split positions reject INVALID_EDIT and leave the timeline untouched.
  for (const at of [0, -0.5, undefined, 0.02, 0.78, 0.8, 1.5]) {
    await expectImageError(
      () => videoStudio.editProject({ projectId, operations: [{ op: 'split_clip', clipId, at }] }),
      'INVALID_EDIT',
      /split_clip|切分位置必须位于片段内部/,
    )
  }
  const afterInvalid = await videoStudio.getProject(projectId, { sync: false })
  assert.equal(afterInvalid.edit.clips.length, 1)
  assert.equal(afterInvalid.edit.clips[0].start, 0.2)
  assert.equal(afterInvalid.edit.clips[0].duration, 1.2)
  assert.equal(afterInvalid.edit.clips[0].speed, 1.5)
  assert.equal(afterInvalid.edit.revision, revisionBefore, 'rejected split must not bump the edit revision')
  assertClose(afterInvalid.timeline.duration, 0.8, 1e-9, 'timeline duration after rejected splits')

  // Split at 0.3 output seconds => source offset 0.45s.
  const split = await videoStudio.editProject({ projectId, operations: [{ op: 'split_clip', clipId, at: 0.3 }] })
  const clips = split.project.edit.clips
  assert.equal(clips.length, 2)
  const [first, second] = clips
  assert.equal(first.id, clipId, 'first half keeps the original clip id')
  assert.notEqual(second.id, clipId)
  assert.equal(first.shotId, null)
  assert.equal(second.shotId, null)
  assert.equal(first.title, '待切分')
  assert.equal(second.title, '待切分')
  assert.equal(first.start, 0.2)
  assertClose(first.duration, 0.45, 1e-9, 'first half source duration')
  assert.equal(first.speed, 1.5)
  assertClose(second.start, 0.65, 1e-9, 'second half source start')
  assertClose(second.duration, 0.75, 1e-9, 'second half source duration')
  assert.equal(second.speed, 1.5)
  assertClose(first.duration + second.duration, 1.2, 1e-9, 'source duration preserved across split')

  const splitTimeline = split.project.timeline
  assert.equal(splitTimeline.clips.length, 2)
  assert.deepEqual(splitTimeline.clips.map(clip => clip.id), [first.id, second.id])
  const [tlFirst, tlSecond] = splitTimeline.clips
  assert.equal(tlFirst.offset, 0)
  assertClose(tlFirst.duration, 0.3, 1e-9, 'first half output duration')
  assertClose(tlFirst.sourceStart, 0.2, 1e-9, 'first half timeline sourceStart')
  assertClose(tlFirst.sourceDuration, 0.45, 1e-9, 'first half timeline sourceDuration')
  assert.equal(tlFirst.speed, 1.5)
  assertClose(tlSecond.offset, 0.3, 1e-9, 'second half timeline offset')
  assertClose(tlSecond.duration, 0.5, 1e-9, 'second half output duration')
  assertClose(tlSecond.sourceStart, 0.65, 1e-9, 'second half timeline sourceStart')
  assertClose(tlSecond.sourceDuration, 0.75, 1e-9, 'second half timeline sourceDuration')
  assert.equal(tlSecond.speed, 1.5)
  assertClose(tlFirst.duration + tlSecond.duration, 0.8, 1e-9, 'output duration preserved across split')
  assertClose(splitTimeline.duration, 0.8, 1e-9, 'split timeline duration')
  assertNoSecrets(split.project, 'project after split_clip')

  // Render after the split still succeeds with the original total duration.
  const rendered = await videoStudio.renderProject({ projectId })
  assert.ok(rendered.render)
  assert.equal(rendered.render.clipCount, 2)
  assert.equal(rendered.render.audioTrackCount, 0)
  assert.deepEqual(rendered.render.clips.map(item => item.clipId), [first.id, second.id])
  assert.equal(existsSync(rendered.render.outputPath), true)
  const renderedInfo = await probeMedia(rendered.render.outputPath)
  assert.equal(renderedInfo.hasVideo, true)
  assert.equal(renderedInfo.hasAudio, true)
  assert.ok(
    Math.abs(renderedInfo.duration - 0.8) < 0.2,
    `render after split duration ${renderedInfo.duration} should stay about 0.8s`,
  )
  assertClose(rendered.project.timeline.duration, 0.8, 1e-9, 'timeline duration after render')

  // Splitting a missing clip rejects with CLIP_NOT_FOUND.
  await expectImageError(
    () => videoStudio.editProject({ projectId, operations: [{ op: 'split_clip', clipId: 'clip-missing', at: 0.1 }] }),
    'CLIP_NOT_FOUND',
    /找不到时间线片段/,
  )

  // Splitting a null-duration clip keeps the tail open-ended and preserves the total.
  const withOpen = await videoStudio.editProject({
    projectId,
    operations: [{ op: 'add_clip', mediaId: video.media.id, title: '无时长片段', start: 0.4, speed: 1.5 }],
  })
  const openClip = withOpen.project.edit.clips[2]
  assert.ok(openClip)
  assert.equal(openClip.duration, null)
  assert.equal(openClip.start, 0.4)
  assert.equal(openClip.speed, 1.5)
  const openTimelineBefore = withOpen.project.timeline
  assert.equal(openTimelineBefore.clips.length, 3)
  const openBefore = openTimelineBefore.clips[2]
  assertClose(openBefore.sourceStart, 0.4, 1e-9, 'open clip sourceStart before split')
  assertClose(openBefore.sourceDuration, vidDur - 0.4, 1e-6, 'open clip sourceDuration before split')
  assertClose(openBefore.duration, (vidDur - 0.4) / 1.5, 1e-6, 'open clip output duration before split')
  assertClose(openTimelineBefore.duration, 0.8 + (vidDur - 0.4) / 1.5, 1e-6, 'timeline duration before open split')

  const splitOpen = await videoStudio.editProject({ projectId, operations: [{ op: 'split_clip', clipId: openClip.id, at: 0.2 }] })
  const openClips = splitOpen.project.edit.clips
  assert.equal(openClips.length, 4)
  const openFirst = openClips[2]
  const openSecond = openClips[3]
  assert.equal(openFirst.id, openClip.id)
  assert.notEqual(openSecond.id, openClip.id)
  assert.equal(openFirst.shotId, null)
  assert.equal(openSecond.shotId, null)
  assert.equal(openFirst.start, 0.4)
  assertClose(openFirst.duration, 0.3, 1e-9, 'open clip first half source duration')
  assertClose(openSecond.start, 0.7, 1e-9, 'open clip second half source start')
  assert.equal(openSecond.duration, null, 'second half of a null-duration clip stays open-ended')
  assert.equal(openSecond.speed, 1.5)

  const openTimelineAfter = splitOpen.project.timeline
  assert.equal(openTimelineAfter.clips.length, 4)
  const [o0, o1, o2, o3] = openTimelineAfter.clips
  assertClose(o0.offset, 0, 1e-9, 'clip 0 offset')
  assertClose(o0.duration, 0.3, 1e-9, 'clip 0 output duration')
  assertClose(o1.offset, 0.3, 1e-9, 'clip 1 offset')
  assertClose(o1.duration, 0.5, 1e-9, 'clip 1 output duration')
  assertClose(o2.offset, 0.8, 1e-9, 'split-open first half offset follows previous clips')
  assertClose(o2.duration, 0.2, 1e-9, 'split-open first half output duration')
  assertClose(o2.sourceStart, 0.4, 1e-9, 'split-open first half sourceStart')
  assertClose(o2.sourceDuration, 0.3, 1e-9, 'split-open first half sourceDuration')
  assertClose(o3.offset, 1.0, 1e-9, 'split-open second half offset')
  assertClose(o3.sourceStart, 0.7, 1e-9, 'split-open second half sourceStart')
  assertClose(o3.sourceDuration, vidDur - 0.7, 1e-6, 'split-open second half sourceDuration')
  assertClose(o3.duration, (vidDur - 0.7) / 1.5, 1e-6, 'split-open second half output duration')
  assertClose(o3.sourceEnd, vidDur, 1e-6, 'split-open second half reaches end of source')
  assertClose(o2.duration + o3.duration, openBefore.duration, 1e-6, 'open-ended split preserves output duration')
  assertClose(openTimelineAfter.duration, 1.0 + (vidDur - 0.7) / 1.5, 1e-6, 'timeline duration after open-ended split')
  assertNoSecrets(splitOpen.project, 'project after open-ended split')
})

test('extractFrame saves PNG frames inside frames/ with source time derived from clip start and speed', async t => {
  const { videoStudio } = await setup(t)
  const created = await createTimelineProject(videoStudio)
  const projectId = created.id
  const video = await uploadVideoMaterial(videoStudio, projectId)
  const audio = await uploadAudioMaterial(videoStudio, projectId)
  const vidDur = video.media.duration

  // Clip with start 0.5s and speed 2x; at=0.25 output seconds => source time 0.5 + 0.25 * 2 = 1.0s.
  const added = await videoStudio.editProject({
    projectId,
    operations: [{ op: 'add_clip', mediaId: video.media.id, title: '抽帧片段', start: 0.5, speed: 2 }],
  })
  const clipId = added.project.edit.clips[0].id

  const fromClip = await videoStudio.extractFrame({ projectId, clipId, at: 0.25 })
  const frame = fromClip.media
  assert.equal(frame.kind, 'image')
  assert.equal(frame.role, 'frame')
  assert.equal(frame.sourceTime, 1.0)
  assert.equal(frame.sourceMediaId, video.media.id)
  assert.equal(frame.clipId, clipId)
  assert.equal(frame.duration, 0)
  assert.equal(frame.width, video.media.width)
  assert.equal(frame.height, video.media.height)
  assert.equal(frame.width, 320)
  assert.equal(frame.height, 180)
  assert.equal(frame.mime, 'image/png')
  assert.equal(frame.url, mediaUrl(projectId, frame.id))
  assert.ok(frame.file.startsWith('frames/frame-'), `frame file must live in frames/: ${frame.file}`)
  assert.ok(frame.file.endsWith('.png'))
  assert.ok(frame.name.endsWith('-1.00s.png'), `frame name should record the source time: ${frame.name}`)
  const framePath = join(fromClip.project.folder, frame.file)
  assertInside(join(fromClip.project.folder, 'frames'), framePath, 'extracted frame')
  assert.equal(existsSync(framePath), true)
  const frameBuffer = await fs.readFile(framePath)
  const frameInfo = validateImage(frameBuffer)
  assert.equal(frameInfo.mime, 'image/png')
  assert.equal(frameInfo.width, video.media.width)
  assert.equal(frameInfo.height, video.media.height)
  assert.deepEqual(inspectImage(frameBuffer), frameInfo)
  const frameRecord = fromClip.project.media.find(item => item.id === frame.id)
  assert.ok(frameRecord, 'frame media record must be added to the project')
  assert.equal(frameRecord.kind, 'image')
  assert.equal(frameRecord.role, 'frame')
  assert.equal(frameRecord.file, frame.file)
  assert.equal(frameRecord.sourceMediaId, video.media.id)
  assert.equal(frameRecord.sourceTime, 1.0)
  assert.equal(frameRecord.clipId, clipId)
  assertNoSecrets(fromClip.project, 'project after clip extractFrame')

  // From mediaId + time works without a clip.
  const fromMedia = await videoStudio.extractFrame({ projectId, mediaId: video.media.id, time: 0.75 })
  assert.equal(fromMedia.media.role, 'frame')
  assert.equal(fromMedia.media.kind, 'image')
  assert.equal(fromMedia.media.sourceMediaId, video.media.id)
  assert.equal(fromMedia.media.clipId, null)
  assert.equal(fromMedia.media.sourceTime, 0.75)
  assert.equal(fromMedia.media.width, 320)
  assert.equal(fromMedia.media.height, 180)
  assert.equal(fromMedia.media.url, mediaUrl(projectId, fromMedia.media.id))
  const mediaFramePath = join(fromMedia.project.folder, fromMedia.media.file)
  assertInside(join(fromMedia.project.folder, 'frames'), mediaFramePath, 'extracted frame from media')
  assert.equal(existsSync(mediaFramePath), true)
  const mediaFrameInfo = validateImage(await fs.readFile(mediaFramePath))
  assert.equal(mediaFrameInfo.mime, 'image/png')
  assert.equal(mediaFrameInfo.width, 320)
  assert.equal(mediaFrameInfo.height, 180)

  // Time near/beyond the end clamps to duration - 0.05.
  const maxTime = Math.max(0, vidDur - 0.05)
  const clamped = await videoStudio.extractFrame({ projectId, mediaId: video.media.id, time: 50 })
  assert.equal(clamped.media.role, 'frame')
  assertClose(clamped.media.sourceTime, maxTime, 1e-9, 'clamped sourceTime')
  assert.ok(clamped.media.sourceTime <= maxTime + 1e-9)
  assert.ok(clamped.media.name.endsWith(`-${maxTime.toFixed(2)}s.png`), `clamped frame name: ${clamped.media.name}`)
  const clampedPath = join(clamped.project.folder, clamped.media.file)
  assertInside(join(clamped.project.folder, 'frames'), clampedPath, 'clamped frame')
  assert.equal(existsSync(clampedPath), true)
  const clampedInfo = validateImage(await fs.readFile(clampedPath))
  assert.equal(clampedInfo.mime, 'image/png')
  assert.equal(clampedInfo.width, 320)
  assert.equal(clampedInfo.height, 180)

  // Non-video media, missing clip, and missing selector are rejected without writing frames.
  const framesBeforeErrors = await listFilesRecursive(join(clamped.project.folder, 'frames'))
  await expectImageError(
    () => videoStudio.extractFrame({ projectId, mediaId: audio.media.id, time: 0.5 }),
    'INVALID_MEDIA',
    /只能从视频素材抽帧/,
  )
  await expectImageError(
    () => videoStudio.extractFrame({ projectId, clipId: 'clip-missing', at: 0.1 }),
    'CLIP_NOT_FOUND',
    /找不到时间线片段/,
  )
  await expectImageError(() => videoStudio.extractFrame({ projectId }), 'INVALID_REQUEST', /clipId 或 mediaId/)
  assert.deepEqual(await listFilesRecursive(join(clamped.project.folder, 'frames')), framesBeforeErrors)
  assert.equal((await videoStudio.getProject(projectId, { sync: false })).media.filter(item => item.role === 'frame').length, 3)

  // Extract from an added clip after split_clip: the second half's start and speed drive the source time.
  const split = await videoStudio.editProject({ projectId, operations: [{ op: 'split_clip', clipId, at: 0.3 }] })
  const secondClip = split.project.edit.clips[1]
  assert.equal(split.project.edit.clips.length, 2)
  assertClose(secondClip.start, 1.1, 1e-9, 'second half start after split')
  assert.equal(secondClip.speed, 2)
  assert.equal(secondClip.duration, null)
  const fromSecondHalf = await videoStudio.extractFrame({ projectId, clipId: secondClip.id, at: 0.05 })
  const afterSplitFrame = fromSecondHalf.media
  assert.equal(afterSplitFrame.role, 'frame')
  assert.equal(afterSplitFrame.kind, 'image')
  assert.equal(afterSplitFrame.clipId, secondClip.id)
  assert.equal(afterSplitFrame.sourceMediaId, video.media.id)
  assertClose(afterSplitFrame.sourceTime, 1.2, 1e-9, 'frame sourceTime after split')
  assert.equal(afterSplitFrame.width, 320)
  assert.equal(afterSplitFrame.height, 180)
  assert.equal(afterSplitFrame.url, mediaUrl(projectId, afterSplitFrame.id))
  assert.ok(afterSplitFrame.file.startsWith('frames/frame-'))
  const afterSplitPath = join(fromSecondHalf.project.folder, afterSplitFrame.file)
  assertInside(join(fromSecondHalf.project.folder, 'frames'), afterSplitPath, 'frame extracted after split')
  assert.equal(existsSync(afterSplitPath), true)
  const afterSplitInfo = validateImage(await fs.readFile(afterSplitPath))
  assert.equal(afterSplitInfo.mime, 'image/png')
  assert.equal(afterSplitInfo.width, 320)
  assert.equal(afterSplitInfo.height, 180)
  const allFrames = fromSecondHalf.project.media.filter(item => item.role === 'frame')
  assert.equal(allFrames.length, 4)
  for (const record of allFrames) {
    assert.equal(record.kind, 'image')
    assert.equal(record.file.startsWith('frames/frame-'), true)
    assert.equal(record.file.endsWith('.png'), true)
    const file = join(fromSecondHalf.project.folder, record.file)
    assertInside(fromSecondHalf.project.folder, file, 'frame media record')
    assert.equal(existsSync(file), true)
  }
  assert.equal(await fs.readdir(join(fromSecondHalf.project.folder, 'frames')).then(rows => rows.filter(name => name.endsWith('.png')).length), 4)
  assertNoSecrets(fromSecondHalf.project, 'project after split extractFrame')
})

test('ensureTimelineAssets generates thumbnails and waveforms, is idempotent and regenerates on force', async t => {
  const { videoStudio } = await setup(t)
  const created = await createTimelineProject(videoStudio)
  const projectId = created.id
  const video = await uploadVideoMaterial(videoStudio, projectId)
  const audio = await uploadAudioMaterial(videoStudio, projectId)
  const vidDur = video.media.duration

  const edited = await videoStudio.editProject({
    projectId,
    operations: [
      { op: 'add_clip', mediaId: video.media.id, title: '主片段', start: 0, duration: null, speed: 1 },
      { op: 'add_audio', mediaId: audio.media.id, kind: 'bgm', title: '背景音乐', volume: 0.5, start: 0 },
    ],
  })
  assert.deepEqual(edited.project.timeline.clips[0].thumbnailUrls, [])
  assert.equal(edited.project.timeline.clips[0].waveformUrl, '')
  assert.equal(edited.project.timeline.audioTracks[0].waveformUrl, '')

  const first = await videoStudio.ensureTimelineAssets({ projectId })
  assert.deepEqual(first.warnings, [])
  const project1 = first.project
  const expectedThumbCount = Math.min(8, Math.max(3, Math.round(vidDur / 1.5)))
  assert.ok(expectedThumbCount >= 3, 'a 2s video must get at least 3 thumbnails')
  const thumbMedias = project1.media.filter(item => item.role === 'thumbnail' && item.sourceMediaId === video.media.id)
  assert.equal(thumbMedias.length, expectedThumbCount)
  assert.ok(thumbMedias.length >= 3 && thumbMedias.length <= 8)

  const clipView = project1.timeline.clips[0]
  assert.equal(clipView.thumbnailUrls.length, expectedThumbCount)
  const thumbIds = thumbMedias.map(item => item.id)
  assert.deepEqual(clipView.thumbnailUrls, thumbIds.map(id => mediaUrl(projectId, id)))
  assert.deepEqual(project1.thumbnails[video.media.id].mediaIds, thumbIds)
  assert.equal(project1.thumbnails[video.media.id].times.length, expectedThumbCount)
  for (const thumb of thumbMedias) {
    assert.equal(thumb.kind, 'image')
    assert.equal(thumb.role, 'thumbnail')
    assert.equal(thumb.sourceMediaId, video.media.id)
    assert.ok(thumb.file.startsWith('frames/thumbs/'), `thumbnail file must be under frames/thumbs/: ${thumb.file}`)
    assert.ok(thumb.file.endsWith('.jpg'))
    assert.ok(thumb.sourceTime > 0 && thumb.sourceTime < vidDur)
    const path = join(project1.folder, thumb.file)
    assertInside(join(project1.folder, 'frames'), path, 'thumbnail file')
    assert.equal(existsSync(path), true)
    const buffer = await fs.readFile(path)
    const info = validateImage(buffer)
    assert.equal(info.mime, 'image/jpeg')
    assert.equal(info.width, 160)
    assert.ok(info.height > 0 && info.height <= 160)
    assert.deepEqual(inspectImage(buffer), info)
    assert.equal(thumb.mime, info.mime)
    assert.equal(thumb.width, info.width)
    assert.equal(thumb.height, info.height)
  }

  // Waveforms: video-with-audio clip media and the audio track media both get one.
  const videoWave = project1.waveforms[video.media.id]
  const audioWave = project1.waveforms[audio.media.id]
  assert.ok(videoWave?.mediaId, 'video clip media (with audio) must get a waveform')
  assert.ok(audioWave?.mediaId, 'audio track media must get a waveform')
  assert.notEqual(videoWave.mediaId, audioWave.mediaId)
  assert.equal(clipView.waveformUrl, mediaUrl(projectId, videoWave.mediaId))
  const trackView = project1.timeline.audioTracks[0]
  assert.equal(trackView.waveformUrl, mediaUrl(projectId, audioWave.mediaId))
  assert.equal(trackView.url, mediaUrl(projectId, audio.media.id))
  const waveExpectations = [
    { id: videoWave.mediaId, source: video.media.id },
    { id: audioWave.mediaId, source: audio.media.id },
  ]
  for (const { id, source } of waveExpectations) {
    const wave = project1.media.find(item => item.id === id)
    assert.ok(wave, `waveform media ${id} must exist`)
    assert.equal(wave.kind, 'image')
    assert.equal(wave.role, 'waveform')
    assert.equal(wave.sourceMediaId, source)
    assert.ok(wave.file.startsWith('frames/wave/'), `waveform file must be under frames/wave/: ${wave.file}`)
    assert.ok(wave.file.endsWith('.png'))
    const path = join(project1.folder, wave.file)
    assertInside(join(project1.folder, 'frames'), path, 'waveform file')
    assert.equal(existsSync(path), true)
    const buffer = await fs.readFile(path)
    const info = validateImage(buffer)
    assert.equal(info.mime, 'image/png')
    assert.equal(info.width, 480)
    assert.equal(info.height, 80)
    assert.deepEqual(inspectImage(buffer), info)
    assert.equal(wave.mime, info.mime)
    assert.equal(wave.width, info.width)
    assert.equal(wave.height, info.height)
  }
  assertAllMediaInside(project1, 'timeline assets project')
  assertNoSecrets(project1, 'timeline assets project')

  // Second call without force is a no-op: same media ids/count and no new files.
  const framesDir = join(project1.folder, 'frames')
  const filesAfterFirst = await listFilesRecursive(framesDir)
  assert.equal(filesAfterFirst.length, expectedThumbCount + 2, 'frames/ should hold thumbnails and waveforms only')
  const mediaIdsAfterFirst = project1.media.map(item => item.id)
  const second = await videoStudio.ensureTimelineAssets({ projectId })
  assert.deepEqual(second.warnings, [])
  const project2 = second.project
  assert.deepEqual(project2.media.map(item => item.id), mediaIdsAfterFirst)
  assert.equal(project2.media.length, project1.media.length)
  assert.deepEqual(project2.thumbnails, project1.thumbnails)
  assert.deepEqual(project2.waveforms, project1.waveforms)
  assert.deepEqual(project2.timeline.clips[0].thumbnailUrls, clipView.thumbnailUrls)
  assert.equal(project2.timeline.clips[0].waveformUrl, clipView.waveformUrl)
  assert.equal(project2.timeline.audioTracks[0].waveformUrl, trackView.waveformUrl)
  assert.deepEqual(await listFilesRecursive(framesDir), filesAfterFirst, 'idempotent call must not create new files')

  // force:true regenerates: new media ids replace the old derived entries and URLs change.
  const forced = await videoStudio.ensureTimelineAssets({ projectId, force: true })
  assert.deepEqual(forced.warnings, [])
  const project3 = forced.project
  const oldThumbIds = new Set(thumbIds)
  const oldWaveIds = new Set([videoWave.mediaId, audioWave.mediaId])
  const oldThumbUrls = new Set(clipView.thumbnailUrls)
  const newThumbMedias = project3.media.filter(item => item.role === 'thumbnail')
  const newWaveMedias = project3.media.filter(item => item.role === 'waveform')
  assert.equal(newThumbMedias.length, expectedThumbCount)
  assert.equal(newWaveMedias.length, 2)
  const currentIds = new Set(project3.media.map(item => item.id))
  for (const id of [...oldThumbIds, ...oldWaveIds]) {
    assert.equal(currentIds.has(id), false, `old derived media ${id} must be replaced`)
  }
  for (const item of newThumbMedias) {
    assert.equal(oldThumbIds.has(item.id), false)
    assert.equal(item.role, 'thumbnail')
    assert.equal(item.kind, 'image')
    assert.equal(item.sourceMediaId, video.media.id)
    assert.equal(existsSync(join(project3.folder, item.file)), true)
    const info = validateImage(await fs.readFile(join(project3.folder, item.file)))
    assert.equal(info.mime, 'image/jpeg')
    assert.equal(info.width, 160)
  }
  for (const item of newWaveMedias) {
    assert.equal(oldWaveIds.has(item.id), false)
    assert.equal(item.role, 'waveform')
    assert.equal(item.kind, 'image')
    assert.equal(existsSync(join(project3.folder, item.file)), true)
    const info = validateImage(await fs.readFile(join(project3.folder, item.file)))
    assert.equal(info.mime, 'image/png')
    assert.equal(info.width, 480)
    assert.equal(info.height, 80)
  }
  assert.equal(project3.media.filter(item => item.role === 'thumbnail' && item.sourceMediaId === video.media.id).length, expectedThumbCount)
  assert.equal(project3.media.filter(item => item.role === 'waveform' && item.sourceMediaId === video.media.id).length, 1)
  assert.equal(project3.media.filter(item => item.role === 'waveform' && item.sourceMediaId === audio.media.id).length, 1)
  // Original uploaded media entries are untouched.
  assert.ok(project3.media.find(item => item.id === video.media.id && item.role === 'upload'))
  assert.ok(project3.media.find(item => item.id === audio.media.id && item.role === 'upload'))

  const forcedClipView = project3.timeline.clips[0]
  const forcedTrackView = project3.timeline.audioTracks[0]
  assert.equal(forcedClipView.thumbnailUrls.length, expectedThumbCount)
  for (const url of forcedClipView.thumbnailUrls) {
    assert.equal(oldThumbUrls.has(url), false, 'forced thumbnails must use new media URLs')
    const id = url.split('/').pop()
    assert.ok(currentIds.has(id))
    assert.equal(project3.media.find(item => item.id === id).role, 'thumbnail')
  }
  assert.deepEqual(
    forcedClipView.thumbnailUrls,
    project3.thumbnails[video.media.id].mediaIds.map(id => mediaUrl(projectId, id)),
  )
  assert.equal(forcedClipView.waveformUrl, mediaUrl(projectId, project3.waveforms[video.media.id].mediaId))
  assert.equal(forcedTrackView.waveformUrl, mediaUrl(projectId, project3.waveforms[audio.media.id].mediaId))
  assert.notEqual(forcedClipView.waveformUrl, clipView.waveformUrl)
  assert.notEqual(forcedTrackView.waveformUrl, trackView.waveformUrl)
  assert.equal(forcedTrackView.url, mediaUrl(projectId, audio.media.id))
  assertAllMediaInside(project3, 'forced timeline assets project')
  assertNoSecrets(project3, 'forced timeline assets project')
})

test('regression: timeline assets + split_clip + extractFrame + render keep counts, paths and secrets intact', async t => {
  const { videoStudio } = await setup(t)
  const created = await createTimelineProject(videoStudio)
  const projectId = created.id
  const video = await uploadVideoMaterial(videoStudio, projectId)
  const audio = await uploadAudioMaterial(videoStudio, projectId)
  const vidDur = video.media.duration

  const edited = await videoStudio.editProject({
    projectId,
    operations: [
      { op: 'add_clip', mediaId: video.media.id, title: '主片段', start: 0.2, duration: 1.2, speed: 1.5 },
      { op: 'add_audio', mediaId: audio.media.id, kind: 'bgm', title: '背景音乐', volume: 0.5, start: 0 },
    ],
  })
  const clipId = edited.project.edit.clips[0].id
  assertClose(edited.project.timeline.duration, 0.8, 1e-9, 'pre-split timeline duration')

  const assets = await videoStudio.ensureTimelineAssets({ projectId })
  assert.deepEqual(assets.warnings, [])
  assert.ok(assets.project.timeline.clips[0].thumbnailUrls.length >= 3)
  assert.notEqual(assets.project.timeline.clips[0].waveformUrl, '')
  assert.notEqual(assets.project.timeline.audioTracks[0].waveformUrl, '')

  const split = await videoStudio.editProject({ projectId, operations: [{ op: 'split_clip', clipId, at: 0.3 }] })
  assert.equal(split.project.edit.clips.length, 2)
  const [firstClip, secondClip] = split.project.edit.clips
  assertClose(split.project.timeline.duration, 0.8, 1e-9, 'post-split timeline duration')

  // Extract a frame from the second half: start 0.65 + at 0.1 * speed 1.5 = 0.8s.
  const frameRes = await videoStudio.extractFrame({ projectId, clipId: secondClip.id, at: 0.1 })
  const frame = frameRes.media
  assert.equal(frame.role, 'frame')
  assert.equal(frame.kind, 'image')
  assert.equal(frame.clipId, secondClip.id)
  assertClose(frame.sourceTime, 0.8, 1e-9, 'frame sourceTime in regression')
  assert.equal(frame.width, 320)
  assert.equal(frame.height, 180)
  assert.equal(frame.url, mediaUrl(projectId, frame.id))
  assert.ok(frame.file.startsWith('frames/frame-'))

  // Render the full edited timeline.
  const rendered = await videoStudio.renderProject({ projectId })
  const project = rendered.project
  const render = rendered.render
  assert.ok(render)
  assert.equal(render.clipCount, 2, 'render record must count both split clips')
  assert.equal(render.audioTrackCount, 1, 'render record must count the audio track')
  assert.equal(render.subtitleCueCount, 0)
  assert.equal(render.clips.length, 2)
  assert.deepEqual(render.clips.map(item => item.clipId), [firstClip.id, secondClip.id])
  assert.deepEqual(render.clips.map(item => item.mediaId), [video.media.id, video.media.id])
  const renderClip0 = render.clips[0]
  const renderClip1 = render.clips[1]
  assertClose(renderClip0.start, 0.2, 1e-9, 'render clip 0 source start')
  assertClose(renderClip0.duration, 0.45, 1e-9, 'render clip 0 source duration')
  assert.equal(renderClip0.speed, 1.5)
  assertClose(renderClip1.start, 0.65, 1e-9, 'render clip 1 source start')
  assertClose(renderClip1.duration, 0.75, 1e-9, 'render clip 1 source duration')
  assert.equal(renderClip1.speed, 1.5)
  assert.equal(project.renders.length, 1)
  assert.equal(project.latestRenderId, render.id)
  assert.equal(render.url, mediaUrl(projectId, render.mediaId))
  const finalDir = join(project.folder, 'final')
  assert.ok(render.outputPath.startsWith(resolve(finalDir) + sep), 'render output must stay in final/')
  assertInside(finalDir, render.outputPath, 'regression render output')
  assert.equal(existsSync(render.outputPath), true)
  assert.equal(render.file.startsWith('final/'), true)
  const renderMedia = project.media.find(item => item.id === render.mediaId)
  assert.ok(renderMedia)
  assert.equal(renderMedia.kind, 'video')
  assert.equal(renderMedia.role, 'render')
  assert.equal(renderMedia.file, render.file)
  assert.equal(renderMedia.url, render.url)
  const info = await probeMedia(render.outputPath)
  assert.equal(info.hasVideo, true)
  assert.equal(info.hasAudio, true)
  assert.equal(info.width, 1280)
  assert.equal(info.height, 720)
  assert.ok(
    Math.abs(info.duration - 0.8) < 0.2,
    `regression render duration ${info.duration} should stay about 0.8s`,
  )

  // Timeline view is still consistent and carries thumbnail/waveform URLs.
  const timeline = project.timeline
  assert.equal(timeline.clips.length, 2)
  assert.deepEqual(timeline.clips.map(clip => clip.id), [firstClip.id, secondClip.id])
  assertClose(timeline.clips[0].offset, 0, 1e-9, 'timeline clip 0 offset')
  assertClose(timeline.clips[0].duration, 0.3, 1e-9, 'timeline clip 0 duration')
  assertClose(timeline.clips[1].offset, 0.3, 1e-9, 'timeline clip 1 offset')
  assertClose(timeline.clips[1].duration, 0.5, 1e-9, 'timeline clip 1 duration')
  assertClose(timeline.duration, 0.8, 1e-9, 'timeline duration after render')
  assert.equal(timeline.audioTracks.length, 1)
  assert.equal(timeline.audioTracks[0].url, mediaUrl(projectId, audio.media.id))
  assert.ok(timeline.clips.every(clip => clip.thumbnailUrls.length >= 3))
  assert.ok(timeline.clips.every(clip => clip.waveformUrl.length > 0))
  assert.ok(timeline.audioTracks[0].waveformUrl.length > 0)

  // Every media record (uploads, thumbnails, waveforms, frame, render) resolves inside the project folder.
  assertAllMediaInside(project, 'regression project')
  // No keys leak through any public payload or the persisted project mirror.
  assertNoSecrets(project, 'regression project')
  assertNoSecrets(render, 'regression render record')
  assertNoSecrets(frame, 'regression frame record')
  assertNoSecrets(assets.project, 'regression timeline assets project')
  const diskProject = JSON.parse(await fs.readFile(join(project.folder, 'project.json'), 'utf8'))
  assertNoSecrets(diskProject, 'regression persisted project.json')
  const storeFile = join(process.env.DSH_HOME, 'data', 'ph-dsh-image', 'video-projects', `${projectId}.json`)
  const storedProject = JSON.parse(await fs.readFile(storeFile, 'utf8'))
  assertNoSecrets(storedProject, 'regression stored project json')
})
