import { spawn, spawnSync } from 'node:child_process'
import { copyFileSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { basename, dirname, join, resolve } from 'node:path'
import { ImageError, existingFile } from './util.js'

/**
 * Media helpers backed by the FFmpeg / FFprobe binaries bundled with
 * `@ffmpeg-installer/ffmpeg` and `@ffprobe-installer/ffprobe`.
 *
 * The bundled FFmpeg is an old 4.x build (2018): it has libx264, aac, libass
 * (subtitles/ass), amix, atempo, adelay, afade, apad, atrim, tpad... but NOT
 * `amix:normalize=0`, NOT `xfade`, and atempo only accepts 0.5..2.0 per stage.
 * Everything below is written against that build and verified in tests with
 * the bundled binaries.
 */

const requireFromHere = createRequire(import.meta.url)

const TOOL_PACKAGES = {
  ffmpeg: '@ffmpeg-installer/ffmpeg',
  ffprobe: '@ffprobe-installer/ffprobe',
}
const TOOL_ENV = {
  ffmpeg: 'PH_FFMPEG_PATH',
  ffprobe: 'PH_FFPROBE_PATH',
}
const STDERR_TAIL = 6000
const DEFAULT_TIMEOUT_MS = 900000
const FADE_COLORS = new Set(['black', 'white'])

const toolCache = new Map()

/* -------------------------------------------------------------------------- */
/* Tool discovery                                                             */
/* -------------------------------------------------------------------------- */

function locateBinary(tool) {
  const override = String(process.env[TOOL_ENV[tool]] ?? '').trim()
  if (override) return { path: resolve(override), error: '' }
  try {
    const mod = requireFromHere(TOOL_PACKAGES[tool])
    const path = typeof mod === 'string' ? mod : mod?.path
    if (!path) return { path: '', error: `${TOOL_PACKAGES[tool]} 未提供可执行文件路径` }
    return { path: String(path), error: '' }
  } catch (err) {
    return { path: '', error: `无法加载 ${TOOL_PACKAGES[tool]}：${err?.message || err}` }
  }
}

function inspectBinary(file) {
  try {
    const result = spawnSync(file, ['-version'], { encoding: 'utf8', timeout: 15000, windowsHide: true, shell: false })
    if (result.error) return { ok: false, error: result.error.message }
    if (result.status !== 0) {
      const tail = String(result.stderr || '').trim().split(/\r?\n/).pop() || ''
      return { ok: false, error: `退出码 ${result.status}${tail ? `：${tail}` : ''}` }
    }
    const first = String(result.stdout || '').trim().split(/\r?\n/)[0] || ''
    return { ok: true, version: first }
  } catch (err) {
    return { ok: false, error: err?.message || String(err) }
  }
}

/**
 * Resolve the bundled FFmpeg / FFprobe binaries and verify they can run.
 * Never throws: unavailable tools are reported through `available:false` and
 * `error`. Results are cached per resolved path pair.
 */
export function resolveMediaTools() {
  const ffmpegLoc = locateBinary('ffmpeg')
  const ffprobeLoc = locateBinary('ffprobe')
  const key = `${ffmpegLoc.path}|${ffprobeLoc.path}`
  const cached = toolCache.get(key)
  if (cached) return { ...cached }

  const problems = []
  let version = ''
  if (!ffmpegLoc.path) problems.push(`ffmpeg：${ffmpegLoc.error || '未找到可执行文件'}`)
  else if (!existingFile(ffmpegLoc.path)) problems.push(`ffmpeg 可执行文件不存在：${ffmpegLoc.path}`)
  else {
    const checked = inspectBinary(ffmpegLoc.path)
    if (!checked.ok) problems.push(`ffmpeg 无法运行：${checked.error}`)
    else version = checked.version
  }

  if (!ffprobeLoc.path) problems.push(`ffprobe：${ffprobeLoc.error || '未找到可执行文件'}`)
  else if (!existingFile(ffprobeLoc.path)) problems.push(`ffprobe 可执行文件不存在：${ffprobeLoc.path}`)
  else {
    const checked = inspectBinary(ffprobeLoc.path)
    if (!checked.ok) problems.push(`ffprobe 无法运行：${checked.error}`)
  }

  const result = {
    available: problems.length === 0,
    ffmpeg: ffmpegLoc.path,
    ffprobe: ffprobeLoc.path,
    version,
    error: problems.join('；'),
  }
  toolCache.set(key, result)
  return { ...result }
}

/* -------------------------------------------------------------------------- */
/* Small helpers                                                              */
/* -------------------------------------------------------------------------- */

function cancelledError() {
  return new ImageError('CANCELLED', '媒体处理已取消', 499)
}

function throwIfAborted(signal) {
  if (signal?.aborted) throw cancelledError()
}

/** Format a number for FFmpeg filter/option strings without exponent notation. */
function fmtNum(value, digits = 3) {
  const n = Number(value)
  if (!Number.isFinite(n)) return '0'
  const fixed = Number(n.toFixed(digits))
  return String(Object.is(fixed, -0) ? 0 : fixed)
}

function summarizeStderr(stderr) {
  const lines = String(stderr || '')
    .replace(/\r/g, '')
    .split('\n')
    .map(line => line.trim())
    .filter(line => line && !/^frame=.*\bfps=/.test(line))
  const joined = lines.slice(-5).join(' | ')
  return joined.length > 800 ? joined.slice(joined.length - 800) : joined
}

function createWorkDirs(tempDir, prefix) {
  let base
  let ownBase = false
  if (tempDir) {
    base = resolve(String(tempDir))
    mkdirSync(base, { recursive: true })
  } else {
    base = mkdtempSync(join(tmpdir(), 'ph-dsh-media-'))
    ownBase = true
  }
  const workDir = mkdtempSync(join(base, prefix))
  return { base, workDir, ownBase }
}

function removeWorkDir(workDir, base, ownBase) {
  try {
    rmSync(workDir, { recursive: true, force: true })
  } catch {
    // best effort cleanup
  }
  if (ownBase) {
    try {
      rmSync(base, { recursive: true, force: true })
    } catch {
      // best effort cleanup
    }
  }
}

/* -------------------------------------------------------------------------- */
/* Binary runner                                                              */
/* -------------------------------------------------------------------------- */

/**
 * Run FFmpeg / FFprobe without a shell (argv array only).
 * Resolves with stdout on exit code 0. Abort kills the child and rejects with
 * ImageError('CANCELLED', ..., 499); timeout kills the child and rejects with
 * ImageError('MEDIA_RENDER_FAILED', ...). Non-zero exits reject with
 * MEDIA_RENDER_FAILED (ffmpeg) or MEDIA_PROBE_FAILED (ffprobe) carrying a
 * concise message and `err.stderr` (last ~6000 chars of stderr).
 */
export function runFfmpeg(args, { signal, cwd, timeoutMs = DEFAULT_TIMEOUT_MS, tool = 'ffmpeg', binary = false } = {}) {
  const isProbe = tool === 'ffprobe'
  const label = isProbe ? 'ffprobe' : 'ffmpeg'
  const failureCode = isProbe ? 'MEDIA_PROBE_FAILED' : 'MEDIA_RENDER_FAILED'

  return new Promise((resolvePromise, rejectPromise) => {
    if (!Array.isArray(args) || args.some(arg => typeof arg !== 'string')) {
      rejectPromise(new ImageError(failureCode, `${label} 参数必须是字符串数组`))
      return
    }
    if (signal?.aborted) {
      rejectPromise(cancelledError())
      return
    }
    const tools = resolveMediaTools()
    const binary = isProbe ? tools.ffprobe : tools.ffmpeg
    if (!tools.available || !binary) {
      rejectPromise(new ImageError(failureCode, `${label} 不可用：${tools.error || '未找到可执行文件'}`))
      return
    }

    const timeout = Number.isFinite(Number(timeoutMs)) && Number(timeoutMs) > 0 ? Number(timeoutMs) : DEFAULT_TIMEOUT_MS
    let child
    try {
      child = spawn(binary, args, {
        cwd: cwd ? resolve(String(cwd)) : undefined,
        stdio: ['ignore', 'pipe', 'pipe'],
        windowsHide: true,
        shell: false,
      })
    } catch (err) {
      rejectPromise(new ImageError(failureCode, `${label} 启动失败：${err?.message || err}`))
      return
    }

    let settled = false
    let killedBy = ''
    let stdout = binary ? [] : ''
    let stderr = ''
    let timer = null

    const cleanup = () => {
      if (timer) clearTimeout(timer)
      timer = null
      if (signal) signal.removeEventListener('abort', onAbort)
    }
    const settle = (error, value) => {
      if (settled) return
      settled = true
      cleanup()
      if (error) rejectPromise(error)
      else resolvePromise(value)
    }
    const killChild = () => {
      try {
        child.kill('SIGKILL')
      } catch {
        // already gone
      }
    }
    const onAbort = () => {
      if (settled) return
      killedBy = 'abort'
      killChild()
    }

    if (signal) signal.addEventListener('abort', onAbort, { once: true })
    timer = setTimeout(() => {
      if (settled) return
      killedBy = 'timeout'
      killChild()
    }, timeout)
    timer.unref?.()

    if (!binary) child.stdout?.setEncoding('utf8')
    child.stderr?.setEncoding('utf8')
    child.stdout?.on('data', chunk => {
      if (binary) stdout.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk))
      else stdout += chunk
    })
    child.stderr?.on('data', chunk => {
      stderr = (stderr + chunk).slice(-STDERR_TAIL)
    })
    child.on('error', err => {
      settle(new ImageError(failureCode, `${label} 启动失败：${err?.message || err}`))
    })
    child.on('close', (code, exitSignal) => {
      if (settled) return
      if (killedBy === 'abort') {
        settle(cancelledError())
        return
      }
      if (killedBy === 'timeout') {
        settle(new ImageError('MEDIA_RENDER_FAILED', `媒体处理超时（超过 ${timeout} ms），已终止 ${label}`))
        return
      }
      if (code === 0) {
        settle(null, binary ? Buffer.concat(stdout) : stdout)
        return
      }
      const detail = summarizeStderr(stderr)
      const reason = code != null ? `退出码 ${code}` : exitSignal ? `信号 ${exitSignal}` : '异常退出'
      const error = new ImageError(failureCode, `${label} 执行失败（${reason}）${detail ? `：${detail}` : ''}`)
      error.stderr = stderr
      if (code != null) error.exitCode = code
      settle(error)
    })
  })
}

