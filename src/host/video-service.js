import { constants as fsConstants, promises as fs, existsSync } from 'node:fs'
import { basename, dirname, extname, join, relative, resolve, sep } from 'node:path'
import { createRequire } from 'node:module'
import { createKnowledgeStore } from './knowledge/store.js'
import { planKnowledge } from './knowledge/engine.js'
import { auditClips } from './clip-audit.js'
import { validateVideoOutputDirectory } from './settings.js'
import {
  ensureDirs,
  pluginPaths,
  readJson,
  SerialWriter,
  writeJsonAtomic,
} from './storage.js'
import {
  clipText,
  decodeBase64,
  fail,
  ImageError,
  inspectImage,
  newId,
  normalizeDirectory,
  safeFilename,
  sha256,
  slugifyPrompt,
  validateImage,
} from './util.js'
import {
  buildVideoPayload,
  createVideoTask,
  downloadVideoContent,
  estimateVideoCost,
  getVideoTask,
  synthesizeSpeech,
} from './video-provider.js'
import {
  analyzeVideoMotion,
  burnSubtitles,
  formatSrt,
  mixAudio,
  probeMedia,
  renderSequence,
  resolveMediaTools,
  runFfmpeg,
} from './media.js'
import { applyPresetsToPrompt, getVfxCatalog, matchCameraPresets, matchVfxPresets } from './video-vfx.js'
import {
  applyConsistencyGuards,
  applyMotionGuard,
  ASPECT_RATIOS,
  adaptScriptToTarget,
  assertScriptShape,
  autoScript,
  buildShotImagePrompt,
  buildShotVideoPrompt,
  charactersForShot,
  compileImagePrompt,
  compilePromptsForScript,
  compileVideoPrompt,
  findShot,
  listShots,
  normalizeStyle,
  normalizeScript,
  RESOLUTIONS,
  sceneForShot,
} from './video-script.js'
import { getVideoType, listVideoTypes, videoTypeStyle } from './video-types.js'

const require = createRequire(import.meta.url)
const TASK_LIMIT = 200
const MEDIA_LIMIT = 400
const RENDER_LIMIT = 50
const MAX_UPLOAD_BYTES = 45 * 1024 * 1024
const MAX_VIDEO_URL_BYTES = 2 * 1024 * 1024 * 1024
const POLL_THROTTLE_MS = 1500
const DEFAULT_AUTO_RETRIES = 2
const AUTO_RETRY_MAX = 5
const NON_RETRYABLE_VIDEO_CODES = /content[_-]?policy|policy|moderation|safety|invalid|forbidden|auth|permission|quota|insufficient/i
const KNOWN_MODES = ['text_to_video', 'image_to_video', 'first_last', 'reference', 'edit', 'extend']

function now() {
  return new Date().toISOString()
}

function text(value, max = 1000) {
  return clipText(typeof value === 'string' ? value : value == null ? '' : String(value), max).trim()
}

function num(value, fallback, min = -Infinity, max = Infinity) {
  const n = Number(value)
  if (!Number.isFinite(n)) return fallback
  return Math.min(max, Math.max(min, n))
}

function uniqueId(candidate, seen, prefix) {
  let id = text(candidate, 120).replace(/[^A-Za-z0-9_-]/g, '') || newId(prefix)
  if (seen.has(id)) {
    let i = 2
    while (seen.has(`${id}-${i}`)) i++
    id = `${id}-${i}`
  }
  seen.add(id)
  return id
}

function emptyEdit() {
  return {
    clips: [],
    transition: { type: 'none', duration: 0.5, color: 'black' },
    transitionCustomized: false,
    audioTracks: [],
    subtitles: { enabled: false, cues: [], source: 'manual' },
    render: { fps: 30, width: null, height: null, resolution: '', aspectRatio: '' },
    customized: false,
    revision: 0,
  }
}

function emptyShotState() {
  return {
    image: { status: 'none', assetId: null, mediaId: null, referenceMediaId: null, referenceStudioAssetId: null, jobId: null, file: '', prompt: '', error: '', generatedAt: null, stale: false },
    clip: { status: 'none', taskRecordId: null, mediaId: null, mode: '', prompt: '', error: '', stale: false },
  }
}

function normalizeEdit(raw) {
  const base = emptyEdit()
  const input = raw && typeof raw === 'object' ? raw : {}
  base.clips = Array.isArray(input.clips) ? input.clips.slice(0, 300).map(normalizeTimelineClip).filter(Boolean) : []
  base.transition = normalizeTransition(input.transition)
  base.transitionCustomized = input.transitionCustomized === true
  base.audioTracks = Array.isArray(input.audioTracks)
    ? input.audioTracks.slice(0, 30).map(normalizeAudioTrack).filter(Boolean)
    : []
  const subs = input.subtitles && typeof input.subtitles === 'object' ? input.subtitles : {}
  base.subtitles = {
    enabled: subs.enabled === true,
    source: subs.source === 'script' ? 'script' : 'manual',
    cues: Array.isArray(subs.cues) ? subs.cues.slice(0, 500).map(normalizeCue).filter(Boolean) : [],
  }
  const render = input.render && typeof input.render === 'object' ? input.render : {}
  base.render = {
    fps: Math.round(num(render.fps, 30, 12, 60)),
    width: render.width ? Math.round(num(render.width, 0, 160, 4096)) : null,
    height: render.height ? Math.round(num(render.height, 0, 160, 4096)) : null,
    resolution: RESOLUTIONS.includes(render.resolution) ? render.resolution : '',
    aspectRatio: ASPECT_RATIOS.includes(render.aspectRatio) ? render.aspectRatio : '',
  }
  base.customized = input.customized === true
  base.revision = Number.isInteger(input.revision) ? input.revision : 0
  return base
}

function normalizeTimelineClip(raw) {
  if (!raw || typeof raw !== 'object') return null
  const id = text(raw.id, 120)
  const mediaId = text(raw.mediaId, 120)
  if (!id || !mediaId) return null
  const duration = raw.duration === null || raw.duration === undefined || raw.duration === '' ? null : num(raw.duration, null, 0.2, 3600)
  return {
    id,
    mediaId,
    shotId: text(raw.shotId, 120) || null,
    title: text(raw.title, 200) || '片段',
    start: num(raw.start, 0, 0, 3600),
    duration,
    speed: num(raw.speed, 1, 0.25, 4),
    volume: num(raw.volume, 1, 0, 4),
    muted: raw.muted === true,
  }
}

function normalizeTransition(raw) {
  const input = raw && typeof raw === 'object' ? raw : {}
  return {
    type: ['fade', 'dissolve'].includes(input.type) ? input.type : 'none',
    duration: num(input.duration, 0.5, 0, 2),
    color: input.color === 'white' ? 'white' : 'black',
  }
}

function normalizeAudioTrack(raw) {
  if (!raw || typeof raw !== 'object') return null
  const id = text(raw.id, 120)
  const mediaId = text(raw.mediaId, 120)
  if (!id || !mediaId) return null
  return {
    id,
    mediaId,
    kind: ['voiceover', 'bgm', 'sfx'].includes(raw.kind) ? raw.kind : 'sfx',
    title: text(raw.title, 200) || '音频',
    start: num(raw.start, 0, 0, 3600),
    volume: num(raw.volume, 1, 0, 4),
    loop: raw.loop === true,
    fadeIn: num(raw.fadeIn, 0, 0, 30),
    fadeOut: num(raw.fadeOut, 0, 0, 30),
  }
}

function normalizeCue(raw) {
  if (!raw || typeof raw !== 'object') return null
  const start = num(raw.start, NaN, 0, 36000)
  const end = num(raw.end, NaN, 0, 36000)
  const value = text(raw.text, 300)
  if (!Number.isFinite(start) || !Number.isFinite(end) || end <= start || !value) return null
  return { start, end, text: value }
}

function defaultProject({ id, title, sessionId, folder, outputDir }) {
  const stamp = now()
  return {
    schemaVersion: 1,
    id,
    title,
    sessionId,
    folder,
    outputDir,
    managedFolder: false,
    targetDuration: null,
    videoType: '',
    referenceAssets: {},
    createdAt: stamp,
    updatedAt: stamp,
    sourceText: '',
    styleDefaults: { aspectRatio: '16:9', resolution: '1080p' },
    script: null,
    approvals: { scriptAt: null, imagesAt: null },
    tasks: [],
    media: [],
    thumbnails: {},
    waveforms: {},
    edit: emptyEdit(),
    renders: [],
    latestRenderId: null,
  }
}

function cloneForPublic(value) {
  return JSON.parse(JSON.stringify(value))
}

export function computeStage(project) {
  if (!project?.script || !project.approvals?.scriptAt) return 'draft'
  const rows = listShots(project.script)
  const allImages = rows.length > 0 && rows.every(({ shot }) => shot.image?.status === 'ready' && !shot.image?.stale)
  if (!project.approvals.imagesAt || !allImages) return allImages ? 'images_ready' : 'script_approved'
  const active = project.tasks.some(task => ['creating', 'queued', 'in_progress'].includes(task.status))
  if (active) return 'clips_in_progress'
  const allClips = rows.length > 0 && rows.every(({ shot }) => shot.clip?.status === 'ready' && shot.clip?.mediaId && !shot.clip?.stale)
  const latest = project.renders.find(render => render.id === project.latestRenderId)
  if (latest && latest.editRevision === project.edit?.revision && allClips) return 'rendered'
  return allClips ? 'clips_ready' : 'images_approved'
}

function outputDimensions(edit, script, override = {}) {
  const resolutionRaw = override.resolution || edit?.render?.resolution || script?.style?.resolution || '1080p'
  const resolution = resolutionRaw === '720p' ? '720p' : '1080p'
  const aspect = override.aspectRatio || edit?.render?.aspectRatio || script?.style?.aspectRatio || '16:9'
  const base = resolution === '720p' ? 720 : 1080
  const long = resolution === '720p' ? 1280 : 1920
  switch (aspect) {
    case '9:16': return { width: base, height: long }
    case '3:4': return { width: base, height: Math.round(base * 4 / 3 / 2) * 2 }
    case '1:1': return { width: base, height: base }
    case '4:3': return { width: Math.round(long * 3 / 4 / 2) * 2, height: base }
    case '21:9': return { width: Math.round(base * 21 / 9 / 2) * 2, height: base }
    default: return { width: long, height: base }
  }
}

function imageSizeForAspect(aspect) {
  if (['9:16', '3:4'].includes(aspect)) return '1024x1536'
  if (aspect === '1:1') return '1024x1024'
  return '1536x1024'
}

function mediaExtension(name, kind, fallback) {
  const ext = extname(String(name || '')).replace('.', '').toLowerCase()
  if (/^[a-z0-9]{2,5}$/.test(ext)) return ext
  return fallback || (kind === 'audio' ? 'mp3' : kind === 'image' ? 'png' : 'mp4')
}

function mimeForMedia(kind, ext) {
  const map = {
    mp4: 'video/mp4', webm: 'video/webm', mov: 'video/quicktime', mkv: 'video/x-matroska',
    mp3: 'audio/mpeg', wav: 'audio/wav', m4a: 'audio/mp4', ogg: 'audio/ogg', flac: 'audio/flac', aac: 'audio/aac',
    png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', webp: 'image/webp',
  }
  if (map[ext]) return map[ext]
  if (kind === 'video') return 'video/mp4'
  if (kind === 'audio') return 'audio/mpeg'
  return 'application/octet-stream'
}

function mediaRelPathFor(kind, ext) {
  const folder = kind === 'audio' ? 'audio' : kind === 'image' ? 'images' : 'inputs'
  return `${folder}/${newId('media-')}.${ext}`
}

function guessKind(ext) {
  if (['mp4', 'webm', 'mov', 'mkv'].includes(ext)) return 'video'
  if (['mp3', 'wav', 'm4a', 'ogg', 'flac', 'aac'].includes(ext)) return 'audio'
  if (['png', 'jpg', 'jpeg', 'webp'].includes(ext)) return 'image'
  return ''
}

function publicTask(task) {
  if (!task) return null
  return {
    id: task.id,
    shotId: task.shotId || null,
    providerTaskId: task.providerTaskId || null,
    status: task.status,
    progress: Number.isFinite(task.progress) ? task.progress : 0,
    deliveryStatus: task.deliveryStatus || null,
    model: task.model,
    prompt: task.prompt,
    duration: task.duration,
    aspectRatio: task.aspectRatio,
    resolution: task.resolution,
    mode: task.mode,
    estimatedCostUsd: task.estimatedCostUsd,
    createdAt: task.createdAt,
    updatedAt: task.updatedAt,
    error: task.error || null,
    pollError: task.pollError || '',
    outcomeUnknown: Boolean(task.outcomeUnknown),
    downloadError: task.downloadError || '',
    mediaId: task.mediaId || null,
    outputFile: task.outputFile || '',
    outputPath: task.outputPath || '',
    downloadedAt: task.downloadedAt || null,
    motion: task.motion || null,
  }
}

export class VideoStudio {
  constructor(ctx, studio, options = {}) {
    this.ctx = ctx
    this.studio = studio
    this.paths = options.paths || pluginPaths()
    this.knowledgeStore = createKnowledgeStore(join(this.paths.videoProjectsDir, 'knowledge'))
    this.pluginVersion = options.pluginVersion || '0.0.0'
    this.dshVersion = options.dshVersion || ''
    this.projects = new Map()
    this.standaloneTasks = new Map()
    this.locks = new Map()
    this.auditing = new Set()
    this.writer = new SerialWriter()
    this.tasksWriter = new SerialWriter()
    this._disposed = false
    this.toolEnvBefore = {
      PH_FFMPEG_PATH: process.env.PH_FFMPEG_PATH,
      PH_FFPROBE_PATH: process.env.PH_FFPROBE_PATH,
    }
  }

  settings() {
    return this.studio.settings
  }

  applyMediaToolSettings() {
    const settings = this.settings() || {}
    const pairs = [
      ['PH_FFMPEG_PATH', settings.ffmpegPath],
      ['PH_FFPROBE_PATH', settings.ffprobePath],
    ]
    for (const [envKey, configured] of pairs) {
      if (this.toolEnvBefore[envKey] !== undefined) {
        process.env[envKey] = this.toolEnvBefore[envKey]
        continue
      }
      const value = String(configured ?? '').trim()
      if (value) process.env[envKey] = value
      else delete process.env[envKey]
    }
  }

  async init() {
    this.applyMediaToolSettings()
    ensureDirs(this.paths)
    await fs.mkdir(this.paths.videoProjectsDir, { recursive: true }).catch(() => {})
    let names = []
    try {
      names = await fs.readdir(this.paths.videoProjectsDir)
    } catch {}
    for (const name of names) {
      if (!name.endsWith('.json')) continue
      try {
        const raw = await readJson(join(this.paths.videoProjectsDir, name), null)
        if (!raw || typeof raw.id !== 'string' || !raw.script) continue
        this.projects.set(raw.id, this.normalizeLoadedProject(raw))
      } catch {}
    }
    const taskDoc = await readJson(this.paths.data + sep + 'video-tasks.json', { schemaVersion: 1, items: [] })
    for (const task of Array.isArray(taskDoc?.items) ? taskDoc.items : []) {
      if (!task || typeof task.id !== 'string') continue
      if (task.status === 'creating' && !task.providerTaskId) {
        task.status = 'create_unknown'
        task.outcomeUnknown = true
        task.error = { code: 'VIDEO_CREATE_UNKNOWN', message: 'DSH 在创建请求返回任务 ID 前退出；供应商可能已受理并计费，请先检查供应商任务记录，不要直接重新提交。' }
        task.updatedAt = now()
      }
      this.standaloneTasks.set(task.id, task)
    }
    let changedProjects = false
    for (const project of this.projects.values()) {
      let changed = false
      for (const task of project.tasks) {
        if (task.status === 'creating' && !task.providerTaskId) {
          task.status = 'create_unknown'
          task.outcomeUnknown = true
          task.error = { code: 'VIDEO_CREATE_UNKNOWN', message: 'DSH 在创建请求返回任务 ID 前退出；供应商可能已受理并计费，请先检查供应商任务记录，不要直接重新提交。' }
          task.updatedAt = now()
          const shot = task.shotId ? findShot(project.script, task.shotId)?.shot : null
          if (shot?.clip?.taskRecordId === task.id) {
            shot.clip.status = 'unknown'
            shot.clip.error = task.error.message
          }
          changed = true
        }
      }
      if (changed) {
        changedProjects = true
        try { await this.persist(project) } catch {}
      }
    }
    await this.saveStandaloneTasks().catch(() => {})
  }

  normalizeLoadedProject(raw) {
    const project = { ...defaultProject({ id: raw.id, title: raw.title || '未命名视频', sessionId: raw.sessionId || '', folder: raw.folder, outputDir: raw.outputDir || dirname(raw.folder || '') }), ...raw }
    project.videoType = getVideoType(raw.videoType)?.id || ''
    project.edit = normalizeEdit(raw.edit)
    project.approvals = { scriptAt: raw.approvals?.scriptAt || null, imagesAt: raw.approvals?.imagesAt || null }
    project.tasks = Array.isArray(raw.tasks) ? raw.tasks.slice(-TASK_LIMIT) : []
    project.media = Array.isArray(raw.media) ? raw.media.slice(-MEDIA_LIMIT) : []
    project.thumbnails = raw.thumbnails && typeof raw.thumbnails === 'object' ? raw.thumbnails : {}
    project.waveforms = raw.waveforms && typeof raw.waveforms === 'object' ? raw.waveforms : {}
    project.referenceAssets = raw.referenceAssets && typeof raw.referenceAssets === 'object' ? raw.referenceAssets : {}
    project.managedFolder = raw.managedFolder === true
    project.renders = Array.isArray(raw.renders) ? raw.renders.slice(-RENDER_LIMIT) : []
    for (const { shot } of listShots(project.script)) {
      const state = emptyShotState()
      shot.image = { ...state.image, ...(shot.image && typeof shot.image === 'object' ? shot.image : {}) }
      shot.clip = { ...state.clip, ...(shot.clip && typeof shot.clip === 'object' ? shot.clip : {}) }
    }
    if (!project.script.characters?.length) {
      try { this.autoFillMainCharacter(project) } catch {}
    }
    return project
  }

  projectSummary(rows) {
    const pricePerSecond = this.settings()?.videoPricePerSecond || 0.15
    let totalDuration = 0, readyImages = 0, readyClips = 0
    for (const row of rows) {
      totalDuration += row.duration
      if (row.image?.status === 'ready' && !row.image.stale) readyImages++
      if (row.clip?.status === 'ready' && row.clip.mediaId) readyClips++
    }
    return { shotCount: rows.length, readyImages, readyClips, totalDuration,
      estimatedAllCostUsd: Math.round(totalDuration * pricePerSecond * 100) / 100, pricePerSecond }
  }

  publicProject(project, extra = {}) {
    const view = cloneForPublic(project)
    const rows = listShots(view.script).map(({ shot, scene }) => ({
      ...shot,
      sceneId: scene.id,
      sceneTitle: scene.title,
      location: scene.location,
      timeOfDay: scene.timeOfDay,
    }))
    for (const media of view.media) media.url = `/ph-image/video-file/${view.id}/${media.id}`
    const mediaUrlById = new Map(view.media.map(media => [media.id, media.url]))
    for (const render of view.renders) {
      render.url = mediaUrlById.get(render.mediaId) || ''
    }
    const videoType = getVideoType(view.videoType)
    return {
      ...view,
      videoType: videoType ? videoType.id : '',
      videoTypeLabel: videoType ? videoType.label : '通用',
      videoTypeInfo: videoType
        ? {
            id: videoType.id,
            label: videoType.label,
            description: videoType.description,
            aspectRatio: videoType.aspectRatio,
            resolution: videoType.resolution,
            suggestedDuration: videoType.suggestedDuration,
            voiceGuide: videoType.voiceGuide,
          }
        : null,
      shots: rows,
      stage: computeStage(view),
      timeline: this.buildTimelineView(view, mediaUrlById),
      summary: this.projectSummary(rows),
      warnings: this.projectWarnings(view),
      ...extra,
    }
  }

