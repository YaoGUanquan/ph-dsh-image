import { execFile } from 'node:child_process'
import { stat } from 'node:fs/promises'
import { isAbsolute } from 'node:path'
import { fileURLToPath } from 'node:url'
import { runFfmpeg } from './media.js'

const frameSize = 32 * 18
const clipSize = frameSize * 8
const helper = fileURLToPath(new URL(`../../bin/${process.platform}-${process.arch}/ph-clip-audit${process.platform === 'win32' ? '.exe' : ''}`, import.meta.url))

async function sample({ path, start = 0, duration }, signal) {
  if (typeof path !== 'string' || !isAbsolute(path) || /^[/\\]{2}/.test(path) ||
      !Number.isFinite(start) || start < 0 || !Number.isFinite(duration) || duration < 0.01 || duration > 3600 ||
      !(await stat(path)).isFile()) throw new TypeError('无效的本地视频片段或时间范围')
  // Oversample after scaling so the first and last samples lie within 1/128 of
  // either boundary, instead of missing short transitions between adjacent clips.
  const frames = await runFfmpeg([
    '-nostdin', '-loglevel', 'error', '-protocol_whitelist', 'file', '-ss', String(start),
    '-threads', '2', '-i', path, '-map', '0:v:0', '-an', '-sn', '-dn',
    '-vf', `trim=duration=${duration},setpts=PTS-STARTPTS,scale=32:18:flags=area,format=gray,fps=${64 / duration}:round=up`,
    '-frames:v', '64', '-threads', '1', '-f', 'rawvideo', '-pix_fmt', 'gray', 'pipe:1',
  ], { binary: true, timeoutMs: 30000, signal })
  const count = frames.length / frameSize
  if (!Number.isInteger(count) || count < 1) throw new Error('没有采集到视频帧')
  const out = Buffer.alloc(clipSize)
  for (let i = 0; i < 8; i++) {
    const offset = Math.round(i * (count - 1) / 7) * frameSize
    frames.copy(out, i * frameSize, offset, offset + frameSize)
  }
  return out
}

function difference(a, b, threshold = Infinity) {
  let sum = 0
  for (let i = 0; i < a.length; i++) {
    sum += Math.abs(a[i] - b[i])
    if (sum > threshold) return Infinity
  }
  return sum / a.length
}

async function fallback(samples, signal) {
  const cuts = samples.slice(1).map((sample, i) => difference(samples[i].subarray(-frameSize), sample.subarray(0, frameSize)))
  const duplicates = []
  for (let i = 0; i < samples.length && duplicates.length < 100; i++) {
    if (i % 8 === 0) await new Promise(resolve => setImmediate(resolve))
    signal?.throwIfAborted()
    for (let j = i + 1; j < samples.length && duplicates.length < 100; j++) {
      const score = difference(samples[i], samples[j], 4 * clipSize)
      if (score <= 4) duplicates.push([i, j, score])
    }
  }
  return { engine: 'js', cuts, duplicates }
}

async function native(samples, signal) {
  if (!(await stat(helper)).isFile()) throw new Error('原生组件不可用')
  const output = await new Promise((resolve, reject) => {
    const proc = execFile(helper, [], { signal, timeout: 5000, maxBuffer: 65536, windowsHide: true, killSignal: 'SIGKILL' },
      (error, stdout) => error ? reject(error) : resolve(stdout))
    proc.stdin.on('error', reject)
    proc.stdin.end(Buffer.concat(samples))
  })
  const { version, cuts, duplicates } = JSON.parse(output)
  if (version !== 1 || !Array.isArray(cuts) || cuts.length !== samples.length - 1 ||
      !cuts.every(v => Number.isFinite(v) && v >= 0 && v <= 255) ||
      !Array.isArray(duplicates) || duplicates.length > 100 || !duplicates.every(([i, j, score]) =>
        Number.isInteger(i) && i >= 0 && Number.isInteger(j) && i < j && j < samples.length &&
        Number.isFinite(score) && score >= 0 && score <= 4)) throw new Error('原生组件结果无效')
  return { engine: 'rust', cuts, duplicates }
}

// Paths must come from resolved project media, never directly from route input.
export async function auditClips(clips, { signal, forceJs = false } = {}) {
  if (!Array.isArray(clips) || clips.length > 120) throw new RangeError('最多分析 120 个片段')
  signal?.throwIfAborted()
  if (clips.length < 2) return { engine: 'js', cuts: [], duplicates: [] }
  const samples = []
  for (const clip of clips) samples.push(await sample(clip, signal))
  if (!forceJs) {
    try { return await native(samples, signal) } catch { signal?.throwIfAborted() }
  }
  return fallback(samples, signal)
}