/* -------------------------------------------------------------------------- */
/* Probe                                                                      */
/* -------------------------------------------------------------------------- */

function parseDuration(value) {
  if (value == null || value === 'N/A') return undefined
  const n = Number(value)
  if (!Number.isFinite(n) || n < 0) return undefined
  return n
}

function parseFps(value) {
  const raw = String(value ?? '').trim()
  if (!raw || raw === '0/0') return 0
  let fps
  if (raw.includes('/')) {
    const [num, den] = raw.split('/')
    const n = Number(num)
    const d = Number(den)
    if (!Number.isFinite(n) || !Number.isFinite(d) || d === 0) return 0
    fps = n / d
  } else {
    fps = Number(raw)
  }
  if (!Number.isFinite(fps) || fps <= 0) return 0
  return Math.round(fps * 1000) / 1000
}

function toInt(value) {
  const n = Number(value)
  return Number.isFinite(n) && n > 0 ? Math.round(n) : 0
}

/**
 * Read media metadata with ffprobe. Works for audio-only files too
 * (width/height/fps are 0 and hasVideo is false). Throws
 * ImageError('MEDIA_PROBE_FAILED', ...) for missing / corrupt / stream-less files.
 */
export async function probeMedia(filePath, { signal } = {}) {
  if (!filePath || typeof filePath !== 'string') {
    throw new ImageError('MEDIA_PROBE_FAILED', '缺少要探测的媒体文件路径')
  }
  const file = resolve(filePath)
  if (!existingFile(file)) {
    throw new ImageError('MEDIA_PROBE_FAILED', `媒体文件不存在：${filePath}`)
  }
  const stdout = await runFfmpeg(
    ['-v', 'error', '-print_format', 'json', '-show_format', '-show_streams', file],
    { signal, tool: 'ffprobe' },
  )
  let data
  try {
    data = JSON.parse(stdout)
  } catch {
    throw new ImageError('MEDIA_PROBE_FAILED', '无法解析 ffprobe 输出')
  }
  const streams = Array.isArray(data?.streams) ? data.streams : []
  if (streams.length === 0) {
    throw new ImageError('MEDIA_PROBE_FAILED', `文件里没有可用的音视频流：${filePath}`)
  }
  // Attached cover art (mp3/m4a with album art) is a video stream by codec but not a real video track.
  const videoStream = streams.find(s => s?.codec_type === 'video' && !(s.disposition && s.disposition.attached_pic))
  const audioStream = streams.find(s => s?.codec_type === 'audio')
  if (!videoStream && !audioStream) {
    throw new ImageError('MEDIA_PROBE_FAILED', `文件里没有可用的音视频流：${filePath}`)
  }
  const format = data.format || {}
  const duration = parseDuration(format.duration)
    ?? parseDuration(videoStream?.duration)
    ?? parseDuration(audioStream?.duration)
    ?? 0

  return {
    duration: Math.round(duration * 1000) / 1000,
    width: videoStream ? toInt(videoStream.width) : 0,
    height: videoStream ? toInt(videoStream.height) : 0,
    fps: videoStream ? parseFps(videoStream.avg_frame_rate || videoStream.r_frame_rate) : 0,
    videoCodec: videoStream?.codec_name || '',
    audioCodec: audioStream?.codec_name || '',
    hasVideo: Boolean(videoStream),
    hasAudio: Boolean(audioStream),
    format: format.format_name || '',
  }
}