  projectWarnings(project) {
    const warnings = []
    if (!project?.script) return warnings
    const characters = Array.isArray(project.script.characters) ? project.script.characters : []
    for (const character of characters) {
      if (!character?.name) continue
      if (!character.referenceMediaId && !character.referenceAssetId) {
        warnings.push(`角色「${character.name}」尚未绑定参考图：跨镜头容易出现脸型、发型、服装或画风漂移。请先生成/上传角色设定图，并通过 add_character 绑定 referenceAssetId 或 referenceMediaId，再生成分镜图。`)
      }
    }
    const style = project.script.style || {}
    const visual = String(style.visualStyle || '')
    const hasReal = /写实|真实摄影|照片|实拍|photoreal|realistic|live[- ]?action/i.test(visual)
    const hasAnime = /二次元|动漫|动画|卡通|Q版|赛璐璐|anime|cartoon|3D|三维/i.test(visual)
    if (hasReal && hasAnime) {
      warnings.push('全局画风同时包含写实与二次元/3D描述：必须让所有镜头使用同一组角色参考图与同一画风锁定，并避免单个镜头的提示词改写画风（例如某镜写“真实摄影”、另一镜写“动画”），否则会出现镜头间画风跳变。')
    } else {
      const conflicts = []
      for (const { shot } of listShots(project.script)) {
        const prompt = String(shot.imagePrompt || '')
        if (hasAnime && !hasReal && /写实|真实摄影|照片级|3D渲染/.test(prompt)) conflicts.push(shot.id)
        if (hasReal && !hasAnime && /二次元|动漫|Q版|赛璐璐|卡通/.test(prompt)) conflicts.push(shot.id)
      }
      if (conflicts.length) {
        warnings.push(`以下镜头的提示词与全局画风（${hasAnime ? '二次元/动画' : '写实'}）冲突：${conflicts.join('、')}；请统一画风或调用 compile_prompts 重编译提示词。`)
      }
    }
    return warnings
  }

  buildTimelineView(project, mediaUrlById = new Map(project.media.map(media => [media.id, `/ph-image/video-file/${project.id}/${media.id}`]))) {
    const mediaById = new Map(project.media.map(media => [media.id, media]))
    const clips = []
    let offset = 0
    for (const clip of this.effectiveClips(project)) {
      const media = mediaById.get(clip.mediaId)
      if (!media) continue
      const startSource = num(clip.start, 0, 0, 36000)
      const speed = num(clip.speed, 1, 0.25, 4)
      const available = Math.max(0, (media.duration || 0) - startSource)
      const sourceDuration = clip.duration === null || clip.duration === undefined ? available : Math.min(clip.duration, available)
      const duration = speed > 0 ? sourceDuration / speed : 0
      const thumbnailInfo = project.thumbnails?.[clip.mediaId]
      const waveformInfo = project.waveforms?.[clip.mediaId]
      clips.push({
        id: clip.id,
        mediaId: clip.mediaId,
        shotId: clip.shotId || null,
        title: clip.title || media.name || '片段',
        kind: media.kind,
        url: mediaUrlById.get(clip.mediaId) || '',
        offset,
        duration,
        speed,
        sourceStart: startSource,
        sourceDuration,
        sourceEnd: startSource + sourceDuration,
        mediaDuration: media.duration || 0,
        hasAudio: Boolean(media.hasAudio),
        volume: num(clip.volume, 1, 0, 4),
        muted: clip.muted === true,
        thumbnailUrls: Array.isArray(thumbnailInfo?.mediaIds) ? thumbnailInfo.mediaIds.map(id => mediaUrlById.get(id)).filter(Boolean) : [],
        waveformUrl: waveformInfo?.mediaId ? mediaUrlById.get(waveformInfo.mediaId) || '' : '',
      })
      offset += duration
    }
    const audioTracks = (project.edit?.audioTracks || []).map(track => {
      const media = mediaById.get(track.mediaId)
      const waveformInfo = project.waveforms?.[track.mediaId]
      return {
        id: track.id,
        mediaId: track.mediaId,
        kind: track.kind,
        title: track.title || media?.name || '音频',
        start: track.start || 0,
        volume: track.volume ?? 1,
        loop: track.loop === true,
        duration: media?.duration || 0,
        url: mediaUrlById.get(track.mediaId) || '',
        waveformUrl: waveformInfo?.mediaId ? mediaUrlById.get(waveformInfo.mediaId) || '' : '',
      }
    })
    const dims = outputDimensions(project.edit, project.script)
    return {
      clips,
      audioTracks,
      duration: offset,
      fps: Math.round(num(project.edit?.render?.fps, 30, 12, 60)),
      width: dims.width,
      height: dims.height,
    }
  }

  projectFile(id) {
    return join(this.paths.videoProjectsDir, `${id}.json`)
  }

  getMutable(projectId) {
    const id = text(projectId, 120)
    const project = this.projects.get(id)
    if (!project) fail('VIDEO_PROJECT_NOT_FOUND', '找不到指定的视频项目', 404)
    return project
  }

  resolveProjectFile(project, rel) {
    if (!rel) return ''
    const base = resolve(project.folder)
    const target = resolve(base, rel)
    if (target !== base && !target.startsWith(base + sep)) {
      fail('INVALID_PROJECT_FILE', '项目文件路径越界')
    }
    return target
  }

  async withProject(projectId, fn) {
    const id = text(projectId, 120)
    const prev = this.locks.get(id) || Promise.resolve()
    let release
    const gate = new Promise(resolveGate => { release = resolveGate })
    const tail = prev.then(() => gate)
    this.locks.set(id, tail)
    await prev
    try {
      const project = this.getMutable(id)
      return await fn(project)
    } finally {
      release()
      if (this.locks.get(id) === tail) this.locks.delete(id)
    }
  }

  async persist(project, { mirror = true } = {}) {
    project.updatedAt = now()
    if (project.tasks.length > TASK_LIMIT) project.tasks = project.tasks.slice(-TASK_LIMIT)
    if (project.media.length > MEDIA_LIMIT) project.media = project.media.slice(-MEDIA_LIMIT)
    if (project.renders.length > RENDER_LIMIT) project.renders = project.renders.slice(-RENDER_LIMIT)
    await this.writer.run(() => writeJsonAtomic(this.projectFile(project.id), project))
    if (mirror) {
      try {
        await fs.mkdir(project.folder, { recursive: true })
        await writeJsonAtomic(join(project.folder, 'project.json'), project)
        await writeJsonAtomic(join(project.folder, 'script.json'), project.script)
      } catch {}
    }
    return project
  }

  async ensureProjectDirs(folder) {
    for (const name of ['images', 'clips', 'audio', 'renders', 'final', 'inputs', 'frames']) {
      await fs.mkdir(join(folder, name), { recursive: true })
    }
  }

  async resolveRuntime() {
    return this.studio.resolveVideoRuntime()
  }

  async importStudioAssetToProject(project, assetId, { role = 'character', name = '角色参考' } = {}) {
    const id = text(assetId, 160)
    const cachedMediaId = project.referenceAssets?.[id]
    const cached = cachedMediaId ? project.media.find(media => media.id === cachedMediaId) : null
    if (cached && existsSync(this.resolveProjectFile(project, cached.file))) return cached
    const asset = this.studio.getAsset(id)
    if (!asset) fail('ASSET_NOT_FOUND', `找不到图片素材 ${id}`, 404)
    if (project.sessionId && asset.sessionId !== project.sessionId) fail('ASSET_NOT_IN_SESSION', '图片素材不属于当前会话', 403)
    const ext = asset.mime === 'image/jpeg' ? 'jpg' : asset.mime === 'image/webp' ? 'webp' : 'png'
    const rel = `images/characters/${slugifyPrompt(name, 'character')}-${newId('ref-')}.${ext}`
    const target = this.resolveProjectFile(project, rel)
    await fs.mkdir(dirname(target), { recursive: true })
    const buffer = await fs.readFile(this.studio.assetPath(asset))
    await fs.writeFile(target, buffer, { flag: 'wx' })
    const media = {
      id: newId('media-'),
      kind: 'image',
      role,
      name: text(name, 200) || `character-${asset.id}.${ext}`,
      file: rel,
      mime: asset.mime,
      bytes: buffer.length,
      width: asset.width,
      height: asset.height,
      duration: 0,
      createdAt: now(),
      sourceAssetId: asset.id,
    }
    project.media.push(media)
    if (!project.referenceAssets) project.referenceAssets = {}
    project.referenceAssets[asset.id] = media.id
    return media
  }

  autoFillMainCharacter(project) {
    if (!project.script) return null
    if (project.script.characters.length) return project.script.characters[0]
    const haystack = `${project.script.sourceText || project.sourceText || ''} ${project.title || ''}`
    if (!/主角|角色|人物|男主|女主|主角团|主角是/.test(haystack)) return null
    const sentences = (project.script.sourceText || project.sourceText || project.title || '').split(/[。！？!?\n]/).map(part => part.trim()).filter(Boolean)
    const excerpt = sentences.find(sentence => /主角|角色|人物|男主|女主|主角团/.test(sentence)) || project.script.logline || project.title
    const refMedia = project.media.find(media => media.role === 'character' && media.kind === 'image')
    const character = {
      id: 'char-main',
      name: '主角',
      description: text(excerpt, 1500) || '贯穿全片的核心角色，外观与服装以参考图与分镜为准',
      wardrobe: '',
      referenceMediaId: refMedia?.id || null,
      referenceAssetId: refMedia?.sourceAssetId || null,
      referenceStudioAssetId: null,
    }
    project.script.characters.push(character)
    return character
  }

  async attachCharacter(project, input = {}) {
    if (!project.script) fail('INVALID_PROJECT', '项目还没有脚本')
    const requestedId = text(input.characterId, 120)
    const name = text(input.name, 120) || '主角'
    let character = requestedId
      ? project.script.characters.find(item => item.id === requestedId)
      : project.script.characters.find(item => item.name === name)
    if (!character) {
      character = {
        id: requestedId && !project.script.characters.some(item => item.id === requestedId) ? requestedId : newId('char-'),
        name,
        description: '',
        wardrobe: '',
        referenceMediaId: null,
        referenceAssetId: null,
        referenceStudioAssetId: null,
      }
      project.script.characters.push(character)
    }
    if (input.name !== undefined) character.name = name
    if (input.description !== undefined) character.description = text(input.description, 1500)
    if (input.wardrobe !== undefined) character.wardrobe = text(input.wardrobe, 800)
    if (input.referenceAssetId) {
      const media = await this.importStudioAssetToProject(project, input.referenceAssetId, { role: 'character', name: character.name })
      character.referenceAssetId = text(input.referenceAssetId, 120)
      character.referenceMediaId = media.id
      character.referenceStudioAssetId = null
    }
    if (input.referenceMediaId) {
      const media = this.requireMedia(project, input.referenceMediaId)
      if (media.kind !== 'image') fail('INVALID_MEDIA', '角色参考图必须是图片素材')
      character.referenceMediaId = media.id
      character.referenceAssetId = media.sourceAssetId || null
      character.referenceStudioAssetId = null
    }
    if (!character.referenceMediaId) {
      const usedRefs = new Set(
        project.script.characters
          .filter(item => item !== character && item.referenceMediaId)
          .map(item => item.referenceMediaId),
      )
      const refMedia = project.media.find(media => media.role === 'character' && media.kind === 'image' && !usedRefs.has(media.id))
      if (refMedia) character.referenceMediaId = refMedia.id
    }
    return character
  }

  async addCharacter(input = {}) {
    return await this.withProject(input.projectId, async project => {
      const character = await this.attachCharacter(project, input)
      compilePromptsForScript(project.script)
      for (const { shot } of listShots(project.script)) {
        if (shot.image.prompt && shot.image.prompt !== buildShotImagePrompt(shot, project.script)) shot.image.stale = true
        if (shot.clip.prompt && shot.clip.prompt !== buildShotVideoPrompt(shot, project.script, { mode: shot.clip.mode || 'image_to_video' })) shot.clip.stale = true
      }
      this.clearApprovals(project)
      await this.persist(project)
      return this.publicProject(project, { character })
    })
  }

  async knowledgePlan(input) {
    const { settings, cards, history } = await this.knowledgeStore.get()
    if (!settings.enabled) return null
    return planKnowledge({ settings, cards, history, title: text(input.title, 200),
      text: text(input.sourceText, 12000), videoType: getVideoType(input.videoType)?.id || '', seed: input.id || 'preview' })
  }

  async enrichDraft(project, script, videoType) {
    const plan = await this.knowledgePlan({ id: project.id, title: script.title, sourceText: script.sourceText, videoType })
    const rows = listShots(script)
    if (plan?.prompt && rows.length === 1) {
      const { shot } = rows[0]
      shot.performance = text(`${shot.performance}；只借鉴与原文相符的手法，不增加人物、道具或功能，原运镜优先：${plan.prompt}`, 1000)
      compilePromptsForScript(script)
    }
    project.knowledge = plan
    if (plan?.candidates.length) await this.knowledgeStore.record([plan.matches[0].id]).catch(() => {})
  }

  async createProject(input = {}) {
    const sessionId = text(input.sessionId, 200)
    if (!sessionId) fail('INVALID_REQUEST', '缺少会话 ID')
    const settings = this.settings()
    if (!settings?.videoOutputDir) fail('NOT_CONFIGURED', '尚未配置视频输出文件夹')
    await validateVideoOutputDirectory(settings)
    const title = text(input.title, 200) || `视频项目 ${new Date().toLocaleString('zh-CN')}`
    const id = newId('vid-')
    const outputDir = normalizeDirectory(settings.videoOutputDir)
    const short = id.split('-').pop().slice(0, 8)
    const customFolder = text(input.folder ?? input.projectDir, 1000)
    let folder
    let managedFolder = false
    if (customFolder) {
      folder = normalizeDirectory(customFolder)
      if (!folder) fail('INVALID_SETTINGS', '项目文件夹路径无效')
      try {
        await fs.mkdir(folder, { recursive: true })
        await fs.access(folder, 2)
      } catch (error) {
        fail('VIDEO_OUTPUT_DIR_UNWRITABLE', `无法创建或写入自定义项目文件夹：${error instanceof Error ? error.message : String(error)}`)
      }
      if (existsSync(join(folder, 'project.json'))) fail('PROJECT_FOLDER_IN_USE', '该文件夹已经被另一个视频项目使用，请选择新的空文件夹')
    } else {
      folder = join(outputDir, `${slugifyPrompt(title, 'video')}-${short}`)
      managedFolder = true
      await fs.mkdir(folder, { recursive: true, mode: 0o700 }).catch(error => {
        if (error?.code !== 'EEXIST') fail('VIDEO_OUTPUT_DIR_UNWRITABLE', `无法创建项目文件夹：${error.message}`)
      })
    }
    await this.ensureProjectDirs(folder)
    const project = defaultProject({ id, title, sessionId, folder, outputDir })
    project.managedFolder = managedFolder
    const rawVideoType = text(input.videoType ?? input.type ?? input.projectType, 120)
    const videoType = rawVideoType ? getVideoType(rawVideoType) : null
    if (rawVideoType && !videoType) {
      fail('INVALID_REQUEST', `未知的视频类型「${rawVideoType}」。可用类型：${listVideoTypes().map(item => `${item.label}(${item.id})`).join('、')}`)
    }
    project.videoType = videoType ? videoType.id : ''
    project.styleDefaults = {
      aspectRatio: ASPECT_RATIOS.includes(input.aspectRatio)
        ? input.aspectRatio
        : (videoType?.aspectRatio || settings.videoDefaultAspect || '16:9'),
      resolution: RESOLUTIONS.includes(input.resolution)
        ? input.resolution
        : (videoType?.resolution || settings.videoDefaultResolution || '1080p'),
    }
    const requestedTarget = Number(input.targetDuration ?? input.duration ?? (videoType?.suggestedDuration || NaN))
    project.targetDuration = Number.isFinite(requestedTarget) ? Math.min(900, Math.max(4, Math.round(requestedTarget))) : null
    project.sourceText = text(input.sourceText, 180000)
    project.script = autoScript({
      title,
      sourceText: input.sourceText || '',
      shotPlan: input.shotPlan,
      creativeSeed: project.id,
      aspectRatio: project.styleDefaults.aspectRatio,
      resolution: project.styleDefaults.resolution,
      targetDuration: project.targetDuration || undefined,
      videoType: videoType?.id || '',
      style: videoType ? videoTypeStyle(videoType) : undefined,
    })
    await this.enrichDraft(project, project.script, project.videoType)
    for (const { shot } of listShots(project.script)) Object.assign(shot, emptyShotState())
    project.script.sourceText = project.sourceText
    this.projects.set(id, project)
    const assetIds = [
      ...(Array.isArray(input.characterAssetIds) ? input.characterAssetIds : []),
      ...(input.characterAssetId ? [input.characterAssetId] : []),
    ].filter(Boolean)
    let addedCharacter = false
    if (input.characterName || input.characterDescription || assetIds.length || input.referenceAssetId) {
      await this.attachCharacter(project, {
        characterId: 'char-main',
        name: input.characterName || '主角',
        description: input.characterDescription,
        wardrobe: input.characterWardrobe,
        referenceAssetId: assetIds[0] || input.referenceAssetId,
      })
      addedCharacter = true
    }
    if (Array.isArray(input.characters)) {
      for (const rawCharacter of input.characters.slice(0, 20)) {
        if (!rawCharacter || typeof rawCharacter !== 'object') continue
        await this.attachCharacter(project, rawCharacter)
        addedCharacter = true
      }
    }
    if (!project.script.characters.length) {
      const auto = this.autoFillMainCharacter(project)
      if (auto) addedCharacter = true
    }
    if (addedCharacter) compilePromptsForScript(project.script)
    await this.persist(project)
    return this.publicProject(project)
  }

  async renameProject(input = {}) {
    return await this.withProject(input.projectId, async project => {
      const title = text(input.title, 200)
      if (!title) fail('INVALID_REQUEST', '请填写新的项目名称')
      project.title = title
      if (project.script) project.script.title = title
      if (project.managedFolder && input.renameFolder !== false) {
        const short = String(project.id).split('-').pop().slice(0, 8)
        const nextFolder = join(project.outputDir, `${slugifyPrompt(title, 'video')}-${short}`)
        if (resolve(nextFolder) !== resolve(project.folder) && !existsSync(nextFolder)) {
          try {
            await fs.rename(project.folder, nextFolder)
            project.folder = nextFolder
          } catch {}
        }
      }
      await this.persist(project)
      return this.publicProject(project)
    })
  }

  rewritePathsAfterMove(project, oldFolder, newFolder) {
    const oldBase = resolve(oldFolder)
    const newBase = resolve(newFolder)
    const fold = value => (process.platform === 'win32' ? value.toLowerCase() : value)
    const oldKey = fold(oldBase)
    const remap = value => {
      if (typeof value !== 'string' || !value) return value
      if (!/^(?:[A-Za-z]:[\\/]|[\\/])/.test(value)) return value
      const resolved = resolve(value)
      const key = fold(resolved)
      if (key === oldKey) return newBase
      if (key.startsWith(oldKey + sep)) return join(newBase, resolved.slice(oldBase.length + 1))
      return value
    }
    for (const task of project.tasks || []) {
      if (task.outputPath) task.outputPath = remap(task.outputPath)
    }
    for (const render of project.renders || []) {
      if (render.outputPath) render.outputPath = remap(render.outputPath)
    }
  }