/* -------------------------------------------------------------------------- */
/* Motion check                                                               */
/* -------------------------------------------------------------------------- */

const MOTION_SAMPLE_FPS = 4
const MOTION_SAMPLE_SIZE = 96
const STATIC_FRAME_DIFF_THRESHOLD = 0.0015
const STATIC_STILL_RATIO = 0.8

/**
 * Decode a downscaled grayscale sample of the video and measure how much the
 * picture changes between consecutive samples. A video that is really just a
 * still image (plus an audio track) has a near-zero mean frame difference.
 * Slow pans/zooms and real character animation stay well above the threshold
 * (measured: still image ~0.0000, subtle Ken Burns zoom ~0.012, animation ~0.09).
 */
export async function analyzeVideoMotion(filePath, { signal } = {}) {
  if (!filePath || typeof filePath !== 'string') {
    throw new ImageError('MEDIA_PROBE_FAILED', '缺少要分析运动的视频路径')
  }
  const file = resolve(filePath)
  if (!existingFile(file)) {
    throw new ImageError('MEDIA_PROBE_FAILED', `视频文件不存在：${filePath}`)
  }
  const frameBytes = MOTION_SAMPLE_SIZE * MOTION_SAMPLE_SIZE
  const raw = await runFfmpeg(
    [
      '-v', 'error', '-i', file, '-an',
      '-vf', `fps=${MOTION_SAMPLE_FPS},scale=${MOTION_SAMPLE_SIZE}:${MOTION_SAMPLE_SIZE},format=gray`,
      '-f', 'rawvideo', '-pix_fmt', 'gray', 'pipe:1',
    ],
    { signal, binary: true },
  )
  const frames = Math.floor(raw.length / frameBytes)
  if (frames < 2) {
    return {
      sampledFrames: frames,
      meanDiff: 0,
      maxDiff: 0,
      stillRatio: 1,
      motionScore: 0,
      static: false,
      reason: 'too-short',
    }
  }
  const pairs = frames - 1
  let total = 0
  let max = 0
  let stillPairs = 0
  for (let i = 1; i < frames; i++) {
    const prev = (i - 1) * frameBytes
    const cur = i * frameBytes
    let sum = 0
    for (let p = 0; p < frameBytes; p++) {
      sum += Math.abs(raw[cur + p] - raw[prev + p])
    }
    const diff = sum / frameBytes / 255
    total += diff
    if (diff > max) max = diff
    if (diff < STATIC_FRAME_DIFF_THRESHOLD) stillPairs++
  }
  const meanDiff = total / pairs
  const stillRatio = stillPairs / pairs
  const isStatic = meanDiff < STATIC_FRAME_DIFF_THRESHOLD && stillRatio >= STATIC_STILL_RATIO
  return {
    sampledFrames: frames,
    meanDiff: Math.round(meanDiff * 100000) / 100000,
    maxDiff: Math.round(max * 100000) / 100000,
    stillRatio: Math.round(stillRatio * 1000) / 1000,
    motionScore: Math.round(meanDiff * 10000) / 10000,
    static: isStatic,
    reason: isStatic ? 'static-image-with-audio' : '',
  }
}

/* -------------------------------------------------------------------------- */
/* SRT                                                                        */
/* -------------------------------------------------------------------------- */

function srtTimestamp(ms) {
  const total = Math.max(0, Math.round(ms))
  const hours = Math.floor(total / 3600000)
  const minutes = Math.floor((total % 3600000) / 60000)
  const seconds = Math.floor((total % 60000) / 1000)
  const millis = total % 1000
  return `${String(hours).padStart(2, '0')}:${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')},${String(millis).padStart(3, '0')}`
}

function cueMs(value) {
  const n = Number(value)
  if (!Number.isFinite(n) || n <= 0) return 0
  return Math.round(n * 1000)
}

/**
 * Build an SRT document from `[{ start, end, text }]` (seconds).
 * Timings are clamped to >= 0, rounded to milliseconds, ordered
 * (end never precedes start), empty cues are skipped, and blank lines inside
 * a cue are collapsed so they cannot break SRT block structure.
 */
export function formatSrt(cues) {
  if (!Array.isArray(cues)) {
    throw new ImageError('MEDIA_RENDER_FAILED', 'subtitle cues 必须是数组')
  }
  const blocks = []
  for (const cue of cues) {
    if (!cue || typeof cue !== 'object') continue
    const text = String(cue.text ?? '')
      .replace(/^\uFEFF/, '')
      .replace(/\r\n?/g, '\n')
      .split('\n')
      .map(line => line.trim())
      .filter(Boolean)
      .join('\n')
    if (!text) continue
    const startMs = cueMs(cue.start)
    let endMs = cueMs(cue.end)
    if (endMs < startMs) endMs = startMs
    if (endMs === startMs) endMs = startMs + 1
    blocks.push(`${blocks.length + 1}\n${srtTimestamp(startMs)} --> ${srtTimestamp(endMs)}\n${text}\n`)
  }
  return blocks.join('\n')
}

/* -------------------------------------------------------------------------- */
/* renderSequence                                                             */
/* -------------------------------------------------------------------------- */

function toEvenDimension(value, name) {
  const n = Number(value)
  if (!Number.isFinite(n) || n < 2) {
    throw new ImageError('MEDIA_RENDER_FAILED', `${name} 必须是 >= 2 的数字`)
  }
  const even = Math.round(n / 2) * 2
  if (even > 8192) throw new ImageError('MEDIA_RENDER_FAILED', `${name} 过大（最大 8192）`)
  return even
}

function normalizeFps(value) {
  const n = Number(value)
  if (!Number.isFinite(n) || n < 1 || n > 120) {
    throw new ImageError('MEDIA_RENDER_FAILED', 'fps 必须在 1 到 120 之间')
  }
  return Number(n.toFixed(3))
}

function normalizeCrf(value) {
  const n = Number(value)
  if (!Number.isFinite(n)) return 20
  return Math.min(51, Math.max(0, Math.round(n)))
}

function normalizeSpeed(value) {
  const n = Number(value ?? 1)
  if (!Number.isFinite(n) || n <= 0) return 1
  return Math.min(4, Math.max(0.25, n))
}

function normalizeTransition(transition) {
  const raw = transition == null ? {} : transition
  if (typeof raw !== 'object' || Array.isArray(raw)) {
    throw new ImageError('MEDIA_RENDER_FAILED', 'transition 必须是 { type, duration, color } 对象')
  }
  const type = String(raw.type ?? 'none').toLowerCase()
  if (type === 'none') return { type: 'none', duration: 0, color: 'black' }
  const durationRaw = Number(raw.duration ?? 0.5)
  const duration = Number.isFinite(durationRaw) && durationRaw > 0 ? durationRaw : 0.5
  if (['dissolve', 'xfade', 'crossfade', 'cross-dissolve'].includes(type)) {
    return { type: 'dissolve', duration, color: 'black' }
  }
  if (type !== 'fade') {
    throw new ImageError(
      'MEDIA_RENDER_FAILED',
      `不支持的转场类型：${raw.type}（支持 none 硬切、fade 经纯色淡入淡出、dissolve 交叉溶解叠化）`,
    )
  }
  const color = String(raw.color ?? 'black').toLowerCase()
  if (!FADE_COLORS.has(color)) {
    throw new ImageError('MEDIA_RENDER_FAILED', `不支持的淡入淡出颜色：${raw.color}（仅支持 black / white）`)
  }
  return {
    type: 'fade',
    duration,
    color,
  }
}

/** atempo accepts 0.5..2.0 per stage in FFmpeg 4.x, so chain stages for 0.25..4. */
function atempoChain(speed) {
  if (Math.abs(speed - 1) < 1e-9) return []
  const filters = []
  let remaining = speed
  while (remaining > 2) {
    filters.push('atempo=2')
    remaining /= 2
  }
  while (remaining < 0.5) {
    filters.push('atempo=0.5')
    remaining /= 0.5
  }
  filters.push(`atempo=${fmtNum(remaining, 6)}`)
  return filters
}

/**
 * Render an ordered list of clips into one MP4.
 *
 * Each clip `{ path, start?, duration?, speed? }`:
 * - `start`: seconds trimmed from the beginning of the source.
 * - `duration`: how many seconds of the SOURCE segment to keep (source timeline,
 *   measured from `start`, before `speed`). Omit to use up to the end of the source.
 * - `speed`: playback speed 0.25..4 (clamped). Resulting clip output duration is
 *   `keptSourceSeconds / speed`, quantized to the nearest frame.
 *
 * Every clip is letterboxed (contain + pad, no cropping) to width×height,
 * resampled to constant `fps`, converted to yuv420p h264/aac with source
 * audio (or silent stereo audio when the source has none).
 *
 * Transition: 'none' (hard cut), 'fade' (fade through a solid color: fade-in
 * from `color` on every clip except the first, fade-out to `color` on every
 * clip except the last; each fade is capped at half that clip's duration), and
 * 'dissolve' (true cross-dissolve: adjacent clips overlap for the transition
 * duration with alpha cross-fade on video and acrossfade on audio; capped at
 * half of either adjacent clip's duration). `transitions` allows a per-boundary
 * override array. A single clip never gets transitions.
 *
 * Returns `{ output, duration, width, height, clipDurations }` where duration
 * and width/height come from probing the final file, and clipDurations are the
 * probed durations of the normalized per-clip files.
 */