  // 更改已有项目的保存位置：
  // - mode='default'：移动到设置里的默认“视频输出文件夹”下，自动建立独立子文件夹；
  // - mode='custom'（或传 folder）：移动到指定的新文件夹（必须不存在或为空）。
  // 移动会连同项目文件夹里的全部素材与成片一起移动，并更新工程记录里的绝对路径。
  async relocateProject(input = {}) {
    return await this.withProject(input.projectId, async project => {
      const active = project.tasks.some(task =>
        ['creating', 'queued', 'in_progress'].includes(task.status)
        || (task.status === 'completed' && !task.outputFile))
      if (active) fail('PROJECT_BUSY', '项目还有正在进行的视频任务，请等待任务结束后再更改项目位置')
      const oldFolder = resolve(project.folder)
      const mode = input.mode === 'default' || input.toDefaultLocation === true ? 'default' : 'custom'
      const settings = this.settings()
      let destination
      let outputRoot
      let managed = false
      if (mode === 'default') {
        if (!settings?.videoOutputDir) fail('NOT_CONFIGURED', '尚未配置视频输出文件夹')
        await validateVideoOutputDirectory(settings)
        outputRoot = normalizeDirectory(settings.videoOutputDir)
        if (!outputRoot) fail('INVALID_SETTINGS', '视频输出文件夹路径无效')
        const short = String(project.id).split('-').pop().slice(0, 8)
        destination = join(outputRoot, `${slugifyPrompt(project.title || 'video', 'video')}-${short}`)
        managed = true
      } else {
        const requested = text(input.folder, 1000)
        if (!requested) fail('INVALID_REQUEST', '请指定新的项目文件夹')
        destination = normalizeDirectory(requested)
        if (!destination) fail('INVALID_SETTINGS', '项目文件夹路径无效')
        outputRoot = dirname(destination)
        managed = false
      }
      destination = resolve(destination)
      if (destination === oldFolder) {
        if (mode === 'default') {
          project.outputDir = outputRoot
          project.managedFolder = true
          await this.persist(project)
        }
        return this.publicProject(project, { relocated: false, previousFolder: oldFolder })
      }
      if (destination.startsWith(oldFolder + sep) || oldFolder.startsWith(destination + sep)) {
        fail('INVALID_SETTINGS', '新位置不能是当前项目文件夹内部，也不能包含当前项目文件夹')
      }
      for (const other of this.projects.values()) {
        if (other.id === project.id) continue
        if (resolve(other.folder) === destination) {
          fail('PROJECT_FOLDER_IN_USE', '该文件夹已经被另一个视频项目使用，请选择新的空文件夹')
        }
      }
      const destStat = existsSync(destination) ? await fs.stat(destination).catch(() => null) : null
      if (destStat) {
        if (!destStat.isDirectory()) fail('PROJECT_FOLDER_IN_USE', '目标位置已存在同名文件，请选择新的空文件夹')
        const entries = await fs.readdir(destination).catch(() => [])
        if (entries.length) fail('PROJECT_FOLDER_IN_USE', '目标文件夹不是空的，请选择新的空文件夹')
        await fs.rm(destination, { recursive: true, force: true })
      }
      try {
        await fs.mkdir(dirname(destination), { recursive: true })
      } catch (error) {
        fail('VIDEO_OUTPUT_DIR_UNWRITABLE', `无法创建目标位置：${error instanceof Error ? error.message : String(error)}`)
      }
      let movedFiles = false
      if (existsSync(oldFolder)) {
        try {
          await fs.rename(oldFolder, destination)
          movedFiles = true
        } catch {
          try {
            await fs.cp(oldFolder, destination, { recursive: true, errorOnExist: true, force: false })
            await fs.rm(oldFolder, { recursive: true, force: true })
            movedFiles = true
          } catch (copyError) {
            await fs.rm(destination, { recursive: true, force: true }).catch(() => {})
            fail('PROJECT_RELOCATE_FAILED', `移动项目文件夹失败：${copyError instanceof Error ? copyError.message : String(copyError)}`)
          }
        }
      } else {
        await fs.mkdir(destination, { recursive: true })
      }
      await this.ensureProjectDirs(destination)
      project.folder = destination
      project.outputDir = outputRoot
      project.managedFolder = managed
      this.rewritePathsAfterMove(project, oldFolder, destination)
      await this.persist(project)
      return this.publicProject(project, { relocated: true, movedFiles, previousFolder: oldFolder })
    })
  }

  async deleteProject(input = {}) {
    if (input.confirmDelete !== true) fail('CONFIRMATION_REQUIRED', '删除项目需要明确确认，请传 confirmDelete=true')
    const id = text(input.projectId, 120)
    const project = this.getMutable(id)
    const active = project.tasks.some(task => ['creating', 'queued', 'in_progress'].includes(task.status))
    if (active) fail('PROJECT_BUSY', '项目还有正在进行的视频任务，请等待任务结束后再删除')
    const folder = project.folder
    const outputRoot = resolve(project.outputDir || '')
    const resolvedFolder = resolve(folder)
    const insideOutput = resolvedFolder === outputRoot || resolvedFolder.startsWith(outputRoot + sep)
    const managed = project.managedFolder === true && insideOutput
    this.projects.delete(id)
    await this.writer.run(() => fs.rm(this.projectFile(id), { force: true }))
    const deleteFiles = input.deleteFiles !== false
    if (deleteFiles) {
      if (managed) {
        await fs.rm(folder, { recursive: true, force: true }).catch(() => {})
      } else {
        for (const name of ['images', 'clips', 'audio', 'renders', 'final', 'inputs', 'frames']) {
          await fs.rm(join(folder, name), { recursive: true, force: true }).catch(() => {})
        }
        await fs.rm(join(folder, 'project.json'), { force: true }).catch(() => {})
        await fs.rm(join(folder, 'script.json'), { force: true }).catch(() => {})
      }
    }
    return { ok: true, projectId: id, folder, deletedFiles: deleteFiles, title: project.title }
  }

  listProjects(sessionId = '', options = {}) {
    const includeAll = options.all === true
    const rows = []
    for (const project of this.projects.values()) {
      if (!includeAll && sessionId && project.sessionId !== sessionId) continue
      rows.push(project)
    }
    rows.sort((a, b) => String(b.updatedAt).localeCompare(String(a.updatedAt)))
    return rows.map(row => ({
      id: row.id,
      title: row.title,
      sessionId: row.sessionId,
      videoType: row.videoType || '',
      videoTypeLabel: getVideoType(row.videoType)?.label || '通用',
      folder: row.folder,
      managedFolder: row.managedFolder === true,
      createdAt: row.createdAt,
      updatedAt: row.updatedAt,
      stage: computeStage(row),
      summary: this.projectSummary(listShots(row.script).map(({ shot }) => shot)),
      latestRenderId: row.latestRenderId,
    }))
  }

  async getProject(projectId, { sync = true } = {}) {
    if (sync) await this.syncProject(projectId)
    const project = this.getMutable(projectId)
    return this.publicProject(project)
  }

  attachStates(project, rawScript) {
    const oldShots = new Map()
    for (const { shot } of listShots(project.script)) {
      oldShots.set(shot.id, { image: shot.image || emptyShotState().image, clip: shot.clip || emptyShotState().clip })
    }
    for (const { shot } of listShots(rawScript)) {
      const state = oldShots.get(shot.id) || emptyShotState()
      shot.image = { ...emptyShotState().image, ...state.image }
      shot.clip = { ...emptyShotState().clip, ...state.clip }
      if (shot.image.prompt && shot.image.prompt !== buildShotImagePrompt(shot, rawScript)) shot.image.stale = true
      if (shot.clip.prompt && shot.clip.prompt !== buildShotVideoPrompt(shot, rawScript, { mode: shot.clip.mode || 'image_to_video' })) shot.clip.stale = true
    }
    return rawScript
  }

  clearApprovals(project) {
    project.approvals.scriptAt = null
    project.approvals.imagesAt = null
    if (project.script) project.script.approvedAt = null
  }

  async saveScript(input = {}) {
    const projectId = input.projectId
    return await this.withProject(projectId, async project => {
      const aspectRatio = project.script?.style?.aspectRatio || project.styleDefaults.aspectRatio
      const resolution = project.script?.style?.resolution || project.styleDefaults.resolution
      const scriptTypeRaw = input.videoType ?? (input.script && typeof input.script === 'object' ? input.script.videoType : undefined)
      const rawVideoType = text(scriptTypeRaw || project.videoType || '', 120)
      const videoType = rawVideoType ? getVideoType(rawVideoType) : null
      if (rawVideoType && !videoType) {
        fail('INVALID_REQUEST', `未知的视频类型「${rawVideoType}」。可用类型：${listVideoTypes().map(item => `${item.label}(${item.id})`).join('、')}`)
      }
      const typeStyle = videoType ? videoTypeStyle(videoType) : null
      const typeId = videoType ? videoType.id : ''
      const requestedTarget = Number(input.targetDuration ?? (input.script ? NaN : project.targetDuration))
      const targetDuration = Number.isFinite(requestedTarget) ? Math.min(900, Math.max(4, Math.round(requestedTarget))) : null
      let script = input.script && typeof input.script === 'object'
        ? normalizeScript(input.script, {
          title: input.title || project.title,
          aspectRatio,
          resolution,
          fallbackStyle: typeStyle,
          videoType: typeId,
        })
        : autoScript({
          title: input.title || project.title,
          sourceText: input.sourceText ?? project.sourceText,
          shotPlan: input.shotPlan,
          creativeSeed: project.id,
          aspectRatio,
          resolution,
          targetDuration: targetDuration || undefined,
          videoType: typeId,
          style: typeStyle || undefined,
        })
      if (input.script && targetDuration) script = adaptScriptToTarget(script, targetDuration)
      if (!input.script) await this.enrichDraft(project, script, typeId)
      if (!script.sourceText && typeof input.sourceText === 'string') script.sourceText = text(input.sourceText, 180000)
      const oldCharacters = project.script?.characters || []
      if (!script.characters.length && oldCharacters.length) {
        script.characters = oldCharacters.map(character => ({ ...character }))
      }
      for (const character of script.characters) {
        const previous = oldCharacters.find(item => item.id === character.id || item.name === character.name)
        if (!previous) continue
        if (!character.referenceMediaId) character.referenceMediaId = previous.referenceMediaId || null
        if (!character.referenceAssetId) character.referenceAssetId = previous.referenceAssetId || null
        if (!character.referenceStudioAssetId) character.referenceStudioAssetId = previous.referenceStudioAssetId || null
        if (!character.description) character.description = previous.description || ''
        if (!character.wardrobe) character.wardrobe = previous.wardrobe || ''
      }
      this.attachStates(project, script)
      assertScriptShape(script)
      project.script = script
      project.videoType = typeId
      if (targetDuration) project.targetDuration = targetDuration
      if (!project.script.characters.length) this.autoFillMainCharacter(project)
      project.sourceText = script.sourceText || project.sourceText
      if (input.title) project.title = text(input.title, 200) || project.title
      else if (script.title) project.title = script.title
      this.clearApprovals(project)
      const shotIds = new Set(listShots(script).map(row => row.shot.id))
      const before = project.edit.clips.length
      project.edit.clips = project.edit.clips.filter(clip => !clip.shotId || shotIds.has(clip.shotId))
      if (project.edit.clips.length !== before) project.edit.revision += 1
      await this.persist(project)
      return this.publicProject(project)
    })
  }

  // 切换项目的内置视频类型；默认同时把该类型的风格模板套用到脚本并重编译提示词。
  async setProjectVideoType(input = {}) {
    return await this.withProject(input.projectId, async project => {
      const rawType = text(input.videoType ?? input.type, 120)
      const videoType = rawType ? getVideoType(rawType) : null
      if (rawType && !videoType) {
        fail('INVALID_REQUEST', `未知的视频类型「${rawType}」。可用类型：${listVideoTypes().map(item => `${item.label}(${item.id})`).join('、')}`)
      }
      const oldTypeId = project.videoType || ''
      const nextTypeId = videoType ? videoType.id : ''
      const applyStyle = input.applyStyle !== false
      const typeChanged = oldTypeId !== nextTypeId
      project.videoType = nextTypeId
      if (project.script && (typeChanged || (applyStyle && videoType))) {
        const oldStyle = project.script.style || {}
        if (applyStyle && videoType) {
          const nextStyle = normalizeStyle(videoTypeStyle(videoType))
          project.styleDefaults = {
            aspectRatio: videoType.aspectRatio,
            resolution: videoType.resolution,
          }
          project.script.style = nextStyle
          for (const { shot } of listShots(project.script)) {
            if (!shot.lighting || shot.lighting === oldStyle.lighting) shot.lighting = nextStyle.lighting
            if (!shot.lens || shot.lens === oldStyle.lens) shot.lens = nextStyle.lens
          }
        }
        if (videoType) project.script.videoType = videoType.id
        else delete project.script.videoType
        compilePromptsForScript(project.script)
        for (const { shot } of listShots(project.script)) {
          if (shot.image.prompt && shot.image.prompt !== buildShotImagePrompt(shot, project.script)) shot.image.stale = true
          if (shot.clip.prompt && shot.clip.prompt !== buildShotVideoPrompt(shot, project.script, { mode: shot.clip.mode || 'image_to_video' })) shot.clip.stale = true
        }
        this.clearApprovals(project)
      }
      if (project.script && !videoType) delete project.script.videoType
      await this.persist(project)
      return this.publicProject(project)
    })
  }

  async setTargetDuration(input = {}) {
    return await this.withProject(input.projectId, async project => {
      const targetRaw = Number(input.targetDuration)
      if (!Number.isFinite(targetRaw) || targetRaw < 4 || targetRaw > 900) {
        fail('INVALID_REQUEST', '总时长必须是 4–900 秒之间的数字')
      }
      const target = Math.round(targetRaw)
      const adapted = adaptScriptToTarget(project.script, target)
      this.attachStates(project, adapted)
      assertScriptShape(adapted)
      project.script = adapted
      project.targetDuration = target
      this.clearApprovals(project)
      const shotIds = new Set(listShots(adapted).map(row => row.shot.id))
      const before = project.edit.clips.length
      project.edit.clips = project.edit.clips.filter(clip => !clip.shotId || shotIds.has(clip.shotId))
      if (project.edit.clips.length !== before) project.edit.revision += 1
      await this.persist(project)
      return this.publicProject(project)
    })
  }

  async compilePrompts(input = {}) {
    return await this.withProject(input.projectId, async project => {
      compilePromptsForScript(project.script)
      for (const { shot } of listShots(project.script)) {
        if (shot.image.prompt && shot.image.prompt !== buildShotImagePrompt(shot, project.script)) shot.image.stale = true
        if (shot.clip.prompt && shot.clip.prompt !== buildShotVideoPrompt(shot, project.script, { mode: shot.clip.mode || 'image_to_video' })) shot.clip.stale = true
      }
      this.clearApprovals(project)
      project.script.approvedAt = null
      await this.persist(project)
      return this.publicProject(project)
    })
  }

  async approveScript(input = {}) {
    return await this.withProject(input.projectId, async project => {
      if (input.approved === false) {
        project.approvals.scriptAt = null
        project.approvals.imagesAt = null
        project.script.approvedAt = null
      } else {
        assertScriptShape(project.script)
        project.approvals.scriptAt = now()
        project.script.approvedAt = project.approvals.scriptAt
      }
      await this.persist(project)
      return this.publicProject(project)
    })
  }

  selectedShots(project, shotIds) {
    const rows = listShots(project.script)
    if (!Array.isArray(shotIds) || !shotIds.length) return rows
    const wanted = new Set(shotIds.map(id => String(id)))
    const selected = rows.filter(row => wanted.has(row.shot.id))
    if (!selected.length) fail('INVALID_REQUEST', '没有找到指定的镜头')
    return selected
  }

  async generateImages(input = {}) {
    const projectId = input.projectId
    return await this.withProject(projectId, async project => {
      if (!project.approvals.scriptAt) fail('SCRIPT_NOT_APPROVED', '请先确认脚本，再生成分镜图片')
      const selected = this.selectedShots(project, input.shotIds)
      await this.studio.requireReady()
      const style = project.script.style
      const explicitReferenceId = text(input.referenceMediaId, 120)
      if (explicitReferenceId) {
        const explicitMedia = this.requireMedia(project, explicitReferenceId)
        if (explicitMedia.kind !== 'image') fail('INVALID_MEDIA', '分镜参考图必须是图片素材')
      }
      const useReference = input.useReference !== false
      let requested = 0
      for (const { shot } of selected) {
        if (shot.image.status === 'queued' || shot.image.status === 'running') continue
        if (!input.force && shot.image.status === 'ready' && !shot.image.stale) continue
        if (!shot.imagePrompt) shot.imagePrompt = compileImagePrompt(shot, project.script)
        const guardedPrompt = buildShotImagePrompt(shot, project.script)
        const refs = useReference ? this.referenceInputsForShot(project, shot, explicitReferenceId) : []
        let referenceStudioAssetId = ''
        if (refs.length) referenceStudioAssetId = await this.ensureCompositeReferenceStudioAsset(project, refs)
        const referenceLabels = refs.map((ref, index) => `${index + 1}. ${ref.label}`)
        let job
        if (referenceStudioAssetId) {
          job = await this.studio.startEdit({
            sessionId: project.sessionId,
            assetId: referenceStudioAssetId,
            instruction: composeReferenceImageInstruction(guardedPrompt, { labels: referenceLabels }),
            useAnnotations: false,
            n: 1,
            size: imageSizeForAspect(style.aspectRatio),
            requestId: `video-image-${project.id}-${shot.id}-${newId('r')}`,
            batch: true,
          })
        } else {
          job = await this.studio.startGeneration({
            sessionId: project.sessionId,
            prompt: guardedPrompt,
            n: 1,
            size: imageSizeForAspect(style.aspectRatio),
            requestId: `video-image-${project.id}-${shot.id}-${newId('r')}`,
            batch: true,
          })
        }
        shot.image = {
          status: job.status === 'succeeded' ? 'queued' : job.status === 'queued' || job.status === 'running' ? job.status : 'queued',
          assetId: null,
          referenceMediaId: refs[0]?.media.id || null,
          referenceMediaIds: refs.map(ref => ref.media.id),
          referenceStudioAssetId: referenceStudioAssetId || null,
          jobId: job.id,
          file: '',
          prompt: guardedPrompt,
          error: '',
          generatedAt: null,
          stale: false,
        }
        requested++
      }
      if (requested) project.approvals.imagesAt = null
      await this.persist(project)
      return this.publicProject(project)
    })
  }

  async ensureReferenceStudioAsset(project, media) {
    const cacheKey = `media:${media.id}`
    const cachedId = project.referenceAssets?.[cacheKey]
    if (cachedId) {
      const cached = this.studio.getAsset(cachedId)
      if (cached && cached.sessionId === project.sessionId && existsSync(this.studio.assetPath(cached))) return cachedId
    }
    if (media.sourceAssetId) {
      const source = this.studio.getAsset(media.sourceAssetId)
      if (source && source.sessionId === project.sessionId && existsSync(this.studio.assetPath(source))) {
        project.referenceAssets[cacheKey] = source.id
        return source.id
      }
    }
    const buffer = await fs.readFile(this.resolveProjectFile(project, media.file))
    const asset = await this.studio.importReferenceImage({
      sessionId: project.sessionId,
      buffer,
      name: media.name || 'reference',
    })
    if (!project.referenceAssets) project.referenceAssets = {}
    project.referenceAssets[cacheKey] = asset.id
    return asset.id
  }

  referenceInputsForShot(project, shot, explicitReferenceId = '') {
    const refs = []
    const push = (mediaId, label) => {
      const id = text(mediaId, 120)
      if (!id) return
      const media = project.media.find(item => item.id === id)
      if (!media || media.kind !== 'image') return
      if (refs.some(ref => ref.media.id === media.id)) return
      const file = this.resolveProjectFile(project, media.file)
      if (!existsSync(file)) return
      refs.push({ media, label })
    }
    const characters = charactersForShot(shot, project.script.characters)
    for (const character of characters) {
      if (character.referenceMediaId) push(character.referenceMediaId, `角色设定：${character.name}`)
    }
    if (explicitReferenceId) {
      const media = this.requireMedia(project, explicitReferenceId)
      if (media.kind !== 'image') fail('INVALID_MEDIA', '分镜参考图必须是图片素材')
      const asCharacter = project.script.characters.find(character => character.referenceMediaId === media.id)
      push(media.id, asCharacter ? `角色设定：${asCharacter.name}` : `参考素材：${media.name || media.id}`)
    }
    return refs
  }

  /**
   * OpenAI-compatible image edits accepts one source image. When a shot needs
   * several references (multiple characters and/or a product photo), compose
   * them side by side into one reference sheet and tell the model the panel
   * order in the instruction instead of silently dropping references.
   */
  async ensureCompositeReferenceStudioAsset(project, refs) {
    if (!Array.isArray(refs) || refs.length === 0) return ''
    if (refs.length === 1) return await this.ensureReferenceStudioAsset(project, refs[0].media)
    const cacheKey = `sheet:${refs.map(ref => ref.media.id).join(',')}`
    if (!project.referenceAssets) project.referenceAssets = {}
    const cachedId = project.referenceAssets[cacheKey]
    if (cachedId) {
      const cached = this.studio.getAsset(cachedId)
      if (cached && cached.sessionId === project.sessionId && existsSync(this.studio.assetPath(cached))) return cachedId
    }
    const size = 512
    const args = ['-hide_banner', '-loglevel', 'error', '-y']
    const filters = []
    refs.forEach((ref, index) => {
      const file = this.resolveProjectFile(project, ref.media.file)
      if (!existsSync(file)) fail('MEDIA_NOT_FOUND', `找不到参考素材文件：${ref.media.file}`, 404)
      args.push('-i', file)
      filters.push(`[${index}:v]scale=${size}:${size}:force_original_aspect_ratio=decrease,pad=${size}:${size}:(ow-iw)/2:(oh-ih)/2:color=white,setsar=1,format=rgb24[v${index}]`)
    })
    filters.push(`${refs.map((_, index) => `[v${index}]`).join('')}hstack=inputs=${refs.length}[out]`)
    const rel = `images/references/refsheet-${newId('ref-')}.png`
    const dest = this.resolveProjectFile(project, rel)
    await fs.mkdir(dirname(dest), { recursive: true })
    args.push('-filter_complex', filters.join(';'), '-map', '[out]', '-frames:v', '1', dest)
    await runFfmpeg(args)
    const buffer = await fs.readFile(dest)
    const asset = await this.studio.importReferenceImage({
      sessionId: project.sessionId,
      buffer,
      name: 'reference-sheet.png',
    })
    project.referenceAssets[cacheKey] = asset.id
    return asset.id
  }

  async approveImages(input = {}) {
    return await this.withProject(input.projectId, async project => {
      if (!project.approvals.scriptAt) fail('SCRIPT_NOT_APPROVED', '请先确认脚本')
      if (input.approved === false) {
        project.approvals.imagesAt = null
        await this.persist(project)
        return this.publicProject(project)
      }
      const missing = []
      for (const { shot } of listShots(project.script)) {
        if (shot.image.status !== 'ready' || shot.image.stale || !shot.image.file) missing.push(shot.id)
      }
      if (missing.length) fail('IMAGES_NOT_READY', `以下镜头还没有可确认的图片：${missing.join('、')}`)
      project.approvals.imagesAt = now()
      await this.persist(project)
      return this.publicProject(project)
    })
  }

  async setShotImage(input = {}) {
    return await this.withProject(input.projectId, async project => {
      if (!project.approvals.scriptAt) fail('SCRIPT_NOT_APPROVED', '请先确认脚本，再替换分镜图')
      const found = findShot(project.script, input.shotId)
      if (!found) fail('SHOT_NOT_FOUND', '找不到指定镜头', 404)
      const media = this.requireMedia(project, input.mediaId)
      if (media.kind !== 'image') fail('INVALID_MEDIA', '只能把图片素材设为分镜图')
      found.shot.image = {
        status: 'ready', assetId: null, mediaId: media.id, jobId: null, file: media.file, prompt: found.shot.imagePrompt,
        error: '', generatedAt: now(), stale: false, mime: media.mime, width: media.width, height: media.height,
      }
      project.approvals.imagesAt = null
      await this.persist(project)
      return this.publicProject(project)
    })
  }

  async waitForProjectImages(input = {}) {
    const timeoutMs = num(input.timeoutMs ?? input.timeoutSeconds * 1000, 600000, 5000, 1800000)
    const intervalMs = num(input.intervalMs, 2000, 200, 10000)
    const deadline = Date.now() + timeoutMs
    let project = await this.syncProject(input.projectId)
    for (;;) {
     const selected = this.selectedShots(this.getMutable(input.projectId), input.shotIds)
      const pending = selected.some(({ shot }) => shot.image.status === 'queued' || shot.image.status === 'running')
      if (!pending) return { project, timedOut: false }
      if (Date.now() >= deadline) return { project, timedOut: true }
      if (input.signal?.aborted) fail('CANCELLED', '等待已取消', 499)
      await sleep(intervalMs, input.signal)
      project = await this.syncProject(input.projectId)
    }
  }

  updateShotFromJob(shot, job) {
    if (!job) {
      shot.image.status = 'failed'
      shot.image.error = '图片任务记录已丢失'
      return true
    }
    if (job.status === 'queued' || job.status === 'running') {
      const next = job.status
      if (shot.image.status !== next) {
        shot.image.status = next
        return true
      }
      return false
    }
    if (job.status === 'succeeded') {
      const assetId = job.result?.assetIds?.[0]
      shot.image.status = 'ready'
      shot.image.assetId = assetId || null
      shot.image.error = ''
      shot.image.generatedAt = shot.image.generatedAt || now()
      return true
    }
    shot.image.status = job.status === 'cancelled' ? 'cancelled' : 'failed'
    shot.image.error = job.error?.message || '图片生成失败'
    return true
  }

  async syncImages(project) {
    let changed = false
    for (const { shot } of listShots(project.script)) {
      if (shot.image.status !== 'queued' && shot.image.status !== 'running') continue
      if (!shot.image.jobId) {
        shot.image.status = 'failed'
        shot.image.error = '缺少图片任务 ID'
        changed = true
        continue
      }
      const job = this.studio.getJob(shot.image.jobId)
      const was = JSON.stringify(shot.image)
      this.updateShotFromJob(shot, job)
      if (shot.image.status === 'ready' && job?.status === 'succeeded') {
        const asset = this.studio.getAsset(shot.image.assetId)
        if (asset) {
          try {
            if (!shot.image.file) {
              const bytes = await fs.readFile(this.studio.assetPath(asset))
              const rel = `images/${shot.id}-${asset.id}.${asset.mime === 'image/jpeg' ? 'jpg' : asset.mime === 'image/webp' ? 'webp' : 'png'}`
              const target = this.resolveProjectFile(project, rel)
              await fs.mkdir(dirname(target), { recursive: true })
              await fs.writeFile(target, bytes, { flag: 'wx' }).catch(error => { if (error?.code !== 'EEXIST') throw error })
              shot.image.file = rel
              shot.image.mime = asset.mime
              shot.image.width = asset.width
              shot.image.height = asset.height
            }
            shot.image.prompt = shot.image.prompt || shot.imagePrompt
            shot.image.error = ''
          } catch (error) {
            shot.image.status = 'failed'
            shot.image.error = `分镜图保存失败：${error instanceof Error ? error.message : String(error)}`
          }
        } else {
          shot.image.status = 'failed'
          shot.image.error = '图片资产不存在'
        }
      }
      if (JSON.stringify(shot.image) !== was || shot.image.status === 'ready') changed = true
    }
    return changed
  }

  requireMedia(project, mediaId) {
    const id = text(mediaId, 120)
    const media = project.media.find(item => item.id === id)
    if (!media) fail('MEDIA_NOT_FOUND', '找不到指定的项目素材', 404)
    const path = this.resolveProjectFile(project, media.file)
    if (!existsSync(path)) fail('MEDIA_NOT_FOUND', `项目素材文件已丢失：${media.file}`, 404)
    return media
  }

  async localFileMaterial(project, media, field) {
    const mediaPath = this.resolveProjectFile(project, media.file)
    let buffer
    try {
      buffer = await fs.readFile(mediaPath)
    } catch (error) {
      fail('MEDIA_NOT_FOUND', `无法读取素材 ${media.name || media.id}：${error instanceof Error ? error.message : String(error)}`, 404)
    }
    const ext = extname(media.file).replace('.', '').toLowerCase() || mediaExtension(media.name, media.kind)
    const mime = media.mime || mimeForMedia(media.kind, ext)
    return { field, name: safeFilename(media.name || `${media.id}.${ext}`), mime, buffer }
  }

  async localImageAssetMaterial(asset, field) {
    let buffer
    try {
      buffer = await fs.readFile(this.studio.assetPath(asset))
    } catch (error) {
      fail('MEDIA_NOT_FOUND', `无法读取图片素材 ${asset.id}：${error instanceof Error ? error.message : String(error)}`, 404)
    }
    const ext = asset.mime === 'image/jpeg' ? 'jpg' : asset.mime === 'image/webp' ? 'webp' : 'png'
    return { field, name: `${asset.id}.${ext}`, mime: asset.mime, buffer }
  }

  async buildProjectClipMaterials(project, shot, { mode, input }) {
    const files = []
    const mediaById = id => {
      const media = project.media.find(item => item.id === text(id, 120))
      if (!media) fail('MEDIA_NOT_FOUND', `找不到素材 ${id}`, 404)
      return media
    }
    const firstFrameFile = shot.image?.file ? this.resolveProjectFile(project, shot.image.file) : ''
    const needsImage = mode === 'image_to_video' || mode === 'first_last' || mode === 'reference'
    if (needsImage && (!firstFrameFile || !existsSync(firstFrameFile))) {
      fail('IMAGE_NOT_READY', `镜头 ${shot.id} 缺少可用的分镜图，请先生成并确认分镜图`)
    }
    if (needsImage) {
      const ext = extname(shot.image.file).replace('.', '').toLowerCase() || 'png'
      files.push({
        field: 'images',
        name: safeFilename(`${shot.id}-first.${ext}`),
        mime: shot.image.mime || mimeForMedia('image', ext),
        buffer: await fs.readFile(firstFrameFile),
      })
    }
    if (mode === 'first_last') {
      const lastId = input.lastFrames?.[shot.id] ?? input.lastFrameMediaId
      if (!lastId) fail('LAST_FRAME_REQUIRED', '首尾帧模式需要为每个镜头指定尾帧图片（lastFrames 或 lastFrameMediaId）')
      const last = mediaById(lastId)
      if (last.kind !== 'image') fail('INVALID_MEDIA', '尾帧必须是图片素材')
      files.push(await this.localFileMaterial(project, last, 'images'))
    }
    if (mode === 'reference' || mode === 'edit' || mode === 'extend') {
      const refId = input.referenceVideos?.[shot.id] ?? input.referenceVideoMediaId
      if (!refId) fail('REFERENCE_VIDEO_REQUIRED', `${mode === 'edit' ? '视频编辑' : mode === 'extend' ? '视频续拍' : '视频参考'}模式需要指定参考视频（referenceVideos 或 referenceVideoMediaId）`)
      const reference = mediaById(refId)
      if (reference.kind !== 'video') fail('INVALID_MEDIA', '参考素材必须是视频')
      files.push(await this.localFileMaterial(project, reference, 'videos'))
    }
    return files
  }

  resolveClipMode(input, shot) {
    const mode = input.modes?.[shot.id] || input.mode || 'image_to_video'
    if (!KNOWN_MODES.includes(mode)) fail('INVALID_VIDEO_MODE', `不支持的视频生成模式：${mode}`)
    return mode
  }

  async previewProjectClips(input = {}) {
    const project = this.getMutable(input.projectId)
    let runtime = null
    let runtimeError = ''
    try {
      runtime = await this.resolveRuntime()
    } catch (error) {
      runtimeError = error instanceof Error ? error.message : String(error)
    }
    const price = runtime?.pricePerSecond || this.settings()?.videoPricePerSecond || 0.15
    const selected = this.selectedShots(project, input.shotIds)
    const blockers = []
    if (!project.approvals.scriptAt) blockers.push('脚本尚未确认')
    if (!project.approvals.imagesAt) blockers.push('分镜图尚未确认')
    if (runtimeError) blockers.push(runtimeError)
    const items = selected.map(({ shot }) => {
      const mode = this.resolveClipMode(input, shot)
      const active = ['creating', 'queued', 'in_progress'].includes(shot.clip?.status)
      const alreadyReady = shot.clip?.status === 'ready' && shot.clip?.mediaId && !shot.clip?.stale
      const needed = input.force === true || !alreadyReady
      const reasons = []
      if (!needed) reasons.push('existing-ready')
      if (active) reasons.push('active-task')
      if (shot.image?.status !== 'ready' || shot.image?.stale) reasons.push('image-not-ready')
      if (mode === 'first_last' && !(input.lastFrames?.[shot.id] ?? input.lastFrameMediaId)) reasons.push('last-frame-required')
      if (['reference', 'edit', 'extend'].includes(mode) && !(input.referenceVideos?.[shot.id] ?? input.referenceVideoMediaId)) reasons.push('reference-video-required')
      const duration = shot.duration
      return {
        shotId: shot.id,
        title: shot.title,
        mode,
        duration,
        estimatedCostUsd: estimateVideoCost(duration, price).usd,
        action: active || !needed ? 'skip' : reasons.length ? 'blocked' : 'generate',
        reasons,
      }
    })
    const toGenerate = items.filter(item => item.action === 'generate')
    const totalDuration = toGenerate.reduce((sum, item) => sum + item.duration, 0)
    return {
      projectId: project.id,
      pricePerSecond: price,
      items,
      totalDuration,
      totalEstimatedCostUsd: totalDuration > 0 ? estimateVideoCost(totalDuration, price).usd : 0,
      blockers,
      note: `按 ${price} 美元/秒估算，实际以 new-api 账单为准；确认后才会创建付费任务。所有镜头默认强制要求持续运动，成片下载后会检测画面是否几乎静止，静止会自动用强化动作提示重试（受 autoRetries 限制）。`,
    }
  }

  async generateClips(input = {}) {
    if (input.confirmPaid !== true) {
      const preview = await this.previewProjectClips(input).catch(() => null)
      const detail = preview ? `预计 ${preview.totalDuration} 秒，约 $${preview.totalEstimatedCostUsd.toFixed(2)}。` : ''
      fail('PAYMENT_CONFIRMATION_REQUIRED', `视频生成会产生费用，必须取得用户明确同意并传入 confirmPaid=true。${detail}`)
    }
    const runtime = await this.resolveRuntime()
    const projectId = input.projectId
    const prepared = await this.withProject(projectId, async project => {
      if (!project.approvals.scriptAt) fail('SCRIPT_NOT_APPROVED', '请先确认脚本，再生成视频')
      if (!project.approvals.imagesAt) fail('IMAGES_NOT_APPROVED', '请先确认分镜图片，再生成视频')
      const selected = this.selectedShots(project, input.shotIds)
      const style = project.script.style
      const autoRetries = Math.round(num(input.autoRetries, DEFAULT_AUTO_RETRIES, 0, AUTO_RETRY_MAX))
      const maxAttempts = 1 + autoRetries
      const list = []
      for (const { shot } of selected) {
        if (['creating', 'queued', 'in_progress'].includes(shot.clip?.status)) continue
        const alreadyReady = shot.clip?.status === 'ready' && shot.clip?.mediaId && !shot.clip?.stale
        if (!input.force && alreadyReady) continue
        const mode = this.resolveClipMode(input, shot)
        const files = await this.buildProjectClipMaterials(project, shot, { mode, input })
        this.validateStandaloneMaterialLimits(files, [], [], [])
        const hasReferenceVideo = ['reference', 'edit', 'extend'].includes(mode)
        const prompt = buildShotVideoPrompt(shot, project.script, {
          mode,
          hasReferenceVideo,
          imageCount: files.some(file => file.field === 'images') ? 1 : 0,
        })
        const payloadInput = {
          model: runtime.model,
          prompt,
          duration: shot.duration,
          aspect_ratio: ASPECT_RATIOS.includes(input.aspectRatio) ? input.aspectRatio : style.aspectRatio,
          resolution: RESOLUTIONS.includes(input.resolution) ? input.resolution : style.resolution,
        }
        if (mode === 'edit' || mode === 'extend') payloadInput.video_mode = mode
        const payload = buildVideoPayload(payloadInput, { files })
        const cost = estimateVideoCost(shot.duration, runtime.pricePerSecond)
        const stamp = now()
        const record = {
          id: newId('task-'),
          shotId: shot.id,
          providerTaskId: null,
          status: 'creating',
          progress: 0,
          deliveryStatus: null,
          model: runtime.model,
          prompt,
          duration: shot.duration,
          aspectRatio: payload.aspect_ratio || style.aspectRatio,
          resolution: payload.resolution || style.resolution,
          mode,
          estimatedCostUsd: cost.usd,
          attempt: 1,
          maxAttempts,
          parentTaskId: null,
          referenceVideoMediaId: input.referenceVideos?.[shot.id] || input.referenceVideoMediaId || null,
          lastFrameMediaId: input.lastFrames?.[shot.id] || input.lastFrameMediaId || null,
          createdAt: stamp,
          updatedAt: stamp,
          error: null,
          outcomeUnknown: false,
          downloadError: '',
          mediaId: null,
          outputFile: '',
          outputPath: '',
          downloadedAt: null,
          motion: null,
        }
        project.tasks.push(record)
        shot.clip = {
          status: 'creating',
          taskRecordId: record.id,
          mediaId: null,
          mode,
          prompt,
          error: '',
          stale: false,
          startedAt: stamp,
          autoRetry: false,
        }
        list.push({ projectId, recordId: record.id, shotId: shot.id, payload, files, runtime })
      }
      if (!list.length) fail('NO_ELIGIBLE_SHOTS', '没有需要生成的镜头：请先确认脚本和图片，或为已有视频传入 force=true 重新生成')
      await this.persist(project)
      return list
    })
    const createOne = async item => {
      try {
        const created = await createVideoTask({
          baseUrl: item.runtime.baseUrl,
          apiKey: item.runtime.apiKey,
          payload: item.payload,
          files: item.files,
        })
        const status = ['queued', 'in_progress', 'completed', 'failed'].includes(created.status) ? created.status : 'queued'
        await this.withProject(projectId, async project => {
          const record = project.tasks.find(task => task.id === item.recordId)
          if (!record) return
          record.providerTaskId = created.id
          record.status = status
          record.progress = Number.isFinite(created.progress) ? created.progress : 0
          record.deliveryStatus = typeof created.delivery_status === 'string' ? created.delivery_status : null
          record.updatedAt = now()
          const shot = findShot(project.script, item.shotId)?.shot
          if (shot?.clip?.taskRecordId === record.id) {
            shot.clip.status = status
            shot.clip.error = status === 'failed' ? '视频生成失败' : ''
          }
          await this.persist(project)
        })
      } catch (error) {
        const code = error instanceof ImageError ? error.code : 'VIDEO_CREATE_FAILED'
        const message = error instanceof Error ? error.message : String(error)
        const unknown = ['VIDEO_CREATE_UNKNOWN', 'PROVIDER_TIMEOUT', 'PROVIDER_NETWORK', 'CANCELLED'].includes(code)
        await this.withProject(projectId, async project => {
          const record = project.tasks.find(task => task.id === item.recordId)
          if (!record) return
          record.status = unknown ? 'create_unknown' : 'failed'
          record.outcomeUnknown = unknown
          record.error = { code, message }
          record.updatedAt = now()
          const shot = findShot(project.script, item.shotId)?.shot
          if (shot?.clip?.taskRecordId === record.id) {
            shot.clip.status = unknown ? 'unknown' : 'failed'
            shot.clip.error = message
          }
          await this.persist(project)
        })
      }
    }
    const queue = [...prepared]
    const workerCount = Math.min(3, queue.length)
    await Promise.all(Array.from({ length: workerCount }, async () => {
      while (queue.length) {
        const item = queue.shift()
        if (item) await createOne(item)
      }
    }))
    return await this.getProject(projectId, { sync: false })
  }