export async function renderSequence({
  clips,
  output,
  width = 1280,
  height = 720,
  fps = 30,
  transition = { type: 'none', duration: 0.5, color: 'black' },
  transitions = null,
  tempDir,
  signal,
  crf = 20,
} = {}) {
  if (!Array.isArray(clips) || clips.length === 0) {
    throw new ImageError('MEDIA_RENDER_FAILED', 'renderSequence 至少需要一个片段')
  }
  if (!output || typeof output !== 'string') {
    throw new ImageError('MEDIA_RENDER_FAILED', 'renderSequence 缺少输出路径')
  }
  const outPath = resolve(output)
  const W = toEvenDimension(width, 'width')
  const H = toEvenDimension(height, 'height')
  const FPS = normalizeFps(fps)
  const CRF = normalizeCrf(crf)
  const t = normalizeTransition(transition)
  let boundaryTransitions = null
  if (transitions !== null && transitions !== undefined) {
    if (!Array.isArray(transitions)) {
      throw new ImageError('MEDIA_RENDER_FAILED', 'transitions 必须是逐转场数组')
    }
    if (transitions.length !== clips.length - 1) {
      throw new ImageError('MEDIA_RENDER_FAILED', `transitions 长度必须等于片段数-1（期望 ${clips.length - 1}，收到 ${transitions.length}）`)
    }
    boundaryTransitions = transitions.map(item => normalizeTransition(item))
  }
  throwIfAborted(signal)

  const { base, workDir, ownBase } = createWorkDirs(tempDir, 'seq-')
  const clipPaths = []
  const clipDurations = []
  try {
    mkdirSync(dirname(outPath), { recursive: true })

    for (let i = 0; i < clips.length; i++) {
      throwIfAborted(signal)
      const clip = clips[i] || {}
      const src = resolve(String(clip.path || ''))
      if (!clip.path || !existingFile(src)) {
        throw new ImageError('MEDIA_RENDER_FAILED', `第 ${i + 1} 个片段文件不存在：${clip.path ?? ''}`)
      }
      const info = await probeMedia(src, { signal })
      if (!info.hasVideo) {
        throw new ImageError('MEDIA_RENDER_FAILED', `第 ${i + 1} 个片段没有视频流：${clip.path}`)
      }
      if (!(info.duration > 0.01)) {
        throw new ImageError('MEDIA_RENDER_FAILED', `第 ${i + 1} 个片段时长无效：${clip.path}`)
      }
      const requestedStart = Number(clip.start)
      const ss = Number.isFinite(requestedStart) && requestedStart > 0 ? requestedStart : 0
      if (ss >= info.duration - 0.01) {
        throw new ImageError(
          'MEDIA_RENDER_FAILED',
          `第 ${i + 1} 个片段的起始时间（${fmtNum(ss)}s）超出素材时长（${fmtNum(info.duration)}s）`,
        )
      }
      const available = info.duration - ss
      const requestedDuration = Number(clip.duration)
      const segDur = Number.isFinite(requestedDuration) && requestedDuration > 0
        ? Math.min(requestedDuration, available)
        : available
      if (!(segDur > 0.001)) {
        throw new ImageError('MEDIA_RENDER_FAILED', `第 ${i + 1} 个片段裁剪后的时长无效`)
      }
      const speed = normalizeSpeed(clip.speed)
      const frames = Math.max(1, Math.round((segDur / speed) * FPS))
      const clipDur = frames / FPS

      let fadeIn = 0
      let fadeOut = 0
      let fadeInColor = t.color
      let fadeOutColor = t.color
      const incoming = boundaryTransitions
        ? (i > 0 ? boundaryTransitions[i - 1] : null)
        : (t.type === 'fade' && clips.length > 1 && i > 0 ? t : null)
      const outgoing = boundaryTransitions
        ? (i < clips.length - 1 ? boundaryTransitions[i] : null)
        : (t.type === 'fade' && clips.length > 1 && i < clips.length - 1 ? t : null)
      if (incoming?.type === 'fade') {
        const fadeDur = Math.min(incoming.duration, clipDur / 2)
        if (fadeDur > 0.01) {
          fadeIn = fadeDur
          fadeInColor = incoming.color
        }
      }
      if (outgoing?.type === 'fade') {
        const fadeDur = Math.min(outgoing.duration, clipDur / 2)
        if (fadeDur > 0.01) {
          fadeOut = fadeDur
          fadeOutColor = outgoing.color
        }
      }

      const vf = [
        `scale=${W}:${H}:force_original_aspect_ratio=decrease`,
        `pad=${W}:${H}:(ow-iw)/2:(oh-ih)/2:color=black`,
        'setsar=1',
        'format=yuv420p',
        Math.abs(speed - 1) > 1e-9 ? `setpts=(PTS-STARTPTS)/${fmtNum(speed, 6)}` : 'setpts=PTS-STARTPTS',
        `fps=${fmtNum(FPS, 6)}`,
        'tpad=stop_mode=clone:stop_duration=1',
        `trim=duration=${fmtNum(clipDur, 6)}`,
      ]
      if (fadeIn > 0) vf.push(`fade=t=in:st=0:d=${fmtNum(fadeIn, 6)}:color=${fadeInColor}`)
      if (fadeOut > 0) vf.push(`fade=t=out:st=${fmtNum(clipDur - fadeOut, 6)}:d=${fmtNum(fadeOut, 6)}:color=${fadeOutColor}`)

      let audioSource
      const af = []
      const clipVolume = clip.muted === true ? 0 : clampNumber(clip.volume, 0, 4, 1)
      if (info.hasAudio) {
        audioSource = '[0:a:0]'
        af.push('aresample=44100', 'aformat=sample_fmts=fltp:sample_rates=44100:channel_layouts=stereo')
        af.push(...atempoChain(speed))
        if (Math.abs(clipVolume - 1) > 1e-9) af.push(`volume=${fmtNum(clipVolume, 4)}`)
        af.push('apad', `atrim=0:${fmtNum(clipDur, 6)}`, 'asetpts=N/SR/TB')
      } else {
        audioSource = ''
        af.push(
          'anullsrc=channel_layout=stereo:sample_rate=44100',
          `atrim=0:${fmtNum(clipDur, 6)}`,
          'asetpts=N/SR/TB',
        )
      }
      if (fadeIn > 0) af.push(`afade=t=in:st=0:d=${fmtNum(fadeIn, 6)}`)
      if (fadeOut > 0) af.push(`afade=t=out:st=${fmtNum(clipDur - fadeOut, 6)}:d=${fmtNum(fadeOut, 6)}`)

      const graph = `[0:v:0]${vf.join(',')}[v];${audioSource}${af.join(',')}[a]`

      const clipPath = join(workDir, `clip-${String(i).padStart(2, '0')}.mp4`)
      const args = ['-hide_banner', '-loglevel', 'error', '-y']
      if (ss > 0) args.push('-ss', fmtNum(ss, 6))
      args.push('-t', fmtNum(segDur, 6), '-i', src)
      args.push(
        '-filter_complex', graph,
        '-map', '[v]',
        '-map', '[a]',
        '-c:v', 'libx264',
        '-preset', 'veryfast',
        '-crf', String(CRF),
        '-pix_fmt', 'yuv420p',
        '-c:a', 'aac',
        '-b:a', '128k',
        '-ar', '44100',
        '-ac', '2',
        '-t', fmtNum(clipDur, 6),
        '-movflags', '+faststart',
        clipPath,
      )
      await runFfmpeg(args, { signal })
      if (!existingFile(clipPath)) {
        throw new ImageError('MEDIA_RENDER_FAILED', `第 ${i + 1} 个片段没有生成输出文件`)
      }
      const normalized = await probeMedia(clipPath, { signal })
      clipPaths.push(clipPath)
      clipDurations.push(normalized.duration)
    }

    throwIfAborted(signal)
    if (clipPaths.length === 1) {
      copyFileSync(clipPaths[0], outPath)
    } else if (computeDissolveOverlaps().some(value => value > 0)) {
      await renderWithDissolve()
    } else {
      const listName = 'concat.txt'
      // The `duration` directive makes the concat demuxer advance the timeline by
      // the probed clip duration; without it the offset is taken from the AAC
      // packet tail (~23ms extra), which slows the concatenated video and shifts
      // every cut after the first clip.
      const entries = clipPaths
        .map((p, index) => `file '${basename(p).replace(/'/g, "'\\''")}'\nduration ${fmtNum(clipDurations[index], 6)}`)
        .join('\n')
      writeFileSync(join(workDir, listName), `${entries}\n`, 'utf8')
      await runFfmpeg(
        [
          '-hide_banner', '-loglevel', 'error', '-y',
          '-f', 'concat', '-safe', '0', '-i', listName,
          '-c', 'copy',
          '-movflags', '+faststart',
          outPath,
        ],
        { signal, cwd: workDir },
      )
    }
    if (!existingFile(outPath)) {
      throw new ImageError('MEDIA_RENDER_FAILED', '视频拼接后没有生成输出文件')
    }
    const finalInfo = await probeMedia(outPath, { signal })
    return {
      output: outPath,
      duration: finalInfo.duration,
      width: finalInfo.width,
      height: finalInfo.height,
      clipDurations,
    }
  } finally {
    removeWorkDir(workDir, base, ownBase)
  }

  function boundaryAt(index) {
    if (boundaryTransitions) return boundaryTransitions[index] || null
    return clips.length > 1 ? t : null
  }

  function computeDissolveOverlaps() {
    const overlaps = []
    for (let index = 0; index < clipPaths.length - 1; index++) {
      const boundary = boundaryAt(index)
      if (boundary?.type === 'dissolve') {
        const duration = Math.min(boundary.duration, clipDurations[index] / 2, clipDurations[index + 1] / 2)
        overlaps.push(duration > 0.01 ? duration : 0)
      } else {
        overlaps.push(0)
      }
    }
    return overlaps
  }

  async function renderWithDissolve() {
    const overlaps = computeDissolveOverlaps()
    const starts = [0]
    for (let index = 1; index < clipPaths.length; index++) {
      starts[index] = starts[index - 1] + clipDurations[index - 1] - overlaps[index - 1]
    }
    const total = starts[clipPaths.length - 1] + clipDurations[clipPaths.length - 1]
    const last = clipPaths.length - 1
    const filters = []
    filters.push(`color=c=black:s=${W}x${H}:r=${fmtNum(FPS, 6)}:d=${fmtNum(total, 6)}[base]`)
    filters.push('[0:v]format=yuva420p,setpts=PTS-STARTPTS+0/TB[v0]')
    filters.push("[base][v0]overlay=x=0:y=0:eof_action=pass:shortest=0[v0out]")
    for (let index = 1; index < clipPaths.length; index++) {
      const incoming = overlaps[index - 1]
      const chain = ['format=yuva420p']
      if (incoming > 0) chain.push(`fade=t=in:st=0:d=${fmtNum(incoming, 6)}:alpha=1`)
      chain.push(`setpts=PTS-STARTPTS+${fmtNum(starts[index], 6)}/TB`)
      filters.push(`[${index}:v]${chain.join(',')}[v${index}]`)
      filters.push(`[v${index - 1}out][v${index}]overlay=x=0:y=0:eof_action=pass:shortest=0:enable='gte(t,${fmtNum(starts[index], 6)})'[v${index}out]`)
    }
    filters.push(`[v${last}out]format=yuv420p[vout]`)
    const audioFilters = ['[0:a]aformat=sample_fmts=fltp:sample_rates=44100:channel_layouts=stereo[a0]']
    for (let index = 1; index < clipPaths.length; index++) {
      if (overlaps[index - 1] > 0) {
        audioFilters.push(`[a${index - 1}][${index}:a]acrossfade=d=${fmtNum(overlaps[index - 1], 6)}:c1=tri:c2=tri[a${index}]`)
      } else {
        audioFilters.push(`[a${index - 1}][${index}:a]concat=n=2:v=0:a=1[a${index}]`)
      }
    }
    audioFilters.push(`[a${last}]anull[aout]`)
    const inputs = []
    for (const clipPath of clipPaths) inputs.push('-i', clipPath)
    const videoTemp = join(workDir, 'dissolve-video.mp4')
    const audioTemp = join(workDir, 'dissolve-audio.m4a')
    // The bundled FFmpeg 4.1 build crashes (0xC0000005) when overlay/alpha
    // dissolves and acrossfade audio are composed in one filter_complex graph,
    // so render video and audio graphs separately and mux them afterwards.
    await runFfmpeg([
      '-hide_banner', '-loglevel', 'error', '-y',
      ...inputs,
      '-filter_complex', filters.join(';'),
      '-map', '[vout]',
      '-an',
      '-c:v', 'libx264',
      '-preset', 'veryfast',
      '-crf', String(CRF),
      '-pix_fmt', 'yuv420p',
      '-t', fmtNum(total, 6),
      videoTemp,
    ], { signal })
    await runFfmpeg([
      '-hide_banner', '-loglevel', 'error', '-y',
      ...inputs,
      '-filter_complex', audioFilters.join(';'),
      '-map', '[aout]',
      '-vn',
      '-c:a', 'aac',
      '-b:a', '128k',
      '-ar', '44100',
      '-ac', '2',
      '-t', fmtNum(total, 6),
      audioTemp,
    ], { signal })
    await runFfmpeg([
      '-hide_banner', '-loglevel', 'error', '-y',
      '-i', videoTemp,
      '-i', audioTemp,
      '-map', '0:v:0',
      '-map', '1:a:0',
      '-c', 'copy',
      '-t', fmtNum(total, 6),
      '-movflags', '+faststart',
      outPath,
    ], { signal })
  }
}