  async finalizeTaskDownload(project, task, runtime) {
    if (!task.providerTaskId) throw new ImageError('VIDEO_TASK_ID_MISSING', '任务缺少供应商任务 ID')
    const shot = task.shotId ? findShot(project.script, task.shotId)?.shot : null
    const safeProvider = String(task.providerTaskId).replace(/[^A-Za-z0-9_-]/g, '').slice(0, 24) || 'task'
    const rel = task.outputFile || `clips/${shot ? shot.id + '-' : ''}${safeProvider}-${String(task.id).slice(-6)}.mp4`
    const dest = this.resolveProjectFile(project, rel)
    await fs.mkdir(dirname(dest), { recursive: true })
    if (!existsSync(dest)) {
      await downloadVideoContent({
        baseUrl: runtime.baseUrl,
        apiKey: runtime.apiKey,
        taskId: task.providerTaskId,
        destPath: dest,
        retryDelays: [1000, 2500],
        maxBytes: MAX_VIDEO_URL_BYTES,
      })
    }
    const info = await probeMedia(dest)
    const stat = await fs.stat(dest)
    if (stat.size === 0) throw new ImageError('VIDEO_FILE_EMPTY', '下载的视频文件为空')
    let motion = null
    try {
      motion = await analyzeVideoMotion(dest)
    } catch (error) {
      motion = {
        static: false,
        reason: 'analysis-failed',
        error: error instanceof Error ? error.message : String(error),
      }
    }
    if (motion?.static) {
      task.motion = motion
      task.staticOutputFile = rel
      task.outputFile = ''
      task.outputPath = dest
      task.downloadedAt = now()
      task.downloadError = ''
      task.updatedAt = now()
      task.status = 'failed'
      task.error = {
        code: 'video_static_output',
        message: '生成结果检测为静态画面（几乎只有一张图加声音），未作为成片使用',
      }
      if (shot?.clip?.taskRecordId === task.id) {
        shot.clip.status = 'failed'
        shot.clip.error = task.error.message
      }
      await this.maybeAutoRetryTask(project, task, shot, runtime, { motionRetry: true })
      return null
    }
    const media = {
      id: newId('media-'),
      kind: 'video',
      role: 'clip',
      name: basename(dest),
      file: rel,
      mime: 'video/mp4',
      bytes: stat.size,
      duration: info.duration,
      width: info.width,
      height: info.height,
      fps: info.fps,
      hasAudio: info.hasAudio,
      motion,
      createdAt: now(),
      sourceTaskId: task.id,
    }
    project.media.push(media)
    task.mediaId = media.id
    task.outputFile = rel
    task.outputPath = dest
    task.downloadedAt = now()
    task.downloadError = ''
    task.updatedAt = now()
    task.status = 'completed'
    task.progress = 100
    task.motion = motion
    if (shot) {
      shot.clip = {
        status: 'ready',
        taskRecordId: task.id,
        mediaId: media.id,
        mode: task.mode,
        prompt: task.prompt,
        error: '',
        stale: false,
        startedAt: shot.clip?.startedAt || task.createdAt,
        finishedAt: now(),
      }
      let changed = false
      const existing = project.edit.clips.find(clip => clip.shotId === shot.id)
      if (existing) {
        if (existing.mediaId !== media.id) {
          existing.mediaId = media.id
          existing.title = shot.title || existing.title
          if (existing.duration && info.duration && existing.duration > info.duration) existing.duration = null
          changed = true
        }
      } else {
        project.edit.clips.push({
          id: `clip-${shot.id}`,
          shotId: shot.id,
          mediaId: media.id,
          title: shot.title || '镜头',
          start: 0,
          duration: null,
          speed: 1,
          volume: 1,
          muted: false,
        })
        changed = true
      }
      if (changed) project.edit.revision += 1
    }
    return media
  }

  applyTaskData(project, task, data) {
    task.status = ['queued', 'in_progress', 'completed', 'failed'].includes(data.status) ? data.status : task.status
    task.progress = Number.isFinite(data.progress) ? data.progress : task.progress
    task.deliveryStatus = typeof data.delivery_status === 'string' ? data.delivery_status : task.deliveryStatus
    task.updatedAt = now()
    const shot = task.shotId ? findShot(project.script, task.shotId)?.shot : null
    if (data.status === 'failed') {
      const err = data.error && typeof data.error === 'object' ? data.error : {}
      task.error = {
        code: typeof err.code === 'string' ? err.code : 'video_generation_failed',
        message: typeof err.message === 'string' ? err.message : '视频生成失败',
      }
      if (shot?.clip?.taskRecordId === task.id) {
        shot.clip.status = 'failed'
        shot.clip.error = task.error.message
      }
    } else if (shot?.clip?.taskRecordId === task.id && task.status !== 'completed') {
      shot.clip.status = task.status
    }
  }

  async maybeAutoRetryTask(project, failedTask, shot, runtime, options = {}) {
    if (!shot || shot.clip?.taskRecordId !== failedTask.id || shot.clip?.stale) return false
    const maxAttempts = Number.isInteger(failedTask.maxAttempts) ? failedTask.maxAttempts : 1 + DEFAULT_AUTO_RETRIES
    const attempt = Number.isInteger(failedTask.attempt) ? failedTask.attempt : 1
    const errorCode = String(failedTask.error?.code || '')
    const baseMessage = failedTask.error?.message || '视频生成失败'
    if (NON_RETRYABLE_VIDEO_CODES.test(errorCode)) {
      shot.clip.status = 'failed'
      shot.clip.error = `${baseMessage}（该错误不适合自动重试，请检查素材、提示词或账户权限）`
      return false
    }
    if (attempt >= maxAttempts) {
      shot.clip.status = 'failed'
      shot.clip.error = `${baseMessage}（已自动重试 ${maxAttempts - 1} 次仍失败）`
      return false
    }
    const mode = failedTask.mode || 'image_to_video'
    const motionRetry = options.motionRetry === true || errorCode === 'video_static_output'
    let files
    let payload
    try {
      const retryInput = {
        referenceVideoMediaId: failedTask.referenceVideoMediaId || null,
        lastFrameMediaId: failedTask.lastFrameMediaId || null,
      }
      files = await this.buildProjectClipMaterials(project, shot, { mode, input: retryInput })
      this.validateStandaloneMaterialLimits(files, [], [], [])
      const basePrompt = failedTask.prompt || shot.videoPrompt || ''
      const prompt = applyMotionGuard(
        applyConsistencyGuards(basePrompt, {
          style: project.script.style,
          characters: charactersForShot(shot, project.script.characters),
          scene: sceneForShot(project.script, shot),
        }),
        { retry: motionRetry },
      )
      const payloadInput = {
        model: runtime.model || failedTask.model || this.settings().videoModel,
        prompt,
        duration: failedTask.duration || shot.duration,
        aspect_ratio: failedTask.aspectRatio || project.script.style.aspectRatio,
        resolution: failedTask.resolution || project.script.style.resolution,
      }
      if (mode === 'edit' || mode === 'extend') payloadInput.video_mode = mode
      payload = buildVideoPayload(payloadInput, { files })
    } catch (error) {
      shot.clip.status = 'failed'
      shot.clip.error = `${baseMessage}（自动重试准备失败：${error instanceof Error ? error.message : String(error)}）`
      return false
    }
    const stamp = now()
    const cost = estimateVideoCost(payload.duration, runtime.pricePerSecond || this.settings().videoPricePerSecond || 0.15)
    const record = {
      ...failedTask,
      id: newId('task-'),
      providerTaskId: null,
      status: 'creating',
      progress: 0,
      deliveryStatus: null,
      model: payload.model,
      prompt: payload.prompt,
      duration: payload.duration,
      aspectRatio: payload.aspect_ratio || failedTask.aspectRatio || project.script.style.aspectRatio,
      resolution: payload.resolution || failedTask.resolution,
      estimatedCostUsd: cost.usd,
      attempt: attempt + 1,
      maxAttempts,
      parentTaskId: failedTask.id,
      createdAt: stamp,
      updatedAt: stamp,
      error: null,
      outcomeUnknown: false,
      pollError: '',
      downloadError: '',
      mediaId: null,
      outputFile: '',
      outputPath: '',
      downloadedAt: null,
      motion: null,
      staticOutputFile: '',
      lastPolledAtMs: 0,
      lastDownloadAttemptAtMs: 0,
    }
    project.tasks.push(record)
    shot.clip = {
      status: 'creating',
      taskRecordId: record.id,
      mediaId: null,
      mode,
      prompt: payload.prompt,
      error: '',
      stale: false,
      startedAt: stamp,
      autoRetry: true,
      attempt: attempt + 1,
      maxAttempts,
    }
    await this.persist(project)
    try {
      const created = await createVideoTask({
        baseUrl: runtime.baseUrl,
        apiKey: runtime.apiKey,
        payload,
        files,
      })
      const status = ['queued', 'in_progress', 'completed', 'failed'].includes(created.status) ? created.status : 'queued'
      record.providerTaskId = created.id
      record.status = status
      record.progress = Number.isFinite(created.progress) ? created.progress : 0
      record.deliveryStatus = typeof created.delivery_status === 'string' ? created.delivery_status : null
      record.updatedAt = now()
      shot.clip.status = status
      shot.clip.error = status === 'failed' ? '视频生成失败' : ''
      await this.persist(project)
      if (status === 'failed') {
        const err = created.error && typeof created.error === 'object' ? created.error : {}
        record.error = {
          code: typeof err.code === 'string' ? err.code : 'video_generation_failed',
          message: typeof err.message === 'string' ? err.message : '视频生成失败',
        }
        shot.clip.error = record.error.message
        await this.persist(project)
        return await this.maybeAutoRetryTask(project, record, shot, runtime)
      }
      return true
    } catch (error) {
      const code = error instanceof ImageError ? error.code : 'VIDEO_CREATE_FAILED'
      const message = error instanceof Error ? error.message : String(error)
      const unknown = ['VIDEO_CREATE_UNKNOWN', 'PROVIDER_TIMEOUT', 'PROVIDER_NETWORK', 'CANCELLED'].includes(code)
      record.status = unknown ? 'create_unknown' : 'failed'
      record.outcomeUnknown = unknown
      record.error = { code, message }
      record.updatedAt = now()
      shot.clip.status = unknown ? 'unknown' : 'failed'
      shot.clip.error = `自动重试提交失败：${message}`
      await this.persist(project)
      return false
    }
  }

  async syncProject(projectId) {
    this.applyMediaToolSettings()
    return await this.withProject(projectId, async project => {
      let changed = await this.syncImages(project)
      const pending = project.tasks.filter(task =>
        ['creating', 'queued', 'in_progress'].includes(task.status)
        || (task.status === 'completed' && !task.outputFile))
      if (!pending.length) {
        if (changed) await this.persist(project)
        return this.publicProject(project)
      }
      let runtime = null
      let runtimeError = ''
      try {
        runtime = await this.resolveRuntime()
      } catch (error) {
        runtimeError = error instanceof Error ? error.message : String(error)
      }
      const pollResults = new Map()
      if (runtime) {
        const toPoll = pending.filter(task =>
          task.providerTaskId
          && task.status !== 'creating'
          && task.status !== 'completed'
          && Date.now() - (task.lastPolledAtMs || 0) >= POLL_THROTTLE_MS)
        for (const task of toPoll) task.lastPolledAtMs = Date.now()
        await Promise.all(toPoll.map(async task => {
          try {
            const data = await getVideoTask({
              baseUrl: runtime.baseUrl,
              apiKey: runtime.apiKey,
              taskId: task.providerTaskId,
              retryDelays: [150, 300],
              timeoutMs: 4000,
            })
            pollResults.set(task.id, { data })
          } catch (error) {
            pollResults.set(task.id, { error })
          }
        }))
      }
      for (const task of pending) {
        const shot = task.shotId ? findShot(project.script, task.shotId)?.shot : null
        if (task.status === 'creating' && !task.providerTaskId) {
          const ageMs = Date.now() - Date.parse(task.createdAt || 0)
          if (ageMs > 120000) {
            task.status = 'create_unknown'
            task.outcomeUnknown = true
            task.error = { code: 'VIDEO_CREATE_UNKNOWN', message: '创建请求没有返回任务 ID，结果未知；请先检查供应商任务记录，不要直接重新提交。' }
            task.updatedAt = now()
            if (shot?.clip?.taskRecordId === task.id) {
              shot.clip.status = 'unknown'
              shot.clip.error = task.error.message
            }
            changed = true
          }
          continue
        }
        if (!runtime) {
          if (task.pollError !== runtimeError) {
            task.pollError = runtimeError
            changed = true
          }
          continue
        }
        if (task.status === 'completed' && !task.outputFile) {
          if (Date.now() - (task.lastDownloadAttemptAtMs || 0) < 2500) continue
          task.lastDownloadAttemptAtMs = Date.now()
          try {
            await this.finalizeTaskDownload(project, task, runtime)
            task.pollError = ''
            changed = true
          } catch (error) {
            task.downloadError = error instanceof Error ? error.message : String(error)
            task.updatedAt = now()
            changed = true
          }
          continue
        }
        const prefetched = pollResults.get(task.id)
        if (!prefetched) continue
        try {
          if (prefetched.error) throw prefetched.error
          const data = prefetched.data
          const before = JSON.stringify([task.status, task.progress, task.deliveryStatus])
          this.applyTaskData(project, task, data)
          task.pollError = ''
          if (data.status === 'failed') {
            await this.maybeAutoRetryTask(project, task, shot, runtime)
          }
          if (task.status === 'completed' && (task.deliveryStatus === null || task.deliveryStatus === 'ready')) {
            try {
              await this.finalizeTaskDownload(project, task, runtime)
            } catch (error) {
              task.downloadError = error instanceof Error ? error.message : String(error)
              task.lastDownloadAttemptAtMs = Date.now()
            }
          }
          if (before !== JSON.stringify([task.status, task.progress, task.deliveryStatus]) || task.status === 'completed') changed = true
        } catch (error) {
          const code = error instanceof ImageError ? error.code : 'VIDEO_QUERY_FAILED'
          const message = error instanceof Error ? error.message : String(error)
          if (['PROVIDER_NOT_FOUND', 'PROVIDER_AUTH', 'PROVIDER_FORBIDDEN'].includes(code)) {
            task.status = 'failed'
            task.error = { code, message }
            task.updatedAt = now()
            if (shot?.clip?.taskRecordId === task.id) {
              shot.clip.status = 'failed'
              shot.clip.error = message
            }
          } else {
            task.pollError = message
          }
          changed = true
        }
      }
      if (changed) await this.persist(project)
      return this.publicProject(project)
    })
  }

  async waitForProjectClips(input = {}) {
    const projectId = input.projectId
    const timeoutMs = num(input.timeoutMs ?? input.timeoutSeconds * 1000, 1800000, 5000, 3600000)
    const intervalMs = num(input.intervalMs, 3000, 500, 15000)
    const deadline = Date.now() + timeoutMs
    const only = Array.isArray(input.taskRecordIds) && input.taskRecordIds.length
      ? new Set(input.taskRecordIds.map(String))
      : null
    let project = await this.syncProject(projectId)
    for (;;) {
      const pending = project.tasks.some(task =>
        (!only || only.has(task.id))
        && (['creating', 'queued', 'in_progress'].includes(task.status)
          || (task.status === 'completed' && !task.outputFile)))
      if (!pending) return { project, timedOut: false }
      if (input.signal?.aborted) fail('CANCELLED', '等待已取消', 499)
      if (Date.now() >= deadline) return { project, timedOut: true }
      if (typeof input.onProgress === 'function') {
        try { input.onProgress(project) } catch {}
      }
      await sleep(intervalMs, input.signal)
      project = await this.syncProject(projectId)
    }
  }

  async uploadMedia(input = {}) {
    this.applyMediaToolSettings()
    const projectId = input.projectId
    const rawName = text(input.name, 200) || '素材'
    let buffer
    if (typeof input.data === 'string' && input.data) {
      buffer = decodeBase64(input.data)
    } else if (typeof input.filePath === 'string' && input.filePath.trim()) {
      try {
        buffer = await fs.readFile(input.filePath.trim())
      } catch (error) {
        fail('MEDIA_NOT_FOUND', `无法读取本地素材文件：${error instanceof Error ? error.message : String(error)}`)
      }
    } else {
      fail('INVALID_REQUEST', '请提供 base64 数据（data）或本地文件路径（filePath）')
    }
    if (!buffer.length) fail('INVALID_MEDIA', '素材内容为空')
    if (buffer.length > MAX_UPLOAD_BYTES) fail('MEDIA_TOO_LARGE', `单个素材不能超过 ${Math.round(MAX_UPLOAD_BYTES / 1024 / 1024)} MB`)
    const guessedExt = mediaExtension(rawName, '', '')
    let kind = ['video', 'audio', 'image'].includes(input.kind) ? input.kind : guessKind(guessedExt)
    if (!kind) fail('INVALID_MEDIA', '无法识别素材类型；请指定 kind 为 video、audio 或 image')
    let ext = mediaExtension(rawName, kind, kind === 'image' ? 'png' : kind === 'audio' ? 'mp3' : 'mp4')
    if (kind === 'image') {
      const info = validateImage(buffer, { maxBytes: MAX_UPLOAD_BYTES })
      ext = info.ext
    }
    return await this.withProject(projectId, async project => {
      const rel = mediaRelPathFor(kind, ext)
      const target = this.resolveProjectFile(project, rel)
      await fs.mkdir(dirname(target), { recursive: true })
      await fs.writeFile(target, buffer, { flag: 'wx' })
      let info = {}
      try {
        if (kind === 'video' || kind === 'audio') {
          info = await probeMedia(target)
          if (kind === 'video' && !info.hasVideo) {
            await fs.rm(target, { force: true })
            fail('INVALID_MEDIA', '文件不包含可用的视频轨道')
          }
          if (kind === 'audio' && !info.hasAudio) {
            await fs.rm(target, { force: true })
            fail('INVALID_MEDIA', '文件不包含可用的音频轨道')
          }
          if (kind === 'audio' && info.hasVideo) kind = 'video'
        } else {
          const imageInfo = inspectImage(buffer)
          info = { width: imageInfo?.width || 0, height: imageInfo?.height || 0, duration: 0 }
        }
      } catch (error) {
        await fs.rm(target, { force: true }).catch(() => {})
        throw error
      }
      const media = {
        id: newId('media-'),
        kind,
        role: 'upload',
        name: rawName,
        file: rel,
        mime: kind === 'image' ? validateImage(buffer, { maxBytes: MAX_UPLOAD_BYTES }).mime : mimeForMedia(kind, ext),
        bytes: buffer.length,
        sha256: sha256(buffer),
        duration: Number.isFinite(info.duration) ? info.duration : 0,
        width: info.width || 0,
        height: info.height || 0,
        fps: info.fps || 0,
        hasAudio: Boolean(info.hasAudio),
        createdAt: now(),
      }
      project.media.push(media)
      await this.persist(project)
      return { project: this.publicProject(project), media: { ...media, url: `/ph-image/video-file/${project.id}/${media.id}` } }
    })
  }

  async extractFrame(input = {}) {
    this.applyMediaToolSettings()
    return await this.withProject(input.projectId, async project => {
      let media
      let sourceTime
      let clip = null
      if (input.continuationShotId) {
        const next = findShot(project.script, input.continuationShotId)?.shot
        if (!next?.continuationOf) fail('INVALID_REQUEST', '请选择标记为续拍的镜头')
        const previous = findShot(project.script, next.continuationOf)?.shot
        if (!previous?.clip?.mediaId || previous.clip.stale || previous.clip.status !== 'ready') fail('INVALID_REQUEST', '前一镜还没有有效成片')
        clip = this.effectiveClips(project).findLast(item => item.shotId === previous.id && item.mediaId === previous.clip.mediaId)
        if (!clip) fail('CLIP_NOT_FOUND', '前一镜不在当前时间线上')
        media = this.requireMedia(project, clip.mediaId)
        const start = clip.start || 0
        sourceTime = Math.max(start, Math.min(media.duration, start + (clip.duration ?? media.duration)) - 0.05)
      } else if (input.clipId) {
        clip = this.effectiveClips(project).find(item => item.id === text(input.clipId, 120))
        if (!clip) fail('CLIP_NOT_FOUND', `找不到时间线片段 ${input.clipId}`, 404)
        media = this.requireMedia(project, clip.mediaId)
        if (media.kind !== 'video') fail('INVALID_MEDIA', '只能从视频片段抽帧')
        const at = num(input.at ?? input.time ?? 0, 0, 0, 36000)
        sourceTime = (clip.start || 0) + at * (clip.speed || 1)
      } else {
        if (!input.mediaId) fail('INVALID_REQUEST', '请提供 clipId 或 mediaId')
        media = this.requireMedia(project, input.mediaId)
        if (media.kind !== 'video') fail('INVALID_MEDIA', '只能从视频素材抽帧')
        sourceTime = num(input.time ?? input.at, 0, 0, 36000)
      }
      const mediaPath = this.resolveProjectFile(project, media.file)
      if (!existsSync(mediaPath)) fail('MEDIA_NOT_FOUND', `视频素材文件已丢失：${media.file}`, 404)
      const maxTime = Math.max(0, (media.duration || 0) - 0.05)
      sourceTime = Math.min(Math.max(0, sourceTime), maxTime)
      const id = newId('media-')
      const rel = `frames/frame-${id}.png`
      const target = this.resolveProjectFile(project, rel)
      await fs.mkdir(dirname(target), { recursive: true })
      await runFfmpeg([
        '-hide_banner', '-loglevel', 'error', '-y',
        '-ss', String(sourceTime),
        '-i', mediaPath,
        '-frames:v', '1',
        target,
      ])
      const buffer = await fs.readFile(target)
      const info = validateImage(buffer)
      const frame = {
        id,
        kind: 'image',
        role: 'frame',
        name: `frame-${clip ? clip.title || clip.id : media.name}-${sourceTime.toFixed(2)}s.png`,
        file: rel,
        mime: info.mime,
        bytes: buffer.length,
        width: info.width,
        height: info.height,
        duration: 0,
        createdAt: now(),
        sourceMediaId: media.id,
        sourceTime,
        clipId: clip?.id || null,
        label: text(input.label, 200),
      }
      project.media.push(frame)
      await this.persist(project)
      return {
        project: this.publicProject(project),
        media: { ...frame, url: `/ph-image/video-file/${project.id}/${frame.id}` },
      }
    })
  }

  dropDerivedMedia(project, role, sourceMediaId) {
    project.media = project.media.filter(media => !(media.role === role && media.sourceMediaId === sourceMediaId))
  }

  async ensureTimelineAssets(input = {}) {
    this.applyMediaToolSettings()
    const warnings = []
    const project = await this.withProject(input.projectId, async project => {
      const tools = await resolveMediaTools()
      if (!tools.available) fail('FFMPEG_UNAVAILABLE', `内置 FFmpeg 不可用：${tools.error || '未找到 ffmpeg'}。请在设置中检查 FFmpeg/FFprobe 路径`)
      let changed = false
      const clips = this.effectiveClips(project)
      const videoMediaIds = [...new Set(clips.map(clip => clip.mediaId))]
      const audioMediaIds = new Set()
      for (const track of project.edit.audioTracks) {
        const media = project.media.find(item => item.id === track.mediaId)
        if (media?.hasAudio || media?.kind === 'audio') audioMediaIds.add(media.id)
      }
      for (const mediaId of videoMediaIds) {
        const media = project.media.find(item => item.id === mediaId)
        if (!media || media.kind !== 'video' || !(media.duration > 0.1)) continue
        if (media.hasAudio) audioMediaIds.add(media.id)
        const existing = project.thumbnails[media.id]
        const existingOk = existing && Array.isArray(existing.mediaIds) && existing.mediaIds.every(id => {
          const item = project.media.find(row => row.id === id)
          return item && existsSync(this.resolveProjectFile(project, item.file))
        })
        if (existingOk && input.force !== true) continue
        const count = Math.min(8, Math.max(3, Math.round(media.duration / 1.5)))
        const times = Array.from({ length: count }, (_, index) => Number((media.duration * (index + 0.5) / count).toFixed(3)))
        if (existing) {
          this.dropDerivedMedia(project, 'thumbnail', media.id)
          delete project.thumbnails[media.id]
        }
        const mediaIds = []
        const mediaPath = this.resolveProjectFile(project, media.file)
        for (const [index, timePoint] of times.entries()) {
          const id = newId('media-')
          const rel = `frames/thumbs/${media.id}-${index + 1}-${id.slice(-5)}.jpg`
          const target = this.resolveProjectFile(project, rel)
          await fs.mkdir(dirname(target), { recursive: true })
          await runFfmpeg([
            '-hide_banner', '-loglevel', 'error', '-y',
            '-ss', String(timePoint),
            '-i', mediaPath,
            '-frames:v', '1',
            '-vf', 'scale=160:-2',
            '-q:v', '4',
            target,
          ])
          const buffer = await fs.readFile(target)
          const info = validateImage(buffer)
          const thumb = {
            id,
            kind: 'image',
            role: 'thumbnail',
            name: `${media.name || media.id}-thumb-${index + 1}.jpg`,
            file: rel,
            mime: info.mime,
            bytes: buffer.length,
            width: info.width,
            height: info.height,
            duration: 0,
            createdAt: now(),
            sourceMediaId: media.id,
            sourceTime: timePoint,
          }
          project.media.push(thumb)
          mediaIds.push(id)
        }
        project.thumbnails[media.id] = { mediaIds, times, createdAt: now() }
        changed = true
      }
      for (const mediaId of audioMediaIds) {
        const media = project.media.find(item => item.id === mediaId)
        if (!media || !(media.duration > 0.05)) continue
        const existing = project.waveforms[media.id]
        const existingMedia = existing ? project.media.find(item => item.id === existing.mediaId) : null
        if (existingMedia && existsSync(this.resolveProjectFile(project, existingMedia.file)) && input.force !== true) continue
        if (existing) {
          this.dropDerivedMedia(project, 'waveform', media.id)
          delete project.waveforms[media.id]
        }
        const id = newId('media-')
        const rel = `frames/wave/${media.id}-${id.slice(-5)}.png`
        const target = this.resolveProjectFile(project, rel)
        await fs.mkdir(dirname(target), { recursive: true })
        try {
          await runFfmpeg([
            '-hide_banner', '-loglevel', 'error', '-y',
            '-i', this.resolveProjectFile(project, media.file),
            '-filter_complex', '[0:a]showwavespic=s=480x80:colors=0x8ab4f8[w]',
            '-map', '[w]', '-frames:v', '1',
            target,
          ])
          const buffer = await fs.readFile(target)
          const info = validateImage(buffer)
          const wave = {
            id,
            kind: 'image',
            role: 'waveform',
            name: `${media.name || media.id}-waveform.png`,
            file: rel,
            mime: info.mime,
            bytes: buffer.length,
            width: info.width,
            height: info.height,
            duration: 0,
            createdAt: now(),
            sourceMediaId: media.id,
          }
          project.media.push(wave)
          project.waveforms[media.id] = { mediaId: id, createdAt: now() }
          changed = true
        } catch (error) {
          await fs.rm(target, { force: true }).catch(() => {})
          warnings.push(`音频 ${media.name || media.id} 的波形生成失败：${error instanceof Error ? error.message : String(error)}`)
        }
      }
      if (changed) await this.persist(project)
      return project
    })
    return { project: this.publicProject(project), warnings }
  }

  async generateVoiceover(input = {}) {
    this.applyMediaToolSettings()
    if (input.confirmPaid !== true) {
      fail('PAYMENT_CONFIRMATION_REQUIRED', '配音合成可能产生费用，必须取得用户明确同意并传入 confirmPaid=true')
    }
    const projectId = input.projectId
    const content = text(input.text, 5000)
    if (!content) fail('INVALID_REQUEST', '请填写要配音的文本')
    const runtime = await this.resolveRuntime()
    const model = text(input.model, 200) || runtime.ttsModel
    const voice = text(input.voice, 80) || runtime.ttsVoice
    const speaker = text(input.speaker ?? input.label, 80)
    const instructions = text(input.instructions ?? input.emotion ?? input.style, 1200)
    let speed
    if (input.speed !== undefined && input.speed !== null && input.speed !== '') {
      const rawSpeed = Number(input.speed)
      if (!Number.isFinite(rawSpeed) || rawSpeed < 0.25 || rawSpeed > 4) {
        fail('INVALID_REQUEST', '语速 speed 必须是 0.25–4 之间的数字')
      }
      speed = Math.round(rawSpeed * 100) / 100
    }
    let buffer
    try {
      buffer = await synthesizeSpeech({
        baseUrl: runtime.baseUrl,
        apiKey: runtime.apiKey,
        model,
        voice,
        input: content,
        instructions,
        speed,
      })
    } catch (error) {
      if (error instanceof ImageError && error.code === 'CANCELLED') throw error
      const message = error instanceof Error ? error.message : String(error)
      fail('TTS_FAILED', `配音生成失败：${message}。请确认 new-api 支持 /audio/speech 与所选 TTS 模型/音色，或在“素材”中上传已有音频作为配音。`, error instanceof ImageError ? error.status : 502)
    }
    if (!buffer?.length) fail('TTS_FAILED', '配音服务返回了空文件')
    return await this.withProject(projectId, async project => {
      const rel = `audio/voiceover-${newId('vo-')}.mp3`
      const target = this.resolveProjectFile(project, rel)
      await fs.mkdir(dirname(target), { recursive: true })
      await fs.writeFile(target, buffer, { flag: 'wx' })
      let info
      try {
        info = await probeMedia(target)
        if (!info.hasAudio) fail('INVALID_MEDIA', '配音结果不包含音频轨道')
      } catch (error) {
        await fs.rm(target, { force: true }).catch(() => {})
        throw error
      }
      const media = {
        id: newId('media-'),
        kind: 'audio',
        role: 'voiceover',
        name: `voiceover-${voice}.mp3`,
        file: rel,
        mime: 'audio/mpeg',
        bytes: buffer.length,
        sha256: sha256(buffer),
        duration: info.duration,
        width: 0,
        height: 0,
        createdAt: now(),
        tts: {
          model,
          voice,
          ...(speaker ? { speaker } : {}),
          ...(instructions ? { instructions } : {}),
          ...(speed !== undefined ? { speed } : {}),
        },
      }
      const track = {
        id: newId('audio-'),
        mediaId: media.id,
        kind: 'voiceover',
        title: speaker ? `${speaker} · ${voice}` : `配音 ${voice}`,
        start: num(input.start, 0, 0, 36000),
        volume: num(input.volume, 1, 0, 4),
        loop: false,
        fadeIn: 0,
        fadeOut: 0,
      }
      project.media.push(media)
      project.edit.audioTracks.push(track)
      project.edit.revision += 1
      await this.persist(project)
      return {
        project: this.publicProject(project),
        media: { ...media, url: `/ph-image/video-file/${project.id}/${media.id}` },
        trackId: track.id,
      }
    })
  }

  effectiveClips(project) {
    if (project.edit.clips.length) return project.edit.clips
    if (project.edit.customized === true) return []
    const rows = listShots(project.script)
    const clips = []
    for (const { shot } of rows) {
      if (shot.clip?.status === 'ready' && shot.clip.mediaId) {
        clips.push({
          id: `clip-${shot.id}`,
          shotId: shot.id,
          mediaId: shot.clip.mediaId,
          title: shot.title || '镜头',
          start: 0,
          duration: null,
          speed: 1,
          volume: 1,
          muted: false,
        })
      }
    }
    return clips
  }

  ensureEditableTimeline(project) {
    if (!project.edit.clips.length && !project.edit.customized) {
      project.edit.clips = this.effectiveClips(project).map(clip => ({ ...clip }))
    }
    project.edit.customized = true
  }

  applyEditOperations(project, operations) {
    if (!Array.isArray(operations) || !operations.length) fail('INVALID_REQUEST', '请提供至少一个剪辑操作')
    if (operations.length > 80) fail('INVALID_REQUEST', '一次最多提交 80 个剪辑操作')
    let applied = 0
    for (const [index, rawOp] of operations.entries()) {
      const op = rawOp && typeof rawOp === 'object' ? rawOp : {}
      const kind = text(op.op, 80)
      const prefix = `第 ${index + 1} 个操作`
      const findClip = clipId => {
        const clip = project.edit.clips.find(item => item.id === text(clipId, 120))
        if (!clip) fail('CLIP_NOT_FOUND', `${prefix}：找不到时间线片段 ${clipId}`)
        return clip
      }
      const findTrack = trackId => {
        const track = project.edit.audioTracks.find(item => item.id === text(trackId, 120))
        if (!track) fail('AUDIO_TRACK_NOT_FOUND', `${prefix}：找不到音轨 ${trackId}`)
        return track
      }
      const mediaOf = mediaId => this.requireMedia(project, mediaId)
      if (kind === 'trim') {
        this.ensureEditableTimeline(project)
        const clip = findClip(op.clipId)
        const media = mediaOf(clip.mediaId)
        const start = op.start === undefined ? clip.start : num(op.start, 0, 0, 36000)
        if (media.duration && start >= media.duration) fail('INVALID_EDIT', `${prefix}：起点超过素材时长 ${media.duration} 秒`)
        let duration = clip.duration
        if (op.duration === null || op.duration === '') duration = null
        else if (op.duration !== undefined) duration = num(op.duration, null, 0.2, 3600)
        if (duration !== null && media.duration && start + duration > media.duration + 0.05) {
          fail('INVALID_EDIT', `${prefix}：裁剪区间超过素材时长 ${media.duration} 秒`)
        }
        clip.start = start
        clip.duration = duration
      } else if (kind === 'speed') {
        this.ensureEditableTimeline(project)
        const clip = findClip(op.clipId)
        clip.speed = num(op.rate ?? op.speed, 1, 0.25, 4)
      } else if (kind === 'set_clip_audio') {
        this.ensureEditableTimeline(project)
        const clip = findClip(op.clipId)
        if (op.volume !== undefined) clip.volume = num(op.volume, clip.volume ?? 1, 0, 4)
        if (op.muted !== undefined) clip.muted = op.muted === true
      } else if (kind === 'remove_clip') {
        this.ensureEditableTimeline(project)
        const clip = findClip(op.clipId)
        project.edit.clips = project.edit.clips.filter(item => item.id !== clip.id)
      } else if (kind === 'reorder_clips') {
        this.ensureEditableTimeline(project)
        const ids = Array.isArray(op.clipIds) ? op.clipIds.map(id => text(id, 120)) : []
        const currentIds = project.edit.clips.map(clip => clip.id)
        const same = ids.length === currentIds.length && ids.every(id => currentIds.includes(id)) && new Set(ids).size === ids.length
        if (!same) fail('INVALID_EDIT', `${prefix}：clipIds 必须包含当前时间线的全部片段 ID，且不能重复`)
        const byId = new Map(project.edit.clips.map(clip => [clip.id, clip]))
        project.edit.clips = ids.map(id => byId.get(id))
      } else if (kind === 'add_clip') {
        this.ensureEditableTimeline(project)
        const media = mediaOf(op.mediaId)
        if (media.kind !== 'video') fail('INVALID_MEDIA', `${prefix}：只能把视频素材加入时间线`)
        const clip = {
          id: newId('clip-'),
          mediaId: media.id,
          shotId: null,
          title: text(op.title, 200) || media.name || '片段',
          start: num(op.start, 0, 0, 36000),
          duration: op.duration === null || op.duration === undefined || op.duration === '' ? null : num(op.duration, null, 0.2, 3600),
          speed: num(op.speed, 1, 0.25, 4),
          volume: num(op.volume, 1, 0, 4),
          muted: op.muted === true,
        }
        const at = Number.isInteger(op.insertAt) ? Math.min(project.edit.clips.length, Math.max(0, op.insertAt)) : project.edit.clips.length
        project.edit.clips.splice(at, 0, clip)
      } else if (kind === 'replace_clip') {
        this.ensureEditableTimeline(project)
        const clip = findClip(op.clipId)
        const media = mediaOf(op.mediaId)
        if (media.kind !== 'video') fail('INVALID_MEDIA', `${prefix}：只能替换为视频素材`)
        clip.mediaId = media.id
        clip.start = num(op.start, 0, 0, 36000)
        clip.duration = op.duration === null || op.duration === undefined || op.duration === '' ? null : num(op.duration, null, 0.2, 3600)
        clip.speed = num(op.speed, 1, 0.25, 4)
      } else if (kind === 'reset_timeline') {
        project.edit.clips = []
        project.edit.customized = false
        project.edit.clips = this.effectiveClips(project).map(clip => ({ ...clip }))
      } else if (kind === 'split_clip') {
        this.ensureEditableTimeline(project)
        const clip = findClip(op.clipId)
        const media = mediaOf(clip.mediaId)
        const at = num(op.at, NaN, 0, 36000)
        if (!Number.isFinite(at) || at <= 0) fail('INVALID_EDIT', `${prefix}：split_clip 需要提供片段内的切分时间 at（秒）`)
        const speed = clip.speed || 1
        const startSource = clip.start || 0
        const available = Math.max(0, (media.duration || 0) - startSource)
        const totalSource = clip.duration === null || clip.duration === undefined ? available : Math.min(clip.duration, available)
        const sourceOffset = at * speed
        if (sourceOffset <= 0.05 || sourceOffset >= totalSource - 0.05) {
          fail('INVALID_EDIT', `${prefix}：切分位置必须位于片段内部（片段输出时长 ${(totalSource / speed).toFixed(2)} 秒）`)
        }
        const second = {
          ...clip,
          id: newId('clip-'),
          shotId: null,
          start: startSource + sourceOffset,
          duration: clip.duration === null || clip.duration === undefined ? null : totalSource - sourceOffset,
        }
        clip.duration = sourceOffset
        const index = project.edit.clips.findIndex(item => item.id === clip.id)
        project.edit.clips.splice(index + 1, 0, second)
      } else if (kind === 'set_transition') {
        if (op.useScript === true) {
          project.edit.transition = { type: 'none', duration: 0.5, color: 'black' }
          project.edit.transitionCustomized = false
        } else {
          project.edit.transition = normalizeTransition({
            type: op.type,
            duration: op.duration ?? project.edit.transition.duration,
            color: op.color ?? project.edit.transition.color,
          })
          project.edit.transitionCustomized = true
        }
      } else if (kind === 'add_audio') {
        const media = mediaOf(op.mediaId)
        if (media.kind !== 'audio' && !media.hasAudio) fail('INVALID_MEDIA', `${prefix}：只能添加包含音频的素材`)
        const track = normalizeAudioTrack({
          id: newId('audio-'),
          mediaId: media.id,
          kind: op.kind,
          title: op.title || media.name,
          start: op.start,
          volume: op.volume,
          loop: op.loop,
          fadeIn: op.fadeIn,
          fadeOut: op.fadeOut,
        })
        project.edit.audioTracks.push(track)
      } else if (kind === 'update_audio') {
        const track = findTrack(op.trackId)
        if (op.mediaId !== undefined) {
          const media = mediaOf(op.mediaId)
          if (media.kind !== 'audio' && !media.hasAudio) fail('INVALID_MEDIA', `${prefix}：只能替换为包含音频的素材`)
          track.mediaId = media.id
        }
        if (op.kind !== undefined) track.kind = ['voiceover', 'bgm', 'sfx'].includes(op.kind) ? op.kind : track.kind
        if (op.title !== undefined) track.title = text(op.title, 200) || track.title
        if (op.start !== undefined) track.start = num(op.start, track.start, 0, 36000)
        if (op.volume !== undefined) track.volume = num(op.volume, track.volume, 0, 4)
        if (op.loop !== undefined) track.loop = op.loop === true
        if (op.fadeIn !== undefined) track.fadeIn = num(op.fadeIn, track.fadeIn, 0, 30)
        if (op.fadeOut !== undefined) track.fadeOut = num(op.fadeOut, track.fadeOut, 0, 30)
      } else if (kind === 'remove_audio') {
        const track = findTrack(op.trackId)
        project.edit.audioTracks = project.edit.audioTracks.filter(item => item.id !== track.id)
      } else if (kind === 'set_subtitles') {
        if (op.enabled === false) {
          project.edit.subtitles.enabled = false
        } else if (op.fromScript === true) {
          project.edit.subtitles = { enabled: true, cues: [], source: 'script' }
        } else if (Array.isArray(op.cues)) {
          project.edit.subtitles = {
            enabled: op.enabled !== false,
            source: 'manual',
            cues: op.cues.slice(0, 500).map(normalizeCue).filter(Boolean),
          }
        } else if (op.enabled === true) {
          project.edit.subtitles.enabled = true
        } else {
          fail('INVALID_EDIT', `${prefix}：set_subtitles 需要 cues、fromScript:true 或 enabled`)
        }
      } else if (kind === 'set_output') {
        if (op.fps !== undefined) project.edit.render.fps = Math.round(num(op.fps, project.edit.render.fps, 12, 60))
        if (op.resolution !== undefined && RESOLUTIONS.includes(op.resolution)) project.edit.render.resolution = op.resolution
        if (op.aspectRatio !== undefined && ASPECT_RATIOS.includes(op.aspectRatio)) project.edit.render.aspectRatio = op.aspectRatio
        if (op.width !== undefined) project.edit.render.width = Math.round(num(op.width, 0, 160, 4096))
        if (op.height !== undefined) project.edit.render.height = Math.round(num(op.height, 0, 160, 4096))
      } else {
        fail('INVALID_EDIT_OPERATION', `${prefix}：不支持的剪辑操作 "${kind}"`)
      }
      applied++
    }
    if (applied) project.edit.revision += 1
    return applied
  }