/* -------------------------------------------------------------------------- */
/* mixAudio                                                                   */
/* -------------------------------------------------------------------------- */

function samePath(a, b) {
  if (process.platform === 'win32') return a.toLowerCase() === b.toLowerCase()
  return a === b
}

function clampNumber(value, min, max, fallback) {
  const n = Number(value)
  if (!Number.isFinite(n)) return fallback
  return Math.min(max, Math.max(min, n))
}

const MP4_FAMILY = new Set(['mp4', 'mov', 'm4a', '3gp', '3g2', 'mj2', 'm4v'])

/**
 * Mix external audio tracks into a video's audio.
 *
 * `tracks` entries: `{ path, start?, volume?, loop?, duration?, fadeIn?, fadeOut? }`
 * - `start`: delay in seconds before the track starts on the video timeline.
 * - `volume`: 0..4 (default 1), clamped.
 * - `loop`: loop the track until the video ends (or `duration` is consumed).
 * - `duration`: max seconds of track content to play (after looping, excluding delay).
 * - `fadeIn` / `fadeOut`: seconds.
 *
 * The video's own audio (if any) is kept and mixed with the tracks. Mixing is
 * additive at unity gain: the bundled FFmpeg 4.x amix has no `normalize=0`
 * option and scales by 1/N, so we use `dropout_transition=100000` (never
 * renormalize when an input ends) followed by `volume=N` to cancel the 1/N.
 * Final audio is padded/capped to the video duration. Video is stream-copied
 * (`-c:v copy`) when it is h264 in an MP4-family container, otherwise encoded
 * to h264. With no tracks the file is copied as-is (same-path safe).
 * Returns `{ output }`.
 */
export async function mixAudio({ video, output, tracks, tempDir, signal } = {}) {
  const videoPath = resolve(String(video || ''))
  if (!video || !existingFile(videoPath)) {
    throw new ImageError('MEDIA_RENDER_FAILED', `视频文件不存在：${video ?? ''}`)
  }
  if (!output || typeof output !== 'string') {
    throw new ImageError('MEDIA_RENDER_FAILED', 'mixAudio 缺少输出路径')
  }
  const outPath = resolve(output)
  const trackList = Array.isArray(tracks) ? tracks : []
  throwIfAborted(signal)

  if (trackList.length === 0) {
    mkdirSync(dirname(outPath), { recursive: true })
    if (!samePath(videoPath, outPath)) copyFileSync(videoPath, outPath)
    return { output: outPath }
  }

  const videoInfo = await probeMedia(videoPath, { signal })
  if (!videoInfo.hasVideo) {
    throw new ImageError('MEDIA_RENDER_FAILED', `视频文件没有视频流：${video}`)
  }
  const D = videoInfo.duration
  if (!(D > 0.01)) {
    throw new ImageError('MEDIA_RENDER_FAILED', `无法确定视频时长：${video}`)
  }

  // Validate + probe tracks, skip ones that would start at/after the video end.
  const entries = []
  for (let i = 0; i < trackList.length; i++) {
    throwIfAborted(signal)
    const track = trackList[i] || {}
    const trackPath = resolve(String(track.path || ''))
    if (!track.path || !existingFile(trackPath)) {
      throw new ImageError('MEDIA_RENDER_FAILED', `第 ${i + 1} 条音轨文件不存在：${track.path ?? ''}`)
    }
    const info = await probeMedia(trackPath, { signal })
    if (!info.hasAudio) {
      throw new ImageError('MEDIA_RENDER_FAILED', `第 ${i + 1} 条音轨没有音频流：${track.path}`)
    }
    const start = clampNumber(track.start, 0, D, 0)
    const avail = D - start
    if (!(avail > 0.005)) continue
    const volume = clampNumber(track.volume, 0, 4, 1)
    const maxDurRaw = Number(track.duration)
    const maxDur = Number.isFinite(maxDurRaw) && maxDurRaw > 0 ? maxDurRaw : null
    const loop = Boolean(track.loop)
    const trackDur = loop ? avail : (info.duration > 0 ? info.duration : avail)
    const contentLen = Math.min(trackDur, maxDur ?? Number.POSITIVE_INFINITY, avail)
    if (!(contentLen > 0.005)) continue
    const fadeIn = Math.max(0, Number.isFinite(Number(track.fadeIn)) ? Number(track.fadeIn) : 0)
    const fadeOut = Math.max(0, Number.isFinite(Number(track.fadeOut)) ? Number(track.fadeOut) : 0)
    entries.push({ path: trackPath, start, volume, loop, contentLen, fadeIn, fadeOut })
  }

  const parts = []
  const labels = []
  if (videoInfo.hasAudio) {
    parts.push(
      '[0:a:0]aresample=44100,aformat=sample_fmts=fltp:sample_rates=44100:channel_layouts=stereo,asetpts=PTS-STARTPTS[ba]',
    )
    labels.push('[ba]')
  }
  entries.forEach((entry, k) => {
    const inputIndex = k + 1
    const chain = [
      'aresample=44100',
      'aformat=sample_fmts=fltp:sample_rates=44100:channel_layouts=stereo',
      `volume=${fmtNum(entry.volume, 4)}`,
      `atrim=0:${fmtNum(entry.contentLen, 6)}`,
      'asetpts=N/SR/TB',
    ]
    const delayMs = Math.round(entry.start * 1000)
    if (delayMs > 0) chain.push(`adelay=${delayMs}|${delayMs}`)
    if (entry.fadeIn > 0) {
      chain.push(`afade=t=in:st=${fmtNum(entry.start, 6)}:d=${fmtNum(Math.min(entry.fadeIn, entry.contentLen), 6)}`)
    }
    if (entry.fadeOut > 0) {
      const dur = Math.min(entry.fadeOut, entry.contentLen)
      const st = entry.start + entry.contentLen - dur
      chain.push(`afade=t=out:st=${fmtNum(st, 6)}:d=${fmtNum(dur, 6)}`)
    }
    chain.push(`atrim=0:${fmtNum(D, 6)}`, 'asetpts=PTS-STARTPTS')
    parts.push(`[${inputIndex}:a:0]${chain.join(',')}[t${k}]`)
    labels.push(`[t${k}]`)
  })

  const n = labels.length
  const tail = `apad,atrim=0:${fmtNum(D, 6)},asetpts=N/SR/TB`
  if (n === 0) {
    parts.push(`anullsrc=channel_layout=stereo:sample_rate=44100,atrim=duration=${fmtNum(D, 6)},asetpts=N/SR/TB[aout]`)
  } else if (n === 1) {
    parts.push(`${labels[0]}${tail}[aout]`)
  } else {
    parts.push(
      `${labels.join('')}amix=inputs=${n}:duration=longest:dropout_transition=100000,volume=${n},${tail}[aout]`,
    )
  }

  const args = ['-hide_banner', '-loglevel', 'error', '-y', '-i', videoPath]
  for (const entry of entries) {
    if (entry.loop) args.push('-stream_loop', '-1')
    args.push('-i', entry.path)
  }

  const formatParts = new Set(String(videoInfo.format || '').split(',').map(s => s.trim().toLowerCase()))
  const canCopyVideo = videoInfo.videoCodec === 'h264' && [...formatParts].some(f => MP4_FAMILY.has(f))
  args.push('-filter_complex', parts.join(';'))
  args.push('-map', '0:v:0')
  if (canCopyVideo) {
    args.push('-c:v', 'copy')
  } else {
    args.push('-c:v', 'libx264', '-preset', 'veryfast', '-crf', '20', '-pix_fmt', 'yuv420p')
  }
  args.push(
    '-map', '[aout]',
    '-c:a', 'aac',
    '-b:a', '192k',
    '-ar', '44100',
    '-ac', '2',
    '-t', fmtNum(D, 6),
    '-movflags', '+faststart',
    outPath,
  )

  mkdirSync(dirname(outPath), { recursive: true })
  await runFfmpeg(args, { signal })
  if (!existingFile(outPath)) {
    throw new ImageError('MEDIA_RENDER_FAILED', '音频混合后没有生成输出文件')
  }
  return { output: outPath }
}

/* -------------------------------------------------------------------------- */
/* burnSubtitles                                                              */
/* -------------------------------------------------------------------------- */