  async editProject(input = {}) {
    const projectId = input.projectId
    const operations = Array.isArray(input.operations) ? input.operations : []
    await this.withProject(projectId, async project => {
      this.applyEditOperations(project, operations)
      await this.persist(project)
    })
    let render = null
    if (input.render === true) {
      const rendered = await this.renderProject({ projectId, signal: input.signal })
      render = rendered.render
    }
    const project = await this.getProject(projectId, { sync: false })
    return { project, render }
  }

  buildRenderPlan(project, overrides = {}) {
    const clips = this.effectiveClips(project)
    if (!clips.length) fail('NO_CLIPS_TO_RENDER', '时间线上没有可拼接的视频片段')
    const clipPlan = []
    const timeline = []
    let offset = 0
    for (const clip of clips) {
      const media = project.media.find(item => item.id === clip.mediaId)
      if (!media) fail('MEDIA_NOT_FOUND', `时间线片段 ${clip.title || clip.id} 引用的素材不存在`)
      if (media.kind !== 'video') fail('INVALID_MEDIA', `时间线片段 ${clip.title || clip.id} 不是视频素材`)
      const mediaPath = this.resolveProjectFile(project, media.file)
      if (!existsSync(mediaPath)) fail('MEDIA_NOT_FOUND', `时间线素材文件已丢失：${media.file}`)
      const start = clip.start || 0
      const speed = clip.speed || 1
      const available = Math.max(0, (media.duration || 0) - start)
      if (!(media.duration > 0) || available <= 0.01) fail('INVALID_EDIT', `时间线片段 ${clip.title || clip.id} 的裁剪范围超出素材时长`)
      const sourceDuration = clip.duration === null || clip.duration === undefined ? available : clip.duration
      const outDuration = Math.max(0.2, sourceDuration / speed)
      clipPlan.push({
        shotId: clip.shotId || null,
        path: mediaPath,
        start,
        duration: sourceDuration,
        speed,
        volume: clip.muted === true ? 0 : num(clip.volume, 1, 0, 4),
        muted: clip.muted === true,
      })
      timeline.push({ clip, media, start: offset, duration: outDuration, sourceStart: start, sourceDuration })
      offset += outDuration
    }
    const computedDims = outputDimensions(project.edit, project.script, overrides)
    const dims = {
      width: evenDimension(project.edit.render.width || computedDims.width),
      height: evenDimension(project.edit.render.height || computedDims.height),
    }
    const fps = Math.round(num(overrides.fps, project.edit.render.fps || 30, 12, 60))
    const transitions = []
    if (clipPlan.length > 1) {
      const shotsById = new Map(listShots(project.script).map(({ shot }) => [shot.id, shot]))
      for (let index = 0; index < clipPlan.length - 1; index++) {
        if (project.edit.transitionCustomized) {
          transitions.push({ ...project.edit.transition })
        } else {
          const shot = clipPlan[index].shotId ? shotsById.get(clipPlan[index].shotId) : null
          const nextShot = clipPlan[index + 1]?.shotId ? shotsById.get(clipPlan[index + 1].shotId) : null
          if (nextShot?.continuationOf === shot?.id) {
            // Continuation segments complete the same action: keep a seamless hard cut
            // instead of blending two unrelated moments with a transition effect.
            transitions.push({ type: 'none', duration: 0, color: 'black' })
          } else {
            transitions.push(parseShotTransition(shot?.transition))
          }
        }
      }
    }
    const audioTracks = project.edit.audioTracks.map(track => {
      const media = project.media.find(item => item.id === track.mediaId)
      if (!media) fail('MEDIA_NOT_FOUND', `音轨 ${track.title || track.id} 引用的素材不存在`)
      const mediaPath = this.resolveProjectFile(project, media.file)
      if (!existsSync(mediaPath)) fail('MEDIA_NOT_FOUND', `音轨素材文件已丢失：${media.file}`)
      return {
        path: mediaPath,
        start: track.start || 0,
        volume: track.volume ?? 1,
        loop: track.loop === true,
        fadeIn: track.fadeIn || 0,
        fadeOut: track.fadeOut || 0,
        duration: undefined,
        title: track.title,
        kind: track.kind,
      }
    })
    const cues = []
    if (project.edit.subtitles.enabled) {
      if (project.edit.subtitles.source === 'script' && !project.edit.subtitles.cues.length) {
        for (const item of timeline) {
          if (!item.clip.shotId) continue
          const found = findShot(project.script, item.clip.shotId)
          const dialogue = text(found?.shot?.dialogue, 300)
          if (!dialogue) continue
          const cueStart = item.start + 0.12
          const cueEnd = Math.max(cueStart + 0.4, item.start + item.duration - 0.12)
          cues.push({ start: cueStart, end: cueEnd, text: dialogue })
        }
      } else {
        cues.push(...project.edit.subtitles.cues)
      }
    }
    return {
      clipPlan,
      timeline,
      audioTracks,
      cues,
      width: dims.width,
      height: dims.height,
      fps,
      transition: { ...project.edit.transition },
      transitions,
      editRevision: project.edit.revision,
      folder: project.folder,
      mediaRecords: new Map(project.media.map(media => [media.id, media])),
    }
  }

  async auditProject({ projectId, signal } = {}) {
    this.applyMediaToolSettings()
    const project = this.getMutable(projectId)
    if (this.auditing.has(projectId)) fail('INVALID_REQUEST', '该项目正在检查镜头，请等待本次结果')
    const { clipPlan, transitions } = this.buildRenderPlan(project)
    if (clipPlan.length > 120) fail('INVALID_REQUEST', '单次检查最多支持 120 段')
    const revision = project.updatedAt
    const shots = new Map(listShots(project.script).map(({ shot }) => [shot.id, shot]))
    this.auditing.add(projectId)
    try {
      const { engine, cuts, duplicates } = await auditClips(clipPlan, { signal })
      const issues = []
      const warnings = ['检查源片段的灰度采样，不含转场合成、声音或人物身份判断。']
      if (project.updatedAt !== revision) warnings.push('检查期间项目发生变化，请按最新时间线重新检查。')
      if (clipPlan.length === 1) warnings.push('只有一个片段，没有跨镜接缝可比较。')
      if (duplicates.length === 100) warnings.push('疑似重复最多显示 100 对。')
      for (const [a, b, delta] of duplicates) {
        issues.push({ kind: 'duplicate', message: `片段 ${a + 1} 和 ${b + 1} 画面高度相似（平均灰度差 ${delta.toFixed(1)}），请确认是否有意重复。` })
      }
      cuts.forEach((delta, i) => {
        const prev = clipPlan[i], next = clipPlan[i + 1]
        const continuation = prev.shotId && shots.get(next.shotId)?.continuationOf === prev.shotId
        const pair = `片段 ${i + 1} → ${i + 2}`
        if (prev.path === next.path && next.start > prev.start + prev.duration + 0.1) {
          issues.push({ kind: 'gap', message: `${pair} 跳过了同一素材的 ${(next.start - prev.start - prev.duration).toFixed(2)} 秒，请核对裁剪点。` })
        }
        if (transitions[i]?.type === 'none' && delta >= (continuation ? 28 : 65)) {
          issues.push({ kind: 'jump', message: `${pair} ${continuation ? '续拍接缝' : '硬切'}灰度差 ${delta.toFixed(1)}，${continuation ? '建议核对前镜尾帧与续镜起姿。' : '如非刻意换场，请检查跳变。'}` })
        }
      })
      return { engine, clipCount: clipPlan.length, issues, warnings }
    } finally { this.auditing.delete(projectId) }
  }

  async renderProject(input = {}) {
    this.applyMediaToolSettings()
    const projectId = input.projectId
    await this.syncProject(projectId)
    const tools = await resolveMediaTools()
    if (!tools.available) fail('FFMPEG_UNAVAILABLE', `内置 FFmpeg 不可用：${tools.error || '未找到 ffmpeg'}。请在设置中检查 FFmpeg/FFprobe 路径`)
    const snapshot = await this.withProject(projectId, async project => {
      const plan = this.buildRenderPlan(project, input)
      return { plan, edit: cloneForPublic(project.edit), title: project.title, script: cloneForPublic(project.script), approvals: cloneForPublic(project.approvals) }
    })
    const tempDir = join(this.paths.videoTempDir, newId('render-'))
    await fs.mkdir(tempDir, { recursive: true })
    try {
      const plan = snapshot.plan
      let current = join(tempDir, 'base.mp4')
      await renderSequence({
        clips: plan.clipPlan,
        output: current,
        width: plan.width,
        height: plan.height,
        fps: plan.fps,
        transition: plan.transition,
        transitions: plan.transitions,
        tempDir: join(tempDir, 'sequence'),
        signal: input.signal,
      })
      if (plan.audioTracks.length) {
        const mixed = join(tempDir, 'mixed.mp4')
        await mixAudio({
          video: current,
          output: mixed,
          tracks: plan.audioTracks,
          tempDir: join(tempDir, 'audio'),
          signal: input.signal,
        })
        current = mixed
      }
      if (plan.cues.length) {
        const subbed = join(tempDir, 'subbed.mp4')
        await burnSubtitles({
          video: current,
          srtContent: formatSrt(plan.cues),
          output: subbed,
          tempDir: join(tempDir, 'subtitles'),
          signal: input.signal,
        })
        current = subbed
      }
      const probe = await probeMedia(current)
      const finalDir = join(snapshot.plan.folder, 'final')
      await fs.mkdir(finalDir, { recursive: true })
      const stamp = new Date().toISOString().replace(/[-:T]/g, '').slice(0, 14)
      let target = ''
      for (let attempt = 0; attempt < 50; attempt++) {
        const suffix = attempt ? `-${attempt + 1}` : ''
        target = join(finalDir, `final-${slugifyPrompt(snapshot.title, 'video')}-${stamp}-${newId('').slice(-5)}${suffix}.mp4`)
        try {
          await fs.copyFile(current, target, fsConstants.COPYFILE_EXCL)
          break
        } catch (error) {
          if (error?.code !== 'EEXIST') throw error
          target = ''
        }
      }
      if (!target) fail('OUTPUT_WRITE_FAILED', '无法在 final 目录创建不重名的成片文件')
      const stat = await fs.stat(target)
      const rel = this.relativeToFolder(snapshot.plan.folder, target)
      const built = await this.withProject(projectId, async project => {
        const media = {
          id: newId('media-'),
          kind: 'video',
          role: 'render',
          name: basename(target),
          file: rel,
          mime: 'video/mp4',
          bytes: stat.size,
          duration: probe.duration,
          width: probe.width,
          height: probe.height,
          fps: probe.fps,
          hasAudio: probe.hasAudio,
          createdAt: now(),
        }
        project.media.push(media)
        const render = {
          id: newId('render-'),
          mediaId: media.id,
          file: rel,
          outputPath: target,
          createdAt: now(),
          duration: probe.duration,
          width: probe.width,
          height: probe.height,
          fps: probe.fps,
          bytes: stat.size,
          editRevision: snapshot.plan.editRevision,
          clipCount: snapshot.plan.timeline.length,
          audioTrackCount: snapshot.plan.audioTracks.length,
          subtitleCueCount: snapshot.plan.cues.length,
          transition: snapshot.plan.transition,
          transitions: snapshot.plan.transitions,
          clips: snapshot.plan.timeline.map(item => ({
            clipId: item.clip.id,
            mediaId: item.media.id,
            title: item.clip.title,
            start: item.sourceStart,
            duration: item.sourceDuration,
            speed: item.clip.speed,
            volume: item.clip.volume ?? 1,
            muted: item.clip.muted === true,
          })),
        }
        project.renders.push(render)
        project.latestRenderId = render.id
        await this.persist(project)
        const publicRender = { ...render, url: `/ph-image/video-file/${project.id}/${media.id}` }
        return { project: this.publicProject(project), render: publicRender }
      })
      return built
    } finally {
      await fs.rm(tempDir, { recursive: true, force: true }).catch(() => {})
    }
  }

  relativeToFolder(folder, target) {
    return relative(folder, target).split(sep).join('/')
  }

  async resolveMediaFile(projectId, itemId) {
    const project = this.getMutable(projectId)
    const id = text(itemId, 120)
    const media = project.media.find(item => item.id === id)
    if (!media) fail('MEDIA_NOT_FOUND', '找不到指定的项目媒体', 404)
    const file = this.resolveProjectFile(project, media.file)
    const stat = await fs.stat(file).catch(() => null)
    if (!stat?.isFile()) fail('MEDIA_NOT_FOUND', '项目媒体文件不存在', 404)
    return { project, media, file, stat }
  }

  standaloneTaskFile() {
    return join(this.paths.data, 'video-tasks.json')
  }

  async saveStandaloneTasks() {
    const items = Array.from(this.standaloneTasks.values())
      .sort((a, b) => String(a.createdAt).localeCompare(String(b.createdAt)))
      .slice(-TASK_LIMIT)
    await this.tasksWriter.run(() => writeJsonAtomic(this.standaloneTaskFile(), { schemaVersion: 1, items }))
  }