const DEFAULT_SUBTITLE_STYLE = {
  FontName: 'Arial',
  FontSize: 20,
  PrimaryColour: '&H00FFFFFF',
  OutlineColour: '&H00000000',
  BackColour: '&H80000000',
  BorderStyle: 1,
  Outline: 2,
  Shadow: 0,
  Alignment: 2,
  MarginV: 30,
  MarginL: 20,
  MarginR: 20,
  Bold: 0,
  Italic: 0,
}

function pickStyleValue(style, keys) {
  if (!style || typeof style !== 'object') return undefined
  for (const key of keys) {
    if (style[key] !== undefined && style[key] !== null && style[key] !== '') return style[key]
  }
  return undefined
}

function sanitizeFontName(value, fallback) {
  const cleaned = String(value ?? '')
    .replace(/[^A-Za-z0-9 _-]/g, '')
    .trim()
    .slice(0, 64)
  return cleaned || fallback
}

function sanitizeAssColour(value, fallback) {
  const raw = String(value ?? '').trim()
  if (/^&H[0-9A-Fa-f]{6,8}&?$/.test(raw)) return raw.replace(/&$/, '').toUpperCase()
  const hex = /^#([0-9A-Fa-f]{6})$/.exec(raw)
  if (hex) {
    const h = hex[1].toUpperCase()
    // #RRGGBB -> ASS &HAABBGGRR (opaque)
    return `&H00${h.slice(4, 6)}${h.slice(2, 4)}${h.slice(0, 2)}`
  }
  return fallback
}

function sanitizeStyleNumber(value, fallback, min, max) {
  const n = Number(value)
  if (!Number.isFinite(n)) return fallback
  return Math.min(max, Math.max(min, Math.round(n * 100) / 100))
}

function buildForceStyle(style) {
  const d = DEFAULT_SUBTITLE_STYLE
  const values = {
    FontName: sanitizeFontName(pickStyleValue(style, ['FontName', 'fontName', 'font']), d.FontName),
    FontSize: sanitizeStyleNumber(pickStyleValue(style, ['FontSize', 'fontSize']), d.FontSize, 4, 200),
    PrimaryColour: sanitizeAssColour(pickStyleValue(style, ['PrimaryColour', 'primaryColour', 'color', 'textColor']), d.PrimaryColour),
    OutlineColour: sanitizeAssColour(pickStyleValue(style, ['OutlineColour', 'outlineColour', 'outlineColor']), d.OutlineColour),
    BackColour: sanitizeAssColour(pickStyleValue(style, ['BackColour', 'backColour', 'backColor']), d.BackColour),
    BorderStyle: sanitizeStyleNumber(pickStyleValue(style, ['BorderStyle', 'borderStyle']), d.BorderStyle, 1, 4),
    Outline: sanitizeStyleNumber(pickStyleValue(style, ['Outline', 'outline']), d.Outline, 0, 10),
    Shadow: sanitizeStyleNumber(pickStyleValue(style, ['Shadow', 'shadow']), d.Shadow, 0, 10),
    Alignment: sanitizeStyleNumber(pickStyleValue(style, ['Alignment', 'alignment']), d.Alignment, 1, 9),
    MarginV: sanitizeStyleNumber(pickStyleValue(style, ['MarginV', 'marginV']), d.MarginV, 0, 500),
    MarginL: sanitizeStyleNumber(pickStyleValue(style, ['MarginL', 'marginL']), d.MarginL, 0, 500),
    MarginR: sanitizeStyleNumber(pickStyleValue(style, ['MarginR', 'marginR']), d.MarginR, 0, 500),
    Bold: sanitizeStyleNumber(pickStyleValue(style, ['Bold', 'bold']), d.Bold, 0, 1),
    Italic: sanitizeStyleNumber(pickStyleValue(style, ['Italic', 'italic']), d.Italic, 0, 1),
  }
  return Object.entries(values).map(([k, v]) => `${k}=${v}`).join(',')
}

/**
 * Burn an SRT into the video with libass (white Arial text, black outline by default).
 * The SRT is written as `subs.srt` in an engine-owned temp directory and FFmpeg
 * runs with `cwd` set to that directory so the filter only ever sees a simple
 * relative filename (no Windows drive-letter / colon escaping problems).
 * Video is re-encoded h264 (crf 20); audio is copied when MP4-friendly, else AAC.
 * Returns `{ output }`.
 */
export async function burnSubtitles({ video, srtContent, output, tempDir, signal, style } = {}) {
  if (typeof srtContent !== 'string' || !srtContent.trim()) {
    throw new ImageError('MEDIA_RENDER_FAILED', '字幕内容不能为空')
  }
  const videoPath = resolve(String(video || ''))
  if (!video || !existingFile(videoPath)) {
    throw new ImageError('MEDIA_RENDER_FAILED', `视频文件不存在：${video ?? ''}`)
  }
  if (!output || typeof output !== 'string') {
    throw new ImageError('MEDIA_RENDER_FAILED', 'burnSubtitles 缺少输出路径')
  }
  const outPath = resolve(output)
  throwIfAborted(signal)

  const { base, workDir, ownBase } = createWorkDirs(tempDir, 'subs-')
  try {
    mkdirSync(dirname(outPath), { recursive: true })
    writeFileSync(join(workDir, 'subs.srt'), srtContent.replace(/^\uFEFF/, ''), 'utf8')
    const info = await probeMedia(videoPath, { signal })
    if (!info.hasVideo) {
      throw new ImageError('MEDIA_RENDER_FAILED', `视频文件没有视频流：${video}`)
    }
    const forceStyle = buildForceStyle(style)
    const vf = `subtitles=subs.srt:force_style='${forceStyle}'`
    const args = ['-hide_banner', '-loglevel', 'error', '-y', '-i', videoPath, '-vf', vf, '-map', '0:v:0']
    if (info.hasAudio) {
      args.push('-map', '0:a:0')
      if (info.audioCodec === 'aac' || info.audioCodec === 'mp3') {
        args.push('-c:a', 'copy')
      } else {
        args.push('-c:a', 'aac', '-b:a', '192k')
      }
    } else {
      args.push('-an')
    }
    args.push(
      '-c:v', 'libx264',
      '-preset', 'veryfast',
      '-crf', '20',
      '-pix_fmt', 'yuv420p',
      '-movflags', '+faststart',
      outPath,
    )
    await runFfmpeg(args, { signal, cwd: workDir })
    if (!existingFile(outPath)) {
      throw new ImageError('MEDIA_RENDER_FAILED', '字幕烧录后没有生成输出文件')
    }
    return { output: outPath }
  } finally {
    removeWorkDir(workDir, base, ownBase)
  }
}