  listStandaloneTasks(sessionId = '') {
    return Array.from(this.standaloneTasks.values())
      .filter(task => !sessionId || task.sessionId === sessionId)
      .sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)))
      .slice(0, 50)
      .map(publicTask)
  }

  getStandaloneRecord(taskId) {
    const record = this.standaloneTasks.get(text(taskId, 160))
    if (!record) fail('VIDEO_TASK_NOT_FOUND', '找不到指定的视频任务', 404)
    return record
  }

  async getStandaloneTask(taskId, { sync = true } = {}) {
    if (sync) return await this.syncStandaloneTask(taskId)
    return publicTask(this.getStandaloneRecord(taskId))
  }

  async resolveStandaloneMaterials(input, runtime) {
    const sessionId = text(input.sessionId, 200)
    const files = []
    const payloadImages = []
    const payloadVideos = []
    const payloadAudios = []
    const hasFirstLast = Boolean(input.firstFrame || input.lastFrame || input.firstFrameAssetId || input.lastFrameAssetId)
    let mode = KNOWN_MODES.includes(input.mode) ? input.mode : ''
    if (!mode) {
      if (hasFirstLast) mode = 'first_last'
      else if (input.videoMode === 'edit' || input.videoMode === 'extend') mode = input.videoMode
      else if ((Array.isArray(input.videos) && input.videos.length) || (Array.isArray(input.videoUrls) && input.videoUrls.length) || (Array.isArray(input.videoPaths) && input.videoPaths.length)) mode = 'reference'
      else if ((Array.isArray(input.images) && input.images.length) || (Array.isArray(input.imageUrls) && input.imageUrls.length) || (Array.isArray(input.imageAssetIds) && input.imageAssetIds.length) || (Array.isArray(input.imagePaths) && input.imagePaths.length)) mode = 'image_to_video'
      else mode = 'text_to_video'
    }
    const urls = key => (Array.isArray(input[key]) ? input[key].map(value => text(value, 2000)).filter(Boolean) : [])
    // Accept both short names and explicit *Urls aliases.
    const imageUrlList = [...urls('imageUrls'), ...urls('images')].filter((value, index, list) => list.indexOf(value) === index)
    const videoUrlList = [...urls('videoUrls'), ...urls('videos')].filter((value, index, list) => list.indexOf(value) === index)
    const audioUrlList = [...urls('audioUrls'), ...urls('audios')].filter((value, index, list) => list.indexOf(value) === index)
    if (hasFirstLast) {
      if (imageUrlList.length || (Array.isArray(input.imageAssetIds) && input.imageAssetIds.length) || (Array.isArray(input.imagePaths) && input.imagePaths.length)) {
        fail('INVALID_VIDEO_PARAMS', '首尾帧模式下请只提供 firstFrame/lastFrame，不要再混入其他参考图片')
      }
      const localFirst = text(input.firstFrameAssetId, 160)
      const localLast = text(input.lastFrameAssetId, 160)
      const hasLocal = Boolean(localFirst || localLast)
      const hasRemote = Boolean(input.firstFrame || input.lastFrame)
      if (hasLocal && hasRemote) fail('INVALID_VIDEO_PARAMS', '首尾帧请同时使用 URL（firstFrame/lastFrame）或同时使用图片素材 ID（firstFrameAssetId/lastFrameAssetId）')
      if (hasLocal) {
        if (!localFirst || !localLast) fail('INVALID_VIDEO_PARAMS', '首尾帧模式需要同时指定 firstFrameAssetId 和 lastFrameAssetId')
        for (const [id, role] of [[localFirst, 'first'], [localLast, 'last']]) {
          const asset = this.studio.getAsset(id)
          if (!asset) fail('ASSET_NOT_FOUND', `找不到图片素材 ${id}`, 404)
          if (sessionId && asset.sessionId !== sessionId) fail('ASSET_NOT_IN_SESSION', '图片素材不属于当前会话', 403)
          const file = await this.localImageAssetMaterial(asset, 'images')
          file.name = `${role}-${file.name}`
          files.push(file)
        }
      } else {
        if (!input.firstFrame || !input.lastFrame) fail('INVALID_VIDEO_PARAMS', '首尾帧模式需要同时指定 firstFrame 和 lastFrame')
        payloadImages.push({ url: text(input.firstFrame, 2000), role: '首帧' }, { url: text(input.lastFrame, 2000), role: '尾帧' })
      }
    } else {
      for (const url of imageUrlList) payloadImages.push(url)
      for (const assetId of Array.isArray(input.imageAssetIds) ? input.imageAssetIds : []) {
        const asset = this.studio.getAsset(text(assetId, 160))
        if (!asset) fail('ASSET_NOT_FOUND', `找不到图片素材 ${assetId}`, 404)
        if (sessionId && asset.sessionId !== sessionId) fail('ASSET_NOT_IN_SESSION', '图片素材不属于当前会话', 403)
        files.push(await this.localImageAssetMaterial(asset, 'images'))
      }
      for (const filePath of Array.isArray(input.imagePaths) ? input.imagePaths : []) {
        files.push(await this.localPathMaterial(filePath, 'images', 'image'))
      }
    }
    for (const url of videoUrlList) payloadVideos.push(url)
    for (const filePath of Array.isArray(input.videoPaths) ? input.videoPaths : []) {
      files.push(await this.localPathMaterial(filePath, 'videos', 'video'))
    }
    for (const url of audioUrlList) payloadAudios.push(url)
    for (const filePath of Array.isArray(input.audioPaths) ? input.audioPaths : []) {
      files.push(await this.localPathMaterial(filePath, 'audios', 'audio'))
    }
    const totalImages = payloadImages.length + files.filter(file => file.field === 'images').length
    const totalVideos = payloadVideos.length + files.filter(file => file.field === 'videos').length
    const totalAudios = payloadAudios.length + files.filter(file => file.field === 'audios').length
    if (['edit', 'extend', 'reference'].includes(mode) && totalVideos === 0) {
      fail('REFERENCE_VIDEO_REQUIRED', `${mode === 'edit' ? '视频编辑' : mode === 'extend' ? '视频续拍' : '视频参考'}模式至少需要一个参考视频（videoUrls、videoPaths，或在项目工作台上传素材）`)
    }
    if (mode === 'first_last' && totalImages !== 2) fail('INVALID_VIDEO_PARAMS', '首尾帧模式需要恰好两张图片：首帧与尾帧')
    if (mode === 'first_last' && payloadImages.length && files.some(file => file.field === 'images')) {
      fail('INVALID_VIDEO_PARAMS', '首尾帧不能混用远程 URL 与本地图片素材')
    }
    let promptBase = text(input.prompt, 20000)
    if (!promptBase) fail('INVALID_VIDEO_PARAMS', '请填写视频提示词')
    const shortPrompt = promptBase.length < 120
    const explicitVfx = Array.isArray(input.vfxPresets) ? input.vfxPresets.filter(Boolean) : []
    const explicitCamera = Array.isArray(input.cameraPresets) ? input.cameraPresets.filter(Boolean) : []
    const autoVfx = !explicitVfx.length && shortPrompt ? matchVfxPresets(promptBase, 2).map(preset => preset.id) : []
    const autoCamera = !explicitCamera.length && shortPrompt ? matchCameraPresets(promptBase, 1).map(preset => preset.id) : []
    const presetResult = applyPresetsToPrompt(promptBase, {
      vfxPresets: explicitVfx.length ? explicitVfx : autoVfx,
      cameraPresets: explicitCamera.length ? explicitCamera : autoCamera,
    })
    promptBase = presetResult.prompt
    const references = []
    if (mode === 'first_last') references.push('@Image1 为首帧，@Image2 为尾帧')
    else if (totalImages) references.push(`@Image1 至 @Image${totalImages} 为参考图片，其中 @Image1 为主关键帧/主体参考`)
    if (totalVideos) references.push(`@Video1 至 @Video${totalVideos} 为参考视频${mode === 'edit' || mode === 'extend' ? '，' + (mode === 'edit' ? '按要求定向编辑 @Video1' : '延续 @Video1 的尾帧继续拍摄') : '，参考其镜头运动、节奏与氛围'}`)
    if (totalAudios) references.push(`@Audio1 至 @Audio${totalAudios} 为音频参考，按节奏和氛围组织画面`)
    const prompt = applyMotionGuard(references.length ? `${promptBase}\n\n素材对应：${references.join('；')}。` : promptBase)
    return { mode, prompt, files, payloadImages, payloadVideos, payloadAudios, totalImages, totalVideos, totalAudios, appliedPresets: presetResult.appliedPresets }
  }

  async localPathMaterial(filePath, field, kind) {
    const resolved = resolve(String(filePath || '').trim())
    let stat
    try {
      stat = await fs.stat(resolved)
    } catch (error) {
      fail('MEDIA_NOT_FOUND', `无法读取本地素材 ${filePath}：${error instanceof Error ? error.message : String(error)}`, 404)
    }
    if (!stat?.isFile()) fail('MEDIA_NOT_FOUND', `本地素材不是文件：${filePath}`, 404)
    if (stat.size > MAX_UPLOAD_BYTES) fail('MEDIA_TOO_LARGE', `本地素材 ${filePath} 超过 ${Math.round(MAX_UPLOAD_BYTES / 1024 / 1024)} MB 上限`)
    const buffer = await fs.readFile(resolved)
    const ext = extname(resolved).replace('.', '').toLowerCase() || (kind === 'image' ? 'png' : kind === 'audio' ? 'mp3' : 'mp4')
    return { field, name: safeFilename(basename(resolved)), mime: mimeForMedia(kind, ext), buffer }
  }

  validateStandaloneMaterialLimits(files, images, videos, audios) {
    const counts = {
      images: images.length + files.filter(file => file.field === 'images').length,
      videos: videos.length + files.filter(file => file.field === 'videos').length,
      audios: audios.length + files.filter(file => file.field === 'audios').length,
    }
    if (counts.images > 20) fail('INVALID_VIDEO_PARAMS', '图片素材最多 20 个')
    if (counts.videos > 5) fail('INVALID_VIDEO_PARAMS', '视频素材最多 5 个')
    if (counts.audios > 5) fail('INVALID_VIDEO_PARAMS', '音频素材最多 5 个')
    if (counts.images + counts.videos + counts.audios > 30) fail('INVALID_VIDEO_PARAMS', '素材合计最多 30 个')
    let totalBytes = 0
    for (const file of files) {
      if (file.buffer.length > 40 * 1024 * 1024) fail('MEDIA_TOO_LARGE', `单个素材 ${file.name} 不能超过 40 MiB（new-api 限制）`)
      totalBytes += file.buffer.length
    }
    if (totalBytes > 100 * 1024 * 1024) fail('MEDIA_TOO_LARGE', '本次上传的本地素材合计不能超过 100 MiB（new-api 限制）')
  }

  async previewStandalone(input = {}) {
    const runtime = await this.resolveRuntime()
    const materials = await this.resolveStandaloneMaterials(input, runtime)
    this.validateStandaloneMaterialLimits(materials.files, materials.payloadImages, materials.payloadVideos, materials.payloadAudios)
    const duration = Number(input.duration ?? this.settings().videoDefaultDuration ?? 6)
    if (!Number.isInteger(duration) || duration < 4 || duration > 30) fail('INVALID_VIDEO_PARAMS', '视频时长必须是 4–30 秒的整数')
    const cost = estimateVideoCost(duration, runtime.pricePerSecond)
    return {
      mode: materials.mode,
      prompt: materials.prompt,
      duration,
      aspectRatio: ASPECT_RATIOS.includes(input.aspectRatio) ? input.aspectRatio : (this.settings().videoDefaultAspect || '16:9'),
      resolution: RESOLUTIONS.includes(input.resolution) ? input.resolution : (this.settings().videoDefaultResolution || '1080p'),
      model: runtime.model,
      assetCounts: { images: materials.totalImages, videos: materials.totalVideos, audios: materials.totalAudios },
      estimatedCostUsd: cost.usd,
      pricePerSecond: cost.pricePerSecond,
      appliedPresets: materials.appliedPresets,
      note: '实际费用以 new-api 账单为准；只有 confirmPaid=true 才会创建付费任务，创建结果未知时不会自动重试。提示词会自动追加持续运动要求；下载后若检测为静态图片加声音会标记失败。',
    }
  }

  async createStandaloneVideo(input = {}) {
    if (input.confirmPaid !== true) {
      const preview = await this.previewStandalone(input).catch(() => null)
      const detail = preview ? `预计 ${preview.duration} 秒，约 $${preview.estimatedCostUsd.toFixed(2)}。` : ''
      fail('PAYMENT_CONFIRMATION_REQUIRED', `视频生成会产生费用，必须取得用户明确同意并传入 confirmPaid=true。${detail}`)
    }
    const sessionId = text(input.sessionId, 200)
    if (!sessionId) fail('INVALID_REQUEST', '缺少会话 ID')
    const runtime = await this.resolveRuntime()
    const materials = await this.resolveStandaloneMaterials(input, runtime)
    this.validateStandaloneMaterialLimits(materials.files, materials.payloadImages, materials.payloadVideos, materials.payloadAudios)
    const duration = Number(input.duration ?? this.settings().videoDefaultDuration ?? 6)
    if (!Number.isInteger(duration) || duration < 4 || duration > 30) fail('INVALID_VIDEO_PARAMS', '视频时长必须是 4–30 秒的整数')
    const aspectRatio = ASPECT_RATIOS.includes(input.aspectRatio) ? input.aspectRatio : (this.settings().videoDefaultAspect || '16:9')
    const resolution = RESOLUTIONS.includes(input.resolution) ? input.resolution : (this.settings().videoDefaultResolution || '1080p')
    const payloadInput = {
      model: runtime.model,
      prompt: materials.prompt,
      duration,
      aspect_ratio: aspectRatio,
      resolution,
    }
    if (materials.mode === 'edit' || materials.mode === 'extend') payloadInput.video_mode = materials.mode
    if (materials.payloadImages.length) payloadInput.images = materials.payloadImages
    if (materials.payloadVideos.length) payloadInput.videos = materials.payloadVideos
    if (materials.payloadAudios.length) payloadInput.audios = materials.payloadAudios
    const payload = buildVideoPayload(payloadInput, { files: materials.files })
    const cost = estimateVideoCost(duration, runtime.pricePerSecond)
    const stamp = now()
    const record = {
      id: newId('vtask-'),
      sessionId,
      shotId: null,
      providerTaskId: null,
      status: 'creating',
      progress: 0,
      deliveryStatus: null,
      model: runtime.model,
      mode: materials.mode,
      prompt: materials.prompt,
      duration,
      aspectRatio,
      resolution,
      estimatedCostUsd: cost.usd,
      assetCounts: { images: materials.totalImages, videos: materials.totalVideos, audios: materials.totalAudios },
      createdAt: stamp,
      updatedAt: stamp,
      error: null,
      outcomeUnknown: false,
      downloadError: '',
      outputFile: '',
      outputPath: '',
      downloadedAt: null,
      parentTaskId: text(input.parentTaskId, 160) || null,
      outputDir: runtime.outputDir,
    }
    this.standaloneTasks.set(record.id, record)
    await this.saveStandaloneTasks()
    try {
      const created = await createVideoTask({
        baseUrl: runtime.baseUrl,
        apiKey: runtime.apiKey,
        payload,
        files: materials.files,
        signal: input.signal,
      })
      record.providerTaskId = created.id
      record.status = ['queued', 'in_progress', 'completed', 'failed'].includes(created.status) ? created.status : 'queued'
      record.progress = Number.isFinite(created.progress) ? created.progress : 0
      record.deliveryStatus = typeof created.delivery_status === 'string' ? created.delivery_status : null
      record.updatedAt = now()
      await this.saveStandaloneTasks()
    } catch (error) {
      const code = error instanceof ImageError ? error.code : 'VIDEO_CREATE_UNKNOWN'
      const message = error instanceof Error ? error.message : String(error)
      const unknown = ['VIDEO_CREATE_UNKNOWN', 'PROVIDER_TIMEOUT', 'PROVIDER_NETWORK', 'CANCELLED'].includes(code)
      record.status = unknown ? 'create_unknown' : 'failed'
      record.outcomeUnknown = unknown
      record.error = { code, message }
      record.updatedAt = now()
      await this.saveStandaloneTasks()
      if (unknown) return { task: publicTask(record), outcomeUnknown: true }
      throw error
    }
    if (input.wait === true) {
      const waited = await this.waitForStandaloneTask(record.id, {
        timeoutMs: num(input.timeoutMs ?? input.timeoutSeconds * 1000, 1800000, 5000, 3600000),
        intervalMs: num(input.intervalMs, 10000, 500, 60000),
        onProgress: input.onProgress,
        signal: input.signal,
      })
      return { task: waited.task, timedOut: waited.timedOut, outcomeUnknown: false }
    }
    return { task: publicTask(record), outcomeUnknown: false }
  }

  async downloadStandaloneOutput(record, runtime) {
    if (!record.providerTaskId) throw new ImageError('VIDEO_TASK_ID_MISSING', '任务缺少供应商任务 ID')
    await fs.mkdir(runtime.outputDir, { recursive: true })
    let dest = record.outputPath || ''
    if (!dest) {
      const stamp = new Date().toISOString().replace(/[-:T]/g, '').slice(0, 14)
      const baseName = `${stamp}-video-${slugifyPrompt(record.prompt, 'clip')}-${String(record.id).slice(-6)}`
      dest = join(runtime.outputDir, `${baseName}.mp4`)
      for (let i = 2; existsSync(dest) && i < 100; i++) dest = join(runtime.outputDir, `${baseName}-${i}.mp4`)
      record.outputPath = dest
    }
    if (!existsSync(dest)) {
      await downloadVideoContent({
        baseUrl: runtime.baseUrl,
        apiKey: runtime.apiKey,
        taskId: record.providerTaskId,
        destPath: dest,
        retryDelays: [1000, 2500],
        maxBytes: MAX_VIDEO_URL_BYTES,
      })
    }
    const info = await probeMedia(dest)
    const stat = await fs.stat(dest)
    if (!stat.size) throw new ImageError('VIDEO_FILE_EMPTY', '下载的视频文件为空')
    let motion = null
    try {
      motion = await analyzeVideoMotion(dest)
    } catch (error) {
      motion = {
        static: false,
        reason: 'analysis-failed',
        error: error instanceof Error ? error.message : String(error),
      }
    }
    record.motion = motion
    if (motion?.static) {
      record.staticOutputFile = basename(dest)
      record.outputPath = dest
      record.outputFile = ''
      record.downloadedAt = now()
      record.downloadError = ''
      record.updatedAt = now()
      record.status = 'failed'
      record.error = {
        code: 'video_static_output',
        message: '生成结果检测为静态画面（几乎只有一张图加声音）；请使用更明确的动作描述重试',
      }
      return record
    }
    record.outputFile = basename(dest)
    record.outputPath = dest
    record.downloadedAt = now()
    record.downloadError = ''
    record.updatedAt = now()
    record.durationActual = info.duration
    record.width = info.width
    record.height = info.height
    record.bytes = stat.size
    return record
  }

  async syncStandaloneTask(taskId) {
    this.applyMediaToolSettings()
    const record = this.getStandaloneRecord(taskId)
    if (record.status === 'completed' && record.outputFile) return publicTask(record)
    if (record.motion?.static && record.staticOutputFile) return publicTask(record)
    let runtime = null
    let runtimeError = ''
    try {
      runtime = await this.resolveRuntime()
    } catch (error) {
      runtimeError = error instanceof Error ? error.message : String(error)
    }
    if (record.status === 'creating' && !record.providerTaskId) {
      const ageMs = Date.now() - Date.parse(record.createdAt || 0)
      if (ageMs > 120000) {
        record.status = 'create_unknown'
        record.outcomeUnknown = true
        record.error = { code: 'VIDEO_CREATE_UNKNOWN', message: '创建请求没有返回任务 ID，结果未知；请先检查供应商任务记录，不要直接重新提交。' }
        record.updatedAt = now()
        await this.saveStandaloneTasks()
      }
      return publicTask(record)
    }
    if (!runtime) {
      record.pollError = runtimeError
      record.updatedAt = now()
      await this.saveStandaloneTasks()
      return publicTask(record)
    }
    if (record.status === 'completed' && !record.outputFile) {
      if (Date.now() - (record.lastDownloadAttemptAtMs || 0) < 2500) return publicTask(record)
      record.lastDownloadAttemptAtMs = Date.now()
      try {
        await this.downloadStandaloneOutput(record, runtime)
        record.pollError = ''
      } catch (error) {
        record.downloadError = error instanceof Error ? error.message : String(error)
        record.updatedAt = now()
      }
      await this.saveStandaloneTasks()
      return publicTask(record)
    }
    if (Date.now() - (record.lastPolledAtMs || 0) < POLL_THROTTLE_MS) return publicTask(record)
    record.lastPolledAtMs = Date.now()
    try {
      const data = await getVideoTask({
        baseUrl: runtime.baseUrl,
        apiKey: runtime.apiKey,
        taskId: record.providerTaskId,
        retryDelays: [400, 1000],
        timeoutMs: 15000,
      })
      record.status = ['queued', 'in_progress', 'completed', 'failed'].includes(data.status) ? data.status : record.status
      record.progress = Number.isFinite(data.progress) ? data.progress : record.progress
      record.deliveryStatus = typeof data.delivery_status === 'string' ? data.delivery_status : record.deliveryStatus
      record.updatedAt = now()
      record.pollError = ''
      if (data.status === 'failed') {
        const err = data.error && typeof data.error === 'object' ? data.error : {}
        record.error = {
          code: typeof err.code === 'string' ? err.code : 'video_generation_failed',
          message: typeof err.message === 'string' ? err.message : '视频生成失败',
        }
      } else if (record.status === 'completed' && (record.deliveryStatus === null || record.deliveryStatus === 'ready')) {
        try {
          await this.downloadStandaloneOutput(record, runtime)
        } catch (error) {
          record.downloadError = error instanceof Error ? error.message : String(error)
          record.lastDownloadAttemptAtMs = Date.now()
        }
      }
    } catch (error) {
      const code = error instanceof ImageError ? error.code : 'VIDEO_QUERY_FAILED'
      const message = error instanceof Error ? error.message : String(error)
      if (['PROVIDER_NOT_FOUND', 'PROVIDER_AUTH', 'PROVIDER_FORBIDDEN'].includes(code)) {
        record.status = 'failed'
        record.error = { code, message }
        record.updatedAt = now()
      } else {
        record.pollError = message
        record.updatedAt = now()
      }
    }
    await this.saveStandaloneTasks()
    return publicTask(record)
  }

  async waitForStandaloneTask(taskId, input = {}) {
    const timeoutMs = num(input.timeoutMs ?? input.timeoutSeconds * 1000, 1800000, 5000, 3600000)
    const intervalMs = num(input.intervalMs, 10000, 500, 60000)
    const deadline = Date.now() + timeoutMs
    let task = await this.syncStandaloneTask(taskId)
    for (;;) {
      const pending = ['creating', 'queued', 'in_progress'].includes(task.status) || (task.status === 'completed' && !task.outputFile)
      if (!pending) return { task, timedOut: false }
      if (input.signal?.aborted) fail('CANCELLED', '等待已取消', 499)
      if (Date.now() >= deadline) return { task, timedOut: true }
      if (typeof input.onProgress === 'function') {
        try { input.onProgress(task) } catch {}
      }
      await sleep(intervalMs, input.signal)
      task = await this.syncStandaloneTask(taskId)
    }
  }

  async status() {
    this.applyMediaToolSettings()
    const tools = await resolveMediaTools()
    return {
      ffmpeg: tools,
      projects: this.projects.size,
      videoTypes: listVideoTypes(),
    }
  }

  vfxCatalog(input = {}) {
    return getVfxCatalog(input)
  }

  async dispose() {
    this._disposed = true
    await Promise.allSettled([this.writer.queue, this.tasksWriter.queue])
  }
}

function sleep(ms, signal) {
  return new Promise((resolveSleep, reject) => {
    if (signal?.aborted) {
      reject(new ImageError('CANCELLED', '等待已取消', 499))
      return
    }
    const timer = setTimeout(() => {
      signal?.removeEventListener?.('abort', onAbort)
      resolveSleep()
    }, ms)
    const onAbort = () => {
      clearTimeout(timer)
      reject(new ImageError('CANCELLED', '等待已取消', 499))
    }
    signal?.addEventListener?.('abort', onAbort, { once: true })
  })
}

function evenDimension(value) {
  const n = Math.round(num(value, 1280, 160, 4096))
  return n % 2 === 0 ? n : n - 1
}

function parseShotTransition(value) {
  const raw = String(value ?? '').trim().toLowerCase()
  if (!raw) return { type: 'none', duration: 0, color: 'black' }
  if (/(淡入淡出|叠化|溶解|交叉|fade|dissolve|cross)/.test(raw)) {
    const match = /(\d+(?:\.\d+)?)\s*(?:s|秒)/.exec(raw)
    const duration = match ? Math.min(2, Math.max(0.1, Number(match[1]))) : 0.5
    if (/(黑场|白场|经纯色|闪黑|闪白|dip|flash)/.test(raw)) {
      return { type: 'fade', duration, color: /白|white/.test(raw) ? 'white' : 'black' }
    }
    return { type: 'dissolve', duration, color: 'black' }
  }
  if (/(黑场|白场|fade)/.test(raw)) {
    return { type: 'fade', duration: 0.5, color: /白|white/.test(raw) ? 'white' : 'black' }
  }
  return { type: 'none', duration: 0, color: 'black' }
}

function composeReferenceImageInstruction(prompt, { labels = [] } = {}) {
  const lines = []
  if (labels.length > 1) {
    lines.push(`参考图由 ${labels.length} 张设定图从左到右并排拼接而成：${labels.join('；')}。请仅提取每张图对应的角色外观、商品特征与画风作为设定依据，不要保留拼图排版、分隔线、白底或文字说明。`)
  } else if (labels.length === 1) {
    lines.push(`参考图用途：${labels[0]}。请把它作为角色外观、商品特征与画风设定依据，不要保留设定页排版、白底或文字说明。`)
  } else {
    lines.push('以参考图作为角色与视觉设定依据：保持参考图中主体的身份、脸型、发型、服装、配色与关键特征一致，不要改变角色外观或替换人物。')
  }
  lines.push('请根据下面的镜头描述重新构图，生成一张完整的电影分镜关键帧；同一项目所有镜头必须沿用同一画风，并与各自角色参考图保持一致，不要换脸、换装或切换写实/二次元/3D画风。')
  lines.push('')
  lines.push(prompt)
  return lines.join('\n')
}
